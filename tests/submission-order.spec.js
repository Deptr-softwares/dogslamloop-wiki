// A submission puts each entry where its author left it. An entry is sent under its
// own key, and approval adds a new one at the end of its list, so the list's order
// travels as an `order` delta. It was sent only when the list held the same entries
// as before, so an entry added in the middle, or a move made in the same submission
// as an add, a delete or a rename, landed somewhere else once approved. Each test
// drives the editor, collects what Submit sends, applies it to the page as it was
// opened, as approval does, and reads the list back. Frozen pages opened as the
// Playground's draft, so no live content is read.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const fixture = (name) => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', name), 'utf8'));
const ENTRIES = fixture('notebook-entries-page.json');
const MOVES = fixture('notebook-moves-page.json');
const PICTURE = '/medias/portraits/black_death.webp';
const GALLERY = {
    ...fixture('notebook-character-page.json'),
    gallery: [
        { name: 'Launcher', src: PICTURE, alt: 'Launcher', note: '', tags: [] },
        { name: 'Wave', src: PICTURE, alt: 'Wave', note: '', tags: [] },
        { name: 'Taunt', src: PICTURE, alt: 'Taunt', note: '', tags: [] },
    ],
};
const NO_MOVES = { m1s: [], skills: [], specials: [] };

