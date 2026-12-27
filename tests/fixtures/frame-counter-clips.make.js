/**
 * Makes the Frame Counter's two test recordings, frame-counter-60fps.webm and
 * frame-counter-dropped.webm. Run by hand when they need to change:
 *   node tests/fixtures/frame-counter-clips.make.js
 * Nothing in the suite runs it: the files are committed.
 *
 * Each is 120 frames at exactly 60 a second, 320x180, VP8, a keyframe every 30. A frame
 * shows its own number as eight squares along the top (white is 1, the left square the
 * highest bit), and a white bar that moves 4px a frame, so no two frames look alike. The
 * dropped one repeats frame 39 where frame 40 would be, as a recording does when the
 * game or the recorder misses a frame: its frame 40 reads 39.
 *
 * The browser's own encoder (WebCodecs) writes the frames at their exact times, which a
 * MediaRecorder cannot promise, and the few lines below put them in a WebM.
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('@playwright/test');

const FRAMES = 120;
const DUPLICATE = { at: 40, of: 39 };

// What the page runs: draw, encode, and hand back the chunks.
async function encode({ frames, duplicate }) {
    const canvas = new OffscreenCanvas(320, 180);
    const g = canvas.getContext('2d');
    const draw = (n) => {
        g.fillStyle = '#202020';
        g.fillRect(0, 0, 320, 180);
        for (let bit = 0; bit < 8; bit++) {
            g.fillStyle = (n >> (7 - bit)) & 1 ? '#ffffff' : '#000000';
            g.fillRect(8 + bit * 38, 8, 30, 30);
        }
        g.fillStyle = '#ffffff';
        g.fillRect((n * 4) % 300, 80, 20, 90);
    };
    const chunks = [];
    const encoder = new VideoEncoder({
        output: (chunk) => {
            const data = new Uint8Array(chunk.byteLength);
            chunk.copyTo(data);
            chunks.push({ time: chunk.timestamp, key: chunk.type === 'key', data: Array.from(data) });
        },
        error: (e) => { throw e; },
    });
    encoder.configure({ codec: 'vp8', width: 320, height: 180, bitrate: 2000000, framerate: 60 });
    for (let i = 0; i < frames; i++) {
        draw(duplicate && i === duplicate.at ? duplicate.of : i);
        const frame = new VideoFrame(canvas, { timestamp: Math.round(i * 1e6 / 60), duration: Math.round(1e6 / 60) });
        encoder.encode(frame, { keyFrame: i % 30 === 0 });
        frame.close();
    }
    await encoder.flush();
    return chunks;
}

// --- WebM: an EBML header, then one Segment with Info, Tracks and a Cluster per keyframe.

function vint(n) {
    // Sizes as 8-byte EBML numbers: always valid, a few bytes longer than they need be.
    const out = [0x01];
    for (let i = 6; i >= 0; i--) out.push(Math.floor(n / 2 ** (8 * i)) & 0xff);
    return out;
}
const idBytes = (id) => { const out = []; for (let v = id; v > 0; v = Math.floor(v / 256)) out.unshift(v & 0xff); return out; };
const el = (id, body) => [...idBytes(id), ...vint(body.length), ...body];
const uint = (id, n) => { const b = []; for (let v = n; b.length === 0 || v > 0; v = Math.floor(v / 256)) b.unshift(v & 0xff); return el(id, b); };
const str = (id, s) => el(id, [...Buffer.from(s, 'ascii')]);
const float = (id, x) => { const b = Buffer.alloc(8); b.writeDoubleBE(x); return el(id, [...b]); };

function webm(chunks) {
    const header = el(0x1A45DFA3, [
        ...uint(0x4286, 1), ...uint(0x42F7, 1), ...uint(0x42F2, 4), ...uint(0x42F3, 8),
        ...str(0x4282, 'webm'), ...uint(0x4287, 2), ...uint(0x4285, 2),
    ]);
    const info = el(0x1549A966, [
        ...uint(0x2AD7B1, 1000000), ...str(0x4D80, 'frame-counter-clips'), ...str(0x5741, 'frame-counter-clips'),
        ...float(0x4489, FRAMES * 1000 / 60),
    ]);
    const tracks = el(0x1654AE6B, el(0xAE, [
        ...uint(0xD7, 1), ...uint(0x73C5, 1), ...uint(0x83, 1), ...str(0x86, 'V_VP8'),
        ...uint(0x23E383, Math.round(1e9 / 60)),
        ...el(0xE0, [...uint(0xB0, 320), ...uint(0xBA, 180)]),
    ]));
    // One Cluster, as ffmpeg writes a clip this short (it starts another every 5 seconds).
    // With one per keyframe, Firefox showed the next frame on the last one of each.
    const blocks = chunks.map((chunk) => {
        const ms = Math.round(chunk.time / 1000);
        return el(0xA3, [0x81, (ms >> 8) & 0xff, ms & 0xff, chunk.key ? 0x80 : 0x00, ...chunk.data]);
    });
    const body = [...info, ...tracks, ...el(0x1F43B675, [...uint(0xE7, 0), ...blocks.flat()])];
    return Buffer.from([...header, ...el(0x18538067, body)]);
}

(async () => {
    const browser = await chromium.launch();
    const page = await browser.newPage();
    // WebCodecs is only on a secure page, which about:blank is not.
    await page.route('https://clips.test/', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>clips</title>' }));
    await page.goto('https://clips.test/');
    for (const [name, duplicate] of [['frame-counter-60fps.webm', null], ['frame-counter-dropped.webm', DUPLICATE]]) {
        const chunks = await page.evaluate(encode, { frames: FRAMES, duplicate });
        const file = path.join(__dirname, name);
        fs.writeFileSync(file, webm(chunks));
        console.log(`${name}: ${chunks.length} frames, ${fs.statSync(file).size} bytes`);
    }
    await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
