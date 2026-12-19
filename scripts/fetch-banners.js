#!/usr/bin/env node
/**
 * Hover Banners (v1.2, the owner's Kanban card "Hover Banners for every
 * characters"): each character's banner, mirrored into medias/banners/, and the
 * first line of their Overview, with the Archetype and Difficulty off their
 * Profile card (v1.4), written to data/banners.json. The roster's
 * popup (js/dashboards/hub_roster.js) and each page's Discord preview
 * (scripts/generate-pages.js) read that file. An awakening state with any of
 * these of its own has them under its character's "modes", which only the
 * popup reads.
 *
 * The banner is desc_data.profile.banner, set in the editor's Profile tab like
 * the portrait (owner, 2026-11-19: "the banner image is uploaded and edited by
 * editors, no need for me. Like the character portrait."). It is mirrored and
 * shrunk the way portraits are (scripts/fetch-portraits.js), so a hover asks
 * Supabase for nothing and never downloads a full-size upload, and the Discord
 * preview is served from the site.
 *
 * A banner that moves (a GIF, an animated WebP or a video) becomes one animated
 * WebP, with its first frame beside it as "still" for a reader who turned motion
 * off (scripts/animate-to-webp.js). It is made again only when its file changed,
 * which its ETag says.
 *
 * A banner that cannot be mirrored keeps its last good copy, or has none, and
 * is reported as a warning on the run: one bad upload never stops the content.
 *
 * Run: node scripts/fetch-banners.js --write   # npm run refresh-banners
 *      node scripts/fetch-banners.js --check   # offline; verifies the mirror
 */

const fs = require('fs');
const path = require('path');
const { isWebp, shrinkToWebp, closeShrinker } = require('./shrink-to-webp');
const { movingType, animateToWebp } = require('./animate-to-webp');

const ROOT = path.join(__dirname, '..');
const MANIFEST_PATH = path.join(ROOT, 'data', 'banners.json');
const BANNER_DIR = path.join(ROOT, 'medias', 'banners');
const REPO_REL_DIR = 'medias/banners';
const VOCAB_PATH = path.join(ROOT, 'js', 'utility', 'character_tabs.js');

const SUPABASE_URL = process.env.SUPABASE_URL || 'https://gtqswjspxymjdopljmfi.supabase.co';
// The public anon key, as in scripts/fetch-previews.js, which says why.
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY
    || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imd0cXN3anNweHltamRvcGxqbWZpIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODIzMzQ1MDIsImV4cCI6MjA5NzkxMDUwMn0.6RsP5Ue1m9X8iGecXa245S3fEdYnDqML-QLux1KUAuw';

// The popup is 360px wide, so 960px covers a 2x screen with room to spare, and
// is what a Discord preview shows large. Shrunk when not a WebP or over the
// size, as portraits are.
const MAX_BYTES = 200 * 1024;
const MAX_SIDE = 960;
const ALLOWED_EXT = new Set(['.webp', '.png', '.jpg', '.jpeg', '.gif', '.webm', '.mp4']);
// A banner that moves takes about half a minute to make. The job is stopped at 30 minutes
// and then publishes nothing, so a run stops making them here and the next one carries on.
const MAX_MAKING_MS = 8 * 60 * 1000;

// About what a search result or a Discord preview shows before it cuts.
const MAX_LINE = 160;

/**
 * The first paragraph of an Overview, as plain words: the site's own style
 * tags stripped (stripStyleShortcodes, js/utility/character_tabs.js), and cut at a
 * word under MAX_LINE with "..." when longer. null when there is none.
 */
function overviewLine(overview, strip) {
    for (const block of Array.isArray(overview) ? overview : []) {
        if (!block || block.type !== 'paragraph') continue;
        const raw = Array.isArray(block.content) ? block.content.join(' ') : String(block.content == null ? '' : block.content);
        const text = strip(raw).replace(/\s+/g, ' ').trim();
        if (!text) continue;
        if (text.length <= MAX_LINE) return text;
        const head = text.slice(0, MAX_LINE + 1);
        const space = head.lastIndexOf(' ');
        // A run with no space near the end is cut where it is, rather than
        // losing most of the line to find a word break.
        const cut = space > MAX_LINE * 0.6 ? head.slice(0, space) : text.slice(0, MAX_LINE);
        return cut.replace(/[\s.,;:!?-]+$/, '') + '...';
    }
    return null;
}

// A state's id names its banner's file, and it comes from page content.
const STATE_ID_RE = /^[a-z0-9_-]+$/i;

// A stat off the Profile card by its label, as plain words. Labels are typed by hand.
function profileStat(profile, label, strip) {
    const stats = profile && Array.isArray(profile.stats) ? profile.stats : [];
    const stat = stats.find(s => s && String(s.label || '').trim().toLowerCase() === label);
    if (!stat || stat.value == null) return '';
    return strip(String(stat.value).replace(/<br\s*\/?>/gi, ' ')).replace(/\s+/g, ' ').trim();
}

