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

// --- A box opened on itself: the Combo ---

const comboCell = (page) => page.locator('#tab-overview .nb-cell[data-nb-section="strategy"][data-nb-index="1"]');
const steps = (page) => openCell(page).locator('.combo-block > .combo-container > .nb-step');
// An element's background once its colour has finished fading in (a chip's transition).
async function settled(el) {
    await expect.poll(() => el.evaluate(x => x.getAnimations().length)).toBe(0);
    return el.evaluate(x => getComputedStyle(x).backgroundColor);
}
const stepValues = (page) => steps(page).evaluateAll(fields => fields.map(f => f.value));

test('a Combo opens on itself: each step, the damage and the note typed over where the page draws them, its type and alignment with its tools', async ({ page }) => {
    const errors = await openNotebook(page);
    const cell = comboCell(page);
    await cell.evaluate(el => el.scrollIntoView({ block: 'center' }));
    const closed = await cell.evaluate((el) => {
        const r = (x) => x.getBoundingClientRect();
        return { box: r(el.querySelector('.combo-block')), chip: r(el.querySelector('.combo-node')) };
    });
    // A click on the third step opens the Combo on that step.
    await cell.locator('.combo-node').nth(2).click();
    await expect(cell).toHaveClass(/nb-open/);
    await expect(cell.locator('.nb-cell-editor')).toHaveCount(0);
    expect(await stepValues(page)).toEqual(['M1', 'M1', 'M1', 'Dash', 'Skill 1']);
    await expect(steps(page).nth(2)).toBeFocused();
    await expect(cell.locator('.combo-block > .combo-container > .combo-sep')).toHaveCount(4);
    await expect(cell.locator('.combo-block input.combo-damage')).toHaveValue('40 DMG');
    await expect(cell.locator('.combo-block .combo-note-row > input.combo-note')).toHaveValue('Corner Only');
    await expect(cell.locator('.nb-tools .nb-type-pick')).toHaveValue('combo');
    await expect(cell.locator('.nb-tools [data-nb-align="left"]')).toHaveAttribute('aria-pressed', 'true');

    // In the page's place, in the chips' own look, no taller than the page drew it.
    const now = await cell.evaluate((el) => {
        const r = (x) => x.getBoundingClientRect();
        const step = el.querySelector('.nb-step');
        return { box: r(el.querySelector('.combo-block')), chip: r(step), font: getComputedStyle(step).fontFamily, upper: getComputedStyle(step).textTransform, cut: Array.from(el.querySelectorAll('.nb-step, .nb-box-field')).filter(f => f.scrollWidth > f.clientWidth + 1).length };
    });
    expect(Math.abs((now.chip.left - now.box.left) - (closed.chip.left - closed.box.left))).toBeLessThanOrEqual(1);
    expect(Math.abs((now.chip.top - now.box.top) - (closed.chip.top - closed.box.top))).toBeLessThanOrEqual(3);
    expect(now.box.height).toBeLessThanOrEqual(closed.box.height + 8);
    expect(now.upper).toBe('uppercase');
    // A step under the pointer stays a field to type in, not a lit chip.
    await steps(page).nth(1).hover();
    expect(await settled(steps(page).nth(1))).toBe('rgba(0, 0, 0, 0)');
    expect(now.cut).toBe(0);
    // Measured: today's form opened the same Combo 294px tall.
    expect(await openCell(page).evaluate(el => el.getBoundingClientRect().height)).toBeLessThan(294);

    await steps(page).nth(4).fill('Skill 1 Hold');
    await steps(page).nth(4).press('End');
    await steps(page).nth(4).press('Enter');
    await expect(steps(page).nth(5)).toBeFocused();
    await page.keyboard.type('Ult');
    await cell.locator('input.combo-damage').fill('44 DMG');
    await cell.locator('input.combo-note').fill('Midscreen');
    await done(page);

    const d = await desc(page);
    expect(d.strategy[1]).toEqual(expect.objectContaining({ sequence: ['M1', 'M1', 'M1', 'Dash', 'Skill 1 Hold', 'Ult'], damage: '44 DMG', note: 'Midscreen' }));
    await expect(cell.locator('.combo-node')).toHaveText(['M1', 'M1', 'M1', 'Dash', 'Skill 1 Hold', 'Ult']);
    // One step of Undo for the whole open Combo.
    await page.locator('#btn-undo').click();
    expect((await desc(page)).strategy[1]).toEqual(DESC.strategy[1]);
    const { mine, reader } = await readerAndMine(page, 'strategy');
    expect(mine).toBe(reader);
    expect(errors).toEqual([]);
});

