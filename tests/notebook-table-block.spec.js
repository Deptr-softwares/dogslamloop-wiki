// A Table Block open in the new editor: each cell a field in the page's own type,
// at the size the reader's table draws it, that wraps and grows, so no cell's text
// is cut; the columns share the width; a cell still holds one line, so Enter adds
// no break and a pasted one becomes a space; and the picked cell's row and column
// still show. Today's editor keeps its one-line cells. The page is frozen, as the
// Playground's draft, so no live content is read.
const { test, expect } = require('@playwright/test');

const LONG = 'Cancel the third M1 into a forward dash, then hold block until the opponent commits to a swing';
const ADDRESS = 'https://example.com/a-very-long-address-with-no-spaces-in-it/that-should-break-to-fit-its-column';
const TABLE = {
    type: 'table',
    headers: ['Tech', 'Inputs', 'Notes', 'Source'],
    rows: [
        ['Dash cancel', 'M1 M1 M1 > Dash', LONG, ADDRESS],
        ['4', LONG, LONG, LONG],
        [LONG, 'Q', LONG, 'Short'],
        ['Block turn', LONG, 'x', ADDRESS],
        // Past the height today's fields stop at.
        [LONG, LONG, LONG, Array(7).fill(LONG).join(' ')],
        ['Last', '1', LONG, 'End'],
    ],
};

async function openTablePage(page, width = 1400) {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/edit.html?playground', { waitUntil: 'domcontentloaded' });
    await page.evaluate((TABLE) => {
        sessionStorage.setItem('nb-seeded', '1');
        localStorage.setItem('dsl_notebook_editor', '1');
        const blocks = [{ type: 'paragraph', content: 'A note above the table.', align: 'left' }, TABLE];
        localStorage.setItem('dsl_playground', JSON.stringify({
            timestamp: Date.now(), charId: 'playground', pageType: 'system', tabId: 'overview', frame_data: {},
            desc_data: { tabs: [{ tabId: 'overview', tabLabel: 'Overview', sections: [{ sectionTitle: 'All', layout: 'full', blocks }] }] },
        }));
    }, TABLE);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('body.notebook-on .nb-cell[data-nb-section]');
    return errors;
}

const tableCell = (page) => page.locator('.nb-cell[data-nb-section="sys-0-0"][data-nb-index="1"]');
const field = (page, row, col) => tableCell(page).locator(`textarea.table-cell-input[data-row="${row}"][data-col="${col}"]`);
// The open Block's own copy, which the page takes back when it closes.
const saved = (page) => page.evaluate(() => window.getActiveBlocks()[0]);

async function openTable(page) {
    const c = tableCell(page);
    await c.scrollIntoViewIfNeeded();
    await c.locator('.wiki-table-wrapper tbody td').nth(1).click();
    await expect(c).toHaveClass(/nb-open/);
}

test('an open table\'s cells wrap in the page\'s own type, none is cut, and the columns share the width', async ({ page }) => {
    const errors = await openTablePage(page);
    const reader = await tableCell(page).locator('.wiki-table-wrapper td').first()
        .evaluate(td => ({ family: getComputedStyle(td).fontFamily, size: getComputedStyle(td).fontSize }));
    await openTable(page);

    const drawn = await tableCell(page).evaluate((c) => {
        const fields = Array.from(c.querySelectorAll('.block-table :is(.table-cell-input, .table-header-input)'));
        const columns = Array.from(c.querySelectorAll('.block-table tr:first-child > td')).map(td => td.getBoundingClientRect().width);
        return {
            tags: [...new Set(fields.map(f => f.tagName))],
            count: fields.length,
            // A cut field says how: its text's width and height against its own.
            cut: fields.filter(f => f.scrollHeight > f.clientHeight + 1 || f.scrollWidth > f.clientWidth + 1).map(f => `${f.value.slice(0, 20)} (${f.scrollWidth}/${f.clientWidth} wide, ${f.scrollHeight}/${f.clientHeight} tall)`),
            families: [...new Set(fields.map(f => getComputedStyle(f).fontFamily))],
            sizes: [...new Set(fields.map(f => getComputedStyle(f).fontSize))],
            // A field that sizes itself has no grip to drag.
            resize: [...new Set(fields.map(f => getComputedStyle(f).resize))],
            columns,
            tableRight: c.querySelector('.block-table').getBoundingClientRect().right,
            wrapperRight: c.querySelector('.block-table-wrapper').getBoundingClientRect().right,
            // Each row's tallest field reaches its foot, and every field starts at its top.
            rows: Array.from(c.querySelectorAll('.block-table tr')).map(tr => {
                const row = tr.getBoundingClientRect();
                const own = Array.from(tr.querySelectorAll('textarea')).map(f => f.getBoundingClientRect());
                return { gap: Math.round(row.bottom - Math.max(...own.map(r => r.bottom))), drop: Math.round(Math.max(...own.map(r => r.top)) - row.top) };
            }),
            // One word is one line; the long text is several.
            short: (() => { const f = c.querySelector('[data-row="1"][data-col="0"]'); return f.clientHeight / parseFloat(getComputedStyle(f).lineHeight); })(),
            long: (() => { const f = c.querySelector('[data-row="1"][data-col="1"]'); return f.clientHeight / parseFloat(getComputedStyle(f).lineHeight); })(),
        };
    });
    expect(drawn.tags).toEqual(['TEXTAREA']);
    expect(drawn.count).toBe(4 + 6 * 4);
    expect(drawn.cut).toEqual([]);
    expect(drawn.families).toEqual([reader.family]);
    expect(drawn.sizes).toEqual([reader.size]);
    expect(drawn.resize).toEqual(['none']);
    expect(drawn.short).toBeLessThan(2);
    expect(drawn.long).toBeGreaterThan(2);
    // No column wider for its text, and the table inside its box: an address breaks.
    expect(Math.max(...drawn.columns) - Math.min(...drawn.columns)).toBeLessThan(1.5);
    expect(drawn.tableRight).toBeLessThanOrEqual(drawn.wrapperRight + 0.5);
    // Only the cell's own line between them.
    drawn.rows.forEach(r => { expect(r.gap).toBeLessThanOrEqual(2); expect(r.drop).toBeLessThanOrEqual(1); });

    // Typed text grows its cell, and reaches the data.
    const one = field(page, 5, 1);
    const before = await one.evaluate(f => f.clientHeight);
    await one.click();
    await page.keyboard.press('End');
    await page.keyboard.type(` ${LONG}`);
    await expect.poll(() => one.evaluate(f => f.clientHeight)).toBeGreaterThan(before);
    expect((await saved(page)).rows[5][1]).toBe(`1 ${LONG}`);
    expect(errors).toEqual([]);
});

