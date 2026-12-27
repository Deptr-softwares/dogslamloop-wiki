// PASTE TRACK, in the Frame Track form both editors use (editor-framedata.js): the
// track the Frame Counter's COPY left on the device replaces the Micro Variant's tracks.
//
// The owner's pick this file holds: "Copy, then paste", in both editors. Mine, written
// back and kept: each track keeps its words (header, colour, footer), the variant keeps
// its scale when the track fits and is rounded up to ten when not, a variant with phases
// asks first, and nothing copied says so. The owner's pick for named tracks ("A name
// you type"): a track the variant does not have yet takes the Frame Counter's name.
//
// The playground page is tests/fixtures/notebook-moves-page.json: Jab's Standard Micro
// Variant has one track, "Hit", of 19 frames on a scale of 40.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');
const { pickTab } = require('./helpers/notebook');

const PAGE = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'notebook-moves-page.json'), 'utf8'));
const CLIP = path.join(__dirname, 'fixtures', 'frame-counter-60fps.webm');
// What COPY leaves (frame-counter.spec.js holds COPY to this shape).
const COPIED = {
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
};
const PASTED = [
    { type: 'single', headerInfo: 'Hit', phases: COPIED.bars[0].phases },
    { type: 'single', headerInfo: 'Opponent track', phases: COPIED.bars[1].phases },
];

