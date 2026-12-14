// The notebook editor's Combo List: each table's name is an entry's heading, and each
// row a cell of its own, which opens with the current editor's row fields under it,
// inside the table, drawn again as it is typed. A frozen page opened as the
// Playground's draft, so no live content is read.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');
const { readerAndMine } = require('./helpers/notebook');

const BASE = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'notebook-entries-page.json'), 'utf8'));
// Three tables, one empty. The first keeps the fixture's table note, which no
// reader's page draws.
const DESC = {
    ...BASE,
    comboList: [
        {
            ...BASE.comboList[0],
            rows: [
                ...BASE.comboList[0].rows,
                { sequence: ['Dash', 'M1'], damage: '22', difficulty: 'Hard', worksOn: 'All', notes: 'Second row' },
                { sequence: ['Uppercut'], damage: '8', difficulty: 'Easy' },
            ],
        },
        { starter: 'Empty One', rows: [] },
        { starter: 'Air Starters', rows: [{ sequence: ['Jump', 'M1'], damage: '12' }] },
    ],
};

async function seed(page, notebook = true) {
    await page.addInitScript(({ desc, notebook }) => {
        if (sessionStorage.getItem('nb-seeded')) return;
        sessionStorage.setItem('nb-seeded', '1');
        if (notebook) localStorage.setItem('dsl_notebook_editor', '1');
        localStorage.setItem('dsl_playground', JSON.stringify({
            timestamp: Date.now(), charId: 'playground', pageType: 'character', tabId: 'overview',
            desc_data: desc, frame_data: { m1s: [], skills: [], specials: [] },
        }));
    }, { desc: DESC, notebook });
}

