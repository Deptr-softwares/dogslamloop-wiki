// The notebook editor's system pages: each section's title is a heading cell that
// opens into today's Title, Width, Alignment and Force New Row, with its tools and
// + Add Section here, and a Tab button beside the tab dropdown opens the tab's
// name, its place, its delete and + Add Tab under the bar. Every change gives the
// page data today's editor gives, and the page is drawn as a reader's page draws
// it. A frozen system page opened as the Playground's draft, so no live content is
// read.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const PAGE = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'notebook-sections-page.json'), 'utf8'));

async function seed(page, notebook = true) {
    await page.addInitScript(({ desc, notebook }) => {
        if (sessionStorage.getItem('nb-seeded')) return;
        sessionStorage.setItem('nb-seeded', '1');
        if (notebook) localStorage.removeItem('dsl_legacy_editor');
        localStorage.setItem('dsl_playground', JSON.stringify({
            timestamp: Date.now(), charId: 'playground', pageType: 'system', tabId: 'overview',
            desc_data: desc, frame_data: { m1s: [], skills: [], specials: [] },
        }));
    }, { desc: PAGE, notebook });
}

async function openNotebook(page) {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await seed(page);
    await page.goto('/edit.html?playground', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('body.notebook-on .nb-cell[data-nb-section]');
    return errors;
}

// Today's editor on the same page, its Workspace drawn.
async function openToday(browser) {
    const page = await browser.newPage();
    await seed(page, false);
    await page.goto('/edit.html?playground', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#interactive-builder .system-section-tab-btn');
    return page;
}
const todayField = (page, label) => page.locator('#interactive-builder .editor-row > div', { has: page.locator('label', { hasText: label }) })
    .locator('input, select').first();
const todayBox = (page, label) => page.locator('#interactive-builder .editor-row > div', { has: page.locator('label', { hasText: label }) });
// The Workspace draws its form again 400ms after the last keystroke.
const settle = (page) => page.waitForTimeout(500);
// The site's dropdown, as a person picks from it.
async function pickIn(scope, text) {
    await scope.locator('.manga-select-trigger').click();
    await scope.locator('.manga-option').getByText(text, { exact: true }).click();
}

const tabs = (page) => page.evaluate(() => window.currentEditorDescData.tabs);
const pageData = (page) => page.evaluate(() => JSON.stringify(window.currentEditorDescData));
const tabPick = (page) => page.locator('#nb-tab + .manga-select-wrapper .manga-select-trigger');
async function showTab(page, label) {
    await tabPick(page).click();
    await page.locator('#nb-tab + .manga-select-wrapper .manga-option').getByText(label, { exact: true }).click();
}
const head = (page, tab, index) => page.locator(`#tab-${tab} [data-nb-entries][data-nb-entry="${index}"]`);
const openHead = (page) => page.locator('.nb-head.nb-open');
const field = (page, key) => openHead(page).locator(`[data-nb-field="${key}"]`);
const panel = (page) => page.locator('.nb-bar-panel');
const tabButton = (page) => page.locator('#nb-tab-edit');

// A tab as a reader reads it: each section's title, width and side, and where a new
// row starts.
function readTab(page, id) {
    return page.evaluate((id) => Array.from(document.querySelectorAll(`#tab-${id} > *`)).map(el => {
        if (el.matches('.flex-row-break')) return 'row';
        if (!el.matches('section.system-content-grid-section')) return null;
        const title = el.querySelector(':scope > h2.section-title');
        const name = title ? Array.from(title.childNodes).filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim() : null;
        return { name, width: el.style.maxWidth, left: el.style.marginLeft, right: el.style.marginRight };
    }).filter(Boolean), id);
}

// --- Drawing ---

test('each tab is drawn as a reader\'s page draws it, each section\'s title a heading cell', async ({ browser }) => {
    const reader = await browser.newPage();
    await reader.route('**/rest/v1/page_data*', route => route.fulfill({
        status: 200, contentType: 'application/json',
        body: JSON.stringify({ page_id: 'fundamentals', page_type: 'system', desc_data: PAGE }),
    }));
    await reader.goto('/systems/fundamentals/index.html', { waitUntil: 'networkidle' });
    await expect(reader.locator('#tab-basics section.system-content-grid-section')).toHaveCount(4);
    const read = {};
    for (const id of ['basics', 'advanced', 'empty']) read[id] = await readTab(reader, id);
    await reader.close();

    const page = await browser.newPage();
    const errors = await openNotebook(page);
    const mine = {};
    for (const id of ['basics', 'advanced', 'empty']) mine[id] = await readTab(page, id);
    expect(mine).toEqual(read);
    // What the fixture asks for: the halves side by side, the older layout centred.
    expect(read.basics).toEqual([
        { name: 'Getting started', width: '100%', left: '', right: 'auto' }, 'row',
        { name: null, width: '100%', left: '', right: 'auto' }, 'row',
        { name: 'Left half', width: '50%', left: '', right: 'auto' },
        { name: 'Right half', width: '50%', left: 'auto', right: '' }, 'row',
    ]);
    expect(read.advanced).toEqual([{ name: 'An older layout', width: '80%', left: 'auto', right: 'auto' }, 'row']);

    await expect(page.locator('#tab-basics .nb-head')).toHaveText([/Getting started/, /Section with no name/, /Left half/, /Right half/]);
    await expect(head(page, 'basics', 0)).toHaveAttribute('tabindex', '0');
    await showTab(page, 'Empty');
    await expect(page.locator('#tab-empty [data-nb-add-entry]')).toHaveText('+ Add Section');
    expect(errors).toEqual([]);
});

// The editor's page holds boxes for a character's tabs (#tab-combos, #tab-matchups),
// and the Writing Guide has tabs with those ids: drawn into the editor's box, a tab was
// not laid out as a system tab is.
test('a tab whose id is one of the editor\'s own boxes is laid out as on the reader\'s page', async ({ page }) => {
    const desc = JSON.parse(JSON.stringify(PAGE));
    desc.tabs[0].tabId = 'combos';
    await page.addInitScript(({ desc }) => {
        if (sessionStorage.getItem('nb-seeded')) return;
        sessionStorage.setItem('nb-seeded', '1');
        localStorage.removeItem('dsl_legacy_editor');
        localStorage.setItem('dsl_playground', JSON.stringify({
            timestamp: Date.now(), charId: 'playground', pageType: 'system', tabId: 'overview',
            desc_data: desc, frame_data: { m1s: [], skills: [], specials: [] },
        }));
    }, { desc });
    await page.goto('/edit.html?playground', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('body.notebook-on .nb-cell[data-nb-section]');
    await expect(page.locator('[id="tab-combos"]')).toHaveCount(1);
    expect(await page.locator('#tab-combos').evaluate(el => getComputedStyle(el).display)).toBe('flex');
    // The two halves share a row.
    const tops = await page.locator('#tab-combos > section.system-content-grid-section').evaluateAll(els => els.slice(2).map(el => Math.round(el.getBoundingClientRect().top)));
    expect(tops[0]).toBe(tops[1]);
});

// --- Sections ---

test('a section opens into today\'s fields, and closing them gives today\'s data and redraws its tab', async ({ browser }) => {
    const today = await openToday(browser);
    await today.locator('#interactive-builder .system-section-tab-btn', { hasText: 'Left half' }).click();
    await todayField(today, 'Section Title').fill('Left third');
    await todayField(today, 'Width').fill('30');
    await settle(today);
    await pickIn(todayBox(today, 'Alignment'), 'Center');
    await settle(today);
    await todayField(today, 'Force New Row').uncheck();
    await settle(today);
    const expected = await pageData(today);
    await today.close();

    const page = await browser.newPage();
    const errors = await openNotebook(page);
    // The older layout shows what the reader draws for it.
    await showTab(page, 'Advanced');
    await head(page, 'advanced', 0).click();
    await expect(field(page, 'sectionTitle')).toHaveValue('An older layout');
    await expect(field(page, 'width')).toHaveValue('80');
    await expect(field(page, 'alignment')).toHaveValue('center');
    await expect(field(page, 'forceBreak')).toBeChecked();
    await openHead(page).locator('[data-nb-tool="done"]').click();
    await expect(page.locator('#btn-undo')).toBeDisabled();

    await showTab(page, 'Basics');
    await head(page, 'basics', 2).click();
    await expect(field(page, 'sectionTitle')).toBeFocused();
    await field(page, 'sectionTitle').fill('Left third');
    await field(page, 'width').fill('30');
    await pickIn(openHead(page).locator('.nb-head-field', { has: page.locator('[data-nb-field="alignment"]') }), 'Center');
    await field(page, 'forceBreak').uncheck();
    await openHead(page).locator('[data-nb-tool="done"]').click();
    await expect(openHead(page)).toHaveCount(0);
    expect(await pageData(page)).toBe(expected);
    // Drawn again: the third, centred, on the row of the section before it.
    expect(await readTab(page, 'basics')).toEqual([
        { name: 'Getting started', width: '100%', left: '', right: 'auto' }, 'row',
        { name: null, width: '100%', left: '', right: 'auto' },
        { name: 'Left third', width: '30%', left: 'auto', right: 'auto' },
        { name: 'Right half', width: '50%', left: 'auto', right: '' }, 'row',
    ]);
    // Its Blocks are still cells of its own list.
    await page.locator('#system-basics-sec-2 .nb-cell').first().click();
    await page.locator('.nb-cell.nb-open textarea').first().fill('Still mine.');
    await page.locator('.nb-cell.nb-open [data-nb-tool="done"]').click();
    expect((await tabs(page))[0].sections[2].blocks[0].content).toEqual(['Still mine.']);

    // The whole change, one step of Undo.
    await page.locator('#btn-undo').click();
    await page.locator('#btn-undo').click();
    expect((await tabs(page))[0].sections[2]).toEqual(PAGE.tabs[0].sections[2]);
    await expect(page.locator('#btn-undo')).toBeDisabled();
    expect(errors).toEqual([]);
});

test('today\'s form shows the layout the page draws, an older layout name and a missing row break too', async ({ browser }) => {
    // Stored without a row break, as 3 live sections are: the page draws none.
    const desc = JSON.parse(JSON.stringify(PAGE));
    delete desc.tabs[0].sections[3].forceBreak;
    const today = await browser.newPage();
    await today.addInitScript(({ desc }) => {
        if (sessionStorage.getItem('nb-seeded')) return;
        sessionStorage.setItem('nb-seeded', '1');
        localStorage.setItem('dsl_playground', JSON.stringify({
            timestamp: Date.now(), charId: 'playground', pageType: 'system', tabId: 'overview',
            desc_data: desc, frame_data: { m1s: [], skills: [], specials: [] },
        }));
    }, { desc });
    await today.goto('/edit.html?playground', { waitUntil: 'domcontentloaded' });
    await today.locator('#interactive-builder .system-section-tab-btn', { hasText: 'Right half' }).click();
    await expect(todayField(today, 'Force New Row')).not.toBeChecked();
    await expect(todayField(today, 'Alignment')).toHaveValue('right');
    await today.locator('#interactive-builder .sub-tab', { hasText: 'Advanced' }).click();
    await expect(todayField(today, 'Width')).toHaveValue('80');
    await expect(todayField(today, 'Alignment')).toHaveValue('center');
    await expect(todayField(today, 'Force New Row')).toBeChecked();
    await today.close();
});

test('+ Add Section here adds today\'s new section after it, and moving and deleting are steps of Undo', async ({ browser }) => {
    const today = await openToday(browser);
    await today.locator('#interactive-builder .sub-tabs-action', { hasText: '+ ADD SECTION' }).click();
    await settle(today);
    const todaysNew = (await tabs(today))[0].sections.at(-1);
    await today.close();

    const page = await browser.newPage();
    const errors = await openNotebook(page);
    const start = await pageData(page);
    await head(page, 'basics', 0).click();
    await page.locator('#tab-basics .nb-add-row [data-nb-add-entry]').click();
    await expect(openHead(page)).toHaveAttribute('data-nb-entry', '1');
    await expect(field(page, 'sectionTitle')).toHaveValue('New Section');
    expect((await tabs(page))[0].sections[1]).toEqual(todaysNew);
    await expect(page.locator('#tab-basics .nb-add-row [data-nb-add-entry]')).toHaveCount(1);

    // Down, then up twice: it is first.
    await openHead(page).locator('[data-nb-tool="down"]').click();
    await expect(openHead(page)).toHaveAttribute('data-nb-entry', '2');
    await expect(openHead(page).locator('[data-nb-tool="down"]')).toBeFocused();
    await openHead(page).locator('[data-nb-tool="up"]').click();
    await openHead(page).locator('[data-nb-tool="up"]').click();
    expect((await tabs(page))[0].sections.map(s => s.sectionTitle)).toEqual(['New Section', 'Getting started', '', 'Left half', 'Right half']);
    await expect(openHead(page)).toHaveAttribute('data-nb-entry', '0');
    // The Blocks moved with their sections.
    await expect(page.locator('#system-basics-sec-1 .nb-cell')).toHaveText('The first steps.');

    await openHead(page).locator('[data-nb-tool="delete"]').click();
    await expect(page.locator('#editor-modal-text')).toContainText('Delete this section and all its blocks?');
    await page.locator('#editor-modal-confirm').click();
    expect((await tabs(page))[0].sections.map(s => s.sectionTitle)).toEqual(['Getting started', '', 'Left half', 'Right half']);

    // Add, down, up, up, delete.
    for (let i = 0; i < 5; i++) await page.locator('#btn-undo').click();
    await expect(page.locator('#btn-undo')).toBeDisabled();
    expect(await pageData(page)).toBe(start);
    await expect(page.locator('#tab-basics .nb-head')).toHaveCount(4);
    expect(errors).toEqual([]);
});

test('an empty tab offers + Add Section, and a submission sends what today\'s editor sends', async ({ page }) => {
    const errors = await openNotebook(page);
    await page.evaluate(() => { window.originalCloudDescData = window.originalCloudMasterDesc = JSON.parse(JSON.stringify(window.currentEditorDescData)); });
    await showTab(page, 'Empty');
    await page.locator('#tab-empty [data-nb-add-entry]').click();
    await expect(openHead(page)).toHaveCount(1);
    await field(page, 'sectionTitle').fill('Now written');
    await page.keyboard.press('Escape');
    await expect(head(page, 'empty', 0)).toBeFocused();
    await expect(head(page, 'empty', 0)).toContainText('Now written');
    expect(await page.evaluate(async () => (await window.collectEditorDeltas()).map(d => `${d.scope} ${d.key}`)))
        .toEqual(['system_section empty::now-written', 'system_tab empty']);
    expect(errors).toEqual([]);
});

// --- Tabs ---

test('Tab… renames the shown tab, and its id follows the name as today\'s editor does', async ({ browser }) => {
    const today = await openToday(browser);
    await todayField(today, 'Tab Name').fill('First Steps');
    await settle(today);
    const expected = await pageData(today);
    await today.close();

    const page = await browser.newPage();
    const errors = await openNotebook(page);
    await tabButton(page).click();
    const name = panel(page).locator('[data-nb-field="tab-name"]');
    await expect(name).toBeFocused();
    await expect(name).toHaveValue('Basics');
    await name.fill('First Steps');
    await expect(tabPick(page)).toHaveText('First Steps');
    await page.keyboard.press('Enter');
    await expect(panel(page)).toHaveCount(0);
    await expect(tabButton(page)).toBeFocused();
    expect(await pageData(page)).toBe(expected);
    // Drawn again under its new id, its sections still cells.
    await expect(page.locator('#tab-first-steps')).toBeVisible();
    await expect(page.locator('#tab-basics')).toHaveCount(0);
    await page.locator('#system-first-steps-sec-0 .nb-cell').first().click();
    await expect(page.locator('.nb-cell.nb-open')).toHaveCount(1);
    await page.locator('.nb-cell.nb-open [data-nb-tool="done"]').click();

    await page.locator('#btn-undo').click();
    await expect(tabPick(page)).toHaveText('Basics');
    await expect(page.locator('#tab-basics')).toBeVisible();
    await expect(page.locator('#btn-undo')).toBeDisabled();
    // The button shuts the row it opened.
    await tabButton(page).click();
    await expect(panel(page)).toHaveCount(1);
    await tabButton(page).click();
    await expect(panel(page)).toHaveCount(0);
    expect(errors).toEqual([]);
});

test('◀ and ▶ move the tab, + Add Tab adds today\'s new tab after it, and delete asks today\'s question', async ({ browser }) => {
    const today = await openToday(browser);
    await today.locator('#interactive-builder .sub-tabs-action', { hasText: '+ ADD TAB' }).click();
    await settle(today);
    const todaysNew = (await tabs(today)).at(-1);
    await today.close();

    const page = await browser.newPage();
    const errors = await openNotebook(page);
    const start = await pageData(page);
    await showTab(page, 'Advanced');
    await tabButton(page).click();
    await panel(page).locator('[data-nb-tool="right"]').click();
    await expect(panel(page).locator('[data-nb-tool="right"]')).toBeDisabled();
    await expect(page.locator('#nb-tab option')).toHaveText(['Basics', 'Empty', 'Advanced']);
    await panel(page).locator('[data-nb-tool="left"]').click();
    await panel(page).locator('[data-nb-tool="left"]').click();
    await expect(panel(page).locator('[data-nb-tool="left"]')).toBeDisabled();
    expect((await tabs(page)).map(t => t.tabId)).toEqual(['advanced', 'basics', 'empty']);
    await expect(page.locator('#tab-advanced')).toBeVisible();
    await expect(head(page, 'advanced', 0)).toContainText('An older layout');

    await panel(page).locator('[data-nb-add-tab]').click();
    const added = (await tabs(page))[1];
    // The same but for its id, which is a random number until it is named.
    expect({ ...added, tabId: 'x' }).toEqual({ ...todaysNew, tabId: 'x' });
    expect(added.tabId).toMatch(/^tab-\d+$/);
    await expect(tabPick(page)).toHaveText('New Tab');
    const name = panel(page).locator('[data-nb-field="tab-name"]');
    await expect(name).toBeFocused();
    await page.keyboard.type('Extra');
    await page.keyboard.press('Enter');
    expect((await tabs(page)).map(t => `${t.tabId} ${t.tabLabel}`)).toEqual(['advanced Advanced', 'extra Extra', 'basics Basics', 'empty Empty']);
    await expect(head(page, 'extra', 0)).toContainText('Introduction');

    await tabButton(page).click();
    await panel(page).locator('[data-nb-tool="delete"]').click();
    await expect(page.locator('#editor-modal-text')).toContainText('Delete this ENTIRE tab and all its sections?');
    await page.locator('#editor-modal-confirm').click();
    await expect(panel(page)).toHaveCount(0);
    await expect(tabPick(page)).toHaveText('Basics');
    await expect(page.locator('#tab-extra')).toHaveCount(0);
    expect((await tabs(page)).map(t => t.tabId)).toEqual(['advanced', 'basics', 'empty']);

    // Back to the start, one step at a time: delete, name, add, three moves.
    for (let i = 0; i < 6; i++) await page.locator('#btn-undo').click();
    await expect(page.locator('#btn-undo')).toBeDisabled();
    expect(await pageData(page)).toBe(start);
    await expect(page.locator('#nb-tab option')).toHaveText(['Basics', 'Advanced', 'Empty']);
    expect(errors).toEqual([]);
});

test('a page with no tabs offers + Add Tab', async ({ page }) => {
    const errors = await openNotebook(page);
    for (const label of ['Basics', 'Advanced', 'Empty']) {
        await expect(tabPick(page)).toHaveText(label);
        await tabButton(page).click();
        await panel(page).locator('[data-nb-tool="delete"]').click();
        await page.locator('#editor-modal-confirm').click();
    }
    expect(await tabs(page)).toEqual([]);
    const add = page.locator('.nb-add-tab-row [data-nb-add-tab]');
    await expect(add).toBeVisible();
    await expect(page.locator('#standard-preview-container > [id^="tab-"]:visible')).toHaveCount(0);
    await add.click();
    await expect(tabPick(page)).toHaveText('New Tab');
    await expect(add).toHaveCount(0);
    await expect(panel(page).locator('[data-nb-field="tab-name"]')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.locator('#standard-preview-container > [id^="tab-"]:visible .nb-head')).toContainText('Introduction');

    await page.locator('#btn-undo').click();
    await expect(page.locator('.nb-add-tab-row [data-nb-add-tab]')).toBeVisible();
    expect(errors).toEqual([]);
});

// --- Phones ---

test.describe('on a phone', () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

    test('a section\'s fields and the tab\'s row fit, and nothing is too small to tap', async ({ page }) => {
        const errors = await openNotebook(page);
        const tooSmall = (scope) => page.evaluate((scope) => Array.from(document.querySelectorAll(`${scope} :is(button, input, [role="combobox"])`))
            .filter(el => el.checkVisibility())
            .map(el => ({ el: el.getAttribute('data-nb-field') || el.getAttribute('data-nb-tool') || el.className || el.tagName, r: el.getBoundingClientRect() }))
            .filter(({ r }) => r.width < 24 || r.height < 24)
            .map(({ el, r }) => `${el} ${Math.round(r.width)}x${Math.round(r.height)}`), scope);
        await head(page, 'basics', 2).tap();
        await expect(openHead(page)).toHaveCount(1);
        expect(await tooSmall('.nb-head.nb-open')).toEqual([]);
        await openHead(page).locator('[data-nb-tool="done"]').tap();
        await tabButton(page).tap();
        await expect(panel(page)).toBeVisible();
        expect(await tooSmall('.nb-bar')).toEqual([]);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
        expect(errors).toEqual([]);
    });
});
