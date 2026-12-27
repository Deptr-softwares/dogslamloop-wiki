// The new editor's page navigation, as a reader's page has it: a character's state
// chips and the page's tab buttons in the reader's own header at the top of the page's
// column, a pencil after a system page's tabs, Config's Page navigation buttons, which
// keeps them under the bar, and the shown tab's contents in the right sidebar, whose
// links scroll the editor's pane to the heading. Frozen pages opened as the
// Playground's draft, so no live content is read.
const { test, expect } = require('@playwright/test');
const AxeBuilder = require('@axe-core/playwright').default;
const fs = require('fs');
const path = require('path');
const { pickTab, pickState, tabButtons, shownTabButton } = require('./helpers/notebook');

const fixture = (name) => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', name), 'utf8'));
const CHARACTER = fixture('notebook-states-page.json');
const SYSTEM = fixture('notebook-sections-page.json');

async function openNotebook(page, { desc = CHARACTER.desc_data, frame = CHARACTER.frame_data, type = 'character', config = null } = {}) {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(({ desc, frame, type, config }) => {
        if (sessionStorage.getItem('nb-seeded')) return;
        sessionStorage.setItem('nb-seeded', '1');
        localStorage.removeItem('dsl_legacy_editor');
        if (config) localStorage.setItem('dsl_editor_config', JSON.stringify(config));
        localStorage.setItem('dsl_playground', JSON.stringify({
            timestamp: Date.now(), charId: 'playground', pageType: type, tabId: 'overview', desc_data: desc, frame_data: frame,
        }));
    }, { desc, frame, type, config });
    await page.goto('/edit.html?playground', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('body.notebook-on .nb-cell[data-nb-section]');
    return errors;
}

// The reader's own page of the same character.
async function readerPage(browser, desc = CHARACTER.desc_data, frame = CHARACTER.frame_data) {
    const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
    await page.route('**/rest/v1/page_data*', route => route.fulfill({
        status: 200, contentType: 'application/json',
        body: JSON.stringify({ page_id: 'boomcat', page_type: 'character', desc_data: desc, frame_data: frame }),
    }));
    await page.goto('/characters/Boomcat/index.html', { waitUntil: 'networkidle' });
    await expect(page.locator('#dynamic-toc a').first()).toBeAttached();
    return page;
}

const pane = (page) => page.locator('.live-preview-pane');
const nav = (page) => page.locator('#nb-page-nav');
const contents = (page) => page.locator('.nb-toc #dynamic-toc a');
const cell = (page, section, index) => page.locator(`.nb-cell[data-nb-section="${section}"][data-nb-index="${index}"]`);
const openCell = (page) => page.locator('.nb-cell.nb-open');
const rect = (locator) => locator.evaluate(el => el.getBoundingClientRect().toJSON());
const barBottom = (page) => page.locator('.nb-bar').evaluate(el => el.getBoundingClientRect().bottom);
const scrollPane = (page, top) => pane(page).evaluate((el, top) => { el.scrollTop = top; }, top);
// Until what the last drawing queued has run: the reader's renderer refreshes the
// contents 100 and 400ms after it draws, and a headless browser draws no frame while
// nothing changes. A check after it sees only what the change it makes repaints.
async function settled(page) {
    await page.waitForTimeout(600);
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
}
const toolsTrigger = (page) => page.locator('#nb-tool-menu + .manga-select-wrapper .manga-select-trigger');
async function useTool(page, label) {
    await toolsTrigger(page).click();
    await page.locator('#nb-tool-menu + .manga-select-wrapper .manga-option').getByText(label, { exact: true }).click();
}

// A strategy long enough to scroll, with a heading two thirds down, so a jump to it is
// never cut short by the end of the page, and the heading and the paragraph after it
// in a folder when `folder` is given.
function longStrategy(folder = '') {
    const desc = JSON.parse(JSON.stringify(CHARACTER.desc_data));
    const filler = Array.from({ length: 30 }, (_, i) => ({ type: 'paragraph', content: `Filler paragraph ${i + 1}.`, align: 'left' }));
    const tail = [
        { type: 'heading', content: 'Deep heading', align: 'left', size: 'h3' },
        { type: 'paragraph', content: 'Under the deep heading.', align: 'left' },
    ].map(b => (folder ? { ...b, folder } : b));
    desc.strategy = [...filler, ...tail, ...filler.map(b => ({ ...b, content: `After it, ${b.content.toLowerCase()}` }))];
    return desc;
}

// --- The tab buttons ---

test('the tabs are the reader\'s buttons above the page, and a click or Enter shows its tab', async ({ browser }) => {
    // The reader's strip and buttons, by what draws their place and shape.
    const shape = (strip) => strip.evaluate((el) => {
        const read = (node, props) => Object.fromEntries(props.map(p => [p, getComputedStyle(node)[p]]));
        const button = el.querySelector('.btn-manga');
        return {
            strip: read(el, ['display', 'flexWrap', 'gap', 'marginTop', 'paddingBottom', 'borderBottomWidth', 'borderBottomStyle']),
            button: read(button, ['fontFamily', 'fontSize', 'paddingTop', 'paddingLeft', 'borderTopWidth', 'transform']),
        };
    });
    const reader = await readerPage(browser);
    const theirs = await shape(reader.locator('.character-header .character-nav'));
    await reader.close();

    const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
    const errors = await openNotebook(page);
    // Tools is the bar's one dropdown now.
    await expect(page.locator('.nb-bar select')).toHaveCount(1);
    await expect(page.locator('.nb-bar select')).toHaveId('nb-tool-menu');
    expect(await shape(page.locator('#nb-tab-nav'))).toEqual(theirs);
    // At the top of the page's column, above the tab it shows.
    await expect(page.locator('#standard-preview-container > #nb-page-nav')).toHaveCount(1);
    expect((await rect(nav(page))).bottom).toBeLessThanOrEqual((await rect(page.locator('#tab-overview'))).top);
    await expect(shownTabButton(page)).toHaveText('Overview');

    await pickTab(page, 'Matchups');
    await expect(page.locator('#tab-matchups')).toBeVisible();
    await expect(page.locator('#tab-overview')).toBeHidden();
    await expect(shownTabButton(page)).toHaveText('Matchups');
    await expect(shownTabButton(page)).toHaveClass(/\bactive\b/);
    await expect(tabButtons(page).filter({ hasText: 'Overview' })).not.toHaveClass(/\bactive\b/);

    // A button, so Enter picks it, and the focus stays on it.
    const counterplay = page.locator('#nb-tab-nav [data-nb-show-tab="counterplay"]');
    await counterplay.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#tab-counterplay')).toBeVisible();
    await expect(counterplay).toBeFocused();
    expect(errors).toEqual([]);
});

test('a system page has its tab buttons, then a pencil that opens the tab under the bar and keeps the focus', async ({ page }) => {
    const errors = await openNotebook(page, { desc: SYSTEM, frame: { m1s: [], skills: [], specials: [] }, type: 'system' });
    await expect(tabButtons(page)).toHaveText(['Basics', 'Advanced', 'Empty']);
    // After the tabs, and not one of them.
    const edit = page.locator('#nb-tab-nav > #nb-tab-edit');
    await expect(edit).toHaveCount(1);
    expect(await page.locator('#nb-tab-nav').evaluate(el => el.lastElementChild.id)).toBe('nb-tab-edit');
    await expect(page.locator('#nb-tab-nav [role="tablist"] #nb-tab-edit')).toHaveCount(0);
    await expect(page.locator('#nb-state-bar')).toHaveCount(0);

    await edit.click();
    const name = page.locator('.nb-bar-panel [data-nb-field="tab-name"]');
    await expect(name).toHaveValue('Basics');
    // Its button is renamed as it is typed.
    await name.fill('First Steps');
    await expect(tabButtons(page)).toHaveText(['First Steps', 'Advanced', 'Empty']);
    await page.keyboard.press('Enter');
    await expect(page.locator('.nb-bar-panel')).toHaveCount(0);
    await expect(edit).toBeFocused();
    expect(await page.evaluate(() => window.currentEditorDescData.tabs[0].tabLabel)).toBe('First Steps');
    await pickTab(page, 'Advanced');
    await expect(shownTabButton(page)).toHaveText('Advanced');
    expect(errors).toEqual([]);
});

test('Page navigation buttons in Config keeps the states and tabs under the bar, and is off until ticked', async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 700 });
    const errors = await openNotebook(page, { desc: longStrategy() });
    const scrolledAway = async () => (await rect(nav(page))).bottom <= await barBottom(page);
    await scrollPane(page, 900);
    expect(await scrolledAway()).toBe(true);

    await page.locator('.nb-bar #btn-editor-config').click();
    const tick = page.locator('#editor-config-modal [data-config-key="stickNotebookNav"]');
    await expect(tick).not.toBeChecked();
    await tick.check();
    await page.locator('#editor-config-modal [data-config-close]').click();
    await scrollPane(page, 0);
    await scrollPane(page, 900);
    await expect.poll(async () => Math.abs((await rect(nav(page))).top - await barBottom(page))).toBeLessThan(1);
    // Still the buttons a click lands on.
    const onTop = await page.locator('#nb-tab-nav [data-nb-show-tab="matchups"]').evaluate((b) => {
        const r = b.getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return b.contains(hit);
    });
    expect(onTop).toBe(true);
    await pickTab(page, 'Matchups');
    await expect(page.locator('#tab-matchups')).toBeVisible();

    // Kept on this device.
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('body.notebook-on .nb-cell[data-nb-section]');
    await expect(page.locator('body')).toHaveClass(/\bcfg-stick-page-nav\b/);

    await page.locator('.nb-bar #btn-editor-config').click();
    await tick.uncheck();
    await page.locator('#editor-config-modal [data-config-close]').click();
    await scrollPane(page, 900);
    expect(await scrolledAway()).toBe(true);
    expect(errors).toEqual([]);
});