async function seed(page, { notebook, copied = COPIED, tab = 'overview' }) {
    await page.addInitScript(({ p, notebook, copied, tab }) => {
        if (sessionStorage.getItem('fc-seeded')) return;
        sessionStorage.setItem('fc-seeded', '1');
        if (notebook) localStorage.removeItem('dsl_legacy_editor');
        localStorage.setItem('dsl_playground', JSON.stringify({
            timestamp: Date.now(), charId: 'playground', pageType: 'character', tabId: tab,
            desc_data: p.desc_data, frame_data: p.frame_data,
        }));
        // 'keep' leaves what COPY left there.
        if (copied === 'keep') return;
        if (copied) localStorage.setItem('dsl_frame_counter_track', JSON.stringify(copied));
        else localStorage.removeItem('dsl_frame_counter_track');
    }, { p: PAGE, notebook, copied, tab });
}
function watch(page) {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    return errors;
}
async function openNotebook(page, options = {}) {
    await seed(page, { notebook: true, ...options });
    await page.goto('/edit.html?playground', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('body.notebook-on .nb-cell[data-nb-section]');
    await pickTab(page, 'M1s');
}
const openMove = (page) => page.locator('.nb-move.nb-open');
// Jab's Frame Track, on its Standard Micro Variant.
async function openJabTrack(page) {
    await page.locator('.nb-move[data-nb-tab="m1s"][data-nb-index="0"] [data-nb-phase="1"]').first().click();
    await expect(openMove(page).locator('[data-frame-part="frames"]')).toHaveAttribute('aria-expanded', 'true');
}
const jabStd = (page) => page.evaluate(() => window.currentEditorFrameData.m1s[0].variants.std);
const pasteButton = (page) => page.locator('[data-daw-paste-track]:visible');

test('the new editor: PASTE TRACK asks, replaces the Micro Variant\'s tracks keeping their words, and Undo gives them back', async ({ page }) => {
    const errors = watch(page);
    await openNotebook(page);
    const before = JSON.stringify(await jabStd(page));
    await openJabTrack(page);

    // Called off, nothing changes.
    await pasteButton(page).click();
    await expect(page.locator('#editor-modal-text')).toHaveText("Replace this Micro Variant's tracks with the copied one?");
    await page.locator('#editor-modal-cancel').click();
    expect(JSON.stringify(await jabStd(page))).toBe(before);

    await pasteButton(page).click();
    await expect(page.locator('#editor-modal-confirm')).toHaveText('REPLACE');
    await page.locator('#editor-modal-confirm').click();
    const std = await jabStd(page);
    expect(std.bars).toEqual(PASTED);
    // 52 frames do not fit the scale of 40: up to the next ten.
    expect(std.totalScale).toBe(60);
    expect(std.label).toBe('Standard');
    // The card draws it, above Held's own bar: five phases, the gap among them.
    const card = openMove(page).locator('.skill-right-col .frame-bar-container');
    await expect(card).toHaveCount(3);
    await expect(card.nth(0).locator('[data-nb-phase]')).toHaveCount(3);
    await expect(card.nth(1).locator('[data-nb-phase]')).toHaveCount(2);
    // And the draft has it.
    await expect.poll(() => page.evaluate(() => JSON.stringify(JSON.parse(localStorage.getItem('dsl_playground')).frame_data.m1s[0].variants.std.bars)))
        .toBe(JSON.stringify(PASTED));

    await page.locator('#btn-undo').click();
    await expect.poll(async () => JSON.stringify(await jabStd(page))).toBe(before);
    expect(errors).toEqual([]);
});

test('a scale the track fits is kept, an empty Micro Variant takes the track with no question, and nothing copied says so', async ({ page }) => {
    const errors = watch(page);
    // A shorter track: 30 frames fit the scale of 40.
    const short = { bars: [{ phases: [{ duration: 30, styleClass: 'bg-tick-start', label: 'Startup: 30f' }] }], length: 30, passes: 3 };
    await openNotebook(page, { copied: short });
    await openJabTrack(page);
    await pasteButton(page).click();
    await page.locator('#editor-modal-confirm').click();
    expect((await jabStd(page)).totalScale).toBe(40);
    expect((await jabStd(page)).bars).toEqual([{ type: 'single', headerInfo: 'Hit', phases: short.bars[0].phases }]);

    // Kick has no Micro Variant: a new one is empty, and PASTE TRACK sits by Initialize Timeline.
    // A copy with no names gives a new track its place's.
    await page.locator('.nb-cell.nb-open > .nb-tools [data-nb-tool="done"]').click();
    await page.locator('.nb-move[data-nb-tab="m1s"][data-nb-index="2"] .skill-title').click();
    await openMove(page).locator('[data-frame-part="frames"]').click();
    await openMove(page).locator('[data-daw-add-variant]').click();
    await expect(openMove(page).locator('.daw-branch-hint')).toHaveText('This Micro Variant is currently empty.');
    await pasteButton(page).click();
    await expect(page.locator('#editor-custom-modal')).toBeHidden();
    const kick = await page.evaluate(() => Object.values(window.currentEditorFrameData.m1s[2].variants)[0]);
    expect(kick.bars).toEqual([{ type: 'single', headerInfo: 'Track 1', phases: short.bars[0].phases }]);
    expect(kick.totalScale).toBe(30);

    // Nothing copied.
    await page.evaluate(() => localStorage.removeItem('dsl_frame_counter_track'));
    await pasteButton(page).click();
    await expect(page.locator('#editor-alert-msg')).toHaveText('Copy a track in the Frame Counter first.');
    await page.locator('#editor-alert-ok').click();
    expect(errors).toEqual([]);
});

test('the legacy editor: PASTE TRACK beside + Add Track does the same', async ({ page }) => {
    const errors = watch(page);
    await seed(page, { notebook: false, tab: 'm1s' });
    await page.goto('/edit.html?playground', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.daw-timeline-wrapper')).toBeVisible({ timeout: 45000 });
    await expect(page.locator('body')).not.toHaveClass(/notebook-on/);
    const actions = page.locator('.daw-container-header-actions button');
    await expect(actions).toHaveText(['✖ DELETE', '+ Add Track', 'PASTE TRACK']);
    await actions.getByText('PASTE TRACK').click();
    await page.locator('#editor-modal-confirm').click();
    expect((await jabStd(page)).bars).toEqual(PASTED);
    await expect(page.locator('.daw-timeline-wrapper .daw-track')).toHaveCount(2);
    await expect(page.locator('.daw-timeline-wrapper .daw-track').nth(1).locator('.daw-phase-block')).toHaveCount(2);
    expect(errors).toEqual([]);
});

test('only what a Skill Card can draw is pasted, and a label is text', async ({ page }) => {
    const errors = watch(page);
    const hostile = { bars: [
        { phases: [
            { duration: 5, styleClass: 'bg-tick-start" onmouseover="window.pwned=1', label: 'x' },
            { duration: 2.5, styleClass: 'bg-tick-active', label: 'half' },
            { duration: 4, styleClass: 'bg-tick-active', label: '<img src=x onerror="window.pwned=1">' },
        ] },
        { headerInfo: 'Empty', phases: [] },
        'not a track',
        // Its name goes with it past the empty one, as text.
        { headerInfo: '<img src=x onerror="window.pwned=2">', phases: [{ duration: 3, styleClass: 'bg-tick-recov', label: 'r' }] },
    ] };
    await openNotebook(page, { copied: hostile });
    await openJabTrack(page);
    await pasteButton(page).click();
    await page.locator('#editor-modal-confirm').click();
    expect((await jabStd(page)).bars).toEqual([
        { type: 'single', headerInfo: 'Hit', phases: [{ duration: 4, styleClass: 'bg-tick-active', label: '<img src=x onerror="window.pwned=1">' }] },
        { type: 'single', headerInfo: '<img src=x onerror="window.pwned=2">', phases: [{ duration: 3, styleClass: 'bg-tick-recov', label: 'r' }] },
    ]);
    await expect(openMove(page).locator('.bar-header-info', { hasText: 'window.pwned=2' })).toHaveText('<img src=x onerror="window.pwned=2">');
    await openMove(page).locator('.skill-right-col [data-nb-phase="0"]').first().hover();
    await expect(openMove(page).locator('img[src="x"]')).toHaveCount(0);
    expect(await page.evaluate(() => window.pwned)).toBeUndefined();
    expect(errors).toEqual([]);
});

test('counted in the Frame Counter, copied, and pasted into the new editor: the card shows the counts', async ({ page, context, browserName }) => {
    test.skip(browserName !== 'chromium', 'the clipboard permissions are Chromium\'s');
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const errors = watch(page);
    await page.setViewportSize({ width: 1400, height: 1200 });
    await page.goto('/tools/frame-counter/index.html', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.fc-tool .fc-step').first()).toBeVisible({ timeout: 20000 });
    await page.locator('[data-fc-file]').setInputFiles(CLIP);
    await expect(page.locator('.wiki-player-count')).toHaveText(/\/ 120$/, { timeout: 10000 });
    for (let n = 0; n < 3; n++) {
        for (const f of [10, 22, 25, 45, 22, 62]) {
            await page.evaluate((frame) => { const v = document.querySelector('.fc-player video'); v.pause(); window.showClipFrame(v, frame); }, f);
            await expect(page.locator('.wiki-player-count')).toHaveText(`frame ${f} / 120`);
            await page.keyboard.press('KeyM');
        }
        await page.locator('.fc-add-pass').click();
    }
    await page.locator('.fc-copy').click();
    await expect(page.locator('.fc-copy')).toHaveText('COPIED!');

    await openNotebook(page, { copied: 'keep' });
    await openJabTrack(page);
    await pasteButton(page).click();
    await page.locator('#editor-modal-confirm').click();
    expect((await jabStd(page)).bars).toEqual(PASTED);
    // The card's legend lists each phase by its label.
    for (const label of ['Startup: 12f', 'Active: 3f', 'Recovery: 20f', 'Target Stun: 40f']) {
        await expect(openMove(page).locator('.skill-right-col')).toContainText(label);
    }
    expect(errors).toEqual([]);
});
