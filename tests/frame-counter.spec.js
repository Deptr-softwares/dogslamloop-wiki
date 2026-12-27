// The Frame Counter (tools/frame-counter/): a move's frames counted from a recording on
// the reader's own computer, over several passes, and copied as a Frame Track.
//
// The owner's calls this file holds the tool to: each phase takes the count seen most
// often, copying waits for 3 passes, and a tie or passes more than 1 frame apart is
// marked; the extras are a frame drop check, a difference view and a zoom. Mine,
// written back and kept: the recording is never uploaded; a pass is a mark at the
// first frame of each phase and one at the frame after the last; the opponent's track
// starts at the same press, so its gap comes by itself.
//
// The recordings are frozen fixtures (tests/fixtures/frame-counter-clips.make.js says
// how they were made): 120 frames at 60 a second, each showing its own number as eight
// squares, and a white bar that moves 4px a frame. The dropped one repeats frame 39
// where frame 40 would be.
const { test, expect } = require('@playwright/test');
const AxeBuilder = require('@axe-core/playwright').default;
const path = require('path');

const PAGE = '/tools/frame-counter/index.html';
const CLIP = path.join(__dirname, 'fixtures', 'frame-counter-60fps.webm');
const DROPPED = path.join(__dirname, 'fixtures', 'frame-counter-dropped.webm');
const VIDEO = '.fc-player video';