test('while the side by side is up the tab buttons are above it, and Exit Diff puts them back on the page', async ({ page }) => {
    const errors = await openNotebook(page);
    await useTool(page, 'View Diff');
    const diff = page.locator('#diff-view-container');
    await expect(diff).toBeVisible();
    await expect(nav(page)).toBeVisible();
    expect((await rect(nav(page))).bottom).toBeLessThanOrEqual((await rect(diff)).top);
    await pickTab(page, 'Matchups');
    await expect(diff).toContainText('vs. Somebody');
    await page.locator('#nb-exit-diff').click();
    await expect(diff).toHaveCount(0);
    await expect(page.locator('#standard-preview-container > #nb-page-nav')).toHaveCount(1);
    await expect(page.locator('#tab-matchups')).toBeVisible();
    expect(errors).toEqual([]);
});

test.describe('on a phone', () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

    test('the tabs are one row that scrolls sideways, as a reader\'s, and the tab shown is brought into it', async ({ page }) => {
        const errors = await openNotebook(page);
        const strip = page.locator('#nb-tab-nav');
        expect(await strip.evaluate(el => [getComputedStyle(el).flexWrap, getComputedStyle(el).overflowX, el.scrollWidth > el.clientWidth]))
            .toEqual(['nowrap', 'auto', true]);
        // Picked without the browser scrolling it into view first.
        await page.locator('#nb-tab-nav [data-nb-show-tab="changelog"]').evaluate(b => b.click());
        await expect(page.locator('#tab-changelog')).toBeVisible();
        await expect.poll(() => page.locator('#nb-tab-nav [data-nb-show-tab="changelog"]').evaluate((b) => {
            const s = b.closest('nav').getBoundingClientRect();
            const r = b.getBoundingClientRect();
            return r.left >= s.left - 1 && r.right <= s.right + 1;
        })).toBe(true);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
        expect(errors).toEqual([]);
    });
});

