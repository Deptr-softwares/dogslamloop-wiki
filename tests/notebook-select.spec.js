// Selecting Blocks in the new editor (js/editor/notebook/notebook-select.js): with
// Ctrl+click, or Select on the open Block and then a tap on each other one, and what
// the bar and the shortcuts do to a selection. Read back by the Blocks' words, in the
// page's data and on the page, never by their places, which is what could go wrong.
// The page is a made-up one opened as the Playground's draft, so nothing live is read.
const { test, expect } = require('@playwright/test');

const para = (text, extra = {}) => ({ type: 'paragraph', content: [text], align: 'left', ...extra });
const person = (name) => ({ type: 'collaborator', name, role: 'Editor', desc: '', links: [] });

// Three lists on the first tab and one on the second.
const page1 = (blocks, more = {}) => ({
    tabs: [
        { tabId: 'overview', tabLabel: 'Overview', sections: [
            { sectionTitle: 'First', layout: 'full', blocks },
            { sectionTitle: 'Second', layout: 'full', blocks: more.second || [para('s1'), para('s2')] },
            { sectionTitle: 'Empty', layout: 'full', blocks: [] },
        ] },
        { tabId: 'other', tabLabel: 'Other', sections: [{ sectionTitle: 'There', layout: 'full', blocks: [para('o1')] }] },
    ],
});
const FIRST = 'sys-0-0';
const SECOND = 'sys-0-1';
const EMPTY = 'sys-0-2';
const OTHER = 'sys-1-0';

async function openNotebook(page, desc) {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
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
    await page.waitForSelector('body.notebook-on #tab-overview .nb-cell[data-nb-section]', { state: 'attached' });
    return errors;
}

const cell = (page, section, index) => page.locator(`.nb-cell[data-nb-section="${section}"][data-nb-index="${index}"]`);
const bar = (page) => page.getByRole('toolbar', { name: 'Selected blocks' });
const press = (page, name) => bar(page).locator(`[data-nb-pick="${name}"]`).click();
const count = (page) => bar(page).locator('.block-selection-count');
const pick = (page, section, index) => cell(page, section, index).click({ modifiers: ['Control'] });

// The list's words in the page's data, which the draft has too, and as drawn.
const wordsOf = (page, section) => page.evaluate((section) => {
    const [, t, s] = section.split('-').map(Number);
    const read = (desc) => (desc.tabs[t].sections[s].blocks || []).map(b => (b.name || [].concat(b.content || b.title || b.type).map(x => x.type || x).join(' ')));
    const now = read(window.currentEditorDescData);
    const kept = read(JSON.parse(localStorage.getItem('dsl_playground')).desc_data);
    if (JSON.stringify(now) !== JSON.stringify(kept)) throw new Error(`The draft has ${kept}, the page ${now}`);
    return now;
}, section);
const drawn = (page, section) => page.locator(`.nb-cell[data-nb-section="${section}"]`).allInnerTexts();
async function expectList(page, section, words) {
    await expect.poll(() => wordsOf(page, section)).toEqual(words);
    expect((await drawn(page, section)).map(t => t.trim())).toEqual(words);
    // Numbered in order, so a click opens the Block it is on.
    expect(await page.locator(`.nb-cell[data-nb-section="${section}"]`).evaluateAll(els => els.map(el => el.dataset.nbIndex)))
        .toEqual(words.map((_, i) => String(i)));
}
// Which Blocks have the selection's line round them.
const marked = (page) => page.evaluate(() => {
    const probe = document.createElement('i');
    probe.style.color = 'var(--accent-yellow)';
    document.body.appendChild(probe);
    const yellow = getComputedStyle(probe).color;
    probe.remove();
    return Array.from(document.querySelectorAll('.nb-cell[data-nb-section]'))
        .filter(el => {
            const drawn = el.querySelector(':scope > :not(.nb-fold)');
            const style = drawn && getComputedStyle(drawn);
            return style && style.outlineStyle === 'solid' && style.outlineColor === yellow;
        }).map(el => el.innerText.trim());
});