async function open(page, desc, frame = NO_MOVES, notebook = true) {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(({ desc, frame, notebook }) => {
        if (sessionStorage.getItem('nb-seeded')) return;
        sessionStorage.setItem('nb-seeded', '1');
        if (notebook) localStorage.removeItem('dsl_legacy_editor');
        localStorage.setItem('dsl_playground', JSON.stringify({
            timestamp: Date.now(), charId: 'playground', pageType: 'character', tabId: 'overview',
            desc_data: desc, frame_data: frame,
        }));
    }, { desc, frame, notebook });
    await page.goto('/edit.html?playground', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector(notebook ? 'body.notebook-on .nb-cell[data-nb-section]' : '#edit-nav-matchups');
    // The page as it was opened, which Submit compares against: the Playground's own
    // is its blank page.
    await page.evaluate(() => {
        window.originalCloudMasterDesc = JSON.parse(JSON.stringify(window.editorMasterDescData));
        window.originalCloudMasterFrame = JSON.parse(JSON.stringify(window.editorMasterFrameData));
        window.applyEditorModeView();
    });
    return errors;
}

// What Submit sends, applied in turn to the page as it was opened, beside the page
// in the editor.
function submitted(page) {
    return page.evaluate(async () => {
        const deltas = await window.collectEditorDeltas();
        const { newDesc, newFrame } = window.applyDeltaToData(
            window.originalCloudDescData, window.originalCloudFrameData, 'multi', 'batch', deltas);
        return {
            scopes: deltas.map(d => d.scope),
            applied: { desc: newDesc, frame: newFrame },
            editor: JSON.parse(JSON.stringify({ desc: window.currentEditorDescData, frame: window.currentEditorFrameData })),
        };
    });
}

async function showTab(page, label) {
    await page.locator('#nb-tab + .manga-select-wrapper .manga-select-trigger').click();
    await page.locator('#nb-tab + .manga-select-wrapper .manga-option').getByText(label, { exact: true }).click();
}

const head = (page, field, index) => page.locator(`.nb-head[data-nb-entries="${field}"][data-nb-entry="${index}"]:not(.nb-open)`);
const openHead = (page) => page.locator('.nb-head.nb-open');
async function clickHead(page, field, index) {
    const h = head(page, field, index);
    const title = h.locator('.card-header-title');
    await ((await title.count()) ? title : h).click();
}
const opponents = (desc) => (desc.matchups || []).map(m => m.opponent);

test('a matchup added in the middle is there once the submission is applied', async ({ page }) => {
    const errors = await open(page, ENTRIES);
    await showTab(page, 'Matchups');
    await clickHead(page, 'matchups', 0);
    await page.locator('[data-nb-add-entry="matchups"]', { hasText: 'here' }).click();
    await openHead(page).locator('[data-nb-tool="done"]').click();

    const { applied, editor } = await submitted(page);
    expect(opponents(editor.desc)).toEqual(['Crow Charmer', 'New Character', 'Sky Bender', 'Vessel']);
    expect(applied.desc.matchups).toEqual(editor.desc.matchups);
    expect(errors).toEqual([]);
});

test('a move added in the middle is there once the submission is applied', async ({ page }) => {
    const errors = await open(page, MOVES.desc_data, MOVES.frame_data);
    await showTab(page, 'M1s');
    await page.locator('.nb-move[data-nb-tab="m1s"][data-nb-index="0"] .skill-title').click();
    await page.locator('.nb-move.nb-open [data-nb-add-move]').click();
    await page.locator('#new-move-name').fill('Dash');
    await page.locator('#btn-move-confirm').click();
    await page.locator('.nb-cell.nb-open > .nb-tools [data-nb-tool="done"]').click();

    const { applied, editor } = await submitted(page);
    expect(editor.frame.m1s.map(m => m.id)).toEqual(['jab', 'dash', 'sweep', 'kick']);
    expect(applied.frame.m1s).toEqual(editor.frame.m1s);
    expect(errors).toEqual([]);
});

test('a Gallery item added in the middle is there once the submission is applied', async ({ page }) => {
    const errors = await open(page, GALLERY);
    await showTab(page, 'Gallery');
    // Uploading is the network's: the dialog and its checks are real.
    await page.evaluate((src) => { window.uploadWikiMedia = async () => ({ url: src }); }, PICTURE);
    await page.locator('#tab-gallery .nb-head[data-nb-entry="0"]').click();
    await page.locator('#tab-gallery .nb-head.nb-open [data-nb-add-entry="gallery"]').click();
    await page.setInputFiles('#gallery-item-file', { name: 'added.webp', mimeType: 'image/webp', buffer: Buffer.from('fake') });
    await page.fill('#gallery-item-name', 'Between');
    await page.click('#gallery-item-confirm');
    await expect(page.locator('#gallery-item-modal')).toBeHidden();

    const { applied, editor } = await submitted(page);
    expect(editor.desc.gallery.map(i => i.name)).toEqual(['Launcher', 'Between', 'Wave', 'Taunt']);
    expect(applied.desc.gallery).toEqual(editor.desc.gallery);
    expect(errors).toEqual([]);
});

test('a delete and a move in one submission both land', async ({ page }) => {
    const errors = await open(page, ENTRIES);
    await showTab(page, 'Matchups');
    await clickHead(page, 'matchups', 0);
    await openHead(page).locator('[data-nb-tool="delete"]').click();
    await page.locator('#editor-modal-confirm').click();
    await clickHead(page, 'matchups', 1);
    await openHead(page).locator('[data-nb-tool="up"]').click();
    await openHead(page).locator('[data-nb-tool="done"]').click();

    const { applied, editor } = await submitted(page);
    expect(opponents(editor.desc)).toEqual(['Vessel', 'Sky Bender']);
    expect(applied.desc.matchups).toEqual(editor.desc.matchups);
    expect(errors).toEqual([]);
});

test('a renamed matchup keeps its place', async ({ page }) => {
    // A submission knows a matchup by its opponent, so a rename is sent as the old one
    // gone and a new one added.
    const errors = await open(page, ENTRIES);
    await showTab(page, 'Matchups');
    await clickHead(page, 'matchups', 1);
    await openHead(page).locator('input[data-nb-field="opponent"]').fill('Sky Bender II');
    await openHead(page).locator('[data-nb-tool="done"]').click();

    const { applied, editor } = await submitted(page);
    expect(opponents(editor.desc)).toEqual(['Crow Charmer', 'Sky Bender II', 'Vessel']);
    expect(applied.desc.matchups).toEqual(editor.desc.matchups);
    expect(errors).toEqual([]);
});

test('an add at the end and a delete send no order', async ({ page }) => {
    // Approval already leaves the rest where it is, so the submission stays as it was.
    const errors = await open(page, ENTRIES);
    await showTab(page, 'Matchups');
    await clickHead(page, 'matchups', 2);
    await page.locator('[data-nb-add-entry="matchups"]', { hasText: 'here' }).click();
    await openHead(page).locator('[data-nb-tool="done"]').click();
    await clickHead(page, 'matchups', 0);
    await openHead(page).locator('[data-nb-tool="delete"]').click();
    await page.locator('#editor-modal-confirm').click();

    const { scopes, applied, editor } = await submitted(page);
    expect(opponents(editor.desc)).toEqual(['Sky Bender', 'Vessel', 'New Character']);
    expect(scopes).toEqual(['matchup', 'matchup']);
    expect(applied.desc.matchups).toEqual(editor.desc.matchups);
    expect(errors).toEqual([]);
});

test('a list holding an entry with no name sends no order, which approval would refuse', async ({ page }) => {
    // The page's third custom tab has no title, so nothing can name it in an order.
    const errors = await open(page, ENTRIES);
    expect(ENTRIES.extras.map(e => e.title)).toContain('');
    await showTab(page, 'Overview');
    await clickHead(page, 'extras', 0);
    await page.locator('[data-nb-add-entry="extras"]').click();
    await openHead(page).locator('[data-nb-tool="done"]').click();

    const { scopes, editor } = await submitted(page);
    expect(editor.desc.extras).toHaveLength(4);
    expect(scopes).toEqual(['extra']);
    expect(errors).toEqual([]);
});

test('in today\'s editor, a matchup added and moved up is where it was put', async ({ page }) => {
    const errors = await open(page, ENTRIES, NO_MOVES, false);
    await page.locator('#edit-nav-matchups').click();
    await page.locator('#interactive-builder .sub-tabs-action', { hasText: '+ ADD MATCHUP' }).click();
    await page.locator('#interactive-builder .daw-tab-move-btn[data-reorder-dir="-1"]').click();
    await page.evaluate(() => window.triggerManualSync());

    const { applied, editor } = await submitted(page);
    expect(opponents(editor.desc)).toEqual(['Crow Charmer', 'Sky Bender', 'New Character', 'Vessel']);
    expect(applied.desc.matchups).toEqual(editor.desc.matchups);
    expect(errors).toEqual([]);
});
