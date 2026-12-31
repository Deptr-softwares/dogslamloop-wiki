// The videos' copies on Cloudflare R2, which media.dogslamloop.com serves (v1.5): the
// regeneration job's copy step (scripts/copy-videos.js) and the media-copy-delete Edge
// Function's work (deleteCopy), both in supabase/functions/_shared/media-copies.mjs.
// Pages playing the copies is video-stills.spec.js.
//
// The script runs in a folder of its own with the network replaced: Storage, R2's S3 API
// (which keeps its bucket in a file, so a second run finds what the first left) and the
// media domain. Nothing reaches the real ones, and the repo's own list is never touched.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const SHARED = path.join(ROOT, 'supabase', 'functions', '_shared', 'media-copies.mjs');
// The list the stills step writes, here the test's own copy of it.
const LIST_NAME = 'video-stills.json';
const SECRET = 'the-secret-key-never-sent';
const ENV = {
    R2_ACCOUNT_ID: 'acct', R2_ACCESS_KEY_ID: 'AKIDTEST', R2_SECRET_ACCESS_KEY: SECRET, R2_BUCKET: 'wiki-copies',
    R2_ENDPOINT: 'https://r2.test', SUPABASE_URL: 'https://example.supabase.co',
};
const md5 = (bytes) => crypto.createHash('md5').update(bytes).digest('hex');

