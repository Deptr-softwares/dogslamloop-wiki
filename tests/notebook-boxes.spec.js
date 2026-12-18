// The notebook editor's boxes: the Accordion, the Section Box, the Combo Card and
// the Combo. Each Block inside a box is a cell of its own list, which opens in its
// place inside the box with the tools of any Block. A frozen page opened as the
// Playground's draft, so no live content is read.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');
const { readerAndMine } = require('./helpers/notebook');

const DESC = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'notebook-boxes-page.json'), 'utf8'));

async function seed(page, notebook = true, start = DESC) {
    await page.addInitScript(({ desc, notebook }) => {
        if (sessionStorage.getItem('nb-seeded')) return;
        sessionStorage.setItem('nb-seeded', '1');
        if (notebook) localStorage.removeItem('dsl_legacy_editor');
        localStorage.setItem('dsl_playground', JSON.stringify({
            timestamp: Date.now(), charId: 'playground', pageType: 'character', tabId: 'overview',
            desc_data: desc, frame_data: { m1s: [], skills: [], specials: [] },
        }));
    }, { desc: start, notebook });
}

async function openNotebook(page, width = 1400, start = DESC) {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.setViewportSize({ width, height: 900 });
    await seed(page, true, start);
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
        return [box, inner].map(c => getComputedStyle(c.querySelector(':scope > :not(.nb-fold)')).outlineStyle);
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
            ['Combo', 'Overview', comboCell(page), '.combo-damage'],
            ['Accordion', 'Overview', page.locator('#tab-overview .nb-cell[data-nb-section="strategy"][data-nb-index="2"]'), 'summary'],
            ['Section Box', 'Overview', page.locator('#tab-overview .nb-cell[data-nb-section="strategy"][data-nb-index="3"]'), '.sbox-title'],
            ['Combo Card', 'Combos', card(page, 0), '.theorybox-title'],
            ['Combo Card in sections', 'Combos', card(page, 2), '.theorybox-title'],
        ];
        for (const [name, tab, cell, hit] of opened) {
            if (tab === 'Combos' && !(await card(page, 0).isVisible())) {
                await showTab(page, 'Combos');
                for (const fold of await page.locator('.nb-fold[aria-expanded="false"]:visible').all()) await fold.click();
            }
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

// --- A box opened on itself: the Combo Card ---

const card = (page, i) => page.locator(`#tab-combos .nb-cell[data-nb-section="comboGroups-0"][data-nb-index="${i}"]`);
async function pickIn(page, scope, label) {
    await scope.evaluate(el => el.scrollIntoView({ block: 'center' }));
    await scope.locator('.manga-select-trigger').click();
    await scope.locator('.manga-option').filter({ hasText: new RegExp(`^\\s*${label}\\s*$`) }).click();
}

test('a Combo Card opens on itself: its name, difficulty, practicality, clip, one-liner, route and damage typed over where it draws them, its write-up\'s Blocks still cells', async ({ page }) => {
    const errors = await openNotebook(page);
    await showTab(page, 'Combos');
    const cell = card(page, 0);
    await cell.evaluate(el => el.scrollIntoView({ block: 'center' }));
    const closed = await cell.evaluate((el) => {
        const box = el.querySelector('.theorybox').getBoundingClientRect();
        const at = (sel) => { const r = el.querySelector(sel).getBoundingClientRect(); return { x: r.left - box.left, y: r.top - box.top }; };
        return { title: at('.theorybox-title'), oneliner: at('.theorybox-oneliner'), route: at('.theorybox-route') };
    });
    await cell.locator('.theorybox-oneliner').click();
    await expect(cell).toHaveClass(/nb-open/);
    await expect(cell.locator('.nb-cell-editor')).toHaveCount(0);
    await expect(cell.locator('.nb-card-oneliner')).toBeFocused();
    await expect(cell.locator('.nb-card-title')).toHaveValue('Corner BnB');
    await expect(cell.locator('select.nb-card-difficulty')).toHaveValue('Medium');
    await expect(cell.locator('.nb-card-practicality')).toHaveValue('High');
    await expect(cell.locator('.nb-card-oneliner')).toHaveValue('The bread and butter once they are cornered.');
    await expect(cell.locator('.theorybox-route > .nb-step')).toHaveCount(8);
    await expect(cell.locator('.theorybox-route > input.combo-damage')).toHaveValue('38-46');
    await expect(cell.locator('.nb-box-author')).toHaveValue('Writer');
    await expect(cell.locator('.nb-card-multi')).not.toBeChecked();
    // The write-up's Blocks are still cells of their own, drawn as the page draws them.
    await expect(cell.locator('.theorybox-body > .nb-cell[data-nb-section="comboGroups-0>0>content"]')).toHaveCount(2);

    // Each field where the card draws its text, in the card's order, the one-liner lower
    // by what the head's dropdown and Video button add to it, and the card shorter than
    // today's form.
    const now = await cell.evaluate((el) => {
        const box = el.querySelector('.theorybox').getBoundingClientRect();
        const at = (sel) => { const r = el.querySelector(sel).getBoundingClientRect(); return { x: r.left - box.left, y: r.top - box.top }; };
        return { title: at('.nb-card-title'), oneliner: at('.nb-card-oneliner'), route: at('.theorybox-route'), height: el.getBoundingClientRect().height,
            onelinerEnds: el.querySelector('.nb-card-oneliner').getBoundingClientRect().bottom - box.top };
    });
    for (const part of ['title', 'oneliner', 'route']) expect(Math.abs(now[part].x - closed[part].x), part).toBeLessThanOrEqual(2);
    expect(Math.abs(now.title.y - closed.title.y)).toBeLessThanOrEqual(4);
    expect(now.oneliner.y).toBeGreaterThan(now.title.y);
    expect(now.route.y).toBeGreaterThanOrEqual(now.onelinerEnds);
    // Measured: today's form opened this card 558px tall.
    expect(now.height).toBeLessThan(558);

    // The clip's panel, from its button in the card's head.
    await cell.locator('.nb-card-video-open').click();
    await expect(cell.locator('.nb-card-video-address')).toBeFocused();
    await page.keyboard.type('https://example.com/clip.mp4');
    await page.keyboard.press('Escape');
    await expect(cell.locator('.nb-card-video-panel')).toBeHidden();
    await expect(cell).toHaveClass(/nb-open/);
    await expect(cell.locator('.nb-card-video-open')).toBeFocused();

    await cell.locator('.nb-card-title').fill('Corner BnB Two');
    await pickIn(page, cell.locator('.theorybox-head .manga-select-wrapper'), 'Hard');
    await cell.locator('.nb-card-practicality').fill('Low');
    await cell.locator('.theorybox-route > .nb-step').nth(7).fill('Ult Hold');
    await done(page);

    const c = (await desc(page)).comboGroups[0].content[0];
    expect(c).toEqual(expect.objectContaining({ title: 'Corner BnB Two', difficulty: 'Hard', practicality: 'Low', video: 'https://example.com/clip.mp4' }));
    expect(c.sequence[7]).toBe('Ult Hold');
    await expect(cell.locator('.theorybox-title')).toHaveText('Corner BnB Two');
    await expect(cell.locator('.theorybox-difficulty')).toHaveText('Hard');
    await expect(cell.locator('.wiki-video-btn')).toHaveCount(1);
    // Open again, its Video button stands where the page draws Watch, and Watch is gone.
    await cell.locator('.theorybox-title').click();
    await expect(cell.locator('.wiki-video-btn')).toHaveCount(0);
    await expect(cell.locator('.nb-card-video-open')).toHaveText('Video');
    await done(page);
    const { mine, reader } = await readerAndMine(page, 'combos');
    expect(mine).toBe(reader);
    expect(errors).toEqual([]);
});

test('a Block of an open card\'s write-up opens alone, and an empty write-up has + Add Block in the open card', async ({ page }) => {
    const errors = await openNotebook(page);
    await showTab(page, 'Combos');
    await card(page, 0).locator('.theorybox-title').click();
    await card(page, 0).locator('.nb-card-title').fill('Renamed first');
    // A click on a Block inside it closes the card into the page and opens that Block.
    await card(page, 0).getByText('Land the third M1 before the dash.').click();
    await expect(card(page, 0)).not.toHaveClass(/nb-open/);
    await expect(openCell(page)).toHaveAttribute('data-nb-section', 'comboGroups-0>0>content');
    expect((await desc(page)).comboGroups[0].content[0].title).toBe('Renamed first');
    await done(page);

    // The card with no write-up draws none, and has its Add once open.
    const empty = card(page, 1);
    await expect(empty.locator('.theorybox-body')).toHaveCount(0);
    // Only that card is drawn again, so a clip elsewhere on the page keeps playing.
    await card(page, 0).evaluate(el => { el.dataset.kept = 'yes'; });
    await empty.locator('.theorybox-title').click();
    const add = empty.locator('.theorybox-body > .nb-add-first [data-nb-add]');
    await expect(add).toBeVisible();
    await add.click();
    await page.locator('.nb-add-menu [data-nb-add-type="paragraph"]').click();
    const d = await desc(page);
    expect(d.comboGroups[0].content[1].content.map(b => b.type)).toEqual(['paragraph']);
    expect(d.comboGroups[0].content.length).toBe(3);
    await expect(openCell(page)).toHaveAttribute('data-nb-section', 'comboGroups-0>1>content');
    await expect(empty.locator('.theorybox-body > .nb-cell.nb-open')).toHaveCount(1);
    await expect(card(page, 0)).toHaveAttribute('data-kept', 'yes');
    await done(page);
    expect(errors).toEqual([]);
});

test('a card in sections: each tab\'s name typed over, + and - for sections, each section\'s own text, and Multiple Sections as today\'s switch', async ({ page }) => {
    const errors = await openNotebook(page);
    await showTab(page, 'Combos');
    const cell = card(page, 2);
    await cell.locator('[data-sbox-tab="1"]').click();
    // Opened from the keyboard, on the section it shows.
    await cell.focus();
    await page.keyboard.press('Enter');
    await expect(cell.locator('[data-sbox-panel="1"] .nb-card-title')).toBeFocused();
    await done(page);
    // A click on a step of the second section's route opens the card on that step.
    await cell.locator('[data-sbox-panel="1"] .theorybox-route .combo-node').nth(2).click();
    await expect(cell.locator('[data-sbox-panel="1"] .theorybox-route > .nb-step[data-nb-step="2"]')).toBeFocused();
    await expect(cell.locator('.nb-tab-field')).toHaveCount(2);
    expect(await cell.locator('.nb-tab-field').evaluateAll(f => f.map(x => x.value))).toEqual(['Midscreen', 'Corner']);
    await cell.locator('[data-sbox-panel="1"] .nb-card-title').fill('Corner ender, edited');
    await cell.locator('[data-nb-tab="0"]').click();
    await expect(cell.locator('[data-sbox-panel="0"]')).toHaveClass(/is-active/);
    await cell.locator('[data-nb-tab="0"]').fill('Mid');
    await cell.locator('[data-sbox-panel="0"] .theorybox-route > .nb-step').nth(2).fill('Skill 4');

    await cell.locator('.nb-tab-add').click();
    await expect(cell.locator('[data-nb-tab="2"]')).toBeFocused();
    await expect(cell.locator('[data-nb-tab="2"]')).toHaveValue('Section 3');
    await expect(cell.locator('[data-sbox-panel="2"]')).toHaveClass(/is-active/);
    await page.evaluate(() => { window.confirmDelete = async () => true; });
    await cell.locator('.nb-tab-del').click();
    await expect(cell.locator('.nb-tab-field')).toHaveCount(2);
    await expect(cell.locator('[data-nb-tab="1"]')).toBeFocused();
    let c = (await desc(page)).comboGroups[0].content[2];
    expect(c.sections.map(s => s.label)).toEqual(['Mid', 'Corner']);
    expect(c.sections[1].title).toBe('Corner ender, edited');
    expect(c.sections[0].sequence).toEqual(['M1', 'M1', 'Skill 4']);

    // Off, the section shown goes back up to the card, as today's switch does.
    await cell.locator('.nb-card-multi').uncheck();
    await expect(cell.locator('.nb-tab-field')).toHaveCount(0);
    await expect(cell.locator('.nb-card-title')).toHaveValue('Corner ender, edited');
    c = (await desc(page)).comboGroups[0].content[2];
    expect(c.multiSections).toBe(false);
    expect(c).toEqual(expect.objectContaining({ title: 'Corner ender, edited', sequence: ['M1', 'M1', 'Ult'], damage: '44' }));
    await cell.locator('.nb-card-multi').check();
    await expect(cell.locator('.nb-tab-field')).toHaveCount(2);
    // A card keeps one section at least, as today's form does.
    await cell.locator('.nb-tab-del').click();
    await expect(cell.locator('.nb-tab-field')).toHaveCount(1);
    await expect(cell.locator('.nb-tab-del')).toHaveCount(0);
    await done(page);
    const { mine, reader } = await readerAndMine(page, 'combos');
    expect(mine).toBe(reader);
    expect(errors).toEqual([]);
});

// The same card as a Block of General Strategy, where today's Block form edits it.
const CARD_PAGE = { ...DESC, strategy: [JSON.parse(JSON.stringify(DESC.comboGroups[0].content[0]))] };
const CARD_EDITS = { title: 'Corner BnB Two', oneliner: 'Once cornered.', route: ['M1', 'M1', 'Dash', 'Ult'], damage: '40', difficulty: 'Very Hard', practicality: 'Low', video: 'https://example.com/clip.mp4', author: 'Writer Two' };

test('the open Combo Card writes what today\'s Block form writes for the same edits', async ({ browser }) => {
    test.setTimeout(90000);
    const today = await browser.newPage();
    await today.setViewportSize({ width: 1400, height: 900 });
    await seed(today, false, CARD_PAGE);
    await today.goto('/edit.html?playground', { waitUntil: 'domcontentloaded' });
    await today.click('#overview-nav-strategy');
    const form = today.locator('#block-list > .block-card[data-index="0"]');
    for (const field of ['title', 'oneliner', 'damage', 'practicality', 'video', 'author']) await form.locator(`[data-field="${field}"]`).fill(CARD_EDITS[field]);
    await form.locator('[data-field="sequence-lines"]').fill(CARD_EDITS.route.join('\n'));
    await pickIn(today, form.locator('[data-field="difficulty"] + .manga-select-wrapper'), CARD_EDITS.difficulty);
    await today.evaluate(() => window.triggerManualSync());
    const expected = (await desc(today)).strategy[0];
    await today.close();
    expect(expected.title).toBe(CARD_EDITS.title);

    const page = await browser.newPage();
    const errors = await openNotebook(page, 1400, CARD_PAGE);
    const cell = page.locator('#tab-overview .nb-cell[data-nb-section="strategy"][data-nb-index="0"]');
    await cell.locator('.theorybox-title').click();
    await cell.locator('.nb-card-title').fill(CARD_EDITS.title);
    await cell.locator('.nb-card-oneliner').fill(CARD_EDITS.oneliner);
    await cell.locator('.nb-card-practicality').fill(CARD_EDITS.practicality);
    await cell.locator('.nb-box-author').fill(CARD_EDITS.author);
    await pickIn(page, cell.locator('.theorybox-head .manga-select-wrapper'), CARD_EDITS.difficulty);
    await cell.locator('.nb-card-video-open').click();
    await cell.locator('.nb-card-video-address').fill(CARD_EDITS.video);
    const steps = cell.locator('.theorybox-route > .nb-step');
    await steps.nth(2).fill('Dash');
    await steps.nth(3).fill('Ult');
    for (let i = 7; i >= 4; i--) {
        await steps.nth(i).fill('');
        await steps.nth(i).press('Backspace');
    }
    await cell.locator('.theorybox-route > input.combo-damage').fill(CARD_EDITS.damage);
    await done(page);
    expect((await desc(page)).strategy[0]).toEqual(expected);
    expect(errors).toEqual([]);
    await page.close();
});

// --- A box opened on itself: the Section Box and the Accordion ---

const sboxCell = (page) => page.locator('#tab-overview .nb-cell[data-nb-section="strategy"][data-nb-index="3"]');
const accordionCell = (page) => page.locator('#tab-overview .nb-cell[data-nb-section="strategy"][data-nb-index="2"]');

test('a Section Box opens on itself: its title and each section\'s name typed over, + and - for sections, its Blocks still cells', async ({ page }) => {
    const errors = await openNotebook(page);
    const cell = sboxCell(page);
    await cell.evaluate(el => el.scrollIntoView({ block: 'center' }));
    await cell.locator('.sbox-title').click();
    await expect(cell).toHaveClass(/nb-open/);
    await expect(cell.locator('.nb-cell-editor')).toHaveCount(0);
    await expect(cell.locator('.nb-sbox-title')).toBeFocused();
    await expect(cell.locator('.nb-sbox-title')).toHaveValue('Option Select');
    expect(await cell.locator('.nb-tab-field').evaluateAll(f => f.map(x => x.value))).toEqual(['Grab', 'Wait']);
    await expect(cell.locator('.sbox-intro > .nb-cell[data-nb-section="strategy>3>intro"]')).toHaveCount(1);
    await expect(cell.locator('[data-sbox-panel="0"] > .nb-cell[data-nb-section="strategy>3>sections.0.content"]')).toHaveCount(1);
    // Measured: today's form opened this box 395px tall.
    expect(await cell.evaluate(el => el.getBoundingClientRect().height)).toBeLessThan(395);

    await cell.locator('.nb-sbox-title').fill('Option Select, edited');
    await cell.locator('[data-nb-tab="1"]').fill('Hold');
    await expect(cell.locator('[data-sbox-panel="1"]')).toHaveClass(/is-active/);
    await cell.locator('.nb-tab-add').click();
    await expect(cell.locator('[data-nb-tab="2"]')).toBeFocused();
    await expect(cell.locator('[data-nb-tab="2"]')).toHaveValue('Section 3');
    // A new section's list is empty, so it has its Add.
    await expect(cell.locator('[data-sbox-panel="2"] > .nb-add-first [data-nb-add]')).toBeVisible();

    // Every section can go, as in today's form, and + stays.
    await page.evaluate(() => { window.confirmDelete = async () => true; });
    for (let left = 2; left >= 0; left--) {
        await cell.locator('.nb-tab-del').click();
        await expect(cell.locator('.nb-tab-field')).toHaveCount(left);
    }
    await expect(cell.locator('.nb-tab-del')).toHaveCount(0);
    await expect(cell.locator('.nb-tab-add')).toBeFocused();
    await cell.locator('.nb-tab-add').click();
    await expect(cell.locator('[data-nb-tab="0"]')).toHaveValue('Section 1');
    await done(page);

    const box = (await desc(page)).strategy[3];
    expect(box.title).toBe('Option Select, edited');
    expect(box.sections).toEqual([{ title: 'Section 1', content: [] }]);
    const { mine, reader } = await readerAndMine(page, 'strategy');
    expect(mine).toBe(reader);
    expect(errors).toEqual([]);
});

test('a Section Box with no introduction has + Add Block for one while open, and its first Block goes there', async ({ page }) => {
    const errors = await openNotebook(page);
    const cell = sboxCell(page);
    await page.evaluate(() => { window.confirmDelete = async () => true; });
    await clickWords(page, 'Two ways to answer a block.');
    await openCell(page).locator('[data-nb-tool="delete"]').click();
    await expect(cell.locator('.sbox-intro')).toHaveCount(0);

    await cell.locator('.sbox-title').click();
    const add = cell.locator('.sbox-intro > .nb-add-first [data-nb-add]');
    await expect(add).toBeVisible();
    // Where the page draws the introduction: under the title, over the tabs.
    const order = await cell.evaluate(el => {
        const top = (sel) => el.querySelector(sel).getBoundingClientRect().top;
        return top('.sbox-title') < top('.sbox-intro') && top('.sbox-intro') < top('.sbox-tabs');
    });
    expect(order).toBe(true);
    await add.click();
    await page.locator('.nb-add-menu [data-nb-add-type="paragraph"]').click();
    expect((await desc(page)).strategy[3].intro.map(b => b.type)).toEqual(['paragraph']);
    await expect(openCell(page)).toHaveAttribute('data-nb-section', 'strategy>3>intro');
    await done(page);
    expect(errors).toEqual([]);
});

test('an Accordion opens on itself, unfolded with its Blocks as cells, its title typed over, and folds again when it closes', async ({ page }) => {
    const errors = await openNotebook(page);
    const cell = accordionCell(page);
    await cell.evaluate(el => el.scrollIntoView({ block: 'center' }));
    await expect(cell.locator('details')).not.toHaveAttribute('open');
    // Opened from the keyboard it unfolds too, as it does when its title is clicked.
    await cell.focus();
    await page.keyboard.press('Enter');
    await expect(cell.locator('details')).toHaveAttribute('open');
    await done(page);
    await expect(cell.locator('details')).not.toHaveAttribute('open');
    await cell.locator('summary').click();
    await expect(cell).toHaveClass(/nb-open/);
    await expect(cell.locator('details')).toHaveAttribute('open');
    await expect(cell.locator('.nb-accordion-title')).toBeFocused();
    await expect(cell.locator('.nb-accordion-title')).toHaveValue('More on the dash');
    await expect(cell.locator('.wiki-accordion-body > .nb-cell[data-nb-section="strategy>2>content"]')).toHaveCount(2);
    // Its arrow does not fold it while it is open.
    await cell.locator('.accordion-arrow').click();
    await expect(cell.locator('details')).toHaveAttribute('open');
    await cell.locator('.nb-accordion-title').fill('More on dashing');
    await done(page);
    expect((await desc(page)).strategy[2].title).toBe('More on dashing');
    await expect(cell.locator('details')).not.toHaveAttribute('open');
    await expect(cell.locator('summary')).toContainText('More on dashing');

    // A Block inside it, reached through it, opens with it unfolded.
    await cell.locator('summary').click();
    await cell.getByText('The dash keeps them in the corner.').click();
    await expect(cell).not.toHaveClass(/nb-open/);
    await expect(openCell(page)).toHaveAttribute('data-nb-section', 'strategy>2>content');
    await expect(openCell(page)).toBeVisible();
    await done(page);
    const { mine, reader } = await readerAndMine(page, 'strategy');
    expect(mine).toBe(reader.replace('<details class="manga-accordion">', '<details class="manga-accordion" open="">'));
    expect(errors).toEqual([]);
});

test('a Section Box stored with no sections opens and closes with nothing written', async ({ page }) => {
    const start = JSON.parse(JSON.stringify(DESC));
    delete start.strategy[3].sections;
    const errors = await openNotebook(page, 1400, start);
    const cell = sboxCell(page);
    await cell.locator('.sbox-title').click();
    await expect(cell.locator('.nb-tab-add')).toBeVisible();
    await done(page);
    expect('sections' in (await desc(page)).strategy[3]).toBe(false);
    await expect(page.locator('#btn-undo')).toBeDisabled();
    expect(errors).toEqual([]);
});

test('the open Section Box and Accordion write what today\'s Block forms write for the same edits', async ({ browser }) => {
    test.setTimeout(90000);
    const today = await browser.newPage();
    await today.setViewportSize({ width: 1400, height: 900 });
    await seed(today, false);
    await today.goto('/edit.html?playground', { waitUntil: 'domcontentloaded' });
    await today.click('#overview-nav-strategy');
    const acc = today.locator('#block-list > .block-card[data-index="2"]');
    await acc.locator('[data-field="title"]').fill('More on dashing');
    await acc.locator('[data-field="author"]').fill('Writer Two');
    await acc.locator('.align-btn[data-val="right"]').click();
    const sbox = today.locator('#block-list > .block-card[data-index="3"]');
    await sbox.locator('[data-field="title"]').fill('Option Select, edited');
    await sbox.locator('[data-sbox-title="1"]').fill('Hold');
    await sbox.locator('[data-sbox-add]').click();
    await today.locator('#block-list > .block-card[data-index="3"] [data-field="author"]').fill('Writer Three');
    await today.locator('#block-list > .block-card[data-index="3"] .align-btn[data-val="center"]').click();
    await today.evaluate(() => window.triggerManualSync());
    const expected = (await desc(today)).strategy;
    await today.close();
    expect(expected[3].sections.length).toBe(3);

    const page = await browser.newPage();
    const errors = await openNotebook(page);
    const a = accordionCell(page);
    await a.locator('summary').click();
    await a.locator('.nb-accordion-title').fill('More on dashing');
    await a.locator('.nb-box-author').fill('Writer Two');
    await a.locator('[data-nb-align="right"]').click();
    await done(page);
    const s = sboxCell(page);
    await s.locator('.sbox-title').click();
    await s.locator('.nb-sbox-title').fill('Option Select, edited');
    await s.locator('[data-nb-tab="1"]').fill('Hold');
    await s.locator('.nb-tab-add').click();
    await s.locator('.nb-box-author').fill('Writer Three');
    await s.locator('[data-nb-align="center"]').click();
    await done(page);
    const d = await desc(page);
    expect(d.strategy[2]).toEqual(expected[2]);
    expect(d.strategy[3]).toEqual(expected[3]);
    expect(errors).toEqual([]);
    await page.close();
});

// The type dropdowns' rule carried a box's text over as text, and a box's text is
// its Blocks, so they came out as "[object Object]".
test('a box made a Paragraph or a List holds no "[object Object]", in either editor', async ({ page }) => {
    const errors = await openNotebook(page);
    const cell = accordionCell(page);
    await cell.locator('summary').click();
    await pickIn(page, cell.locator('.nb-tools .manga-select-wrapper').first(), 'Paragraph');
    await expect(cell.locator('.nb-cell-editor textarea[data-field="content-array"]')).toBeVisible();
    const made = (await desc(page)).strategy[2];
    expect(made.type).toBe('paragraph');
    expect(JSON.stringify(made)).not.toContain('[object Object]');
    // Today's rule, the one both editors call, on a card made a List.
    const list = await page.evaluate(() => window.blockAsType(JSON.parse(JSON.stringify(window.currentEditorDescData.comboGroups[0].content[0])), 'list'));
    expect(list.type).toBe('list');
    expect(JSON.stringify(list)).not.toContain('[object Object]');
    // Text still carries over, as before.
    expect(await page.evaluate(() => window.blockAsType({ type: 'paragraph', content: ['One', 'Two'] }, 'list').items)).toEqual(['One', 'Two']);
    expect(await page.evaluate(() => window.blockAsType({ type: 'list', items: ['A', 'B'] }, 'paragraph').content)).toEqual(['A', 'B']);
    expect(errors).toEqual([]);
});
