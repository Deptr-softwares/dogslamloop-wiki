// The notebook editor's Gallery: each item's card is the reader's own and a cell,
// which opens in its place into its name and note, with its tools, and is drawn
// again when it closes. A new item comes through today's upload dialog, and items
// can be put in another order, which a submission carries. A frozen page opened as
// the Playground's draft, so no live content is read; uploading is stubbed.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');
const { readerAndMine } = require('./helpers/notebook');

const CHARACTER = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'notebook-character-page.json'), 'utf8'));
const PICTURE = '/medias/portraits/black_death.webp';
const DESC = {
    ...CHARACTER,
    gallery: [
        { name: 'Launcher', src: PICTURE, alt: 'Launcher', note: 'A launcher', tags: [] },
        { name: 'Wave', src: PICTURE, alt: 'Wave', note: '', tags: [] },
        { name: 'Taunt', src: '', alt: 'Taunt', note: 'No file yet', tags: [] },
    ],
};

async function seed(page, desc, notebook = true) {
    await page.addInitScript(({ desc, notebook }) => {
        if (sessionStorage.getItem('nb-seeded')) return;
        sessionStorage.setItem('nb-seeded', '1');
        if (notebook) localStorage.removeItem('dsl_legacy_editor');
        localStorage.setItem('dsl_playground', JSON.stringify({
            timestamp: Date.now(), charId: 'playground', pageType: 'character', tabId: 'overview',
            desc_data: desc, frame_data: { m1s: [], skills: [], specials: [] },
        }));
    }, { desc, notebook });
}

