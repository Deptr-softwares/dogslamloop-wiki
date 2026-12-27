// The Frame Counter on a long recording of one move done over and over: after ADD PASS
// the recording goes on to the next repeat, each pass shows where it was counted,
// bookmarks mark the repeats, and FIND NEXT REPEAT guesses where the next one starts.
//
// The owner's picks this file holds: "On to the next repeat", "Repeat bookmarks" and
// "Find the next repeat" (asked: "what will we do if the recorder uploaded a lengthy
// video doing the same move over and over again"). Mine, written back and kept: after
// ADD PASS the recording goes to the frame after the move, or to the next bookmark past
// it; B drops a bookmark, also while the recording plays, and N goes to the next;
// bookmarks come back with the same file (its name and size); the search matches the
// last pass's first Active frame, up to 60 seconds ahead, and is a guess.
//
// frame-counter-repeats.webm (tests/fixtures/frame-counter-clips.make.js) is 480 frames
// of one move pressed on frames 40, 160, 290 and 400: 8 frames of Startup, 3 Active and
// 12 of Recovery, standing still between.
const { test, expect } = require('@playwright/test');
const path = require('path');

const PAGE = '/tools/frame-counter/index.html';
const CLIP = path.join(__dirname, 'fixtures', 'frame-counter-60fps.webm');
const DROPPED = path.join(__dirname, 'fixtures', 'frame-counter-dropped.webm');
const REPEATS = path.join(__dirname, 'fixtures', 'frame-counter-repeats.webm');
const VIDEO = '.fc-player video';

async function boot(page) {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.setViewportSize({ width: 1400, height: 1200 });
    await page.goto(PAGE, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.fc-tool .wiki-player-count')).toBeVisible({ timeout: 30000 });
    return errors;
}
async function open(page, clip, frames = 120) {
    const before = await page.locator(VIDEO).evaluate(v => v.currentSrc);
    await page.locator('[data-fc-file]').setInputFiles(clip);
    await expect.poll(() => page.locator(VIDEO).evaluate((v, old) => v.currentSrc !== old && v.readyState >= 2, before)).toBe(true);
    await expect(page.locator('.wiki-player-count')).toHaveText(new RegExp(`/ ${frames}$`), { timeout: 10000 });
}
const frameNow = (page) => page.evaluate(sel => window.clipFrame(document.querySelector(sel)), VIDEO);
async function goTo(page, n) {
    await page.evaluate(({ sel, n }) => { const v = document.querySelector(sel); v.pause(); window.showClipFrame(v, n); }, { sel: VIDEO, n });
    await expect.poll(() => frameNow(page)).toBe(n);
    await expect.poll(() => page.evaluate(sel => document.querySelector(sel).seeking, VIDEO)).toBe(false);
}
async function pass(page, frames) {
    for (const n of frames) {
        await goTo(page, n);
        await page.keyboard.press('KeyM');
    }
    await page.locator('.fc-add-pass').click();
}
const ticks = (page) => page.locator('.fc-bookmark-tick').evaluateAll(t => t.map(x => Number(x.dataset.frame)));

test('after ADD PASS the recording goes on to the frame after the move, or the next bookmark past it, and each pass shows where it was counted, with GO', async ({ page }) => {
    const errors = await boot(page);
    await open(page, CLIP);
    await pass(page, [10, 22, 25, 45, 22, 62]);
    await expect.poll(() => frameNow(page)).toBe(62);
    const first = page.locator('.fc-passes tbody tr').first();
    await expect(first.locator('.fc-pass-frames')).toHaveText('10 to 62');

    await goTo(page, 90);
    await page.keyboard.press('KeyB');
    await pass(page, [70, 75, 78, 85, 75, 88]);
    await expect.poll(() => frameNow(page)).toBe(90);
    await expect(page.locator('.fc-passes tbody tr').nth(1).locator('.fc-pass-frames')).toHaveText('70 to 88');

    await first.locator('.fc-pass-go').click();
    await expect.poll(() => frameNow(page)).toBe(10);
    // On another recording, a pass still says where it was counted, with no GO.
    await open(page, DROPPED);
    await expect(first.locator('.fc-pass-frames')).toHaveText('10 to 62');
    await expect(page.locator('.fc-pass-go')).toHaveCount(0);
    expect(errors).toEqual([]);
});

test('B drops a bookmark while paused and while playing, on the player\'s bar and the strip; NEXT and BACK go between them, B again takes one away, and they come back with the same file', async ({ page }) => {
    const errors = await boot(page);
    await open(page, CLIP);
    const bookmark = page.locator('.fc-bookmark');
    await expect(page.locator('.fc-book-count')).toHaveText('0 bookmarks');
    await goTo(page, 30);
    await page.keyboard.press('KeyB');
    expect(await ticks(page)).toEqual([30]);
    await expect(page.locator('.fc-book-count')).toHaveText('1 bookmark');
    await expect(bookmark).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.fc-strip-row[data-fc-strip-track="0"] .fc-block[data-frame="30"]')).toHaveClass(/is-bookmark/);
    // Each tick sits at its place on the bar.
    const bar = await page.locator('.wiki-player-track').boundingBox();
    const tick = await page.locator('.fc-bookmark-tick').boundingBox();
    expect(Math.abs((tick.x + tick.width / 2 - bar.x) / bar.width - 30 / 120)).toBeLessThan(0.02);
    await goTo(page, 10);
    await page.keyboard.press('KeyB');
    expect(await ticks(page)).toEqual([10, 30]);

    await goTo(page, 50);
    await page.evaluate(() => document.activeElement && document.activeElement.blur());
    await page.locator('.fc-player [data-player-toggle]').click();
    await page.waitForTimeout(250);
    await page.keyboard.press('KeyB');
    await page.locator('.fc-player [data-player-toggle]').click();
    const marked = await ticks(page);
    expect(marked).toHaveLength(3);
    expect(marked.slice(0, 2)).toEqual([10, 30]);
    const played = marked[2];
    expect(played).toBeGreaterThan(50);

    await goTo(page, 0);
    await expect(page.locator('.fc-book-back')).toBeDisabled();
    await page.locator('.fc-book-next').click();
    await expect.poll(() => frameNow(page)).toBe(10);
    await page.keyboard.press('KeyN');
    await expect.poll(() => frameNow(page)).toBe(30);
    await page.keyboard.press('KeyN');
    await expect.poll(() => frameNow(page)).toBe(played);
    await expect(page.locator('.fc-book-next')).toBeDisabled();
    // BACK goes to the nearest one before, not the first.
    await page.locator('.fc-book-back').click();
    await expect.poll(() => frameNow(page)).toBe(30);
    await page.locator('.fc-bookmark').click();
    expect(await ticks(page)).toEqual([10, played]);
    await expect(bookmark).toHaveAttribute('aria-pressed', 'false');

    // Kept on the device for this file only.
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('.fc-tool .wiki-player-count')).toBeVisible({ timeout: 30000 });
    await open(page, CLIP);
    expect(await ticks(page)).toEqual([10, played]);
    await open(page, DROPPED);
    expect(await ticks(page)).toEqual([]);
    await expect(page.locator('.fc-book-count')).toHaveText('0 bookmarks');
    expect(errors).toEqual([]);
});

