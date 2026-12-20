// The notebook editor, opened in the Editor Playground: the page
// drawn by the reader's own renderer with each Block a cell, a cell opened in
// place into the Block editor's own form, and the result drawn when it closes,
// with no Sync. The pages are frozen fixtures opened as the Playground's draft
// (its blank page id, which it never fetches), so no live content is read.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const fixture = (name) => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', name), 'utf8'));
const SYSTEM = fixture('notebook-system-page.json');
const CHARACTER = fixture('notebook-character-page.json');
// The system fixture's lists, by the notebook's keys.
const GUIDE = 'sys-0-0';
const EMPTY = 'sys-0-1';
const TEAM = 'sys-1-0';

// Seeded once per test, so a reload keeps what the page itself saved.
async function seed(page, { desc, type, notebook = true }) {
    await page.addInitScript(({ desc, type, notebook }) => {
        if (sessionStorage.getItem('nb-seeded')) return;
        sessionStorage.setItem('nb-seeded', '1');
        if (notebook) localStorage.removeItem('dsl_legacy_editor');
        localStorage.setItem('dsl_playground', JSON.stringify({
            timestamp: Date.now(), charId: 'playground', pageType: type, tabId: 'overview',
            desc_data: desc, frame_data: { m1s: [], skills: [], specials: [] },
        }));
    }, { desc, type, notebook });
}

