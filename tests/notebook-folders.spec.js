// The new editor's folders: a folder's row opens as a Block does, with its name and
// colour in place and drag, up, down, Copy, Ungroup and Done on its top edge, and only
// its arrow folds it. Copy fills the clipboard Blocks are pasted from, and a folder
// pasted where its name is taken gets a name of its own, in both editors (the shared
// pasteCopiedBlocks). A frozen system page opened as the Playground's draft, with
// two folders in its first list, so no live content is read.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const PAGE = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'notebook-system-page.json'), 'utf8'));
const LIST = 'sys-0-0';
const GREEN = '#22c55e';
const para = (content, folder, folderColor) => ({ type: 'paragraph', content, align: 'left', ...(folder ? { folder } : {}), ...(folderColor ? { folderColor } : {}) });
const BLOCKS = [
    para('Loose one.'), para('Alpha one.', 'Alpha'), para('Alpha two.', 'Alpha'), para('Loose two.'),
    para('Beta one.', 'Beta', GREEN), para('Beta two.', 'Beta', GREEN), para('Beta three.', 'Beta', GREEN), para('Loose three.'),
];

async function openNotebook(page) {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const desc = JSON.parse(JSON.stringify(PAGE));
    desc.tabs[0].sections[0].blocks = BLOCKS;
    await page.addInitScript((desc) => {
        if (sessionStorage.getItem('nb-seeded')) return;
        sessionStorage.setItem('nb-seeded', '1');
        localStorage.removeItem('dsl_legacy_editor');
        localStorage.setItem('dsl_playground', JSON.stringify({
            timestamp: Date.now(), charId: 'playground', pageType: 'system', tabId: 'overview',
            desc_data: desc, frame_data: { m1s: [], skills: [], specials: [] },
        }));
    }, desc);
    await page.goto('/edit.html?playground', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('body.notebook-on .nb-cell[data-nb-section]');
    return errors;
}

const blocks = (page) => page.evaluate(() => window.currentEditorDescData.tabs[0].sections[0].blocks);
const words = async (page) => (await blocks(page)).map(b => `${b.content.replace(/\.$/, '')}${b.folder ? ` [${b.folder}]` : ''}`);
const row = (page, name) => page.locator(`.nb-folder[data-nb-folder="${name}"]`);
const openRow = (page) => page.locator('.nb-folder.nb-open');
const cell = (page, index) => page.locator(`.nb-cell[data-nb-section="${LIST}"][data-nb-index="${index}"]`);
const folderTool = (page, name) => openRow(page).locator(`[data-nb-tool="${name}"]`);
const nameField = (page) => openRow(page).locator('[data-nb-field="folder-name"]');

test('a click on a folder\'s row opens it, its arrow alone folds it, and the keys do both', async ({ page }) => {
    const errors = await openNotebook(page);
    await expect(cell(page, 1)).toBeHidden();

    await row(page, 'Alpha').locator('.nb-folder-name').click();
    await expect(openRow(page)).toHaveAttribute('data-nb-folder', 'Alpha');
    await expect(nameField(page)).toBeFocused();
    await expect(nameField(page)).toHaveValue('Alpha');
    expect(await openRow(page).locator('[data-nb-tool]').evaluateAll(els => els.map(e => e.dataset.nbTool))).toEqual(['drag', 'up', 'down', 'copy', 'ungroup', 'done']);
    // Opening it shows nothing it holds; its arrow does.
    await expect(cell(page, 1)).toBeHidden();
    await openRow(page).locator('.nb-folder-toggle').click();
    await expect(cell(page, 1)).toBeVisible();
    await expect(openRow(page).locator('.nb-folder-toggle')).toHaveAttribute('aria-expanded', 'true');
    await folderTool(page, 'done').click();
    await expect(openRow(page)).toHaveCount(0);
    await expect(row(page, 'Alpha')).toBeFocused();
    // Shut, with its arrow, and the row does not open for it.
    await row(page, 'Alpha').locator('.nb-folder-toggle').click();
    await expect(cell(page, 1)).toBeHidden();
    await expect(openRow(page)).toHaveCount(0);

    // Enter opens the focused row and Escape closes it; → shows and ← shuts it.
    await row(page, 'Beta').focus();
    await page.keyboard.press('Enter');
    await expect(openRow(page)).toHaveAttribute('data-nb-folder', 'Beta');
    await page.keyboard.press('Escape');
    await expect(openRow(page)).toHaveCount(0);
    await expect(row(page, 'Beta')).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(cell(page, 4)).toBeVisible();
    await page.keyboard.press('ArrowLeft');
    await expect(cell(page, 4)).toBeHidden();

    // A Block clicked closes the open folder, as another Block would close it.
    await row(page, 'Alpha').click();
    await cell(page, 0).click();
    await expect(openRow(page)).toHaveCount(0);
    await expect(page.locator('.nb-cell.nb-open')).toHaveAttribute('data-nb-index', '0');
    // Nothing changed, so no step of Undo.
    await page.locator('.nb-cell.nb-open [data-nb-tool="done"]').click();
    await expect(page.locator('#btn-undo')).toBeDisabled();
    expect(errors).toEqual([]);
});

test('a new name is written on every Block of the folder, one step of Undo, and a name another folder has is refused', async ({ page }) => {
    const errors = await openNotebook(page);
    await row(page, 'Alpha').locator('.nb-folder-toggle').click();
    await row(page, 'Alpha').click();
    await nameField(page).fill('Corner routes');
    await page.keyboard.press('Enter');
    await expect(openRow(page)).toHaveCount(0);
    expect(await words(page)).toEqual(['Loose one', 'Alpha one [Corner routes]', 'Alpha two [Corner routes]', 'Loose two', 'Beta one [Beta]', 'Beta two [Beta]', 'Beta three [Beta]', 'Loose three']);
    await expect(row(page, 'Corner routes').locator('.nb-folder-name')).toHaveText('Corner routes');
    // Shown before, so shown still.
    await expect(cell(page, 1)).toBeVisible();
    await page.locator('#btn-undo').click();
    expect((await blocks(page)).map(b => b.folder || '')).toEqual(['', 'Alpha', 'Alpha', '', 'Beta', 'Beta', 'Beta', '']);
    await expect(page.locator('#btn-undo')).toBeDisabled();

    await row(page, 'Alpha').click();
    await nameField(page).fill('Beta');
    await page.keyboard.press('Enter');
    await expect(page.locator('#editor-alert-msg')).toContainText('This section already has a folder called "Beta". Pick a different name.');
    await page.locator('#editor-alert-ok').click();
    expect((await blocks(page)).map(b => b.folder || '')).toEqual(['', 'Alpha', 'Alpha', '', 'Beta', 'Beta', 'Beta', '']);
    await expect(page.locator('#btn-undo')).toBeDisabled();
    expect(errors).toEqual([]);
});

test('a folder\'s colour is picked from its swatch, onto every Block of it, and its row draws it', async ({ page }) => {
    const errors = await openNotebook(page);
    const edge = (name) => row(page, name).locator('.nb-folder-bar').evaluate(el => getComputedStyle(el).borderLeftColor);
    const plain = await edge('Alpha');
    await row(page, 'Alpha').click();
    await openRow(page).locator('[data-folder-color]').click();
    const preset = openRow(page).locator('.swatch-popup .color-preset-btn').first();
    const picked = await preset.getAttribute('data-color');
    await preset.click();
    expect((await blocks(page)).slice(1, 3).map(b => b.folderColor)).toEqual([picked, picked]);
    // The colour as the browser draws it, against the same colour drawn by itself.
    const drawn = await page.evaluate((c) => {
        const probe = document.createElement('i');
        probe.style.color = c;
        document.body.appendChild(probe);
        const out = getComputedStyle(probe).color;
        probe.remove();
        return out;
    }, picked);
    await expect.poll(() => edge('Alpha')).toBe(drawn);
    expect(drawn).not.toBe(plain);
    // And its swatch, open still.
    expect(await openRow(page).locator('.nb-folder-swatch').evaluate(el => getComputedStyle(el).backgroundColor)).toBe(drawn);
    await page.locator('#btn-undo').click();
    expect((await blocks(page)).slice(1, 3).map(b => b.folderColor || null)).toEqual([null, null]);

    // NO COLOR takes Beta's away.
    await row(page, 'Beta').click();
    await openRow(page).locator('[data-folder-color]').click();
    await openRow(page).locator('.swatch-popup [data-swatch-none]').click();
    expect((await blocks(page)).slice(4, 7).map(b => b.folderColor || null)).toEqual([null, null, null]);
    expect(errors).toEqual([]);
});

test('up and down move a folder whole, past the Block or the folder next to it', async ({ page }) => {
    const errors = await openNotebook(page);
    await row(page, 'Alpha').click();
    await folderTool(page, 'down').click();
    expect(await words(page)).toEqual(['Loose one', 'Loose two', 'Alpha one [Alpha]', 'Alpha two [Alpha]', 'Beta one [Beta]', 'Beta two [Beta]', 'Beta three [Beta]', 'Loose three']);
    await expect(folderTool(page, 'down')).toBeFocused();
    await folderTool(page, 'down').click();
    expect(await words(page)).toEqual(['Loose one', 'Loose two', 'Beta one [Beta]', 'Beta two [Beta]', 'Beta three [Beta]', 'Alpha one [Alpha]', 'Alpha two [Alpha]', 'Loose three']);
    // Still open, after the folder it went past.
    await expect(openRow(page)).toHaveAttribute('data-nb-folder', 'Alpha');
    await folderTool(page, 'up').click();
    await folderTool(page, 'up').click();
    await folderTool(page, 'up').click();
    expect(await words(page)).toEqual(['Alpha one [Alpha]', 'Alpha two [Alpha]', 'Loose one', 'Loose two', 'Beta one [Beta]', 'Beta two [Beta]', 'Beta three [Beta]', 'Loose three']);
    // At the top, nothing more.
    await folderTool(page, 'up').click();
    expect((await words(page))[0]).toBe('Alpha one [Alpha]');
    // One step of Undo each.
    for (let i = 0; i < 5; i++) await page.locator('#btn-undo').click();
    await expect(page.locator('#btn-undo')).toBeDisabled();
    expect(await blocks(page)).toEqual(BLOCKS);
    expect(errors).toEqual([]);
});

test('a folder dragged by its handle moves with its Blocks, which are out of sight until the drop', async ({ page }) => {
    const errors = await openNotebook(page);
    await row(page, 'Beta').locator('.nb-folder-toggle').click();
    await row(page, 'Beta').click();
    const handle = await folderTool(page, 'drag').boundingBox();
    const target = await cell(page, 0).boundingBox();
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
    await page.mouse.down();
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2 + 12, { steps: 3 });
    await expect(cell(page, 4)).toBeHidden();
    await expect(cell(page, 5)).toBeHidden();
    await expect(cell(page, 6)).toBeHidden();
    await page.mouse.move(target.x + 20, target.y + 4, { steps: 8 });
    await page.mouse.up();
    expect(await words(page)).toEqual(['Beta one [Beta]', 'Beta two [Beta]', 'Beta three [Beta]', 'Loose one', 'Alpha one [Alpha]', 'Alpha two [Alpha]', 'Loose two', 'Loose three']);
    await expect(cell(page, 0)).toBeVisible();
    await expect(openRow(page)).toHaveAttribute('data-nb-folder', 'Beta');

    // Down, below the last Block, read once the list is one line a row.
    await row(page, 'Alpha').click();
    const from = await folderTool(page, 'drag').boundingBox();
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2 + 12, { steps: 3 });
    const last = await cell(page, 7).boundingBox();
    await page.mouse.move(last.x + 20, last.y + last.height - 2, { steps: 8 });
    await page.mouse.up();
    expect(await words(page)).toEqual(['Beta one [Beta]', 'Beta two [Beta]', 'Beta three [Beta]', 'Loose one', 'Loose two', 'Loose three', 'Alpha one [Alpha]', 'Alpha two [Alpha]']);
    expect(errors).toEqual([]);
});

