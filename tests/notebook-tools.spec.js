// The notebook editor's tools: today's Find & Replace, View Diff, Manual of Style,
// House Style and Config, reached from a Tools dropdown in the notebook's bar, since
// the Workspace header that holds them is hidden while the notebook is on; Exit Diff
// while the side by side is up; and a Feedback link for testers. The pages are frozen
// fixtures opened as the Playground's draft, and the Writing Guide the Manual of Style
// reads is a frozen section served in its place, so no live content is read.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');
const { phoneMonospace } = require('./helpers/notebook');

const fixture = (name) => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', name), 'utf8'));
const CHARACTER = fixture('notebook-character-page.json');
const SYSTEM = fixture('notebook-system-page.json');
const PAGES = fixture('notebook-tool-gallery-pages.json');

const UNIVERSAL_RULES = {
    sectionTitle: 'Universal Rules',
    blocks: [
        { type: 'heading', size: 'h3', content: 'Basics' },
        { type: 'list', items: ['Try to avoid personal and casual language'] },
    ],
};
// Today's tour's section, and the new editor's, shaped like the guide's: an h3 a step.
const TODAY_TOUR = {
    sectionTitle: 'How to use the editor?',
    blocks: [{ type: 'heading', size: 'h3', content: 'Workspace' }, { type: 'paragraph', content: 'Where you write.' }],
};
const NEW_TOUR = {
    sectionTitle: 'How to use the new editor?',
    blocks: [
        { type: 'heading', size: 'h3', content: '[b]Editor Bar[/b]' },
        { type: 'paragraph', content: 'Everything for the page as a whole.' },
        { type: 'heading', size: 'h3', content: 'Cells' },
        { type: 'paragraph', content: 'Click a Block to open it.' },
        { type: 'heading', size: 'h3', content: 'Tools' },
        { type: 'paragraph', content: 'Find & Replace, View Diff and the rest.' },
    ],
};
const GUIDE = { tabs: [{ tabId: 'basics', sections: [UNIVERSAL_RULES, TODAY_TOUR, NEW_TOUR] }] };

async function openNotebook(page, desc, type, ready = '.nb-bar', frame = { m1s: [], skills: [], specials: [] }) {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/rest/v1/page_data*', (route) => (route.request().url().includes('writing_guide')
        ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([{ desc_data: GUIDE }]) })
        : route.continue()));
    await page.addInitScript(({ desc, type, frame }) => {
        if (sessionStorage.getItem('nb-seeded')) return;
        sessionStorage.setItem('nb-seeded', '1');
        localStorage.removeItem('dsl_legacy_editor');
        localStorage.setItem('dsl_playground', JSON.stringify({
            timestamp: Date.now(), charId: 'playground', pageType: type, tabId: 'overview',
            desc_data: desc, frame_data: frame,
        }));
    }, { desc, type, frame });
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

