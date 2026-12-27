// The notebook editor's tool and gallery pages. A tool page's intro and notes are
// Block lists of cells, and the tool is a cell of its own that opens into today's
// Tool Setup fields. A gallery page's items are cells that open into their name and
// note, with moving, adding and deleting, and a submission carries their order. The
// pages are frozen fixtures opened as the Playground's draft, so no live content is
// read; the reader's tool page is served the same data.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const PAGES = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'notebook-tool-gallery-pages.json'), 'utf8'));

async function seed(page, type, notebook = true) {
    await page.addInitScript(({ desc, type, notebook }) => {
        if (sessionStorage.getItem('nb-seeded')) return;
        sessionStorage.setItem('nb-seeded', '1');
        if (notebook) localStorage.removeItem('dsl_legacy_editor');
        localStorage.setItem('dsl_playground', JSON.stringify({
            timestamp: Date.now(), charId: 'playground', pageType: type, tabId: 'overview',
            desc_data: desc, frame_data: { m1s: [], skills: [], specials: [] },
        }));
    }, { desc: PAGES[type], type, notebook });
}

async function openNotebook(page, type, ready) {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await seed(page, type);
    await page.goto('/edit.html?playground', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector(`body.notebook-on ${ready}`);
    return errors;
}
const openTool = (page) => openNotebook(page, 'tool', '#tool-intro .nb-cell[data-nb-section]');
const openGallery = (page) => openNotebook(page, 'gallery', '#gallery-grid .nb-head');

// Today's editor on the same page.
async function openToday(browser, type) {
    const page = await browser.newPage();
    await seed(page, type, false);
    await page.goto('/edit.html?playground', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector(type === 'tool' ? '#tool-launch-label' : '.gallery-bin-row');
    return page;
}

const desc = (page) => page.evaluate(() => JSON.stringify(window.currentEditorDescData));
const cell = (page, section, index) => page.locator(`.nb-cell[data-nb-section="${section}"][data-nb-index="${index}"]`);
const openCell = (page) => page.locator('.nb-cell.nb-open');
const item = (page, index) => page.locator(`#gallery-grid [data-nb-entries="items"][data-nb-entry="${index}"]`);
const openHead = (page) => page.locator('.nb-head.nb-open');
const names = (page) => page.evaluate(() => window.currentEditorDescData.items.map(i => i.name));
const sent = (page) => page.evaluate(async () => (await window.collectEditorDeltas()).map(d => `${d.scope} ${d.key}`));

// --- A tool page ---

test('a tool page is drawn as the reader draws it, its prose a list of cells and the tool a cell', async ({ browser }) => {
    const reader = await browser.newPage();
    await reader.route('**/rest/v1/page_data*', route => route.fulfill({
        status: 200, contentType: 'application/json', body: JSON.stringify({ desc_data: PAGES.tool }),
    }));
    await reader.goto('/tools/skill-builder-id-reader/index.html', { waitUntil: 'networkidle' });
    const readTool = (p) => p.evaluate(() => ({
        intro: Array.from(document.querySelectorAll('#tool-intro p')).map(el => el.textContent.trim()),
        notes: document.querySelectorAll('#tool-notes p').length,
        launch: Array.from(document.querySelectorAll('#tool-mount a.tool-launch-btn')).map(a => [a.textContent.trim(), a.getAttribute('href')]),
        frames: document.querySelectorAll('#tool-mount iframe').length,
    }));
    const read = await readTool(reader);
    await reader.close();
    expect(read.intro).toEqual(["Paste a skill's ID to read it.", 'One ID at a time.']);

    const page = await browser.newPage();
    const errors = await openTool(page);
    expect(await readTool(page)).toEqual(read);
    await expect(page.locator('#tool-intro .nb-cell')).toHaveCount(2);
    // The empty notes take a first Block where the reader draws them.
    await expect(page.locator('#tool-notes .nb-add-first')).toHaveCount(1);
    await expect(page.locator('#tool-mount')).toHaveAttribute('data-nb-form', 'tool');
    // No states or tabs of its own: one page, with no navigation above it.
    await expect(page.locator('#nb-page-nav, #nb-state-bar, #nb-tab-edit')).toHaveCount(0);
    // Its contents list is the reader's "On this page".
    await expect(page.locator('.nb-toc .sidebar-master-title')).toHaveText('On this page');
    expect(errors).toEqual([]);
});

test('the intro and notes are edited in place, each change a step of Undo and its own delta', async ({ page }) => {
    const errors = await openTool(page);
    const start = await desc(page);
    await page.evaluate(() => { window.originalCloudDescData = window.originalCloudMasterDesc = JSON.parse(JSON.stringify(window.currentEditorDescData)); });
    await cell(page, 'intro', 1).click();
    await openCell(page).locator('textarea').first().fill('Two IDs at a time.');
    await openCell(page).locator('[data-nb-tool="done"]').click();
    await expect(cell(page, 'intro', 1)).toHaveText('Two IDs at a time.');

    await page.locator('#tool-notes [data-nb-add]').click();
    await page.locator('.nb-add-menu [data-nb-add-type="paragraph"]').click();
    await openCell(page).locator('textarea').first().fill('Read the result aloud.');
    await openCell(page).locator('[data-nb-tool="done"]').click();
    await expect(cell(page, 'notes', 0)).toHaveText('Read the result aloud.');
    expect(await sent(page)).toEqual(['intro full', 'notes full']);

    // The last Block gone, the notes are empty again, with their + Add Block.
    await cell(page, 'notes', 0).click();
    await openCell(page).locator('[data-nb-tool="delete"]').click();
    await page.locator('#editor-modal-confirm').click();
    await expect(page.locator('#tool-notes .nb-cell')).toHaveCount(0);
    await expect(page.locator('#tool-notes')).not.toContainText('Read the result aloud.');
    await expect(page.locator('#tool-notes .nb-add-first')).toHaveCount(1);

    // Intro, a new Block, its words, its delete.
    for (let i = 0; i < 4; i++) await page.locator('#btn-undo').click();
    await expect(page.locator('#btn-undo')).toBeDisabled();
    expect(await desc(page)).toBe(start);
    await expect(page.locator('#tool-notes .nb-add-first')).toHaveCount(1);
    expect(errors).toEqual([]);
});

test('the tool opens into today\'s Tool Setup fields, and Done draws it again with today\'s data', async ({ browser }) => {
    const today = await openToday(browser, 'tool');
    await today.locator('#tool-launch-label').fill('Read a skill');
    await today.locator('#tool-height').fill('800');
    const expected = await desc(today);
    await today.close();

    const page = await browser.newPage();
    const errors = await openTool(page);
    await page.evaluate(() => { window.originalCloudDescData = window.originalCloudMasterDesc = JSON.parse(JSON.stringify(window.currentEditorDescData)); });
    await page.locator('#tool-mount .tool-launch-btn').click();
    const form = page.locator('.nb-form.nb-open[data-nb-form="tool"]');
    await expect(form.locator('#tool-url')).toHaveValue('https://example.com/reader');
    await expect(form.locator('#tool-url')).toBeFocused();
    await expect(form.locator('#tool-embed')).not.toBeChecked();
    await form.locator('#tool-launch-label').fill('Read a skill');
    await form.locator('#tool-height').fill('800');
    await form.locator('[data-nb-tool="done"]').click();
    await expect(form).toHaveCount(0);
    await expect(page.locator('#tool-mount .tool-launch-btn')).toHaveText('Read a skill');
    await expect(page.locator('#tool-mount')).toHaveAttribute('data-nb-form', 'tool');
    expect(await desc(page)).toBe(expected);
    expect(await sent(page)).toEqual(['tool_config full']);

    await page.locator('#btn-undo').click();
    await expect(page.locator('#tool-mount .tool-launch-btn')).toHaveText('Open the reader');
    await expect(page.locator('#btn-undo')).toBeDisabled();
    expect(errors).toEqual([]);
});

// --- A gallery page ---

test('a gallery page\'s items are cells, drawn as the reader\'s grid, its search left out', async ({ page }) => {
    const errors = await openGallery(page);
    await expect(page.locator('#gallery-grid .gallery-card-name')).toHaveText(['Wave', 'Sit', 'Salute']);
    await expect(page.locator('#gallery-grid .gallery-card-note')).toHaveText(['A friendly wave', 'Hand to the brow']);
    await expect(item(page, 0)).toHaveAttribute('tabindex', '0');
    // The reader's page, not today's preview of it: its intro, and its search, which is
    // there and left out.
    await expect(page.locator('#gallery-intro')).toHaveText('Every emote, by name.');
    await expect(page.locator('#gallery-search')).toHaveCount(1);
    await expect(page.locator('#gallery-search')).toBeHidden();
    await expect(page.locator('#gallery-count')).toHaveText('3 total');
    // One page, with no navigation above it, and no contents: a reader's has none.
    await expect(page.locator('#nb-page-nav, .nb-toc')).toHaveCount(0);

    await item(page, 1).click();
    await expect(openHead(page).locator('[data-nb-field="name"]')).toHaveValue('Sit');
    await openHead(page).locator('[data-nb-field="note"]').fill('Seated');
    await page.keyboard.press('Escape');
    await expect(item(page, 1)).toBeFocused();
    await expect(item(page, 1).locator('.gallery-card-note')).toHaveText('Seated');
    expect(errors).toEqual([]);
});

test('a gallery page\'s grid always ends with + Add Item, which adds the new item last', async ({ page }) => {
    const errors = await openGallery(page);
    await page.evaluate(() => { window.uploadWikiMedia = async () => ({ url: '/medias/portraits/vessel.webp' }); });
    const tile = page.locator('#gallery-grid > :last-child');
    await expect(tile).toHaveClass('nb-add-tile');
    await expect(tile).toBeVisible();
    await tile.locator('[data-nb-add-entry="items"]').click();
    await expect(page.locator('#gallery-item-modal')).toBeVisible();
    await page.setInputFiles('#gallery-item-file', { name: 'bow.webp', mimeType: 'image/webp', buffer: Buffer.from('fake') });
    await page.fill('#gallery-item-name', 'Bow');
    await page.click('#gallery-item-confirm');
    await expect(page.locator('#gallery-item-modal')).toBeHidden();
    expect(await names(page)).toEqual(['Wave', 'Sit', 'Salute', 'Bow']);
    await expect(page.locator('#gallery-grid > :last-child')).toHaveClass('nb-add-tile');
    expect(errors).toEqual([]);
});

test('items move, are added after one and deleted, and a submission carries their order', async ({ page }) => {
    const errors = await openGallery(page);
    const start = await desc(page);
    await page.evaluate(() => {
        window.originalCloudDescData = window.originalCloudMasterDesc = JSON.parse(JSON.stringify(window.currentEditorDescData));
        window.uploadWikiMedia = async () => ({ url: '/medias/portraits/vessel.webp' });
    });

    // Salute to the front.
    await item(page, 2).click();
    await openHead(page).locator('[data-nb-tool="up"]').click();
    await openHead(page).locator('[data-nb-tool="up"]').click();
    expect(await names(page)).toEqual(['Salute', 'Wave', 'Sit']);

    // A new item after Wave, through today's dialog.
    await item(page, 1).click();
    await openHead(page).locator('[data-nb-add-entry="items"]').click();
    await page.setInputFiles('#gallery-item-file', { name: 'bow.webp', mimeType: 'image/webp', buffer: Buffer.from('fake') });
    await page.fill('#gallery-item-name', 'Bow');
    await page.click('#gallery-item-confirm');
    await expect(page.locator('#gallery-item-modal')).toBeHidden();
    expect(await names(page)).toEqual(['Salute', 'Wave', 'Bow', 'Sit']);
    await expect(openHead(page)).toHaveAttribute('data-nb-entry', '2');

    // Sit goes, with today's question.
    await page.keyboard.press('Escape');
    await item(page, 3).click();
    await openHead(page).locator('[data-nb-tool="delete"]').click();
    await expect(page.locator('#editor-modal-text')).toContainText('Remove "Sit" from the gallery?');
    await page.locator('#editor-modal-confirm').click();
    await expect(page.locator('#gallery-grid .gallery-card-name')).toHaveText(['Salute', 'Wave', 'Bow']);
    // Drawn again, the intro is the reader's, with no cells: it is not edited here.
    await expect(page.locator('#gallery-intro')).toHaveText('Every emote, by name.');
    await expect(page.locator('#gallery-intro .nb-cell')).toHaveCount(0);

    // What approval makes of the submission is the page in the editor.
    const applied = await page.evaluate(async () => {
        let d = JSON.parse(JSON.stringify(window.originalCloudDescData));
        const deltas = await window.collectEditorDeltas();
        deltas.forEach(x => { d = window.applyDeltaToData(d, {}, x.scope, x.key, x.payload).newDesc; });
        return { scopes: deltas.map(x => `${x.scope} ${x.key}`), names: d.items.map(i => i.name) };
    });
    expect(applied.names).toEqual(['Salute', 'Wave', 'Bow']);
    expect(applied.scopes).toEqual(['gallery_item Bow', 'gallery_item Sit', 'order desc.items']);

    // Up, up, add, delete.
    for (let i = 0; i < 4; i++) await page.locator('#btn-undo').click();
    await expect(page.locator('#btn-undo')).toBeDisabled();
    expect(await desc(page)).toBe(start);
    await expect(page.locator('#gallery-grid .gallery-card-name')).toHaveText(['Wave', 'Sit', 'Salute']);
    expect(errors).toEqual([]);
});

// The Tier List, which stays in the current editor: tests/notebook-edit-page.spec.js.

// --- Phones ---

test.describe('on a phone', () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

    test('an item\'s fields and the tool\'s fit, and nothing is too small to tap', async ({ browser }) => {
        const tooSmall = (p, scope) => p.evaluate((scope) => Array.from(document.querySelectorAll(`${scope} :is(button, input, [role="combobox"])`))
            .filter(el => el.checkVisibility())
            .map(el => ({ el: el.id || el.getAttribute('data-nb-field') || el.getAttribute('data-nb-tool') || el.className, r: el.getBoundingClientRect() }))
            .filter(({ r }) => r.width < 24 || r.height < 24)
            .map(({ el, r }) => `${el} ${Math.round(r.width)}x${Math.round(r.height)}`), scope);
        const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
        const gallery = await context.newPage();
        const errors = await openGallery(gallery);
        await item(gallery, 0).tap();
        await expect(openHead(gallery)).toHaveCount(1);
        expect(await tooSmall(gallery, '.nb-head.nb-open')).toEqual([]);
        expect(await gallery.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
        await gallery.close();

        const tool = await context.newPage();
        errors.push(...await openTool(tool));
        await tool.locator('#tool-mount .tool-launch-btn').tap();
        await expect(tool.locator('.nb-form.nb-open')).toHaveCount(1);
        expect(await tooSmall(tool, '.nb-form.nb-open')).toEqual([]);
        expect(await tool.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
        await context.close();
        expect(errors).toEqual([]);
    });
});

test('a gallery page item\'s tags are ticked in its form, drawn on its card, sent, and undone', async ({ page }) => {
    const errors = await openGallery(page);
    await item(page, 1).click();
    await expect(openHead(page).locator('.nb-head-tag')).toHaveText(
        ['Stationary', 'Traversal', 'Solo', 'Duo', 'Group', 'Interactive', 'Limited', 'Unobtainable']);
    await openHead(page).getByLabel('Group').check();
    await openHead(page).getByLabel('Stationary').check();
    await page.keyboard.press('Escape');

    expect(await page.evaluate(() => window.currentEditorDescData.items[1].tags)).toEqual(['Stationary', 'Group']);
    await expect(page.locator('#gallery-grid .gallery-card').nth(1).locator('.gallery-card-tag')).toHaveText(['Stationary', 'Group']);
    expect(await sent(page)).toContain('gallery_item Sit');

    await page.locator('#btn-undo').click();
    await expect(page.locator('#gallery-grid .gallery-card').nth(1).locator('.gallery-card-tag')).toHaveCount(0);
    expect(await page.evaluate(() => window.currentEditorDescData.items[1].tags || [])).toEqual([]);
    expect(errors).toEqual([]);
});
