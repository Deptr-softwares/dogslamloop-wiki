// The notebook editor's character states: a chip for each state above the tabs, as
// a reader's page has them, then + STATE, and a pencil that opens the shown state's
// name and Delete under the bar. Picking a state draws the page as a reader's page draws it at ?mode=, and
// one Undo covers every state, each step shown on the state it was made in. The
// Gallery is the character's on every state, and a state with no profile card of
// its own shows the base kit's. A frozen character with two states opened as the
// Playground's draft, so no live content is read.
const { test, expect } = require('@playwright/test');
const { pickTab: showTab, pickState, stateChips, shownStateChip } = require('./helpers/notebook');
const fs = require('fs');
const path = require('path');

const PAGE = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'notebook-states-page.json'), 'utf8'));

async function seed(page, notebook = true, p = PAGE) {
    await page.addInitScript(({ p, notebook }) => {
        if (sessionStorage.getItem('nb-seeded')) return;
        sessionStorage.setItem('nb-seeded', '1');
        if (notebook) localStorage.removeItem('dsl_legacy_editor');
        localStorage.setItem('dsl_playground', JSON.stringify({
            timestamp: Date.now(), charId: 'playground', pageType: 'character', tabId: 'overview',
            desc_data: p.desc_data, frame_data: p.frame_data,
        }));
    }, { p, notebook });
}

