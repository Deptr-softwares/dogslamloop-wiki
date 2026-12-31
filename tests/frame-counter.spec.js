// The Frame Counter (tools/frame-counter/): a move's frames counted from a recording on
// the reader's own computer, over several passes, and copied as a Frame Track.
//
// The owner's calls this file holds the tool to: each phase takes the count seen most
// often (the Mode), copying waits for 3 passes, and a tie or passes more than 1 frame
// apart is marked; the extras are a frame drop check, a difference view and a zoom;
// steps of 1, 5, 10, 25, 60 and 100 frames each way; the Phases first, above OPEN A
// RECORDING, with their line on what to set first; a strip under the player, one block
// per frame, the marked phases in their colours; MARK in order, a phase fixed on the
// strip; a change of phases loses nothing, and a pass counted with other phases is set
// apart. Mine, written back and kept: the recording is never uploaded; a pass is a mark
// at the first frame of each phase and one at the frame after the last; the opponent's
// track starts at the same press, so its gap comes by itself; [ and ] put the picked
// phase's first or last frame on the frame on screen.
//
// The recordings are frozen fixtures (tests/fixtures/frame-counter-clips.make.js says
// how they were made): 120 frames at 60 a second, each showing its own number as eight
// squares, and a white bar that moves 4px a frame. The dropped one repeats frame 39
// where frame 40 would be. The long-recording parts are frame-counter-repeats.spec.js.
const { test, expect } = require('@playwright/test');
const AxeBuilder = require('@axe-core/playwright').default;
const fs = require('fs');
const path = require('path');

const PAGE = '/tools/frame-counter/index.html';
const CLIP = path.join(__dirname, 'fixtures', 'frame-counter-60fps.webm');
const DROPPED = path.join(__dirname, 'fixtures', 'frame-counter-dropped.webm');
// The 60 fps one's two seconds recorded at 30 a second: each of its frames fills two.
const THIRTY = path.join(__dirname, 'fixtures', 'frame-counter-30fps.webm');
// 60 fps, still from frame 10 to 40, and frames 70, 80, 90, 100 and 110 repeating the one before.
const STUTTER = path.join(__dirname, 'fixtures', 'frame-counter-stutter.webm');
const VIDEO = '.fc-player video';