async function openNotebook(page, desc = SYSTEM, type = 'system') {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await seed(page, { desc, type });
    await page.goto('/edit.html?playground', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('body.notebook-on .nb-cell[data-nb-section]');
    return errors;
}

const cell = (page, section, index) => page.locator(`.nb-cell[data-nb-section="${section}"][data-nb-index="${index}"]`);
// What a person clicks: the Block drawn in the cell. A cell holding only a floated
// picture has no height of its own, and a click on the picture reaches it.
async function clickBlock(page, section, index) {
    const c = cell(page, section, index);
    const drawn = c.locator(':scope > :not(.nb-fold)').first();
    await ((await drawn.count()) ? drawn : c).click();
}
const openCell = (page) => page.locator('.nb-cell.nb-open');
// The fixture's clip has no file: once on screen it becomes the missing-media
// notice, which is shorter, and the page moves under the pointer. Settled first by
// a test that clicks below it.
async function settleClip(page) {
    await cell(page, GUIDE, 9).scrollIntoViewIfNeeded();
    await expect(cell(page, GUIDE, 9).locator('.media-missing-notice')).toBeVisible();
}
const pageData = (page) => page.evaluate(() => JSON.stringify(window.currentEditorDescData));
const guideBlocks = (page) => page.evaluate(() => window.currentEditorDescData.tabs[0].sections[0].blocks);

async function confirmDelete(page) {
    await page.locator('#editor-modal-confirm').click();
}

// --- The switch ---

// Config's switch, which edit.html has too (tests/notebook-edit-page.spec.js).
const theSwitch = (page) => page.locator('#editor-config-modal [data-config-switch]');

test('the switch opens the new editor, its files load only then, and the draft carries over', async ({ page }) => {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await seed(page, { desc: SYSTEM, type: 'system', notebook: false });
    await page.goto('/edit.html?playground', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.currentEditorDescData && document.querySelector('#block-list textarea'));
    expect(await page.evaluate(() => [typeof window.startNotebook,
        document.querySelectorAll('script[src*="notebook"], link[href*="notebook"]').length])).toEqual(['undefined', 0]);

    await page.locator('#btn-editor-config').click();
    await Promise.all([page.waitForEvent('load'), theSwitch(page).click()]);
    await page.waitForSelector('body.notebook-on .nb-cell[data-nb-section]');
    expect(await page.evaluate(() => typeof window.startNotebook)).toBe('function');
    await expect(page.locator('.editor-workspace')).toBeHidden();
    await expect(page.locator('.nb-bar')).toBeVisible();

    await cell(page, GUIDE, 1).click();
    await openCell(page).locator('textarea').first().fill('Written in the notebook.');
    await openCell(page).locator('[data-nb-tool="done"]').click();

    await page.locator('.nb-bar #btn-editor-config').click();
    await Promise.all([page.waitForEvent('load'), theSwitch(page).click()]);
    await page.waitForFunction(() => window.currentEditorDescData && document.querySelector('#block-list textarea'));
    expect(await page.evaluate(() => document.body.classList.contains('notebook-on'))).toBe(false);
    await expect(page.locator('.live-preview-pane')).toContainText('Written in the notebook.');
    expect(errors).toEqual([]);
});

// --- Drawing ---

// Media is left out: a clip's source and still arrive on the page's own schedule.
function bodiesMatch(page, lists) {
    return page.evaluate((lists) => lists.map(({ id, title, ctx, pick }) => {
        const d = window.currentEditorDescData;
        const list = pick.reduce((v, k) => v[k], d);
        const box = document.getElementById(id);
        const mine = box.cloneNode(true);
        mine.querySelectorAll('.nb-folder, .nb-add-first, .nb-fold').forEach(el => el.remove());
        mine.querySelectorAll('.nb-cell').forEach(c => c.replaceWith(...c.childNodes));
        // A custom tab's title is a cell of its own (tests/notebook-entries.spec.js).
        mine.querySelectorAll('.nb-head').forEach(el => {
            Array.from(el.attributes).filter(a => a.name.startsWith('data-nb-') || a.name === 'tabindex').forEach(a => el.removeAttribute(a.name));
            el.classList.remove('nb-head');
        });

        const probe = document.createElement('div');
        probe.id = 'nb-probe';
        box.after(probe);
        const prior = window.previewBlockAnchor;
        delete window.previewBlockAnchor;
        window.populateTextSection('nb-probe', title, list, ctx);
        if (prior) window.previewBlockAnchor = prior;
        window.applyInternalStyling();
        const reader = probe.cloneNode(true);
        probe.remove();

        const tidy = (root) => {
            root.querySelectorAll('.aggregated-contributors-footer').forEach(el => el.remove());
            // A clip that failed is a notice by now, in one drawing and maybe not the other.
            root.querySelectorAll('.wiki-media').forEach(el => {
                if (el.matches('.media-missing-notice') || el.querySelector('video, iframe, .media-missing-notice')) el.replaceWith(document.createElement('i'));
            });
            return root.innerHTML;
        };
        return { id, same: tidy(mine) === tidy(reader), cells: box.querySelectorAll('.nb-cell').length };
    }), lists);
}

test('the notebook draws each list as the reader does, apart from the cells', async ({ page }) => {
    await openNotebook(page);
    const system = await bodiesMatch(page, [
        { id: 'system-guide-sec-0', title: '', ctx: 'system-content', pick: ['tabs', 0, 'sections', 0, 'blocks'] },
        { id: 'system-people-sec-0', title: '', ctx: 'system-content', pick: ['tabs', 1, 'sections', 0, 'blocks'] },
    ]);
    expect(system).toEqual([
        { id: 'system-guide-sec-0', same: true, cells: 11 },
        { id: 'system-people-sec-0', same: true, cells: 4 },
    ]);
    // Collaborator Cards share one grid, the Thanks line its list, each in a cell.
    expect(await page.locator('#system-people-sec-0 .collaborator-grid').count()).toBe(1);
    expect(await page.locator('#system-people-sec-0 .collaborator-grid > .nb-cell').count()).toBe(2);
    expect(await page.locator('#system-people-sec-0 .collaborator-thanks > .nb-cell').count()).toBe(1);
    // One list of credits for the tab, as the reader draws it.
    expect(await page.locator('#tab-guide > .tab-contributors-footer .author-badge').allTextContents()).toEqual(['Writer One', 'Writer Two']);
});

test('a character Overview is drawn by the reader, and every tab is edited here', async ({ page }) => {
    await openNotebook(page, CHARACTER, 'character');
    const lists = await bodiesMatch(page, [
        { id: 'overview-text-subnode', title: 'Character Overview', ctx: '', pick: ['overview'] },
        { id: 'overview-strategy-subnode', title: 'General Strategy', ctx: '', pick: ['strategy'] },
        { id: 'overview-extra-0', title: 'Extra notes', ctx: '', pick: ['extras', 0, 'content'] },
    ]);
    expect(lists.map(l => [l.same, l.cells])).toEqual([[true, 3], [true, 1], [true, 1]]);
    await expect(page.locator('#tab-overview .profile-card')).toBeVisible();

    // No tab is offered as view only (tests/notebook-gallery.spec.js has the Gallery).
    await page.locator('#nb-tab + .manga-select-wrapper .manga-select-trigger').click();
    await expect(page.locator('#nb-tab + .manga-select-wrapper .manga-option').first()).toBeVisible();
    expect(await page.locator('#nb-tab + .manga-select-wrapper .manga-option').allTextContents()).not.toContainEqual(expect.stringContaining('view only'));
    await page.locator('#nb-tab + .manga-select-wrapper .manga-option', { hasText: 'Gallery' }).click();
    await expect(page.locator('#tab-gallery')).toBeVisible();
    await expect(page.locator('#nb-view-only')).toBeHidden();
    await expect(page.locator('#tab-overview')).toBeHidden();
    // Matchups is edited here (tests/notebook-entries.spec.js).
    await page.locator('#nb-tab + .manga-select-wrapper .manga-select-trigger').click();
    await page.locator('#nb-tab + .manga-select-wrapper .manga-option', { hasText: 'Matchups' }).click();
    await expect(page.locator('#tab-matchups .nb-head')).toHaveCount(1);
    await expect(page.locator('#nb-view-only')).toBeHidden();
});

test('an empty General Strategy, which the reader does not draw, gets its first Block where it would be', async ({ page }) => {
    const errors = await openNotebook(page, { ...CHARACTER, strategy: [] }, 'character');
    await expect(page.locator('#overview-strategy-subnode')).toHaveCount(0);
    const add = page.locator('#tab-overview > .profile-top-split + .nb-add-missing [data-nb-add]');
    await expect(add).toHaveText('+ Add General Strategy');
    await add.click();
    await page.locator('.nb-add-menu [data-nb-add-type="paragraph"]').click();
    await expect(page.locator('#overview-strategy-subnode .nb-cell.nb-open')).toHaveCount(1);
    await openCell(page).locator('textarea').first().fill('A first strategy.');
    await openCell(page).locator('[data-nb-tool="done"]').click();
    await expect(page.locator('#overview-strategy-subnode')).toContainText('A first strategy.');
    await expect(page.locator('#tab-overview .nb-add-missing')).toHaveCount(0);
    expect(await page.evaluate(() => window.currentEditorDescData.strategy.map(b => b.content))).toEqual([['A first strategy.']]);
    const lists = await bodiesMatch(page, [{ id: 'overview-strategy-subnode', title: 'General Strategy', ctx: '', pick: ['strategy'] }]);
    expect(lists.map(l => [l.same, l.cells])).toEqual([[true, 1]]);
    expect(errors).toEqual([]);
});

// --- Opening and closing ---

test('closing a Block draws it at once with no Sync, and every other Block stays the same element', async ({ page }) => {
    const errors = await openNotebook(page);
    // The notice is the page's own doing, so it comes before the marks.
    await settleClip(page);
    await page.evaluate(() => {
        document.querySelectorAll('.nb-cell').forEach(c => {
            if (c.dataset.nbIndex === '1' && c.dataset.nbSection === 'sys-0-0') return;
            c.querySelectorAll('*').forEach(el => { el.__kept = true; });
            c.__kept = true;
        });
    });
    await cell(page, GUIDE, 1).click();
    await expect(openCell(page).locator('textarea').first()).toHaveValue('Hold [b]block[/b] to stop a hit.\nPress [M1] to attack.');
    // The page's Undo is the bar's: the cell has no history row of its own.
    await expect(openCell(page).locator('#btn-clear-all, #btn-undo')).toHaveCount(0);
    await openCell(page).locator('textarea').first().fill('An edit with [b]bold[/b].');
    await openCell(page).locator('[data-nb-tool="done"]').click();

    await expect(openCell(page)).toHaveCount(0);
    await expect(cell(page, GUIDE, 1)).toHaveText('An edit with bold.');
    await expect(cell(page, GUIDE, 1).locator('strong.sc-b')).toHaveText('bold');
    expect((await guideBlocks(page))[1].content).toEqual(['An edit with [b]bold[/b].']);

    const kept = await page.evaluate(() => {
        const others = Array.from(document.querySelectorAll('.nb-cell'))
            .filter(c => !(c.dataset.nbIndex === '1' && c.dataset.nbSection === 'sys-0-0'));
        const video = document.querySelector('.nb-cell[data-nb-section="sys-0-0"][data-nb-index="9"] .wiki-media');
        return {
            cells: others.length,
            allKept: others.every(c => c.__kept && Array.from(c.querySelectorAll('*')).every(el => el.__kept)),
            video: !!video && video.__kept === true && video.isConnected,
        };
    });
    expect(kept).toEqual({ cells: 14, allKept: true, video: true });
    expect(errors).toEqual([]);
});

test('a changed credit reaches the tab\'s list of credits when the Block closes', async ({ page }) => {
    await openNotebook(page);
    await clickBlock(page, GUIDE, 3);
    await openCell(page).locator('input[data-field="author"]').fill('Writer Nine');
    await openCell(page).locator('[data-nb-tool="done"]').click();
    await expect(page.locator('#tab-guide > .tab-contributors-footer .author-badge')).toHaveText(['Writer Nine', 'Writer Two']);
});

test('a link in a closed Block opens the Block, not the link', async ({ page }) => {
    await openNotebook(page);
    const before = page.url();
    // A [url] link opens a new tab on the page, so a popup is what would leave.
    const popup = page.waitForEvent('popup', { timeout: 1500 }).catch(() => null);
    await cell(page, GUIDE, 10).locator('a').click();
    await expect(cell(page, GUIDE, 10)).toHaveClass(/nb-open/);
    expect(await popup).toBeNull();
    expect(page.url()).toBe(before);
});

// A form button that draws the form again (a table's +Row) has left the page by the
// time its click reaches the notebook, which read it as a click outside the Block.
test('a button in an open Block that draws its form again leaves the Block open', async ({ page }) => {
    await openNotebook(page);
    await cell(page, GUIDE, 0).click();
    await openCell(page).locator('[data-nb-add]').click();
    await openCell(page).locator('[data-nb-add-type="table"]').click();
    await expect(cell(page, GUIDE, 1)).toHaveClass(/nb-open/);
    const rows = (await guideBlocks(page))[1].rows.length;
    await openCell(page).locator('.btn-table-add-row').click();
    await expect(cell(page, GUIDE, 1)).toHaveClass(/nb-open/);
    expect((await guideBlocks(page))[1].rows.length).toBe(rows + 1);
});

// An open Block beside a picture stays beside it, where the page drew it:
// tests/notebook-open-block.spec.js.

test('leaving within the typing wait keeps what was typed', async ({ page }) => {
    await openNotebook(page);
    await cell(page, GUIDE, 1).click();
    await openCell(page).locator('textarea').first().fill('Typed just before leaving.');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('body.notebook-on .nb-cell[data-nb-section]');
    await expect(cell(page, GUIDE, 1)).toHaveText('Typed just before leaving.');
});

test('a notebook that cannot start says so, and the next visit opens the legacy editor', async ({ page }) => {
    await page.route(/js\/editor\/notebook\/notebook\.js/, route => route.fulfill({ status: 404, body: '' }));
    await seed(page, { desc: SYSTEM, type: 'system' });
    await page.goto('/edit.html?playground', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#editor-alert-msg')).toHaveText('The new editor could not start, so this browser uses the legacy editor from the next reload. To try the new one again, untick Use Legacy Editor in Config.');
    expect(await page.evaluate(() => document.body.classList.contains('notebook-on'))).toBe(false);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('#block-list textarea').first()).toBeVisible({ timeout: 30000 });
    await expect(page.locator('#editor-alert-modal')).toBeHidden();
});

test('a Block whose first field is a dropdown opens with focus in it, so Escape closes it', async ({ page }) => {
    const desc = { tabs: [{ tabId: 'overview', tabLabel: 'Overview', sections: [{ sectionTitle: 'Notes', layout: 'full', blocks: [
        { type: 'divider', style: 'solid', padding: 'normal' },
        { type: 'paragraph', content: ['After the line.'], align: 'left' },
    ] }] }] };
    await openNotebook(page, desc);
    await cell(page, 'sys-0-0', 0).click();
    await expect(cell(page, 'sys-0-0', 0)).toHaveClass(/nb-open/);
    expect(await page.evaluate(() => !!document.activeElement.closest('.nb-cell.nb-open'))).toBe(true);
    await page.keyboard.press('Escape');
    await expect(openCell(page)).toHaveCount(0);
    await expect(cell(page, 'sys-0-0', 0)).toBeFocused();
});

test('Escape and a click elsewhere close the open Block, and a click on another opens that one', async ({ page }) => {
    await openNotebook(page);
    await cell(page, GUIDE, 0).click();
    await expect(cell(page, GUIDE, 0)).toHaveClass(/nb-open/);
    await page.keyboard.press('Escape');
    await expect(openCell(page)).toHaveCount(0);
    await expect(cell(page, GUIDE, 0)).toBeFocused();

    await page.keyboard.press('Enter');
    await expect(cell(page, GUIDE, 0)).toHaveClass(/nb-open/);
    await cell(page, GUIDE, 3).click();
    await expect(cell(page, GUIDE, 3)).toHaveClass(/nb-open/);
    await expect(openCell(page)).toHaveCount(1);
    await expect(cell(page, GUIDE, 0)).toHaveText('First steps');

    await page.locator('#system-guide-sec-0').locator('xpath=..').locator('h2.section-title').click();
    await expect(openCell(page)).toHaveCount(0);
});

test('opening and closing a Block of every type without an edit changes nothing', async ({ page }) => {
    await openNotebook(page);
    const before = await pageData(page);
    const draftBefore = await page.evaluate(() => JSON.parse(localStorage.getItem('dsl_playground')).desc_data);
    await page.locator('.nb-folder-toggle').click();
    for (const [section, count] of [[GUIDE, 11], [TEAM, 4]]) {
        if (section === TEAM) {
            await page.locator('#nb-tab + .manga-select-wrapper .manga-select-trigger').click();
            await page.locator('#nb-tab + .manga-select-wrapper .manga-option', { hasText: 'People' }).click();
        }
        for (let i = 0; i < count; i++) {
            await clickBlock(page, section, i);
            await expect(openCell(page)).toHaveCount(1);
            await openCell(page).locator('[data-nb-tool="done"]').click();
            await expect(openCell(page)).toHaveCount(0);
        }
    }
    expect(await pageData(page)).toBe(before);
    expect(JSON.stringify(await page.evaluate(() => JSON.parse(localStorage.getItem('dsl_playground')).desc_data))).toBe(JSON.stringify(draftBefore));
    await expect(page.locator('#btn-undo')).toBeDisabled();
});

// --- Against today's editor ---

// The same five actions in both editors, on the same page.
test('each action gives the same page data as today\'s editor', async ({ browser }) => {
    test.setTimeout(90000);
    const old = await browser.newPage();
    await seed(old, { desc: SYSTEM, type: 'system', notebook: false });
    await old.goto('/edit.html?playground', { waitUntil: 'domcontentloaded' });
    await old.waitForSelector('#block-list .block-card[data-index="10"]', { state: 'attached' });
    // A card off the Workspace's screen hides its fields until it is scrolled to.
    const card = (i) => old.locator(`#block-list .block-card[data-index="${i}"]`);
    const reach = async (i) => { await card(i).scrollIntoViewIfNeeded(); return card(i); };
    await (await reach(1)).locator('textarea').first().fill('Edited in both.');
    await (await reach(4)).locator('.btn-up').click();
    await (await reach(0)).locator('.btn-insert-below').click();
    await (await reach(6)).locator('.btn-delete').click();
    await confirmDelete(old);
    await (await reach(10)).locator('.block-folder-trigger').click();
    await card(10).locator('.folder-option[data-folder-name="Tips"]').click();
    await old.evaluate(() => window.triggerManualSync());
    const expected = await pageData(old);
    await old.close();

    const page = await browser.newPage();
    await openNotebook(page);
    await settleClip(page);
    const done = () => openCell(page).locator('[data-nb-tool="done"]').click();
    await cell(page, GUIDE, 1).click();
    await openCell(page).locator('textarea').first().fill('Edited in both.');
    await done();
    await cell(page, GUIDE, 4).click();
    await openCell(page).locator('[data-nb-tool="up"]').click();
    await done();
    await cell(page, GUIDE, 0).click();
    await openCell(page).locator('[data-nb-add]').click();
    await openCell(page).locator('[data-nb-add-type="paragraph"]').click();
    await expect(cell(page, GUIDE, 1)).toHaveClass(/nb-open/);
    await done();
    await cell(page, GUIDE, 6).click();
    await openCell(page).locator('[data-nb-tool="delete"]').click();
    await confirmDelete(page);
    await expect(openCell(page)).toHaveCount(0);
    await cell(page, GUIDE, 10).click();
    // Mid-screen first: near the top, the folder list can open under the editor's
    // sticky bar, and a click meant for it lands on the bar.
    await openCell(page).evaluate(el => el.scrollIntoView({ block: 'center' }));
    await openCell(page).locator('.nb-tools .manga-select-trigger').click();
    await openCell(page).locator('.nb-tools .manga-option', { hasText: 'Tips' }).click();
    await expect(openCell(page)).toHaveAttribute('data-nb-index', '9');
    await done();

    expect(JSON.parse(expected).tabs[0].sections[0].blocks.length, 'the old editor did all five').toBe(11);
    expect(await pageData(page)).toBe(expected);
    await page.close();
});

test('Copy puts the same Block under it, and Drag moves it where it is dropped', async ({ page }) => {
    await openNotebook(page);
    const start = await guideBlocks(page);
    await cell(page, GUIDE, 1).click();
    await openCell(page).locator('[data-nb-tool="copy"]').click();
    let now = await guideBlocks(page);
    expect(now.length).toBe(start.length + 1);
    expect(now[2]).toEqual(start[1]);
    await expect(cell(page, GUIDE, 2)).toContainText('Hold block to stop a hit.');
    await openCell(page).locator('[data-nb-tool="done"]').click();

    // Block 4 (the paragraph beside the picture) dragged above the heading.
    await cell(page, GUIDE, 4).click();
    const handle = await openCell(page).locator('[data-nb-tool="drag"]').boundingBox();
    const target = await cell(page, GUIDE, 0).boundingBox();
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
    await page.mouse.down();
    await page.mouse.move(target.x + 20, target.y + 4, { steps: 8 });
    await page.mouse.up();
    now = await guideBlocks(page);
    expect(now[0].content).toBe('This text sits beside the picture.');
    expect(now[1].content).toBe('First steps');
    await expect(openCell(page)).toHaveAttribute('data-nb-index', '0');
});

// --- Undo, Redo and the draft ---

test('Undo and Redo give back the page data exactly, and the draft keeps every change', async ({ page }) => {
    await openNotebook(page);
    const states = [await pageData(page)];
    await cell(page, GUIDE, 1).click();
    await openCell(page).locator('textarea').first().fill('Step one.');
    await openCell(page).locator('[data-nb-tool="done"]').click();
    states.push(await pageData(page));
    await cell(page, GUIDE, 3).click();
    await openCell(page).locator('[data-nb-tool="down"]').click();
    states.push(await pageData(page));
    await openCell(page).locator('[data-nb-tool="delete"]').click();
    await confirmDelete(page);
    await expect(openCell(page)).toHaveCount(0);
    states.push(await pageData(page));
    expect(new Set(states).size).toBe(4);
    expect(await page.evaluate(() => JSON.stringify(JSON.parse(localStorage.getItem('dsl_playground')).desc_data))).toBe(states[3]);

    for (let at = 2; at >= 0; at--) {
        await page.locator('#btn-undo').click();
        await expect.poll(() => pageData(page)).toBe(states[at]);
    }
    await expect(page.locator('#btn-undo')).toBeDisabled();
    await expect(cell(page, GUIDE, 1)).toContainText('Hold block to stop a hit.');

    // Ctrl+Y from the page, as in the Workspace.
    await cell(page, GUIDE, 0).focus();
    await page.keyboard.press('Control+y');
    await expect.poll(() => pageData(page)).toBe(states[1]);
    await expect(cell(page, GUIDE, 1)).toHaveText('Step one.');

    // The page opens again from the draft.
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('body.notebook-on .nb-cell[data-nb-section]');
    await expect(cell(page, GUIDE, 1)).toHaveText('Step one.');
});

// --- Folders and adding ---

test('a folder is a row with its name, colour and count, and shut it hides its Blocks', async ({ page }) => {
    await openNotebook(page);
    const row = page.locator('#system-guide-sec-0 .nb-folder');
    await expect(row).toHaveCount(1);
    await expect(row.locator('.nb-folder-name')).toHaveText('Tips');
    await expect(row.locator('.nb-folder-count')).toHaveText('2 blocks');
    const edge = await row.locator('.nb-folder-toggle').evaluate(el => getComputedStyle(el).borderLeftColor);
    expect(edge).toBe('rgb(34, 197, 94)');
    await expect(cell(page, GUIDE, 7)).toBeHidden();
    await expect(cell(page, GUIDE, 8)).toBeHidden();

    await row.locator('.nb-folder-toggle').click();
    await expect(row.locator('.nb-folder-toggle')).toHaveAttribute('aria-expanded', 'true');
    await expect(cell(page, GUIDE, 7)).toHaveText('Folded one.');
    await expect(cell(page, GUIDE, 8)).toBeVisible();
    await row.locator('.nb-folder-toggle').click();
    await expect(cell(page, GUIDE, 7)).toBeHidden();
});

test('inside a folder a Block opens with its fields, and one moved or added there joins it', async ({ page }) => {
    await openNotebook(page);
    await page.locator('#system-guide-sec-0 .nb-folder-toggle').click();
    await cell(page, GUIDE, 7).click();
    await expect(openCell(page).locator('textarea').first()).toBeVisible();
    await expect(openCell(page).locator('textarea').first()).toHaveValue('Folded one.');
    await openCell(page).locator('[data-nb-add]').click();
    await openCell(page).locator('[data-nb-add-type="paragraph"]').click();
    await openCell(page).locator('[data-nb-tool="done"]').click();
    let blocks = await guideBlocks(page);
    expect(blocks.slice(7, 10).map(b => b.folder)).toEqual(['Tips', 'Tips', 'Tips']);
    await expect(page.locator('#system-guide-sec-0 .nb-folder')).toHaveCount(1);
    await expect(page.locator('#system-guide-sec-0 .nb-folder-count')).toHaveText('3 blocks');

    // Shut, then the last paragraph moved up into it: it joins, and stays in sight.
    await page.locator('#system-guide-sec-0 .nb-folder-toggle').click();
    await expect(cell(page, GUIDE, 7)).toBeHidden();
    await clickBlock(page, GUIDE, 11);
    await openCell(page).locator('[data-nb-tool="up"]').click();
    await openCell(page).locator('[data-nb-tool="up"]').click();
    blocks = await guideBlocks(page);
    expect(blocks[9].content).toBe('The last [url=https://example.invalid/away]paragraph[/url].');
    expect(blocks[9].folder).toBe('Tips');
    await expect(openCell(page)).toBeVisible();
    await expect(openCell(page)).toHaveAttribute('data-nb-index', '9');
    // Its folder opened, so it is still there once closed.
    await openCell(page).locator('[data-nb-tool="done"]').click();
    await expect(page.locator('#system-guide-sec-0 .nb-folder-toggle')).toHaveAttribute('aria-expanded', 'true');
    await expect(cell(page, GUIDE, 9)).toBeVisible();
});

test('an empty list takes a first Block, which opens to be written in', async ({ page }) => {
    await openNotebook(page);
    const add = page.locator('#system-guide-sec-1 [data-nb-add]');
    await expect(add).toBeVisible();
    await add.click();
    await page.locator('#system-guide-sec-1 [data-nb-add-type="heading"]').click();
    await expect(cell(page, EMPTY, 0)).toHaveClass(/nb-open/);
    await openCell(page).locator('.block-heading-input').fill('A new heading');
    await openCell(page).locator('[data-nb-tool="done"]').click();
    await expect(cell(page, EMPTY, 0).locator('h3')).toHaveText('A new heading');
    expect(await page.evaluate(() => window.currentEditorDescData.tabs[0].sections[1].blocks.map(b => [b.type, b.content])))
        .toEqual([['heading', 'A new heading']]);
});

test('a Collaborator edited in a cell stays in its grid', async ({ page }) => {
    await openNotebook(page);
    await page.locator('#nb-tab + .manga-select-wrapper .manga-select-trigger').click();
    await page.locator('#nb-tab + .manga-select-wrapper .manga-option', { hasText: 'People' }).click();
    await cell(page, TEAM, 1).click();
    await openCell(page).locator('input[data-field="name"]').fill('Card Renamed');
    await openCell(page).locator('[data-nb-tool="done"]').click();
    await expect(page.locator('#system-people-sec-0 .collaborator-grid > .nb-cell')).toHaveCount(2);
    await expect(page.locator('#system-people-sec-0 .collaborator-grid .collaborator-name').nth(1)).toHaveText('Card Renamed');
    await expect(page.locator('#system-people-sec-0 .collaborator-thanks > .nb-cell')).toHaveCount(1);
});

// --- On a phone ---

test.describe('on a phone', () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

    test('the first Block is on the first screen, nothing scrolls sideways, every control is 24px, and taps work', async ({ page }) => {
        await openNotebook(page);
        const first = await cell(page, GUIDE, 0).boundingBox();
        expect(first.y + first.height).toBeLessThan(844);

        await cell(page, GUIDE, 1).tap();
        await expect(cell(page, GUIDE, 1)).toHaveClass(/nb-open/);
        const small = await page.evaluate(() => Array.from(document.querySelectorAll(
            '.nb-cell.nb-open :is(button, select, input, textarea, [role="combobox"])'))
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

        await openCell(page).locator('[data-nb-tool="down"]').tap();
        expect((await guideBlocks(page))[2].content).toEqual(['Hold [b]block[/b] to stop a hit.', 'Press [M1] to attack.']);
        await openCell(page).locator('[data-nb-tool="done"]').tap();
        await expect(openCell(page)).toHaveCount(0);
    });

    // The owner's pick: the reader's profile card comes first on a phone and pushed
    // the Overview's Blocks below the first screen on 24 of 26 live characters.
    test('a character\'s profile card folds into a row, so the Overview comes first', async ({ page }) => {
        await openNotebook(page, CHARACTER, 'character');
        const toggle = page.locator('.nb-profile-toggle');
        await expect(toggle).toBeVisible();
        await expect(toggle).toHaveAttribute('aria-expanded', 'false');
        await expect(page.locator('#tab-overview .profile-card')).toBeHidden();
        const first = await cell(page, 'overview', 0).boundingBox();
        expect(first.y + first.height).toBeLessThan(844);

        await toggle.tap();
        await expect(page.locator('#tab-overview .profile-card')).toBeVisible();
        await expect(toggle).toHaveAttribute('aria-expanded', 'true');
        await toggle.tap();
        await expect(page.locator('#tab-overview .profile-card')).toBeHidden();
    });
});

test('on a computer the profile card stays beside the Overview, with no row', async ({ page }) => {
    await openNotebook(page, CHARACTER, 'character');
    await expect(page.locator('#tab-overview .profile-card')).toBeVisible();
    await expect(page.locator('.nb-profile-toggle')).toBeHidden();
});

test('nothing on the page draws over the open Add Block menu', async ({ page }) => {
    const { openEditor } = require('./helpers/frozen-page');
    const words = text => ({ type: 'paragraph', content: [text], align: 'left' });
    await openEditor(page, { notebook: true, desc: { profile: { stats: [], image: '' }, overview: [words('One.'), words('Two.')], strategy: [], extras: [], matchups: [], counterplay: [] } });
    await page.locator('#tab-overview .is-styled', { hasText: 'One.' }).first().click();
    await page.locator('.nb-cell.nb-open [data-nb-add]').click();
    // The menu hangs past the section, over the rows that add the next ones.
    const under = await page.evaluate(() => [...document.querySelectorAll('.nb-cell.nb-open .nb-add-menu .add-block-btn:not([hidden])')].filter((button) => {
        button.scrollIntoView({ block: 'center' });
        const r = button.getBoundingClientRect();
        return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) !== button;
    }).map(button => button.textContent));
    expect(under).toEqual([]);
});
