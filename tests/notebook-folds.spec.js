// Folding in the new editor (js/editor/notebook/notebook-folds.js) and dragging with
// the list folded (notebook-drag.js). An arrow beside each Block, move and entry folds
// it to one line, and so do Fold all in Tools and ← on a focused Block. A fold is the
// editor's view only: never in the page's data or the draft, kept through an Undo,
// gone on a reload. While a Block, move or entry is dragged, every row of its list is
// one line and the dragged one's line stays under the pointer. Read back as a person
// sees it: a row's words, or the line a folded row shows. Made-up pages opened as the
// Playground's draft, so nothing live is read.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const para = (text) => ({ type: 'paragraph', content: [text], align: 'left' });
const long = (n) => para(`Para ${n} ${'with words enough to wrap over several lines of the page '.repeat(4)}`);
const section = (title, blocks) => ({ sectionTitle: title, width: 100, alignment: 'left', forceBreak: true, blocks });
const SYSTEM = {
    tabs: [
        { tabId: 'overview', tabLabel: 'Overview', sections: [
            section('First', [para('Alpha'), para('Beta'), para('Gamma'), para('Delta')]),
            section('Boxes', [para('Before'), {
                type: 'sectionedbox', title: 'Option Select', align: 'left', author: '',
                intro: [para('Inside one')], sections: [{ title: 'Grab', content: [para('Inside two')] }],
            }]),
        ] },
        { tabId: 'other', tabLabel: 'Other', sections: [section('There', [para('Omega')])] },
    ],
};
const LONG = { tabs: [{ tabId: 'overview', tabLabel: 'Overview', sections: [
    section('Long', Array.from({ length: 40 }, (_, i) => long(i))),
    section('After', [para('Last')]),
    section('Empty', []),
] }] };
const FIRST = 'sys-0-0';
const BOXES = 'sys-0-1';
const OTHER = 'sys-1-0';
const fixture = (name) => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', name), 'utf8'));

