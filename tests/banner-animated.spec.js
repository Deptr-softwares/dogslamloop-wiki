// Hover banners that move (v1.4, owner's list, 2026-12-17): "Make animated hover banner
// for characters. I am pretty sure you can make animated WebP, but the request is asking
// for GIF, as well as WebM to be usable there." The nightly job makes one animated WebP of
// any of them (scripts/animate-to-webp.js), with its first frame beside it as a still.
//
// The clips in tests/fixtures/ are 160x120 and go red, green, blue, 0.4 seconds each, with
// 15 pixels of black above and below, which is exactly what a cut to 16:9 takes off.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');
const { mirrorFolder } = require('./helpers/banner-mirror-run.js');

const STORE = 'https://example.supabase.co/storage/v1/object/public/wiki-media';
const clip = (name) => fs.readFileSync(path.join(__dirname, 'fixtures', name));
const row = (pageId, file, more = {}) => ({ page_id: pageId, desc_data: { profile: { banner: `${STORE}/${file}` }, ...more } });

// A recorder that stops without going back to the top of its file leaves the length out. The
// clip with that field (Duration, 7 bytes) turned into one every reader passes over (Void).
function withoutLength(webm) {
  const out = Buffer.from(webm);
  const at = out.indexOf(Buffer.from('448984', 'hex'));
  if (at < 0) throw new Error('the clip has no length to take out');
  out.set([0xEC, 0x85, 0, 0, 0, 0, 0], at);
  return out;
}

// The GIF with green see-through, and each frame cleared before the next: its second frame
// is nothing at all.
function withoutGreen(gif) {
  const frame = Buffer.from('21f9040028000000', 'hex');
  const out = Buffer.from(gif);
  for (let at = out.indexOf(frame); at >= 0; at = out.indexOf(frame, at)) out.set([0x21, 0xF9, 4, 9, 0x28, 0, 2, 0], at);
  if (out.equals(gif)) throw new Error('no frame of the GIF was changed');
  return out;
}

// What a WebP shows, read by the browser: its size, how long it runs, how many frames it
// has, and the color in the top corner and the middle at a moment.
async function read(page, bytes, moments = []) {
  if (page.url() === 'about:blank') await page.goto('/robots.txt'); // ImageDecoder wants a secure page
  return page.evaluate(async ({ data, moments }) => {
    const decoder = new ImageDecoder({ data: Uint8Array.from(atob(data), c => c.charCodeAt(0)), type: 'image/webp' });
    await decoder.tracks.ready;
    await decoder.completed;
    const { frameCount, repetitionCount } = decoder.tracks.selectedTrack;
    const out = { frames: frameCount, loops: repetitionCount === Infinity, seconds: 0, colors: [] };
    const nameOf = ([r, g, b, a]) => (a === 0 ? 'clear' : '') || ['red', 'green', 'blue'].find((_, i) => [r, g, b].every((v, j) => (i === j ? v > 180 : v < 80))) || `${r},${g},${b}`;
    for (let i = 0; i < frameCount; i++) {
      const { image } = await decoder.decode({ frameIndex: i });
      const until = out.seconds + (image.duration || 0) / 1e6;
      const c = new OffscreenCanvas(image.displayWidth, image.displayHeight).getContext('2d');
      c.drawImage(image, 0, 0);
      const at = (x, y) => nameOf(c.getImageData(x, y, 1, 1).data);
      const seen = [at(2, 2), at(image.displayWidth >> 1, image.displayHeight >> 1)];
      moments.filter(m => (m >= out.seconds && m < until) || frameCount === 1).forEach(() => out.colors.push(seen[0] === seen[1] ? seen[0] : seen.join(' / ')));
      out.size = `${image.displayWidth}x${image.displayHeight}`;
      out.seconds = until;
      image.close();
    }
    return out;
  }, { data: bytes.toString('base64'), moments });
}