test('Copy, then Paste, bring a folder back as one of its own, with a new name where its name is taken', async ({ page }) => {
    const errors = await openNotebook(page);
    await row(page, 'Alpha').click();
    await folderTool(page, 'copy').click();
    expect(await page.evaluate(() => window.copiedWikiBlocks.map(b => b.content))).toEqual(['Alpha one.', 'Alpha two.']);
    // Nothing on the page changes.
    await expect(page.locator('#btn-undo')).toBeDisabled();
    await cell(page, 7).click();
    await page.locator('.nb-cell.nb-open [data-nb-add]').click();
    await page.getByRole('menuitem', { name: 'Paste 2 Blocks' }).click();
    expect(await words(page)).toEqual(['Loose one', 'Alpha one [Alpha]', 'Alpha two [Alpha]', 'Loose two', 'Beta one [Beta]', 'Beta two [Beta]', 'Beta three [Beta]', 'Loose three', 'Alpha one [Alpha 2]', 'Alpha two [Alpha 2]']);
    await expect(page.locator(`#system-guide-sec-0 .nb-folder`)).toHaveCount(3);
    await expect(row(page, 'Alpha 2').locator('.nb-folder-count')).toHaveText('2 blocks');
    expect(errors).toEqual([]);
});

test('Ungroup keeps the Blocks where they are, with no folder, and Undo brings it back', async ({ page }) => {
    const errors = await openNotebook(page);
    await row(page, 'Beta').click();
    await folderTool(page, 'ungroup').click();
    expect(await words(page)).toEqual(['Loose one', 'Alpha one [Alpha]', 'Alpha two [Alpha]', 'Loose two', 'Beta one', 'Beta two', 'Beta three', 'Loose three']);
    expect((await blocks(page)).slice(4, 7).map(b => b.folderColor || null)).toEqual([null, null, null]);
    await expect(row(page, 'Beta')).toHaveCount(0);
    await expect(cell(page, 4)).toBeVisible();
    await page.locator('#btn-undo').click();
    expect(await blocks(page)).toEqual(BLOCKS);
    await expect(row(page, 'Beta')).toHaveCount(1);
    expect(errors).toEqual([]);
});

