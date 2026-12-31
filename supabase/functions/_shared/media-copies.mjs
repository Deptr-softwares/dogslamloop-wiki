// The copies of the wiki's videos on Cloudflare R2, which media.dogslamloop.com serves,
// as the two things that write them reach them: the regeneration job's copy step
// (scripts/copy-videos.js), in Node, and the media-copy-delete Edge Function, in Deno.
// Plain JS, so the test suite runs it in Node. aws4fetch is handed in, since Node and
// Deno name the package differently.
//
// A copy's key is the file's path in the wiki-media bucket. Supabase keeps every
// original: a copy only saves Supabase's bandwidth, and a page plays the original when
// a copy fails (js/pages/core/page_render.js, which builds a copy's address itself).

export const MEDIA_HOST = 'media.dogslamloop.com';
// A copy's address carries its file's version (?v=), so its bytes never change.
export const COPY_CACHE_CONTROL = 'public, max-age=31536000, immutable';
const WIKI_MEDIA_PATH = '/storage/v1/object/public/wiki-media/';

/** The file as a key, or null for a path no page could name: empty, or with a . or .. part. */
export function copyKey(file) {
    if (typeof file !== 'string' || !file || file.length > 1024) return null;
    return file.split('/').every((part) => part && part !== '.' && part !== '..') ? file : null;
}

/** A key as an address path, each part encoded, as pages ask for it. */
export const encodeKey = (key) => key.split('/').map(encodeURIComponent).join('/');

/** The file's public address in wiki-media. */
export const storageAddress = (supabaseUrl, key) => `${String(supabaseUrl).replace(/\/$/, '')}${WIKI_MEDIA_PATH}${encodeKey(key)}`;

/**
 * Whether Storage's answer for a file's public address says the file is not there. It
 * answers 400 with NoSuchKey for that; any other failure says nothing either way.
 */
export async function goneFromStorage(response) {
    if (response.ok) return false;
    if (response.status === 404) return true;
    if (response.status !== 400) return false;
    try {
        const body = await response.json();
        return body.code === 'NoSuchKey' || String(body.statusCode) === '404';
    } catch (e) {
        return false;
    }
}

const xmlText = (s) => s.replace(/&(lt|gt|quot|apos|amp|#(\d+)|#x([0-9a-f]+));/gi, (all, name, dec, hex) => {
    if (dec) return String.fromCodePoint(Number(dec));
    if (hex) return String.fromCodePoint(parseInt(hex, 16));
    return { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' }[name.toLowerCase()];
});

/**
 * The R2 bucket through its S3 API, or null without all four secrets. R2_ENDPOINT
 * stands in for the account's own address (the tests' fake).
 */
export function r2Bucket(env, AwsClient) {
    const { R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET } = env;
    if (![R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET].every(Boolean)) return null;
    const endpoint = String(env.R2_ENDPOINT || `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`).replace(/\/$/, '');
    // service and region by name: aws4fetch guesses them from R2's own hostname only.
    const client = new AwsClient({ accessKeyId: R2_ACCESS_KEY_ID, secretAccessKey: R2_SECRET_ACCESS_KEY, service: 's3', region: 'auto', retries: 2 });
    const base = `${endpoint}/${encodeURIComponent(R2_BUCKET)}`;
    return {
        put: (key, body, type) => client.fetch(`${base}/${encodeKey(key)}`, {
            method: 'PUT', body, headers: { 'Content-Type': type || 'application/octet-stream', 'Cache-Control': COPY_CACHE_CONTROL },
        }),
        remove: (key) => client.fetch(`${base}/${encodeKey(key)}`, { method: 'DELETE' }),
        /** Every copy in the bucket: key -> its ETag. Throws when a page of the list cannot be read. */
        async objects() {
            const found = new Map();
            let token = null;
            do {
                const url = new URL(base);
                url.searchParams.set('list-type', '2');
                if (token) url.searchParams.set('continuation-token', token);
                const res = await client.fetch(url.href);
                if (!res.ok) throw new Error(`listing the bucket: HTTP ${res.status}`);
                const xml = await res.text();
                for (const [, item] of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
                    const key = (item.match(/<Key>([\s\S]*?)<\/Key>/) || [])[1];
                    if (key !== undefined) found.set(xmlText(key), sameTag(xmlText((item.match(/<ETag>([\s\S]*?)<\/ETag>/) || [])[1] || '')));
                }
                token = /<IsTruncated>true<\/IsTruncated>/.test(xml)
                    ? xmlText((xml.match(/<NextContinuationToken>([\s\S]*?)<\/NextContinuationToken>/) || [])[1] || '')
                    : null;
            } while (token);
            return found;
        },
    };
}

/** An ETag as it compares: without its quotes, or a weak one's W/. */
export const sameTag = (tag) => String(tag || '').replace(/^W\//, '').replace(/"/g, '');

/**
 * Clears a copy from Cloudflare's cache, every version of its address at once (a
 * prefix covers any ?v=). Null without the two Cloudflare secrets.
 */
export async function purgeCopy(env, key) {
    if (!env.CLOUDFLARE_ZONE_ID || !env.CLOUDFLARE_PURGE_TOKEN) return null;
    return fetch(`https://api.cloudflare.com/client/v4/zones/${encodeURIComponent(env.CLOUDFLARE_ZONE_ID)}/purge_cache`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${env.CLOUDFLARE_PURGE_TOKEN}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ prefixes: [`${MEDIA_HOST}/${encodeKey(key)}`] }),
    });
}

