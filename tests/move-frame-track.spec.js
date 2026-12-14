// A move's Frame Track lives in a Micro Variant: the Skill Card draws its timelines
// from there and from nowhere else. A new move used to come with a timeline on the
// move itself, which the Frame Data form offered, so the phases an editor added to a
// new move never reached its Skill Card. The form now offers a Micro Variant first,
// and a timeline stored on a move is never offered. Today's editor, in the Playground,
// on a frozen page.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const PAGE = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'notebook-moves-page.json'), 'utf8'));

async function openEditor(page, frame = PAGE.frame_data) {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(({ desc, frame }) => {
        if (sessionStorage.getItem('seeded')) return;
        sessionStorage.setItem('seeded', '1');
        localStorage.setItem('dsl_playground', JSON.stringify({
            timestamp: Date.now(), charId: 'playground', pageType: 'character', tabId: 'overview',
            desc_data: desc, frame_data: frame,
        }));
    }, { desc: PAGE.desc_data, frame });
    await page.goto('/edit.html?playground', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#editor-tab-nav #edit-nav-skills');
    return errors;
}

test('a new move offers no timeline until it has a Micro Variant, and the phases added there reach its Skill Card', async ({ page }) => {
    const errors = await openEditor(page);
    await page.locator('#edit-nav-skills').click();
    await page.locator('.sub-tabs-action', { hasText: '+ ADD MOVE' }).click();
    await page.locator('#new-move-name').fill('Big Hit');
    await page.locator('#btn-move-confirm').click();

    const form = page.locator('#daw-editor-target');
    await expect(form.locator('.daw-branch-hint')).toHaveText('Add a Micro Variant to start this move\'s Frame Track.');
    await expect(form.locator('button[onclick^="window.addDawPhase"]')).toHaveCount(0);
    expect(await page.evaluate(() => Object.keys(window.currentEditorFrameData.skills[0]))).toEqual(
        ['id', 'name', 'input', 'type', 'damageType', 'media', 'stats', 'variants']);

    await form.locator('[data-daw-add-variant]').click();
    await form.locator('button[onclick="window.initDawLeaf()"]').click();
    await form.locator('button[onclick="window.addDawPhase(0)"]').click();
    await page.evaluate(() => window.triggerManualSync());
    await expect(page.locator('.live-preview-pane #tab-skills .frame-bar-container > .phase-section')).toHaveCount(1);
    expect(errors).toEqual([]);
});

test('a timeline stored on a move itself is not offered', async ({ page }) => {
    // As 335 live moves carry from the old new-move template.
    const frame = JSON.parse(JSON.stringify(PAGE.frame_data));
    Object.assign(frame.m1s[2], { totalScale: 100, bars: [{ type: 'single', headerInfo: 'Track 1', phases: [{ duration: 4, styleClass: 'bg-tick-start', label: 'Lost' }] }] });
    await openEditor(page, frame);
    await page.locator('#edit-nav-m1s').click();
    await page.locator('#move-nav-kick').click();
    const form = page.locator('#daw-editor-target');
    await expect(form.locator('.daw-branch-hint')).toHaveText('Add a Micro Variant to start this move\'s Frame Track.');
    await expect(form.locator('.daw-phase-block, button[onclick^="window.addDawPhase"]')).toHaveCount(0);
    // Kept, not deleted: it is stored data.
    expect(await page.evaluate(() => window.currentEditorFrameData.m1s[2].bars[0].phases.length)).toBe(1);
});