// --- The contents ---

test('the contents list the shown tab\'s headings as a reader\'s page does, and follow an edit, the tab, the state and Undo', async ({ browser }) => {
    const reader = await readerPage(browser);
    const theirs = await reader.locator('#dynamic-toc a').allTextContents();
    await reader.close();

    const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
    const errors = await openNotebook(page);
    await expect(page.locator('.nb-toc .sidebar-master-title')).toHaveText('On this tab');
    await expect(contents(page)).toHaveText(theirs.map(t => t.trim()));
    expect(theirs.map(t => t.trim())).toEqual(['Character Overview', 'A heading', 'General Strategy', 'Extra notes']);

    // A heading taken out by its own tool, which draws nothing again.
    await settled(page);
    await cell(page, 'overview', 1).click();
    await openCell(page).locator('[data-nb-tool="delete"]').click();
    await page.locator('#editor-modal-confirm').click();
    await expect(contents(page)).toHaveText(['Character Overview', 'General Strategy', 'Extra notes']);
    await page.locator('#btn-undo').click();
    await expect(contents(page)).toHaveText(['Character Overview', 'A heading', 'General Strategy', 'Extra notes']);

    // A heading's new words, once it closes.
    await cell(page, 'overview', 1).click();
    await openCell(page).locator('.block-body input[type="text"], .block-body textarea').first().fill('A new heading');
    await openCell(page).locator('[data-nb-tool="done"]').click();
    await expect(contents(page)).toHaveText(['Character Overview', 'A new heading', 'General Strategy', 'Extra notes']);
    await page.locator('#btn-undo').click();
    await expect(contents(page)).toHaveText(['Character Overview', 'A heading', 'General Strategy', 'Extra notes']);

    // Another tab's, and another state's.
    await pickTab(page, 'Matchups');
    await expect(contents(page)).toHaveText(await page.locator('#tab-matchups .card-header-title').allTextContents());
    await pickTab(page, 'Overview');
    await pickState(page, 'Awakened');
    await expect(page.locator('#overview-text-subnode')).toContainText('The awakened overview.');
    // What the page shows, read by the reader's own heading list (page_shell.js).
    const drawn = await page.locator('#tab-overview :is(.section-title, .skill-title, .strategy-title, .card-header-title, .wiki-block-heading)')
        .evaluateAll(els => els.filter(e => e.checkVisibility()).map(e => e.textContent.trim()));
    expect(drawn.length).toBeGreaterThan(0);
    await expect(contents(page)).toHaveText(drawn);
    expect(errors).toEqual([]);
});