function stage() {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'video-copies-'));
    const at = (...p) => path.join(tmp, ...p);
    for (const dir of ['scripts', 'data', 'supabase/functions/_shared']) fs.mkdirSync(at(dir), { recursive: true });
    fs.copyFileSync(path.join(ROOT, 'scripts', 'copy-videos.js'), at('scripts', 'copy-videos.js'));
    fs.copyFileSync(SHARED, at('supabase', 'functions', '_shared', 'media-copies.mjs'));
    fs.writeFileSync(at('fake-network.js'), `
        const fs = require('fs');
        const crypto = require('crypto');
        const world = () => JSON.parse(fs.readFileSync(process.env.FAKE_WORLD, 'utf8'));
        const bucket = () => JSON.parse(fs.readFileSync(process.env.FAKE_R2, 'utf8'));
        const keep = (b) => fs.writeFileSync(process.env.FAKE_R2, JSON.stringify(b));
        const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        globalThis.fetch = async (input, init = {}) => {
            const req = input instanceof Request ? input : new Request(String(input), init);
            const w = world();
            const url = new URL(req.url);
            const body = req.method === 'PUT' || req.method === 'POST' ? Buffer.from(await req.arrayBuffer()) : null;
            fs.appendFileSync(w.log, JSON.stringify({ method: req.method, url: req.url, headers: Object.fromEntries(req.headers), body: body && body.toString('latin1') }) + '\\n');
            if (url.hostname === 'example.supabase.co') {
                const key = decodeURIComponent(url.pathname.replace('/storage/v1/object/public/wiki-media/', ''));
                const f = w.storage[key];
                if (!f) return new Response(JSON.stringify({ statusCode: '404', error: 'not_found', message: 'Object not found', code: 'NoSuchKey' }), { status: 400 });
                if (f.status) return new Response('down', { status: f.status });
                if (req.headers.get('range') === 'bytes=0-0') return new Response(Buffer.from(f.text).subarray(0, 1), { status: 206, headers: { etag: f.etag } });
                return new Response(Buffer.from(f.text), { status: 200, headers: { etag: f.etag, 'content-type': 'video/webm' } });
            }
            if (url.hostname === 'r2.test') {
                const [, , ...rest] = url.pathname.split('/');
                const key = decodeURIComponent(rest.join('/'));
                const b = bucket();
                if (req.method === 'GET' && !key) {
                    // Two to a page, so a bucket of three needs the continuation.
                    const keys = Object.keys(b).sort();
                    const from = Number(url.searchParams.get('continuation-token') || 0);
                    const more = from + 2 < keys.length;
                    return new Response('<?xml version="1.0" encoding="UTF-8"?><ListBucketResult>'
                        + keys.slice(from, from + 2).map((k) => '<Contents><Key>' + esc(k) + '</Key><ETag>&quot;' + b[k].etag + '&quot;</ETag></Contents>').join('')
                        + '<IsTruncated>' + more + '</IsTruncated>' + (more ? '<NextContinuationToken>' + (from + 2) + '</NextContinuationToken>' : '')
                        + '</ListBucketResult>', { status: 200 });
                }
                if (req.method === 'PUT') {
                    if (w.putStatus) return new Response('', { status: w.putStatus });
                    const etag = crypto.createHash('md5').update(body).digest('hex');
                    b[key] = { etag: w.corruptPut ? '0'.repeat(32) : etag, type: req.headers.get('content-type'), cache: req.headers.get('cache-control'), text: body.toString() };
                    keep(b);
                    return new Response(null, { status: 200, headers: { etag: '"' + b[key].etag + '"' } });
                }
                if (req.method === 'DELETE') { delete b[key]; keep(b); return new Response(null, { status: 204 }); }
            }
            if (url.hostname === 'media.dogslamloop.com') {
                if (!w.domainUp) throw new TypeError('fetch failed: getaddrinfo ENOTFOUND media.dogslamloop.com');
                return new Response(null, { status: bucket()[decodeURIComponent(url.pathname.slice(1))] ? 200 : 404 });
            }
            throw new Error('no network in this test: ' + req.url);
        };`);
    const world = { storage: {}, domainUp: true, log: at('requests.log') };
    fs.writeFileSync(at('r2.json'), '{}');
    // A file in Storage as an upload leaves it: its ETag the MD5 of its bytes, quoted.
    const upload = (key, text) => { world.storage[key] = { text, etag: `"${md5(text)}"` }; return world.storage[key].etag; };
    const setList = (list) => fs.writeFileSync(at('data', LIST_NAME), JSON.stringify(list, null, 2) + '\n');
    const list = () => JSON.parse(fs.readFileSync(at('data', LIST_NAME), 'utf8'));
    const r2 = () => JSON.parse(fs.readFileSync(at('r2.json'), 'utf8'));
    const run = (env = ENV) => {
        fs.writeFileSync(at('world.json'), JSON.stringify(world));
        fs.writeFileSync(world.log, '');
        const out = spawnSync(process.execPath, ['--require', at('fake-network.js'), at('scripts', 'copy-videos.js')], {
            cwd: tmp, encoding: 'utf8', timeout: 60000,
            env: { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(R2_|CLOUDFLARE_)/.test(k))), ...env,
                NODE_PATH: path.join(ROOT, 'node_modules'), FAKE_WORLD: at('world.json'), FAKE_R2: at('r2.json') },
        });
        const requests = fs.readFileSync(world.log, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
        return { ...out, requests, warnings: out.stdout.split('\n').filter((l) => l.startsWith('::warning')) };
    };
    const of = (requests, method, host) => requests.filter((r) => r.method === method && new URL(r.url).hostname === host);
    return { at, world, upload, setList, list, r2, run, of, cleanup: () => fs.rmSync(tmp, { recursive: true, force: true }) };
}

const entry = (c, etag, extra = {}) => ({ still: `medias/stills/${c.repeat(16)}.webp`, w: 640, h: 360, etag, ...extra });