test('FIND NEXT REPEAT lands on the press of the next repeat, can be stopped, and says so when there is none ahead', async ({ page }) => {
    // Firefox seeks the second copy 10 to 25 times slower than Chromium: a search here
    // takes up to 6 seconds there, against a quarter of a second.
    test.setTimeout(120000);
    const errors = await boot(page);
    await open(page, REPEATS, 480);
    await page.locator('[data-fc-remove-track="1"]').click();
    const find = page.locator('.fc-find');
    await expect(find).toBeDisabled();
    await expect(find).toHaveAttribute('data-tip', /A guess/);

    await pass(page, [40, 48, 51, 63]);
    await expect.poll(() => frameNow(page)).toBe(63);
    // STOP, pressed at once, leaves the frame where it was.
    const stopped = await page.evaluate(() => {
        const b = document.querySelector('.fc-find');
        b.click();
        const label = b.textContent;
        b.click();
        return label;
    });
    expect(stopped).toBe('STOP');
    await expect(find).toHaveText('FIND NEXT REPEAT');
    await expect(page.locator('.fc-find-note')).toHaveText('');
    expect(await frameNow(page)).toBe(63);

    // Pressed again before a pass is counted there, it goes on to the repeat after.
    for (const press of [160, 290]) {
        await find.click();
        await expect(find).toHaveText('FIND NEXT REPEAT', { timeout: 30000 });
        expect(Math.abs(await frameNow(page) - press)).toBeLessThanOrEqual(1);
    }
    await goTo(page, 63);

    for (const [press, after] of [[160, 183], [290, 313], [400, null]]) {
        await find.click();
        await expect(find).toHaveText('FIND NEXT REPEAT', { timeout: 30000 });
        const landed = await frameNow(page);
        expect(Math.abs(landed - press), `found ${landed}, the press is ${press}`).toBeLessThanOrEqual(1);
        await expect(page.locator('.fc-find-note')).toHaveText(`Frame ${landed} looks like the next repeat.`);
        await pass(page, [press, press + 8, press + 11, press + 23]);
        if (after) await expect.poll(() => frameNow(page)).toBe(after);
    }
    await find.click();
    await expect(page.locator('.fc-find-note')).toHaveText('No repeat found ahead.', { timeout: 30000 });
    expect(await frameNow(page)).toBe(423);
    expect(errors).toEqual([]);
});