async function openNotebook(page, { desc = SYSTEM, frame = null, pageType = 'system' } = {}) {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(({ desc, frame, pageType }) => {
        if (sessionStorage.getItem('nb-seeded')) return;
        sessionStorage.setItem('nb-seeded', '1');
        localStorage.removeItem('dsl_legacy_editor');
        localStorage.setItem('dsl_playground', JSON.stringify({
            timestamp: Date.now(), charId: 'playground', pageType, tabId: 'overview',
            desc_data: desc, frame_data: frame || { m1s: [], skills: [], specials: [] },
        }));
    }, { desc, frame, pageType });
    await page.goto('/edit.html?playground', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('body.notebook-on #tab-overview .nb-cell[data-nb-section]');
    return errors;
}

const cell = (page, key, i) => page.locator(`.nb-cell[data-nb-section="${key}"][data-nb-index="${i}"]`);
const inner = (page, text) => page.locator('.nb-cell .nb-cell', { hasText: text });
const arrow = (holder) => holder.locator(':scope > .nb-fold');
const openCell = (page) => page.locator('.nb-cell.nb-open');
const done = (page) => openCell(page).locator('> .nb-tools [data-nb-tool="done"]').click();
// What each row of a list shows: its words, or the one line it is folded to.
const rows = (page, key) => page.evaluate((key) => Array.from(document.querySelectorAll(`.nb-cell[data-nb-section="${key}"]`)).map((c) => {
    const line = getComputedStyle(c, '::after');
    return line.content !== 'none' && line.display !== 'none' ? `[${line.content.slice(1, -1)}]` : c.innerText.trim();
}), key);
// The page's data and the draft kept of it, which must be the same.
const saved = (page) => page.evaluate(() => {
    const now = JSON.stringify(window.currentEditorDescData);
    const kept = JSON.stringify(JSON.parse(localStorage.getItem('dsl_playground')).desc_data);
    if (now !== kept) throw new Error('The draft is not the page');
    return now;
});
const words = (page, key) => page.evaluate((key) => {
    const [, t, s] = key.split('-').map(Number);
    return window.currentEditorDescData.tabs[t].sections[s].blocks.map(b => [].concat(b.content || b.title)[0].split(' ').slice(0, 2).join(' '));
}, key);
async function useTool(page, label) {
    await page.locator('#nb-tool-menu + .manga-select-wrapper .manga-select-trigger').click();
    await page.locator('#nb-tool-menu + .manga-select-wrapper .manga-option').getByText(label, { exact: true }).click();
}
async function showTab(page, label) {
    await page.locator('#nb-tab + .manga-select-wrapper .manga-select-trigger').click();
    await page.locator('#nb-tab + .manga-select-wrapper .manga-option').getByText(label, { exact: true }).click();
}
const shown = (locator) => locator.evaluate(el => getComputedStyle(el).opacity !== '0');
// One cell as `rows` reads it.
const seen = (locator) => locator.evaluate((c) => {
    const line = getComputedStyle(c, '::after');
    return line.content !== 'none' && line.display !== 'none' ? `[${line.content.slice(1, -1)}]` : c.innerText.trim();
});

// --- Folding ---

test('an arrow folds a Block to its type and name and shows it again, and the page\'s data never changes', async ({ page }) => {
    const errors = await openNotebook(page);
    const before = await saved(page);
    const alpha = cell(page, FIRST, 0);
    // With a mouse the arrow shows on the Block under the pointer, and on no other.
    await page.mouse.move(5, 300);
    expect(await shown(arrow(alpha))).toBe(false);
    await alpha.hover();
    expect(await shown(arrow(alpha))).toBe(true);
    expect(await shown(arrow(cell(page, FIRST, 1)))).toBe(false);

    await arrow(alpha).click();
    expect(await rows(page, FIRST)).toEqual(['[Paragraph: Alpha]', 'Beta', 'Gamma', 'Delta']);
    await expect(openCell(page)).toHaveCount(0);
    // A folded Block keeps its arrow in sight, pointing at what it holds, once the
    // pointer and the focus are elsewhere.
    await page.mouse.click(5, 300);
    expect(await page.evaluate(() => !!document.activeElement.closest('.nb-cell'))).toBe(false);
    expect(await shown(arrow(alpha))).toBe(true);
    await expect(arrow(alpha)).toHaveAttribute('aria-expanded', 'false');
    expect((await alpha.boundingBox()).height).toBeLessThan(40);
    expect(await saved(page)).toBe(before);
    await expect(page.locator('#btn-undo')).toBeDisabled();

    await alpha.hover();
    await arrow(alpha).click();
    expect(await rows(page, FIRST)).toEqual(['Alpha', 'Beta', 'Gamma', 'Delta']);
    expect(await saved(page)).toBe(before);
    expect(errors).toEqual([]);
});

test('the arrows take no room: the page is laid out as it is without them', async ({ page }) => {
    for (const width of [1400, 390]) {
        await page.setViewportSize({ width, height: 900 });
        const errors = await openNotebook(page);
        const places = () => page.evaluate(() => Array.from(document.querySelectorAll('#tab-overview .nb-cell > :not(.nb-fold), #tab-overview .nb-head'))
            .map(el => Object.values(el.getBoundingClientRect().toJSON()).map(Math.round).join(',')));
        const withArrows = await places();
        expect(await page.locator('#tab-overview .nb-fold').count()).toBeGreaterThan(8);
        await page.evaluate(() => document.querySelectorAll('#tab-overview .nb-fold').forEach(a => a.remove()));
        expect(await places(), `${width}px`).toEqual(withArrows);
        expect(errors).toEqual([]);
    }
});

test('a folded Block opens shown, and stays shown after Done', async ({ page }) => {
    const errors = await openNotebook(page);
    const gamma = cell(page, FIRST, 2);
    await gamma.hover();
    await arrow(gamma).click();
    expect(await rows(page, FIRST)).toEqual(['Alpha', 'Beta', '[Paragraph: Gamma]', 'Delta']);
    await gamma.click({ position: { x: 200, y: 10 } });
    await expect(openCell(page).locator('textarea.editor-textarea')).toHaveValue('Gamma');
    await expect(openCell(page).locator('textarea.editor-textarea')).toBeVisible();
    await done(page);
    expect(await rows(page, FIRST)).toEqual(['Alpha', 'Beta', 'Gamma', 'Delta']);
    // Drawn again on closing, with its arrow.
    await gamma.hover();
    await arrow(gamma).click();
    expect(await rows(page, FIRST)).toEqual(['Alpha', 'Beta', '[Paragraph: Gamma]', 'Delta']);

    // A box opens on itself, so its own drawing has to come back.
    const box = cell(page, BOXES, 1);
    await box.hover({ position: { x: 5, y: 5 } });
    await arrow(box).click();
    expect(await rows(page, BOXES)).toEqual(['Before', '[Section Box: Option Select]']);
    await box.click({ position: { x: 200, y: 10 } });
    await expect(box).toHaveClass(/nb-open/);
    await expect(box.locator('> .nb-tools [data-nb-tool="done"]')).toBeVisible();
    await expect(box.getByText('Inside one')).toBeVisible();
    expect(errors).toEqual([]);
});

test('the Blocks in a box fold with it, and Fold all folds what holds the rest, on the tab shown only', async ({ page }) => {
    const errors = await openNotebook(page);
    const before = await saved(page);
    const one = inner(page, 'Inside one');
    const box = cell(page, BOXES, 1);
    await one.hover();
    await arrow(one).click();
    expect(await seen(one)).toBe('[Paragraph: Inside one]');
    await box.hover({ position: { x: 5, y: 5 } });
    await arrow(box).click();
    expect(await rows(page, BOXES)).toEqual(['Before', '[Section Box: Option Select]']);
    await expect(box.getByText('Inside two')).toBeHidden();
    await box.hover({ position: { x: 5, y: 5 } });
    await arrow(box).click();
    // Shown again as it was inside: the Block folded by hand still is.
    await expect(box.getByText('Inside two')).toBeVisible();
    expect(await seen(one)).toBe('[Paragraph: Inside one]');

    // A system page's sections hold its Blocks, so Fold all leaves their titles.
    await useTool(page, 'Fold all');
    for (const title of ['First', 'Boxes']) {
        const unit = page.locator('#tab-overview > section', { has: page.locator('h2.section-title', { hasText: title }) });
        await expect(unit.locator('h2.section-title')).toBeVisible();
        await expect(unit.locator('.nb-cell').first()).toBeHidden();
    }
    // What is inside keeps its own: shown again, the section shows each Block in full.
    const first = page.locator('#tab-overview > section').first();
    await first.locator('h2.section-title').hover();
    await first.locator('h2.section-title > .nb-fold').click();
    expect(await rows(page, FIRST)).toEqual(['Alpha', 'Beta', 'Gamma', 'Delta']);

    await showTab(page, 'Other');
    expect(await rows(page, OTHER)).toEqual(['Omega']);
    await expect(page.locator('#tab-other h2.section-title > .nb-fold')).toHaveAttribute('aria-expanded', 'true');

    await showTab(page, 'Overview');
    await useTool(page, 'Unfold all');
    expect(await rows(page, FIRST)).toEqual(['Alpha', 'Beta', 'Gamma', 'Delta']);
    await expect(box.getByText('Inside one')).toBeVisible();
    await expect(box.getByText('Inside two')).toBeVisible();
    expect(await saved(page)).toBe(before);
    expect(errors).toEqual([]);
});

test('← and → on a focused Block fold and show it, and the arrows are not Tab stops', async ({ page }) => {
    const errors = await openNotebook(page);
    await cell(page, FIRST, 1).focus();
    await page.keyboard.press('ArrowLeft');
    expect(await rows(page, FIRST)).toEqual(['Alpha', '[Paragraph: Beta]', 'Gamma', 'Delta']);
    await page.keyboard.press('ArrowRight');
    expect(await rows(page, FIRST)).toEqual(['Alpha', 'Beta', 'Gamma', 'Delta']);
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.activeElement.dataset.nbIndex)).toBe('2');
    expect(errors).toEqual([]);
});

