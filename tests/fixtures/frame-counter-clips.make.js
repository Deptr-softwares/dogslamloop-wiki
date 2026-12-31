/**
 * Makes the Frame Counter's test recordings, frame-counter-60fps.webm,
 * frame-counter-dropped.webm, frame-counter-repeats.webm and frame-counter-30fps.webm.
 * Run by hand when they need to change, all or one by name:
 *   node tests/fixtures/frame-counter-clips.make.js [frame-counter-30fps.webm]
 * Nothing in the suite runs it: the files are committed.
 *
 * Each is at exactly 60 frames a second, 320x180, VP8, a keyframe every half second,
 * but the 30 fps one, which is the 60 fps one's two seconds recorded at 30: its frame k
 * shows what game frame 2k would, so each of its frames fills two of the game's.
 *
 * The first two are 120 frames. A frame shows its own number as eight squares along the
 * top (white is 1, the left square the highest bit), and a white bar that moves 4px a
 * frame, so no two frames look alike. The dropped one repeats frame 39 where frame 40
 * would be, as a recording does when the game or the recorder misses a frame: its frame
 * 40 reads 39. The stutter one is the 60 fps one held still from frame 10 to 40 (11 to
 * 40 show frame 10), and repeating frames 69, 79, 89, 99 and 109 where 70 to 110 would
 * be: a still stretch, then a few drops on their own.
 *
 * The repeats one is 480 frames of one move done four times, pressed on frames 40, 160,
 * 290 and 400, with standing still between. The move is 23 frames: 8 of Startup (an arm
 * growing out of a grey body; on the press it has not started, so the press looks like
 * standing still), 3 Active (the arm out with a fist, a little lower each frame) and 12
 * of Recovery (the arm going back). A small square along the bottom moves 8px a frame, so
 * no two frames in a row are the same.
 *
 * The browser's own encoder (WebCodecs) writes the frames at their exact times, which a
 * MediaRecorder cannot promise, and the few lines below put them in a WebM.
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('@playwright/test');

const CLIPS = [
    { name: 'frame-counter-60fps.webm', kind: 'count', frames: 120 },
    { name: 'frame-counter-dropped.webm', kind: 'count', frames: 120, duplicate: { at: 40, of: 39 } },
    { name: 'frame-counter-repeats.webm', kind: 'repeats', frames: 480, presses: [40, 160, 290, 400] },
    { name: 'frame-counter-30fps.webm', kind: 'count', frames: 60, fps: 30, every: 2 },
    { name: 'frame-counter-stutter.webm', kind: 'count', frames: 120, still: [10, 40], drops: [70, 80, 90, 100, 110] },
];

// What the page runs: draw, encode, and hand back the chunks.
async function encode(clip) {
    const canvas = new OffscreenCanvas(320, 180);
    const g = canvas.getContext('2d');
    const counting = (n) => {
        g.fillStyle = '#202020';
        g.fillRect(0, 0, 320, 180);
        for (let bit = 0; bit < 8; bit++) {
            g.fillStyle = (n >> (7 - bit)) & 1 ? '#ffffff' : '#000000';
            g.fillRect(8 + bit * 38, 8, 30, 30);
        }
        g.fillStyle = '#ffffff';
        g.fillRect((n * 4) % 300, 80, 20, 90);
    };
    const repeating = (n) => {
        g.fillStyle = '#202020';
        g.fillRect(0, 0, 320, 180);
        g.fillStyle = '#ffffff';
        g.fillRect((n * 8) % 312, 168, 8, 8);
        g.fillStyle = '#c0c0c0';
        g.fillRect(60, 60, 30, 90);
        const press = clip.presses.filter(p => p <= n).pop();
        const j = press === undefined ? -1 : n - press;
        if (j < 0 || j >= 23) return;
        let arm = 0;
        if (j < 8) arm = j * 6;
        else if (j < 11) arm = 90;
        else arm = 90 - (j - 10) * 7;
        g.fillRect(90, 90, arm, 10);
        if (j >= 8 && j < 11) {
            g.fillStyle = '#ff4040';
            g.fillRect(170, 85 + (j - 8) * 3, 20, 20);
        }
    };
    const draw = clip.kind === 'repeats' ? repeating : counting;
    const chunks = [];
    const encoder = new VideoEncoder({
        output: (chunk) => {
            const data = new Uint8Array(chunk.byteLength);
            chunk.copyTo(data);
            chunks.push({ time: chunk.timestamp, key: chunk.type === 'key', data: Array.from(data) });
        },
        error: (e) => { throw e; },
    });
    const fps = clip.fps || 60;
    encoder.configure({ codec: 'vp8', width: 320, height: 180, bitrate: 2000000, framerate: fps });
    for (let i = 0; i < clip.frames; i++) {
        let n = clip.duplicate && i === clip.duplicate.at ? clip.duplicate.of : i;
        if (clip.still && i > clip.still[0] && i <= clip.still[1]) n = clip.still[0];
        if (clip.drops && clip.drops.includes(i)) n = i - 1;
        draw(n * (clip.every || 1));
        const frame = new VideoFrame(canvas, { timestamp: Math.round(i * 1e6 / fps), duration: Math.round(1e6 / fps) });
        encoder.encode(frame, { keyFrame: i % (fps / 2) === 0 });
        frame.close();
    }
    await encoder.flush();
    return chunks;
}

// --- WebM: an EBML header, then one Segment with Info, Tracks and one Cluster.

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

function webm(chunks, frames, fps) {
    const header = el(0x1A45DFA3, [
        ...uint(0x4286, 1), ...uint(0x42F7, 1), ...uint(0x42F2, 4), ...uint(0x42F3, 8),
        ...str(0x4282, 'webm'), ...uint(0x4287, 2), ...uint(0x4285, 2),
    ]);
    const info = el(0x1549A966, [
        ...uint(0x2AD7B1, 1000000), ...str(0x4D80, 'frame-counter-clips'), ...str(0x5741, 'frame-counter-clips'),
        ...float(0x4489, frames * 1000 / fps),
    ]);
    const tracks = el(0x1654AE6B, el(0xAE, [
        ...uint(0xD7, 1), ...uint(0x73C5, 1), ...uint(0x83, 1), ...str(0x86, 'V_VP8'),
        ...uint(0x23E383, Math.round(1e9 / fps)),
        ...el(0xE0, [...uint(0xB0, 320), ...uint(0xBA, 180)]),
    ]));
    // One Cluster, as ffmpeg writes a clip this short (it starts another every 5 seconds).
    // With one per keyframe, Firefox showed the next frame on the last one of each. A
    // block's time is 16 bits of milliseconds from the Cluster's, so a clip stays under
    // 32 seconds.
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
    const only = process.argv[2];
    for (const clip of CLIPS) {
        if (only && clip.name !== only) continue;
        const chunks = await page.evaluate(encode, clip);
        const file = path.join(__dirname, clip.name);
        fs.writeFileSync(file, webm(chunks, clip.frames, clip.fps || 60));
        console.log(`${clip.name}: ${chunks.length} frames, ${fs.statSync(file).size} bytes`);
    }
    await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