async function boot(page, clip = CLIP) {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.setViewportSize({ width: 1400, height: 1200 });
    await page.goto(PAGE, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.fc-tool .wiki-player-controls .fc-step').first()).toBeVisible({ timeout: 20000 });
    if (clip) await open(page, clip);
    return errors;
}
// Waits for the new file itself: the counter already reads "/ 120" when one clip
// replaces another.
async function open(page, clip) {
    const before = await page.locator(VIDEO).evaluate(v => v.currentSrc);
    await page.locator('[data-fc-file]').setInputFiles(clip);
    await expect.poll(() => page.locator(VIDEO).evaluate((v, old) => v.currentSrc !== old && v.readyState >= 2, before)).toBe(true);
    await expect(page.locator('.wiki-player-count')).toHaveText(/\/ 120$/, { timeout: 10000 });
}

// The number the frame on screen shows, read off its squares.
const shownCode = (page) => page.evaluate((sel) => {
    const v = document.querySelector(sel);
    const c = document.createElement('canvas');
    c.width = 320;
    c.height = 180;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(v, 0, 0, 320, 180);
    let n = 0;
    for (let b = 0; b < 8; b++) n = n * 2 + (g.getImageData(8 + b * 38 + 15, 23, 1, 1).data[0] > 128 ? 1 : 0);
    return n;
}, VIDEO);
const counter = (page) => page.locator('.wiki-player-count');
async function expectFrame(page, n) {
    await expect(counter(page)).toHaveText(`frame ${n} / 120`);
    await expect.poll(() => page.evaluate((sel) => document.querySelector(sel).seeking, VIDEO)).toBe(false);
}
// Straight to a frame, as the bar would, then the mark.
async function goTo(page, n) {
    await page.evaluate(({ sel, n }) => { const v = document.querySelector(sel); v.pause(); window.showClipFrame(v, n); }, { sel: VIDEO, n });
    await expectFrame(page, n);
}
async function markAt(page, frames) {
    for (const n of frames) {
        await goTo(page, n);
        await page.keyboard.press('KeyM');
    }
}
// Startup, Active, Recovery on the move's track; the hit and the end of Target Stun on
// the opponent's.
async function pass(page, [press, active, recovery, end, hit, stunEnd]) {
    await markAt(page, [press, active, recovery, end, hit, stunEnd]);
    await page.locator('.fc-add-pass').click();
}
const passRows = (page) => page.locator('.fc-passes tbody tr').evaluateAll(rows => rows.map(r => Array.from(r.querySelectorAll('.fc-count')).map(c => c.textContent)));
const agreedRow = (page) => page.locator('.fc-agreed .fc-count').allTextContents();
const agreeRow = (page) => page.locator('.fc-agree .fc-count').allTextContents();

test('a recording opens in the page and is never uploaded, and every step lands on the frame the counter names', async ({ page }) => {
    const sent = [];
    page.on('request', r => { if (['POST', 'PUT'].includes(r.method())) sent.push(r.url()); });
    const errors = await boot(page);
    expect(await page.locator(VIDEO).evaluate(v => v.currentSrc)).toMatch(/^blob:/);
    await expect(page.locator('.fc-file-name')).toHaveText('frame-counter-60fps.webm');

    await goTo(page, 20);
    expect(await shownCode(page)).toBe(20);
    await page.evaluate(() => document.activeElement && document.activeElement.blur());
    const steps = [['Period', 21], ['Period', 22], ['Comma', 21], ['Shift+Period', 31], ['Shift+Comma', 21]];
    for (const [key, n] of steps) {
        await page.keyboard.press(key);
        await expectFrame(page, n);
        expect(await shownCode(page), key).toBe(n);
    }
    await page.locator('[data-fc-step="10"]').click();
    await expectFrame(page, 31);
    expect(await shownCode(page)).toBe(31);
    await page.locator('[data-fc-step="-10"]').click();
    await page.locator('[data-fc-step="-10"]').click();
    await expectFrame(page, 11);
    expect(await shownCode(page)).toBe(11);
    // The player's own one-frame buttons count the same frames.
    await page.locator('.fc-player [data-player-step="1"]').click();
    await expectFrame(page, 12);
    expect(await shownCode(page)).toBe(12);
    expect(sent).toEqual([]);
    expect(errors).toEqual([]);
});

test('a pass counts the gaps between its marks, and the opponent\'s gap comes from the press', async ({ page }) => {
    const errors = await boot(page);
    await expect(page.locator('.fc-add-pass')).toBeDisabled();
    // MARK sets the picked mark and moves on to the next one not set.
    await markAt(page, [10, 22, 25, 45]);
    await expect(page.locator('.fc-mark.is-picked .fc-mark-name')).toHaveText('Target Stun starts');
    await markAt(page, [22]);
    await expect(page.locator('.fc-add-pass')).toBeDisabled();
    await markAt(page, [62]);
    await page.locator('.fc-add-pass').click();
    expect(await passRows(page)).toEqual([['12', '3', '20', '12', '40']]);
    // The marks start again for the next pass.
    await expect(page.locator('.fc-mark-frame').first()).toHaveText('-');
    await expect(page.locator('.fc-mark.is-picked .fc-mark-name')).toHaveText('Startup starts');
    expect(errors).toEqual([]);
});

test('a mark before the one it follows is refused, and TAKE BACK or Backspace unsets the last one', async ({ page }) => {
    const errors = await boot(page);
    await markAt(page, [30, 20]);
    const active = page.locator('.fc-mark', { has: page.locator('[data-fc-mark="0:1"]') });
    await expect(active).toHaveClass(/is-wrong/);
    await expect(active.locator('.fc-mark-problem')).toHaveText('Must be after Startup starts');
    // A hit before the press is refused too.
    await page.locator('[data-fc-mark="1:0"]').click();
    await markAt(page, [10]);
    await expect(page.locator('.fc-mark', { has: page.locator('[data-fc-mark="1:0"]') })).toHaveClass(/is-wrong/);

    await page.keyboard.press('Backspace');
    await expect(page.locator('[data-fc-mark="1:0"] .fc-mark-frame')).toHaveText('-');
    await page.locator('.fc-mark-actions').getByText('TAKE BACK').click();
    await expect(page.locator('[data-fc-mark="0:1"] .fc-mark-frame')).toHaveText('-');
    await expect(active).not.toHaveClass(/is-wrong/);
    // Picked again, it is marked again where the clip is now.
    await page.locator('[data-fc-mark="0:0"]').click();
    await markAt(page, [5]);
    await expect(page.locator('[data-fc-mark="0:0"] .fc-mark-frame')).toHaveText('frame 5');
    // GO shows a mark's frame.
    await goTo(page, 50);
    await page.locator('.fc-mark', { has: page.locator('[data-fc-mark="0:0"]') }).locator('.fc-mark-go').click();
    await expectFrame(page, 5);
    expect(errors).toEqual([]);
});

test('each phase takes the count seen most often: a tie takes none, a spread over 1 frame is marked, and COPY waits for 3 passes', async ({ page }) => {
    const errors = await boot(page);
    const copy = page.locator('.fc-copy');
    await pass(page, [10, 22, 25, 45, 22, 62]);
    await pass(page, [10, 23, 26, 45, 23, 62]);
    await expect(copy).toBeDisabled();
    await expect(page.locator('.fc-copy-note')).toHaveText('COPY needs 3 passes.');
    // Startup 12, 13 and 14: no count is seen most often.
    await pass(page, [10, 24, 27, 45, 24, 62]);
    expect(await agreedRow(page)).toEqual(['tie', '3', 'tie', 'tie', 'tie']);
    await expect(page.locator('.fc-agreed .fc-count').first()).toHaveClass(/is-tie/);
    await expect(page.locator('.fc-agreed .fc-count').first()).toHaveClass(/is-spread/);
    await expect(page.locator('.fc-agreed .fc-count').nth(1)).not.toHaveClass(/is-spread/);
    await expect(copy).toBeDisabled();
    await expect(page.locator('.fc-copy-note')).toHaveText('Startup is a tie: count another pass.');

    await pass(page, [10, 22, 25, 45, 22, 62]);
    expect(await agreedRow(page)).toEqual(['12', '3', '20', '12', '40']);
    expect(await agreeRow(page)).toEqual(['2 of 4', '4 of 4', '2 of 4', '2 of 4', '2 of 4']);
    await expect(copy).toBeEnabled();
    await expect(page.locator('.fc-copy-note')).toHaveText('');

    // A pass taken out counts no more.
    await page.locator('.fc-passes tbody tr').nth(2).locator('.fc-pass-remove').click();
    expect(await passRows(page)).toEqual([['12', '3', '20', '12', '40'], ['13', '3', '19', '13', '39'], ['12', '3', '20', '12', '40']]);
    expect(await agreeRow(page)).toEqual(['2 of 3', '3 of 3', '2 of 3', '2 of 3', '2 of 3']);
    await expect(page.locator('.fc-agreed .fc-count').first()).not.toHaveClass(/is-spread/);
    expect(errors).toEqual([]);
});

test('COPY keeps the agreed track on the device for PASTE TRACK and puts it on the clipboard as text', async ({ page, context, browserName }) => {
    test.skip(browserName !== 'chromium', 'the clipboard permissions are Chromium\'s');
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const errors = await boot(page);
    await pass(page, [10, 22, 25, 45, 22, 62]);
    await pass(page, [10, 23, 26, 45, 23, 62]);
    await pass(page, [10, 22, 25, 45, 22, 62]);
    await page.locator('.fc-copy').click();
    await expect(page.locator('.fc-copy')).toHaveText('COPIED!');
    const kept = JSON.parse(await page.evaluate(() => localStorage.getItem('dsl_frame_counter_track')));
    expect(kept).toEqual({
        bars: [
            { phases: [
                { duration: 12, styleClass: 'bg-tick-start', label: 'Startup: 12f' },
                { duration: 3, styleClass: 'bg-tick-active', label: 'Active: 3f' },
                { duration: 20, styleClass: 'bg-tick-recov', label: 'Recovery: 20f' },
            ] },
            { phases: [
                { duration: 12, styleClass: 'bg-transparent', label: '' },
                { duration: 40, styleClass: 'bg-tick-targetstun', label: 'Target Stun: 40f' },
            ] },
        ],
        length: 52,
        passes: 3,
    });
    // Windows' clipboard gives the lines back with \r\n.
    const text = await page.evaluate(() => navigator.clipboard.readText());
    expect(text.split(/\r?\n/)).toEqual([
        'Startup: 12f', 'Active: 3f', 'Recovery: 20f', 'Target Stun: 40f', '', '3 passes:',
        '1. frame-counter-60fps.webm: Startup 12, Active 3, Recovery 20, Gap 12, Target Stun 40',
        '2. frame-counter-60fps.webm: Startup 13, Active 3, Recovery 19, Gap 13, Target Stun 39',
        '3. frame-counter-60fps.webm: Startup 12, Active 3, Recovery 20, Gap 12, Target Stun 40',
    ]);
    expect(errors).toEqual([]);
});

test('phases come from the Skill Card\'s types; changing them asks first and clears the passes, and the opponent\'s track can be off', async ({ page }) => {
    const errors = await boot(page);
    const types = await page.locator('.fc-phase-type').first().locator('option').evaluateAll(o => o.map(x => x.value));
    expect(types).toEqual(await page.evaluate(() => Object.keys(window.FRAME_COLORS)));
    await pass(page, [10, 22, 25, 45, 22, 62]);

    // Called off, nothing changes.
    await page.locator('[data-fc-add-phase="0"]').click();
    await page.locator('#site-confirm-cancel').click();
    await expect(page.locator('[data-fc-track="0"] .fc-phase')).toHaveCount(3);
    expect(await passRows(page)).toHaveLength(1);

    await page.locator('[data-fc-add-phase="0"]').click();
    await page.locator('#site-confirm-ok').click();
    await expect(page.locator('[data-fc-track="0"] .fc-phase')).toHaveCount(4);
    expect(await passRows(page)).toHaveLength(0);
    await expect(page.locator('.fc-mark-group').first().locator('.fc-mark')).toHaveCount(5);

    // Nothing counted yet, so no question.
    await page.locator('[data-fc-track-on]').uncheck();
    await expect(page.locator('#site-confirm-ok')).toBeHidden();
    await expect(page.locator('.fc-mark-group')).toHaveCount(1);
    await expect(page.locator('[data-fc-track="1"] .fc-phase')).toHaveCount(0);
    await markAt(page, [10, 22, 25, 30, 45]);
    await page.locator('.fc-add-pass').click();
    expect(await passRows(page)).toEqual([['12', '3', '5', '15']]);
    expect(errors).toEqual([]);
});

test('the phases and passes are kept on the device, and the marks are not', async ({ page }) => {
    const errors = await boot(page);
    await pass(page, [10, 22, 25, 45, 22, 62]);
    await markAt(page, [12]);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('.fc-passes tbody tr')).toHaveCount(1, { timeout: 20000 });
    expect(await passRows(page)).toEqual([['12', '3', '20', '12', '40']]);
    await expect(page.locator('.fc-mark-frame').first()).toHaveText('-');
    await page.locator('.fc-copy-row').getByText('CLEAR').click();
    await page.locator('#site-confirm-ok').click();
    await expect(page.locator('.fc-passes tbody tr')).toHaveCount(0);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('.fc-tool')).toBeVisible({ timeout: 20000 });
    await expect(page.locator('.fc-passes tbody tr')).toHaveCount(0);
    expect(errors).toEqual([]);
});

