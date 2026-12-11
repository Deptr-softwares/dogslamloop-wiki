// The notebook editor's tools: today's Find & Replace, View Diff, Manual of Style,
// House Style and Config, reached from a Tools dropdown in the notebook's bar, since
// the Workspace header that holds them is hidden while the notebook is on; Exit Diff
// while the side by side is up; and a Feedback link for testers. The pages are frozen
// fixtures opened as the Playground's draft, and the Writing Guide the Manual of Style
// reads is a frozen section served in its place, so no live content is read.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const fixture = (name) => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', name), 'utf8'));
const CHARACTER = fixture('notebook-character-page.json');
const SYSTEM = fixture('notebook-system-page.json');
const PAGES = fixture('notebook-tool-gallery-pages.json');

const GUIDE = {
    tabs: [{ tabId: 'basics', sections: [{
        sectionTitle: 'Universal Rules',
        blocks: [
            { type: 'heading', size: 'h3', content: 'Basics' },
            { type: 'list', items: ['Try to avoid personal and casual language'] },
        ],
    }] }],
};

async function openNotebook(page, desc, type, ready = '.nb-bar') {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/rest/v1/page_data*', (route) => (route.request().url().includes('writing_guide')
        ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([{ desc_data: GUIDE }]) })
        : route.continue()));
    await page.addInitScript(({ desc, type }) => {
        if (sessionStorage.getItem('nb-seeded')) return;
        sessionStorage.setItem('nb-seeded', '1');
        localStorage.setItem('dsl_notebook_editor', '1');
        localStorage.setItem('dsl_playground', JSON.stringify({
            timestamp: Date.now(), charId: 'playground', pageType: type, tabId: 'overview',
            desc_data: desc, frame_data: { m1s: [], skills: [], specials: [] },
        }));
    }, { desc, type });
    await page.goto('/edit.html?playground', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector(`body.notebook-on ${ready}`);
    return errors;
}

const toolsTrigger = (page) => page.locator('#nb-tool-menu + .manga-select-wrapper .manga-select-trigger');
async function useTool(page, label) {
    await toolsTrigger(page).click();
    await page.locator('#nb-tool-menu + .manga-select-wrapper .manga-option').getByText(label, { exact: true }).click();
}
async function showTab(page, label) {
    await page.locator('#nb-tab + .manga-select-wrapper .manga-select-trigger').click();
    await page.locator('#nb-tab + .manga-select-wrapper .manga-option').getByText(label, { exact: true }).click();
}
const cell = (page, section, index) => page.locator(`.nb-cell[data-nb-section="${section}"][data-nb-index="${index}"]`);

// The bar's rows: a control starts a new row once it is below every one before it.
// Controls in one row are centred on it, so they start at different heights.
const barRows = (page) => page.evaluate(() => {
    const boxes = Array.from(document.querySelector('.nb-bar').children)
        .filter(el => el.checkVisibility())
        .map(el => el.getBoundingClientRect())
        .sort((a, b) => a.top - b.top);
    let rows = 0;
    let bottom = -Infinity;
    boxes.forEach(box => {
        if (box.top >= bottom - 1) rows++;
        bottom = Math.max(bottom, box.bottom);
    });
    return rows;
});