async function boot(page, clip = CLIP) {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.setViewportSize({ width: 1400, height: 1200 });
    await page.goto(PAGE, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.fc-tool .wiki-player-count')).toBeVisible({ timeout: 20000 });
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
const block = (page, t, k) => page.locator(`.fc-strip-row[data-fc-strip-track="${t}"] .fc-block[data-frame="${k}"]`);
const here = (page) => page.locator('.fc-strip-row[data-fc-strip-track="0"] .fc-block.is-here');
const next = (page) => page.locator('.fc-next');
const region = (page, t, i) => page.locator(`[data-fc-region="${t}:${i}"]`);
const regionCounts = (page, t) => page.locator(`.fc-region-row:nth-child(${t + 1}) .fc-region-count`).allTextContents();
const note = (page) => page.locator('.fc-mark-note');
// A palette variable as the browser paints it, and that it reached the browser at all.
async function painted(page, variable) {
    return page.evaluate((v) => {
        const probe = document.createElement('div');
        probe.style.background = `var(${v})`;
        document.querySelector('.fc-tool').appendChild(probe);
        const out = getComputedStyle(probe).backgroundColor;
        probe.remove();
        return out;
    }, variable);
}
const pauseClip = (page) => page.locator(VIDEO).evaluate(v => v.pause());
const backgroundOf = (loc) => loc.evaluate(e => getComputedStyle(e).backgroundColor);
// The strip on screen, as a reader has it before pointing at it.
const stripInView = (page) => page.locator('.fc-strip').scrollIntoViewIfNeeded();
// A phase picked in the site's dropdown, by the field's name.
async function pickPhase(page, name, label) {
    await page.getByRole('combobox', { name }).click();
    await page.getByRole('option', { name: label, exact: true }).click();
}

test('a recording opens in the page and is never uploaded, and every step button and key lands on the frame it names, stopping at the first and the last', async ({ page }) => {
    const sent = [];
    page.on('request', r => { if (['POST', 'PUT'].includes(r.method())) sent.push(r.url()); });
    const errors = await boot(page);
    expect(await page.locator(VIDEO).evaluate(v => v.currentSrc)).toMatch(/^blob:/);
    await expect(page.locator('.fc-file-name')).toHaveText('frame-counter-60fps.webm');
    // Twelve, the smallest in the middle.
    expect(await page.locator('.fc-steps .fc-step').evaluateAll(b => b.map(x => x.textContent)))
        .toEqual(['-100', '-60', '-25', '-10', '-5', '-1', '+1', '+5', '+10', '+25', '+60', '+100']);

    const moves = [
        [50, 1, 51], [50, -1, 49], [50, 5, 55], [50, -5, 45], [50, 10, 60], [50, -10, 40], [50, 25, 75], [50, -25, 25],
        [50, 60, 110], [60, -60, 0], [10, 100, 110], [100, -100, 0],
        // The first and the last frame hold.
        [110, 25, 119], [3, -5, 0], [119, 1, 119], [0, -1, 0], [30, 100, 119], [90, -100, 0],
    ];
    for (const [from, by, to] of moves) {
        await goTo(page, from);
        await page.locator(`[data-fc-step="${by}"]`).click();
        await expectFrame(page, to);
        expect(await shownCode(page), `${from} ${by > 0 ? '+' : ''}${by}`).toBe(to);
    }

    await goTo(page, 20);
    await page.evaluate(() => document.activeElement && document.activeElement.blur());
    const steps = [['Period', 21], ['Period', 22], ['Comma', 21], ['Shift+Period', 31], ['Shift+Comma', 21]];
    for (const [key, n] of steps) {
        await page.keyboard.press(key);
        await expectFrame(page, n);
        expect(await shownCode(page), key).toBe(n);
    }
    // The player's own one-frame pair is not drawn beside the step buttons' -1 and +1;
    // clip-player.spec.js presses it on a character page's clip.
    await expect(page.locator('.fc-player [data-player-step]')).toHaveCount(2);
    for (const own of await page.locator('.fc-player [data-player-step]').all()) await expect(own).toBeHidden();
    expect(sent).toEqual([]);
    expect(errors).toEqual([]);
});

test('a frame typed in the field goes there on Enter or GO, holding at the ends; an empty field goes nowhere', async ({ page }) => {
    const errors = await boot(page);
    const field = page.getByRole('spinbutton', { name: 'Go to frame' });
    await field.fill('77');
    await field.press('Enter');
    await expectFrame(page, 77);
    expect(await shownCode(page)).toBe(77);
    await field.fill('500');
    await page.getByRole('button', { name: 'Go to the frame typed' }).click();
    await expectFrame(page, 119);
    await field.fill('');
    await field.press('Enter');
    await expectFrame(page, 119);
    await field.fill('3');
    await field.press('Enter');
    await expectFrame(page, 3);
    expect(await shownCode(page)).toBe(3);
    expect(errors).toEqual([]);
});

// Every 25 ms for a while: the frames the recording shows while it plays.
const framesWhilePlaying = (page, ms) => page.evaluate(async ({ sel, ms }) => {
    const v = document.querySelector(sel);
    const out = [];
    const end = performance.now() + ms;
    while (performance.now() < end) {
        out.push(window.clipFrame(v));
        await new Promise(r => setTimeout(r, 25));
    }
    return out;
}, { sel: VIDEO, ms });

test('LOOP plays a pass from its first mark to its last, over and over; a step, a mark or LOOP again stops it', async ({ page }) => {
    const errors = await boot(page);
    // From frame 10 to 62.
    await pass(page, [10, 22, 25, 45, 22, 62]);
    const loop = page.locator('.fc-pass-loop');
    const paused = () => page.locator(VIDEO).evaluate(v => v.paused);
    await loop.click();
    await expect(loop).toHaveAttribute('aria-pressed', 'true');
    const seen = await framesWhilePlaying(page, 3000);
    const wraps = seen.filter((f, i) => i > 0 && f < seen[i - 1] - 20).length;
    expect(wraps, seen.join(' ')).toBeGreaterThanOrEqual(2);
    expect(Math.min(...seen)).toBeGreaterThanOrEqual(10);
    expect(Math.max(...seen)).toBeGreaterThanOrEqual(55);
    // The wrap comes on the first frame drawn on or past the last mark, and the clock runs
    // between frames, so a frame or two past it can be read.
    expect(Math.max(...seen)).toBeLessThanOrEqual(64);
    // A step.
    await page.keyboard.press('Period');
    await expect.poll(paused).toBe(true);
    await expect(loop).toHaveAttribute('aria-pressed', 'false');
    const at = await page.locator(VIDEO).evaluate(v => window.clipFrame(v));
    await page.waitForTimeout(400);
    expect(await page.locator(VIDEO).evaluate(v => window.clipFrame(v))).toBe(at);
    // A mark.
    await loop.click();
    await expect.poll(paused).toBe(false);
    await page.keyboard.press('KeyM');
    await expect.poll(paused).toBe(true);
    await expect(loop).toHaveAttribute('aria-pressed', 'false');
    await expect(next(page)).toHaveText('Next: Active starts');
    // LOOP again.
    await loop.click();
    await expect.poll(paused).toBe(false);
    await loop.click();
    await expect.poll(paused).toBe(true);
    await expect(loop).toHaveAttribute('aria-pressed', 'false');
    // ✖ on the pass that plays.
    await loop.click();
    await expect.poll(paused).toBe(false);
    await page.locator('.fc-pass-remove').click();
    await expect.poll(paused).toBe(true);
    await page.getByRole('button', { name: 'UNDO' }).click();
    // Another recording, opened while it plays: played there, nothing wraps back to 10.
    await loop.click();
    await expect.poll(paused).toBe(false);
    await open(page, DROPPED);
    await expect(loop).toHaveCount(0);
    await goTo(page, 50);
    await page.keyboard.press('Space');
    const after = await framesWhilePlaying(page, 1500);
    // The player's Repeat starts the clip again from its end; the old loop would have at 62.
    const back = after.findIndex((f, i) => i > 0 && f < after[i - 1] - 20);
    expect(Math.max(...(back < 0 ? after : after.slice(0, back))), after.join(' ')).toBeGreaterThan(100);
    expect(errors).toEqual([]);
});

test('Space and K play and pause, Enter adds the pass, Shift and N goes back a bookmark; on a button Space and Enter press the button', async ({ page }) => {
    const errors = await boot(page);
    const video = page.locator(VIDEO);
    await goTo(page, 10);
    await page.evaluate(() => document.activeElement && document.activeElement.blur());
    for (const [key, playing] of [['Space', true], ['Space', false], ['k', true], ['k', false]]) {
        await page.keyboard.press(key);
        await expect.poll(() => video.evaluate(v => !v.paused), key).toBe(playing);
    }
    // Bookmarks on 10 and 30, then back from 50.
    for (const n of [10, 30]) { await goTo(page, n); await page.keyboard.press('KeyB'); }
    await goTo(page, 50);
    await page.keyboard.press('Shift+KeyN');
    await expectFrame(page, 30);
    await page.keyboard.press('Shift+KeyN');
    await expectFrame(page, 10);
    await page.keyboard.press('KeyN');
    await expectFrame(page, 30);

    await markAt(page, [10, 22, 25, 45, 24, 60]);
    await expect(next(page)).toHaveText('Next: ADD PASS');
    // Focused, TAKE BACK takes its press, and no pass is added.
    await page.getByRole('button', { name: 'TAKE BACK' }).focus();
    await page.keyboard.press('Enter');
    await expect(next(page)).toHaveText(/^Next: Target Stun ends$/);
    expect(await passRows(page)).toEqual([]);
    await goTo(page, 60);
    await page.evaluate(() => document.activeElement && document.activeElement.blur());
    await page.keyboard.press('KeyM');
    await page.keyboard.press('Enter');
    expect(await passRows(page)).toEqual([['12', '3', '20', '14', '36']]);
    expect(errors).toEqual([]);
});

test('KEYS and ? open the list of keys, and every key it lists is one the tool answers', async ({ page }) => {
    const errors = await boot(page);
    const box = page.getByRole('dialog', { name: 'KEYS' });
    await page.getByRole('button', { name: 'KEYS' }).click();
    await expect(box).toBeVisible();
    const listed = await box.locator('tr').evaluateAll(rows => rows.map(r => [r.querySelector('kbd').textContent, r.cells[1].textContent]));
    expect(listed.length).toBeGreaterThan(10);
    expect(await box.locator('kbd').evaluateAll(ks => ks.every(k => k.getAttribute('translate') === 'no'))).toBe(true);
    await page.keyboard.press('Escape');
    await expect(box).toBeHidden();

    // Each listed key, pressed as its words say, is taken by the tool.
    await page.evaluate(() => {
        window.__taken = [];
        // The Shift press of its own is left out: only the key it holds down.
        window.addEventListener('keydown', (e) => { if (e.key !== 'Shift') window.__taken.push(e.defaultPrevented); });
    });
    const press = (words) => words.replace(/^Shift \+ /, 'Shift+').replace(/^([A-Z])$/, (m, c) => `Key${c}`);
    for (const [words] of listed) {
        await goTo(page, 60);
        await page.evaluate(() => { document.activeElement && document.activeElement.blur(); window.__taken = []; });
        await page.keyboard.press(press(words));
        expect(await page.evaluate(() => window.__taken), words).toEqual([true]);
        if (words === '?') {
            await expect(box).toBeVisible();
            await page.keyboard.press('Escape');
        }
        await pauseClip(page);
    }
    // A key it does not list is left to the page.
    await page.evaluate(() => { window.__taken = []; });
    await page.keyboard.press('KeyX');
    expect(await page.evaluate(() => window.__taken)).toEqual([false]);
    expect(errors).toEqual([]);
});

test('the phases come first, above OPEN A RECORDING, with the line on what to set first', async ({ page }) => {
    const errors = await boot(page, null);
    const phases = page.locator('.fc-phasing');
    await expect(phases.locator('.fc-section-title')).toHaveText('Phases');
    await expect(phases.locator('.fc-section-line')).toContainText('You need to define the move segments/phases first');
    const order = await page.evaluate(() => {
        const [a, b] = [document.querySelector('.fc-phasing'), document.querySelector('.fc-open')];
        return !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    });
    expect(order).toBe(true);
    const [p, o] = [await page.locator('.fc-phases').boundingBox(), await page.locator('.fc-open').boundingBox()];
    expect(p.y + p.height).toBeLessThanOrEqual(o.y);
    expect(errors).toEqual([]);
});

test('the strip is one block per frame around the frame on screen, outlines it after a step and while playing, and a click shows that frame', async ({ page }) => {
    const errors = await boot(page, null);
    await expect(page.locator('.fc-strip')).toBeHidden();
    await open(page, CLIP);
    await goTo(page, 60);
    const blocks = page.locator('.fc-strip-row[data-fc-strip-track="0"] .fc-block');
    const fits = await page.locator('.fc-main').evaluate(m => Math.floor(m.clientWidth / 8));
    const frames = await blocks.evaluateAll(b => b.map(x => Number(x.dataset.frame)));
    expect(frames.length).toBe(Math.min(120, fits));
    // In order, one apart, with the frame on screen in the middle.
    frames.forEach((f, i) => expect(f).toBe(frames[0] + i));
    await expect(here(page)).toHaveAttribute('data-frame', '60');
    expect(Math.abs(frames.indexOf(60) - Math.floor(frames.length / 2))).toBeLessThanOrEqual(1);
    expect((await blocks.first().boundingBox()).width).toBeGreaterThanOrEqual(7.5);
    // The opponent's row is the same frames.
    expect(await page.locator('.fc-strip-row[data-fc-strip-track="1"] .fc-block').count()).toBe(frames.length);

    await page.evaluate(() => document.activeElement && document.activeElement.blur());
    await page.keyboard.press('Period');
    await expectFrame(page, 61);
    await expect(here(page)).toHaveAttribute('data-frame', '61');
    await expect(here(page)).toHaveCount(1);

    // While it plays, the outline is the frame the player's counter says, every time the
    // player draws: the two are drawn together. Against the clip's own clock it can be a
    // frame or three behind in Firefox, and so can the counter.
    await goTo(page, 0);
    await page.locator('.fc-player [data-player-toggle]').click();
    const seen = new Set();
    for (let n = 0; n < 6; n++) {
        await page.waitForTimeout(120);
        const [counted, outlined] = await page.evaluate(() => [
            Number(/frame (\d+)/.exec(document.querySelector('.fc-player .wiki-player-count').textContent)[1]),
            Number(document.querySelector('.fc-strip-row .fc-block.is-here').dataset.frame),
        ]);
        expect(outlined).toBe(counted);
        seen.add(outlined);
    }
    expect(seen.size).toBeGreaterThan(2);
    await page.locator('.fc-player [data-player-toggle]').click();
    const stopped = await page.evaluate(sel => window.clipFrame(document.querySelector(sel)), VIDEO);
    await expect(here(page)).toHaveAttribute('data-frame', String(stopped));

    await goTo(page, 50);
    await stripInView(page);
    const target = await block(page, 0, 38).boundingBox();
    await page.mouse.click(target.x + target.width / 2, target.y + target.height / 2);
    await expectFrame(page, 38);
    expect(await shownCode(page)).toBe(38);
    await expect(here(page)).toHaveAttribute('data-frame', '38');

    // On a phone: fewer frames, none narrower than 8px, and no sideways scroll.
    await page.setViewportSize({ width: 390, height: 900 });
    await expect.poll(() => blocks.count()).toBeLessThan(frames.length);
    expect((await blocks.first().boundingBox()).width).toBeGreaterThanOrEqual(7.5);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    expect(errors).toEqual([]);
});

test('MARK sets each boundary in order, each phase shows on the strip in the Skill Card\'s colour with its count, and a mark out of order is refused', async ({ page }) => {
    const errors = await boot(page);
    await expect(next(page)).toHaveText('Next: Startup starts');
    await markAt(page, [10]);
    await expect(next(page)).toHaveText('Next: Active starts');
    // The phase being marked runs up to the frame on screen.
    await goTo(page, 15);
    await expect(block(page, 0, 12)).toHaveClass(/is-open/);
    await expect(block(page, 0, 15)).not.toHaveClass(/is-open/);
    await markAt(page, [22]);

    const startup = await painted(page, '--frame-color-start');
    expect(startup).not.toBe('rgba(0, 0, 0, 0)');
    for (const k of [10, 15, 21]) {
        await expect(block(page, 0, k)).toHaveClass(/bg-tick-start/);
        expect(await backgroundOf(block(page, 0, k)), `frame ${k}`).toBe(startup);
    }
    for (const k of [9, 22]) expect(await backgroundOf(block(page, 0, k)), `frame ${k}`).not.toBe(startup);
    await expect(region(page, 0, 0)).toContainText('Startup 12');

    // Recovery cannot start before Active did.
    await goTo(page, 20);
    await page.keyboard.press('KeyM');
    await expect(note(page)).toHaveText('Recovery starts must be after Active starts.');
    await expect(next(page)).toHaveText('Next: Recovery starts');
    await markAt(page, [25, 45]);
    await expect(note(page)).toHaveText('');
    const active = await painted(page, '--frame-color-active');
    const recovery = await painted(page, '--frame-color-recov');
    expect(await backgroundOf(block(page, 0, 23))).toBe(active);
    expect(await backgroundOf(block(page, 0, 44))).toBe(recovery);
    expect(await regionCounts(page, 0)).toEqual(['12', '3', '20']);
    // The hit cannot come before the press.
    await goTo(page, 5);
    await page.keyboard.press('KeyM');
    await expect(note(page)).toHaveText('Target Stun starts must not be before Startup starts.');

    // Backspace and TAKE BACK unset the last mark set.
    await markAt(page, [22]);
    await expect(next(page)).toHaveText('Next: Target Stun ends');
    await page.keyboard.press('Backspace');
    await expect(next(page)).toHaveText('Next: Target Stun starts');
    await page.locator('.fc-mark-actions').getByText('TAKE BACK').click();
    await expect(next(page)).toHaveText('Next: Recovery ends');
    await expect(region(page, 0, 2)).toBeDisabled();
    expect(await regionCounts(page, 0)).toEqual(['12', '3', '-']);
    expect(errors).toEqual([]);
});

test('a pass counts the gaps between its marks, and the opponent\'s gap comes from the press', async ({ page }) => {
    const errors = await boot(page);
    await expect(page.locator('.fc-add-pass')).toBeDisabled();
    await markAt(page, [10, 22, 25, 45]);
    await expect(next(page)).toHaveText('Next: Target Stun starts');
    await markAt(page, [22]);
    await expect(page.locator('.fc-add-pass')).toBeDisabled();
    await markAt(page, [62]);
    await expect(next(page)).toHaveText('Next: ADD PASS');
    expect(await regionCounts(page, 1)).toEqual(['12', '40']);
    await page.locator('.fc-add-pass').click();
    expect(await passRows(page)).toEqual([['12', '3', '20', '12', '40']]);
    // The marks start again for the next pass.
    await expect(next(page)).toHaveText('Next: Startup starts');
    expect(await regionCounts(page, 0)).toEqual(['-', '-', '-']);
    expect(errors).toEqual([]);
});

test('[ and ] put the picked phase\'s first or last frame on the frame on screen, a phase never goes below a frame, and dragging its edge moves it', async ({ page }) => {
    const errors = await boot(page);
    await page.locator('[data-fc-remove-track="1"]').click();
    await markAt(page, [10, 22, 25, 45]);
    await goTo(page, 20);
    await page.keyboard.press('BracketLeft');
    await expect(note(page)).toHaveText('Click a phase on the strip first.');

    // A click on the strip picks the phase there.
    await stripInView(page);
    const at = await block(page, 0, 23).boundingBox();
    await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
    await expectFrame(page, 23);
    await expect(region(page, 0, 1)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.fc-strip-pick')).toHaveCount(1);
    await goTo(page, 20);
    await page.keyboard.press('BracketLeft');
    expect(await regionCounts(page, 0)).toEqual(['10', '5', '20']);
    await goTo(page, 30);
    await page.keyboard.press('BracketRight');
    expect(await regionCounts(page, 0)).toEqual(['10', '11', '14']);
    // Recovery keeps a frame, and so does Startup.
    await goTo(page, 50);
    await page.keyboard.press('BracketRight');
    expect(await regionCounts(page, 0)).toEqual(['10', '24', '1']);
    await goTo(page, 3);
    await page.keyboard.press('BracketLeft');
    expect(await regionCounts(page, 0)).toEqual(['1', '33', '1']);

    // The buttons pick a phase too.
    await region(page, 0, 0).click();
    await expect(region(page, 0, 0)).toHaveAttribute('aria-pressed', 'true');
    await expect(region(page, 0, 1)).toHaveAttribute('aria-pressed', 'false');
    await goTo(page, 15);
    await page.keyboard.press('BracketRight');
    expect(await regionCounts(page, 0)).toEqual(['6', '28', '1']);

    // Dragging the edge between Startup and Active, with the pointer.
    await goTo(page, 30);
    const edge = page.locator('[data-fc-edge="0:1"]');
    await stripInView(page);
    const from = await edge.boundingBox();
    const to = await block(page, 0, 20).boundingBox();
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y + to.height / 2, { steps: 6 });
    await page.mouse.up();
    expect(await regionCounts(page, 0)).toEqual(['10', '24', '1']);
    // Never past the phase before it.
    const left = await block(page, 0, 2).boundingBox();
    const now = await edge.boundingBox();
    await page.mouse.move(now.x + now.width / 2, now.y + now.height / 2);
    await page.mouse.down();
    await page.mouse.move(left.x, left.y + left.height / 2, { steps: 6 });
    await page.mouse.up();
    expect(await regionCounts(page, 0)).toEqual(['1', '33', '1']);
    await page.locator('.fc-add-pass').click();
    expect(await passRows(page)).toEqual([['1', '33', '1']]);
    expect(errors).toEqual([]);
});

test('an edge dragged while the recording plays stays under the pointer', async ({ page }) => {
    const errors = await boot(page);
    await page.locator('[data-fc-remove-track="1"]').click();
    await markAt(page, [10, 22, 40, 70]);
    // Far enough in that the strip moves on as the frame does.
    await goTo(page, 60);
    await stripInView(page);
    const edge = await page.locator('[data-fc-edge="0:2"]').boundingBox();
    const to = await block(page, 0, 30).boundingBox();
    await page.mouse.move(edge.x + edge.width / 2, edge.y + edge.height / 2);
    await page.mouse.down();
    await page.evaluate(sel => document.querySelector(sel).play(), VIDEO);
    await page.waitForTimeout(400);
    await page.mouse.move(to.x, to.y + to.height / 2, { steps: 4 });
    await page.mouse.up();
    await page.evaluate(sel => document.querySelector(sel).pause(), VIDEO);
    expect(await page.evaluate(sel => window.clipFrame(document.querySelector(sel)), VIDEO)).toBeGreaterThan(65);
    expect(await regionCounts(page, 0)).toEqual(['12', '8', '40']);
    expect(errors).toEqual([]);
});

test('each phase takes its Mode: a tie takes none, a spread over 1 frame is marked, and COPY waits for 3 passes', async ({ page }) => {
    const errors = await boot(page);
    const copy = page.locator('.fc-copy');
    await expect(page.locator('.fc-agreed th')).toHaveText('Mode');
    await expect(page.locator('.fc-agree th')).toHaveText('Mode\'s ratio');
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

test('a count that is not the Mode is marked, its tip saying the Mode; a tie has no Mode, so nothing in it is', async ({ page }) => {
    const errors = await boot(page);
    await pass(page, [10, 22, 25, 45, 22, 62]);
    await pass(page, [10, 22, 25, 45, 22, 62]);
    await pass(page, [10, 23, 26, 45, 23, 62]);
    const odd = page.locator('.fc-passes tbody .fc-count.is-odd');
    expect(await odd.evaluateAll(cells => cells.map(c => [c.closest('tr').dataset.fcPass, c.textContent, c.dataset.tip]))).toEqual([
        ['2', '13', 'Not the Mode (12)'], ['2', '19', 'Not the Mode (20)'], ['2', '13', 'Not the Mode (12)'], ['2', '39', 'Not the Mode (40)'],
    ]);
    // Painted in the yellow text shade; Active beside it, the Mode, is not.
    const yellow = await page.evaluate(() => {
        const probe = document.createElement('span');
        probe.style.color = 'var(--yellow-text)';
        document.querySelector('.fc-tool').appendChild(probe);
        const out = getComputedStyle(probe).color;
        probe.remove();
        return out;
    });
    const third = page.locator('.fc-passes tbody tr').nth(2).locator('.fc-count');
    expect(await third.nth(0).evaluate(c => getComputedStyle(c).color)).toBe(yellow);
    expect(await third.nth(1).evaluate(c => getComputedStyle(c).color)).not.toBe(yellow);
    // 12 against 13: a tie.
    await page.locator('.fc-passes tbody tr').first().locator('.fc-pass-remove').click();
    expect(await agreedRow(page)).toEqual(['tie', '3', 'tie', 'tie', 'tie']);
    await expect(odd).toHaveCount(0);
    expect(errors).toEqual([]);
});

test('at 1400px the table fits its box with no sideways scroll, a long file name wrapping, its last column in view, each Mode under its phase', async ({ page }) => {
    const errors = await boot(page, null);
    const name = 'Locust Guy Second M1 On Block 2026-12-27 18-30-12.webm';
    await page.locator('[data-fc-file]').setInputFiles({ name, mimeType: 'video/webm', buffer: fs.readFileSync(CLIP) });
    await expect(counter(page)).toHaveText(/\/ 120$/);
    for (let n = 0; n < 3; n++) await pass(page, [10, 22, 25, 45, 22, 62]);
    const scroll = page.locator('.fc-table-scroll');
    const [wide, room] = await scroll.evaluate(el => [el.scrollWidth, el.clientWidth]);
    expect(wide, 'no sideways scroll').toBeLessThanOrEqual(room);
    const [box, last] = await Promise.all([scroll.boundingBox(), page.locator('.fc-pass-remove').last().boundingBox()]);
    expect(last.x + last.width).toBeLessThanOrEqual(box.x + box.width);
    await expect(page.locator('.fc-pass-name').first()).toHaveText(name);
    // Each Mode and ratio sits under its own phase's heading.
    const misplaced = await page.evaluate(() => {
        const heads = [...document.querySelectorAll('.fc-passes thead tr:last-child th')].slice(3);
        return ['.fc-agreed', '.fc-agree'].flatMap(row => [...document.querySelectorAll(`${row} .fc-count`)].map((cell, k) => {
            const c = cell.getBoundingClientRect();
            const h = heads[k].getBoundingClientRect();
            const middle = c.left + c.width / 2;
            return middle > h.left && middle < h.right ? null : `${row} ${k}: ${cell.textContent} under ${heads[k].textContent}`;
        })).filter(Boolean);
    });
    expect(misplaced).toEqual([]);
    expect(errors).toEqual([]);
});

test('UNDO puts a removed pass back in its place, kept on the device, until the passes change again', async ({ page }) => {
    const errors = await boot(page);
    await pass(page, [10, 22, 25, 45, 22, 62]);
    await pass(page, [10, 23, 26, 45, 23, 62]);
    await pass(page, [10, 24, 27, 45, 24, 62]);
    const before = await passRows(page);
    const undo = page.getByRole('button', { name: 'UNDO' });
    const line = page.locator('.fc-undo-note');
    await expect(undo).toBeHidden();
    await page.locator('.fc-passes tbody tr').nth(1).locator('.fc-pass-remove').click();
    await expect(line).toHaveText('Pass 2 removed.');
    expect(await passRows(page)).toEqual([before[0], before[2]]);
    await undo.click();
    expect(await passRows(page)).toEqual(before);
    await expect(undo).toBeHidden();
    await expect(line).toHaveText('');
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('dsl_frame_counter')).passes.map(p => p.counts.flat()[0]))).toEqual([12, 13, 14]);
    // A new pass, and the one removed before it is gone for good.
    await page.locator('.fc-passes tbody tr').first().locator('.fc-pass-remove').click();
    await expect(undo).toBeVisible();
    await pass(page, [10, 22, 25, 45, 22, 62]);
    await expect(undo).toBeHidden();
    expect(await passRows(page)).toEqual([before[1], before[2], before[0]]);
    // CLEAR too: nothing is left to put back.
    await page.locator('.fc-passes tbody tr').first().locator('.fc-pass-remove').click();
    await expect(undo).toBeVisible();
    await page.locator('.fc-copy-row').getByText('CLEAR').click();
    await page.locator('#site-confirm-ok').click();
    await expect(page.locator('.fc-passes tbody tr')).toHaveCount(0);
    await expect(undo).toBeHidden();
    expect(errors).toEqual([]);
});

// Advantage is the other player's stun ending against the move ending, both from the
// press: the move here ends on frame 45, 35 frames in.
test('frame advantage from the Mode: on hit for Target Stun, on block for Block Endlag, plus or minus; none on a tie', async ({ page }) => {
    const errors = await boot(page);
    const line = page.locator('.fc-advantage');
    await expect(line).toBeHidden();
    // The stun ends on 60, 50 frames in: +15.
    await pass(page, [10, 22, 25, 45, 24, 60]);
    await expect(line).toHaveText('On hit: +15');
    await expect(line).toHaveAttribute('translate', 'no');
    await pickPhase(page, 'Opponent track, phase 1', 'Block Endlag');
    // That pass was counted with Target Stun, so there is no Mode to read.
    await expect(line).toBeHidden();
    // Blocked, the stun ends on 40, 30 frames in: -5.
    await pass(page, [10, 22, 25, 45, 24, 40]);
    await expect(line).toHaveText('On block: -5');
    await pass(page, [10, 22, 25, 45, 24, 41]);
    expect(await agreedRow(page)).toEqual(['12', '3', '20', '14', 'tie']);
    await expect(line).toBeHidden();
    await pass(page, [10, 22, 25, 45, 24, 55]);
    await pass(page, [10, 22, 25, 45, 24, 55]);
    await expect(line).toHaveText('On block: +10');
    expect(errors).toEqual([]);
});

test('a renamed track\'s phase fields and its ✖ go by the new name at once', async ({ page }) => {
    const errors = await boot(page);
    await page.locator('[data-fc-add-track]').click();
    await page.locator('[data-fc-add-phase="2"]').click();
    await page.locator('[data-fc-track-name="2"]').fill('Second hit');
    for (const n of [1, 2]) await expect(page.getByRole('combobox', { name: `Second hit, phase ${n}`, exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Remove Second hit', exact: true })).toBeVisible();
    await expect(page.getByRole('combobox', { name: /^Track 3/ })).toHaveCount(0);
    expect(errors).toEqual([]);
});

test('with two stunned tracks, each has its line, by name; a track whose stun is not its last phase has none', async ({ page }) => {
    const errors = await boot(page);
    await page.locator('[data-fc-add-track]').click();
    await pickPhase(page, 'Track 3, phase 1', 'Target Stun');
    await page.locator('[data-fc-track-name="2"]').fill('Second hit');
    // Out of the name field, so the marks' keys reach the tool.
    await page.locator('[data-fc-track-name="2"]').blur();
    await markAt(page, [10, 22, 25, 45, 24, 60, 30, 50]);
    await page.locator('.fc-add-pass').click();
    await expect(page.locator('.fc-advantage')).toHaveText('Opponent track, on hit: +15\nSecond hit, on hit: +5');
    // Target Stun, then Misc.
    await page.locator('[data-fc-add-phase="2"]').click();
    await page.locator('[data-fc-track="2"]').getByRole('combobox').nth(1).click();
    await page.getByRole('option', { name: 'Misc', exact: true }).click();
    await markAt(page, [10, 22, 25, 45, 24, 60, 30, 50, 55]);
    await page.locator('.fc-add-pass').click();
    await expect(page.locator('.fc-advantage')).toHaveText('On hit: +15');
    expect(errors).toEqual([]);
});

test('a pass on a 30 fps recording says so in its Frame drops; one dropped frame at 60 fps does not', async ({ page }) => {
    const errors = await boot(page, THIRTY);
    await pass(page, [10, 22, 25, 45, 22, 62]);
    const drops = page.locator('.fc-pass-drops');
    // Each frame like the one before waits up to SHOWN_WAIT for the browser to show it,
    // so a check with many takes seconds.
    await expect(drops.first()).toHaveText('⚠ 30 fps', { timeout: 20000 });
    await expect(drops.first()).toHaveAttribute('data-tip', /30 fps/);
    await open(page, DROPPED);
    await pass(page, [10, 22, 25, 45, 22, 62]);
    await expect(drops.nth(1)).toHaveText('⚠ 1');
    await open(page, CLIP);
    await pass(page, [10, 22, 25, 45, 22, 62]);
    await expect(drops.nth(2)).toHaveText('0');
    expect(errors).toEqual([]);
});

test('at 60 fps, a still stretch and a few drops on their own are drops, not 30 fps', async ({ page }) => {
    const errors = await boot(page, STUTTER);
    // Frames 6 to 50: 11 to 40 look like the one before, all in one run.
    await pass(page, [5, 17, 20, 50, 19, 50]);
    // Frames 63 to 114: five, each on its own, too few for every other frame.
    await pass(page, [62, 74, 77, 114, 76, 114]);
    const drops = page.locator('.fc-pass-drops');
    // As slow as a 30 fps check: every frame in the run waits for the browser.
    await expect(drops.nth(0)).toHaveText('⚠ 30', { timeout: 20000 });
    await expect(drops.nth(1)).toHaveText('⚠ 5', { timeout: 20000 });
    expect(errors).toEqual([]);
});

// Tables as someone pasted them before, frozen: what COPY TABLE and COPY FOR DISCORD wrote
// must still read, whatever they write next.
const THEIR_TSV = [
    'Pass\tRecording\tFrames\tMove track\t\t\tOpponent track\t\tFrame drops',
    '\t\t\tStartup\tActive\tRecovery\tGap\tTarget Stun\t',
    '1\tLocust Guy M1.mp4\t100 to 160\t12\t3\t20\t14\t36\t0',
    '2\tLocust Guy M1.mp4\t300 to 361\t13\t3\t20\t14\t37\t⚠ 1',
    'Mode\t\t\t12\t3\t20\t14\t36\t',
    'Mode\'s ratio\t\t\t1 of 2\t2 of 2\t2 of 2\t2 of 2\t1 of 2\t',
    '',
    'On hit: +15',
].join('\n');
const THEIR_DISCORD = [
    '```',
    'Pass  Recording          Frames      | Move track                | Opponent track    | Frame drops',
    '                                     | Startup  Active  Recovery | Gap  Target Stun  |',
    '1     Locust Guy M1.mp4  100 to 160  | 12       3       20       | 14   36           | 0',
    '3     Locust Guy M1.mp4  -           | 12       4       20       | 14   36           | -',
    'Mode                                 | 12       tie     20       | 14   36           |',
    'Mode\'s ratio                         | 2 of 2   1 of 2  2 of 2   | 2 of 2  2 of 2    |',
    '',
    'On hit: +15',
    '```',
].join('\n');

async function addTheirs(page, text) {
    await page.getByRole('button', { name: 'ADD OTHERS\' PASSES' }).click();
    const box = page.getByRole('dialog', { name: 'ADD OTHERS\' PASSES' });
    await expect(box).toBeVisible();
    await box.getByRole('textbox', { name: 'Their table' }).fill(text);
    await box.getByRole('button', { name: 'ADD', exact: true }).click();
    return box;
}
const passNames = (page) => page.locator('.fc-passes tbody .fc-pass-name').allTextContents();

test('ADD OTHERS\' PASSES reads a table from COPY TABLE and one from COPY FOR DISCORD: their passes join the table and the Mode, with no GO and no drop check', async ({ page }) => {
    const errors = await boot(page);
    for (const text of [THEIR_TSV, THEIR_DISCORD]) {
        await page.evaluate(() => localStorage.removeItem('dsl_frame_counter'));
        await page.reload({ waitUntil: 'domcontentloaded' });
        await expect(page.locator('.fc-tool .wiki-player-count')).toBeVisible({ timeout: 20000 });
        const box = await addTheirs(page, text);
        await expect(box).toBeHidden();
        const counts = text === THEIR_TSV
            ? [['12', '3', '20', '14', '36'], ['13', '3', '20', '14', '37']]
            : [['12', '3', '20', '14', '36'], ['12', '4', '20', '14', '36']];
        expect(await passRows(page)).toEqual(counts);
        expect(await passNames(page)).toEqual(['Locust Guy M1.mp4', 'Locust Guy M1.mp4']);
        await expect(page.locator('.fc-passes tbody .fc-pass-drops')).toHaveText(['-', '-']);
        await expect(page.locator('.fc-pass-go')).toHaveCount(0);
        await expect(page.locator('.fc-passes tbody tr.is-other')).toHaveCount(0);
        // Kept on the device as theirs.
        expect(await page.evaluate(() => JSON.parse(localStorage.getItem('dsl_frame_counter')).passes.map(p => p.theirs))).toEqual([true, true]);
    }
    expect(errors).toEqual([]);
});

test('ADD OTHERS\' PASSES: a table with other phases is set apart; one that is not a table, or names a phase it does not know, is refused in the box with the text kept', async ({ page }) => {
    const errors = await boot(page);
    const blocked = THEIR_TSV.replace('Target Stun', 'Block Endlag');
    let box = await addTheirs(page, blocked);
    await expect(box).toBeHidden();
    await expect(page.locator('.fc-passes tbody tr.is-other')).toHaveCount(2);
    for (const [text, said] of [
        ['hello there', 'That is not a table from COPY TABLE or COPY FOR DISCORD.'],
        [THEIR_TSV.replace('Target Stun', 'Stun'), '"Stun" is not a phase the Frame Counter knows.'],
        [THEIR_TSV.replace('\t12\t3\t20\t14\t36\t0', '\t12\t3\tx\t14\t36\t0'), 'A count in that table is not a whole number of frames.'],
    ]) {
        box = await addTheirs(page, text);
        await expect(box.locator('.fc-theirs-note')).toHaveText(said);
        await expect(box).toBeVisible();
        await expect(box.getByRole('textbox', { name: 'Their table' })).toHaveValue(text);
        await box.getByRole('button', { name: 'CANCEL' }).click();
        await expect(box).toBeHidden();
    }
    // Only the two set apart: nothing refused was added.
    await expect(page.locator('.fc-passes tbody tr')).toHaveCount(2);
    expect(errors).toEqual([]);
});

test('COPY TABLE gives a spreadsheet the cells and a document a table; pasted back, the same passes', async ({ page, context, browserName }) => {
    test.skip(browserName !== 'chromium', 'the clipboard permissions are Chromium\'s');
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const errors = await boot(page, null);
    await page.locator('[data-fc-file]').setInputFiles({ name: 'a <b>clip</b>.webm', mimeType: 'video/webm', buffer: fs.readFileSync(CLIP) });
    await expect(counter(page)).toHaveText(/\/ 120$/);
    await expect(page.getByRole('button', { name: 'COPY TABLE' })).toBeDisabled();
    await pass(page, [10, 22, 25, 45, 24, 60]);
    await pass(page, [10, 22, 25, 45, 24, 60]);
    await pass(page, [10, 23, 25, 45, 24, 61]);
    // A fourth, counted with Block Endlag, is set apart, and stays out of the copy.
    await pickPhase(page, 'Opponent track, phase 1', 'Block Endlag');
    await pass(page, [10, 22, 25, 45, 24, 50]);
    await pickPhase(page, 'Opponent track, phase 1', 'Target Stun');
    await expect(page.locator('.fc-passes tbody tr.is-other')).toHaveCount(1);
    await expect(page.locator('.fc-passes tbody .fc-pass-drops')).toHaveText(['0', '0', '0', '0']);
    const before = await passRows(page);
    await page.getByRole('button', { name: 'COPY TABLE' }).click();
    await expect(page.locator('.fc-copy-table')).toHaveText('COPIED!');
    const { text, html } = await page.evaluate(async () => {
        const [item] = await navigator.clipboard.read();
        return { text: await (await item.getType('text/plain')).text(), html: await (await item.getType('text/html')).text() };
    });
    expect(text.split(/\r?\n/).map(l => l.split('\t'))).toEqual([
        ['Pass', 'Recording', 'Frames', 'Move track', '', '', 'Opponent track', '', 'Frame drops'],
        ['', '', '', 'Startup', 'Active', 'Recovery', 'Gap', 'Target Stun', ''],
        ['1', 'a <b>clip</b>.webm', '10 to 60', '12', '3', '20', '14', '36', '0'],
        ['2', 'a <b>clip</b>.webm', '10 to 60', '12', '3', '20', '14', '36', '0'],
        ['3', 'a <b>clip</b>.webm', '10 to 61', '13', '2', '20', '14', '37', '0'],
        ['Mode', '', '', '12', '3', '20', '14', '36', ''],
        ['Mode\'s ratio', '', '', '2 of 3', '2 of 3', '3 of 3', '3 of 3', '2 of 3', ''],
        [''],
        ['On hit: +15'],
    ]);
    // The name as text in the document's table, never markup.
    expect(html).toContain('<td>a &lt;b&gt;clip&lt;/b&gt;.webm</td>');
    expect(html).not.toContain('<b>');
    await page.locator('.fc-copy-row').getByText('CLEAR').click();
    await page.locator('#site-confirm-ok').click();
    await addTheirs(page, text);
    expect(await passRows(page)).toEqual(before.filter(r => r.length));
    expect(errors).toEqual([]);
});

test('COPY FOR DISCORD lines the table up in a code block, a bar between the tracks; pasted back, the same passes', async ({ page, context, browserName }) => {
    test.skip(browserName !== 'chromium', 'the clipboard permissions are Chromium\'s');
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const errors = await boot(page, null);
    // A bar in the file's name, and a track named longer than its columns are wide.
    await page.locator('[data-fc-file]').setInputFiles({ name: 'take | 2.webm', mimeType: 'video/webm', buffer: fs.readFileSync(CLIP) });
    await expect(counter(page)).toHaveText(/\/ 120$/);
    await page.locator('[data-fc-track-name="1"]').fill('Opponent track, standing and blocking');
    await page.locator('[data-fc-track-name="1"]').blur();
    await pass(page, [10, 22, 25, 45, 24, 60]);
    await pass(page, [10, 22, 25, 45, 24, 60]);
    await pass(page, [10, 23, 25, 45, 24, 61]);
    const before = await passRows(page);
    await page.getByRole('button', { name: 'COPY FOR DISCORD' }).click();
    await expect(page.locator('.fc-copy-discord')).toHaveText('COPIED!');
    const text = await page.evaluate(() => navigator.clipboard.readText());
    const lines = text.split(/\r?\n/);
    expect(lines[0]).toBe('```');
    expect(lines[lines.length - 1]).toBe('```');
    const table = lines.slice(1, lines.indexOf(''));
    expect(table).toHaveLength(7);
    // Every bar in the same column on every line.
    const bars = table.map(l => [...l].map((c, i) => (c === '|' ? i : -1)).filter(i => i >= 0).join());
    expect(new Set(bars).size, table.join('\n')).toBe(1);
    expect(table[0]).toMatch(/^Pass\s+Recording\s+Frames\s+\| Move track\s+\| Opponent track, standing and blocking \| Frame drops$/);
    expect(table[2]).toMatch(/^1\s+take \/ 2\.webm\s+10 to 60 \| /);
    expect(table[1]).toMatch(/\| Startup\s{2,}Active\s{2,}Recovery\s+\| Gap\s{2,}Target Stun\s+\|$/);
    expect(lines).toContain('On hit: +15');
    await page.locator('.fc-copy-row').getByText('CLEAR').click();
    await page.locator('#site-confirm-ok').click();
    await addTheirs(page, text);
    expect(await passRows(page)).toEqual(before);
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
            { headerInfo: 'Move track', phases: [
                { duration: 12, styleClass: 'bg-tick-start', label: 'Startup: 12f' },
                { duration: 3, styleClass: 'bg-tick-active', label: 'Active: 3f' },
                { duration: 20, styleClass: 'bg-tick-recov', label: 'Recovery: 20f' },
            ] },
            { headerInfo: 'Opponent track', phases: [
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
        'Move track: Startup 12f, Active 3f, Recovery 20f', 'Opponent track: Target Stun 40f', 'On hit: +17', '', '3 passes:',
        '1. frame-counter-60fps.webm: Move track (Startup 12, Active 3, Recovery 20), Opponent track (Gap 12, Target Stun 40)',
        '2. frame-counter-60fps.webm: Move track (Startup 13, Active 3, Recovery 19), Opponent track (Gap 13, Target Stun 39)',
        '3. frame-counter-60fps.webm: Move track (Startup 12, Active 3, Recovery 20), Opponent track (Gap 12, Target Stun 40)',
    ]);
    expect(errors).toEqual([]);
});

test('changing the phases asks nothing and loses nothing: a pass counted with other phases is greyed and left out of the Mode until they are back, and marks on phases that did not change stay', async ({ page }) => {
    const errors = await boot(page);
    const types = await page.locator('.fc-phase-type').first().locator('option').evaluateAll(o => o.map(x => x.value));
    expect(types).toEqual(await page.evaluate(() => Object.keys(window.FRAME_COLORS)));
    await pass(page, [10, 22, 25, 45, 22, 62]);
    await markAt(page, [10, 22, 25]);
    const row = page.locator('.fc-passes tbody tr').first();

    await page.locator('[data-fc-add-phase="0"]').click();
    await expect(page.locator('#site-confirm-ok')).toBeHidden();
    await expect(page.locator('[data-fc-track="0"] .fc-phase')).toHaveCount(4);
    await expect(row).toHaveClass(/is-other/);
    await expect(row.locator('.fc-other-counts')).toHaveText('Move track (Startup 12, Active 3, Recovery 20), Opponent track (Gap 12, Target Stun 40)');
    expect(await agreedRow(page)).toEqual(['-', '-', '-', '-', '-', '-']);
    await expect(page.locator('.fc-other-note')).toBeVisible();
    await expect(page.locator('.fc-copy-note')).toHaveText('COPY needs 3 passes with these phases.');
    // Startup and Active kept their marks; the new phase starts where Recovery would have.
    expect(await regionCounts(page, 0)).toEqual(['12', '3', '-', '-']);
    await expect(next(page)).toHaveText('Next: Active starts');
    // The greyed row is still readable text.
    expect(await row.evaluate(r => getComputedStyle(r).color)).toBe(await page.evaluate(() => {
        const probe = document.createElement('span');
        probe.style.color = 'var(--text-muted)';
        document.querySelector('.fc-tool').appendChild(probe);
        const c = getComputedStyle(probe).color;
        probe.remove();
        return c;
    }));
    // The new phase is marked like the others, to its own end.
    await markAt(page, [45, 50]);
    expect(await regionCounts(page, 0)).toEqual(['12', '3', '20', '5']);
    await expect(next(page)).toHaveText('Next: Target Stun starts');

    // Put back, the pass counts again. The phase taken out was the last, so the ones
    // before it keep their frames.
    await page.locator('[data-fc-track="0"] .fc-phase').nth(3).locator('.fc-phase-remove').click();
    await expect(row).not.toHaveClass(/is-other/);
    expect(await agreedRow(page)).toEqual(['12', '3', '20', '12', '40']);
    await expect(page.locator('.fc-other-note')).toBeHidden();
    expect(await regionCounts(page, 0)).toEqual(['12', '3', '20']);
    await expect(next(page)).toHaveText('Next: Target Stun starts');

    // The opponent's track taken out is other phases too, and a track put back with the
    // same phase counts again, whatever it is called.
    await page.locator('[data-fc-remove-track="1"]').click();
    await expect(row).toHaveClass(/is-other/);
    await expect(page.locator('.fc-strip-row')).toHaveCount(1);
    await page.locator('.fc-add-pass').click();
    // The greyed row has its counts in one cell, under its own phases.
    expect(await passRows(page)).toEqual([[], ['12', '3', '20']]);
    expect(await agreedRow(page)).toEqual(['12', '3', '20']);
    await page.locator('[data-fc-add-track]').click();
    await expect(page.locator('[data-fc-track-name="1"]')).toHaveValue('Track 2');
    await pickPhase(page, 'Track 2, phase 1', 'Target Stun');
    expect(await agreedRow(page)).toEqual(['12', '3', '20', '12', '40']);
    await expect(page.locator('.fc-passes tbody tr').nth(1)).toHaveClass(/is-other/);
    expect(errors).toEqual([]);
});

test('a move has as many tracks as it needs, each with its name, every one counted from the same press', async ({ page }) => {
    const errors = await boot(page);
    await page.locator('[data-fc-add-track]').click();
    const projectile = page.locator('[data-fc-track-name="2"]');
    await expect(projectile).toHaveValue('Track 3');
    await projectile.fill('Projectile');
    await projectile.press('m');
    await expect(projectile).toHaveValue('Projectilem');
    await projectile.fill('Projectile');
    await projectile.blur();
    await expect(page.locator('[data-fc-track="2"] .fc-phase')).toHaveCount(1);
    // Typing in the name is not a key for the tool: M there is a letter.
    await expect(next(page)).toHaveText('Next: Startup starts');

    await markAt(page, [10, 22, 25, 45, 30, 70]);
    await expect(next(page)).toHaveText('Next: Active starts');
    // No track's first phase comes before the press.
    await goTo(page, 5);
    await page.keyboard.press('KeyM');
    await expect(note(page)).toHaveText('Active starts must not be before Startup starts.');
    await markAt(page, [20, 30]);
    await expect(next(page)).toHaveText('Next: ADD PASS');
    expect(await page.locator('.fc-region-track').allTextContents()).toEqual(['Move track', 'Opponent track', 'Projectile']);
    expect(await regionCounts(page, 2)).toEqual(['10', '10']);
    expect(await page.locator('.fc-strip-name').allTextContents()).toEqual(['Move track', 'Opponent track', 'Projectile']);
    await expect(page.locator('.fc-strip-row')).toHaveCount(3);
    // The press can move no later than the first frame of any other track.
    await region(page, 0, 0).click();
    await goTo(page, 28);
    await page.keyboard.press('BracketLeft');
    expect(await regionCounts(page, 0)).toEqual(['2', '3', '20']);
    await goTo(page, 10);
    await page.keyboard.press('BracketLeft');
    await page.locator('.fc-add-pass').click();
    for (let n = 0; n < 2; n++) {
        await markAt(page, [10, 22, 25, 45, 30, 70, 20, 30]);
        await page.locator('.fc-add-pass').click();
    }
    expect(await passRows(page)).toEqual([['12', '3', '20', '20', '40', '10', '10'], ['12', '3', '20', '20', '40', '10', '10'], ['12', '3', '20', '20', '40', '10', '10']]);
    expect(await page.locator('.fc-col-track').allTextContents()).toEqual(['Move track', 'Opponent track', 'Projectile']);
    // A name is not what a pass counted, so renaming keeps every pass in the Mode.
    await projectile.fill('Shot');
    await expect(page.locator('.fc-col-track').last()).toHaveText('Shot');
    expect(await agreedRow(page)).toEqual(['12', '3', '20', '20', '40', '10', '10']);
    await page.locator('.fc-copy').click();
    const kept = JSON.parse(await page.evaluate(() => localStorage.getItem('dsl_frame_counter_track')));
    expect(kept.bars.map(b => b.headerInfo)).toEqual(['Move track', 'Opponent track', 'Shot']);
    expect(kept.bars[2].phases).toEqual([
        { duration: 10, styleClass: 'bg-transparent', label: '' },
        { duration: 10, styleClass: 'bg-tick-active', label: 'Active: 10f' },
    ]);

    // A track taken out from the middle takes its marks with it, and the passes are
    // set apart.
    await markAt(page, [10, 22, 25, 45, 30]);
    await page.locator('[data-fc-remove-track="1"]').click();
    expect(await page.locator('.fc-region-track').allTextContents()).toEqual(['Move track', 'Shot']);
    expect(await regionCounts(page, 1)).toEqual(['-', '-']);
    await expect(next(page)).toHaveText('Next: Active starts');
    await expect(page.locator('.fc-passes tbody tr.is-other')).toHaveCount(3);
    expect(errors).toEqual([]);
});

test('the phases and passes are kept on the device with the phases each was counted with, and the marks are not', async ({ page }) => {
    const errors = await boot(page);
    await pass(page, [10, 22, 25, 45, 22, 62]);
    await page.locator('[data-fc-add-phase="1"]').click();
    await markAt(page, [12]);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('.fc-passes tbody tr')).toHaveCount(1, { timeout: 20000 });
    await expect(page.locator('[data-fc-track="1"] .fc-phase')).toHaveCount(2);
    await expect(page.locator('.fc-passes tbody tr').first()).toHaveClass(/is-other/);
    await page.locator('[data-fc-track="1"] .fc-phase').nth(1).locator('.fc-phase-remove').click();
    expect(await passRows(page)).toEqual([['12', '3', '20', '12', '40']]);
    await expect(next(page)).toHaveText('Next: Startup starts');
    await page.locator('.fc-copy-row').getByText('CLEAR').click();
    await page.locator('#site-confirm-ok').click();
    await expect(page.locator('.fc-passes tbody tr')).toHaveCount(0);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('.fc-tool')).toBeVisible({ timeout: 20000 });
    await expect(page.locator('.fc-passes tbody tr')).toHaveCount(0);
    expect(errors).toEqual([]);
});

test('passes kept before a pass had its own phases are read as counted with the phases saved beside them', async ({ page }) => {
    await page.addInitScript(() => {
        if (sessionStorage.getItem('fc-old')) return;
        sessionStorage.setItem('fc-old', '1');
        localStorage.setItem('dsl_frame_counter', JSON.stringify({
            tracks: [{ on: true, phases: ['bg-tick-start', 'bg-tick-active'] }, { on: false, phases: ['bg-tick-targetstun'] }],
            passes: [{ name: 'old.webm', counts: [[7, 2]], drops: [] }, { name: 'broken.webm', counts: [[7, 2, 9]] }],
        }));
    });
    const errors = await boot(page, null);
    expect(await passRows(page)).toEqual([['7', '2']]);
    await expect(page.locator('.fc-passes tbody tr').first()).not.toHaveClass(/is-other/);
    await expect(page.locator('.fc-passes tbody tr .fc-pass-name')).toHaveText('old.webm');
    expect(errors).toEqual([]);
});

test('the frame drop check marks a frame that looks like the one before, on the pass, the bar, the strip and the frame, and nothing on a clean recording', async ({ page }) => {
    const errors = await boot(page, DROPPED);
    await pass(page, [30, 35, 38, 50, 35, 55]);
    const drops = page.locator('.fc-passes tbody tr .fc-pass-drops');
    await expect(drops).toHaveText('⚠ 1');
    await expect(drops).toHaveAttribute('data-tip', 'Frame 40 looks the same as frame 39');
    await expect(page.locator('.fc-drop-tick')).toHaveCount(1);
    await expect(page.locator('.fc-drop-tick')).toHaveAttribute('data-frame', '40');
    await goTo(page, 40);
    await expect(page.locator('.fc-frame-note')).toBeVisible();
    await expect(block(page, 0, 40)).toHaveClass(/is-same/);
    await expect(block(page, 0, 41)).not.toHaveClass(/is-same/);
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
    await expect(block(page, 0, 40)).toHaveClass(/is-same/);

    await open(page, CLIP);
    await pass(page, [30, 35, 38, 50, 35, 55]);
    await expect(page.locator('.fc-passes tbody tr').nth(1).locator('.fc-pass-drops')).toHaveText('0');
    await expect(page.locator('.fc-drop-tick')).toHaveCount(0);
    await goTo(page, 40);
    await expect(page.locator('.fc-frame-note')).toBeHidden();
    await expect(page.locator('.fc-block.is-same')).toHaveCount(0);
    expect(errors).toEqual([]);
});

// Chromium on a busy machine can end a seek with the picture still on the frame before
// it, until it shows the new one: then every frame drawn at seeked looks like the one
// before it. Faked here on every seek of the copy that reads frames, since the real
// thing is rare.
test('a seek that ends with the picture still on the frame before it is read once the browser shows the frame sought', async ({ page }) => {
    await page.addInitScript(() => {
        const draw = CanvasRenderingContext2D.prototype.drawImage;
        let held = null;
        document.addEventListener('seeking', (e) => {
            const v = e.target;
            if (!v.classList || !v.classList.contains('fc-scanner') || !v.videoWidth) return;
            const old = document.createElement('canvas');
            old.width = v.videoWidth;
            old.height = v.videoHeight;
            draw.call(old.getContext('2d'), v, 0, 0, old.width, old.height);
            held = old;
            v.requestVideoFrameCallback(() => { if (held === old) held = null; });
        }, true);
        CanvasRenderingContext2D.prototype.drawImage = function (src, ...rest) {
            const stale = held && src instanceof HTMLVideoElement && src.classList.contains('fc-scanner');
            return draw.call(this, stale ? held : src, ...rest);
        };
    });
    const errors = await boot(page, DROPPED);
    await pass(page, [30, 35, 38, 50, 35, 55]);
    const drops = page.locator('.fc-passes tbody tr .fc-pass-drops');
    await expect(drops).toHaveText('⚠ 1');
    await expect(drops).toHaveAttribute('data-tip', 'Frame 40 looks the same as frame 39');
    await open(page, CLIP);
    await pass(page, [30, 35, 38, 50, 35, 55]);
    await expect(page.locator('.fc-passes tbody tr').nth(1).locator('.fc-pass-drops')).toHaveText('0');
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

test('axe finds nothing on the tool with a pass counted, one set apart, a phase picked and a bookmark', async ({ page }) => {
    const errors = await boot(page);
    await pass(page, [10, 22, 25, 45, 22, 62]);
    await page.locator('[data-fc-remove-track="1"]').click();
    await markAt(page, [10, 22, 25, 45]);
    await page.locator('.fc-add-pass').click();
    await markAt(page, [10, 22]);
    await page.locator('[data-fc-add-track]').click();
    await region(page, 0, 0).click();
    await page.keyboard.press('KeyB');
    await page.locator('.fc-switches').getByText('Zoom').click();
    const { violations } = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .include('.fc-tool').analyze();
    expect(violations.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).join(', ')}`)).toEqual([]);
    expect(errors).toEqual([]);
});