/**
 * The media-copy-delete Edge Function's work: a deleted file's copy leaves R2 and
 * Cloudflare's cache. It refuses a caller without the media deletion power and a file
 * still in wiki-media, so it can only ever clean up after a delete.
 * @param {object} o
 * @param {unknown} o.path the file, as the media queue names it
 * @param {object} o.env SUPABASE_URL and the R2 and Cloudflare secrets
 * @param {() => Promise<boolean>} o.canDeleteMedia the caller's can_delete_media()
 * @param {Function} o.AwsClient aws4fetch's; every request goes through the global fetch, as its own do
 * @returns {Promise<{status: number, body: object}>}
 */
export async function deleteCopy(o) {
    try {
        return await deleteCopyOrThrow(o);
    } catch (err) {
        // A request that failed on the way (R2, Cloudflare or Storage not reached): said, so
        // the queue can say why, never a bare server error.
        return { status: 502, body: { error: `The copy could not be deleted: ${err.message}` } };
    }
}

async function deleteCopyOrThrow({ path, env, canDeleteMedia, AwsClient }) {
    if (!(await canDeleteMedia())) return { status: 403, body: { error: 'Only someone who can delete media can delete a copy.' } };
    const key = copyKey(path);
    if (!key) return { status: 400, body: { error: 'That is not a file of the wiki\'s media.' } };

    const there = await fetch(storageAddress(env.SUPABASE_URL, key), { headers: { Range: 'bytes=0-0' } });
    if (!(await goneFromStorage(there))) {
        return there.ok
            ? { status: 409, body: { error: 'The file is still in the wiki\'s media, so its copy stays.' } }
            : { status: 502, body: { error: `Could not tell whether the file is gone (HTTP ${there.status}).` } };
    }

    const bucket = r2Bucket(env, AwsClient);
    // Before the R2 secrets are set there are no copies.
    if (!bucket) return { status: 200, body: { copy: 'none' } };
    const removed = await bucket.remove(key);
    if (!removed.ok && removed.status !== 404) return { status: 502, body: { error: `R2 refused to delete the copy (HTTP ${removed.status}).` } };

    const purged = await purgeCopy(env, key);
    if (!purged) return { status: 500, body: { error: 'The copy is deleted, but the Cloudflare secrets are not set, so the cache was not cleared.' } };
    if (!purged.ok) return { status: 502, body: { error: `The copy is deleted, but Cloudflare did not clear the cache (HTTP ${purged.status}).` } };
    return { status: 200, body: { copy: 'deleted' } };
}