async function openGallery(page, desc = DESC) {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await seed(page, desc);
    await page.goto('/edit.html?playground', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('body.notebook-on .nb-cell[data-nb-section]');
    await page.locator('#nb-tab + .manga-select-wrapper .manga-select-trigger').click();
    await page.locator('#nb-tab + .manga-select-wrapper .manga-option', { hasText: 'Gallery' }).click();
    await expect(page.locator('#tab-gallery')).toBeVisible();
    // Uploading is the network's: the dialog, its checks and the write are real.
    await page.evaluate((src) => { window.uploadWikiMedia = async () => ({ url: src }); }, PICTURE);
    return errors;
}

const item = (page, index) => page.locator(`#tab-gallery .nb-head[data-nb-entries="gallery"][data-nb-entry="${index}"]:not(.nb-open)`);
const openItem = (page) => page.locator('#tab-gallery .nb-head.nb-open');
const gallery = (page) => page.evaluate(() => JSON.parse(JSON.stringify(window.currentEditorDescData.gallery || [])));
const confirmDelete = (page) => page.locator('#editor-modal-confirm').click();
const tool = (page, name) => openItem(page).locator(`[data-nb-tool="${name}"]`);

async function addThroughDialog(page, name) {
    await expect(page.locator('#gallery-item-modal')).toBeVisible();
    await page.setInputFiles('#gallery-item-file', { name: 'added.webp', mimeType: 'image/webp', buffer: Buffer.from('fake') });
    await page.fill('#gallery-item-name', name);
    await page.click('#gallery-item-confirm');
    await expect(page.locator('#gallery-item-modal')).toBeHidden();
}

// --- Drawing ---

test('the Gallery draws as the reader draws it, each item\'s card a cell', async ({ page }) => {
    const errors = await openGallery(page);
    expect(await page.locator('#tab-gallery figure.gallery-card').evaluateAll(cards => cards.map(c => `${c.dataset.nbEntry}/${c.getAttribute('tabindex')}`)))
        .toEqual(['0/0', '1/0', '2/0']);
    await expect(page.locator('#nb-view-only')).toBeHidden();
    const { mine, reader } = await readerAndMine(page, 'gallery');
    expect(mine).toBe(reader);
    expect(errors).toEqual([]);
});

test('an item opens into its name and note in its place, and is drawn again when it closes', async ({ page }) => {
    const errors = await openGallery(page);
    await item(page, 0).click();
    // In the grid, where the card was.
    expect(await openItem(page).evaluate(el => el.parentElement.classList.contains('gallery-grid'))).toBe(true);
    await expect(openItem(page).locator('input[data-nb-field="name"]')).toHaveValue('Launcher');
    await expect(openItem(page).locator('input[data-nb-field="name"]')).toBeFocused();
    await expect(openItem(page).locator('input[data-nb-field="note"]')).toHaveValue('A launcher');
    await openItem(page).locator('input[data-nb-field="name"]').fill('Launcher Plus');
    await openItem(page).locator('input[data-nb-field="note"]').fill('Updated');
    await tool(page, 'done').click();
    await expect(page.locator('#tab-gallery figure.gallery-card').first().locator('.gallery-card-name')).toHaveText('Launcher Plus');
    await expect(page.locator('#tab-gallery figure.gallery-card').first().locator('.gallery-card-note')).toHaveText('Updated');
    expect((await gallery(page))[0]).toEqual({ name: 'Launcher Plus', src: PICTURE, alt: 'Launcher', note: 'Updated', tags: [] });
    const { mine, reader } = await readerAndMine(page, 'gallery');
    expect(mine).toBe(reader);
    // The card drawn again is a cell again.
    await item(page, 0).click();
    await expect(openItem(page)).toHaveCount(1);
    expect(errors).toEqual([]);
});

test('opened and closed with nothing changed, the data and the page are as they were', async ({ page }) => {
    const errors = await openGallery(page);
    const before = await gallery(page);
    await item(page, 2).click();
    await page.keyboard.press('Escape');
    await expect(openItem(page)).toHaveCount(0);
    await expect(item(page, 2)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(openItem(page)).toHaveCount(1);
    await tool(page, 'done').click();
    expect(await gallery(page)).toEqual(before);
    await expect(page.locator('#btn-undo')).toBeDisabled();
    const { mine, reader } = await readerAndMine(page, 'gallery');
    expect(mine).toBe(reader);
    expect(errors).toEqual([]);
});

// --- The same data as today's editor ---

async function todaysGallery(browser) {
    const page = await browser.newPage();
    await seed(page, DESC, false);
    await page.goto('/edit.html?playground', { waitUntil: 'domcontentloaded' });
    await page.locator('#edit-nav-gallery').click();
    await page.evaluate((src) => { window.uploadWikiMedia = async () => ({ url: src }); }, PICTURE);
    const rows = page.locator('#char-gallery-bin-list .gallery-bin-row');
    await rows.nth(0).locator('.gallery-bin-name').fill('Launcher Plus');
    await rows.nth(0).locator('.gallery-bin-note').fill('Updated');
    await rows.nth(1).locator('.gallery-bin-remove').click();
    await confirmDelete(page);
    await page.locator('#char-gallery-add').click();
    await addThroughDialog(page, 'Added');
    const items = await gallery(page);
    await page.close();
    return items;
}

test('renaming, a note, deleting and adding give the data today\'s editor gives', async ({ browser }) => {
    test.setTimeout(90000);
    const today = await todaysGallery(browser);
    expect(today.map(i => i.name)).toEqual(['Launcher Plus', 'Taunt', 'Added']);

    const page = await browser.newPage();
    const errors = await openGallery(page);
    await item(page, 0).click();
    await openItem(page).locator('input[data-nb-field="name"]').fill('Launcher Plus');
    await openItem(page).locator('input[data-nb-field="note"]').fill('Updated');
    await tool(page, 'done').click();
    await item(page, 1).click();
    await tool(page, 'delete').click();
    await expect(page.locator('#editor-modal-text')).toContainText(`Remove "Wave" from this character's gallery?`);
    await confirmDelete(page);
    await expect(page.locator('#tab-gallery figure.gallery-card')).toHaveCount(2);
    // Today's + ADD MEDIA adds at the end: here, after the last item.
    await item(page, 1).click();
    await openItem(page).locator('[data-nb-add-entry="gallery"]').click();
    await addThroughDialog(page, 'Added');
    await expect(openItem(page)).toHaveAttribute('data-nb-entry', '2');
    await expect(openItem(page).locator('input[data-nb-field="name"]')).toHaveValue('Added');
    await tool(page, 'done').click();

    expect(await gallery(page)).toEqual(today);
    const { mine, reader } = await readerAndMine(page, 'gallery');
    expect(mine).toBe(reader);
    expect(errors).toEqual([]);
    await page.close();
});

test('+ Add Media here puts the new item right after the open one', async ({ page }) => {
    const errors = await openGallery(page);
    await item(page, 0).click();
    await openItem(page).locator('[data-nb-add-entry="gallery"]').click();
    await addThroughDialog(page, 'Between');
    await expect(openItem(page)).toHaveAttribute('data-nb-entry', '1');
    expect((await gallery(page)).map(i => i.name)).toEqual(['Launcher', 'Between', 'Wave', 'Taunt']);
    expect(errors).toEqual([]);
});

test('the grid always ends with + Add Media, which adds the new item last', async ({ page }) => {
    const errors = await openGallery(page);
    // With nothing open: the most basic thing to do is never behind an item.
    await expect(openItem(page)).toHaveCount(0);
    const tile = page.locator('#tab-gallery .gallery-grid > :last-child');
    await expect(tile).toHaveClass('nb-add-tile');
    await expect(tile).toBeVisible();
    await tile.locator('[data-nb-add-entry="gallery"]').click();
    await addThroughDialog(page, 'Last');
    expect((await gallery(page)).map(i => i.name)).toEqual(['Launcher', 'Wave', 'Taunt', 'Last']);
    await expect(page.locator('#tab-gallery .gallery-grid > :last-child')).toHaveClass('nb-add-tile');
    // Items opened and closed, changed or not, and the tab shown again: still one.
    await item(page, 0).click();
    await openItem(page).locator('[data-nb-tool="done"]').click();
    await item(page, 1).click();
    await openItem(page).locator('[data-nb-field="note"]').fill('A new note');
    await openItem(page).locator('[data-nb-tool="done"]').click();
    await page.locator('#nb-tab + .manga-select-wrapper .manga-select-trigger').click();
    await page.locator('#nb-tab + .manga-select-wrapper .manga-option', { hasText: 'Overview' }).click();
    await page.locator('#nb-tab + .manga-select-wrapper .manga-select-trigger').click();
    await page.locator('#nb-tab + .manga-select-wrapper .manga-option', { hasText: 'Gallery' }).click();
    await expect(page.locator('#tab-gallery .nb-add-tile')).toHaveCount(1);
    expect(errors).toEqual([]);
});

test('a name already in the gallery is refused, as today', async ({ page }) => {
    const errors = await openGallery(page);
    await item(page, 2).click();
    await openItem(page).locator('[data-nb-add-entry="gallery"]').click();
    await page.setInputFiles('#gallery-item-file', { name: 'wave.webp', mimeType: 'image/webp', buffer: Buffer.from('fake') });
    await page.fill('#gallery-item-name', 'wave');
    await page.click('#gallery-item-confirm');
    await expect(page.locator('#gallery-item-status')).toContainText('already in this gallery');
    await page.click('#gallery-item-cancel');
    expect((await gallery(page)).length).toBe(3);
    expect(errors).toEqual([]);
});

// --- Order ---

test('up, down and drag put an item in another place, and a submission carries the order', async ({ page }) => {
    const errors = await openGallery(page);
    // The page as it was opened, which Submit compares against (the Playground's own
    // is its blank page).
    await page.evaluate(() => { window.originalCloudDescData = window.originalCloudMasterDesc = JSON.parse(JSON.stringify(window.currentEditorDescData)); });
    await item(page, 0).click();
    await tool(page, 'down').click();
    await expect(openItem(page)).toHaveAttribute('data-nb-entry', '1');
    await expect(tool(page, 'down')).toBeFocused();
    expect((await gallery(page)).map(i => i.name)).toEqual(['Wave', 'Launcher', 'Taunt']);
    await tool(page, 'up').click();
    expect((await gallery(page)).map(i => i.name)).toEqual(['Launcher', 'Wave', 'Taunt']);

    // Dragged onto the left half of the last card: before it.
    const handle = await tool(page, 'drag').boundingBox();
    const last = await item(page, 2).boundingBox();
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
    await page.mouse.down();
    await page.mouse.move(last.x + last.width / 4, last.y + last.height / 2, { steps: 8 });
    await expect(item(page, 2)).toHaveClass(/nb-drop-before/);
    expect(await item(page, 2).evaluate(el => getComputedStyle(el).boxShadow)).toContain('inset');
    await page.mouse.up();
    expect((await gallery(page)).map(i => i.name)).toEqual(['Wave', 'Launcher', 'Taunt']);
    await expect(openItem(page)).toHaveAttribute('data-nb-entry', '1');
    await expect(page.locator('#tab-gallery .nb-drop-before, #tab-gallery .nb-drop-after')).toHaveCount(0);
    // Dropped where it already is: nothing moves, and no mark is left behind.
    const again = await tool(page, 'drag').boundingBox();
    const next = await item(page, 2).boundingBox();
    await page.mouse.move(again.x + again.width / 2, again.y + again.height / 2);
    await page.mouse.down();
    await page.mouse.move(next.x + next.width / 4, next.y + next.height / 2, { steps: 8 });
    await expect(item(page, 2)).toHaveClass(/nb-drop-before/);
    await page.mouse.up();
    expect((await gallery(page)).map(i => i.name)).toEqual(['Wave', 'Launcher', 'Taunt']);
    await expect(page.locator('#tab-gallery .nb-drop-before, #tab-gallery .nb-drop-after')).toHaveCount(0);
    await tool(page, 'done').click();

    // What Submit sends, against the page as it was loaded.
    const order = await page.evaluate(async () => (await window.collectEditorDeltas())
        .filter(d => d.scope === 'order' && d.key === 'desc.gallery').map(d => d.payload));
    expect(order).toEqual([['Wave', 'Launcher', 'Taunt']]);
    const { mine, reader } = await readerAndMine(page, 'gallery');
    expect(mine).toBe(reader);
    expect(errors).toEqual([]);
});

test('an empty Gallery takes its first item where the reader says there is none', async ({ page }) => {
    const errors = await openGallery(page, { ...CHARACTER, gallery: [] });
    const add = page.locator('#tab-gallery > .empty-tab-msg + .nb-add-row [data-nb-add-entry="gallery"]');
    await expect(add).toHaveText('+ Add Media');
    await add.click();
    await addThroughDialog(page, 'First');
    await expect(openItem(page).locator('input[data-nb-field="name"]')).toHaveValue('First');
    await tool(page, 'done').click();
    expect((await gallery(page)).map(i => i.name)).toEqual(['First']);
    const { mine, reader } = await readerAndMine(page, 'gallery');
    expect(mine).toBe(reader);
    expect(errors).toEqual([]);
});

test('a clip\'s card drawn again plays, as the reader\'s does', async ({ page }) => {
    // No such file: what counts is that the clip is given its source once on screen.
    const errors = await openGallery(page, { ...CHARACTER, gallery: [{ name: 'Clip', src: '/medias/videos/not-here.webm', alt: 'Clip', note: '', tags: [] }] });
    await expect(page.locator('#tab-gallery video[data-lazy-src]')).toHaveCount(0);
    await item(page, 0).click();
    await openItem(page).locator('input[data-nb-field="note"]').fill('Drawn again');
    await tool(page, 'done').click();
    await expect(page.locator('#tab-gallery .gallery-card-note')).toHaveText('Drawn again');
    await expect(page.locator('#tab-gallery video[data-lazy-src]')).toHaveCount(0);
    expect(errors).toEqual([]);
});

// --- Undo ---

test('Undo gives back the Gallery exactly', async ({ page }) => {
    const errors = await openGallery(page);
    const states = [await gallery(page)];
    await item(page, 1).click();
    await openItem(page).locator('input[data-nb-field="note"]').fill('Hello');
    await tool(page, 'done').click();
    states.push(await gallery(page));
    await item(page, 1).click();
    await tool(page, 'up').click();
    states.push(await gallery(page));
    await tool(page, 'delete').click();
    await confirmDelete(page);
    await expect(openItem(page)).toHaveCount(0);
    states.push(await gallery(page));
    expect(new Set(states.map(s => JSON.stringify(s))).size).toBe(4);
    for (let at = 2; at >= 0; at--) {
        await page.locator('#btn-undo').click();
        await expect.poll(() => gallery(page)).toEqual(states[at]);
    }
    await expect(page.locator('#btn-undo')).toBeDisabled();
    const { mine, reader } = await readerAndMine(page, 'gallery');
    expect(mine).toBe(reader);
    expect(errors).toEqual([]);
});

// --- On a phone ---

test.describe('on a phone', () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

    test('an item opens with a tap, nothing is too small or too wide, and Done draws it', async ({ page }) => {
        const errors = await openGallery(page);
        await item(page, 0).tap();
        await expect(openItem(page)).toBeVisible();
        const small = await page.evaluate(() => Array.from(document.querySelectorAll(
            '#tab-gallery .nb-head.nb-open :is(button, select, input, textarea, [role="combobox"])'))
            .filter(el => el.checkVisibility())
            .map(el => ({ el: el.className || el.tagName, r: el.getBoundingClientRect() }))
            .filter(({ r }) => r.width < 24 || r.height < 24)
            .map(({ el, r }) => `${el} ${Math.round(r.width)}x${Math.round(r.height)}`));
        expect(small).toEqual([]);
        const wide = await page.evaluate(() => {
            const pane = document.querySelector('.live-preview-pane');
            return { page: document.documentElement.scrollWidth - window.innerWidth, pane: pane.scrollWidth - pane.clientWidth };
        });
        expect(wide).toEqual({ page: 0, pane: 0 });
        await openItem(page).locator('input[data-nb-field="note"]').fill('Tapped');
        await tool(page, 'done').tap();
        await expect(page.locator('#tab-gallery figure.gallery-card').first().locator('.gallery-card-note')).toHaveText('Tapped');
        expect(errors).toEqual([]);
    });
});

test('View Diff draws the Gallery on both sides', async ({ page }) => {
    // The Gallery was drawn once per page, so View Diff showed it blank on both sides.
    // The Playground has no live page, so the left side is an empty Gallery.
    await openGallery(page);
    await page.locator('#nb-tool-menu + .manga-select-wrapper .manga-select-trigger').click();
    await page.locator('#nb-tool-menu + .manga-select-wrapper .manga-option').getByText('View Diff', { exact: true }).click();

    await expect(page.locator('.sbs-col-right .gallery-card-name')).toHaveText(['Launcher', 'Wave', 'Taunt'], { timeout: 15000 });
    await expect(page.locator('.sbs-col-left')).toContainText('No media has been added for this character yet.');
});
