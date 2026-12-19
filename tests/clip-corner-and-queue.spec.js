// The corner play button on autoplaying clips (v0.20 V1), and the order clips
// load in (v0.20 V2 fix 3). Tested together because both change how a clip
// loads and plays.
//
// V1, in the owner's words: "On autoplaying video, give the option (as a small
// play button in the corner of that video) to open up a modal that play the
// video with controls on".
//
// V2 fix 3, measured on Puppet Master on 2026-09-28: clips started loading
// 300px ahead of the screen and a grid of them shared the connection, so a
// 0.31 MB clip waited 4.9s behind a 4.24 MB one. Now two start at a time,
// nearest first, from two screens ahead (one since 2026-11-19), and a loop plays only while it is on
// screen. A held response keeps a clip from ever being able to play through,
// so in these tests "started" and "downloading" are the same thing.
//
// Every clip is one committed file served through page.route, never through
// the shared dev server (media-player.spec.js has why). Supabase's REST API is
// refused, so the page renders no clips of its own: the queue belongs to the
// whole page, and one real clip in it would take a slot these tests count.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const PAGE = '/characters/Template/';
const CLIP_FILE = path.join(__dirname, '..', 'medias', 'videos', 'example-video5.webm');
const BASE = '/__clip-queue__/';

// Range-aware, for the reason media-player.spec.js gives: a plain 200 leaves a
// video unseekable, and a loop has to seek back to its start.
let clipBytes = null;
function serve(route) {
  if (!clipBytes) clipBytes = fs.readFileSync(CLIP_FILE);
  const total = clipBytes.length;
  const range = route.request().headers()['range'];
  if (!range) {
    return route.fulfill({
      status: 200,
      headers: { 'Content-Type': 'video/webm', 'Content-Length': String(total), 'Accept-Ranges': 'bytes' },
      body: clipBytes,
    });
  }
  const match = /bytes=(\d*)-(\d*)/.exec(range) || [];
  const start = match[1] ? parseInt(match[1], 10) : 0;
  const end = match[2] ? parseInt(match[2], 10) : total - 1;
  const chunk = clipBytes.slice(start, end + 1);
  return route.fulfill({
    status: 206,
    headers: {
      'Content-Type': 'video/webm',
      'Content-Length': String(chunk.length),
      'Content-Range': `bytes ${start}-${end}/${total}`,
      'Accept-Ranges': 'bytes',
    },
    body: chunk,
  });
}

// Every clip request is recorded, once per name, in the order first asked for.
// A name in `hold` gets no answer until the test releases it: a download kept
// in progress for exactly as long as the test needs.
async function boot(page, { hold = [] } = {}) {
  // `played` is what a <video> asked for; a card's first frame is fetched apart.
  const net = { requested: [], played: [], held: new Map(), holding: new Set(hold) };
  net.release = async (name) => {
    net.holding.delete(name);
    const route = net.held.get(name);
    net.held.delete(name);
    if (route) await serve(route);
  };

  await page.route('**/rest/v1/**', r => r.abort());
  await page.route(`**${BASE}**`, (route) => {
    const name = route.request().url().split('/').pop().replace(/\.webm$/, '');
    if (!net.requested.includes(name)) net.requested.push(name);
    if (route.request().resourceType() === 'media' && !net.played.includes(name)) net.played.push(name);
    if (net.holding.has(name)) { net.held.set(name, route); return; }
    return serve(route);
  });

  await page.goto(PAGE, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof window.wikiClipHTML === 'function'
    && typeof window.initLazyMedia === 'function', { timeout: 45000 });
  return net;
}

// Clips in a fixed host, each placed at a top given in screen heights, so
// where a clip sits relative to the screen is exact and the page arriving
// underneath cannot move it. Below the video modal (10050), as page content is.
async function placeClips(page, clips) {
  await page.evaluate(({ clips, base }) => {
    let host = document.getElementById('cq-host');
    if (!host) {
      host = document.createElement('div');
      host.id = 'cq-host';
      Object.assign(host.style, { position: 'fixed', top: '0', left: '0', width: '100%', height: '0', zIndex: '10000' });
      document.body.appendChild(host);
    }
    const h = window.innerHeight;
    const batch = document.createElement('div');
    clips.forEach(({ name, at, left }) => {
      const slot = document.createElement('div');
      slot.className = 'cq-slot';
      slot.dataset.name = name;
      Object.assign(slot.style, { position: 'absolute', top: `${Math.round(at * h)}px`, left: `${left || 20}px`, width: '320px' });
      slot.innerHTML = window.wikiClipHTML(`${base}${name}.webm`);
      batch.appendChild(slot);
    });
    host.appendChild(batch);
    window.initLazyMedia(batch);
  }, { clips, base: BASE });
}