const FIVE = ['one', 'two', 'three', 'four', 'five'].map(t => para(t));

test('Ctrl+click selects a Block instead of opening it, then a click on each other one adds it or takes it off', async ({ page }) => {
    const errors = await openNotebook(page, page1(FIVE));
    await expect(bar(page)).toBeHidden();
    await pick(page, FIRST, 1);
    await expect(page.locator('.nb-cell.nb-open')).toHaveCount(0);
    await expect(count(page)).toHaveText('1 SELECTED');
    await cell(page, FIRST, 3).click();
    await pick(page, FIRST, 0);
    await expect(count(page)).toHaveText('3 SELECTED');
    await expect.poll(() => marked(page)).toEqual(['one', 'two', 'four']);
    await cell(page, FIRST, 3).click();
    await expect.poll(() => marked(page)).toEqual(['one', 'two']);

    // A tap between two Blocks misses; the selection stays.
    const gap = await cell(page, FIRST, 2).boundingBox();
    const next = await cell(page, FIRST, 3).boundingBox();
    expect(next.y).toBeGreaterThan(gap.y + gap.height);
    await page.mouse.click(gap.x + 20, (gap.y + gap.height + next.y) / 2);
    await expect(count(page)).toHaveText('2 SELECTED');

    await page.keyboard.press('Escape');
    await expect(bar(page)).toBeHidden();
    expect(await marked(page)).toEqual([]);
    await cell(page, FIRST, 3).click();
    await expect(cell(page, FIRST, 3)).toHaveClass(/nb-open/);
    expect(errors).toEqual([]);
});

test('the last one taken off, or ✕, ends the selection, and so does opening anything', async ({ page }) => {
    const errors = await openNotebook(page, page1(FIVE));
    await pick(page, FIRST, 1);
    await cell(page, FIRST, 1).click();
    await expect(bar(page)).toBeHidden();

    await pick(page, FIRST, 1);
    await press(page, 'clear');
    await expect(bar(page)).toBeHidden();
    expect(await marked(page)).toEqual([]);

    await pick(page, FIRST, 1);
    await page.locator('#tab-overview .nb-head').first().click();
    await expect(page.locator('.nb-head.nb-open')).toHaveCount(1);
    await expect(bar(page)).toBeHidden();
    expect(await marked(page)).toEqual([]);
    expect(errors).toEqual([]);
});

test('a Block in another list starts the selection over there', async ({ page }) => {
    const errors = await openNotebook(page, page1(FIVE));
    await pick(page, FIRST, 0);
    await pick(page, FIRST, 1);
    await cell(page, SECOND, 1).click();
    await expect(count(page)).toHaveText('1 SELECTED');
    await expect.poll(() => marked(page)).toEqual(['s2']);
    await press(page, 'cut');
    await expectList(page, FIRST, ['one', 'two', 'three', 'four', 'five']);
    await expectList(page, SECOND, ['s1']);
    expect(errors).toEqual([]);
});

