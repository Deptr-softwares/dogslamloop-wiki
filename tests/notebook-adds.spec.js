// The new editor's Adds: each a button in the middle of a line across its list,
// a bolder line where what it adds is bigger than a Block; the Block menu opening
// over the page, moving nothing; and Config as a button of its own beside Tools.
// Frozen pages opened as the Playground's draft, so no live content is read.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const fixture = (name) => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', name), 'utf8'));
const SYSTEM = fixture('notebook-system-page.json');
const ENTRIES = fixture('notebook-entries-page.json');
const MOVES = fixture('notebook-moves-page.json');

async function openNotebook(page, { desc, type, tabId = 'overview', frame = { m1s: [], skills: [], specials: [] } }) {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.setViewportSize({ width: 1400, height: 900 });
    await page.addInitScript(({ desc, type, tabId, frame }) => {
        if (sessionStorage.getItem('nb-seeded')) return;
        sessionStorage.setItem('nb-seeded', '1');
        localStorage.removeItem('dsl_legacy_editor');
        localStorage.setItem('dsl_playground', JSON.stringify({
            timestamp: Date.now(), charId: 'playground', pageType: type, tabId, desc_data: desc, frame_data: frame,
        }));
    }, { desc, type, tabId, frame });
    await page.goto('/edit.html?playground', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('body.notebook-on .nb-bar');
    return errors;
}

// Each Add on screen as drawn: its words, how far its button is from the middle of
// its row, the lines either side, and how heavy they are.
const adds = (page) => page.evaluate(() => Array.from(document.querySelectorAll('.nb-add-row')).filter(row => row.checkVisibility()).map(row => {
    const btn = row.querySelector(':scope > .nb-add-btn');
    const r = row.getBoundingClientRect();
    const b = btn.getBoundingClientRect();
    const side = (which) => {
        const cs = getComputedStyle(row, which);
        return { width: parseFloat(cs.width), weight: parseFloat(cs.borderTopWidth) };
    };
    return {
        label: btn.textContent.trim(),
        offCentre: Math.abs((b.left + b.right) / 2 - (r.left + r.right) / 2),
        before: side('::before'), after: side('::after'),
        block: btn.matches('[data-nb-add], [data-nb-add-row]'),
    };
}));

function expectLines(found) {
    expect(found.length).toBeGreaterThan(0);
    found.forEach(a => {
        expect(a.offCentre, a.label).toBeLessThanOrEqual(2);
        expect(a.before.width, a.label).toBeGreaterThan(20);
        expect(a.after.width, a.label).toBeGreaterThan(20);
        expect(a.before.weight, a.label).toBe(a.block ? 1 : 2);
        expect(a.after.weight, a.label).toBe(a.before.weight);
    });
}

test('a Block\'s Add, a section\'s and an empty list\'s are buttons in the middle of a line, bolder for a section', async ({ page }) => {
    const errors = await openNotebook(page, { desc: SYSTEM, type: 'system' });
    await page.locator('.nb-cell[data-nb-section="sys-0-0"][data-nb-index="0"]').click();
    let found = await adds(page);
    expect(found.map(a => a.label)).toContain('+ Add Block here');
    expect(found.map(a => a.label)).toContain('+ Add Block');
    expectLines(found);
    await page.keyboard.press('Escape');
    await page.locator('.nb-head[data-nb-entries^="sections-"]').first().click();
    found = await adds(page);
    expect(found.map(a => a.label)).toContain('+ Add Section here');
    expectLines(found);
    expect(errors).toEqual([]);
});

test('a matchup\'s Add and an empty list\'s are bolder lines', async ({ page }) => {
    const errors = await openNotebook(page, { desc: ENTRIES, type: 'character', tabId: 'matchups' });
    await page.locator('.nb-head[data-nb-entries="matchups"]').first().click();
    const found = await adds(page);
    expect(found.map(a => a.label)).toContain('+ Add Matchup here');
    expectLines(found);
    expect(errors).toEqual([]);
});

test('a move\'s Add is a bolder line', async ({ page }) => {
    const errors = await openNotebook(page, { desc: MOVES.desc_data, frame: MOVES.frame_data, type: 'character', tabId: 'm1s' });
    await page.waitForSelector('.nb-move[data-nb-tab="m1s"]');
    await page.locator('.nb-move[data-nb-tab="m1s"][data-nb-index="0"] .skill-stats-box').click();
    const found = await adds(page);
    expect(found.map(a => a.label)).toContain('+ Add Move here');
    expectLines(found);
    expect(errors).toEqual([]);
});

test('the Block menu opens over the page, and nothing under it moves', async ({ page }) => {
    const errors = await openNotebook(page, { desc: SYSTEM, type: 'system' });
    await page.locator('.nb-cell[data-nb-section="sys-0-0"][data-nb-index="0"]').click();
    const next = page.locator('.nb-cell[data-nb-section="sys-0-0"][data-nb-index="1"]');
    // Its place in the page, which the pane may scroll to show the menu.
    const inPage = () => next.evaluate(el => el.getBoundingClientRect().top + el.closest('.live-preview-pane').scrollTop);
    const before = await inPage();
    await page.locator('.nb-open .nb-add-row [data-nb-add]').click();
    const menu = page.locator('.nb-add-menu');
    await expect(menu).toBeVisible();
    // Within a pixel or two: the page grows under the menu, and a scrollbar can come.
    expect(Math.abs(await inPage() - before)).toBeLessThanOrEqual(2);
    const onTop = await menu.evaluate(m => {
        const r = m.getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height - 8);
        return m.contains(hit);
    });
    expect(onTop).toBe(true);
    await menu.locator('[data-nb-add-type="paragraph"]').click();
    await expect(page.locator('.nb-cell[data-nb-section="sys-0-0"][data-nb-index="1"]')).toHaveClass(/nb-open/);
    expect(errors).toEqual([]);
});

test('Config is a button beside Tools, which puts what is open into the page first', async ({ page }) => {
    const errors = await openNotebook(page, { desc: SYSTEM, type: 'system' });
    const config = page.locator('.nb-bar #btn-editor-config');
    await expect(config).toBeVisible();
    expect(await page.locator('#nb-tool-menu option').allTextContents()).not.toContain('Config');
    await page.locator('.nb-cell[data-nb-section="sys-0-0"][data-nb-index="1"]').click();
    await page.locator('.nb-cell.nb-open textarea').first().fill('Typed before Config.');
    await config.click();
    await expect(page.locator('#editor-config-modal')).toBeVisible();
    await expect(page.locator('.nb-cell.nb-open')).toHaveCount(0);
    expect(await page.evaluate(() => window.currentEditorDescData.tabs[0].sections[0].blocks[1].content)).toEqual(['Typed before Config.']);
    expect(errors).toEqual([]);
});
