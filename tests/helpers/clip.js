// The smallest clip in the repo (under half a MB), answered from
// disk with ranges: without them a video cannot be sought. Every address under /__clip__/
// is this file, so a page can hold several clips.
const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, '..', '..', 'medias', 'videos', 'example-video5.webm');
const CLIP = 'https://clips.test/__clip__/combo.webm';
let bytes = null;

async function serveClips(page) {
    if (!bytes) bytes = fs.readFileSync(FILE);
    await page.route('**/__clip__/**', (route) => {
        const [, from, to] = /bytes=(\d*)-(\d*)/.exec(route.request().headers().range || '') || [];
        const start = Number(from) || 0;
        const end = to ? Number(to) : bytes.length - 1;
        const part = bytes.subarray(start, end + 1);
        return route.fulfill({
            status: 206, body: part,
            headers: {
                'Content-Type': 'video/webm', 'Content-Length': String(part.length), 'Accept-Ranges': 'bytes',
                'Content-Range': `bytes ${start}-${end}/${bytes.length}`, 'Access-Control-Allow-Origin': '*',
            },
        });
    });
}

module.exports = { CLIP, serveClips };