test.describe('on a phone', () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

    test('Select on the open Block, then a tap on each other one, then the bar, which fits and covers nothing it needs', async ({ page }) => {
        // Longer than the screen, so its end has to scroll.
        const errors = await openNotebook(page, page1(FIVE, { second: Array.from({ length: 30 }, (_, i) => para(`line ${i}`)) }));
        await cell(page, FIRST, 0).tap();
        await page.locator('.nb-cell.nb-open textarea').first().fill('one, typed first');
        await page.locator('.nb-cell.nb-open').getByRole('button', { name: 'Select this block, then others' }).tap();
        // It closes with its words in the page.
        await expect(page.locator('.nb-cell.nb-open')).toHaveCount(0);
        await expect(count(page)).toHaveText('1 SELECTED');
        await cell(page, FIRST, 2).tap();
        await expect(count(page)).toHaveText('2 SELECTED');

        const box = await bar(page).boundingBox();
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(390);
        expect(box.y + box.height).toBeLessThanOrEqual(844);
        // Each of its buttons can be tapped.
        for (const name of ['cut', 'copy', 'up', 'down', 'delete', 'clear']) {
            await bar(page).locator(`[data-nb-pick="${name}"]`).tap({ trial: true });
        }
        // And the page's end scrolls out from under it.
        const under = await page.evaluate(() => {
            const pane = document.querySelector('.live-preview-pane');
            pane.scrollTop = pane.scrollHeight;
            const end = Math.max(...Array.from(document.querySelectorAll('#tab-overview *')).map(el => el.getBoundingClientRect().bottom));
            return end - document.querySelector('.nb-pick-bar').getBoundingClientRect().top;
        });
        expect(under).toBeLessThanOrEqual(0);
        await bar(page).getByRole('button', { name: /^Copy/ }).tap();
        await press(page, 'clear');

        // Where a phone pastes: under the open Block, from + Add Block here.
        await cell(page, FIRST, 3).tap();
        await page.locator('.nb-cell.nb-open').getByRole('button', { name: '+ Add Block here' }).tap();
        await page.getByRole('menuitem', { name: 'Paste 2 Blocks' }).tap();
        await expectList(page, FIRST, ['one, typed first', 'two', 'three', 'four', 'one, typed first', 'three', 'five']);
        expect(errors).toEqual([]);
    });
});

for (const how of ['the bar', 'the keys']) {
    const cut = (page) => (how === 'the bar' ? press(page, 'cut') : page.keyboard.press('Control+x'));
    const copy = (page) => (how === 'the bar' ? press(page, 'copy') : page.keyboard.press('Control+c'));
    const paste = (page) => (how === 'the bar' ? press(page, 'paste') : page.keyboard.press('Control+v'));

    test(`with ${how}: a cut leaves at once, waits for its place, and lands under the Block picked; each is one step of Undo`, async ({ page }) => {
        const errors = await openNotebook(page, page1(FIVE));
        await pick(page, FIRST, 0);
        await pick(page, FIRST, 2);
        await cut(page);
        await expect(page.locator('#editor-custom-modal')).toBeHidden();
        await expectList(page, FIRST, ['two', 'four', 'five']);
        await expect(count(page)).toHaveText('2 CUT: PICK A BLOCK TO PASTE UNDER');
        await expect(bar(page).locator('[data-nb-pick="paste"]')).toBeDisabled();

        await cell(page, FIRST, 1).click();
        await expect(count(page)).toHaveText('1 SELECTED');
        await paste(page);
        await expectList(page, FIRST, ['two', 'four', 'one', 'three', 'five']);
        // What was pasted is the selection now.
        await expect(count(page)).toHaveText('2 SELECTED');
        await expect.poll(() => marked(page)).toEqual(['one', 'three']);

        await page.locator('.nb-bar #btn-undo').click();
        await expectList(page, FIRST, ['two', 'four', 'five']);
        await expect(bar(page)).toBeHidden();
        await page.locator('.nb-bar #btn-undo').click();
        await expectList(page, FIRST, ['one', 'two', 'three', 'four', 'five']);
        expect(errors).toEqual([]);
    });

    test(`with ${how}: a copy is pasted under the Block picked last, above the copied ones too, twice without sharing`, async ({ page }) => {
        const errors = await openNotebook(page, page1(FIVE));
        await pick(page, FIRST, 2);
        await pick(page, FIRST, 3);
        await copy(page);
        await expectList(page, FIRST, ['one', 'two', 'three', 'four', 'five']);
        await cell(page, FIRST, 0).click();
        await paste(page);
        await paste(page);
        await expectList(page, FIRST, ['one', 'three', 'four', 'three', 'four', 'two', 'three', 'four', 'five']);

        await page.keyboard.press('Escape');
        await cell(page, FIRST, 1).click();
        await page.locator('.nb-cell.nb-open textarea').first().fill('changed');
        await page.locator('.nb-cell.nb-open [data-nb-tool="done"]').click();
        await expectList(page, FIRST, ['one', 'changed', 'four', 'three', 'four', 'two', 'three', 'four', 'five']);
        expect(errors).toEqual([]);
    });
}