test('while Blocks are selected, an arrow folds and selects nothing', async ({ page }) => {
    const errors = await openNotebook(page);
    const selection = page.getByRole('toolbar', { name: 'Selected blocks' }).locator('.block-selection-count');
    await cell(page, FIRST, 0).click({ modifiers: ['Control'] });
    await expect(selection).toHaveText('1 SELECTED');
    const gamma = cell(page, FIRST, 2);
    await gamma.hover();
    await arrow(gamma).click();
    expect(await rows(page, FIRST)).toEqual(['Alpha', 'Beta', '[Paragraph: Gamma]', 'Delta']);
    await expect(selection).toHaveText('1 SELECTED');
    expect(errors).toEqual([]);
});

test('a fold outlasts an Undo and a Redo, and is gone on a reload', async ({ page }) => {
    const errors = await openNotebook(page);
    const alpha = cell(page, FIRST, 0);
    await alpha.hover();
    await arrow(alpha).click();
    await cell(page, FIRST, 2).click();
    await openCell(page).locator('textarea.editor-textarea').fill('Gamma two');
    await done(page);
    expect(await rows(page, FIRST)).toEqual(['[Paragraph: Alpha]', 'Beta', 'Gamma two', 'Delta']);
    await page.locator('#btn-undo').click();
    expect(await rows(page, FIRST)).toEqual(['[Paragraph: Alpha]', 'Beta', 'Gamma', 'Delta']);
    await page.locator('#btn-redo').click();
    expect(await rows(page, FIRST)).toEqual(['[Paragraph: Alpha]', 'Beta', 'Gamma two', 'Delta']);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('body.notebook-on #tab-overview .nb-cell[data-nb-section]');
    expect(await rows(page, FIRST)).toEqual(['Alpha', 'Beta', 'Gamma two', 'Delta']);
    expect(errors).toEqual([]);
});