async function openNotebook(page, p = PAGE) {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await seed(page, true, p);
    await page.goto('/edit.html?playground', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('body.notebook-on .nb-cell[data-nb-section]');
    return errors;
}

const addState = (page) => page.locator('#nb-state-bar [data-nb-state-add]').click();
const editButton = (page) => page.locator('#nb-state-edit');
const masters = (page) => page.evaluate(() => JSON.stringify([window.editorMasterDescData, window.editorMasterFrameData]));
// The character's data without the empty lists today's Workspace puts into a state
// when it draws that state's Overview (overview, strategy, extras), which the
// notebook leaves out.
const withoutBlanks = (json) => {
    const [desc, frame] = JSON.parse(json);
    Object.values(desc.modeData || {}).forEach(state => {
        Object.keys(state).forEach(k => { if (Array.isArray(state[k]) && !state[k].length) delete state[k]; });
    });
    return JSON.stringify([desc, frame]);
};
const shown = (page) => page.evaluate(() => window.editorActiveMode);
const cell = (page, section, index) => page.locator(`.nb-cell[data-nb-section="${section}"][data-nb-index="${index}"]`);
const openCell = (page) => page.locator('.nb-cell.nb-open');

// What a reader reads on a state: the profile card's stats and quote, the Overview,
// the matchups and the M1s.
function readState(page) {
    return page.evaluate(() => {
        const text = (sel) => Array.from(document.querySelectorAll(sel)).map(el => el.textContent.replace(/\s+/g, ' ').trim());
        return {
            stats: text('#tab-overview .profile-card .profile-stat-row'),
            quote: text('#tab-overview .profile-card .profile-quote, #tab-overview .profile-card blockquote'),
            overview: text('#overview-text-subnode p'),
            matchups: text('#tab-matchups .card-header-title'),
            m1s: text('#tab-m1s .skill-title'),
        };
    });
}

// --- The chips and drawing ---

test('the chips are the states, and each draws as a reader\'s page draws it at ?mode=', async ({ browser }) => {
    const reader = {};
    const readerPage = await browser.newPage();
    await readerPage.route('**/rest/v1/page_data*', route => route.fulfill({
        status: 200, contentType: 'application/json',
        body: JSON.stringify({ page_id: 'boomcat', page_type: 'character', desc_data: PAGE.desc_data, frame_data: PAGE.frame_data }),
    }));
    for (const id of ['base', 'awakened', 'install']) {
        await readerPage.goto(`/characters/Boomcat/index.html${id === 'base' ? '' : `?mode=${id}`}`, { waitUntil: 'networkidle' });
        await expect(readerPage.locator('#tab-m1s .skill-title, #tab-m1s .empty-tab-msg').first()).toBeAttached();
        reader[id] = await readState(readerPage);
    }
    await readerPage.close();

    const page = await browser.newPage();
    const errors = await openNotebook(page);
    await expect(stateChips(page)).toHaveText(['Base Kit', 'Awakened', 'Install']);
    await expect(page.locator('#nb-state-bar [data-nb-state-add]')).toHaveText('+ STATE');
    // The base kit keeps its name, so it has no pencil.
    await expect(editButton(page)).toHaveCount(0);
    // The M1s drawn once, so every state draws them again.
    await showTab(page, 'M1s');
    await showTab(page, 'Overview');
    const mine = { base: await readState(page) };
    for (const [id, label] of [['awakened', 'Awakened'], ['install', 'Install']]) {
        await pickState(page, label);
        await expect.poll(() => shown(page)).toBe(id);
        await expect(shownStateChip(page)).toHaveText(label);
        mine[id] = await readState(page);
    }
    expect(mine).toEqual(reader);
    // And they are each state's own, not one drawing three times.
    expect(reader.awakened.overview).toEqual(['The awakened overview.']);
    expect(reader.install.stats).toEqual(reader.base.stats);
    expect(reader.awakened.m1s).toEqual(['Awakened Jab']);
    // A state shown has its pencil.
    await expect(editButton(page)).toHaveAttribute('aria-label', 'This state');
    expect(errors).toEqual([]);
});

test('showing the states and coming back changes nothing a submission would send', async ({ page }) => {
    const errors = await openNotebook(page);
    await page.evaluate(() => {
        window.originalCloudMasterDesc = JSON.parse(JSON.stringify(window.editorMasterDescData));
        window.originalCloudMasterFrame = JSON.parse(JSON.stringify(window.editorMasterFrameData));
        window.applyEditorModeView();
    });
    await pickState(page, 'Awakened');
    await pickState(page, 'Install');
    await pickState(page, 'Base Kit');
    expect(await page.evaluate(async () => (await window.collectEditorDeltas()).map(d => `${d.scope} ${d.key}`))).toEqual([]);
    await expect(page.locator('#btn-undo')).toBeDisabled();
    expect(errors).toEqual([]);
});

// --- Adding, renaming and deleting, as today's editor does ---

async function todays(browser, act) {
    const page = await browser.newPage();
    await seed(page, false);
    await page.goto('/edit.html?playground', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#editor-mode-bar [data-mode-id]');
    await act(page);
    const out = withoutBlanks(await masters(page));
    await page.close();
    return out;
}

test('+ STATE asks how it starts, and makes the state today\'s editor makes', async ({ browser }) => {
    const today = await todays(browser, async (page) => {
        await page.locator('#editor-mode-bar [data-mode-add]').click();
        await page.getByRole('button', { name: 'COPY BASE KIT' }).click();
        await expect(page.locator('#editor-mode-bar .character-mode-chip.active')).toHaveText('Ultimate 3');
    });

    const page = await browser.newPage();
    const errors = await openNotebook(page);
    const before = await masters(page);
    await addState(page);
    await expect(page.locator('#editor-custom-modal .dialog-actions button:visible')).toHaveText(['CANCEL', 'START EMPTY', 'COPY BASE KIT']);
    await page.getByRole('button', { name: 'COPY BASE KIT' }).click();
    await expect(shownStateChip(page)).toHaveText('Ultimate 3');
    expect(await masters(page)).toBe(today);
    // Shown at once: the copy of the base kit's M1s.
    await showTab(page, 'M1s');
    await expect(page.locator('#tab-m1s .skill-title')).toHaveText(['Jab']);
    // A fifth state is refused, as today.
    await addState(page);
    await expect(page.locator('#editor-alert-msg')).toContainText('at most four states');
    await page.locator('#editor-alert-ok').click();
    // One step of Undo takes the new state away.
    await page.locator('#btn-undo').click();
    await expect(shownStateChip(page)).toHaveText('Base Kit');
    expect(await masters(page)).toBe(before);
    await expect(page.locator('#btn-undo')).toBeDisabled();
    expect(errors).toEqual([]);
});

test('the pencil opens the state\'s name under the bar, and the name is today\'s editor\'s', async ({ browser }) => {
    const today = await todays(browser, async (page) => {
        await page.locator('#editor-mode-bar [data-mode-id="awakened"]').click();
        await page.locator('#editor-mode-name').fill('Fully Awake');
    });

    const page = await browser.newPage();
    const errors = await openNotebook(page);
    await pickState(page, 'Awakened');
    await editButton(page).click();
    const name = page.locator('.nb-bar-panel input[data-nb-field="state-name"]');
    await expect(name).toBeFocused();
    await expect(name).toHaveValue('Awakened');
    await expect(page.locator('.nb-bar-panel')).toContainText('?mode=awakened');
    await name.fill('Fully Awake');
    await expect(shownStateChip(page)).toHaveText('Fully Awake');
    await page.keyboard.press('Enter');
    await expect(page.locator('.nb-bar-panel')).toHaveCount(0);
    await expect(editButton(page)).toBeFocused();
    expect(await masters(page)).toBe(today);

    // One step of Undo, whatever was typed.
    await page.locator('#btn-undo').click();
    await expect(shownStateChip(page)).toHaveText('Awakened');
    await expect(page.locator('#btn-undo')).toBeDisabled();
    expect(errors).toEqual([]);
});

test('the name closes on Done, on a click on the page or the bar and on its pencil, and Escape gives the focus back', async ({ page }) => {
    // A state with no moves of its own, as a live state with only its own Overview is:
    // showing it makes its empty place in the frame data, which is no step of Undo.
    const p = JSON.parse(JSON.stringify(PAGE));
    delete p.frame_data.modeData.install;
    const errors = await openNotebook(page, p);
    await pickState(page, 'Install');
    expect(await page.evaluate(() => window.editorMasterFrameData.modeData.install)).toEqual({});
    await editButton(page).click();
    await page.locator('.nb-bar-panel [data-nb-tool="done"]').click();
    await expect(page.locator('.nb-bar-panel')).toHaveCount(0);
    // Its pencil shuts it again.
    await editButton(page).click();
    await expect(page.locator('.nb-bar-panel')).toHaveCount(1);
    await editButton(page).click();
    await expect(page.locator('.nb-bar-panel')).toHaveCount(0);
    await editButton(page).click();
    await cell(page, 'overview', 0).click();
    await expect(page.locator('.nb-bar-panel')).toHaveCount(0);
    // The click went on to the page: the Block it landed on is open.
    await expect(openCell(page)).toHaveCount(1);
    await openCell(page).locator('[data-nb-tool="done"]').click();
    await editButton(page).click();
    await page.locator('.nb-bar-title').click();
    await expect(page.locator('.nb-bar-panel')).toHaveCount(0);
    await editButton(page).click();
    await page.keyboard.press('Escape');
    await expect(page.locator('.nb-bar-panel')).toHaveCount(0);
    await expect(editButton(page)).toBeFocused();
    // No name was changed, so no step of Undo.
    await expect(page.locator('#btn-undo')).toBeDisabled();
    expect(errors).toEqual([]);
});

test('DELETE STATE under the pencil asks, deletes what today\'s editor deletes, and Undo brings it back on screen', async ({ browser }) => {
    const today = await todays(browser, async (page) => {
        await page.locator('#editor-mode-bar [data-mode-id="install"]').click();
        await page.locator('#editor-mode-delete').click();
        await page.locator('#editor-modal-confirm').click();
        await expect(page.locator('#editor-mode-bar .character-mode-chip.active')).toHaveText('Base Kit');
    });

    const page = await browser.newPage();
    const errors = await openNotebook(page);
    const before = await masters(page);
    await pickState(page, 'Install');
    await editButton(page).click();
    await page.locator('.nb-bar-panel [data-nb-state-delete]').click();
    await expect(page.locator('#editor-modal-text')).toContainText('Delete the "Install" state');
    await page.locator('#editor-modal-confirm').click();
    await expect(shownStateChip(page)).toHaveText('Base Kit');
    await expect(stateChips(page)).toHaveText(['Base Kit', 'Awakened']);
    await expect(page.locator('.nb-bar-panel')).toHaveCount(0);
    expect(await masters(page)).toBe(today);

    await page.locator('#btn-undo').click();
    await expect(shownStateChip(page)).toHaveText('Install');
    await expect(page.locator('#overview-text-subnode')).toContainText('The install overview.');
    expect(await masters(page)).toBe(before);
    expect(errors).toEqual([]);
});

// --- Undo ---

test('Undo walks back across states, each step shown on the state it was made in', async ({ page }) => {
    const errors = await openNotebook(page);
    const start = await masters(page);
    await pickState(page, 'Awakened');
    await cell(page, 'overview', 0).click();
    await openCell(page).locator('textarea').first().fill('Awakened, edited.');
    await openCell(page).locator('[data-nb-tool="done"]').click();
    await pickState(page, 'Base Kit');
    await cell(page, 'overview', 0).click();
    await openCell(page).locator('textarea').first().fill('Base, edited.');
    await openCell(page).locator('[data-nb-tool="done"]').click();
    const end = await masters(page);

    await page.locator('#btn-undo').click();
    await expect.poll(() => shown(page)).toBe('base');
    await expect(cell(page, 'overview', 0)).toContainText('The first overview paragraph.');
    await page.locator('#btn-undo').click();
    await expect.poll(() => shown(page)).toBe('awakened');
    await expect(shownStateChip(page)).toHaveText('Awakened');
    await expect(cell(page, 'overview', 0)).toContainText('The awakened overview.');
    expect(await masters(page)).toBe(start);
    await expect(page.locator('#btn-undo')).toBeDisabled();

    await page.locator('#btn-redo').click();
    await expect(cell(page, 'overview', 0)).toContainText('Awakened, edited.');
    await page.locator('#btn-redo').click();
    await expect.poll(() => shown(page)).toBe('base');
    await expect(cell(page, 'overview', 0)).toContainText('Base, edited.');
    expect(await masters(page)).toBe(end);
    // The draft holds the whole character.
    expect(await page.evaluate(() => {
        const d = JSON.parse(localStorage.getItem('dsl_playground'));
        return JSON.stringify([d.desc_data, d.frame_data]);
    })).toBe(end);
    expect(errors).toEqual([]);
});

// --- The character's own on every state ---

test('a state with no profile card of its own shows the base kit\'s, and gets its own only once changed', async ({ page }) => {
    const errors = await openNotebook(page);
    await pickState(page, 'Install');
    await expect(page.locator('[data-nb-add-form="profile"]')).toHaveCount(0);
    const card = page.locator('#tab-overview .profile-card[data-nb-form="profile"]:not(.nb-open)');
    await expect(card.locator('.profile-stat-val')).toHaveText(['Rushdown']);
    const own = () => page.evaluate(() => window.editorMasterDescData.modeData.install.profile || null);

    await card.click();
    await expect(page.locator('.nb-form.nb-open .profile-stat-val')).toHaveValue('Rushdown');
    await page.locator('.nb-form.nb-open [data-nb-tool="done"]').click();
    expect(await own()).toBe(null);

    await card.click();
    await page.locator('.nb-form.nb-open .profile-stat-val').fill('Grappler');
    await page.locator('.nb-form.nb-open [data-nb-tool="done"]').click();
    const made = await own();
    expect(made.stats).toEqual([{ label: 'Archetype', value: 'Grappler' }]);
    expect(made.image).toBe(PAGE.desc_data.profile.image);
    // The base kit's is untouched.
    expect(await page.evaluate(() => window.editorMasterDescData.profile.stats)).toEqual(PAGE.desc_data.profile.stats);
    expect(errors).toEqual([]);
});

test('on a state the Gallery is the character\'s, and an item added there is the character\'s', async ({ page }) => {
    const errors = await openNotebook(page);
    await pickState(page, 'Install');
    await showTab(page, 'Gallery');
    await expect(page.locator('#tab-gallery .gallery-card-name')).toHaveText(['Launcher']);
    await page.evaluate(() => { window.uploadWikiMedia = async () => ({ url: '/medias/portraits/black_death.webp' }); });
    await page.locator('#tab-gallery .nb-head[data-nb-entry="0"]').click();
    await page.locator('#tab-gallery .nb-head.nb-open [data-nb-add-entry="gallery"]').click();
    await page.setInputFiles('#gallery-item-file', { name: 'wave.webp', mimeType: 'image/webp', buffer: Buffer.from('fake') });
    await page.fill('#gallery-item-name', 'Wave');
    await page.click('#gallery-item-confirm');
    await expect(page.locator('#gallery-item-modal')).toBeHidden();
    expect(await page.evaluate(() => ({
        character: window.editorMasterDescData.gallery.map(i => i.name),
        state: window.editorMasterDescData.modeData.install.gallery || null,
    }))).toEqual({ character: ['Launcher', 'Wave'], state: null });
    // And still there on the base kit.
    await pickState(page, 'Base Kit');
    await expect(page.locator('#tab-gallery .gallery-card-name')).toHaveText(['Launcher', 'Wave']);
    expect(errors).toEqual([]);
});

// --- Phones ---

test.describe('on a phone', () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

    test('a state is picked with a tap, and nothing is too small or too wide', async ({ page }) => {
        const errors = await openNotebook(page);
        await stateChips(page).getByText('Awakened', { exact: true }).tap();
        await expect.poll(() => shown(page)).toBe('awakened');
        await editButton(page).tap();
        await expect(page.locator('.nb-bar-panel')).toBeVisible();
        const small = await page.evaluate(() => Array.from(document.querySelectorAll(':is(.nb-bar, #nb-page-nav) :is(button, input, [role="combobox"])'))
            .filter(el => el.checkVisibility())
            .map(el => ({ el: el.className || el.tagName, r: el.getBoundingClientRect() }))
            .filter(({ r }) => r.width < 24 || r.height < 24)
            .map(({ el, r }) => `${el} ${Math.round(r.width)}x${Math.round(r.height)}`));
        expect(small).toEqual([]);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
        await page.locator('.nb-bar-panel [data-nb-tool="done"]').tap();
        await expect(page.locator('.nb-bar-panel')).toHaveCount(0);
        expect(errors).toEqual([]);
    });
});