for (const [width, rows] of [[1400, 1], [390, 3]]) {
    test(`at ${width}px the Tools dropdown opens each of today's tools, and the bar keeps to ${rows} row${rows > 1 ? 's' : ''}`, async ({ page }) => {
        await page.setViewportSize({ width, height: 844 });
        const errors = await openNotebook(page, CHARACTER, 'character');
        // The header that holds them today is hidden with the Workspace.
        await expect(page.locator('#btn-find-replace')).toBeHidden();
        await expect(page.locator('#nb-exit-diff')).toBeHidden();
        // The page itself, with no side by side over it until one is asked for.
        await expect(page.locator('#standard-preview-container')).toBeVisible();
        await expect(page.locator('#diff-view-container')).toHaveCount(0);
        expect(await barRows(page)).toBeLessThanOrEqual(rows);

        expect(await page.locator('#nb-tool-menu option:not([disabled])').allTextContents())
            .toEqual(['Find & Replace', 'View Diff', 'Manual of Style', 'House Style', 'Config']);
        await expect(toolsTrigger(page)).toHaveText('Tools');

        await useTool(page, 'Find & Replace');
        await expect(page.locator('#find-replace-modal')).toBeVisible();
        await expect(toolsTrigger(page)).toHaveText('Tools');
        await page.locator('#find-replace-close').click();
        await expect(page.locator('#find-replace-modal')).toBeHidden();

        await useTool(page, 'Manual of Style');
        await expect(page.locator('#editor-mos-modal')).toContainText('Try to avoid personal and casual language');
        await page.locator('#editor-mos-modal [data-mos="ok"]').click();
        await expect(page.locator('#editor-mos-modal')).toHaveCount(0);

        await useTool(page, 'House Style');
        await expect(page.locator('#editor-house-style-modal')).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(page.locator('#editor-house-style-modal')).toHaveCount(0);

        await useTool(page, 'Config');
        await expect(page.locator('#editor-config-modal')).toBeVisible();
        await page.locator('#editor-config-modal [data-config-close]').click();
        await expect(page.locator('#editor-config-modal')).toHaveCount(0);

        await useTool(page, 'View Diff');
        await expect(page.locator('#diff-view-container .sbs-col-left')).toBeVisible();
        await expect(page.locator('#nb-exit-diff')).toBeVisible();
        // In Tools' place, as EXIT DIFF is in VIEW DIFF's today.
        await expect(toolsTrigger(page)).toBeHidden();
        expect(await barRows(page)).toBeLessThanOrEqual(rows);
        await page.locator('#nb-exit-diff').click();
        await expect(page.locator('#nb-exit-diff')).toBeHidden();
        await expect(toolsTrigger(page)).toBeVisible();
        await expect(page.locator('#standard-preview-container')).toBeVisible();
        expect(errors).toEqual([]);
    });
}

test('the Feedback link opens the Forum in a new tab', async ({ page }) => {
    await openNotebook(page, CHARACTER, 'character');
    const link = page.locator('.nb-bar #nb-feedback');
    await expect(link).toBeVisible();
    expect(await link.getAttribute('target')).toBe('_blank');
    const opened = page.context().waitForEvent('page');
    await link.click();
    const forum = await opened;
    await forum.waitForLoadState('domcontentloaded');
    expect(new URL(forum.url()).pathname).toBe('/forum.html');
    await forum.close();
});

test('a gallery page has no House Style to offer, as today', async ({ page }) => {
    await openNotebook(page, PAGES.gallery, 'gallery');
    expect(await page.locator('#nb-tool-menu option:not([disabled])').allTextContents())
        .toEqual(['Find & Replace', 'View Diff', 'Manual of Style', 'Config']);
});

test('View Diff draws the tab shown, follows the tab picked, and Exit Diff puts the page back with its cells', async ({ page }) => {
    const errors = await openNotebook(page, SYSTEM, 'system', '.nb-cell[data-nb-section]');
    // What is open goes into the page before both sides are drawn.
    await cell(page, 'sys-0-0', 0).click();
    const field = page.locator('.nb-cell.nb-open .block-body textarea, .nb-cell.nb-open .block-body input[type="text"]').first();
    await field.fill('Typed before the diff');
    await useTool(page, 'View Diff');
    const mine = page.locator('#diff-view-container .sbs-col-right');
    await expect(mine).toContainText('Typed before the diff');
    await expect(mine).toContainText('Getting started');
    await expect(page.locator('#diff-view-container .sbs-workspace-toggle')).toBeHidden();

    // A change while it is up is drawn in it.
    await page.locator('.nb-bar #btn-undo').click();
    await expect(mine).not.toContainText('Typed before the diff');
    await expect(mine).toContainText('Getting started');

    await showTab(page, 'People');
    await expect(mine).toContainText('Team');
    await expect(mine).not.toContainText('Getting started');

    await page.locator('#nb-exit-diff').click();
    await expect(page.locator('#diff-view-container')).toHaveCount(0);
    await expect(page.locator('#tab-people')).toBeVisible();
    await expect(page.locator('#tab-people .nb-cell[data-nb-section]').first()).toBeVisible();
    expect(errors).toEqual([]);
});
