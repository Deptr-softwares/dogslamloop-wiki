// The notebook editor's entry tabs: Matchups, Counterplay, Starter Guide, Combos'
// groups and Read First, and the Overview's custom tabs. Each entry's heading is the
// reader's own and a cell of its own: it opens in place into the current editor's
// fields, with its tools on its top edge, and closing it draws it again. Adding,
// moving and deleting an entry draws its tab again. On a phone each entry starts as
// its heading alone. A frozen page opened as the Playground's draft, so no live
// content is read.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const DESC = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'notebook-entries-page.json'), 'utf8'));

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

async function openNotebook(page) {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await seed(page);
    await page.goto('/edit.html?playground', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('body.notebook-on .nb-cell[data-nb-section]');
    return errors;
}

async function showTab(page, label) {
    await page.locator('.nb-bar .manga-select-trigger').click();
    await page.locator('.nb-bar .manga-option', { hasText: label }).first().click();
}

const head = (page, field, index) => page.locator(`.nb-head[data-nb-entries="${field}"][data-nb-entry="${index}"]:not(.nb-open)`);
const openHead = (page) => page.locator('.nb-head.nb-open');
const desc = (page) => page.evaluate(() => JSON.parse(JSON.stringify(window.currentEditorDescData)));
// What a person clicks: the heading's words, clear of its fold button.
async function clickHead(page, field, index) {
    const h = head(page, field, index);
    const title = h.locator('.card-header-title');
    await ((await title.count()) ? title : h).click();
}
// Mid-screen first: near the top, the list can open under the editor's sticky bar,
// and a click meant for it lands on the bar.
async function pickOption(page, scope, label) {
    await scope.evaluate(el => el.scrollIntoView({ block: 'center' }));
    await scope.locator('.manga-select-trigger').click();
    await scope.locator('.manga-option').filter({ hasText: new RegExp(`^\\s*${label}\\s*$`) }).click();
}

// The tab as the notebook drew it, without what the notebook adds, beside the
// reader's own drawing of the same data into the same place. Media is left out: a
// clip's source and still arrive on the page's own schedule. So is what the page's
// later passes add: links on character names and their icons' names, once the
// roster is in, and a Section Box's tab roles.
function readerAndMine(page, tab) {
    return page.evaluate((tab) => {
        const box = document.getElementById(`tab-${tab}`);
        const tidy = (root) => {
            root.querySelectorAll('.nb-add-row, .nb-folder, .nb-entry-fold, .nb-head-blank').forEach(el => el.remove());
            root.querySelectorAll('.nb-cell, a.sc-char-link').forEach(c => c.replaceWith(...c.childNodes));
            root.querySelectorAll('.sc-linked').forEach(el => el.classList.remove('sc-linked'));
            root.querySelectorAll('.text-icon-character').forEach(el => ['alt', 'data-tip'].forEach(a => el.removeAttribute(a)));
            root.querySelectorAll('.sbox-tab').forEach(el => ['role', 'aria-selected', 'tabindex', 'aria-controls'].forEach(a => el.removeAttribute(a)));
            // And a heading's measured width, set once it is laid out (site_utils.js).
            root.querySelectorAll('[style*="--title-words"]').forEach(el => {
                el.style.removeProperty('--title-words');
                if (!el.getAttribute('style')) el.removeAttribute('style');
            });
            // A custom tab's credits join the Overview's, which this leaves out.
            if (tab === 'overview') root.querySelectorAll('.aggregated-contributors-footer').forEach(el => el.remove());
            root.querySelectorAll('*').forEach(el => {
                Array.from(el.attributes).forEach(a => {
                    if (a.name.startsWith('data-nb-') || (a.name === 'tabindex' && el.classList.contains('nb-head'))) el.removeAttribute(a.name);
                });
                el.classList.remove('nb-head', 'nb-section', 'nb-entry-shut', 'nb-folded');
                if (el.getAttribute('class') === '') el.removeAttribute('class');
            });
            root.querySelectorAll('.wiki-media').forEach(el => el.replaceWith(document.createElement('i')));
            return root.innerHTML.replace(/\s+/g, ' ');
        };
        const d = window.currentEditorDescData;
        const mine = tab === 'overview'
            ? Array.from(box.querySelectorAll(':scope > [id^="overview-extra-"]')).map(el => tidy(el.cloneNode(true))).join('|')
            : tidy(box.cloneNode(true));
        // As a reader's page draws: the current editor's marks off. The notebook's own
        // drawing goes back afterwards, for the rest of the test.
        const kept = Array.from(box.childNodes);
        const prior = window.previewBlockAnchor;
        delete window.previewBlockAnchor;
        if (tab === 'overview') {
            box.querySelectorAll(':scope > [id^="overview-extra-"]').forEach(el => el.remove());
            window.drawOverviewExtras(box, d.extras);
        } else if (tab === 'matchups') window.drawMatchupsTab(d);
        else if (tab === 'combos') window.renderDocumentTab('combos', d);
        else window.drawKeyedTab(window.getKeyedSectionByTab(tab), d);
        window.applyInternalStyling();
        if (prior) window.previewBlockAnchor = prior;
        const reader = tab === 'overview'
            ? Array.from(box.querySelectorAll(':scope > [id^="overview-extra-"]')).map(el => tidy(el.cloneNode(true))).join('|')
            : tidy(box.cloneNode(true));
        box.replaceChildren(...kept);
        return { mine, reader };
    }, tab);
}

// --- Drawing ---

test('every entry tab draws as the reader draws it, each heading a cell and each Block a cell', async ({ page }) => {
    const errors = await openNotebook(page);
    const tabs = { Overview: 'overview', Matchups: 'matchups', Counterplay: 'counterplay', 'Starter Guide': 'starterGuide', Combos: 'combos' };
    const marks = {};
    for (const [label, tab] of Object.entries(tabs)) {
        await showTab(page, label);
        marks[tab] = await page.evaluate((tab) => {
            const box = document.getElementById(`tab-${tab}`);
            return {
                heads: Array.from(box.querySelectorAll('.nb-head')).map(h => `${h.dataset.nbEntries}#${h.dataset.nbEntry}`),
                cells: Array.from(box.querySelectorAll('.nb-cell[data-nb-section]')).map(c => `${c.dataset.nbSection}/${c.dataset.nbIndex}`),
                adds: Array.from(box.querySelectorAll('.nb-add-btn')).map(b => b.textContent),
            };
        }, tab);
    }
    expect(marks.matchups).toEqual({
        heads: ['matchups#0', 'matchups#1', 'matchups#2'],
        cells: ['matchups-0/0', 'matchups-0/1', 'matchups-2/0'],
        adds: ['+ Add Block'],
    });
    expect(marks.counterplay.heads).toEqual(['counterplay#0', 'counterplay#1']);
    expect(marks.starterGuide).toEqual({ heads: [], cells: [], adds: ['+ Add Starter Guide Topic'] });
    expect(marks.combos).toEqual({
        heads: ['comboGroups#0', 'comboGroups#1'],
        // The Combo List table's notes are not a list the notebook edits yet.
        cells: ['comboGroups-0/0'],
        adds: ['+ Add Read First', '+ Add Block'],
    });
    expect(marks.overview.heads).toEqual(['extras#0', 'extras#1', 'extras#2']);
    // A custom tab with no title, which the reader draws no heading for.
    await showTab(page, 'Overview');
    await expect(head(page, 'extras', 2)).toHaveText(/^.?Custom Tab with no name$/);

    for (const tab of Object.values(tabs)) {
        const { mine, reader } = await readerAndMine(page, tab);
        expect(mine, `${tab} as the reader draws it`).toBe(reader);
    }
    expect(errors).toEqual([]);
});

test('a heading opened and closed with nothing changed leaves the data and the page as they were', async ({ page }) => {
    const errors = await openNotebook(page);
    await showTab(page, 'Matchups');
    const before = await desc(page);
    await page.evaluate(() => {
        window.__kept = Array.from(document.querySelectorAll('#tab-matchups .card-header-flex, #tab-matchups .nb-cell, #tab-matchups video'));
    });
    // Sky Bender's tier is an old name: shown as today's, and stored as it was.
    await clickHead(page, 'matchups', 1);
    await expect(openHead(page).locator('select[data-nb-field="tier"]')).toHaveValue('Hopeless');
    await expect(openHead(page).locator('input[data-nb-field="opponent"]')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(openHead(page)).toHaveCount(0);
    await expect(head(page, 'matchups', 1)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(openHead(page)).toHaveCount(1);
    await openHead(page).locator('[data-nb-tool="done"]').click();
    // A tier no longer offered (Vessel's "Even") is offered first, as it is.
    await clickHead(page, 'matchups', 2);
    await expect(openHead(page).locator('select[data-nb-field="tier"]')).toHaveValue('Even');
    expect(await openHead(page).locator('select[data-nb-field="tier"] option').first().textContent()).toBe('Even');
    await page.keyboard.press('Escape');

    expect(await desc(page)).toEqual(before);
    expect(await page.evaluate(() => window.__kept.every(el => el.isConnected))).toBe(true);
    expect(await page.evaluate(() => document.getElementById('btn-undo').disabled)).toBe(true);
    expect(errors).toEqual([]);
});

// --- Editing a heading ---

test('a renamed matchup is drawn again from its data, keeping its Blocks and its clip', async ({ page }) => {
    const errors = await openNotebook(page);
    await showTab(page, 'Matchups');
    await page.evaluate(() => {
        window.__kept = Array.from(document.querySelectorAll('#tab-matchups > section:first-of-type .nb-cell, #tab-matchups > section:first-of-type video'));
    });
    expect(await page.evaluate(() => window.__kept.length)).toBe(3);
    await clickHead(page, 'matchups', 0);
    await openHead(page).locator('input[data-nb-field="opponent"]').fill('Crow Charmer II');
    await pickOption(page, openHead(page), 'Disadvantage');
    // The result shows when it closes, as a Block's does.
    await expect(page.locator('#tab-matchups > section').first().locator('.card-header-title')).toHaveCount(0);
    await openHead(page).locator('[data-nb-tool="done"]').click();

    const card = page.locator('#tab-matchups > section').first();
    await expect(card.locator('.card-header-title')).toHaveText('vs. Crow Charmer II');
    await expect(card.locator('.card-tier-label')).toHaveText('Disadvantage');
    expect(await page.evaluate(() => [window.currentEditorDescData.matchups[0].opponent, window.currentEditorDescData.matchups[0].tier]))
        .toEqual(['Crow Charmer II', 'Disadvantage']);
    // Its Blocks' box takes the id the reader gives the new name.
    await expect(card.locator(':scope > div[id]')).toHaveAttribute('id', 'matchup-content-Crow-Charmer-II');
    expect(await page.evaluate(() => window.__kept.every(el => el.isConnected))).toBe(true);
    const { mine, reader } = await readerAndMine(page, 'matchups');
    expect(mine).toBe(reader);
    // The heading drawn again is a cell again.
    await clickHead(page, 'matchups', 0);
    await expect(openHead(page).locator('input[data-nb-field="opponent"]')).toHaveValue('Crow Charmer II');
    await page.keyboard.press('Escape');
    expect(errors).toEqual([]);
});

test('a topic\'s importance, a group\'s title and a custom tab\'s title open in place and draw again', async ({ page }) => {
    const errors = await openNotebook(page);
    await showTab(page, 'Counterplay');
    await clickHead(page, 'counterplay', 1);
    await expect(openHead(page).locator('label', { hasText: 'Importance' })).toBeVisible();
    // An importance not on offer is offered first, as it is.
    await expect(openHead(page).locator('select[data-nb-field="importance"]')).toHaveValue('Sometimes');
    expect(await openHead(page).locator('select[data-nb-field="importance"] option').first().textContent()).toBe('Sometimes');
    await openHead(page).locator('input[data-nb-field="topic"]').fill('Zoning Out');
    await pickOption(page, openHead(page), 'Situational');
    await openHead(page).locator('[data-nb-tool="done"]').click();
    await expect(page.locator('#tab-counterplay > section').nth(1).locator('.card-header-title')).toHaveText('Zoning Out');
    await expect(page.locator('#tab-counterplay > section').nth(1).locator('.card-tier-label')).toHaveText('Situational');

    await showTab(page, 'Combos');
    await clickHead(page, 'comboGroups', 1);
    await openHead(page).locator('input[data-nb-field="title"]').fill('Mixups and Resets');
    await openHead(page).locator('[data-nb-tool="done"]').click();
    await expect(page.locator('#tab-combos > h3.combo-group-title').nth(1)).toContainText('Mixups and Resets');

    await showTab(page, 'Overview');
    await clickHead(page, 'extras', 0);
    await openHead(page).locator('input[data-nb-field="title"]').fill('Neutral');
    // Another Block, clicked while the heading is open: its list is drawn again with
    // the new title, and the Block still opens.
    await page.locator('.nb-cell[data-nb-section="extra-0"][data-nb-index="1"]').click();
    await expect(page.locator('.nb-cell.nb-open[data-nb-section="extra-0"][data-nb-index="1"]')).toHaveCount(1);
    await expect(page.locator('#overview-extra-0 h3.strategy-title')).toContainText('Neutral');

    const d = await desc(page);
    expect([d.counterplay[1].topic, d.counterplay[1].importance, d.comboGroups[1].title, d.extras[0].title])
        .toEqual(['Zoning Out', 'Situational', 'Mixups and Resets', 'Neutral']);
    for (const tab of ['counterplay', 'combos']) {
        const { mine, reader } = await readerAndMine(page, tab);
        expect(mine, tab).toBe(reader);
    }
    expect(errors).toEqual([]);
});

// --- The same data as today's editor ---

// Today's editor in the Playground: its strip, its fields, its Add and its reorder.
async function todaysMatchups(page) {
    await seed(page, false);
    await page.goto('/edit.html?playground', { waitUntil: 'domcontentloaded' });
    await page.locator('#edit-nav-matchups').click();
    const box = page.locator('#matchup-editor-container .block-editor-container-tight');
    await box.locator('input.editor-input').fill('Crow Charmer II');
    await box.locator('select.editor-select').evaluate(el => {
        el.value = 'Disadvantage';
        el.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await page.locator('#interactive-builder .sub-tabs-action', { hasText: '+ ADD MATCHUP' }).click();
    await page.locator('#interactive-builder .daw-tab-move-btn[data-reorder-dir="-1"]').click();
    await page.locator('#interactive-builder .sub-tab-item').nth(1).locator('.sub-tab-remove').click();
    await page.locator('#editor-modal-confirm').click();
    await page.evaluate(() => window.triggerManualSync());
    return (await desc(page)).matchups;
}

test('renaming, a tier, adding, moving and deleting a matchup give the data today\'s editor gives', async ({ browser }) => {
    const today = await todaysMatchups(await browser.newPage());

    const page = await browser.newPage();
    const errors = await openNotebook(page);
    await showTab(page, 'Matchups');
    await clickHead(page, 'matchups', 0);
    await openHead(page).locator('input[data-nb-field="opponent"]').fill('Crow Charmer II');
    await pickOption(page, openHead(page), 'Disadvantage');
    await openHead(page).locator('[data-nb-tool="done"]').click();
    await clickHead(page, 'matchups', 2);
    await page.locator('[data-nb-add-entry="matchups"]', { hasText: 'here' }).click();
    await expect(openHead(page).locator('input[data-nb-field="opponent"]')).toHaveValue('New Character');
    await openHead(page).locator('[data-nb-tool="up"]').click();
    await expect(openHead(page)).toHaveAttribute('data-nb-entry', '2');
    await expect(openHead(page).locator('[data-nb-tool="up"]')).toBeFocused();
    await openHead(page).locator('[data-nb-tool="done"]').click();
    await clickHead(page, 'matchups', 1);
    await openHead(page).locator('[data-nb-tool="delete"]').click();
    await page.locator('#editor-modal-confirm').click();
    await expect(page.locator('#tab-matchups > section')).toHaveCount(3);

    expect((await desc(page)).matchups).toEqual(today);
    expect(today.map(m => m.opponent)).toEqual(['Crow Charmer II', 'New Character', 'Vessel']);
    const { mine, reader } = await readerAndMine(page, 'matchups');
    expect(mine).toBe(reader);
    expect(errors).toEqual([]);
});

test('a new topic, group and custom tab are the ones today\'s editor adds', async ({ page }) => {
    const errors = await openNotebook(page);
    await showTab(page, 'Starter Guide');
    await page.locator('[data-nb-add-entry="starterGuide"]').click();
    await expect(openHead(page).locator('input[data-nb-field="topic"]')).toBeFocused();
    await showTab(page, 'Counterplay');
    await clickHead(page, 'counterplay', 1);
    await page.locator('[data-nb-add-entry="counterplay"]').click();
    await showTab(page, 'Combos');
    await clickHead(page, 'comboGroups', 0);
    await page.locator('[data-nb-add-entry="comboGroups"]').click();
    await showTab(page, 'Overview');
    await clickHead(page, 'extras', 1);
    await page.locator('[data-nb-add-entry="extras"]').click();
    await openHead(page).locator('[data-nb-tool="done"]').click();

    const d = await desc(page);
    const made = await page.evaluate(() => ['starterGuide', 'counterplay', 'comboGroups', 'extras'].map(f => window.newEntryData(f)));
    expect([d.starterGuide[0], d.counterplay[2], d.comboGroups[1], d.extras[2]]).toEqual(made);
    // Today's editor's own words, from before both called one function.
    expect(made).toEqual([
        { topic: 'New Starter Guide Topic', content: [], author: '' },
        { topic: 'New Counterplay', content: [], author: '', importance: 'Moderate' },
        { title: 'New Group', content: [] },
        { title: 'New Tab', content: [] },
    ]);
    expect(d.comboGroups.map(g => g.title)).toEqual(['True Combos', 'New Group', 'Mixups']);
    // Read First's Add, made again with each tab drawn again, is there once.
    await expect(page.locator('#tab-combos .nb-add-missing')).toHaveCount(1);
    expect(errors).toEqual([]);
});

// --- Read First, Blocks inside entries ---

test('Read First, drawn only once it has a Block, gets its first Block from where it would be', async ({ page }) => {
    const errors = await openNotebook(page);
    await showTab(page, 'Combos');
    await page.locator('#tab-combos .nb-add-missing [data-nb-add]').click();
    await page.locator('.nb-add-menu [data-nb-add-type="paragraph"]').click();
    await expect(page.locator('#combos-intro-content .nb-cell.nb-open')).toHaveCount(1);
    await page.locator('.nb-cell.nb-open textarea').first().fill('Read this first.');
    await page.locator('.nb-cell.nb-open [data-nb-tool="done"]').click();
    await expect(page.locator('#tab-combos > section.combo-intro')).toContainText('Read this first.');
    await expect(page.locator('#tab-combos .nb-add-missing')).toHaveCount(0);
    expect((await desc(page)).comboIntro.map(b => b.content)).toEqual([['Read this first.']]);

    // A Block into an empty matchup, and the last one out of it again.
    await showTab(page, 'Matchups');
    await page.locator('#tab-matchups > section').nth(1).locator('[data-nb-add]').click();
    await page.locator('.nb-add-menu [data-nb-add-type="paragraph"]').click();
    await page.locator('.nb-cell.nb-open textarea').first().fill('A Sky Bender note.');
    await page.locator('.nb-cell.nb-open [data-nb-tool="done"]').click();
    await expect(page.locator('#tab-matchups > section').nth(1)).toContainText('A Sky Bender note.');
    expect((await desc(page)).matchups[1].content.map(b => b.content)).toEqual([['A Sky Bender note.']]);
    let { mine, reader } = await readerAndMine(page, 'matchups');
    expect(mine).toBe(reader);
    await page.locator('#tab-matchups > section').nth(1).locator('.nb-cell').click();
    await page.locator('.nb-cell.nb-open [data-nb-tool="delete"]').click();
    await page.locator('#editor-modal-confirm').click();
    await expect(page.locator('#tab-matchups > section').nth(1)).toContainText('No notes recorded for this matchup.');
    ({ mine, reader } = await readerAndMine(page, 'matchups'));
    expect(mine).toBe(reader);
    expect(errors).toEqual([]);
});

// --- Undo ---

test('Undo walks back through heading edits, adds, moves and deletes to the page as it was', async ({ page }) => {
    const errors = await openNotebook(page);
    const start = await desc(page);
    await showTab(page, 'Matchups');
    await clickHead(page, 'matchups', 0);
    await openHead(page).locator('input[data-nb-field="opponent"]').fill('Renamed');
    await openHead(page).locator('[data-nb-tool="done"]').click();
    await clickHead(page, 'matchups', 0);
    await openHead(page).locator('[data-nb-tool="down"]').click();
    await page.locator('[data-nb-add-entry="matchups"]', { hasText: 'here' }).click();
    await openHead(page).locator('[data-nb-tool="delete"]').click();
    await page.locator('#editor-modal-confirm').click();
    await showTab(page, 'Overview');
    await clickHead(page, 'extras', 1);
    await openHead(page).locator('[data-nb-tool="delete"]').click();
    await page.locator('#editor-modal-confirm').click();
    const end = await desc(page);
    expect(end.matchups.map(m => m.opponent)).toEqual(['Sky Bender', 'Renamed', 'Vessel']);
    expect(end.extras.map(e => e.title)).toEqual(['Neutral Notes', '']);

    // rename, move, add, delete, delete
    for (let i = 0; i < 4; i++) await page.locator('#btn-undo').click();
    expect((await desc(page)).matchups.map(m => m.opponent)).toEqual(['Renamed', 'Sky Bender', 'Vessel']);
    await page.locator('#btn-undo').click();
    await expect(page.locator('#btn-undo')).toBeDisabled();
    expect(await desc(page)).toEqual(start);
    for (let i = 0; i < 5; i++) await page.locator('#btn-redo').click();
    expect(await desc(page)).toEqual(end);
    await showTab(page, 'Matchups');
    const { mine, reader } = await readerAndMine(page, 'matchups');
    expect(mine).toBe(reader);

    // The draft keeps it.
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('body.notebook-on .nb-cell[data-nb-section]');
    expect(await desc(page)).toEqual(end);
    expect(errors).toEqual([]);
});

// --- Dragging ---

test('an open heading is dragged by its handle to another place among the entries', async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 2400 });
    const errors = await openNotebook(page);
    await showTab(page, 'Matchups');
    await clickHead(page, 'matchups', 0);
    const handle = openHead(page).locator('[data-nb-tool="drag"]');
    const box = await handle.boundingBox();
    const last = await page.locator('#tab-matchups > section').nth(2).boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + 10, last.y + last.height - 5, { steps: 8 });
    await expect(page.locator('.nb-drop-line')).toHaveCount(1);
    await page.mouse.up();
    await expect(openHead(page)).toHaveAttribute('data-nb-entry', '2');
    expect((await desc(page)).matchups.map(m => m.opponent)).toEqual(['Sky Bender', 'Vessel', 'Crow Charmer']);
    expect(errors).toEqual([]);
});

// --- Phone and computer ---

test.describe('on a phone', () => {
test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });
test('each entry starts as its heading, a tap shows the rest, and nothing is too small or too wide', async ({ page }) => {
    const errors = await openNotebook(page);
    await showTab(page, 'Matchups');
    const shown = () => page.evaluate(() => Array.from(document.querySelectorAll('#tab-matchups > section'))
        .map(s => !!s.querySelector(':scope > div[id]').getClientRects().length));
    expect(await shown()).toEqual([false, false, false]);
    // A shut card is its heading alone, with no rule under it.
    const rule = () => head(page, 'matchups', 0).evaluate(el => getComputedStyle(el).borderBottomWidth);
    expect(await rule()).toBe('0px');
    const fold = head(page, 'matchups', 0).locator('.nb-entry-fold');
    await expect(fold).toHaveAttribute('aria-expanded', 'false');
    await fold.tap();
    expect(await shown()).toEqual([true, false, false]);
    expect(await rule()).toBe('1px');
    await expect(fold).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('#tab-matchups video')).toBeVisible();

    // A tap on the heading opens it, and the open heading's controls are big enough.
    await head(page, 'matchups', 1).locator('.card-header-title').tap();
    await expect(openHead(page)).toHaveCount(1);
    expect(await shown()).toEqual([true, true, false]);
    // What is shown stays shown through an Undo.
    await openHead(page).locator('input[data-nb-field="opponent"]').fill('Sky Bender II');
    await openHead(page).locator('[data-nb-tool="done"]').tap();
    await page.locator('#btn-undo').tap();
    await expect(page.locator('#tab-matchups > section').nth(1).locator('.card-header-title')).toHaveText('vs. Sky Bender');
    expect(await shown()).toEqual([true, true, false]);
    await head(page, 'matchups', 1).locator('.card-header-title').tap();
    const small = await page.evaluate(() => Array.from(document.querySelectorAll(
        '.nb-head.nb-open :is(button, input, select, .manga-select-trigger), .nb-add-row button, .nb-entry-fold'))
        .filter(el => el.getClientRects().length)
        .map(el => el.getBoundingClientRect())
        .filter(r => r.width < 24 || r.height < 24).length);
    expect(small).toBe(0);
    for (const label of ['Matchups', 'Counterplay', 'Combos', 'Overview']) {
        await showTab(page, label);
        const wide = await page.evaluate(() => {
            const pane = document.querySelector('.live-preview-pane');
            return pane.scrollWidth - pane.clientWidth;
        });
        expect(wide, `${label} scrolls sideways`).toBeLessThanOrEqual(0);
    }
    // Combos' groups fold too, and a custom tab.
    await showTab(page, 'Combos');
    expect(await page.locator('#tab-combos > .combo-group').first().isVisible()).toBe(false);
    await showTab(page, 'Overview');
    expect(await page.locator('#overview-extra-0 > section > div').isVisible()).toBe(false);
    // One with no title folds whole, leaving its row.
    expect(await page.locator('#overview-extra-2 > section').isVisible()).toBe(false);
    await expect(head(page, 'extras', 2)).toBeVisible();
    expect(errors).toEqual([]);
});
});

test('on a computer every entry shows in full, with no fold buttons', async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
    const errors = await openNotebook(page);
    for (const label of ['Matchups', 'Counterplay', 'Combos', 'Overview']) {
        await showTab(page, label);
        const hidden = await page.evaluate(() => {
            const tab = document.querySelector('#standard-preview-container > [id^="tab-"]:not(.hidden)');
            return {
                folds: Array.from(tab.querySelectorAll('.nb-entry-fold')).filter(b => b.getClientRects().length).length,
                cells: Array.from(tab.querySelectorAll('.nb-cell')).filter(c => !c.getClientRects().length && c.textContent.trim()).length,
            };
        });
        expect(hidden, label).toEqual({ folds: 0, cells: 0 });
    }
    expect(errors).toEqual([]);
});