test('a GIF, a WebM, a video under the wrong name and an animated WebP each become one that moves, with a still', async ({ page }) => {
  test.setTimeout(90000);
  const state = { modes: [{ id: 'base' }, { id: 'ultimate' }] };
  const m = mirrorFolder({
    rows: [
      row('a_gif', 'moving.gif'),
      row('a_clear_gif', 'clear.gif'),
      row('a_webm', 'moving.webm'),
      row('a_recording', 'recording.webm'),
      // H.264 under a .webm name, which the Media Library takes.
      row('a_wrong_name', 'moving-h264.webm'),
      { ...row('a_webp', 'moving.webp', { modeData: { ultimate: { profile: { banner: `${STORE}/moving.gif` } } } }), ...state },
    ],
    served: {
      'moving.gif': clip('banner-moving.gif'), 'clear.gif': withoutGreen(clip('banner-moving.gif')), 'moving.webm': clip('banner-moving.webm'),
      'recording.webm': withoutLength(clip('banner-moving.webm')), 'moving-h264.webm': clip('banner-moving-h264.webm'), 'moving.webp': clip('banner-moving.webp'),
    },
  });
  try {
    const run = m.run();
    expect(run.status, `${run.stdout}${run.stderr}`).toBe(0);
    expect(run.stdout).not.toContain('::warning');

    const manifest = JSON.parse(m.manifest());
    const both = (name) => ({ image: `medias/banners/${name}.webp`, still: `medias/banners/${name}.still.webp`, etag: expect.stringMatching(/^"[0-9a-f]{32}"$/) });
    expect(manifest).toEqual({
      a_gif: both('a_gif'), a_clear_gif: both('a_clear_gif'), a_webm: both('a_webm'), a_recording: both('a_recording'), a_wrong_name: both('a_wrong_name'),
      a_webp: { ...both('a_webp'), modes: { ultimate: both('a_webp--ultimate') } },
    });
    for (const name of ['a_gif', 'a_clear_gif', 'a_webm', 'a_recording', 'a_wrong_name', 'a_webp', 'a_webp--ultimate']) {
      const moving = await read(page, m.bytes(`${name}.webp`), [0.2, 0.6, 1]);
      expect(moving, name).toMatchObject({ loops: true, size: '160x90', colors: ['red', name === 'a_clear_gif' ? 'clear' : 'green', 'blue'] });
      expect(Math.abs(moving.seconds - 1.2), `${name} runs ${moving.seconds} s`).toBeLessThan(0.2);
      const still = await read(page, m.bytes(`${name}.still.webp`), [0]);
      expect(still, `${name}'s still`).toMatchObject({ frames: 1, size: '160x90', colors: ['red'] });
    }
    // Three pictures in the GIF, three in the file: one that stays up is written once.
    expect((await read(page, m.bytes('a_gif.webp'))).frames).toBe(3);
    // Already small enough, so it is the editor's own file.
    expect(m.bytes('a_webp.webp').equals(clip('banner-moving.webp'))).toBe(true);

    const check = m.run('--check');
    expect(check.status, `${check.stdout}${check.stderr}`).toBe(0);
  } finally {
    m.done();
  }
});

// A slow machine says a seek is done before there is a frame to draw. The banner then
// opened on nothing, and its still was empty.
test('a video\'s frames are drawn once they are up, not when the seek says it is done', async ({ page }) => {
  test.setTimeout(90000);
  const m = mirrorFolder({
    rows: [row('a_recording', 'recording.webm'), row('a_wrong_name', 'moving-h264.webm')],
    served: { 'recording.webm': withoutLength(clip('banner-moving.webm')), 'moving-h264.webm': clip('banner-moving-h264.webm') },
    lateFrames: true,
  });
  try {
    const run = m.run();
    expect(run.status, `${run.stdout}${run.stderr}`).toBe(0);
    expect(run.stdout).not.toContain('::warning');
    for (const name of ['a_recording', 'a_wrong_name']) {
      expect(await read(page, m.bytes(`${name}.still.webp`), [0]), `${name}'s still`).toMatchObject({ colors: ['red'] });
      expect(await read(page, m.bytes(`${name}.webp`), [0, 0.2, 0.6, 1]), name).toMatchObject({ colors: ['red', 'red', 'green', 'blue'] });
    }
  } finally {
    m.done();
  }
});