test('the frame drop check marks a frame that looks like the one before, on the pass, the bar and the frame, and nothing on a clean recording', async ({ page }) => {
    const errors = await boot(page, DROPPED);
    await pass(page, [30, 35, 38, 50, 35, 55]);
    const drops = page.locator('.fc-passes tbody tr .fc-pass-drops');
    await expect(drops).toHaveText('⚠ 1');
    await expect(drops).toHaveAttribute('data-tip', 'Frame 40 looks the same as frame 39');
    await expect(page.locator('.fc-drop-tick')).toHaveCount(1);
    await expect(page.locator('.fc-drop-tick')).toHaveAttribute('data-frame', '40');
    await goTo(page, 40);
    await expect(page.locator('.fc-frame-note')).toBeVisible();
    await goTo(page, 41);
    await expect(page.locator('.fc-frame-note')).toBeHidden();
    // Stepping onto it finds it too, before any pass covers it.
    await open(page, DROPPED);
    await expect(page.locator('.fc-drop-tick')).toHaveCount(0);
    await goTo(page, 39);
    await page.keyboard.press('Period');
    await expectFrame(page, 40);
    await expect(page.locator('.fc-frame-note')).toBeVisible();
    await expect(page.locator('.fc-drop-tick[data-frame="40"]')).toHaveCount(1);

    await open(page, CLIP);
    await pass(page, [30, 35, 38, 50, 35, 55]);
    await expect(page.locator('.fc-passes tbody tr').nth(1).locator('.fc-pass-drops')).toHaveText('0');
    await expect(page.locator('.fc-drop-tick')).toHaveCount(0);
    await goTo(page, 40);
    await expect(page.locator('.fc-frame-note')).toBeHidden();
    expect(errors).toEqual([]);
});