test('a move folds to its name, and to its new name once renamed', async ({ page }) => {
    const p = fixture('notebook-moves-page.json');
    const errors = await openNotebook(page, { desc: p.desc_data, frame: p.frame_data, pageType: 'character' });
    await showTab(page, 'M1s');
    const jab = page.locator('.nb-move[data-nb-tab="m1s"][data-nb-index="0"]');
    await expect(jab.locator('.nb-cell[data-nb-section="move-jab"]')).toHaveCount(2);
    const before = await page.evaluate(() => JSON.stringify(window.currentEditorFrameData));
    await jab.locator('.skill-title').hover();
    await arrow(jab).click();
    await expect(jab.locator('.skill-title')).toBeHidden();
    expect(await jab.evaluate(el => getComputedStyle(el, '::after').content)).toBe('"Move: Jab"');
    expect(await page.evaluate(() => JSON.stringify(window.currentEditorFrameData))).toBe(before);

    // Opened, it shows; renamed and closed, its line is its new name.
    await jab.click({ position: { x: 200, y: 10 } });
    await page.locator('.nb-move.nb-open .nb-move-name').fill('Jab Prime');
    await page.locator('.nb-move.nb-open > .nb-tools [data-nb-tool="done"]').click();
    await expect(jab.locator('.skill-title')).toHaveText('Jab Prime');
    await jab.locator('.skill-title').hover();
    await arrow(jab).click();
    expect(await jab.evaluate(el => getComputedStyle(el, '::after').content)).toBe('"Move: Jab Prime"');
    expect(errors).toEqual([]);
});