test('with nothing selected the keys act on the Block under the pointer', async ({ page }) => {
    const errors = await openNotebook(page, page1(FIVE));
    await cell(page, FIRST, 1).hover();
    await page.keyboard.press('Control+c');
    await cell(page, FIRST, 3).hover();
    await page.keyboard.press('Control+v');
    await expectList(page, FIRST, ['one', 'two', 'three', 'four', 'two', 'five']);
    await page.keyboard.press('Escape');
    await cell(page, FIRST, 0).hover();
    await page.keyboard.press('Control+x');
    await expectList(page, FIRST, ['two', 'three', 'four', 'two', 'five']);
    // And pasted where the pointer is, in another list.
    await cell(page, SECOND, 0).hover();
    await page.keyboard.press('Control+v');
    await expectList(page, SECOND, ['s1', 'one', 's2']);
    // Nowhere in particular: nothing.
    await page.keyboard.press('Escape');
    await page.locator('.nb-bar-title').hover();
    for (const key of ['Control+x', 'Control+v', 'Delete']) await page.keyboard.press(key);
    await expectList(page, FIRST, ['two', 'three', 'four', 'two', 'five']);
    await expectList(page, SECOND, ['s1', 'one', 's2']);
    expect(errors).toEqual([]);
});

test('in an open Block the keys are its field\'s, and from its tools they are the Block\'s, with what was typed', async ({ page }) => {
    const errors = await openNotebook(page, page1(FIVE));
    await cell(page, FIRST, 1).click();
    const words = page.locator('.nb-cell.nb-open textarea').first();
    await words.click({ modifiers: ['Control'] });
    await expect(bar(page)).toBeHidden();
    await words.press('Control+a');
    await words.press('Control+x');
    await expect(words).toHaveValue('');
    await expect(bar(page)).toBeHidden();
    await page.locator('.nb-cell.nb-open [data-nb-tool="down"]').click();
    await words.fill('two, typed');
    await words.blur();
    await page.keyboard.press('Control+c');
    await expect(page.locator('.nb-cell.nb-open')).toHaveCount(1);
    await page.keyboard.press('Control+v');
    await expectList(page, FIRST, ['one', 'three', 'two, typed', 'two, typed', 'four', 'five']);
    expect(errors).toEqual([]);
});

test('Ctrl+click on an open Block\'s type, with its dropdown hidden in Config, selects nothing in the Block', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('dsl_editor_config', JSON.stringify({ hideBlockType: true })));
    const errors = await openNotebook(page, page1(FIVE));
    await cell(page, FIRST, 1).click();
    await page.locator('.nb-cell.nb-open .block-type-label').click({ modifiers: ['Control'] });
    await expect(page.locator('.nb-cell.nb-open')).toHaveCount(1);
    await expect(page.locator('#block-selection-bar')).toHaveCount(0);
    expect(errors).toEqual([]);
});

test('words marked on the page are copied as words', async ({ page }) => {
    const errors = await openNotebook(page, page1(FIVE));
    await page.evaluate(() => {
        const range = document.createRange();
        range.selectNodeContents(document.querySelector('.nb-cell[data-nb-section="sys-0-0"]'));
        getSelection().removeAllRanges();
        getSelection().addRange(range);
    });
    await cell(page, FIRST, 2).hover();
    for (const key of ['Control+c', 'Control+x']) await page.keyboard.press(key);
    await expect(bar(page)).toBeHidden();
    await expectList(page, FIRST, ['one', 'two', 'three', 'four', 'five']);
    expect(await page.evaluate(() => (window.copiedWikiBlocks || []).length)).toBe(0);
    expect(errors).toEqual([]);
});