test('the difference view lights what changed since the frame before, and nothing else', async ({ page }) => {
    const errors = await boot(page);
    await goTo(page, 30);
    await page.locator('.fc-switches').getByText('Difference view').click();
    const diff = page.locator('.fc-diff');
    await expect(diff).toBeVisible();
    await expect(diff).toHaveAttribute('data-frame', '30');
    // Frame 29 to 30: the bar moved from x 116 to 120 (rows 80 to 170), and of the
    // squares only the last two changed (29 is 00011101, 30 is 00011110).
    const lit = await diff.evaluate((canvas) => {
        const g = canvas.getContext('2d');
        const d = g.getImageData(0, 0, canvas.width, canvas.height).data;
        const probe = document.createElement('canvas').getContext('2d');
        probe.fillStyle = getComputedStyle(document.querySelector('.fc-tool')).getPropertyValue('--fc-lit').trim();
        probe.fillRect(0, 0, 1, 1);
        const [r, gr, b] = probe.getImageData(0, 0, 1, 1).data;
        const isLit = (x, y) => { const i = (y * canvas.width + x) * 4; return d[i] === r && d[i + 1] === gr && d[i + 2] === b; };
        const inBar = (x, y) => y >= 78 && y <= 172 && x >= 113 && x <= 143;
        const inSquare = (x, y) => y >= 6 && y <= 40 && ((x >= 6 + 6 * 38 && x <= 40 + 6 * 38) || (x >= 6 + 7 * 38 && x <= 40 + 7 * 38));
        let inside = 0;
        let outside = 0;
        for (let y = 0; y < canvas.height; y++) {
            for (let x = 0; x < canvas.width; x++) {
                if (!isLit(x, y)) continue;
                if (inBar(x, y) || inSquare(x, y)) inside++; else outside++;
            }
        }
        return { inside, outside, size: [canvas.width, canvas.height], barEdge: isLit(118, 120), squareLit: isLit(8 + 7 * 38 + 15, 23), stillSquare: isLit(8 + 3 * 38 + 15, 23) };
    });
    expect(lit.size).toEqual([320, 180]);
    expect(lit.outside).toBe(0);
    expect(lit.inside).toBeGreaterThan(500);
    expect(lit.barEdge).toBe(true);
    expect(lit.squareLit).toBe(true);
    expect(lit.stillSquare).toBe(false);
    // It follows the frame, and goes with the switch.
    await page.keyboard.press('Period');
    await expect(diff).toHaveAttribute('data-frame', '31');
    await page.locator('.fc-switches').getByText('Difference view').click();
    await expect(diff).toBeHidden();
    expect(errors).toEqual([]);
});