async function openCombos(page) {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await seed(page);
    await page.goto('/edit.html?playground', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('body.notebook-on .nb-cell[data-nb-section]');
    await page.locator('#nb-tab + .manga-select-wrapper .manga-select-trigger').click();
    await page.locator('#nb-tab + .manga-select-wrapper .manga-option', { hasText: 'Combos' }).first().click();
    await expect(page.locator('#tab-combos')).toBeVisible();
    return errors;
}

const row = (page, table, index) => page.locator(`#tab-combos tr[data-nb-rows="comboList"][data-nb-table="${table}"][data-row="${index}"]`);
const openRow = (page) => page.locator('#tab-combos tr.combo-row.nb-open');
const rowForm = (page) => page.locator('#tab-combos .nb-row-form');
const field = (page, name) => rowForm(page).locator(`[data-combo-field="${name}"]`);
const head = (page, index) => page.locator(`.nb-head[data-nb-entries="comboList"][data-nb-entry="${index}"]:not(.nb-open)`);
const openHead = (page) => page.locator('.nb-head.nb-open');
const tables = (page) => page.evaluate(() => JSON.parse(JSON.stringify(window.currentEditorDescData.comboList)));
const confirmDelete = (page) => page.locator('#editor-modal-confirm').click();

async function clickHead(page, index) {
    await head(page, index).locator('.card-header-title').click();
}

// --- Drawing ---

test('every table draws as the reader draws it, each name a heading and each row a cell', async ({ page }) => {
    const errors = await openCombos(page);
    const marks = await page.evaluate(() => ({
        heads: Array.from(document.querySelectorAll('#tab-combos .combo-list-table .nb-head')).map(h => h.dataset.nbEntry),
        rows: Array.from(document.querySelectorAll('#tab-combos tr.combo-row')).map(r => `${r.dataset.nbTable}/${r.dataset.row}/${r.getAttribute('tabindex')}`),
        adds: Array.from(document.querySelectorAll('#tab-combos .combo-list-table .nb-add-btn')).map(b => b.textContent),
    }));
    expect(marks).toEqual({
        heads: ['0', '1', '2'],
        rows: ['0/0/0', '0/1/0', '0/2/0', '2/0/0'],
        // An empty table takes its first row.
        adds: ['+ Add Row'],
    });
    const { mine, reader } = await readerAndMine(page, 'combos');
    expect(mine).toBe(reader);
    // A table's note is not drawn on a reader's page, so not here either.
    await expect(page.locator('#tab-combos')).not.toContainText('A table note.');
    expect(errors).toEqual([]);
});

test('a row opens with today\'s fields under it, inside the table, and is drawn again as it is typed', async ({ page }) => {
    const errors = await openCombos(page);
    await row(page, 0, 1).click();
    await expect(openRow(page)).toHaveAttribute('data-row', '1');
    // Right under the row, in the same table.
    expect(await openRow(page).evaluate(tr => tr.nextElementSibling && tr.nextElementSibling.classList.contains('nb-row-form'))).toBe(true);
    await expect(field(page, 'sequence')).toHaveValue('Dash\nM1');
    await expect(field(page, 'sequence')).toBeFocused();
    await expect(field(page, 'damage')).toHaveValue('22');
    await expect(field(page, 'difficulty')).toHaveValue('Hard');
    // The table scrolls sideways in its box; the fields keep to what shows.
    const widths = await page.evaluate(() => [
        document.querySelector('.nb-row-fields').getBoundingClientRect().width,
        document.querySelector('.nb-row-form').closest('.combo-table-scroll').clientWidth,
    ]);
    // The box's width, less the table's border.
    expect(widths[0]).toBeLessThanOrEqual(widths[1]);
    expect(widths[0]).toBeGreaterThanOrEqual(widths[1] - 8);

    expect(await openRow(page).evaluate(el => getComputedStyle(el).outlineStyle)).toBe('solid');
    await field(page, 'damage').fill('99');
    await expect(openRow(page).locator('.combo-cell-damage')).toHaveText('99');
    await field(page, 'sequence').fill('Dash\n\nUppercut');
    await expect(openRow(page).locator('.combo-cell-sequence')).toContainText('Uppercut');
    await rowForm(page).locator('[data-nb-tool="done"]').click();
    await expect(rowForm(page)).toHaveCount(0);
    expect((await tables(page))[0].rows[1]).toEqual({ sequence: ['Dash', 'Uppercut'], damage: '99', difficulty: 'Hard', worksOn: 'All', notes: 'Second row' });
    const { mine, reader } = await readerAndMine(page, 'combos');
    expect(mine).toBe(reader);
    expect(errors).toEqual([]);
});

test('a table that fits its box still fits with a row open', async ({ page }) => {
    const errors = await openCombos(page);
    // A box with room to spare, as on a wide screen: the table fills it.
    const box = page.locator('#tab-combos .combo-table-scroll').first();
    await box.evaluate(el => { el.style.width = `${el.scrollWidth + 120}px`; });
    const overflow = () => box.evaluate(el => el.scrollWidth - el.clientWidth);
    expect(await overflow(), 'the table fits its box').toBeLessThanOrEqual(0);
    await row(page, 0, 1).click();
    await expect(rowForm(page)).toHaveCount(1);
    expect(await overflow(), 'and still fits with a row open').toBeLessThanOrEqual(0);
    expect(errors).toEqual([]);
});

test('in a table wider than its box, the open row\'s fields stay in sight as the box scrolls', async ({ page }) => {
    const errors = await openCombos(page);
    // A narrow box, as on a smaller screen: the table scrolls sideways inside it.
    await page.locator('#tab-combos .combo-table-scroll').first().evaluate(el => { el.style.width = '420px'; });
    await row(page, 0, 1).click();
    const at = await page.evaluate(() => {
        const box = document.querySelector('#tab-combos .nb-row-form').closest('.combo-table-scroll');
        box.scrollLeft = box.scrollWidth;
        const fields = document.querySelector('.nb-row-fields').getBoundingClientRect();
        const shown = box.getBoundingClientRect();
        return { wider: box.scrollWidth > box.clientWidth + 50, left: fields.left - shown.left, right: shown.right - fields.right };
    });
    expect(at.wider).toBe(true);
    // Within the table's border of the box's edge.
    expect(Math.abs(at.left)).toBeLessThanOrEqual(3);
    expect(at.right).toBeGreaterThanOrEqual(-3);
    expect(errors).toEqual([]);
});

test('leaving with a row open keeps what was typed', async ({ page }) => {
    await openCombos(page);
    await row(page, 0, 1).click();
    await field(page, 'notes').fill('Typed just before leaving.');
    await page.reload({ waitUntil: 'domcontentloaded' });
    // The page opens again on the tab it was left on, from the draft.
    await page.waitForSelector('body.notebook-on .nb-bar');
    expect(await page.evaluate(() => window.currentEditorDescData.comboList[0].rows[1].notes)).toBe('Typed just before leaving.');
});

test('opened and closed with nothing changed, the data and the page are as they were', async ({ page }) => {
    const errors = await openCombos(page);
    const before = await tables(page);
    await page.evaluate(() => { window.__kept = Array.from(document.querySelectorAll('#tab-combos tr.combo-row')); });
    await row(page, 0, 0).click();
    await page.keyboard.press('Escape');
    await expect(rowForm(page)).toHaveCount(0);
    await expect(row(page, 0, 0)).toBeFocused();
    expect(await row(page, 0, 0).evaluate(el => getComputedStyle(el).outlineStyle)).toBe('dashed');
    await page.keyboard.press('Enter');
    await expect(rowForm(page)).toHaveCount(1);
    await rowForm(page).locator('[data-nb-tool="done"]').click();
    await clickHead(page, 0);
    await expect(openHead(page).locator('input[data-nb-field="starter"]')).toHaveValue('M1 Starters');
    await page.keyboard.press('Escape');

    expect(await tables(page)).toEqual(before);
    expect(await page.evaluate(() => window.__kept.every(el => el.isConnected))).toBe(true);
    await expect(page.locator('#btn-undo')).toBeDisabled();
    const { mine, reader } = await readerAndMine(page, 'combos');
    expect(mine).toBe(reader);
    expect(errors).toEqual([]);
});

test('a table a reader sorted goes back to its saved order when one of its rows opens', async ({ page }) => {
    const errors = await openCombos(page);
    const table = page.locator('#tab-combos .combo-list-table').first();
    // A row open when its table is sorted closes first, with what was typed.
    await row(page, 0, 0).click();
    await field(page, 'notes').fill('Sorted away.');
    await table.locator('th[data-sort-field="damage"]').click();
    await expect(rowForm(page)).toHaveCount(0);
    expect((await tables(page))[0].rows[0].notes).toBe('Sorted away.');
    await expect(page.locator('#btn-undo')).toBeEnabled();
    // Sorted by damage: 8, 10, 22. Each row keeps its saved place, and is a cell.
    await expect(table.locator('tr.combo-row')).toHaveCount(3);
    expect(await table.locator('tr.combo-row').evaluateAll(rows => rows.map(r => `${r.dataset.row}/${r.getAttribute('tabindex')}`)))
        .toEqual(['2/0', '0/0', '1/0']);
    await table.locator('tr.combo-row').first().click();
    await expect(openRow(page)).toHaveAttribute('data-row', '2');
    await expect(field(page, 'sequence')).toHaveValue('Uppercut');
    const now = page.locator('#tab-combos .combo-list-table').first();
    expect(await now.locator('tr.combo-row').evaluateAll(rows => rows.map(r => r.dataset.row))).toEqual(['0', '1', '2']);
    await expect(now.locator('.combo-th-sortable.is-sorted')).toHaveCount(0);
    expect(errors).toEqual([]);
});

test('a column only one row fills shows on every table once that row closes', async ({ page }) => {
    const errors = await openCombos(page);
    const headers = () => page.locator('#tab-combos .combo-list-table').evaluateAll(ts => ts.map(t => Array.from(t.querySelectorAll('th')).map(th => th.textContent.trim()).join(',')));
    expect((await headers()).join('|')).not.toContain('Practicality');
    await row(page, 2, 0).click();
    await field(page, 'practicality').fill('High');
    await rowForm(page).locator('[data-nb-tool="done"]').click();
    const now = await headers();
    expect(now.filter(Boolean).every(h => h.includes('Practicality'))).toBe(true);
    const { mine, reader } = await readerAndMine(page, 'combos');
    expect(mine).toBe(reader);
    expect(errors).toEqual([]);
});

test('a renamed table is drawn again as the reader draws it', async ({ page }) => {
    const errors = await openCombos(page);
    await clickHead(page, 0);
    await openHead(page).locator('input[data-nb-field="starter"]').fill('Renamed Starters');
    await openHead(page).locator('[data-nb-tool="done"]').click();
    await expect(page.locator('#tab-combos .combo-list-table').first().locator('.card-header-title')).toHaveText('Renamed Starters');
    const { mine, reader } = await readerAndMine(page, 'combos');
    expect(mine).toBe(reader);
    // Its rows are cells again.
    await row(page, 0, 0).click();
    await expect(rowForm(page)).toHaveCount(1);
    expect(errors).toEqual([]);
});

// --- The same data as today's editor ---

// Today's list editor in the Playground: its strip of tables, its rows and its row
// dialog, on the same page.
async function todaysTables(page) {
    await seed(page, false);
    await page.goto('/edit.html?playground', { waitUntil: 'domcontentloaded' });
    await page.locator('#edit-nav-combos').click();
    await page.locator('#combos-nav-list').click();
    const panel = page.locator('#combo-rows-panel');
    const dialog = page.locator('#combo-row-modal');
    await panel.locator('[data-table="0"]').click();
    await page.locator('#combo-table-name').fill('Pressure Starters');
    await panel.locator('.combo-row-open[data-row="1"]').click();
    await rowSteps(page, dialog);
    // The preview behind the dialog follows the typing.
    await expect(page.locator('.live-preview-pane #tab-combos .combo-list-table').first().locator('tr.combo-row').nth(1)
        .locator('.combo-cell-damage')).toHaveText('99');
    await page.locator('#combo-row-modal-done').click();
    await panel.locator('.combo-row-up[data-row="1"]').click();
    await panel.locator('#combo-row-add').click();
    await dialog.locator('[data-combo-field="damage"]').fill('5');
    await page.locator('#combo-row-modal-done').click();
    await panel.locator('.combo-row-remove[data-row="0"]').click();
    await confirmDelete(page);
    await panel.locator('#combo-table-add').click();
    await page.locator('#combo-table-name').fill('New Ones');
    await panel.locator('.daw-tab-move-btn[data-reorder-dir="-1"]').click();
    await panel.locator('[data-remove-table="1"]').click();
    await confirmDelete(page);
    await panel.locator('[data-table="1"]').click();
    await panel.locator('#combo-row-add').click();
    await dialog.locator('[data-combo-field="damage"]').fill('1');
    await page.locator('#combo-row-modal-done').click();
    await page.evaluate(() => window.triggerManualSync());
    return tables(page);
}

// The same fields in either editor: it is the same form.
async function rowSteps(page, box) {
    await box.locator('[data-combo-field="damage"]').fill('99');
    await box.locator('select[data-combo-field="difficulty"]').selectOption('Very Hard', { force: true });
    await box.locator('[data-combo-field="practicality"]').fill('High');
    await box.locator('[data-combo-field="sequence"]').fill('Dash\nM1\nUppercut');
    await box.locator('[data-nstyle-add]').click();
    await box.locator('[data-nstyle-label="0"]').fill('PC');
    await box.locator('[data-nstyle-route="0"]').fill('LMB\nLMB');
}

test('editing, moving, adding and deleting rows and tables give the data today\'s editor gives', async ({ browser }) => {
    test.setTimeout(120000);
    const today = await todaysTables(await browser.newPage());
    expect(today.map(t => t.starter)).toEqual(['Pressure Starters', 'New Ones', 'Air Starters']);

    const page = await browser.newPage();
    const errors = await openCombos(page);
    const done = () => rowForm(page).locator('[data-nb-tool="done"]').click();
    await clickHead(page, 0);
    await openHead(page).locator('input[data-nb-field="starter"]').fill('Pressure Starters');
    await openHead(page).locator('[data-nb-tool="done"]').click();
    await row(page, 0, 1).click();
    await rowSteps(page, rowForm(page));
    await done();
    await row(page, 0, 1).click();
    await rowForm(page).locator('[data-nb-tool="up"]').click();
    await expect(openRow(page)).toHaveAttribute('data-row', '0');
    await expect(rowForm(page).locator('[data-nb-tool="up"]')).toBeFocused();
    await done();
    // Today's + ADD ROW adds at the end: here, after the last row.
    await row(page, 0, 2).click();
    await rowForm(page).locator('[data-nb-add-row]').click();
    await expect(openRow(page)).toHaveAttribute('data-row', '3');
    await field(page, 'damage').fill('5');
    await done();
    await row(page, 0, 0).click();
    await rowForm(page).locator('[data-nb-tool="delete"]').click();
    await confirmDelete(page);
    await expect(rowForm(page)).toHaveCount(0);
    // Today's + STARTER adds at the end: here, after the last table.
    await clickHead(page, 2);
    await page.locator('[data-nb-add-entry="comboList"]', { hasText: 'here' }).click();
    await expect(openHead(page).locator('input[data-nb-field="starter"]')).toHaveValue('New Starter');
    await openHead(page).locator('input[data-nb-field="starter"]').fill('New Ones');
    await openHead(page).locator('[data-nb-tool="up"]').click();
    await openHead(page).locator('[data-nb-tool="done"]').click();
    await clickHead(page, 1);
    await openHead(page).locator('[data-nb-tool="delete"]').click();
    await confirmDelete(page);
    await page.locator('[data-nb-add-row][data-nb-table="1"]').click();
    await field(page, 'damage').fill('1');
    await done();

    expect(await tables(page)).toEqual(today);
    const { mine, reader } = await readerAndMine(page, 'combos');
    expect(mine).toBe(reader);
    expect(errors).toEqual([]);
    await page.close();
});

// --- Undo ---

test('Undo gives back the rows and the tables exactly', async ({ page }) => {
    const errors = await openCombos(page);
    const states = [await tables(page)];
    await row(page, 0, 1).click();
    await field(page, 'damage').fill('50');
    await rowForm(page).locator('[data-nb-tool="done"]').click();
    states.push(await tables(page));
    await row(page, 0, 1).click();
    await rowForm(page).locator('[data-nb-tool="down"]').click();
    await expect(openRow(page)).toHaveAttribute('data-row', '2');
    states.push(await tables(page));
    await clickHead(page, 0);
    await openHead(page).locator('input[data-nb-field="starter"]').fill('Renamed');
    await openHead(page).locator('[data-nb-tool="done"]').click();
    states.push(await tables(page));
    expect(new Set(states.map(s => JSON.stringify(s))).size).toBe(4);
    for (let at = 2; at >= 0; at--) {
        await page.locator('#btn-undo').click();
        await expect.poll(() => tables(page)).toEqual(states[at]);
    }
    await expect(page.locator('#btn-undo')).toBeDisabled();
    const { mine, reader } = await readerAndMine(page, 'combos');
    expect(mine).toBe(reader);
    expect(errors).toEqual([]);
});

// --- On a phone ---

test.describe('on a phone', () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

    test('a row opens with a tap, its fields a card under its card, nothing too small or too wide', async ({ page }) => {
        const errors = await openCombos(page);
        await head(page, 0).locator('.nb-entry-fold').tap();
        await row(page, 0, 1).tap();
        await expect(rowForm(page)).toBeVisible();
        const boxes = await page.evaluate(() => {
            const r = document.querySelector('#tab-combos tr.combo-row.nb-open').getBoundingClientRect();
            const f = document.querySelector('#tab-combos .nb-row-form').getBoundingClientRect();
            return { rowBottom: r.bottom, formTop: f.top, rowLeft: r.left, formLeft: f.left, rowWidth: r.width, formWidth: f.width };
        });
        // Close under the row's card, not a card's gap away.
        expect(boxes.formTop - boxes.rowBottom).toBeGreaterThanOrEqual(-1);
        expect(boxes.formTop - boxes.rowBottom).toBeLessThanOrEqual(12);
        expect(Math.round(boxes.formLeft)).toBe(Math.round(boxes.rowLeft));
        // The reader's card is its border and padding wider than the table it sits in.
        expect(Math.abs(boxes.formWidth - boxes.rowWidth)).toBeLessThanOrEqual(12);
        const small = await page.evaluate(() => Array.from(document.querySelectorAll(
            '#tab-combos .nb-row-form :is(button, select, input, textarea, [role="combobox"])'))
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
        await field(page, 'damage').fill('77');
        await rowForm(page).locator('[data-nb-tool="done"]').tap();
        await expect(rowForm(page)).toHaveCount(0);
        expect((await tables(page))[0].rows[1].damage).toBe('77');
        expect(errors).toEqual([]);
    });
});