test('a new video is copied once, cached for a year and marked, and the next night fetches nothing', async () => {
    const s = stage();
    try {
        const { COPY_CACHE_CONTROL } = await import(`file://${SHARED.replace(/\\/g, '/')}`);
        const a = s.upload('My Clip.webm', 'clip a, first upload');
        const b = s.upload('folder/b.webm', 'clip b');
        const c = s.upload('c.webm', 'clip c');
        s.setList({ 'My Clip.webm': entry('a', a), 'c.webm': entry('c', c), 'folder/b.webm': entry('b', b) });

        const first = s.run();
        expect(first.status, `${first.stdout}${first.stderr}`).toBe(0);
        expect(first.stdout).toContain('3 copied');
        expect(first.warnings).toEqual([]);
        const copies = s.r2();
        expect(Object.keys(copies).sort()).toEqual(['My Clip.webm', 'c.webm', 'folder/b.webm']);
        expect(copies['My Clip.webm']).toMatchObject({ text: 'clip a, first upload', type: 'video/webm', cache: COPY_CACHE_CONTROL });
        // Marked with the ETag it copied, which is what a page compares.
        expect(Object.fromEntries(Object.entries(s.list()).map(([k, e]) => [k, e.copied]))).toEqual({ 'My Clip.webm': a, 'c.webm': c, 'folder/b.webm': b });
        // Asked where readers ask, before the rest was copied.
        expect(s.of(first.requests, 'HEAD', 'media.dogslamloop.com')).toHaveLength(1);

        const second = s.run();
        expect(second.stdout).toContain('0 copied, 3 already');
        // One byte of each, to know it is still there, and nothing more.
        expect(s.of(second.requests, 'GET', 'example.supabase.co').map((r) => r.headers.range)).toEqual(['bytes=0-0', 'bytes=0-0', 'bytes=0-0']);
        expect(s.of(second.requests, 'PUT', 'r2.test')).toEqual([]);
    } finally {
        s.cleanup();
    }
});

test('a changed file is copied again, and a copy no page shows or Storage has lost is removed', async () => {
    const s = stage();
    try {
        const a = s.upload('a.webm', 'a one');
        const b = s.upload('b.webm', 'b one');
        const lost = s.upload('lost.webm', 'lost one');
        s.setList({ 'a.webm': entry('a', a), 'b.webm': entry('b', b), 'lost.webm': entry('c', lost) });
        expect(s.run().stdout).toContain('3 copied');

        // a uploaded again under its name; b off every page; lost deleted from Storage, its
        // still kept as the stills step keeps one it cannot fetch.
        const a2 = s.upload('a.webm', 'a two, a new file');
        delete s.world.storage['lost.webm'];
        s.setList({ 'a.webm': entry('a', a2, { copied: a }), 'lost.webm': entry('c', lost, { copied: lost }) });
        const next = s.run();
        expect(next.status, `${next.stdout}${next.stderr}`).toBe(0);
        expect(s.r2()['a.webm'].text).toBe('a two, a new file');
        expect(s.list()['a.webm'].copied).toBe(a2);
        expect(Object.keys(s.r2()).sort(), 'b and lost removed').toEqual(['a.webm']);
        expect(s.list()['lost.webm'].copied, 'a lost file plays from nowhere else').toBeUndefined();
    } finally {
        s.cleanup();
    }
});

test('a copy of a file whose ETag is not its MD5 is known by its mark, and is not fetched again', async () => {
    const s = stage();
    try {
        // A multipart upload's ETag, which R2's copy of the same bytes does not share.
        s.world.storage['big.webm'] = { text: 'big clip', etag: '"9f86d081884c7d65-3"' };
        s.setList({ 'big.webm': entry('a', '"9f86d081884c7d65-3"') });
        expect(s.run().stdout).toContain('1 copied');
        expect(s.list()['big.webm'].copied).toBe('"9f86d081884c7d65-3"');
        const next = s.run();
        expect(next.stdout).toContain('1 already');
        expect(s.of(next.requests, 'GET', 'example.supabase.co').map((r) => r.headers.range)).toEqual(['bytes=0-0']);
    } finally {
        s.cleanup();
    }
});

test('without the four R2 secrets nothing is asked of anyone, and the list is as it was', async () => {
    const s = stage();
    try {
        s.setList({ 'a.webm': entry('a', s.upload('a.webm', 'a')) });
        const before = fs.readFileSync(s.at('data', LIST_NAME), 'utf8');
        for (const missing of ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET']) {
            const env = { ...ENV };
            delete env[missing];
            const out = s.run(env);
            expect(out.status, missing).toBe(0);
            expect(out.stdout, missing).toContain('no R2 secrets');
            expect(out.requests, missing).toEqual([]);
            expect(fs.readFileSync(s.at('data', LIST_NAME), 'utf8'), missing).toBe(before);
        }
    } finally {
        s.cleanup();
    }
});

