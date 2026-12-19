/**
 * Makes an animated WebP of a GIF, an animated WebP or a video, with its first frame as
 * a still beside it: the hover banners that move. An animated WebP is the one form the
 * roster's popup, a page's Discord preview and an <img> all take.
 * The frames are read and encoded in the browser shrink-to-webp.js starts; nothing in
 * Playwright's Chromium writes an animated WebP, so they are joined here.
 * @since v1.4
 * @touches scripts/shrink-to-webp.js (its browser), scripts/fetch-banners.js (calls it)
 * @watch the type comes from the bytes, never the name: an H.264 clip named .webm is
 *   common in the bucket
 * @see docs/home.md
 */
const { inBrowser, isWebp } = require('./shrink-to-webp');

// The roster's popup is 360px wide. Each step is a width and a quality, tried in turn until
// the file is under the size: a clip of the game fits somewhere from the third to the last.
const FPS = 15;
const MAX_SECONDS = 4;
const MAX_ANIMATED_BYTES = 400 * 1024;
const STEPS = [[640, 0.75], [640, 0.6], [640, 0.45], [640, 0.3], [480, 0.4], [480, 0.25]];

/** What moves in these bytes, as a media type, or null for a picture. A GIF may have one frame. */
function movingType(buf) {
    const said = buf.toString('latin1', 0, 12);
    if (said.startsWith('GIF8')) return 'image/gif';
    // A WebP says it is animated in the flags of its first chunk.
    if (isWebp(buf)) return buf.toString('latin1', 12, 16) === 'VP8X' && buf[20] & 0x02 ? 'image/webp' : null;
    if (said.startsWith('\x1a\x45\xdf\xa3')) return 'video/webm';
    return said.slice(4, 8) === 'ftyp' ? 'video/mp4' : null;
}

// In the browser. The frames showing at each fifteenth of a second, cut to 16:9 as the
// popup cuts them, then encoded at each step until they fit. null: there is one frame.
async function framesOf({ data, type, fps, maxSeconds, maxBytes, steps }) {
    const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0));
    const shots = []; // { picture, from, to }, in seconds
    const keep = async (frame, width, height, from, to) => {
        const cutWidth = Math.min(width, height * 16 / 9);
        const cutHeight = cutWidth * 9 / 16;
        const w = Math.max(2, Math.round(Math.min(steps[0][0], cutWidth)));
        const canvas = new OffscreenCanvas(w, Math.max(2, Math.round(w * 9 / 16)));
        const ctx = canvas.getContext('2d');
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(frame, (width - cutWidth) / 2, (height - cutHeight) / 2, cutWidth, cutHeight, 0, 0, canvas.width, canvas.height);
        shots.push({ picture: canvas.transferToImageBitmap(), from, to });
    };

    if (type.startsWith('image/')) {
        const decoder = new ImageDecoder({ data: bytes, type });
        await decoder.tracks.ready;
        await decoder.completed;
        const count = decoder.tracks.selectedTrack.frameCount;
        if (count < 2) return null;
        // A frame that shows at no fifteenth is passed over; one that shows at several
        // stays up for them.
        let start = 0;
        for (let i = 0; i < count && start < maxSeconds; i++) {
            const { image } = await decoder.decode({ frameIndex: i });
            const end = Math.min(maxSeconds, start + (image.duration || 1e5) / 1e6);
            const from = Math.round(start * fps) / fps;
            const to = Math.round(end * fps) / fps;
            if (to > from) await keep(image, image.displayWidth, image.displayHeight, from, to);
            image.close();
            start = end;
        }
    } else {
        const video = document.createElement('video');
        video.muted = true;
        video.preload = 'auto';
        const reach = (what, start) => new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error(`it was still waiting for ${what} after 20 seconds`)), 20000);
            video.addEventListener('error', () => { clearTimeout(timer); reject(new Error(`the browser could not decode it (media error ${video.error && video.error.code})`)); }, { once: true });
            start(() => { clearTimeout(timer); resolve(); });
        });
        // "seeked" can come before there is a frame to draw, and what is drawn then is
        // empty: the frame is up once it has been shown as well.
        const seek = (time) => reach('a frame', (done) => {
            let left = 2;
            const one = () => { if (--left === 0) done(); };
            video.addEventListener('seeked', one, { once: true });
            video.requestVideoFrameCallback(one);
            video.currentTime = time;
        });
        await reach('its start', (done) => {
            video.addEventListener('loadeddata', done, { once: true });
            video.src = URL.createObjectURL(new Blob([bytes]));
        });
        if (!video.videoWidth) throw new Error('it has no picture');
        // A recorded WebM does not say how long it is until its end is reached.
        if (!Number.isFinite(video.duration)) await seek(1e9);
        const count = Math.max(1, Math.round(Math.min(maxSeconds, video.duration) * fps));
        for (let i = 0; i < count; i++) {
            // The middle of its fifteenth, where no rounding can show the one before.
            await seek(Math.min((i + 0.5) / fps, video.duration));
            await keep(video, video.videoWidth, video.videoHeight, i / fps, (i + 1) / fps);
        }
    }
    if (!shots.length) throw new Error('no frame of it could be read');

    const encode = async (picture, width, quality) => {
        const scale = Math.min(1, width / picture.width);
        const canvas = new OffscreenCanvas(Math.round(picture.width * scale), Math.round(picture.height * scale));
        const ctx = canvas.getContext('2d');
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(picture, 0, 0, canvas.width, canvas.height);
        const blob = await canvas.convertToBlob({ type: 'image/webp', quality });
        if (blob.type !== 'image/webp') throw new Error(`the browser wrote ${blob.type}, not image/webp`);
        return { webp: new Uint8Array(await blob.arrayBuffer()), width: canvas.width, height: canvas.height };
    };
    // A still WebP's picture: what is see-through in it, then its colors, one after the
    // other. Not the header or the color profile before them, which a frame does not carry.
    const pictureOf = (webp) => {
        let from = 0;
        for (let at = 12; at + 8 <= webp.length;) {
            const id = String.fromCharCode(...webp.subarray(at, at + 4));
            const length = new DataView(webp.buffer).getUint32(at + 4, true);
            const end = at + 8 + length + (length & 1);
            if (id === 'ALPH') from = at;
            if (id === 'VP8 ' || id === 'VP8L') return webp.slice(from || at, end);
            at = end;
        }
        throw new Error('the browser wrote a WebP with no picture in it');
    };
    const base64 = (view) => {
        let binary = '';
        for (let i = 0; i < view.length; i += 0x8000) binary += String.fromCharCode(...view.subarray(i, i + 0x8000));
        return btoa(binary);
    };
    let smallest = Infinity;
    for (const [width, quality] of steps) {
        const made = [];
        for (const { picture } of shots) {
            const still = await encode(picture, width, quality);
            made.push({ ...still, webp: pictureOf(still.webp) });
        }
        // What joinFrames adds: its header, and a frame's own.
        const size = made.reduce((sum, { webp }) => sum + webp.length + 24, 44);
        smallest = Math.min(smallest, size);
        if (size > maxBytes) continue;
        return {
            width: made[0].width,
            height: made[0].height,
            still: base64((await encode(shots[0].picture, steps[0][0], 0.9)).webp),
            frames: made.map(({ webp }, i) => ({
                picture: base64(webp), ms: Math.round(shots[i].to * 1000) - Math.round(shots[i].from * 1000),
            })),
        };
    }
    throw new Error(`it is still ${Math.round(smallest / 1024)} KB at the lowest quality`);
}

