// Sound on the wiki: the Audio Block, a player in the shape of a Discord voice message
// (play, a waveform that fills as it plays, the time, 1X/1.5X/2X and the volume); a sound
// on an Image Block, played when the picture is clicked; and the Boomcat picture's boom on
// the Main Dashboard. Every file here is a WAV made by the test, never a real one.
const { test, expect } = require('@playwright/test');
const { openReader, openEditor } = require('./helpers/frozen-page');
const { wav } = require('./helpers/wav');

const CROW = { url: '/characters/Crow_charmer/index.html', pageId: 'crow_charmer' };
const page1 = (blocks) => ({ profile: { stats: [], image: '' }, overview: blocks, strategy: [], extras: [], matchups: [], counterplay: [] });
const CLIP = '/medias/test/clip.mp3';
const DING = '/medias/test/ding.mp3';
const audioBlock = (over = {}) => ({ type: 'audio', src: CLIP, caption: 'A boom', align: 'center', width: '75%', peaks: [10, 50, 100, 30], duration: 29.4, ...over });

// The files a page asked for, by path, and a 2-second WAV for each.
async function serveSounds(page) {
    const asked = [];
    page.on('request', (request) => {
        const path = new URL(request.url()).pathname;
        if (/audio_player\.js|audio-player\.css/.test(path)) asked.push(path.split('/').pop());
    });
    // Byte ranges, as Storage and GitHub Pages answer them: without them a browser cannot
    // move about in a file.
    const file = wav(2);
    await page.route(/\/medias\/(test|sounds)\//, (route) => {
        asked.push(new URL(route.request().url()).pathname);
        const range = /bytes=(\d+)-(\d*)/.exec(route.request().headers().range || '');
        if (!range) return route.fulfill({ status: 200, contentType: 'audio/wav', headers: { 'Accept-Ranges': 'bytes' }, body: file });
        const from = Number(range[1]);
        const to = range[2] ? Math.min(Number(range[2]), file.length - 1) : file.length - 1;
        return route.fulfill({
            status: 206, contentType: 'audio/wav', body: file.subarray(from, to + 1),
            headers: { 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${from}-${to}/${file.length}` },
        });
    });
    return asked;
}

// Every <audio> or Audio() that was told to play or pause, with its address.
async function watchPlays(page) {
    await page.addInitScript(() => {
        window.__plays = [];
        const play = HTMLMediaElement.prototype.play;
        const pause = HTMLMediaElement.prototype.pause;
        HTMLMediaElement.prototype.play = function () { window.__plays.push(['play', new URL(this.src).pathname, this.volume]); return play.call(this); };
        HTMLMediaElement.prototype.pause = function () { window.__plays.push(['pause', new URL(this.src).pathname]); return pause.call(this); };
    });
}
const plays = page => page.evaluate(() => window.__plays.splice(0));

const box = page => page.locator('#tab-overview .wiki-audio').first();
const audioOf = page => box(page).locator('audio');

test('an Audio Block draws its waveform and its length, and nothing downloads until it plays', async ({ page }) => {
    const asked = await serveSounds(page);
    const errors = await openReader(page, { ...CROW, desc: page1([audioBlock()]) });
    await expect(box(page).locator('.wiki-audio-toggle')).toBeVisible();

    expect(await box(page).locator('.wiki-audio-bars').first().locator('.wiki-audio-bar').count()).toBe(4);
    const heights = await box(page).locator('.wiki-audio-bars').first().locator('.wiki-audio-bar').evaluateAll(bars => bars.map(b => b.style.height));
    expect(heights).toEqual(['10%', '50%', '100%', '30%']);
    await expect(box(page).locator('.wiki-audio-time')).toHaveText('0:29');
    await expect(box(page).locator('.wiki-audio-speed')).toHaveText('1X');
    // The waveform takes the room the buttons leave, inside a frame three quarters wide.
    const [wave, frame] = await Promise.all([box(page).locator('.wiki-audio-wave').boundingBox(), box(page).boundingBox()]);
    expect(wave.width).toBeGreaterThan(Math.max(80, frame.width * 0.3));
    // And the player stays inside its frame, the caption's.
    const figure = await page.locator('#tab-overview figure').first().boundingBox();
    expect(frame.x + frame.width).toBeLessThanOrEqual(figure.x + figure.width + 0.5);
    await expect(page.locator('#tab-overview figcaption', { hasText: 'A boom' })).toBeVisible();
    expect(asked).toEqual(expect.arrayContaining(['audio_player.js', 'audio-player.css']));
    expect(asked, 'the file waits for play').not.toContain(CLIP);
    // Drawn in the site's colours: the played bars are the accent, the rest a tint of it.
    const [played, rest] = await Promise.all([
        box(page).locator('.wiki-audio-bars-played .wiki-audio-bar').first().evaluate(el => getComputedStyle(el).backgroundColor),
        box(page).locator('.wiki-audio-bars:not(.wiki-audio-bars-played) .wiki-audio-bar').first().evaluate(el => getComputedStyle(el).backgroundColor),
    ]);
    expect(played).not.toBe(rest);
    expect(errors).toEqual([]);
});

// It borrowed the picture Blocks' placeholder, the site's icon, so it read as a picture.
for (const [name, where] of [['a page', 'reader'], ['the new editor', 'notebook'], ['the legacy editor', 'legacy']]) {
    test(`${name}: an Audio Block with no file draws its own player, greyed, with nothing to press`, async ({ page }) => {
        const empty = page1([audioBlock({ src: '', peaks: [], duration: 0, caption: '' })]);
        const errors = where === 'reader'
            ? await openReader(page, { ...CROW, desc: empty })
            : await openEditor(page, { notebook: where === 'notebook', desc: empty });
        const held = page.locator('.wiki-audio-placeholder').first();
        await expect(held).toBeVisible();
        await expect(held.locator('.wiki-media-placeholder-label')).toHaveText('Placeholder');
        expect(await page.locator('.wiki-media-placeholder-icon').count(), 'not the picture placeholder').toBe(0);
        const drawn = () => held.evaluate(el => {
            const paint = (sel, prop) => getComputedStyle(el.querySelector(sel))[prop];
            // The label's colour is the quiet text colour the player is drawn in.
            const quiet = paint('.wiki-media-placeholder-label', 'color');
            return {
                bars: el.querySelectorAll('.wiki-audio-bar').length,
                time: el.querySelector('.wiki-audio-time').textContent,
                border: getComputedStyle(el).borderTopStyle,
                press: paint('.wiki-audio-controls', 'pointerEvents'),
                quiet: [paint('.wiki-player-glyph', 'backgroundColor'), paint('.wiki-audio-bar', 'backgroundColor'), paint('.wiki-player-btn', 'borderTopColor'), paint('.wiki-audio-time', 'color')].every(c => c === quiet),
                controls: el.querySelectorAll('button, audio, [tabindex]').length,
            };
        });
        // The player's sheet loads once the Block is on the page.
        await expect.poll(drawn).toEqual({ bars: 40, time: '0:00', border: 'dashed', press: 'none', quiet: true, controls: 0 });
        expect(errors).toEqual([]);
    });
}

test('a page with no Audio Block loads none of the player', async ({ page }) => {
    const asked = await serveSounds(page);
    await openReader(page, { ...CROW, desc: page1([{ type: 'paragraph', content: ['Words.'], align: 'left' }]) });
    await expect(page.locator('#tab-overview .strategy-paragraph')).toBeVisible();
    expect(asked).toEqual([]);
});

test('play, the waveform, the speed and the sound each drive the file', async ({ page }) => {
    await serveSounds(page);
    const errors = await openReader(page, { ...CROW, desc: page1([audioBlock({ duration: 2 })]) });
    const toggle = box(page).locator('.wiki-audio-toggle');
    await expect(box(page).locator('.wiki-audio-volume'), 'the volume waits over the speaker').toBeHidden();
    await toggle.click();
    await expect(box(page)).toHaveClass(/is-playing/);
    await expect(toggle).toHaveAttribute('aria-label', 'Pause');
    await expect.poll(() => audioOf(page).evaluate(a => a.currentTime)).toBeGreaterThan(0.1);
    await expect.poll(() => box(page).locator('.wiki-audio-wave').evaluate(w => parseFloat(w.style.getPropertyValue('--played')))).toBeGreaterThan(0);
    await toggle.click();
    await expect(box(page)).not.toHaveClass(/is-playing/);
    expect(await audioOf(page).evaluate(a => a.paused)).toBe(true);

    // Three quarters along the waveform is three quarters into the file.
    const wave = box(page).locator('.wiki-audio-wave');
    const rect = await wave.boundingBox();
    await page.mouse.click(rect.x + rect.width * 0.75, rect.y + rect.height / 2);
    await expect.poll(() => audioOf(page).evaluate(a => a.currentTime)).toBeCloseTo(1.5, 1);
    await expect(box(page).locator('.wiki-audio-time')).toHaveText('0:01');
    await wave.focus();
    await page.keyboard.press('Home');
    await expect.poll(() => audioOf(page).evaluate(a => a.currentTime)).toBe(0);

    const speed = box(page).locator('.wiki-audio-speed');
    for (const [word, rate] of [['1.5X', 1.5], ['2X', 2], ['1X', 1]]) {
        await speed.click();
        await expect(speed).toHaveText(word);
        expect(await audioOf(page).evaluate(a => a.playbackRate)).toBe(rate);
    }

    const mute = box(page).locator('.wiki-player-mute');
    await mute.click();
    expect(await audioOf(page).evaluate(a => a.muted)).toBe(true);
    await expect(box(page)).toHaveClass(/is-muted/);
    await expect(mute).toHaveAttribute('aria-label', 'Unmute');
    await mute.click();
    // The slider shows over the speaker while the pointer or the focus is on it.
    await mute.hover();
    await expect(box(page).locator('.wiki-audio-volume')).toBeVisible();
    await box(page).locator('.wiki-audio-volume').fill('0.3');
    expect(await audioOf(page).evaluate(a => a.volume)).toBeCloseTo(0.3);
    expect(errors).toEqual([]);
});

test('starting one Audio Block stops another', async ({ page }) => {
    await serveSounds(page);
    await openReader(page, { ...CROW, desc: page1([audioBlock(), audioBlock({ src: DING, caption: 'Two' })]) });
    const boxes = page.locator('#tab-overview .wiki-audio');
    await boxes.nth(0).locator('.wiki-audio-toggle').click();
    await expect(boxes.nth(0)).toHaveClass(/is-playing/);
    await expect.poll(() => boxes.nth(0).locator('audio').evaluate(a => a.currentTime)).toBeGreaterThan(0);
    await boxes.nth(1).locator('.wiki-audio-toggle').click();
    await expect(boxes.nth(1)).toHaveClass(/is-playing/);
    // At once, well before the first file's two seconds are up.
    const first = await boxes.nth(0).locator('audio').evaluate(a => ({ paused: a.paused, at: a.currentTime }));
    expect(first.paused).toBe(true);
    expect(first.at).toBeLessThan(1.5);
    await expect(boxes.nth(0)).not.toHaveClass(/is-playing/);
});

test('bars a contributor wrote are clamped numbers, never style', async ({ page }) => {
    await serveSounds(page);
    await openReader(page, { ...CROW, desc: page1([audioBlock({ peaks: ['100%;background:red', 1e9, -5, null, 'x'] })]) });
    const styles = await box(page).locator('.wiki-audio-bars').first().locator('.wiki-audio-bar').evaluateAll(bars => bars.map(b => b.getAttribute('style')));
    expect(styles).toEqual(['height: 4%', 'height: 100%', 'height: 4%', 'height: 4%', 'height: 4%']);
});

for (const [name, notebook] of [['the new editor', true], ['the legacy editor', false]]) {
    test(`${name}: giving an Audio Block its file saves the waveform and the length`, async ({ page }) => {
        await serveSounds(page);
        const errors = await openEditor(page, { notebook, desc: page1([audioBlock({ src: '', peaks: [], duration: 0, caption: '' })]) });
        if (notebook) await page.locator('#tab-overview .nb-cell').first().click();
        const field = page.locator(notebook ? '.nb-cell.nb-open input[data-field="src"]' : '#block-list .block-card input[data-field="src"]').first();
        await field.fill('/medias/test/rising.mp3');
        const saved = () => page.evaluate(() => {
            const block = window.getActiveBlocks().find(b => b.type === 'audio');
            return { peaks: block.peaks, duration: block.duration };
        });
        await expect.poll(async () => (await saved()).peaks.length).toBe(48);
        const { peaks, duration } = await saved();
        expect(duration).toBe(2);
        expect(Math.max(...peaks)).toBe(100);
        // The test file gets louder from start to end, and so do its bars.
        expect(peaks[47]).toBeGreaterThan(peaks[0] + 50);
        // The legacy editor's preview draws them; the new editor draws the page itself.
        if (!notebook) await expect.poll(() => page.locator('#standard-preview-container .wiki-audio-bars').first().locator('.wiki-audio-bar').count()).toBe(48);
        expect(errors).toEqual([]);
    });
}

test('a file that cannot be read leaves even bars, and the page still draws them', async ({ page }) => {
    await page.route('**/medias/test/missing.mp3', route => route.fulfill({ status: 404, body: '' }));
    await openEditor(page, { notebook: false, desc: page1([audioBlock({ src: '', peaks: [5], duration: 9, caption: '' })]) });
    await page.locator('#block-list .block-card input[data-field="src"]').first().fill('/medias/test/missing.mp3');
    await expect.poll(() => page.evaluate(() => window.getActiveBlocks().find(b => b.type === 'audio').duration)).toBe(0);
    expect(await page.evaluate(() => window.getActiveBlocks().find(b => b.type === 'audio').peaks)).toEqual([]);
    await expect.poll(() => page.locator('#standard-preview-container .wiki-audio-bars').first().locator('.wiki-audio-bar').count()).toBe(40);
});

test('a picture with a sound plays it when clicked or pressed, and stops on a second click', async ({ page }) => {
    await serveSounds(page);
    await watchPlays(page);
    const errors = await openReader(page, { ...CROW, desc: page1([
        { type: 'image', src: '/medias/images/Boomcat.webp', alt: 'With a sound', caption: '', align: 'center', width: '50%', sound: DING },
        { type: 'image', src: '/medias/images/Boomcat.webp', alt: 'Without one', caption: 'Quiet', align: 'center', width: '50%', sound: '' },
    ]) });
    const loud = page.locator('#tab-overview img[alt="With a sound"]');
    const quiet = page.locator('#tab-overview img[alt="Without one"]');
    await expect(loud).toBeVisible();
    // Nothing marks it, apart from the hand any clickable thing shows.
    expect(await loud.evaluate(el => getComputedStyle(el).cursor)).toBe('pointer');
    expect(await quiet.evaluate(el => getComputedStyle(el).cursor)).not.toBe('pointer');
    await expect(quiet).not.toHaveAttribute('data-wiki-sound');

    await loud.click();
    expect(await plays(page)).toEqual([['play', DING, 1]]);
    await loud.click();
    expect(await plays(page)).toEqual([['pause', DING]]);
    await loud.focus();
    await page.keyboard.press('Enter');
    expect(await plays(page)).toEqual([['play', DING, 1]]);
    await quiet.click();
    expect(await plays(page)).toEqual([]);
    expect(errors).toEqual([]);
});

test('the Boomcat picture on the Main Dashboard booms on every click', async ({ page }) => {
    await serveSounds(page);
    await watchPlays(page);
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    const cat = page.locator('img[alt="Boomcat"][data-wiki-sound]');
    await cat.scrollIntoViewIfNeeded();
    await expect(cat).toBeVisible();
    await page.waitForFunction(() => window.__wikiSoundBound);
    await cat.click();
    await cat.click();
    const heard = await plays(page);
    expect(heard.filter(([what]) => what === 'pause')).toEqual([]);
    expect(heard).toEqual([['play', '/medias/sounds/boom.wav', 0.6], ['play', '/medias/sounds/boom.wav', 0.6]]);
});

test('the library takes MP3, M4A and OGG as audio, and refuses other audio with a reason', async ({ page }) => {
    const sent = [];
    await page.route(/\/storage\/v1\/object\/list\/wiki-media/, route => route.fulfill({ json: [] }));
    await page.route(/\/storage\/v1\/object\/wiki-media\//, (route) => {
        const body = route.request().postDataBuffer() || Buffer.alloc(0);
        const part = /Content-Type: ([^\r\n]+)/i.exec(body.toString('latin1'));
        sent.push([decodeURIComponent(new URL(route.request().url()).pathname.split('/wiki-media/')[1]), part ? part[1] : '']);
        return route.fulfill({ json: { Key: 'wiki-media/x', Id: 'x' } });
    });
    await page.goto('/edit.html?char=boomcat&type=character&tab=overview', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof window.uploadWikiMedia === 'function' && window.supabaseClient);
    const result = await page.evaluate(async () => {
        const said = [];
        const up = (name, type) => window.uploadWikiMedia(new File([new Uint8Array(16)], name, { type }), (line) => said.push(line));
        return {
            wav: await up('a.wav', 'audio/wav'),
            webm: await up('b.webm', 'audio/webm'),
            mp3: await up('c.mp3', 'audio/mpeg'),
            opus: await up('d.opus', ''),
            m4a: await up('e.m4a', 'audio/x-m4a'),
            said,
        };
    });
    expect(result.wav.error).toBe('Audio uploads must be MP3, M4A or OGG.');
    expect(result.webm.error).toBe('Audio uploads must be MP3, M4A or OGG.');
    for (const ok of ['mp3', 'opus', 'm4a']) expect(result[ok].error, ok).toBeUndefined();
    // Kept as they are, never made into a picture, and sent as the type the bucket lists.
    expect(sent).toEqual([['c.mp3', 'audio/mpeg'], ['d.opus', 'audio/ogg'], ['e.m4a', 'audio/mp4']]);
    expect(result.said, 'no picture conversion is tried on a sound').not.toContain('Converting image to WEBP...');
    expect(result.said).toContain('Uploading to Cloud...');
});