test('in the Classic look too, each step is as wide as its text and stays a field under the pointer', async ({ page }) => {
    const errors = await openNotebook(page);
    await page.evaluate(() => document.documentElement.classList.add('look-classic'));
    const cell = comboCell(page);
    await cell.evaluate(el => el.scrollIntoView({ block: 'center' }));
    // Classic draws a step in a proportional face, in capitals, and tints it under the pointer.
    await cell.locator('.combo-node').nth(1).hover();
    expect(await settled(cell.locator('.combo-node').nth(1))).not.toBe('rgba(0, 0, 0, 0)');
    await cell.locator('.combo-damage').click();
    const cut = await openCell(page).evaluate(el => Array.from(el.querySelectorAll('.nb-step, .nb-box-field')).filter(f => f.scrollWidth > f.clientWidth + 1).map(f => f.value));
    expect(cut).toEqual([]);
    await steps(page).nth(1).hover();
    expect(await settled(steps(page).nth(1))).toBe('rgba(0, 0, 0, 0)');
    expect(errors).toEqual([]);
});

test('a route\'s steps: Backspace in an empty step takes it out, + adds one, pasted lines are a step each, and a comma or ">" stays inside its step', async ({ page }) => {
    const errors = await openNotebook(page);
    const cell = comboCell(page);
    await cell.evaluate(el => el.scrollIntoView({ block: 'center' }));
    await cell.locator('.combo-damage').click();
    await expect(cell.locator('input.combo-damage')).toBeFocused();

    await steps(page).nth(3).fill('');
    await steps(page).nth(3).press('Backspace');
    expect(await stepValues(page)).toEqual(['M1', 'M1', 'M1', 'Skill 1']);
    await expect(steps(page).nth(2)).toBeFocused();
    // The first step, emptied, goes too, and the next takes the focus.
    await steps(page).nth(0).fill('');
    await steps(page).nth(0).press('Backspace');
    expect(await stepValues(page)).toEqual(['M1', 'M1', 'Skill 1']);
    await expect(steps(page).nth(0)).toBeFocused();

    await cell.locator('.nb-step-add').click();
    await expect(steps(page)).toHaveCount(4);
    await expect(steps(page).nth(3)).toBeFocused();
    await page.evaluate(() => {
        const field = document.activeElement;
        const data = new DataTransfer();
        data.setData('text', 'Garuda rebound, hold variant\nDash > M1\n\n Ult ');
        field.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    });
    expect(await stepValues(page)).toEqual(['M1', 'M1', 'Skill 1', 'Garuda rebound, hold variant', 'Dash > M1', 'Ult']);
    await expect(steps(page).nth(5)).toBeFocused();
    // The last step left empty is not a step.
    await steps(page).nth(5).press('Enter');
    await done(page);
    expect((await desc(page)).strategy[1].sequence).toEqual(['M1', 'M1', 'Skill 1', 'Garuda rebound, hold variant', 'Dash > M1', 'Ult']);
    await expect(cell.locator('.combo-node')).toHaveCount(6);
    expect(errors).toEqual([]);
});

// The same edits to the Combo in today's Block form and on the open Combo.
const COMBO_EDITS = { route: ['M1', 'M1', 'Skill 2', 'Ult'], damage: '44 DMG', note: 'Midscreen', author: 'Writer Two', align: 'center', style: { label: 'Keyboard', route: ['1', '2', 'R'] } };

test('the open Combo writes what today\'s Block form writes for the same edits, notation style included', async ({ browser }) => {
    test.setTimeout(90000);
    const today = await browser.newPage();
    await today.setViewportSize({ width: 1400, height: 900 });
    await seed(today, false);
    await today.goto('/edit.html?playground', { waitUntil: 'domcontentloaded' });
    await today.click('#overview-nav-strategy');
    const card = today.locator('#block-list > .block-card[data-index="1"]');
    await card.locator('[data-field="combo-sequence"]').fill(COMBO_EDITS.route.join(', '));
    await card.locator('[data-field="damage"]').fill(COMBO_EDITS.damage);
    await card.locator('[data-field="note"]').fill(COMBO_EDITS.note);
    await card.locator('[data-field="author"]').fill(COMBO_EDITS.author);
    await card.locator(`.align-btn[data-val="${COMBO_EDITS.align}"]`).click();
    await today.locator('#block-list > .block-card[data-index="1"] [data-nstyle-add]').click();
    await today.locator('#block-list > .block-card[data-index="1"] [data-nstyle-label="0"]').fill(COMBO_EDITS.style.label);
    await today.locator('#block-list > .block-card[data-index="1"] [data-nstyle-route="0"]').fill(COMBO_EDITS.style.route.join(', '));
    await today.evaluate(() => window.triggerManualSync());
    const expected = (await desc(today)).strategy[1];
    await today.close();
    expect(expected.notations).toEqual([{ label: 'Keyboard', sequence: ['1', '2', 'R'] }]);

    const page = await browser.newPage();
    const errors = await openNotebook(page);
    const cell = comboCell(page);
    await cell.evaluate(el => el.scrollIntoView({ block: 'center' }));
    await cell.locator('.combo-damage').click();
    await steps(page).nth(2).fill('Skill 2');
    await steps(page).nth(3).fill('Ult');
    await steps(page).nth(4).fill('');
    await steps(page).nth(4).press('Backspace');
    await cell.locator('input.combo-damage').fill(COMBO_EDITS.damage);
    await cell.locator('input.combo-note').fill(COMBO_EDITS.note);
    await cell.locator('.nb-box-author').fill(COMBO_EDITS.author);
    await cell.locator(`[data-nb-align="${COMBO_EDITS.align}"]`).click();
    await expect(cell.locator(`[data-nb-align="${COMBO_EDITS.align}"]`)).toBeFocused();
    await expect(cell.locator('.combo-block > .combo-container')).toHaveCSS('justify-content', 'center');
    await cell.locator('[data-nstyle-add]').click();
    await expect(cell.locator('[data-nstyle-label="0"]')).toBeFocused();
    await page.keyboard.type(COMBO_EDITS.style.label);
    const styleSteps = cell.locator('[data-nstyle-row="0"] .nb-step');
    await styleSteps.first().click();
    await page.keyboard.type('1');
    await page.keyboard.press('Enter');
    await page.keyboard.type('2');
    await page.keyboard.press('Enter');
    await page.keyboard.type('R');
    await done(page);
    expect((await desc(page)).strategy[1]).toEqual(expected);
    // The page draws the style: its route switches between the two.
    await expect(cell.locator('.combo-has-notations')).toHaveCount(1);

    // Taking the only style out leaves the Combo with none, as today's form does.
    await page.evaluate(() => { window.confirmDelete = async () => true; });
    await cell.locator('.combo-damage').click();
    await cell.locator('[data-nstyle-remove="0"]').click();
    await expect(cell.locator('[data-nstyle-add]')).toBeFocused();
    await done(page);
    expect('notations' in (await desc(page)).strategy[1]).toBe(false);
    expect(errors).toEqual([]);
    await page.close();
});