const clipVideo = (page, name) => page.locator(`.cq-slot[data-name="${name}"] video`);
const moveClip = (page, name, screens) => page.evaluate(({ name, screens }) => {
  document.querySelector(`.cq-slot[data-name="${name}"]`).style.top = `${Math.round(screens * window.innerHeight)}px`;
}, { name, screens });
const isPlaying = (video) => video.evaluate(v => !v.paused && v.currentTime > 0);

// --- 4.1: THE CORNER BUTTON ---

test('every place a clip renders gives it one corner button, and each opens its own clip', async ({ page }) => {
  await boot(page);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.evaluate(async (base) => {
    const host = document.createElement('div');
    host.id = 'cq-renderers';
    Object.assign(host.style, { position: 'fixed', top: '0', left: '0', zIndex: '10000', display: 'flex', gap: '12px', padding: '12px' });
    document.body.appendChild(host);
    const slot = (name) => {
      const s = document.createElement('div');
      s.className = 'cq-slot';
      s.dataset.name = name;
      s.style.width = '240px';
      host.appendChild(s);
      return s;
    };
    const tab = (id) => document.getElementById(id) || document.body.appendChild(Object.assign(document.createElement('div'), { id }));

    // The video block.
    slot('block').innerHTML = window.generateHTMLForBlocks([{ type: 'video', src: `${base}block.webm` }], '');

    // Skill-card media, through the real card renderer.
    tab('tab-skills');
    window.cachedMasterFrameData = window.cachedMasterFrameData || {};
    window.cachedMasterFrameData.cqchar = { skills: [{ id: 's', name: 'Clip', media: { src: `${base}skill.webm` }, stats: [] }] };
    await window.loadMoveSection('cqchar', 'skills', null, 'character');
    slot('skill').appendChild(document.querySelector('#tab-skills .skill-media-wrapper'));

    // The character Gallery tab.
    tab('tab-gallery');
    window.renderCharacterGalleryTab({ gallery: [{ name: 'Idle', src: `${base}char-gallery.webm` }] });
    slot('char-gallery').appendChild(document.querySelector('#tab-gallery .gallery-card'));

    // A gallery page's card, and the home page's emote box's.
    slot('gallery').appendChild(window.characterGalleryCard({ name: 'Wave', src: `${base}gallery.webm` }));
  }, BASE);

  const modal = page.locator('#wiki-video-modal');
  for (const name of ['block', 'skill', 'char-gallery', 'gallery']) {
    const slot = page.locator(`#cq-renderers .cq-slot[data-name="${name}"]`);
    await expect(slot.locator('.wiki-clip > video'), name).toHaveCount(1);
    await expect(slot.locator('.wiki-clip > .wiki-clip-open'), name).toHaveCount(1);

    // A real click: Playwright refuses one that lands on anything else, so
    // this also proves nothing in the frame covers the button.
    await slot.locator('.wiki-clip-open').click();
    await expect(modal, name).toBeVisible();
    await expect(modal.locator('video'), name).toHaveAttribute('src', `${BASE}${name}.webm`);
    await expect(modal.locator('[data-player-toggle]'), 'the player has its controls').toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(modal).toBeHidden();
  }
  expect(errors).toEqual([]);
});