test('when media.dogslamloop.com does not answer, nothing is marked and one file at most is copied a night', async () => {
    const s = stage();
    try {
        const list = {};
        for (const name of ['a.webm', 'b.webm', 'c.webm']) list[name] = entry('a', s.upload(name, `clip ${name}`));
        s.setList(list);
        s.world.domainUp = false;

        const first = s.run();
        expect(first.status, `${first.stdout}${first.stderr}`).toBe(0);
        expect(s.of(first.requests, 'PUT', 'r2.test'), 'the one the domain is asked for').toHaveLength(1);
        expect(Object.values(s.list()).map((e) => e.copied)).toEqual([undefined, undefined, undefined]);
        expect(first.warnings.join('\n')).toContain('media.dogslamloop.com did not answer');

        const second = s.run();
        expect(s.of(second.requests, 'PUT', 'r2.test'), 'none while it still does not').toEqual([]);

        s.world.domainUp = true;
        const third = s.run();
        expect(third.stdout).toContain('2 copied, 1 already');
        expect(Object.values(s.list()).every((e) => e.copied === e.etag)).toBe(true);
    } finally {
        s.cleanup();
    }
});

test('an upload R2 holds wrongly, or refuses, is not marked and is named', async () => {
    const s = stage();
    try {
        s.setList({ 'a.webm': entry('a', s.upload('a.webm', 'a')) });
        s.world.corruptPut = true;
        const corrupt = s.run();
        expect(s.list()['a.webm'].copied).toBeUndefined();
        expect(corrupt.warnings.join('\n')).toContain('a.webm: R2 holds other bytes than were sent');

        s.world.corruptPut = false;
        s.world.putStatus = 500;
        fs.writeFileSync(s.at('r2.json'), '{}');
        const refused = s.run();
        expect(s.list()['a.webm'].copied).toBeUndefined();
        expect(refused.warnings.join('\n')).toContain('a.webm: R2 answered HTTP 500');
    } finally {
        s.cleanup();
    }
});

test('every request to R2 is signed, and the secret key itself is never sent', async () => {
    const s = stage();
    try {
        s.setList({ 'a.webm': entry('a', s.upload('a.webm', 'a')), 'gone.webm': entry('b', '"x"') });
        const out = s.run();
        const toR2 = out.requests.filter((r) => new URL(r.url).hostname === 'r2.test');
        expect(toR2.map((r) => r.method).sort()).toEqual(['GET', 'PUT']);
        for (const r of toR2) expect(r.headers.authorization).toMatch(/^AWS4-HMAC-SHA256 Credential=AKIDTEST\/\d{8}\/auto\/s3\/aws4_request, /);
        expect(JSON.stringify(out.requests)).not.toContain(SECRET);
    } finally {
        s.cleanup();
    }
});

test('a name no page could give a file is never a key, and an empty list removes nothing', async () => {
    const s = stage();
    try {
        s.setList({ 'a/../../b.webm': entry('a', s.upload('a/../../b.webm', 'x')) });
        const out = s.run();
        expect(s.of(out.requests, 'PUT', 'r2.test')).toEqual([]);
        expect(out.warnings.join('\n')).toContain('its name cannot be a copy');

        fs.writeFileSync(s.at('r2.json'), JSON.stringify({ 'kept.webm': { etag: 'e' } }));
        s.setList({});
        const empty = s.run();
        expect(empty.requests, 'not even a listing').toEqual([]);
        expect(Object.keys(s.r2())).toEqual(['kept.webm']);
    } finally {
        s.cleanup();
    }
});

test('a run past its time copies the rest the next night', async () => {
    const s = stage();
    try {
        const list = {};
        for (const name of ['a.webm', 'b.webm', 'c.webm']) list[name] = entry('a', s.upload(name, `clip ${name}`));
        s.setList(list);
        const out = s.run({ ...ENV, COPY_BUDGET_MS: '-1' });
        expect(out.stdout).toContain('1 copied');
        expect(out.stdout).toContain('2 left for the next run');
    } finally {
        s.cleanup();
    }
});