test('an entry folds to its heading, and a Gallery item has no arrow', async ({ page }) => {
    const picture = '/medias/portraits/black_death.webp';
    const desc = { ...fixture('notebook-entries-page.json'), gallery: [
        { name: 'Launcher', src: picture, alt: 'Launcher', note: 'A launcher', tags: [] },
        { name: 'Wave', src: picture, alt: 'Wave', note: '', tags: [] },
    ] };
    const errors = await openNotebook(page, { desc, pageType: 'character' });
    await showTab(page, 'Matchups');
    const unit = page.locator('#tab-matchups > section').first();
    const title = unit.locator('.card-header-title');
    await title.hover();
    await unit.locator('.nb-head > .nb-fold').click();
    await expect(title).toBeVisible();
    await expect(unit.locator('.nb-cell').first()).toBeHidden();
    await expect(page.locator('#tab-matchups > section').nth(2).locator('.nb-cell').first()).toBeVisible();
    // A custom tab's title is a level down in its box: its arrow shows over its Blocks too.
    await showTab(page, 'Overview');
    const custom = page.locator('#overview-extra-0');
    await custom.locator('.nb-cell').first().hover();
    expect(await shown(custom.locator('.nb-head > .nb-fold'))).toBe(true);
    await showTab(page, 'Gallery');
    await expect(page.locator('#tab-gallery .gallery-card').first()).toBeVisible();
    await expect(page.locator('#tab-gallery .nb-fold')).toHaveCount(0);
    expect(errors).toEqual([]);
});

test.describe('on a touch screen', () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

    test('every arrow shows, entries start folded but a system page\'s sections, and a tap folds a Block', async ({ page }) => {
        const errors = await openNotebook(page);
        // A system page's sections are the page itself.
        await expect(page.locator('#tab-overview h2.section-title > .nb-fold[aria-expanded="true"]')).toHaveCount(2);
        const alpha = cell(page, FIRST, 0);
        expect(await shown(arrow(alpha))).toBe(true);
        expect(await rows(page, FIRST)).toEqual(['Alpha', 'Beta', 'Gamma', 'Delta']);
        const box = await arrow(alpha).boundingBox();
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(24);
        await arrow(alpha).tap();
        expect(await rows(page, FIRST)).toEqual(['[Paragraph: Alpha]', 'Beta', 'Gamma', 'Delta']);
        await expect(openCell(page)).toHaveCount(0);

        const character = await page.context().newPage();
        errors.push(...await openNotebook(character, { desc: fixture('notebook-entries-page.json'), pageType: 'character' }));
        await showTab(character, 'Matchups');
        await expect(character.locator('#tab-matchups > section .nb-head > .nb-fold[aria-expanded="false"]')).toHaveCount(3);
        await expect(character.locator('#tab-matchups > section .nb-cell').first()).toBeHidden();
        // A Combos group's heading is flush with the column, whose gutter is 16px there:
        // the arrow keeps its glyph and 20px of itself on the screen.
        await showTab(character, 'Combos');
        const flush = await character.locator('#tab-combos h3.nb-head > .nb-fold').first().boundingBox();
        expect(flush.x + flush.width - Math.max(flush.x, 0)).toBeGreaterThanOrEqual(20);
        expect(errors).toEqual([]);
    });
});

// --- Dragging ---

// Presses the open Block's handle and moves the pointer `by` pixels down, so the drag
// has started. Returns where the pointer is.
async function startDrag(page, by = 10) {
    const handle = await openCell(page).locator('[data-nb-tool="drag"]').boundingBox();
    const x = handle.x + handle.width / 2;
    const y = handle.y + handle.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + by, { steps: 3 });
    return { x, y: y + by };
}
// Each row of a list as drawn: its height, and whether it is drawn at all.
const heights = (page, key) => page.evaluate((key) => Array.from(document.querySelectorAll(`.nb-cell[data-nb-section="${key}"]`))
    .map(c => (c.getClientRects().length ? Math.round(c.getBoundingClientRect().height) : 0)), key);