test('the player plays with sound, and the clip keeps looping under it', async ({ page }) => {
  await boot(page);
  await placeClips(page, [{ name: 'loop', at: 0.1 }]);
  const loop = clipVideo(page, 'loop');
  await expect.poll(() => isPlaying(loop), { timeout: 15000 }).toBe(true);

  await page.locator('.cq-slot[data-name="loop"] .wiki-clip-open').click();
  const player = page.locator('#wiki-video-modal video');
  await expect.poll(() => isPlaying(player), { timeout: 15000 }).toBe(true);
  expect(await player.evaluate(v => v.muted), 'the clip is muted; the player is not').toBe(false);

  const t = await loop.evaluate(v => v.currentTime);
  await expect.poll(() => loop.evaluate((v, t) => !v.paused && v.currentTime !== t, t)).toBe(true);
});

// --- 4.2: THE LOAD ORDER ---

// One screen ahead since 2026-11-19 (two before), to spend less cached egress
// on clips the reader never scrolls to.
test('clips start two at a time, nearest first, from one screen ahead', async ({ page }) => {
  const net = await boot(page, { hold: ['near1', 'near2', 'mid', 'far'] });
  // Written in the reverse of their distance, so a queue that took clips in
  // page order would start the two farthest instead. "beyond" sits where the
  // old two-screen reach would still have fetched it.
  await placeClips(page, [
    { name: 'beyond', at: 2.6 },
    { name: 'far', at: 1.8 },
    { name: 'mid', at: 1.3 },
    { name: 'near2', at: 0.5, left: 380 },
    { name: 'near1', at: 0.05 },
  ]);

  await expect.poll(() => net.requested.slice().sort()).toEqual(['near1', 'near2']);
  // Both slots are held until a download finishes, so nothing else can have
  // started. Read off the page, not inferred from a quiet network.
  for (const name of ['mid', 'far', 'beyond']) {
    await expect(clipVideo(page, name), `${name} waits its turn`).toHaveAttribute('data-lazy-src', /.+/);
  }

  // One slot frees; the nearer of the two waiting clips takes it.
  await net.release('near1');
  await expect.poll(() => net.requested).toContain('mid');
  expect(net.requested, 'far is further than mid').not.toContain('far');

  // 1.8 screens down is inside the reach, which the old 300px never was.
  await net.release('near2');
  await expect.poll(() => net.requested).toContain('far');

  // 2.6 screens down is not. With every download finished, a slot is free
  // and the clip is still not asked for; the settle covers the moment between
  // a clip becoming ready and its slot being handed on.
  await net.release('mid');
  await net.release('far');
  for (const name of ['mid', 'far']) {
    await expect.poll(() => clipVideo(page, name).evaluate(v => v.readyState), { timeout: 15000 }).toBe(4);
  }
  await page.waitForTimeout(500);
  await expect(clipVideo(page, 'beyond')).toHaveAttribute('data-lazy-src', /.+/);
  expect(net.requested).not.toContain('beyond');

  // And it joins as soon as the reader comes within a screen of it.
  await moveClip(page, 'beyond', 1.5);
  await expect.poll(() => net.requested).toContain('beyond');
});

test('a loop plays only while it is on screen', async ({ page }) => {
  await boot(page);
  await placeClips(page, [{ name: 'loop', at: 0.1 }]);
  const loop = clipVideo(page, 'loop');
  await expect.poll(() => isPlaying(loop), { timeout: 15000 }).toBe(true);

  await moveClip(page, 'loop', 2);
  await expect.poll(() => loop.evaluate(v => v.paused)).toBe(true);
  const stoppedAt = await loop.evaluate(v => v.currentTime);

  await moveClip(page, 'loop', 0.1);
  await expect.poll(() => loop.evaluate((v, t) => !v.paused && v.currentTime !== t, stoppedAt)).toBe(true);
});

test('the button plays a clip the queue has not reached yet', async ({ page }) => {
  const net = await boot(page, { hold: ['busy1', 'busy2'] });
  await placeClips(page, [{ name: 'busy1', at: 0.05 }, { name: 'busy2', at: 0.05, left: 380 }]);
  await expect.poll(() => net.requested.slice().sort()).toEqual(['busy1', 'busy2']);

  // Both slots are taken and held, so this clip queues and stays queued.
  await placeClips(page, [{ name: 'waiting', at: 0.45 }]);
  await expect(clipVideo(page, 'waiting')).toHaveAttribute('data-lazy-src', /.+/);
  await page.locator('.cq-slot[data-name="waiting"] .wiki-clip-open').click();

  const player = page.locator('#wiki-video-modal video');
  await expect.poll(() => isPlaying(player), { timeout: 15000 }).toBe(true);
  expect(net.requested).toContain('waiting');
});