test('the copies\' host is the one pages build their address from', async () => {
    const { MEDIA_HOST } = await import(`file://${SHARED.replace(/\\/g, '/')}`);
    const base = fs.readFileSync(path.join(ROOT, 'js', 'pages', 'core', 'page_render.js'), 'utf8').match(/const MEDIA_COPY_BASE = '([^']+)'/)[1];
    expect(base).toBe(`https://${MEDIA_HOST}/`);
});

// --- The Edge Function's work, deleteCopy ---

// Every request it makes, answered from a world the test sets: Storage, R2 and
// Cloudflare's API, through the global fetch, which aws4fetch uses too.
async function deleting({ path: file = 'deleted clip.webm', allowed = true, storage = 400, env = {}, r2 = 204, purge = 200 } = {}) {
    const { deleteCopy } = await import(`file://${SHARED.replace(/\\/g, '/')}`);
    const { AwsClient } = require('aws4fetch');
    const requests = [];
    let asked = 0;
    const real = globalThis.fetch;
    globalThis.fetch = async (input, init = {}) => {
        const req = input instanceof Request ? input : new Request(String(input), init);
        const body = req.method === 'POST' ? await req.text() : null;
        requests.push({ method: req.method, url: req.url, headers: Object.fromEntries(req.headers), body });
        const host = new URL(req.url).hostname;
        if (host === 'example.supabase.co') {
            return storage === 400
                ? new Response(JSON.stringify({ statusCode: '404', code: 'NoSuchKey' }), { status: 400 })
                : new Response(storage === 206 ? 'x' : 'down', { status: storage });
        }
        if (host === 'r2.test') {
            if (r2 === 'unreachable') throw new TypeError('error sending request: received fatal alert: HandshakeFailure');
            return new Response(null, { status: r2 });
        }
        if (host === 'api.cloudflare.com') return new Response('{}', { status: purge });
        throw new Error(`no network in this test: ${req.url}`);
    };
    try {
        const result = await deleteCopy({
            path: file, AwsClient,
            env: { ...ENV, CLOUDFLARE_ZONE_ID: 'zone1', CLOUDFLARE_PURGE_TOKEN: 'purge-token', ...env },
            canDeleteMedia: async () => { asked++; return allowed; },
        });
        return { ...result, requests, asked };
    } finally {
        globalThis.fetch = real;
    }
}

test('deleteCopy refuses a caller without the media deletion power before it asks anything', async () => {
    const out = await deleting({ allowed: false });
    expect(out.status).toBe(403);
    expect(out.asked).toBe(1);
    expect(out.requests).toEqual([]);
});

test('deleteCopy leaves the copy of a file still in wiki-media, and of one it cannot tell about', async () => {
    const there = await deleting({ storage: 206 });
    expect(there.status).toBe(409);
    expect(there.requests.map((r) => new URL(r.url).hostname)).toEqual(['example.supabase.co']);
    const unsure = await deleting({ storage: 503 });
    expect(unsure.status).toBe(502);
    expect(unsure.requests.map((r) => new URL(r.url).hostname)).toEqual(['example.supabase.co']);
});