test('Delete asks once for the whole selection, in the button\'s words and the key\'s', async ({ page }) => {
    const errors = await openNotebook(page, page1(FIVE));
    await pick(page, FIRST, 1);
    await pick(page, FIRST, 4);
    await page.keyboard.press('Delete');
    await expect(page.locator('#editor-modal-text')).toHaveText('Delete the 2 selected blocks?');
    // The shortcuts wait for the answer.
    await page.keyboard.press('Control+x');
    await page.locator('#editor-modal-cancel').click();
    await expect(count(page)).toHaveText('2 SELECTED');
    await press(page, 'delete');
    await page.locator('#editor-modal-confirm').click();
    await expectList(page, FIRST, ['one', 'three', 'four']);
    await expect(bar(page)).toBeHidden();
    expect(await page.evaluate(() => (window.copiedWikiBlocks || []).length)).toBe(0);
    expect(errors).toEqual([]);
});

test('the arrows move the selection as one, closing its gaps, on the same drawing of each Block', async ({ page }) => {
    const errors = await openNotebook(page, page1(FIVE));
    await page.evaluate(() => document.querySelectorAll('.nb-cell').forEach(el => { el.wasHere = true; }));
    await pick(page, FIRST, 1);
    await pick(page, FIRST, 3);
    await press(page, 'up');
    await expectList(page, FIRST, ['two', 'one', 'four', 'three', 'five']);
    await press(page, 'up');
    await expectList(page, FIRST, ['two', 'four', 'one', 'three', 'five']);
    // Against the top it stays, and that is no step of Undo.
    await press(page, 'up');
    await expectList(page, FIRST, ['two', 'four', 'one', 'three', 'five']);
    await expect.poll(() => marked(page)).toEqual(['two', 'four']);
    for (let i = 0; i < 4; i++) await press(page, 'down');
    await expectList(page, FIRST, ['one', 'three', 'five', 'two', 'four']);
    expect(await page.evaluate(() => Array.from(document.querySelectorAll('.nb-cell')).every(el => el.wasHere))).toBe(true);
    for (let i = 0; i < 5; i++) await page.locator('.nb-bar #btn-undo').click();
    await expectList(page, FIRST, ['one', 'two', 'three', 'four', 'five']);
    await expect(page.locator('.nb-bar #btn-undo')).toBeDisabled();
    expect(errors).toEqual([]);
});

test('an empty list takes a paste from its + Add Block, on this tab and on another, and a list emptied by a cut does too', async ({ page }) => {
    const errors = await openNotebook(page, page1(FIVE));
    const add = (section) => page.locator(`#system-${section === OTHER ? 'other' : 'overview'}-sec-${section.split('-')[2]}`)
        .getByRole('button', { name: '+ Add Block', exact: true });
    // Nothing copied, nothing to paste.
    await add(EMPTY).click();
    await expect(page.getByRole('menuitem').first()).toBeVisible();
    await expect(page.locator('[data-nb-paste]')).toBeHidden();
    await page.keyboard.press('Escape');

    await pick(page, SECOND, 0);
    await cell(page, SECOND, 1).click();
    await press(page, 'cut');
    await expectList(page, SECOND, []);
    await add(EMPTY).click();
    await page.getByRole('menuitem', { name: 'Paste 2 Blocks' }).click();
    await expectList(page, EMPTY, ['s1', 's2']);
    await add(SECOND).click();
    await page.getByRole('menuitem', { name: 'Paste 2 Blocks' }).click();
    await expectList(page, SECOND, ['s1', 's2']);

    await page.locator('#nb-tab + .manga-select-wrapper .manga-select-trigger').click();
    await page.locator('#nb-tab + .manga-select-wrapper .manga-option').getByText('Other', { exact: true }).click();
    await expect(bar(page)).toBeHidden();
    await pick(page, OTHER, 0);
    await press(page, 'paste');
    await expectList(page, OTHER, ['o1', 's1', 's2']);
    expect(errors).toEqual([]);
});