test('a Combo\'s type dropdown makes it another Block, as the Block editor does, and a Block made a Combo there opens on itself', async ({ page }) => {
    const errors = await openNotebook(page);
    await clickWords(page, 'Before the boxes.');
    // The Block editor's own type dropdown, on an open paragraph.
    const pick = openCell(page).locator('.block-type-row .manga-select-wrapper');
    await pick.locator('.manga-select-trigger').click();
    await pick.locator('.manga-option', { hasText: /^\s*Combo\s*$/ }).click();
    const first = page.locator('#tab-overview .nb-cell[data-nb-section="strategy"][data-nb-index="0"]');
    await expect(first).toHaveClass(/nb-open/);
    await expect(first.locator('.nb-cell-editor')).toHaveCount(0);
    await expect(first.locator('.combo-block > .combo-container > .nb-step').first()).toBeFocused();
    expect((await desc(page)).strategy[0].type).toBe('combo');

    // And back, from the box's own dropdown.
    const own = first.locator('.nb-tools .manga-select-wrapper').first();
    await own.locator('.manga-select-trigger').click();
    await own.locator('.manga-option', { hasText: /^\s*Paragraph\s*$/ }).click();
    await expect(first.locator('.nb-cell-editor textarea[data-field="content-array"]')).toBeVisible();
    expect((await desc(page)).strategy[0].type).toBe('paragraph');
    expect(errors).toEqual([]);
});

test.describe('on a phone', () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

    test('an open box fits the width, its tools in three rows at most, and nothing in it is too small to tap', async ({ page }) => {
        const errors = await openNotebook(page, 390);
        const opened = [
            ['Combo', comboCell(page), '.combo-damage'],
        ];
        for (const [name, cell, hit] of opened) {
            await cell.evaluate(el => el.scrollIntoView({ block: 'center' }));
            await cell.locator(hit).first().click();
            await expect(cell, name).toHaveClass(/nb-open/);
            const fit = await page.evaluate(() => {
                const pane = document.querySelector('.live-preview-pane');
                const open = document.querySelector('.nb-cell.nb-open');
                const small = Array.from(open.querySelectorAll('button, input, select + .manga-select-wrapper .manga-select-trigger'))
                    .filter(el => el.checkVisibility() && !el.closest('.nb-cell .nb-cell'))
                    .filter(el => { const r = el.getBoundingClientRect(); return r.width < 24 || r.height < 24; })
                    .map(el => el.getAttribute('aria-label') || el.className);
                const tops = new Set(Array.from(open.querySelectorAll(':scope > .nb-tools > *')).filter(el => el.checkVisibility())
                    .map(el => Math.round(el.getBoundingClientRect().top / 20)));
                return { sideways: pane.scrollWidth > pane.clientWidth, right: open.getBoundingClientRect().right <= innerWidth, small, toolRows: tops.size };
            });
            expect(fit.toolRows, name).toBeLessThanOrEqual(3);
            expect({ ...fit, toolRows: 0 }, name).toEqual({ sideways: false, right: true, small: [], toolRows: 0 });
            await done(page);
        }
        expect(errors).toEqual([]);
    });
});
