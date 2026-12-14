// The notebook editor's boxes: the Accordion, the Section Box, the Combo Card and
// the Combo. Each Block inside a box is a cell of its own list, which opens in its
// place inside the box with the tools of any Block. A frozen page opened as the
// Playground's draft, so no live content is read.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');
const { readerAndMine } = require('./helpers/notebook');

const DESC = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'notebook-boxes-page.json'), 'utf8'));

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

async function openNotebook(page, width = 1400) {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.setViewportSize({ width, height: 900 });
    await seed(page);
    await page.goto('/edit.html?playground', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('body.notebook-on .nb-cell[data-nb-section]');
    return errors;
}

async function showTab(page, label) {
    await page.locator('#nb-tab + .manga-select-wrapper .manga-select-trigger').click();
    await page.locator('#nb-tab + .manga-select-wrapper .manga-option', { hasText: label }).first().click();
}

const desc = (page) => page.evaluate(() => JSON.parse(JSON.stringify(window.currentEditorDescData)));
const openCell = (page) => page.locator('.nb-cell.nb-open');
// The cell holding a Block's words, the innermost one.
const cellWith = (page, words) => page.locator('.nb-cell[data-nb-section]', { hasText: words }).filter({ hasNot: page.locator('.nb-cell', { hasText: words }) });
async function done(page) {
    await openCell(page).locator('[data-nb-tool="done"]').first().click();
    await expect(openCell(page)).toHaveCount(0);
}
// Clicks a Block's words, scrolled to mid-screen, clear of the sticky bar.
async function clickWords(page, words) {
    const cell = cellWith(page, words);
    await cell.evaluate(el => el.scrollIntoView({ block: 'center' }));
    await cell.getByText(words, { exact: true }).click();
}

// --- Blocks inside a box ---

test('each Block inside a box is a cell of the list it is in, and the page draws as the reader draws it', async ({ page }) => {
    const errors = await openNotebook(page);
    const keys = (root) => page.locator(`${root} .nb-cell[data-nb-section]`).evaluateAll(cells => cells.map(c => `${c.dataset.nbSection}#${c.dataset.nbIndex}`));
    const overview = await keys('#tab-overview');
    expect(overview).toEqual(expect.arrayContaining([
        'strategy>2>content#0', 'strategy>2>content#1',
        'strategy>3>intro#0', 'strategy>3>sections.0.content#0', 'strategy>3>sections.1.content#0', 'strategy>3>sections.1.content#1',
        'strategy>3>sections.1.content>1>content#0',
    ]));
    // The boxes themselves are cells of General Strategy.
    expect(overview.filter(k => k.startsWith('strategy#'))).toEqual(['strategy#0', 'strategy#1', 'strategy#2', 'strategy#3', 'strategy#4']);
    const start = await readerAndMine(page, 'strategy');
    expect(start.mine).toBe(start.reader);
    // Under the pointer, the Block a click opens is outlined, and not the box too.
    const intro = cellWith(page, 'Two ways to answer a block.');
    await intro.evaluate(el => el.scrollIntoView({ block: 'center' }));
    await intro.hover();
    const outlines = await page.evaluate(() => {
        const inner = Array.from(document.querySelectorAll('.nb-cell')).find(c => c.textContent.trim() === 'Two ways to answer a block.');
        const box = inner.parentElement.closest('.nb-cell');
        return [box, inner].map(c => getComputedStyle(c.firstElementChild).outlineStyle);
    });
    expect(outlines).toEqual(['none', 'dashed']);

    await showTab(page, 'Combos');
    const combos = await keys('#tab-combos');
    expect(combos).toEqual(expect.arrayContaining([
        'comboGroups-0>0>content#0', 'comboGroups-0>0>content#1',
        'comboGroups-0>2>sections.0.content#0', 'comboGroups-0>2>sections.1.content#0',
    ]));
    expect(combos.filter(k => k.startsWith('comboGroups-0>1>'))).toEqual([]);
    const tab = await readerAndMine(page, 'combos');
    expect(tab.mine).toBe(tab.reader);
    expect(errors).toEqual([]);
});

test('a Block inside a box opens alone, in its place inside the box, and closing writes it into that box\'s list', async ({ page }) => {
    const errors = await openNotebook(page);
    await showTab(page, 'Combos');
    const card = page.locator('#tab-combos .nb-cell[data-nb-section="comboGroups-0"][data-nb-index="0"]');

    await clickWords(page, 'Or the Skill 1 whiffs on lighter characters.');
    await expect(openCell(page)).toHaveCount(1);
    // Inside the card, under its title, and the card itself is not open.
    await expect(card).not.toHaveClass(/nb-open/);
    await expect(card.locator('.theorybox-body > .nb-cell.nb-open')).toHaveCount(1);
    const under = await page.evaluate(() => {
        const title = document.querySelector('.nb-cell.nb-open').closest('.theorybox').querySelector('.theorybox-title');
        return title.checkVisibility() && title.getBoundingClientRect().bottom <= document.querySelector('.nb-cell.nb-open').getBoundingClientRect().top;
    });
    expect(under).toBe(true);
    // A Block inside a box has no folder.
    await expect(openCell(page).locator('.nb-folder-pick')).toHaveCount(0);
    const field = openCell(page).locator('#nb-cell-editor textarea[data-field="content-array"]');
    await expect(field).toHaveValue('Or the Skill 1 whiffs on lighter characters.');
    await field.fill('Or it whiffs.');
    await done(page);

    const d = await desc(page);
    expect(d.comboGroups[0].content[0].content[1].content).toEqual(['Or it whiffs.']);
    expect(d.comboGroups[0].content.length).toBe(3);
    await expect(card.locator('.theorybox-body')).toContainText('Or it whiffs.');
    await expect(page.locator('#btn-undo')).toBeEnabled();

    // A multi-section card's second section, reached by its tab as on the page.
    const multi = page.locator('#tab-combos .nb-cell[data-nb-section="comboGroups-0"][data-nb-index="2"]');
    await multi.locator('[data-sbox-tab="1"]').click();
    await expect(multi).not.toHaveClass(/nb-open/);
    await clickWords(page, 'Corner note.');
    await expect(multi.locator('[data-sbox-panel="1"] .theorybox-body > .nb-cell.nb-open')).toHaveCount(1);
    await openCell(page).locator('#nb-cell-editor textarea[data-field="content-array"]').fill('Corner note, edited.');
    await done(page);
    expect((await desc(page)).comboGroups[0].content[2].sections[1].content[0].content).toEqual(['Corner note, edited.']);
    // Still on the section it was edited on.
    await expect(multi.locator('[data-sbox-panel="1"]')).toHaveClass(/is-active/);
    await expect(multi.locator('[data-sbox-panel="1"]')).toContainText('Corner note, edited.');
    expect(errors).toEqual([]);
});

test('a Block in a Section Box\'s introduction, in a section, and in a Combo Card inside a section, each opens and writes there', async ({ page }) => {
    const errors = await openNotebook(page);
    const sbox = page.locator('#tab-overview .nb-cell[data-nb-section="strategy"][data-nb-index="3"]');

    await clickWords(page, 'Two ways to answer a block.');
    await expect(sbox.locator('.sbox-intro > .nb-cell.nb-open')).toHaveCount(1);
    await openCell(page).locator('#nb-cell-editor textarea[data-field="content-array"]').fill('Two answers.');
    await done(page);

    await sbox.locator('[data-sbox-tab="1"]').click();
    await clickWords(page, 'Inside a box inside a box.');
    await expect(sbox.locator('[data-sbox-panel="1"] .theorybox-body > .nb-cell.nb-open')).toHaveCount(1);
    await openCell(page).locator('#nb-cell-editor textarea[data-field="content-array"]').fill('Two boxes deep.');
    await done(page);

    const d = await desc(page);
    expect(d.strategy[3].intro[0].content).toEqual(['Two answers.']);
    expect(d.strategy[3].sections[1].content[1].content[0].content).toEqual(['Two boxes deep.']);
    expect(d.strategy.length).toBe(5);
    await expect(sbox.locator('[data-sbox-panel="1"]')).toHaveClass(/is-active/);
    await expect(sbox).toContainText('Two boxes deep.');
    const { mine, reader } = await readerAndMine(page, 'strategy');
    expect(mine).toBe(reader);
    expect(errors).toEqual([]);
});

test('the tools on a Block inside a box move, copy, add and delete in its own list, and Undo puts it back', async ({ page }) => {
    const errors = await openNotebook(page);
    await showTab(page, 'Combos');
    const words = (d) => d.comboGroups[0].content[0].content.map(b => [].concat(b.content).join(''));

    await clickWords(page, 'Land the third M1 before the dash.');
    await openCell(page).locator('[data-nb-tool="down"]').click();
    expect(words(await desc(page))).toEqual(['Or the Skill 1 whiffs on lighter characters.', 'Land the third M1 before the dash.']);
    await expect(openCell(page)).toHaveAttribute('data-nb-index', '1');

    await openCell(page).locator('[data-nb-tool="copy"]').click();
    expect(words(await desc(page))).toEqual(['Or the Skill 1 whiffs on lighter characters.', 'Land the third M1 before the dash.', 'Land the third M1 before the dash.']);

    await openCell(page).locator('.nb-add-row [data-nb-add]').click();
    await page.locator('.nb-add-menu [data-nb-add-type="heading"]').click();
    const d = await desc(page);
    expect(d.comboGroups[0].content[0].content.map(b => b.type)).toEqual(['paragraph', 'paragraph', 'heading', 'paragraph']);
    expect(d.comboGroups[0].content.length).toBe(3);
    await expect(openCell(page)).toHaveAttribute('data-nb-section', 'comboGroups-0>0>content');
    await expect(openCell(page)).toHaveAttribute('data-nb-index', '2');

    await page.evaluate(() => { window.confirmDelete = async () => true; });
    await openCell(page).locator('[data-nb-tool="delete"]').click();
    expect((await desc(page)).comboGroups[0].content[0].content.map(b => b.type)).toEqual(['paragraph', 'paragraph', 'paragraph']);

    for (let i = 0; i < 4; i++) await page.locator('#btn-undo').click();
    expect(words(await desc(page))).toEqual(['Land the third M1 before the dash.', 'Or the Skill 1 whiffs on lighter characters.']);
    const { mine, reader } = await readerAndMine(page, 'combos');
    expect(mine).toBe(reader);
    expect(errors).toEqual([]);
});

test('copying a box numbers the Blocks inside it, and inside every box after it, by their new places', async ({ page }) => {
    const errors = await openNotebook(page);
    await showTab(page, 'Combos');
    const cards = page.locator('#tab-combos .nb-cell[data-nb-section="comboGroups-0"]');
    await cards.nth(0).locator('.theorybox-title').click();
    await openCell(page).locator('[data-nb-tool="copy"]').click();
    await done(page);
    await expect(cards).toHaveCount(4);
    const keys = await page.locator('#tab-combos .nb-cell[data-nb-section^="comboGroups-0>"]').evaluateAll(cells => cells.map(c => c.dataset.nbSection));
    expect(keys).toEqual([
        'comboGroups-0>0>content', 'comboGroups-0>0>content', 'comboGroups-0>1>content', 'comboGroups-0>1>content',
        'comboGroups-0>3>sections.0.content', 'comboGroups-0>3>sections.1.content',
    ]);
    // A Block of the box that moved opens in that box's list.
    await clickWords(page, 'Midscreen note.');
    await openCell(page).locator('#nb-cell-editor textarea[data-field="content-array"]').fill('Moved and edited.');
    await done(page);
    const d = await desc(page);
    expect(d.comboGroups[0].content[3].sections[0].content[0].content).toEqual(['Moved and edited.']);
    expect(d.comboGroups[0].content[1].content[0].content).toBe('Land the third M1 before the dash.');
    expect(errors).toEqual([]);
});

test('a section whose last Block is deleted has + Add Block inside the box, on the section shown, and the first Block goes there', async ({ page }) => {
    const errors = await openNotebook(page);
    const sbox = page.locator('#tab-overview .nb-cell[data-nb-section="strategy"][data-nb-index="3"]');
    await page.evaluate(() => { window.confirmDelete = async () => true; });
    await sbox.locator('[data-sbox-tab="1"]').click();
    await clickWords(page, 'Waiting beats a mash.');
    await openCell(page).locator('[data-nb-tool="delete"]').click();
    // The Combo Card left in the section, opened by its title and deleted.
    await sbox.locator('[data-sbox-panel="1"] .theorybox-title').click();
    await openCell(page).locator('[data-nb-tool="delete"]').first().click();
    expect((await desc(page)).strategy[3].sections[1].content).toEqual([]);

    // The box is drawn again without them, still on the section it showed.
    await expect(sbox.locator('[data-sbox-panel="1"]')).toHaveClass(/is-active/);
    const add = sbox.locator('[data-sbox-panel="1"] > .nb-add-first [data-nb-add]');
    await expect(add).toBeVisible();
    await add.click();
    await page.locator('.nb-add-menu [data-nb-add-type="paragraph"]').click();
    expect((await desc(page)).strategy[3].sections[1].content.map(b => b.type)).toEqual(['paragraph']);
    await expect(sbox.locator('[data-sbox-panel="1"] > .nb-cell.nb-open')).toHaveCount(1);
    await done(page);
    expect((await desc(page)).strategy[3].sections[0].content.length).toBe(1);
    expect(errors).toEqual([]);
});

test('today\'s editor still marks only the outermost Blocks in its Preview, so clicking inside a box opens the box', async ({ page }) => {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.setViewportSize({ width: 1400, height: 900 });
    await seed(page, false);
    await page.goto('/edit.html?playground', { waitUntil: 'domcontentloaded' });
    const strategy = page.locator('#overview-strategy-subnode');
    await expect(strategy.locator('[data-preview-block]')).toHaveCount(5);
    const inside = await strategy.evaluate(box => box.querySelectorAll(':is(.sbox, .wiki-accordion-body) [data-preview-block]').length);
    expect(inside).toBe(0);
    expect(errors).toEqual([]);
});