const u24 = (n) => Buffer.from([n & 255, (n >> 8) & 255, (n >> 16) & 255]);
function chunk(id, ...parts) {
    const body = Buffer.concat(parts);
    const size = Buffer.alloc(4);
    size.writeUInt32LE(body.length);
    return Buffer.concat([Buffer.from(id, 'latin1'), size, body, Buffer.alloc(body.length & 1)]);
}

/**
 * One animated WebP, looping, of WebP pictures the same size. Each covers the last one
 * whole, so a see-through frame shows nothing of the one before.
 * The layout: https://developers.google.com/speed/webp/docs/riff_container
 */
function joinFrames(frames, width, height) {
    const size = [u24(width - 1), u24(height - 1)];
    const seeThrough = frames.some(({ picture }) => picture.toString('latin1', 0, 4) === 'ALPH') ? 0x10 : 0;
    const joined = frames.map(({ picture, ms }) => chunk('ANMF', u24(0), u24(0), ...size, u24(ms), Buffer.from([0x02]), picture));
    const header = chunk('VP8X', Buffer.from([0x02 | seeThrough, 0, 0, 0]), ...size);
    return chunk('RIFF', Buffer.from('WEBP', 'latin1'), header, chunk('ANIM', Buffer.alloc(6)), ...joined);
}

/**
 * { image, still } of something that moves, both WebP, or null when it has one frame.
 * An animated WebP already under the size is kept as it is.
 */
async function animateToWebp(buf, type) {
    const made = await inBrowser(framesOf, {
        data: buf.toString('base64'), type, fps: FPS, maxSeconds: MAX_SECONDS, maxBytes: MAX_ANIMATED_BYTES, steps: STEPS,
    });
    if (!made) return null;
    const frames = made.frames.map(({ picture, ms }) => ({ picture: Buffer.from(picture, 'base64'), ms }));
    return {
        image: type === 'image/webp' && buf.length <= MAX_ANIMATED_BYTES ? buf : joinFrames(frames, made.width, made.height),
        still: Buffer.from(made.still, 'base64'),
    };
}

module.exports = { movingType, animateToWebp };