const held = (page) => page.evaluate(() => {
    const line = document.querySelector('.nb-drag-held');
    return line && { text: line.textContent, top: line.getBoundingClientRect().top, bottom: line.getBoundingClientRect().bottom };
});
const scrolled = (page) => page.evaluate(() => document.querySelector('.live-preview-pane').scrollTop);

test('while a Block is dragged its list is one line a row, and the drop puts the page back with the Block moved', async ({ page }) => {
    const errors = await openNotebook(page, { desc: LONG });
    const key = 'sys-0-0';
    const third = cell(page, key, 3);
    await third.hover();
    await arrow(third).click();
    const full = await heights(page, key);
    expect(full[1]).toBeGreaterThan(60);
    await cell(page, key, 0).click();
    await openCell(page).locator('textarea.editor-textarea').fill('Para 0 typed before the drag');

    const at = await startDrag(page);
    const during = await heights(page, key);
    // The dragged one is its line under the pointer; the others are a line each.
    expect(during[0]).toBe(0);
    expect(Math.max(...during.slice(1))).toBeLessThan(40);
    const line = await held(page);
    expect(line.text).toBe('Paragraph: Para 0 typed before the drag');
    expect(at.y).toBeGreaterThanOrEqual(line.top);
    expect(at.y).toBeLessThanOrEqual(line.bottom);
    // Another list is left as it is, and the Adds are out of the way.
    expect(await rows(page, 'sys-0-1')).toEqual(['Last']);
    await expect(page.locator('.nb-add-row.nb-add-first')).toBeHidden();

    const target = await cell(page, key, 5).boundingBox();
    await page.mouse.move(at.x, target.y + target.height * 0.75, { steps: 5 });
    await page.mouse.up();
    expect((await words(page, key)).slice(0, 7)).toEqual(['Para 1', 'Para 2', 'Para 3', 'Para 4', 'Para 5', 'Para 0', 'Para 6']);
    expect(JSON.parse(await saved(page)).tabs[0].sections[0].blocks[5].content).toEqual(['Para 0 typed before the drag']);
    await expect(page.locator('.nb-drag-row, .nb-drag-held')).toHaveCount(0);
    await expect(page.locator('.nb-add-row.nb-add-first')).toBeVisible();
    // Still open, at its new place, and the rest as they were: the one folded by hand
    // is the only line.
    await expect(cell(page, key, 5)).toHaveClass(/nb-open/);
    const after = await heights(page, key);
    expect(after.filter((h, i) => i !== 5 && h < 40)).toHaveLength(1);
    expect((await rows(page, key))[2]).toMatch(/^\[Paragraph: Para 3 /);
    expect(errors).toEqual([]);
});

test('Escape, or the browser taking the touch, puts the page back as it was', async ({ page }) => {
    const errors = await openNotebook(page, { desc: LONG });
    const key = 'sys-0-0';
    const before = await saved(page);
    await cell(page, key, 20).evaluate(el => el.scrollIntoView({ block: 'center' }));
    await cell(page, key, 20).click();
    const from = await scrolled(page);
    expect(from).toBeGreaterThan(500);
    const full = await heights(page, key);
    for (const leave of ['Escape', 'pointercancel']) {
        await startDrag(page, 150);
        expect(Math.max(...(await heights(page, key)).filter((h, i) => i !== 20))).toBeLessThan(40);
        if (leave === 'Escape') await page.keyboard.press('Escape');
        else await page.evaluate(() => document.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true })));
        await expect(page.locator('.nb-drag-row, .nb-drag-held')).toHaveCount(0);
        expect(await heights(page, key), leave).toEqual(full);
        expect(await scrolled(page), leave).toBe(from);
        await expect(cell(page, key, 20), leave).toHaveClass(/nb-open/);
        await page.mouse.up();
        expect(await saved(page), leave).toBe(before);
    }
    expect(errors).toEqual([]);
});