// --- A GALLERY'S CLIPS PLAY WHEN ASKED (v1.4) ---
//
// The owner, 2026-12-18: the Emotes page, with 20 emotes, was "insanely laggy and
// slow". Measured then: 171 MB in 30 seconds and 10 full-HD clips playing at once on a
// 1600px screen, each drawn 183px wide. Their pick: "Play on hover or tap".

const CARDS = ['a', 'b', 'c'];
const BUCKET = 'https://gtqswjspxymjdopljmfi.supabase.co/storage/v1/object/public/wiki-media/';
async function placeCards(page, srcs) {
  await page.evaluate((srcs) => {
    const host = document.createElement('div');
    host.id = 'cq-cards';
    Object.assign(host.style, { position: 'fixed', top: '80px', left: '10px', zIndex: '10000', display: 'flex', gap: '10px' });
    srcs.forEach(({ name, src }) => {
      const card = window.characterGalleryCard({ name, src });
      card.dataset.name = name;
      card.style.width = '110px';
      host.appendChild(card);
    });
    document.body.appendChild(host);
    window.initLazyMedia(host);
  }, srcs);
}
const card = (page, name) => page.locator(`#cq-cards [data-name="${name}"]`);
const cardVideo = (page, name) => card(page, name).locator('video');
const playingCards = (page) => page.locator('#cq-cards video').evaluateAll(vs => vs
  .filter(v => !v.paused).map(v => v.closest('[data-name]').dataset.name));
// A poster can be set and still be an empty picture, so its pixels are read.
const firstFrames = (page, names) => Promise.all(names.map(async (n) => {
  await expect(cardVideo(page, n), `${n} shows its first frame`).toHaveAttribute('poster', /^data:image\/webp/);
  const solid = await cardVideo(page, n).evaluate(async (v) => {
    const img = new Image();
    img.src = v.poster;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = 32; c.height = 18;
    const x = c.getContext('2d');
    x.drawImage(img, 0, 0, 32, 18);
    return x.getImageData(0, 0, 32, 18).data.filter((_, i) => i % 4 === 3).every(a => a === 255);
  });
  expect(solid, `${n}'s first frame is a picture`).toBe(true);
}));
const ownClips = CARDS.map(name => ({ name, src: `${BASE}${name}.webm` }));

test('a gallery clip downloads and plays only while the pointer is over it', async ({ page }) => {
  const net = await boot(page);
  await placeCards(page, ownClips);
  await firstFrames(page, CARDS);
  expect(net.played, 'nothing is downloaded to play').toEqual([]);
  expect(await playingCards(page)).toEqual([]);

  await cardVideo(page, 'b').hover();
  await expect.poll(() => isPlaying(cardVideo(page, 'b')), { timeout: 15000 }).toBe(true);
  expect(net.played).toEqual(['b']);

  // Onto the corner button, still inside the clip: it plays on.
  await card(page, 'b').locator('.wiki-clip-open').hover();
  expect(await playingCards(page)).toEqual(['b']);

  await cardVideo(page, 'a').hover();
  await expect.poll(() => isPlaying(cardVideo(page, 'a')), { timeout: 15000 }).toBe(true);
  expect(await playingCards(page)).toEqual(['a']);

  await page.mouse.move(600, 600);
  await expect.poll(() => playingCards(page)).toEqual([]);
  expect(net.played).not.toContain('c');
});

test('a pointer that only crosses a gallery clip starts nothing', async ({ page }) => {
  const net = await boot(page);
  await placeCards(page, ownClips);
  await firstFrames(page, CARDS);
  // In one go, so a slow machine cannot turn the crossing into a stay.
  await page.evaluate(() => document.querySelectorAll('#cq-cards video').forEach((v) => {
    const go = (type) => v.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerType: 'mouse', relatedTarget: document.body }));
    go('pointerover');
    go('pointerout');
  }));
  await page.waitForTimeout(500);
  expect(net.played).toEqual([]);
});

