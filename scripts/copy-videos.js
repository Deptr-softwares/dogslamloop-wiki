#!/usr/bin/env node
/**
 * Copies every video the wiki's pages show to the site's Cloudflare R2 bucket, which
 * media.dogslamloop.com serves, so readers download clips from Cloudflare and not from
 * Supabase. Supabase keeps every original.
 *
 * WHAT IT READS. data/video-stills.json, which scripts/fetch-video-stills.js writes just
 * before it in the regeneration job: one entry per video, with the file's ETag. A copy is
 * the file under the same path.
 *
 * WHAT IT WRITES. In that list, "copied": the ETag of the file it copied. A page plays a
 * copy while that matches the entry's ETag (js/pages/core/page_render.js), so a file
 * changed since is played from Supabase until it is copied again. A file is fetched only
 * when the bucket has no copy of it as it is now: a plain upload's ETag is its MD5 in
 * Storage and in R2 alike, and for the rest the mark says so.
 *
 * WHAT IT REMOVES. A copy of a file no page shows any more, as the stills script removes
 * its still, and a copy of a file Storage says is gone, which it asks for one byte of
 * every copied file each night. Nothing when the list is empty.
 * A deleted file's copy leaves at once through the media-copy-delete Edge Function; this
 * is the night's backstop.
 *
 * WHEN SOMETHING FAILS. A file it cannot fetch or upload keeps no mark, is played from
 * Supabase, and is named in a yellow warning. When the copies do not answer at
 * media.dogslamloop.com the run marks none and copies nothing more, so no page asks a
 * domain that is not there and nothing is fetched for nobody. Without the four R2
 * secrets (a fork, a PR's CI, before the owner set them) it does nothing.
 *
 * Run: node scripts/copy-videos.js    # with R2_ACCOUNT_ID, R2_ACCESS_KEY_ID,
 *                                     # R2_SECRET_ACCESS_KEY and R2_BUCKET set
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { pathToFileURL } = require('url');

const ROOT = path.join(__dirname, '..');
const LIST_PATH = path.join(ROOT, 'data', 'video-stills.json');
const SUPABASE_URL = process.env.SUPABASE_URL || 'https://gtqswjspxymjdopljmfi.supabase.co';
const COPIES_AT_ONCE = 4;
const CHECKS_AT_ONCE = 8;
// The job has 30 minutes for everything; what is left is copied the next night.
const BUDGET_MS = Number(process.env.COPY_BUDGET_MS || 8 * 60 * 1000);

// A GitHub Actions annotation. The file name comes from page content, so the
// characters the runner reads as commands are escaped.
const annotate = (title, message) =>
    console.log(`::warning title=${title}::${message.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A')}`);

async function inTurn(items, atOnce, work) {
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(atOnce, items.length) }, async () => {
        while (next < items.length) await work(items[next++]);
    }));
}

(async () => {
    // Shared with the Edge Function, so the two agree on a key, an address and a file
    // that is gone.
    const shared = await import(pathToFileURL(path.join(ROOT, 'supabase', 'functions', '_shared', 'media-copies.mjs')).href);
    const { AwsClient } = require('aws4fetch');
    const bucket = shared.r2Bucket(process.env, AwsClient);
    if (!bucket) {
        console.log('video copies: no R2 secrets, so nothing is copied and the list is as it was.');
        return;
    }

    const before = fs.existsSync(LIST_PATH) ? fs.readFileSync(LIST_PATH, 'utf8') : '{}';
    const list = JSON.parse(before);
    const files = Object.keys(list);
    const listed = (key) => Object.prototype.hasOwnProperty.call(list, key);
    if (files.length === 0) {
        annotate('Videos not copied', 'The list of videos is empty, so no copy is removed. The copies stay as they were.');
        return;
    }

    let inBucket;
    try {
        inBucket = await bucket.objects();
    } catch (err) {
        annotate('Videos not copied', `Could not list the R2 bucket (${err.message}). The list keeps its marks.`);
        return;
    }

    const failures = [];
    const toCopy = [];
    let already = 0;
    for (const file of files) {
        const entry = list[file];
        if (!shared.copyKey(file)) { delete entry.copied; failures.push({ file, failure: 'its name cannot be a copy\'s' }); continue; }
        const held = inBucket.get(file);
        if (held !== undefined && (held === shared.sameTag(entry.etag) || entry.copied === entry.etag)) {
            entry.copied = entry.etag;
            already++;
            continue;
        }
        delete entry.copied;
        toCopy.push(file);
    }

    // A copy lives only while its file does, so one deleted outside the media queue (from
    // Storage's own dashboard) is found here: one byte asked for, which a gone file answers
    // as no file.
    const gone = [];
    await inTurn(files.filter((f) => list[f].copied), CHECKS_AT_ONCE, async (file) => {
        const res = await fetch(shared.storageAddress(SUPABASE_URL, file), { headers: { Range: 'bytes=0-0' } }).catch(() => null);
        if (res && await shared.goneFromStorage(res)) { gone.push(file); delete list[file].copied; already--; }
        else if (res && res.body) await res.body.cancel();
    });

    let copied = 0;
    async function copy(file) {
        try {
            const source = await fetch(shared.storageAddress(SUPABASE_URL, file));
            if (await shared.goneFromStorage(source)) { gone.push(file); return; }
            if (!source.ok) throw new Error(`Storage answered HTTP ${source.status}`);
            const body = Buffer.from(await source.arrayBuffer());
            const put = await bucket.put(file, body, source.headers.get('content-type'));
            if (!put.ok) throw new Error(`R2 answered HTTP ${put.status}`);
            // R2's ETag for an upload is its MD5: the bucket holds exactly these bytes.
            const md5 = crypto.createHash('md5').update(body).digest('hex');
            if (shared.sameTag(put.headers.get('etag')) !== md5) throw new Error('R2 holds other bytes than were sent');
            inBucket.set(file, md5);
            // The file as it is now, which can be newer than the list: marked only as the list has it.
            if (source.headers.get('etag') === list[file].etag) { list[file].copied = list[file].etag; copied++; }
            else failures.push({ file, failure: 'it changed while it was being copied, so the next run copies it again' });
        } catch (err) {
            failures.push({ file, failure: err.message });
        }
    }

    // Asked for where readers ask, before the rest is copied: the first copy is made for
    // it when the bucket has none.
    if (!inBucket.size && toCopy.length) await copy(toCopy.shift());
    const probe = [...inBucket.keys()].find(listed) || inBucket.keys().next().value;
    let unanswered = null;
    if (probe !== undefined) {
        try {
            const res = await fetch(`https://${shared.MEDIA_HOST}/${shared.encodeKey(probe)}`, { method: 'HEAD' });
            if (!res.ok) unanswered = `HTTP ${res.status}`;
        } catch (err) {
            unanswered = err.message;
        }
    }

    const started = Date.now();
    let left = 0;
    if (unanswered) left = toCopy.length;
    else {
        await inTurn(toCopy, COPIES_AT_ONCE, async (file) => {
            if (Date.now() - started > BUDGET_MS) { left++; return; }
            await copy(file);
        });
    }

    // What no page shows any more, and what Storage says is gone.
    let removed = 0;
    for (const key of [...inBucket.keys()].filter((k) => !listed(k) || gone.includes(k))) {
        const res = await bucket.remove(key);
        if (res.ok || res.status === 404) { removed++; inBucket.delete(key); }
        else failures.push({ file: key, failure: `R2 would not remove it (HTTP ${res.status})` });
    }

    if (unanswered) {
        files.forEach((f) => { delete list[f].copied; });
        annotate('Videos not copied', `${shared.MEDIA_HOST} did not answer for ${probe} (${unanswered}), so every video plays from Supabase, and nothing more is copied until it does.`);
    }
    for (const { file, failure } of failures.sort((a, b) => a.file.localeCompare(b.file))) {
        annotate('Video not copied', `${file}: ${failure}. It plays from Supabase.`);
    }

    const text = JSON.stringify(list, null, 2) + '\n';
    if (text !== before) fs.writeFileSync(LIST_PATH, text);
    console.log(`video copies: ${files.length} videos (${copied} copied, ${already} already, ${failures.length} failed, ${removed} removed${left ? `, ${left} left for the next run` : ''})`);
})().catch((err) => {
    console.error(`copy-videos failed: ${err.stack || err.message}`);
    process.exit(1);
});