test('a Block in a box is selected in its own list, and while the box\'s list is being selected from, a click inside takes the box', async ({ page }) => {
    const box = { type: 'accordion', title: 'The box', content: [para('in1', {}), para('in2')] };
    const errors = await openNotebook(page, page1([para('one', { folder: 'Notes', folderColor: '#ff0000' }), box, para('three')]));
    await page.locator('.nb-folder-toggle').click();
    const inner = `${FIRST}>1>content`;
    await page.locator('.wiki-accordion-summary').evaluate(el => { el.parentElement.open = true; });
    await pick(page, inner, 1);
    await expect(count(page)).toHaveText('1 SELECTED');
    await expect.poll(() => marked(page)).toEqual(['in2']);
    await press(page, 'up');
    await expect(cell(page, inner, 0)).toHaveText('in2');

    // A Block with a folder keeps none in there.
    await press(page, 'clear');
    await pick(page, FIRST, 0);
    await press(page, 'copy');
    await press(page, 'clear');
    await page.locator('.wiki-accordion-summary').evaluate(el => { el.parentElement.open = true; });
    await pick(page, inner, 0);
    await press(page, 'paste');
    await expect(page.locator(`.nb-cell[data-nb-section="${inner}"]`)).toHaveText(['in2', 'one', 'in1']);
    expect(await page.evaluate(() => window.currentEditorDescData.tabs[0].sections[0].blocks[1].content
        .map(b => [b.content[0], b.folder, b.folderColor]))).toEqual([['in2', null, null], ['one', null, null], ['in1', null, null]]
        .map(([a]) => [a, undefined, undefined]));

    await press(page, 'clear');
    await pick(page, FIRST, 2);
    await cell(page, inner, 2).click();
    await expect(count(page)).toHaveText('2 SELECTED');
    await press(page, 'copy');
    expect(await page.evaluate(() => window.copiedWikiBlocks.map(b => b.type))).toEqual(['accordion', 'paragraph']);
    expect(errors).toEqual([]);
});