test('a pasted folder joins the one it is pasted into, and keeps its name where nothing else has it', async ({ page }) => {
    await openNotebook(page);
    const pasted = await page.evaluate((list) => {
        const copy = (from, to) => { window.copiedWikiBlocks = from; return to; };
        const names = (l) => l.map(b => b.folder || '');
        const into = JSON.parse(JSON.stringify(list));
        copy([{ type: 'paragraph', content: 'In.', folder: 'Alpha' }], into);
        // After Alpha's first Block: inside it.
        window.pasteCopiedBlocks(1, into);
        const elsewhere = [{ type: 'paragraph', content: 'Other list.' }];
        copy(list.slice(1, 3), elsewhere);
        window.pasteCopiedBlocks(0, elsewhere);
        // Two folders of one name already, as an older paste could leave: one pasted into
        // keeps its name, and nothing that was not pasted is renamed.
        const twice = [{ content: 'X1', folder: 'X' }, { content: 'X2', folder: 'X' }, { content: 'Loose' }, { content: 'X3', folder: 'X' }, { content: 'X4', folder: 'X' }]
            .map(b => ({ type: 'paragraph', ...b }));
        copy([{ type: 'paragraph', content: 'In.', folder: 'X' }], twice);
        window.pasteCopiedBlocks(0, twice);
        return { into: names(into), elsewhere: names(elsewhere), twice: names(twice) };
    }, BLOCKS);
    expect(pasted).toEqual({
        into: ['', 'Alpha', 'Alpha', 'Alpha', '', 'Beta', 'Beta', 'Beta', ''],
        elsewhere: ['', 'Alpha', 'Alpha'],
        twice: ['X', 'X', 'X', '', 'X', 'X'],
    });
});