test('on a phone an open table keeps inside its box, and no cell is cut', async ({ page }) => {
    const errors = await openTablePage(page, 390);
    await openTable(page);
    const drawn = await tableCell(page).evaluate((c) => {
        const fields = Array.from(c.querySelectorAll('.block-table :is(.table-cell-input, .table-header-input)'));
        return {
            cut: fields.filter(f => f.scrollHeight > f.clientHeight + 1 || f.scrollWidth > f.clientWidth + 1).map(f => `${f.value.slice(0, 20)} (${f.scrollWidth}/${f.clientWidth} wide, ${f.scrollHeight}/${f.clientHeight} tall)`),
            tableRight: c.querySelector('.block-table').getBoundingClientRect().right,
            wrapperRight: c.querySelector('.block-table-wrapper').getBoundingClientRect().right,
        };
    });
    expect(drawn.cut).toEqual([]);
    expect(drawn.tableRight).toBeLessThanOrEqual(drawn.wrapperRight + 0.5);
    expect(errors).toEqual([]);
});

test('a cell holds one line: Enter adds no break, and a pasted one becomes a space', async ({ page }) => {
    const errors = await openTablePage(page);
    await openTable(page);

    const one = field(page, 0, 0);
    await one.click();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('x');
    await expect(one).toHaveValue('Dash cancelx');

    const head = tableCell(page).locator('textarea.table-header-input[data-col="2"]');
    await head.click();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await expect(head).toHaveValue('Notes');

    await one.click();
    await page.keyboard.press('Home');
    await page.keyboard.insertText('first\nsecond\n');
    await expect(one).toHaveValue('first second Dash cancelx');
    // The caret stays where the paste ended.
    await page.keyboard.type('|');
    await expect(one).toHaveValue('first second |Dash cancelx');

    await tableCell(page).locator('.nb-done').click();
    const block = await page.evaluate(() => window.currentEditorDescData.tabs[0].sections[0].blocks[1]);
    expect(block.rows[0][0]).toBe('first second |Dash cancelx');
    expect(block.headers[2]).toBe('Notes');
    expect(errors).toEqual([]);
});

test('in an open table a picked cell still marks its row and column for -Row and -Col', async ({ page }) => {
    const errors = await openTablePage(page);
    await openTable(page);
    await field(page, 2, 1).click();
    const c = tableCell(page);
    await expect(c.locator('.btn-table-del-row')).toHaveText('⊟ -Row 3');
    await expect(c.locator('.btn-table-del-col')).toHaveText('⊟ -Col 2');
    const picked = await c.evaluate(el => Array.from(el.querySelectorAll('.block-table td.table-picked'))
        .map(td => { const f = td.querySelector('textarea'); return f.dataset.row === undefined ? `h${f.dataset.col}` : `${f.dataset.row},${f.dataset.col}`; }));
    expect(picked.sort()).toEqual(['0,1', '1,1', '2,0', '2,1', '2,2', '2,3', '3,1', '4,1', '5,1', 'h1'].sort());

    await c.locator('.btn-table-del-row').click();
    await page.locator('#editor-modal-confirm, .site-dialog [data-dialog-confirm]').first().click();
    await expect.poll(async () => (await saved(page)).rows.length).toBe(5);
    expect((await saved(page)).rows[2][0]).toBe('Block turn');
    expect(errors).toEqual([]);
});

test('today\'s editor keeps a table\'s one-line cells', async ({ page }) => {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.setViewportSize({ width: 1400, height: 900 });
    await page.goto('/edit.html?playground', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof window.initStrategyBlockBuilder === 'function' && !!document.getElementById('strategy-block-target'));
    await page.evaluate(t => window.initStrategyBlockBuilder('strategy-block-target', [t]), TABLE);
    const card = page.locator('#block-list .block-card').filter({ has: page.locator('.block-table') });
    await expect(card).toHaveCount(1);
    await expect(card.locator('input[type="text"]:is(.table-cell-input, .table-header-input)')).toHaveCount(28);
    await expect(card.locator('textarea')).toHaveCount(0);
    expect(errors).toEqual([]);
});