test('a banner that moves is made again only when its file changed, and a still one leaves nothing behind', async ({ page }) => {
  test.setTimeout(90000);
  const m = mirrorFolder({ rows: [row('alpha', 'moving.gif')], served: { 'moving.gif': clip('banner-moving.gif') } });
  try {
    expect(m.run().status).toBe(0);
    expect(m.asked()).toEqual(['GET moving.gif']);
    const before = m.manifest();

    const second = m.run();
    expect(second.stdout).toContain('1 banners (0 changed, 0 removed)');
    expect(m.asked(), 'the file itself is not fetched again').toEqual(['HEAD moving.gif']);
    expect(m.manifest()).toBe(before);

    // Another clip uploaded under the same name.
    m.serve('moving.gif', clip('banner-moving.webm'));
    expect(m.run().stdout).toContain('1 banners (');
    expect(m.asked()).toEqual(['HEAD moving.gif', 'GET moving.gif']);
    expect(m.manifest()).not.toBe(before);
    expect((await read(page, m.bytes('alpha.webp'))).frames).toBeGreaterThan(3);

    // Then a picture that does not move.
    m.serve('moving.gif', Buffer.from('RIFF0000WEBPa still one'));
    expect(m.run().status).toBe(0);
    expect(JSON.parse(m.manifest())).toEqual({ alpha: { image: 'medias/banners/alpha.gif' } });
    expect(fs.readdirSync(m.at('medias', 'banners'))).toEqual(['alpha.gif']);
  } finally {
    m.done();
  }
});

test('one that cannot be read keeps its last good pair, and a new one is named in a warning', () => {
  const broken = Buffer.concat([Buffer.from('1a45dfa3', 'hex'), Buffer.from('not a video after all')]);
  const good = { image: 'medias/banners/had_one.webp', still: 'medias/banners/had_one.still.webp', etag: '"old"' };
  const m = mirrorFolder({
    rows: [row('had_one', 'broken.webm'), row('never_had', 'broken.webm')],
    previous: { had_one: good }, files: ['had_one.webp', 'had_one.still.webp'],
    served: { 'broken.webm': broken },
  });
  try {
    const run = m.run();
    expect(run.status, `${run.stdout}${run.stderr}`).toBe(0);
    expect(JSON.parse(m.manifest())).toEqual({ had_one: good });
    expect(m.file('had_one.webp')).toBe('old had_one.webp');
    expect(m.file('had_one.still.webp')).toBe('old had_one.still.webp');
    const warnings = run.stdout.split('\n').filter(l => l.startsWith('::warning'));
    expect(warnings).toHaveLength(2);
    expect(warnings[0]).toContain('had_one: the browser could not decode it');
    expect(warnings[0]).toContain('kept the last good copy');
    expect(warnings[1]).toContain('never_had: the browser could not decode it');
    expect(warnings[1]).toContain('no banner until it is fixed');
  } finally {
    m.done();
  }
});