test('a Block from far down or near the top is held under the pointer, with no room added above the rows it can reach', async ({ page }) => {
    const errors = await openNotebook(page, { desc: LONG });
    const key = 'sys-0-0';
    // How far the list's first row is from the top of what the pane scrolls.
    const firstRow = () => page.evaluate(() => {
        const pane = document.querySelector('.live-preview-pane');
        const row = Array.from(document.querySelectorAll('.nb-cell[data-nb-section="sys-0-0"]')).find(c => c.getClientRects().length);
        return Math.round(row.getBoundingClientRect().top - pane.getBoundingClientRect().top + pane.scrollTop);
    });
    const start = await firstRow();
    for (const i of [20, 2]) {
        const c = cell(page, key, i);
        await c.evaluate(el => el.scrollIntoView({ block: 'center' }));
        await c.click();
        const at = await startDrag(page);
        const line = await held(page);
        expect(at.y, `Para ${i}`).toBeGreaterThanOrEqual(line.top);
        expect(at.y, `Para ${i}`).toBeLessThanOrEqual(line.bottom);
        // From far down, the page scrolls up to keep it there, so nothing is added (a
        // folded line sits a margin's width from where its Block's words were).
        if (i === 20) expect(await firstRow()).toBeLessThan(start + 20);
        await page.keyboard.press('Escape');
        await page.mouse.up();
        await done(page);
    }
    expect(errors).toEqual([]);
});

test('held at the bottom edge the page scrolls to the rows out of sight, and the drop lands there', async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 700 });
    const errors = await openNotebook(page, { desc: LONG });
    const key = 'sys-0-0';
    await cell(page, key, 0).click();
    const at = await startDrag(page);
    const top = await scrolled(page);
    await page.mouse.move(at.x, 690, { steps: 5 });
    await expect.poll(() => scrolled(page)).toBeGreaterThan(top + 300);
    await page.mouse.up();
    const order = await words(page, key);
    expect(order.indexOf('Para 0')).toBeGreaterThan(10);
    expect(errors).toEqual([]);
});

test('the handle\'s hint does not show where the handle was while it is dragged', async ({ page }) => {
    const errors = await openNotebook(page);
    await cell(page, FIRST, 0).click();
    await startDrag(page);
    await page.waitForTimeout(800);
    await expect(page.locator('#wiki-frame-tooltip')).toBeHidden();
    await page.mouse.up();
    expect(errors).toEqual([]);
});

test.describe('with a finger', () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

    test('a Block is dragged by its handle, its list one line a row until it is dropped', async ({ page }) => {
        const errors = await openNotebook(page, { desc: LONG });
        const key = 'sys-0-0';
        await cell(page, key, 0).tap();
        const handle = await openCell(page).locator('[data-nb-tool="drag"]').boundingBox();
        const cdp = await page.context().newCDPSession(page);
        const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
        const x = handle.x + handle.width / 2;
        let y = handle.y + handle.height / 2;
        await touch('touchStart', x, y);
        for (let i = 0; i < 3; i++) await touch('touchMove', x, (y += 5));
        expect(Math.max(...(await heights(page, key)).slice(1))).toBeLessThan(40);
        const target = await cell(page, key, 3).boundingBox();
        for (const to of [target.y, target.y + target.height * 0.75]) await touch('touchMove', x, to);
        await touch('touchEnd');
        expect((await words(page, key)).slice(0, 4)).toEqual(['Para 1', 'Para 2', 'Para 3', 'Para 0']);
        await expect(page.locator('.nb-drag-row, .nb-drag-held')).toHaveCount(0);
        expect(errors).toEqual([]);
    });
});