test('a click in the contents brings its heading in under the bar, and the address is left alone', async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 700 });
    const errors = await openNotebook(page, { desc: longStrategy() });
    const address = page.url();
    const heading = page.locator('#tab-overview .wiki-block-heading', { hasText: 'Deep heading' });
    expect((await rect(heading)).top).toBeGreaterThan(700);
    await contents(page).getByText('Deep heading', { exact: true }).click();
    await expect.poll(async () => {
        const top = (await rect(heading)).top - await barBottom(page);
        return top >= 0 && top <= 40;
    }).toBe(true);
    expect(page.url()).toBe(address);
    expect(errors).toEqual([]);
});

test('with the tabs kept on screen, the jump lands under them', async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 700 });
    const errors = await openNotebook(page, { desc: longStrategy(), config: { stickNotebookNav: true } });
    const heading = page.locator('#tab-overview .wiki-block-heading', { hasText: 'Deep heading' });
    await contents(page).getByText('Deep heading', { exact: true }).click();
    await expect.poll(async () => {
        const top = (await rect(heading)).top - (await rect(nav(page))).bottom;
        return top >= 0 && top <= 40;
    }).toBe(true);
    expect(errors).toEqual([]);
});

test('a heading in a shut folder or a folded Block is listed, and the jump opens what hides it', async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 700 });
    const errors = await openNotebook(page, { desc: longStrategy('Deep notes') });
    const heading = page.locator('#tab-overview .wiki-block-heading', { hasText: 'Deep heading' });
    const folder = page.locator('#overview-strategy-subnode .nb-folder-toggle');
    await expect(folder).toHaveAttribute('aria-expanded', 'false');
    await expect(heading).toBeHidden();
    await contents(page).getByText('Deep heading', { exact: true }).click();
    await expect(folder).toHaveAttribute('aria-expanded', 'true');
    await expect(heading).toBeVisible();
    await expect.poll(async () => (await rect(heading)).top - await barBottom(page)).toBeGreaterThanOrEqual(0);

    // Folded by its own arrow: shown again by the jump.
    await scrollPane(page, 0);
    const own = cell(page, 'overview', 1);
    await own.hover();
    await own.locator('.nb-fold').click();
    await expect(own).toHaveClass(/\bnb-shut\b/);
    await expect(own.locator('.wiki-block-heading')).toBeHidden();
    await contents(page).getByText('A heading', { exact: true }).click();
    await expect(own).not.toHaveClass(/\bnb-shut\b/);
    await expect(own.locator('.wiki-block-heading')).toBeVisible();
    expect(errors).toEqual([]);
});

test('the contents are left out under 1024px, where a reader\'s are a drawer, and beside the side by side', async ({ page }) => {
    await page.setViewportSize({ width: 900, height: 800 });
    const errors = await openNotebook(page);
    await expect(page.locator('.nb-toc')).toBeHidden();
    await page.setViewportSize({ width: 1400, height: 800 });
    await expect(page.locator('.nb-toc')).toBeVisible();
    await useTool(page, 'View Diff');
    await expect(page.locator('#diff-view-container')).toBeVisible();
    await expect(page.locator('.nb-toc')).toBeHidden();
    expect(errors).toEqual([]);
});

test('the states, the tabs and the contents pass axe', async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
    const errors = await openNotebook(page);
    await pickState(page, 'Awakened');
    await expect(page.locator('#nb-state-edit')).toBeVisible();
    const { violations } = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .include('#nb-page-nav').include('.nb-toc').analyze();
    expect(violations.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).join(', ')}`)).toEqual([]);
    expect(errors).toEqual([]);
});