test('while Blocks are being selected a control inside one selects it and does nothing else', async ({ page }) => {
    const link = para('[url=https://example.com/]a link[/url]');
    const box = { type: 'accordion', title: 'The box', content: [para('in1')] };
    // A player from another site takes its own clicks.
    await page.route('**/www.youtube-nocookie.com/**', route => route.fulfill({ contentType: 'text/html', body: '<title>A player</title>' }));
    const video = { type: 'youtube', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', width: '50%', align: 'left' };
    const errors = await openNotebook(page, page1([para('one'), link, box, video]));
    await pick(page, FIRST, 0);
    const player = await cell(page, FIRST, 3).locator('iframe').boundingBox();
    await page.mouse.click(player.x + player.width / 2, player.y + player.height / 2);
    await expect(count(page)).toHaveText('2 SELECTED');
    await cell(page, FIRST, 0).click();
    await cell(page, FIRST, 1).getByText('a link').click();
    await page.locator('.wiki-accordion-summary').click();
    await expect(count(page)).toHaveText('3 SELECTED');
    expect(page.url()).toContain('/edit.html');
    expect(await page.locator('.wiki-accordion-wrapper details').evaluate(el => el.open)).toBe(false);
    expect(errors).toEqual([]);
});

test('a paste beside a folder\'s Blocks joins it and is shown, and a cut inside one leaves it whole', async ({ page }) => {
    const inFolder = (text) => para(text, { folder: 'Notes', folderColor: '#ff0000' });
    const errors = await openNotebook(page, page1([inFolder('f1'), inFolder('f2'), inFolder('f3'), para('out')]));
    const folder = page.locator('.nb-folder');
    await expect(cell(page, FIRST, 0)).toBeHidden();
    await folder.locator('.nb-folder-toggle').click();
    await pick(page, FIRST, 3);
    // A folder opens and shuts while Blocks are selected, and the selection stays.
    await folder.locator('.nb-folder-toggle').click();
    await expect(cell(page, FIRST, 0)).toBeHidden();
    await expect(count(page)).toHaveText('1 SELECTED');
    await press(page, 'up');
    await expect(cell(page, FIRST, 2)).toHaveText('out');
    await expect(cell(page, FIRST, 2)).toBeVisible();
    const folders = () => page.evaluate(() => window.currentEditorDescData.tabs[0].sections[0].blocks.map(b => [b.content[0], b.folder || '']));
    expect(await folders()).toEqual([['f1', 'Notes'], ['f2', 'Notes'], ['out', 'Notes'], ['f3', 'Notes']]);
    await press(page, 'cut');
    await expect(folder).toHaveCount(1);
    await expect(folder.locator('.nb-folder-count')).toHaveText('3 blocks');

    // A folder copied into a list that has it shut comes out open.
    await press(page, 'clear');
    await pick(page, FIRST, 0);
    await pick(page, FIRST, 1);
    await press(page, 'copy');
    await press(page, 'clear');
    await pick(page, SECOND, 1);
    await press(page, 'paste');
    await expect(cell(page, SECOND, 2)).toHaveText('f1');
    await expect(cell(page, SECOND, 2)).toBeVisible();
    await expect(cell(page, SECOND, 3)).toBeVisible();
    expect(errors).toEqual([]);
});

test('Blocks that share a frame with their neighbours are cut, moved and pasted with it drawn right', async ({ page }) => {
    const errors = await openNotebook(page, page1([para('one'), person('Ann'), person('Ben'), person('Cy')]));
    // The frames on the page, each with who is in it, and the Blocks outside them.
    const groups = () => page.locator('#system-overview-sec-0').evaluate(box => {
        const name = (el) => window.currentEditorDescData.tabs[0].sections[0].blocks[Number(el.dataset.nbIndex)].name || 'one';
        return Array.from(box.querySelectorAll('.collaborator-grid, .nb-cell'))
            .filter(el => !el.parentElement.closest('.collaborator-grid'))
            .map(el => (el.matches('.nb-cell') ? name(el) : Array.from(el.querySelectorAll('.nb-cell')).map(name)));
    });
    expect(await groups()).toEqual(['one', ['Ann', 'Ben', 'Cy']]);
    await pick(page, FIRST, 3);
    await press(page, 'up');
    expect(await groups()).toEqual(['one', ['Ann', 'Cy', 'Ben']]);
    await press(page, 'cut');
    expect(await groups()).toEqual(['one', ['Ann', 'Ben']]);
    await cell(page, FIRST, 0).click();
    await press(page, 'paste');
    expect(await groups()).toEqual(['one', ['Cy', 'Ann', 'Ben']]);
    // Another kind of Block moved in among them parts the frame in two.
    await press(page, 'clear');
    await pick(page, FIRST, 0);
    await press(page, 'down');
    expect(await groups()).toEqual([['Cy'], 'one', ['Ann', 'Ben']]);
    await press(page, 'up');
    expect(await groups()).toEqual(['one', ['Cy', 'Ann', 'Ben']]);
    await cell(page, FIRST, 0).click();
    await pick(page, FIRST, 1);
    // The whole group gone leaves no empty frame behind.
    await cell(page, FIRST, 2).click();
    await cell(page, FIRST, 3).click();
    await press(page, 'cut');
    await expectList(page, FIRST, ['one']);
    expect(await groups()).toEqual(['one']);
    expect(errors).toEqual([]);
});

test('Enter selects the focused Block once one is selected, and opens it when none is', async ({ page }) => {
    const errors = await openNotebook(page, page1(FIVE));
    await pick(page, FIRST, 0);
    await cell(page, FIRST, 2).focus();
    await page.keyboard.press('Enter');
    await cell(page, FIRST, 4).focus();
    await page.keyboard.press(' ');
    await expect.poll(() => marked(page)).toEqual(['one', 'three', 'five']);
    await page.keyboard.press('Escape');
    await cell(page, FIRST, 2).focus();
    await page.keyboard.press('Enter');
    await expect(cell(page, FIRST, 2)).toHaveClass(/nb-open/);
    expect(errors).toEqual([]);
});