for (const [width, rows] of [[1400, 1], [1280, 1], [390, 3]]) {
    test(`at ${width}px the Tools dropdown opens each of today's tools, and the bar keeps to ${rows} row${rows > 1 ? 's' : ''}`, async ({ page }) => {
        await page.setViewportSize({ width, height: 844 });
        const errors = await openNotebook(page, CHARACTER, 'character');
        await phoneMonospace(page);
        // The header that holds them today is hidden with the Workspace.
        await expect(page.locator('#btn-find-replace')).toBeHidden();
        await expect(page.locator('#nb-exit-diff')).toBeHidden();
        // The page itself, with no side by side over it until one is asked for.
        await expect(page.locator('#standard-preview-container')).toBeVisible();
        await expect(page.locator('#diff-view-container')).toHaveCount(0);
        expect(await barRows(page)).toBeLessThanOrEqual(rows);

        expect(await page.locator('#nb-tool-menu option:not([disabled])').allTextContents())
            .toEqual(['Find & Replace', 'Fold all', 'Unfold all', 'View Diff', 'Manual of Style', 'House Style', 'Tour']);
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

        // Config is a button of its own beside Tools.
        await page.locator('.nb-bar #btn-editor-config').click();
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

for (const width of [1400, 390]) {
    test(`at ${width}px Media in the bar opens the Media Library, with no Block open and over an open one`, async ({ page }) => {
        await page.setViewportSize({ width, height: 844 });
        const errors = await openNotebook(page, CHARACTER, 'character', '.nb-cell[data-nb-section]');
        const media = page.locator('.nb-bar').getByRole('button', { name: 'Media', exact: true });
        const library = page.locator('#media-modal-overlay');
        await media.click();
        await expect(library).toBeVisible();
        await library.getByRole('button', { name: 'Close', exact: true }).click();
        await expect(library).toBeHidden();

        // The Block stays open with its words, so a copied link can be pasted into it.
        await cell(page, 'overview', 0).click();
        const words = page.locator('.nb-cell.nb-open textarea').first();
        await words.fill('Typed before the library.');
        await media.click();
        await expect(library).toBeVisible();
        await library.getByRole('button', { name: 'Close', exact: true }).click();
        await expect(words).toHaveValue('Typed before the library.');
        expect(errors).toEqual([]);
    });
}

test('the Feedback link opens the feedback form in a new tab', async ({ page }) => {
    // The form is someone else's site, so the test answers for it.
    await page.context().route('https://tally.so/**', route => route.fulfill({ contentType: 'text/html', body: '<title>Feedback</title>' }));
    await openNotebook(page, CHARACTER, 'character');
    const link = page.locator('.nb-bar #nb-feedback');
    await expect(link).toBeVisible();
    expect(await link.getAttribute('target')).toBe('_blank');
    const opened = page.context().waitForEvent('page');
    await link.click();
    const form = await opened;
    await form.waitForLoadState('domcontentloaded');
    expect(form.url()).toBe('https://tally.so/r/M1Ard8');
    await form.close();
});

test('a gallery page has no House Style to offer, as today', async ({ page }) => {
    await openNotebook(page, PAGES.gallery, 'gallery');
    expect(await page.locator('#nb-tool-menu option:not([disabled])').allTextContents())
        .toEqual(['Find & Replace', 'View Diff', 'Manual of Style', 'Tour']);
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

// --- Find & Replace ---

async function replaceAll(page, find, replacement) {
    await useTool(page, 'Find & Replace');
    await page.locator('#find-input').fill(find);
    await page.locator('#replace-input').fill(replacement);
    await page.locator('.find-replace-row').first().waitFor();
    await page.locator('#find-replace-all').click();
    await page.locator('#editor-modal-confirm').click();
    await expect(page.locator('.site-toast-msg')).toHaveText(/^Replaced \d+ occurrence\(s\)\.$/);
}
const pageData = (page) => page.evaluate(() => JSON.stringify([window.editorMasterDescData, window.editorMasterFrameData]));
const openField = (page) => page.locator('.nb-cell.nb-open .block-body textarea').first();

test('Find & Replace draws the page again with its cells, as one step of Undo', async ({ page }) => {
    const errors = await openNotebook(page, CHARACTER, 'character', '.nb-cell[data-nb-section]');
    // Typed into an open Block: Tools closes it into the page first, or its form would
    // write the old words back once it closed.
    await cell(page, 'overview', 0).click();
    await openField(page).fill('Ryu opens here.');
    await replaceAll(page, 'Ryu', 'Vessel');
    await page.locator('#find-replace-close').click();

    await expect(cell(page, 'overview', 0)).toHaveText('Vessel opens here.');
    // One editor on the page: the Workspace stays empty, with no second Undo.
    await expect(page.locator('#interactive-builder')).toBeEmpty();
    await expect(page.locator('#btn-undo')).toHaveCount(1);
    // Another Block opened and closed keeps it.
    await cell(page, 'overview', 2).click();
    await page.keyboard.press('Escape');
    const replaced = await pageData(page);
    expect(replaced).toContain('Vessel opens here.');

    await page.locator('.nb-bar #btn-undo').click();
    await expect(cell(page, 'overview', 0)).toHaveText('Ryu opens here.');
    expect(await pageData(page)).toBe(replaced.split('Vessel').join('Ryu'));
    await page.locator('.nb-bar #btn-redo').click();
    await expect(cell(page, 'overview', 0)).toHaveText('Vessel opens here.');
    expect(await pageData(page)).toBe(replaced);
    expect(errors).toEqual([]);
});

test("Find & Replace's own UNDO puts a state's page back, and what is typed next reaches it", async ({ page }) => {
    const STATES = fixture('notebook-states-page.json');
    const errors = await openNotebook(page, STATES.desc_data, 'character', '.nb-cell[data-nb-section]', STATES.frame_data);
    await page.locator('#nb-state + .manga-select-wrapper .manga-select-trigger').click();
    await page.locator('#nb-state + .manga-select-wrapper .manga-option').getByText('Awakened', { exact: true }).click();
    await expect(cell(page, 'overview', 0)).toHaveText('The awakened overview.');

    await replaceAll(page, 'awakened overview', 'renamed overview');
    await expect(cell(page, 'overview', 0)).toHaveText('The renamed overview.');
    await page.locator('#find-replace-undo').click();
    await page.locator('#find-replace-close').click();
    await expect(cell(page, 'overview', 0)).toHaveText('The awakened overview.');

    await cell(page, 'overview', 0).click();
    await openField(page).fill('Typed after the undo.');
    await page.keyboard.press('Escape');
    await expect(cell(page, 'overview', 0)).toHaveText('Typed after the undo.');
    expect(await page.evaluate(() => JSON.stringify(window.editorMasterDescData.modeData.awakened.overview[0].content)))
        .toContain('Typed after the undo.');
    expect(errors).toEqual([]);
});

test("Find & Replace renames a system page's tab in the tab dropdown too", async ({ page }) => {
    const errors = await openNotebook(page, SYSTEM, 'system', '.nb-cell[data-nb-section]');
    await replaceAll(page, 'People', 'Crew');
    await page.locator('#find-replace-close').click();
    expect(await page.locator('#nb-tab option').allTextContents()).toEqual(['Guide', 'Crew']);
    await showTab(page, 'Crew');
    await expect(page.locator('.nb-cell[data-nb-section="sys-1-0"]').first()).toBeVisible();
    expect(errors).toEqual([]);
});

// --- Writing checks ---

const checkLines = (scope) => scope.locator('[data-writing-checks] .writing-check span');

test('the writing checks run in a Block, a heading and a form the new editor opens, and FIX writes into the page', async ({ page }) => {
    const errors = await openNotebook(page, CHARACTER, 'character', '.nb-cell[data-nb-section]');
    await cell(page, 'overview', 0).click();
    const block = page.locator('.nb-cell.nb-open');
    await openField(page).fill('Yuji dashes in');
    await expect(checkLines(block)).toHaveText(['"Yuji" is Vessel in game.']);
    await block.locator('[data-writing-fix="Yuji"]').click();
    await expect(openField(page)).toHaveValue('Vessel dashes in');
    await expect(checkLines(block)).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(cell(page, 'overview', 0)).toHaveText('Vessel dashes in');
    await page.locator('.nb-bar #btn-undo').click();
    await expect(cell(page, 'overview', 0)).toHaveText('The first overview paragraph.');

    await page.locator('[data-nb-form="profile"]').click();
    await page.locator('.nb-form.nb-open [aria-label="Quote"]').fill('Said like Gojo');
    await expect(checkLines(page.locator('.nb-form.nb-open'))).toHaveText(['"Gojo" is Honored One in game.']);
    // A stat's line goes under its row, and the portrait's address is no text.
    await page.locator('.nb-form.nb-open .profile-stat-val').first().fill('Gojo style');
    await expect(page.locator('.nb-form.nb-open .profile-stat-row + [data-writing-checks]')).toHaveText(/"Gojo" is Honored One in game\./);
    await page.locator('.nb-form.nb-open .nb-profile-portrait').click();
    await page.locator('.nb-form.nb-open .nb-profile-panel input').fill('/medias/Gojo.webp');
    await expect(page.locator('.nb-form.nb-open .nb-profile-panel + [data-writing-checks], .nb-profile-panel [data-writing-checks]')).toHaveCount(0);
    await page.keyboard.press('Escape');

    await showTab(page, 'Matchups');
    await page.locator('.nb-head[data-nb-entries="matchups"][data-nb-entry="0"]').click();
    const head = page.locator('.nb-head.nb-open');
    await head.locator('[data-nb-field="opponent"]').fill('Gojo');
    await expect(checkLines(head)).toHaveText(['"Gojo" is Honored One in game.']);
    await page.keyboard.press('Escape');
    expect(errors).toEqual([]);
});

test("the writing checks run on an open move's card and in its form", async ({ page }) => {
    const MOVES = fixture('notebook-moves-page.json');
    const errors = await openNotebook(page, MOVES.desc_data, 'character', '.nb-cell[data-nb-section]', MOVES.frame_data);
    await showTab(page, 'M1s');
    const card = page.locator('.nb-move[data-nb-tab="m1s"][data-nb-index="0"]');
    await card.evaluate(el => el.scrollIntoView({ block: 'center' }));
    // The name and the metadata are typed on the card; each line goes under the
    // title or the metadata line, not inside them.
    await card.locator('.skill-title').click();
    const open = page.locator('.nb-move.nb-open');
    await open.locator('.nb-move-name').fill('Gojo Jab');
    await expect(checkLines(open)).toHaveText(['"Gojo" is Honored One in game.']);
    await expect(open.locator('.skill-title + .writing-checks')).toHaveCount(1);
    await open.locator('[data-nb-meta="type"]').fill('Yuji Strike');
    await expect(open.locator('.skill-subtitle + .writing-checks')).toContainText('"Yuji" is Vessel in game.');
    // The form's own fields are checked too: a Micro Variant's name.
    await open.locator('[data-nb-phase="0"]').first().click();
    await open.locator('#daw-variant-label').fill('Gojo Style');
    await expect(open.locator('.nb-move-fields')).toContainText('"Gojo" is Honored One in game.');
    expect(errors).toEqual([]);
});

test("the writing checks run in a Combo List row's fields and in a tab's name", async ({ page }) => {
    const ENTRIES = fixture('notebook-entries-page.json');
    let errors = await openNotebook(page, ENTRIES, 'character', '.nb-cell[data-nb-section]');
    await showTab(page, 'Combos');
    await page.locator('#tab-combos tr[data-nb-rows="comboList"][data-nb-table="0"][data-row="0"]').click();
    const fields = page.locator('#tab-combos .nb-row-form');
    await fields.locator('[data-combo-field="notes"]').fill('Only on Yuji');
    await expect(checkLines(fields)).toHaveText(['"Yuji" is Vessel in game.']);
    expect(errors).toEqual([]);

    const system = await page.context().newPage();
    errors = await openNotebook(system, SYSTEM, 'system', '.nb-cell[data-nb-section]');
    await system.locator('#nb-tab-edit').click();
    await system.locator('.nb-bar-panel [data-nb-field="tab-name"]').fill('Yuji Guide');
    await expect(checkLines(system.locator('.nb-bar-panel'))).toHaveText(['"Yuji" is Vessel in game.']);
    expect(errors).toEqual([]);
});

// --- Config ---

test("Config offers what acts on the new editor's Blocks, and a change on its Page tab is one step of Undo", async ({ page }) => {
    const errors = await openNotebook(page, CHARACTER, 'character', '.nb-cell[data-nb-section]');
    const box = page.locator('#editor-config-modal');
    const padding = async () => {
        await cell(page, 'overview', 0).click();
        const top = await page.locator('.nb-cell.nb-open #block-list .block-card').first().evaluate(el => getComputedStyle(el).paddingTop);
        await page.keyboard.press('Escape');
        return top;
    };
    const roomy = await padding();
    await cell(page, 'overview', 0).evaluate(el => { window.keptCell = el; });

    await page.locator('.nb-bar #btn-editor-config').click();
    expect(await box.locator('[data-config-panel="editor"] .config-option-label').allTextContents()).toEqual([
        'Use Legacy Editor', 'Skip delete confirmations', 'Hide Block Type dropdown', 'Hide Drag-and-drop area',
        'Hide Block Folder dropdown', 'Formatting on top', 'Compact Blocks', 'Editor sounds',
    ]);
    // No Actions: MINIMIZE ALL is the Workspace's, and the Playground has no Conflict Check.
    expect(await box.locator('[data-config-tab]').allTextContents()).toEqual(['Editor', 'Page']);
    await box.getByText('Compact Blocks', { exact: true }).click();
    await box.locator('[data-config-close]').click();
    // A setting of this device: no step, and the page not drawn again.
    await expect(page.locator('.nb-bar #btn-undo')).toBeDisabled();
    expect(await page.evaluate(() => window.keptCell.isConnected)).toBe(true);
    expect(await padding()).not.toBe(roomy);

    const before = await pageData(page);
    await page.locator('.nb-bar #btn-editor-config').click();
    await box.locator('[data-config-tab="page"]').click();
    await box.locator('[data-house-style]').fill('Write it short.');
    await box.locator('[data-config-close]').click();
    await useTool(page, 'House Style');
    await expect(page.locator('#editor-house-style-modal')).toContainText('Write it short.');
    await page.keyboard.press('Escape');
    await page.locator('.nb-bar #btn-undo').click();
    expect(await pageData(page)).toBe(before);
    await expect(page.locator('.nb-bar #btn-undo')).toBeDisabled();
    expect(errors).toEqual([]);
});

// --- The tour ---

test("Tour walks the new editor's own section of the Writing Guide, each step over its part", async ({ page }) => {
    const errors = await openNotebook(page, CHARACTER, 'character', '.nb-cell[data-nb-section]');
    const tour = page.locator('#editor-tutorial');
    // The cut-out is set to the part's box with 6px round it (its border is outside),
    // when the step is drawn and on a scroll or resize: within a few pixels, since the
    // page can settle a little after that. The parts are far further apart.
    const over = (selector) => expect.poll(() => page.evaluate((selector) => {
        const hole = document.querySelector('#editor-tutorial .tutorial-hole');
        const part = document.querySelector(selector).getBoundingClientRect();
        const set = (name) => parseFloat(hole.style[name]);
        return [set('left') + 6 - part.left, set('top') + 6 - part.top, set('width') - 12 - part.width].every(n => Math.abs(n) <= 4);
    }, selector)).toBe(true);

    // From a tab after the first: the cell spotlighted is one on the tab shown.
    await showTab(page, 'Matchups');
    await useTool(page, 'Tour');
    await expect(tour.locator('.tutorial-title')).toHaveText('Editor Bar');
    await over('.nb-bar');
    await tour.locator('[data-tutorial="next"]').click();
    await expect(tour.locator('.tutorial-title')).toHaveText('Cells');
    await over('#tab-matchups .nb-cell[data-nb-section]');
    await tour.locator('[data-tutorial="next"]').click();
    await expect(tour.locator('.tutorial-title')).toHaveText('Tools');
    await over('#nb-tool-menu + .manga-select-wrapper');
    await tour.locator('[data-tutorial="next"]').click();
    await expect(tour).toHaveCount(0);

    // The Manual of Style's REWATCH TUTORIAL opens the same one.
    await useTool(page, 'Manual of Style');
    await page.locator('#editor-mos-modal [data-mos="rewatch"]').click();
    await expect(tour.locator('.tutorial-title')).toHaveText('Editor Bar');
    expect(errors).toEqual([]);
});

test("Tour says the new editor's tour is not written yet while the guide has no section for it", async ({ page }) => {
    const errors = await openNotebook(page, CHARACTER, 'character');
    // The guide as it is before that section is written, served over the frozen one.
    await page.route('**/rest/v1/page_data*', (route) => route.fulfill({
        status: 200, contentType: 'application/json',
        body: JSON.stringify([{ desc_data: { tabs: [{ tabId: 'basics', sections: [UNIVERSAL_RULES, TODAY_TOUR] }] } }]),
    }));
    await useTool(page, 'Tour');
    await expect(page.locator('#editor-alert-modal')).toContainText("The new editor's tour is not written yet.");
    await expect(page.locator('#editor-tutorial')).toHaveCount(0);
    expect(errors).toEqual([]);
});
