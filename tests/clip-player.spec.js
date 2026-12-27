// The video pop-up's speed, frame steps, Repeat and frame counter (owner, v1.4: "Videos
// can be slowed down or spep up in the video pop-up"). Driven through the pop-up a
// reader opens, on a page with no content of its own, and read back from the <video>.
const { test, expect } = require('@playwright/test');
const path = require('path');
const { CLIP, serveClips } = require('./helpers/clip');

// 120 frames at exactly 60 a second, so its last frame is the clip's last.
const EXACT = path.join(__dirname, 'fixtures', 'frame-counter-60fps.webm');

async function openPlayer(page, file) {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await serveClips(page, file);
    await page.route('**/rest/v1/**', r => r.abort());
    await page.goto('/characters/Template/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof window.openWikiVideoModal === 'function' && typeof window.initLazyMedia === 'function');
    await page.evaluate((url) => {
        const host = document.createElement('div');
        host.id = 'clip-host';
        Object.assign(host.style, { position: 'fixed', top: '0', left: '0', width: '320px', zIndex: '10000' });
        host.innerHTML = window.wikiClipHTML(url);
        document.body.appendChild(host);
    }, CLIP);
    await page.locator('#clip-host .wiki-clip-open').click();
    const player = page.locator('#wiki-video-modal [data-wiki-player]');
    await expect.poll(() => video(page, v => v.currentTime)).toBeGreaterThan(0);
    return { player, errors };
}
const video = (page, read) => page.locator('#wiki-video-modal video').evaluate(read);
const frame = (page) => video(page, v => window.clipFrame(v));
const settled = (page) => page.waitForFunction(() => !document.querySelector('#wiki-video-modal video').seeking);

async function pickSpeed(page, player, label) {
    await player.getByRole('combobox', { name: 'Speed' }).click();
    await player.getByRole('option', { name: label, exact: true }).click();
}

test('the speed button lists six speeds, and the clip plays at the one picked', async ({ page }) => {
    const { player, errors } = await openPlayer(page);
    const speed = player.getByRole('combobox', { name: 'Speed' });
    await expect(speed).toHaveText('1x');
    await speed.click();
    await expect(player.getByRole('option')).toHaveText(['0.25x', '0.5x', '0.75x', '1x', '1.5x', '2x']);
    // The list is on the screen, not under the pop-up's edge.
    const list = await player.getByRole('listbox').boundingBox();
    expect(list.y).toBeGreaterThanOrEqual(0);
    expect(list.y + list.height).toBeLessThanOrEqual(page.viewportSize().height);
    await player.getByRole('option', { name: '0.25x', exact: true }).click();
    await expect(speed).toHaveText('0.25x');
    expect(await video(page, v => v.playbackRate)).toBe(0.25);
    await pickSpeed(page, player, '2x');
    expect(await video(page, v => v.playbackRate)).toBe(2);
    expect(errors).toEqual([]);
});

test('the speed list opens and closes from the keyboard without closing the pop-up', async ({ page }) => {
    const { player } = await openPlayer(page);
    await player.getByRole('combobox', { name: 'Speed' }).focus();
    await page.keyboard.press('Enter');
    await expect(player.getByRole('option').first()).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(player.getByRole('option').first()).toBeHidden();
    await expect(page.locator('#wiki-video-modal')).toBeVisible();
});

test('a clip opened again plays at 1x', async ({ page }) => {
    const { player } = await openPlayer(page);
    await pickSpeed(page, player, '0.5x');
    await page.locator('#wiki-video-modal .wiki-video-modal-close').click();
    await page.locator('#clip-host .wiki-clip-open').click();
    await expect(player.getByRole('combobox', { name: 'Speed' })).toHaveText('1x');
    expect(await video(page, v => v.playbackRate)).toBe(1);
});

test('the step buttons stop the clip and move it one frame, and the counter says which', async ({ page }) => {
    const { player, errors } = await openPlayer(page);
    await player.getByRole('button', { name: 'Forward one frame' }).click();
    expect(await video(page, v => v.paused)).toBe(true);
    await settled(page);
    const from = await frame(page);
    const total = await video(page, v => Math.floor(v.duration * 60));
    const count = player.locator('[data-player-count]');
    await expect(count).toHaveText(`frame ${from} / ${total}`);

    await player.getByRole('button', { name: 'Forward one frame' }).click();
    await player.getByRole('button', { name: 'Forward one frame' }).click();
    await settled(page);
    expect(await frame(page)).toBe(from + 2);
    await expect(count).toHaveText(`frame ${from + 2} / ${total}`);
    await player.getByRole('button', { name: 'Back one frame' }).click();
    await settled(page);
    expect(await frame(page)).toBe(from + 1);
    // A sixtieth of a second, as the frame data counts.
    expect(await video(page, v => v.currentTime)).toBeCloseTo((from + 1.5) / 60, 3);
    expect(errors).toEqual([]);
});

test('on the bar, the arrows move one frame and Home and End go to the first and the last', async ({ page }) => {
    const { player } = await openPlayer(page);
    const bar = player.getByRole('slider', { name: 'Seek' });
    await bar.focus();
    await page.keyboard.press('Home');
    await settled(page);
    expect(await frame(page)).toBe(0);
    await page.keyboard.press('ArrowLeft');
    expect(await frame(page), 'nothing before the first').toBe(0);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowUp');
    await settled(page);
    expect(await frame(page)).toBe(2);
    const total = await video(page, v => Math.floor(v.duration * 60));
    await expect(bar).toHaveAttribute('aria-valuetext', `frame 2 of ${total}`);
    await page.keyboard.press('End');
    await page.keyboard.press('ArrowRight');
    await settled(page);
    expect(await frame(page)).toBe(total - 1);
});

// Chromium sends a clip asked for the time it is already on, on its last frame, to its
// end: with Repeat on that is the first frame, and with it off one past the last.
test('a step forward on the last frame stays there, with Repeat on and off', async ({ page }) => {
    const { player, errors } = await openPlayer(page, EXACT);
    const forward = player.getByRole('button', { name: 'Forward one frame' });
    const count = player.locator('[data-player-count]');
    await player.getByRole('slider', { name: 'Seek' }).focus();
    await page.keyboard.press('End');
    await settled(page);
    const total = await video(page, v => Math.floor(v.duration * 60));
    expect(await frame(page)).toBe(total - 1);
    for (const repeat of ['on', 'off']) {
        if (repeat === 'off') await player.getByRole('button', { name: 'Repeat' }).click();
        await forward.click();
        await settled(page);
        await page.waitForTimeout(150);
        expect(await frame(page), `Repeat ${repeat}`).toBe(total - 1);
        await expect(count).toHaveText(`frame ${total - 1} / ${total}`);
    }
    expect(errors).toEqual([]);
});

test('a clip starts over at its end until Repeat is off', async ({ page }) => {
    const { player } = await openPlayer(page);
    const repeat = player.getByRole('button', { name: 'Repeat' });
    const nearEnd = () => video(page, (v) => { v.currentTime = v.duration - 0.3; return v.play(); });
    await expect(repeat).toHaveAttribute('aria-pressed', 'true');
    await nearEnd();
    await page.waitForFunction(() => { const v = document.querySelector('#wiki-video-modal video'); return !v.paused && v.currentTime < 1; });

    await repeat.click();
    await expect(repeat).toHaveAttribute('aria-pressed', 'false');
    await nearEnd();
    await page.waitForFunction(() => document.querySelector('#wiki-video-modal video').ended);
    await expect(player.getByRole('button', { name: 'Play' }), 'it stopped, and can be played again').toBeVisible();
});

test('while the clip plays, the counter and the bar move with every frame', async ({ page }) => {
    const { player } = await openPlayer(page);
    // timeupdate alone gives about four different counts a second.
    const seen = await player.evaluate((el) => new Promise((resolve) => {
        const counts = new Set();
        const until = performance.now() + 1000;
        const look = () => {
            counts.add(el.querySelector('[data-player-count]').textContent);
            if (performance.now() < until) requestAnimationFrame(look); else resolve(counts.size);
        };
        look();
    }));
    expect(seen).toBeGreaterThan(10);
});

test('on a phone every control is on the screen and none covers another', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const { player } = await openPlayer(page);
    // The controls come with the player's own file, which can land after the clip plays.
    await expect(player.locator('.wiki-player-controls > :visible')).toHaveCount(8);
    const boxes = await player.locator('.wiki-player-controls > :visible').evaluateAll(els => els.map((el) => {
        const r = el.getBoundingClientRect();
        return { name: el.className, left: r.left, right: r.right, top: r.top, bottom: r.bottom };
    }));
    expect(boxes.length).toBe(8);
    // Two lines: the bar's, then the buttons'.
    expect(new Set(boxes.map(b => Math.round((b.top + b.bottom) / 2 / 20))).size).toBe(2);
    boxes.forEach((a, i) => {
        expect(a.left, a.name).toBeGreaterThanOrEqual(0);
        expect(a.right, a.name).toBeLessThanOrEqual(390);
        boxes.slice(i + 1).forEach((b) => {
            const apart = a.right <= b.left + 0.5 || b.right <= a.left + 0.5 || a.bottom <= b.top + 0.5 || b.bottom <= a.top + 0.5;
            expect(apart, `${a.name} and ${b.name}`).toBe(true);
        });
    });
});