// The job is stopped at 30 minutes and then publishes nothing at all, so a night with a lot
// of new clips makes some and leaves the rest.
test('a run out of time leaves the rest for the next one, and publishes what it has', async ({ page }) => {
  test.setTimeout(90000);
  const good = { image: 'medias/banners/c_had_one.webp' };
  const m = mirrorFolder({
    rows: [row('a_first', 'moving.gif'), row('b_second', 'moving.gif'), row('c_had_one', 'moving.gif'), row('d_gif', 'moving.gif'), row('e_webm', 'moving.webm')],
    previous: { c_had_one: good }, files: ['c_had_one.webp'],
    served: { 'moving.gif': clip('banner-moving.gif'), 'moving.webm': clip('banner-moving.webm') },
    rushed: true,
  });
  try {
    const run = m.run();
    expect(run.status, `${run.stdout}${run.stderr}`).toBe(0);
    const manifest = JSON.parse(m.manifest());
    expect(Object.keys(manifest)).toEqual(['a_first', 'b_second', 'c_had_one', 'd_gif']);
    expect(manifest.a_first.still).toBeTruthy();
    expect(manifest.b_second.still).toBeTruthy();
    // No time left: the last good copy, else a picture's first frame, else nothing.
    expect(manifest.c_had_one).toEqual(good);
    expect(m.file('c_had_one.webp'), 'not its new one\'s first frame').toBe('old c_had_one.webp');
    expect(manifest.d_gif).toEqual({ image: 'medias/banners/d_gif.webp' });
    expect((await read(page, m.bytes('d_gif.webp'), [0])).frames).toBe(1);
    const warnings = run.stdout.split('\n').filter(l => l.startsWith('::warning'));
    for (const id of ['c_had_one', 'd_gif', 'e_webm']) expect(warnings.filter(l => l.includes(`${id}: this run has no time left`)), id).toHaveLength(1);
  } finally {
    m.done();
  }
});

// A GIF of noise, which no encoder makes small: 256 greys, its LZW codes cleared before
// they grow past nine bits.
function noisyGif(width, height, count) {
  const u16 = (n) => [n & 255, n >> 8];
  const parts = [Buffer.from('GIF89a'), Buffer.from([...u16(width), ...u16(height), 0xF7, 0, 0]),
    Buffer.from(Array.from({ length: 256 }, (_, i) => [i, i, i]).flat())];
  let seed = 7;
  for (let f = 0; f < count; f++) {
    parts.push(Buffer.from([0x21, 0xF9, 4, 0, ...u16(7), 0, 0, 0x2C, 0, 0, 0, 0, ...u16(width), ...u16(height), 0, 8]));
    const data = [];
    let bits = 0, held = 0;
    const put = (code) => { bits |= code << held; held += 9; while (held >= 8) { data.push(bits & 255); bits >>= 8; held -= 8; } };
    for (let i = 0; i < width * height; i++) {
      if (i % 250 === 0) put(256);
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      put((seed >> 16) & 255);
    }
    put(257);
    if (held) data.push(bits & 255);
    for (let i = 0; i < data.length; i += 255) parts.push(Buffer.from([Math.min(255, data.length - i)]), Buffer.from(data.slice(i, i + 255)));
    parts.push(Buffer.from([0]));
  }
  return Buffer.concat([...parts, Buffer.from([0x3B])]);
}

test('a heavy one loses quality, not frames, until it is under 400 KB, and one that never is shows its first frame', async ({ page }) => {
  test.setTimeout(90000);
  const m = mirrorFolder({
    rows: [row('heavy', 'noise.gif'), row('too_heavy', 'more.gif')],
    served: { 'noise.gif': noisyGif(320, 180, 12), 'more.gif': noisyGif(320, 180, 24) },
  });
  try {
    const run = m.run();
    expect(run.status, `${run.stdout}${run.stderr}`).toBe(0);
    const warnings = run.stdout.split('\n').filter(l => l.startsWith('::warning'));
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(/too_heavy: it is still \d+ KB at the lowest quality\. It shows its first frame\./);

    const made = m.bytes('heavy.webp');
    expect(made.length).toBeLessThanOrEqual(400 * 1024);
    expect(made.length, 'and no smaller than it has to be').toBeGreaterThan(200 * 1024);
    expect(await read(page, made)).toMatchObject({ frames: 12, size: '320x180' });
    expect(await read(page, m.bytes('too_heavy.webp'))).toMatchObject({ frames: 1 });
    expect(JSON.parse(m.manifest()).too_heavy).toEqual({ image: 'medias/banners/too_heavy.webp' });
  } finally {
    m.done();
  }
});