test('the zoom shows the part of the frame that was clicked, magnified', async ({ page }) => {
    const errors = await boot(page);
    await goTo(page, 30);
    await page.locator('.fc-switches').getByText('Zoom').click();
    await expect(page.locator('.fc-zoom')).toBeVisible();
    // The bar is white at x 120 to 140 on frame 30; the ground beside it is dark.
    const centre = () => page.locator('.fc-zoom-canvas').evaluate((c) => {
        const d = c.getContext('2d').getImageData(Math.floor(c.width / 2), Math.floor(c.height / 2), 1, 1).data;
        return d[0];
    });
    const clickVideoAt = async (x, y) => {
        const box = await page.locator('.fc-layer').boundingBox();
        await page.mouse.click(box.x + box.width * x / 320, box.y + box.height * y / 180);
    };
    await clickVideoAt(130, 125);
    await expect.poll(centre).toBeGreaterThan(200);
    await clickVideoAt(60, 125);
    await expect.poll(centre).toBeLessThan(60);
    // The spot on the picture is where the box is looking.
    const spot = await page.locator('.fc-zoom-spot').boundingBox();
    const layer = await page.locator('.fc-layer').boundingBox();
    const middle = (spot.x + spot.width / 2 - layer.x) / layer.width * 320;
    expect(Math.abs(middle - 60)).toBeLessThan(2);
    await page.locator('.fc-switches').getByText('Zoom').click();
    await expect(page.locator('.fc-zoom')).toBeHidden();
    await expect(page.locator('.fc-zoom-spot')).toBeHidden();
    expect(errors).toEqual([]);
});