test('deleteCopy deletes a gone file\'s copy from R2 and clears every version of its address from the cache', async () => {
    const out = await deleting();
    expect(out.status, JSON.stringify(out.body)).toBe(200);
    expect(out.body).toEqual({ copy: 'deleted' });
    const [check, removal, purge] = out.requests;
    expect(check.url).toBe('https://example.supabase.co/storage/v1/object/public/wiki-media/deleted%20clip.webm');
    expect(removal.method).toBe('DELETE');
    expect(removal.url).toBe('https://r2.test/wiki-copies/deleted%20clip.webm');
    expect(removal.headers.authorization).toMatch(/^AWS4-HMAC-SHA256 Credential=AKIDTEST\//);
    expect(purge.url).toBe('https://api.cloudflare.com/client/v4/zones/zone1/purge_cache');
    expect(purge.headers.authorization).toBe('Bearer purge-token');
    // A prefix, which takes every ?v= of the address with it.
    expect(JSON.parse(purge.body)).toEqual({ prefixes: ['media.dogslamloop.com/deleted%20clip.webm'] });
    expect(JSON.stringify(out.requests)).not.toContain(SECRET);
});

test('deleteCopy says so when R2 refuses, or when the copy goes but the cache is not cleared', async () => {
    const refused = await deleting({ r2: 500 });
    expect(refused.status).toBe(502);
    expect(refused.body.error).toContain('R2 refused');
    expect(refused.requests.some((r) => new URL(r.url).hostname === 'api.cloudflare.com'), 'no purge for a copy still there').toBe(false);

    const noToken = await deleting({ env: { CLOUDFLARE_PURGE_TOKEN: '' } });
    expect(noToken.status).toBe(500);
    expect(noToken.body.error).toContain('Cloudflare secrets are not set');
    expect(noToken.requests.map((r) => r.method)).toEqual(['GET', 'DELETE']);

    const purgeFailed = await deleting({ purge: 403 });
    expect(purgeFailed.status).toBe(502);
    expect(purgeFailed.body.error).toContain('did not clear the cache');
});

test('deleteCopy has nothing to delete before R2 is set up, and refuses a name that is no file', async () => {
    const none = await deleting({ env: { R2_BUCKET: '' } });
    expect(none).toMatchObject({ status: 200, body: { copy: 'none' } });
    expect(none.requests.map((r) => new URL(r.url).hostname)).toEqual(['example.supabase.co']);

    for (const bad of ['', '../x.webm', 'a//b.webm', null, 42]) {
        const out = await deleting({ path: bad });
        expect(out.status, String(bad)).toBe(400);
        expect(out.requests, String(bad)).toEqual([]);
    }
});

test('the job copies right after the stills, before the content checks, and only that step holds the R2 secrets', () => {
    const yml = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'regenerate.yml'), 'utf8');
    const stills = yml.indexOf('run: node scripts/fetch-video-stills.js --write');
    const copy = yml.indexOf('run: node scripts/copy-videos.js');
    expect(stills).toBeGreaterThan(-1);
    expect(copy).toBeGreaterThan(stills);
    expect(copy, 'so the checks see the list it marked').toBeLessThan(yml.indexOf('run: npm run test:content'));
    // The step: from its name to the next one.
    const from = yml.lastIndexOf('- name:', copy);
    const step = yml.slice(from, yml.indexOf('- name:', copy));
    expect(step).toMatch(/continue-on-error: true/);
    for (const name of ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET']) {
        expect(step, name).toContain(`${name}: \${{ secrets.${name} }}`);
    }
    expect(yml.split('secrets.R2_').length - 1, 'no other step is handed them').toBe(4);
});

test('a file that changed since the list was written is copied but not marked, until the list has its ETag', async () => {
    const s = stage();
    try {
        // The stills step read the old file; Storage has a new one by the time it is copied.
        const old = `"${md5('the old clip')}"`;
        const now = s.upload('moved.webm', 'the new clip');
        s.setList({ 'moved.webm': entry('a', old) });
        const out = s.run();
        expect(s.r2()['moved.webm'].text).toBe('the new clip');
        expect(s.list()['moved.webm'].copied, 'a page would play the new file for the old entry').toBeUndefined();
        expect(out.warnings.join('\n')).toContain('moved.webm: it changed while it was being copied');

        // The next stills run has the new ETag: the copy is already there.
        s.setList({ 'moved.webm': entry('a', now) });
        const next = s.run();
        expect(next.stdout).toContain('0 copied, 1 already');
        expect(s.list()['moved.webm'].copied).toBe(now);
    } finally {
        s.cleanup();
    }
});

test('deleteCopy says why when a request fails on the way, never a bare server error', async () => {
    const out = await deleting({ r2: 'unreachable' });
    expect(out.status).toBe(502);
    expect(out.body.error).toBe('The copy could not be deleted: error sending request: received fatal alert: HandshakeFailure');
});