function bannerSource(desc, strip) {
    const entry = {};
    const banner = desc.profile && desc.profile.banner;
    if (typeof banner === 'string' && /^https?:\/\//i.test(banner.trim())) entry.source = banner.trim();
    const line = overviewLine(desc.overview, strip);
    if (line) entry.overview = line;
    for (const label of ['archetype', 'difficulty']) {
        const said = profileStat(desc.profile, label, strip);
        if (said) entry[label] = said;
    }
    return entry;
}

/**
 * pageId -> { source?, overview?, archetype?, difficulty?, modes?: { stateId: the same } }
 * for every character page (a page with a profile) that has any. Only a web
 * address can be fetched, so a banner that is not one is left out: the same rule
 * portraits follow. Only the states the character still declares are read.
 */
function bannerSources(rows, strip) {
    const out = {};
    for (const row of rows) {
        const desc = row && row.desc_data;
        if (!desc || !desc.profile || typeof desc.profile !== 'object') continue;
        const entry = bannerSource(desc, strip);
        for (const { id } of Array.isArray(row.modes) ? row.modes.filter(Boolean) : []) {
            const state = STATE_ID_RE.test(id) && desc.modeData && desc.modeData[id];
            const own = state ? bannerSource(state, strip) : {};
            if (Object.keys(own).length) entry.modes = { ...entry.modes, [id]: own };
        }
        if (Object.keys(entry).length) out[row.page_id] = entry;
    }
    return out;
}

// Every entry in the file: the characters' and their states'.
const allEntries = (manifest) => Object.values(manifest).flatMap(e => [e, ...Object.values(e.modes || {})]);

const picturesOf = ({ image, still }) => [image, still].filter(Boolean);
const isThere = (rel) => fs.existsSync(path.join(ROOT, rel));

function loadStripper() {
    const fakeWindow = {};
    new Function('window', fs.readFileSync(VOCAB_PATH, 'utf8'))(fakeWindow);
    if (typeof fakeWindow.stripStyleShortcodes !== 'function') {
        throw new Error('js/utility/character_tabs.js did not define stripStyleShortcodes - has it moved?');
    }
    return fakeWindow.stripStyleShortcodes;
}

function extensionFor(url) {
    try {
        const ext = path.extname(new URL(url).pathname).toLowerCase();
        return ALLOWED_EXT.has(ext) ? ext : null;
    } catch {
        return null;
    }
}

// --check: offline. Every banner the manifest names exists, and nothing else
// is in the folder.
function check() {
    if (!fs.existsSync(MANIFEST_PATH)) {
        console.error('fetch-banners: data/banners.json is missing. Run: npm run refresh-banners');
        return 1;
    }
    const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
    const problems = [];
    const named = new Set();
    for (const image of allEntries(manifest).flatMap(picturesOf)) {
        if (!image.startsWith(`${REPO_REL_DIR}/`)) problems.push(`${image} is not in ${REPO_REL_DIR}/`);
        else if (!fs.existsSync(path.join(ROOT, image))) problems.push(`${image} does not exist`);
        named.add(path.basename(image));
    }
    const files = fs.existsSync(BANNER_DIR) ? fs.readdirSync(BANNER_DIR) : [];
    for (const f of files) if (!named.has(f)) problems.push(`${REPO_REL_DIR}/${f} is in no entry`);
    if (problems.length) {
        console.error(`fetch-banners --check FAILED (${problems.length}):`);
        for (const p of problems) console.error(`  - ${p}`);
        console.error('\n  Run: npm run refresh-banners');
        return 1;
    }
    console.log(`banner mirror verified (${named.size} banners, ${Object.keys(manifest).length} entries).`);
    return 0;
}

// An error in the page comes back as "page.evaluate: Error: <what was said>" and a stack.
const reasonOf = (err) => String(err.message).replace(/^page\.evaluate: (\w*Error: )?/, '').split('\n')[0];

async function write() {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/page_data?select=page_id,desc_data,modes:frame_data->modes`, { headers: { apikey: SUPABASE_ANON_KEY } });
    if (!res.ok) throw new Error(`Supabase returned HTTP ${res.status}: ${await res.text()}`);
    const rows = await res.json();
    // An empty answer is a broken query or an outage, never "every banner is
    // gone": refusing keeps the last good file rather than blanking it.
    if (!Array.isArray(rows) || rows.length === 0) throw new Error('Refusing to continue: page_data returned no rows.');

    const sources = bannerSources(rows, loadStripper());
    const previous = fs.existsSync(MANIFEST_PATH) ? JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8')) : {};
    fs.mkdirSync(BANNER_DIR, { recursive: true });

    const manifest = {};
    const failures = [];
    let changed = 0;
    let making = 0;
    // What a banner becomes: { image }, or { image, still, etag } when it moves, each
    // picture as { ext, body }.
    const picturesFrom = async (name, source, lastGood) => {
        const ext = extensionFor(source);
        if (!ext) throw new Error(`unsupported file type in ${source}`);
        const got = await fetch(source);
        if (!got.ok) throw new Error(`HTTP ${got.status} for ${source}`);
        const body = Buffer.from(await got.arrayBuffer());
        if (body.length === 0) throw new Error('empty response');

        const type = movingType(body);
        if (type) {
            const started = Date.now();
            try {
                if (making > MAX_MAKING_MS) throw new Error('this run has no time left to animate it, so the next one will');
                const made = await animateToWebp(body, type);
                if (made) {
                    const etag = got.headers.get('etag') || undefined;
                    return { image: { ext: '.webp', body: made.image }, still: { ext: '.still.webp', body: made.still }, etag };
                }
            } catch (err) {
                // With nothing to keep, a picture can still show its first frame. A
                // video cannot: the popup draws an <img>.
                if (lastGood || type.startsWith('video/')) throw err;
                console.log(`::warning title=Banner not animated::${name}: ${reasonOf(err)}. It shows its first frame.`);
            } finally {
                making += Date.now() - started;
            }
        }
        if (isWebp(body) && body.length <= MAX_BYTES && !type) return { image: { ext, body } };
        try {
            return { image: { ext: '.webp', body: await shrinkToWebp(body, MAX_SIDE) } };
        } catch (err) {
            console.log(`::warning title=Banner not shrunk::${name}: ${reasonOf(err)}. Kept as downloaded (${Math.round(body.length / 1024)} KB).`);
            return { image: { ext, body } };
        }
    };
    // Byte comparison, so a night that changes nothing leaves the tree clean and the job
    // has nothing to commit.
    const save = (name, { ext, body }) => {
        const rel = `${REPO_REL_DIR}/${name}${ext}`;
        if (!isThere(rel) || Buffer.compare(fs.readFileSync(path.join(ROOT, rel)), body) !== 0) {
            fs.writeFileSync(path.join(ROOT, rel), body);
            changed++;
        }
        return rel;
    };
    // One banner mirrored to medias/banners/<name>, with its words beside it.
    const mirror = async (name, { source, overview, archetype, difficulty }, { image, still, etag } = {}) => {
        const entry = {};
        if (source) {
            const lastGood = image && picturesOf({ image, still }).every(isThere) ? { image, still, etag } : null;
            try {
                const same = lastGood && etag && await fetch(source, { method: 'HEAD' });
                if (same && same.ok && same.headers.get('etag') === etag) Object.assign(entry, lastGood);
                else {
                    const made = await picturesFrom(name, source, lastGood);
                    entry.image = save(name, made.image);
                    if (made.still) Object.assign(entry, { still: save(name, made.still), etag: made.etag });
                }
            } catch (err) {
                Object.assign(entry, lastGood);
                failures.push({ name, failure: reasonOf(err), kept: lastGood && lastGood.image });
            }
        }
        for (const [key, words] of Object.entries({ overview, archetype, difficulty })) if (words) entry[key] = words;
        return entry;
    };
    for (const pageId of Object.keys(sources).sort()) {
        const before = previous[pageId] || {};
        const entry = await mirror(pageId, sources[pageId], before);
        for (const [id, state] of Object.entries(sources[pageId].modes || {})) {
            const own = await mirror(`${pageId}--${id}`, state, (before.modes || {})[id]);
            if (Object.keys(own).length) entry.modes = { ...entry.modes, [id]: own };
        }
        if (Object.keys(entry).length) manifest[pageId] = entry;
    }
    await closeShrinker();

    for (const { name, failure, kept } of failures) {
        const outcome = kept ? `kept the last good copy (${kept})` : 'no banner until it is fixed';
        console.log(`::warning title=Banner not mirrored::${name}: ${failure}. ${outcome}.`);
    }

    // Files no entry names any more: a banner removed, or saved under another
    // extension.
    const keep = new Set(allEntries(manifest).flatMap(picturesOf).map(p => path.basename(p)));
    let removed = 0;
    for (const f of fs.readdirSync(BANNER_DIR)) {
        if (!keep.has(f)) { fs.unlinkSync(path.join(BANNER_DIR, f)); removed++; }
    }

    const next = JSON.stringify(manifest, null, 2) + '\n';
    if (!fs.existsSync(MANIFEST_PATH) || fs.readFileSync(MANIFEST_PATH, 'utf8') !== next) fs.writeFileSync(MANIFEST_PATH, next);

    const banners = allEntries(manifest).filter(e => e.image).length;
    console.log(`fetch-banners: ${Object.keys(manifest).length} characters, ${banners} banners `
        + `(${changed} changed, ${removed} removed)`
        + (failures.length ? `, ${failures.length} not mirrored (warned above).` : '.'));
}

if (require.main === module) {
    const args = process.argv.slice(2);
    if (args.includes('--check')) {
        process.exitCode = check();
    } else if (args.includes('--write')) {
        // exitCode rather than exit(): see scripts/fetch-previews.js.
        write().catch(err => { console.error(`fetch-banners FAILED: ${err.message}`); process.exitCode = 1; });
    } else {
        console.error('Usage: fetch-banners.js --check | --write');
        process.exitCode = 2;
    }
}

module.exports = { overviewLine, bannerSources, MAX_LINE };