test('a first frame is the still where there is one, a piece of the file where there is none, and a dead link says so', async ({ page }) => {
  const net = await boot(page);
  const asked = [];
  await page.route(`${BUCKET}**`, (route) => {
    asked.push({ file: route.request().url().split('/').pop(), range: route.request().headers()['range'] });
    if (route.request().url().endsWith('dead.webm')) return route.fulfill({ status: 400, headers: { 'Access-Control-Allow-Origin': '*' }, body: '' });
    return serve(route);
  });
  // Late, so a card that does not wait for the list fetches the clip it names.
  await page.route('**/data/video-stills.json*', async (route) => {
    await new Promise(done => setTimeout(done, 700));
    await route.fulfill({ json: { 'listed.webm': { still: 'medias/stills/0123456789abcdef.webp', w: 1920, h: 1080 } } });
  });
  await placeCards(page, [
    { name: 'listed', src: `${BUCKET}listed.webm` },
    { name: 'dead', src: `${BUCKET}dead.webm` },
    ownClips[0],
  ]);

  await expect(cardVideo(page, 'listed')).toHaveAttribute('poster', /medias\/stills\/0123456789abcdef\.webp$/);
  await expect(card(page, 'dead').locator('.media-missing-notice')).toBeVisible();
  await firstFrames(page, ['a']);
  expect(asked, 'the listed clip is never asked for').toEqual([{ file: 'dead.webm', range: 'bytes=0-262143' }]);
  expect(net.played).toEqual([]);
});

// Firefox refuses part of an MP4 (the owner's preview, 2026-12-19: no emote had a first
// frame). CI has no Firefox, so here the part alone is what cannot be read.
test('a clip whose start alone cannot be drawn gets its first frame from the file itself', async ({ page }) => {
  await boot(page);
  // On Storage's own address, as every real clip is: a picture from another site can
  // only be read back when the video was asked for that way.
  const src = `${BUCKET}refused.webm`;
  const cors = { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'video/webm' };
  const file = fs.readFileSync(CLIP_FILE);
  const asked = [];
  await page.route(src, (route) => {
    asked.push(route.request().resourceType());
    return route.request().resourceType() === 'media'
      ? route.fulfill({ status: 200, headers: cors, body: file })
      : route.fulfill({ status: 206, headers: { ...cors, 'Content-Range': 'bytes 0-7/8' }, body: 'no video' });
  });
  await placeCards(page, [{ name: 'refused', src }]);
  await firstFrames(page, ['refused']);
  expect([...new Set(asked)], 'the piece first, then the file').toEqual(['fetch', 'media']);
  expect(await playingCards(page), 'and it still waits to be asked').toEqual([]);
});

test.describe('on a touch screen', () => {
  test.use({ hasTouch: true });

  test('a tap plays a gallery clip, a tap on another moves on, and a second tap stops it', async ({ page }) => {
    const net = await boot(page);
    await placeCards(page, ownClips);
    await firstFrames(page, CARDS);

    await cardVideo(page, 'a').tap({ position: { x: 20, y: 20 } });
    await expect.poll(() => isPlaying(cardVideo(page, 'a')), { timeout: 15000 }).toBe(true);
    expect(net.played).toEqual(['a']);

    await cardVideo(page, 'b').tap({ position: { x: 20, y: 20 } });
    await expect.poll(() => isPlaying(cardVideo(page, 'b')), { timeout: 15000 }).toBe(true);
    expect(await playingCards(page)).toEqual(['b']);

    await cardVideo(page, 'b').tap({ position: { x: 20, y: 20 } });
    expect(await playingCards(page)).toEqual([]);

    // Nobody stops a clip they scrolled past.
    await cardVideo(page, 'a').tap({ position: { x: 20, y: 20 } });
    await expect.poll(() => playingCards(page)).toEqual(['a']);
    await page.evaluate(() => { document.getElementById('cq-cards').style.top = '300vh'; });
    await expect.poll(() => playingCards(page)).toEqual([]);
    await page.evaluate(() => { document.getElementById('cq-cards').style.top = '80px'; });
    await page.waitForTimeout(300);
    expect(await playingCards(page), 'and it stays stopped on the way back').toEqual([]);
  });
});
