// The Changelog tab in both editors (owner, v1.4: "Both editors"). The same steps in
// each give the same data, a card edited from a character's state goes into the one
// changelog the character has, and opening a card to look changes nothing.
//
// Frozen pages opened as the Playground's draft, so no live content is read.
const { test, expect } = require('@playwright/test');
const { readerAndMine } = require('./helpers/notebook');

const words = (text) => [{ type: 'paragraph', content: [text], align: 'left' }];
const CARDS = [
    { title: 'V1.62', author: '', changes: { buffs: [], adjustments: [], nerfs: ['Less knockback'] }, content: words('A small nerf.') },
    { title: 'V1.01', author: '', content: [] },
];
const page62 = (over = {}) => ({
    overview: words('The overview.'), matchups: [], counterplay: [{ topic: 'Zoning', importance: 'High', content: words('Go in.'), author: '' }],
    modeData: { shrine: { overview: words('The shrine overview.') } }, changelog: CARDS, ...over,
});
const FRAME = {
    modes: [{ id: 'base', label: 'Base Kit' }, { id: 'shrine', label: 'Shrine' }],
    m1s: [], skills: [], specials: [], modeData: { shrine: { m1s: [], skills: [], specials: [] } },
};

async function open(page, desc, { notebook, state = null }) {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.setViewportSize({ width: 1400, height: 950 });
    await page.addInitScript(({ desc, frame, notebook }) => {
        if (sessionStorage.getItem('seeded')) return;
        sessionStorage.setItem('seeded', '1');
        if (notebook) localStorage.removeItem('dsl_legacy_editor');
        localStorage.setItem('dsl_playground', JSON.stringify({
            timestamp: Date.now(), charId: 'playground', pageType: 'character', tabId: 'overview', desc_data: desc, frame_data: frame,
        }));
    }, { desc, frame: FRAME, notebook });
    await page.goto('/edit.html?playground', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector(notebook ? 'body.notebook-on .nb-cell[data-nb-section]' : '#edit-nav-changelog');
    // The page as it was opened, which Submit compares against: the Playground's own is
    // its blank page.
    await page.evaluate(() => {
        window.originalCloudMasterDesc = JSON.parse(JSON.stringify(window.editorMasterDescData));
        window.originalCloudMasterFrame = JSON.parse(JSON.stringify(window.editorMasterFrameData));
        window.applyEditorModeView();
    });
    if (state) {
        if (notebook) {
            await page.locator('#nb-state + .manga-select-wrapper .manga-select-trigger').click();
            await page.locator('#nb-state + .manga-select-wrapper .manga-option', { hasText: state }).click();
        } else {
            await page.locator('#editor-mode-bar .character-mode-chip', { hasText: state }).click();
        }
        await expect.poll(() => page.evaluate(() => window.editorActiveMode)).toBe('shrine');
    }
    if (notebook) {
        await page.locator('#nb-tab + .manga-select-wrapper .manga-select-trigger').click();
        await page.locator('#nb-tab + .manga-select-wrapper .manga-option').getByText('Changelog', { exact: true }).click();
    } else await page.locator('#edit-nav-changelog').click();
    await expect(page.locator('#tab-changelog')).toBeVisible();
    return errors;
}

// The character's own changelog, what each state holds of one, and what Submit sends.
const saved = (page) => page.evaluate(async () => {
    const d = JSON.parse(JSON.stringify(window.editorMasterDescData));
    const deltas = JSON.parse(JSON.stringify(await window.collectEditorDeltas()));
    const { newDesc } = window.applyDeltaToData(window.originalCloudMasterDesc, window.originalCloudMasterFrame, 'multi', 'batch', deltas);
    return {
        changelog: d.changelog, intro: d.changelogIntro, state: d.modeData.shrine, deltas,
        applied: { changelog: newDesc.changelog, intro: newDesc.changelogIntro },
    };
});
const titles = (page) => page.locator('#tab-changelog > section:not(.combo-intro) .card-header-title');

// --- The same steps in each editor ---

const EDITORS = {
    legacy: {
        options: { notebook: false },
        addCard: (page) => page.locator('#interactive-builder .sub-tabs-action', { hasText: '+ ADD CARD' }).click(),
        titleField: (page) => page.locator('#changelog-editor-container input[placeholder="V1.01"]'),
        form: (page) => page.locator('#change-list-editor'),
        openCard: (page, title) => page.locator('#interactive-builder .sub-tab', { hasText: title }).click(),
        async addParagraph(page, text) {
            await page.locator('#btn-toggle-add-menu').click();
            await page.locator('#add-block-popup [data-type="paragraph"]').first().click();
            await page.locator('#block-list textarea[data-field="content-array"]').last().fill(text);
        },
        openIntro: (page) => page.locator('#changelog-nav-intro').click(),
        done: (page) => page.evaluate(() => window.triggerManualSync()),
    },
    notebook: {
        options: { notebook: true },
        // From the first card, as the new one goes over it.
        async addCard(page) {
            await page.locator('#tab-changelog .nb-head').first().click();
            await page.locator('#tab-changelog [data-nb-add-entry="changelog"]').click();
        },
        titleField: (page) => page.locator('.nb-head.nb-open input[data-nb-field="title"]'),
        form: (page) => page.locator('.nb-head.nb-open [data-nb-mount="changes"]'),
        openCard: (page, title) => page.locator('#tab-changelog .nb-head', { hasText: title }).click(),
        async addParagraph(page, text) {
            const card = page.locator('#tab-changelog > section[data-nb-unit="changelog"]').first();
            await card.locator('.nb-add-first button').click();
            await page.locator('.nb-add-menu [data-nb-add-type="paragraph"]').click();
            await page.locator('.nb-cell.nb-open textarea[data-field="content-array"]').fill(text);
            await page.keyboard.press('Escape');
        },
        openIntro: (page) => page.locator('#tab-changelog .nb-add-missing button', { hasText: '+ Add Read First' }).click(),
        async done(page) {
            const button = page.locator('.nb-head.nb-open [data-nb-tool="done"]');
            if (await button.count()) await button.click();
        },
    },
};

// What both editors save from the same steps.
const SAVED_CARD = {
    title: 'V1.83', author: '', content: words('The patch moved the power.'),
    changes: { buffs: ['Faster [b]startup[/b]', 'More damage'], adjustments: [], nerfs: ['Longer endlag'] },
};

for (const [name, ed] of Object.entries(EDITORS)) {
    test(`${name}: a new card from a state goes first in the character's changelog, with its title, changes and write-up`, async ({ page }) => {
        const errors = await open(page, page62(), { ...ed.options, state: 'Shrine' });
        await expect(titles(page)).toHaveText(['V1.62', 'V1.01']);

        await ed.addCard(page);
        const title = ed.titleField(page);
        await expect(title).toHaveValue('');
        await expect(title).toHaveAttribute('placeholder', 'V1.01');
        await title.fill('V1.83');

        // Buffs: two lines, the second by Enter, and a blank third.
        const form = ed.form(page);
        await expect(form.locator('.block-type-badge')).toHaveText(['BUFFS', 'ADJUSTMENTS', 'NERFS']);
        await form.locator('#btn-add-buff').click();
        await expect(form.locator('.buff-inp').first()).toBeFocused();
        await page.keyboard.type('Faster [b]startup[/b]');
        await page.keyboard.press('Enter');
        await page.keyboard.type('More damage');
        await page.keyboard.press('Enter');
        await expect(form.locator('.buff-inp')).toHaveCount(3);
        await form.locator('#btn-add-nerf').click();
        await page.keyboard.type('Longer endlag');
        // A line deleted is gone.
        await form.locator('#btn-add-adjustment').click();
        await page.keyboard.type('Gone');
        await form.locator('.btn-del-adjustment').click();
        await page.locator('#editor-modal-confirm').click();
        await expect(form.locator('.adjustment-inp')).toHaveCount(0);

        await ed.done(page);
        await ed.addParagraph(page, 'The patch moved the power.');
        await ed.done(page);

        await expect(titles(page)).toHaveText(['V1.83', 'V1.62', 'V1.01']);
        const first = page.locator('#tab-changelog > section').first();
        await expect(first.locator('.playstyle-item-text')).toHaveText(['Faster startup', 'More damage', 'Longer endlag']);
        await expect(first).toContainText('The patch moved the power.');

        const got = await saved(page);
        expect(got.changelog.map(c => c.title)).toEqual(['V1.83', 'V1.62', 'V1.01']);
        expect(got.changelog[0]).toEqual(SAVED_CARD);
        expect(got.state, 'nothing of it in the state').not.toHaveProperty('changelog');
        // One card and the order, under the character and not the state, and approval
        // gives the page as it is in the editor.
        expect(got.deltas.map(d => [d.scope, d.key])).toEqual([['changelog', 'V1.83'], ['order', 'desc.changelog']]);
        expect(got.applied.changelog).toEqual(got.changelog);
        expect(errors).toEqual([]);
    });

    test(`${name}: the Read First written from a state is the character's`, async ({ page }) => {
        const errors = await open(page, page62(), { ...ed.options, state: 'Shrine' });
        await ed.openIntro(page);
        if (name === 'legacy') await ed.addParagraph(page, 'A short history.');
        else {
            await page.locator('.nb-add-menu [data-nb-add-type="paragraph"]').click();
            await page.locator('.nb-cell.nb-open textarea[data-field="content-array"]').fill('A short history.');
            await page.keyboard.press('Escape');
        }
        await ed.done(page);
        await expect(page.locator('#tab-changelog > section.combo-intro')).toContainText('A short history.');
        const got = await saved(page);
        expect(got.intro).toHaveLength(1);
        expect(got.intro[0].content).toEqual(['A short history.']);
        expect(got.state).not.toHaveProperty('changelogIntro');
        expect(got.deltas.map(d => [d.scope, d.key])).toEqual([['changelogIntro', 'full']]);
        expect(got.applied.intro).toEqual(got.intro);
        expect(errors).toEqual([]);
    });

    test(`${name}: opening the tab, its cards and their change lists is no change`, async ({ page }) => {
        const errors = await open(page, page62(), ed.options);
        await ed.openCard(page, 'V1.62');
        await expect(ed.form(page).locator('.nerf-inp')).toHaveValue('Less knockback');
        await ed.done(page);
        await ed.openCard(page, 'V1.01');
        await expect(ed.form(page).locator('textarea')).toHaveCount(0);
        // A line added and left blank is no change either.
        await ed.form(page).locator('#btn-add-buff').click();
        await ed.done(page);
        const got = await saved(page);
        expect(got.changelog).toEqual(CARDS);
        expect(got.deltas).toEqual([]);
        expect(errors).toEqual([]);
    });

    test(`${name}: a card whose last line is cleared has no change list`, async ({ page }) => {
        await open(page, page62(), ed.options);
        await ed.openCard(page, 'V1.62');
        await ed.form(page).locator('.nerf-inp').fill('');
        await ed.done(page);
        await expect(page.locator('#tab-changelog .change-list')).toHaveCount(0);
        const got = await saved(page);
        expect(got.changelog[0]).not.toHaveProperty('changes');
        expect(got.deltas.map(d => d.key)).toEqual(['V1.62']);
    });
}

// --- Each editor's own ---

test('legacy: the reorder bar moves a card and adds one after it, from a state', async ({ page }) => {
    const errors = await open(page, page62(), { notebook: false, state: 'Shrine' });
    await page.locator('#changelog-nav-0').click();
    await page.locator('[data-reorder-list="desc.changelog"][data-reorder-dir="1"]').click();
    await expect(titles(page)).toHaveText(['V1.01', 'V1.62']);
    await expect(page.locator('#changelog-nav-1')).toHaveClass(/is-active/);
    await page.locator('#changelog-nav-0').click();
    await page.locator('.daw-tab-insert-btn').click();
    await page.locator('#changelog-editor-container input[placeholder="V1.01"]').fill('V1.30');
    await expect(titles(page)).toHaveText(['V1.01', 'V1.30', 'V1.62']);
    const got = await saved(page);
    expect(got.applied.changelog.map(c => c.title)).toEqual(['V1.01', 'V1.30', 'V1.62']);
    // Each card kept its own write-up through the moves.
    expect(got.changelog[2].content[0].content).toEqual(['A small nerf.']);
    expect(got.changelog[0].content).toEqual([]);
    expect(errors).toEqual([]);
});

test('legacy: deleting a card keeps what is typed in the Read First', async ({ page }) => {
    await open(page, page62(), { notebook: false });
    await expect(page.locator('#changelog-nav-intro')).toHaveClass(/is-active/);
    await EDITORS.legacy.addParagraph(page, 'Typed just now.');
    await page.locator('#interactive-builder .sub-tab-remove').first().click();
    await page.locator('#editor-modal-confirm').click();
    await expect(titles(page)).toHaveText(['V1.01']);
    const got = await saved(page);
    expect(got.intro[0].content).toEqual(['Typed just now.']);
});

test('legacy: the other keyed tabs keep their words and their place for a new entry', async ({ page }) => {
    await open(page, page62(), { notebook: false });
    await page.locator('#edit-nav-counterplay').click();
    await expect(page.locator('#counterplay-nav-intro')).toHaveCount(0);
    await expect(page.locator('#counterplay-editor-container .editor-field-label-sm').first()).toHaveText('Counterplay Name');
    await page.locator('.sub-tabs-action', { hasText: '+ ADD TOPIC' }).click();
    await expect(page.locator('#tab-counterplay .card-header-title')).toHaveText(['Zoning', 'New Counterplay']);
    await expect(page.locator('#counterplay-editor-container #change-list-editor')).toHaveCount(0);
});

test('legacy: opening Combos with no Read First, on a state with no General Strategy, sends nothing', async ({ page }) => {
    // Each makes an empty list to edit, which Submit used to send as a change.
    await open(page, page62(), { notebook: false, state: 'Shrine' });
    await page.locator('#edit-nav-combos').click();
    await expect(page.locator('#combos-nav-intro')).toBeVisible();
    await page.evaluate(() => window.triggerManualSync());
    expect((await saved(page)).deltas).toEqual([]);
});

// Each entry is sent under its name, so approval would keep one of two with the same.
test('Submit warns about cards that share a name or have none, and only where this edit made them', async ({ page }) => {
    // Two matchups with one name are on the live page already: not this edit's.
    const twice = [{ opponent: 'Vessel', tier: 'Equal', content: [], author: '' }, { opponent: 'Vessel', tier: 'Advantage', content: [], author: '' }];
    await open(page, page62({ matchups: twice }), { notebook: false, state: 'Shrine' });
    const list = page.locator('.writing-checks-modal .writing-checks-list li');
    const ask = () => page.evaluate(() => { window.__sent = undefined; window.confirmWritingChecks().then(ok => { window.__sent = ok; }); });
    await ask();
    await expect.poll(() => page.evaluate(() => window.__sent), 'nothing to say about the page as it is').toBe(true);

    await EDITORS.legacy.addCard(page);
    await EDITORS.legacy.addCard(page);
    await ask();
    await expect(list).toHaveText(['Changelog: 2 entries have no name, and only one would be kept. Give each its own.']);
    await page.locator('[data-writing-back]').click();
    expect(await page.evaluate(() => window.__sent)).toBe(false);

    await EDITORS.legacy.titleField(page).fill('V1.62');
    await ask();
    await expect(list).toHaveText(['Changelog: 2 entries are named "V1.62", and only one would be kept. Give each its own.']);
    await page.locator('[data-writing-back]').click();

    await EDITORS.legacy.titleField(page).fill('V1.83');
    await ask();
    await expect.poll(() => page.evaluate(() => window.__sent)).toBe(true);
});

test('notebook: the tab draws as the reader draws it, and a click on a change list opens its card', async ({ page }) => {
    const errors = await open(page, page62({ changelogIntro: words('A short history.') }), { notebook: true });
    const heads = await page.locator('#tab-changelog .nb-head').evaluateAll(hs => hs.map(h => `${h.dataset.nbEntries}#${h.dataset.nbEntry}`));
    expect(heads, 'the Read First is no card').toEqual(['changelog#0', 'changelog#1']);
    const { mine, reader } = await readerAndMine(page, 'changelog');
    expect(mine).toBe(reader);

    await page.locator('#tab-changelog .change-list').click();
    await expect(page.locator('.nb-head.nb-open input[data-nb-field="title"]')).toHaveValue('V1.62');
    await expect(page.locator('#tab-changelog .change-list'), 'the form is in its place').toBeHidden();
    await page.locator('.nb-head.nb-open .nerf-inp').fill('Less knockback, more endlag');
    await page.keyboard.press('Escape');
    await expect(page.locator('#tab-changelog .change-list .playstyle-item-text')).toHaveText('Less knockback, more endlag');
    const after = await readerAndMine(page, 'changelog');
    expect(after.mine).toBe(after.reader);

    await page.locator('#btn-undo').click();
    await expect(page.locator('#tab-changelog .change-list .playstyle-item-text')).toHaveText('Less knockback');
    expect(errors).toEqual([]);
});

test('notebook: a first change list takes the place of the empty card\'s message', async ({ page }) => {
    await open(page, page62(), { notebook: true });
    const card = page.locator('#tab-changelog > section').nth(1);
    await expect(card).toContainText('No details recorded for this version yet.');
    await card.locator('.nb-head').click();
    await page.locator('.nb-head.nb-open #btn-add-buff').click();
    await page.keyboard.type('Released');
    await page.locator('.nb-head.nb-open [data-nb-tool="done"]').click();
    await expect(card.locator('.change-list .playstyle-item-text')).toHaveText('Released');
    await expect(card).not.toContainText('No details recorded');
    await expect(card.locator('.nb-add-first')).toHaveCount(1);
});

test('notebook: the format toolbar over the change list writes into the line last focused', async ({ page }) => {
    await open(page, page62(), { notebook: true });
    await page.locator('#tab-changelog .nb-head').first().click();
    const line = page.locator('.nb-head.nb-open .nerf-inp');
    await line.click();
    await line.press('ControlOrMeta+a');
    await page.locator('.nb-head.nb-open .format-btn[data-tag="b"]').click();
    await expect(line).toHaveValue('[b]Less knockback[/b]');
});