test('a file that is not a video, or will not play, is said so, and the tool stays', async ({ page }) => {
    const errors = await boot(page, null);
    await page.locator('[data-fc-file]').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') });
    await expect(page.locator('.fc-file-note')).toHaveText('That is not a video.');
    await page.locator('[data-fc-file]').setInputFiles({ name: 'broken.webm', mimeType: 'video/webm', buffer: Buffer.from('not a video at all') });
    await expect(page.locator('.fc-file-note')).toHaveText('This browser cannot play that file. MP4 and WebM work in every browser.');
    // Not swapped for the missing-media notice a dead link on a page gets.
    await expect(page.locator('.media-missing-notice')).toHaveCount(0);
    await expect(page.locator(VIDEO)).toHaveCount(1);
    await open(page, CLIP);
    await expect(page.locator('.fc-file-note')).toHaveText('');
    expect(errors).toEqual([]);
});

test('a file\'s name is shown as text, never markup', async ({ page }) => {
    const errors = await boot(page, null);
    const name = '<img src=x onerror="window.pwned=1">.webm';
    await page.locator('[data-fc-file]').setInputFiles({ name, mimeType: 'video/webm', buffer: require('fs').readFileSync(CLIP) });
    await expect(page.locator('.wiki-player-count')).toHaveText(/\/ 120$/, { timeout: 10000 });
    await expect(page.locator('.fc-file-name')).toHaveText(name);
    await pass(page, [10, 22, 25, 45, 22, 62]);
    await expect(page.locator('.fc-pass-name')).toHaveText(name);
    await expect(page.locator('.fc-tool img')).toHaveCount(0);
    expect(await page.evaluate(() => window.pwned)).toBeUndefined();
    expect(errors).toEqual([]);
});

test('axe finds nothing on the tool with a pass counted', async ({ page }) => {
    const errors = await boot(page);
    await pass(page, [10, 22, 25, 45, 22, 62]);
    await page.locator('.fc-switches').getByText('Zoom').click();
    const { violations } = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .include('.fc-tool').analyze();
    expect(violations.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).join(', ')}`)).toEqual([]);
    expect(errors).toEqual([]);
});
