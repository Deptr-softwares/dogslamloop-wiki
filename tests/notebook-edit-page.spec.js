// The new editor on edit.html: the one a browser that never picked opens, and
// Config's "Use Legacy Editor" switch, on edit.html and in the Playground, which
// opens the page again in the other editor with what was on screen. The pages are frozen fixtures served in place of Supabase, with a
// signed-in session made up here, so nothing is read from or sent to the live
// database.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');
const { phoneMonospace } = require('./helpers/notebook');

const fixture = (name) => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', name), 'utf8'));
const CHARACTER = fixture('notebook-character-page.json');
const SYSTEM = fixture('notebook-system-page.json');
const NO_MOVES = { m1s: [], skills: [], specials: [] };

// A signed-in editor on a page served from `desc`. `ticket` is what a .single() read
// of one submission returns, `openRows` what a query for the editor's open ones
// returns, `scopes` the Conflict Check's answer; `notebook` starts in the new editor,
// as a browser that never picked one does, set once per test so a reload keeps what
// the page itself stored. `held` keeps the first answer until window.letGo().
async function openEditPage(page, { desc = CHARACTER, frame = NO_MOVES, type = 'character', tab = 'overview', ticket = null, openRows = [], scopes = [], notebook = false, query = '', held = false } = {}) {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(({ desc, frame, ticket, openRows, scopes, notebook, held }) => {
        // Cancel's step back reaches the blank page the test started on.
        if (location.protocol === 'about:') return;
        if (!sessionStorage.getItem('nb-seeded')) {
            sessionStorage.setItem('nb-seeded', '1');
            if (notebook) localStorage.removeItem('dsl_legacy_editor');
        }
        window.__inserted = [];
        window.__updated = [];
        Object.defineProperty(window, 'supabase', {
            configurable: true,
            get() { return window.__lib; },
            set(lib) {
                window.__lib = lib;
                if (!lib || !lib.createClient || lib.__patched) return;
                const orig = lib.createClient.bind(lib);
                lib.createClient = (...args) => {
                    const client = orig(...args);
                    // Nothing reaches the live database: reads and writes are answered here.
                    client.rpc = async (name) => ({ data: name === 'get_open_submission_scopes' ? scopes : null, error: null });
                    client.auth.getSession = async () => {
                        if (held) await new Promise(resolve => { window.letGo = resolve; });
                        return { data: { session: { user: { id: 'u-1', email: 'c@b.c' }, access_token: 't' } } };
                    };
                    client.from = (table) => {
                        if (table === 'page_data') {
                            const row = () => JSON.parse(JSON.stringify({ desc_data: desc, frame_data: frame }));
                            const c = { select() { return c; }, eq() { return c; },
                                single: async () => ({ data: row(), error: null }), maybeSingle: async () => ({ data: row(), error: null }) };
                            return c;
                        }
                        if (table === 'pending_revisions') {
                            const c = {
                                select() { return c; }, eq() { return c; }, in() { return c; },
                                order() { return c; }, limit() { return c; },
                                single: async () => ({ data: ticket, error: ticket ? null : { message: 'not found' } }),
                                then: (resolve) => resolve({ data: openRows, error: null }),
                                insert: (rows) => {
                                    window.__inserted.push(...[].concat(rows));
                                    return { select: async () => ({ data: [].concat(rows).map(r => ({
                                        id: 'rev-new', status: 'pending', qa_metadata: {}, ...r })), error: null }) };
                                },
                                update: (payload) => ({ eq: async (col, val) => {
                                    window.__updated.push({ payload, col, val });
                                    return { error: null };
                                } }),
                            };
                            return c;
                        }
                        const chain = new Proxy({}, {
                            get(_t, prop) {
                                if (prop === 'then') return (resolve) => resolve({ data: null, error: null });
                                if (prop === 'single' || prop === 'maybeSingle') return async () => ({ data: null, error: null });
                                return () => chain;
                            },
                        });
                        return chain;
                    };
                    return client;
                };
                lib.__patched = true;
            },
        });
    }, { desc, frame, ticket, openRows, scopes, notebook, held });
    await page.goto(`/edit.html?page=testchar&type=${type}&tab=${tab}${query}`, { waitUntil: 'domcontentloaded' });
    return errors;
}

const todaysEditor = (page) => page.waitForFunction(() => window.currentEditorDescData
    && document.querySelector('#block-list textarea') && !document.body.classList.contains('notebook-on'), null, { timeout: 45000 });
const newEditor = (page) => page.waitForSelector('body.notebook-on .nb-cell[data-nb-section]', { timeout: 45000 });
const cell = (page, section, index) => page.locator(`.nb-cell[data-nb-section="${section}"][data-nb-index="${index}"]`);
const theSwitch = (page) => page.locator('#editor-config-modal [data-config-switch]');

async function useTool(page, label) {
    await page.locator('#nb-tool-menu + .manga-select-wrapper .manga-select-trigger').click();
    await page.locator('#nb-tool-menu + .manga-select-wrapper .manga-option').getByText(label, { exact: true }).click();
}

for (const width of [1400, 390]) {
    test(`at ${width}px the page opens in the new editor, and Config's switch opens the legacy one and back, with what was typed`, async ({ page }) => {
        test.setTimeout(120000);
        await page.setViewportSize({ width, height: 844 });
        const errors = await openEditPage(page, { notebook: true });
        await newEditor(page);
        await cell(page, 'overview', 0).click();
        await page.locator('.nb-cell.nb-open textarea').first().fill('Typed in the new editor.');
        await page.locator('.nb-cell.nb-open [data-nb-tool="done"]').click();

        const visits = await page.evaluate(() => history.length);
        await page.locator('.nb-bar #btn-editor-config').click();
        await expect(theSwitch(page)).not.toBeChecked();
        await expect(page.locator('#editor-config-modal').getByLabel('Use Legacy Editor', { exact: true })).toBeVisible();
        await Promise.all([page.waitForEvent('load'), theSwitch(page).click()]);
        await todaysEditor(page);
        await expect(page.locator('.nb-bar')).toHaveCount(0);
        // It loads nothing of the new editor's.
        expect(await page.evaluate(() => [typeof window.startNotebook,
            document.querySelectorAll('script[src*="notebook"], link[href*="notebook"]').length])).toEqual(['undefined', 0]);
        // Opened from the draft the switch wrote, without asking which to load.
        await expect(page.locator('#editor-modal-confirm')).toBeHidden();
        await expect(page.locator('#block-list textarea').first()).toHaveValue('Typed in the new editor.');
        // The switch took this visit's place, so Cancel's step back leaves the editor.
        expect(await page.evaluate(() => history.length)).toBe(visits);
        await page.locator('#block-list textarea').first().fill('Then in the legacy one.');

        await page.locator('#btn-editor-config').click();
        await expect(theSwitch(page)).toBeChecked();
        await Promise.all([page.waitForEvent('load'), theSwitch(page).click()]);
        await newEditor(page);
        await expect(cell(page, 'overview', 0)).toHaveText('Then in the legacy one.');
        await expect(page.locator('.editor-workspace')).toBeHidden();
        expect(errors).toEqual([]);
    });
}

test('a Saved version opened from Drafts switches with what was typed after it, not as it was saved', async ({ page }) => {
    test.setTimeout(90000);
    const saved = JSON.parse(JSON.stringify(CHARACTER));
    saved.overview[0].content = 'The saved version.';
    await page.addInitScript((saved) => {
        if (sessionStorage.getItem('saved-seeded')) return;
        sessionStorage.setItem('saved-seeded', '1');
        localStorage.setItem('wiki_save_testchar', JSON.stringify({
            timestamp: Date.now(), charId: 'testchar', tabId: 'overview', desc_data: saved,
            frame_data: { m1s: [], skills: [], specials: [] },
        }));
    }, saved);
    const errors = await openEditPage(page, { query: '&loadDraft=true&draftKey=wiki_save_testchar' });
    await todaysEditor(page);
    await expect(page.locator('#block-list textarea').first()).toHaveValue('The saved version.');
    await page.locator('#block-list textarea').first().fill('Typed after opening it.');
    await page.locator('#btn-editor-config').click();
    await Promise.all([page.waitForEvent('load'), theSwitch(page).click()]);
    await newEditor(page);
    await expect(cell(page, 'overview', 0)).toHaveText('Typed after opening it.');
    expect(errors).toEqual([]);
});

test('on a submission the switch asks first, and keeping it leaves the editor as it is', async ({ page }) => {
    const ticket = {
        id: 'rev-1', author_id: 'u-1', author_name: 'Someone', status: 'pending', is_delta: false,
        desc_data: CHARACTER, frame_data: NO_MOVES, qa_metadata: {},
    };
    const errors = await openEditPage(page, { ticket, query: '&editTicket=rev-1' });
    await todaysEditor(page);
    await page.locator('#btn-editor-config').click();
    await theSwitch(page).uncheck();
    await expect(page.locator('#editor-modal-text')).toContainText('changes not yet sent with UPDATE SUBMISSION are lost');
    await page.locator('#editor-modal-cancel').click();
    await expect(theSwitch(page)).toBeChecked();
    await expect(theSwitch(page)).toBeEnabled();
    await expect(page.locator('.nb-bar')).toHaveCount(0);
    expect(errors).toEqual([]);
});

test('the Playground switches in Config too, and its banner has no switch of its own', async ({ page }) => {
    test.setTimeout(90000);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript((desc) => {
        if (sessionStorage.getItem('nb-seeded')) return;
        sessionStorage.setItem('nb-seeded', '1');
        localStorage.setItem('dsl_playground', JSON.stringify({
            timestamp: Date.now(), charId: 'playground', pageType: 'system', tabId: 'overview',
            desc_data: desc, frame_data: { m1s: [], skills: [], specials: [] },
        }));
    }, SYSTEM);
    await page.goto('/edit.html?playground', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.playground-banner')).toBeVisible();
    await expect(page.locator('.playground-banner button')).toHaveCount(0);
    await page.waitForFunction(() => window.currentEditorDescData && document.querySelector('#block-list textarea'));
    await page.locator('#btn-editor-config').click();
    await Promise.all([page.waitForEvent('load'), theSwitch(page).click()]);
    await newEditor(page);
    // Its header's own buttons, as edit.html's: Drafts and Save stay hidden here.
    await expect(page.locator('.nb-bar-title')).toHaveText('PlaygroundA blank character page.');
    expect(await page.locator('.nb-bar > button:visible, .nb-bar > a:visible').allTextContents())
        .toEqual(['⮌', '⮎', 'Media', 'Notes', 'Config', 'Cancel', 'New', 'Pull', 'Feedback']);
    expect(errors).toEqual([]);
});

test('the Tier List opens in the legacy editor, its only one, with no switch in Config', async ({ page }) => {
    const tier = { id: 's', label: 'S', color: '#ff0000', characters: [] };
    const errors = await openEditPage(page, { type: 'tierlist', desc: { tabs: [{ id: 'overall', label: 'Overall', tiers: [tier], changelog: [] }] }, notebook: true });
    await expect(page.locator('.tier-editor-row')).toBeVisible({ timeout: 30000 });
    await expect(page.locator('#editor-alert-modal')).toBeHidden();
    expect(await page.evaluate(() => typeof window.startNotebook)).toBe('undefined');
    await page.locator('#btn-editor-config').click();
    await expect(page.locator('#editor-config-modal [data-config-key="confirmDeletes"]')).toBeVisible();
    await expect(theSwitch(page)).toHaveCount(0);
    expect(errors).toEqual([]);
});

test('the legacy editor is never on screen while the new one opens', async ({ page }) => {
    // What is at the Workspace's place every few milliseconds, from the start. Not once
    // a frame: Chromium drops a frame asked for before the page has one.
    await page.addInitScript(() => {
        window.__seen = new Set();
        setInterval(() => {
            const body = document.body;
            const header = document.getElementById('editor-header');
            if (header) {
                const opening = document.querySelector('.editor-opening');
                window.__seen.add(body.classList.contains('notebook-on') ? 'new editor'
                    : header.checkVisibility({ visibilityProperty: true }) ? 'legacy'
                        : opening && opening.checkVisibility({ visibilityProperty: true }) ? 'opening' : 'nothing');
            }
        }, 4);
    });
    await openEditPage(page, { notebook: true });
    await newEditor(page);
    await expect(page.locator('.editor-opening')).toBeHidden();
    expect(await page.evaluate(() => [...window.__seen])).toEqual(['opening', 'new editor']);
});

test('the legacy editor shows its own header while the page loads, and no opening message', async ({ page }) => {
    const errors = await openEditPage(page, { held: true });
    await page.waitForFunction(() => window.letGo);
    await expect(page.locator('#editor-title')).toHaveText('Loading...');
    await expect(page.locator('#editor-title')).toBeVisible();
    await expect(page.locator('.editor-opening')).toBeHidden();
    await page.evaluate(() => window.letGo());
    await todaysEditor(page);
    expect(errors).toEqual([]);
});

test('a page the editor cannot open says why, in place of the opening message', async ({ page }) => {
    await page.addInitScript(() => localStorage.removeItem('dsl_legacy_editor'));
    await page.goto('/edit.html', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#editor-title')).toHaveText('Error: Missing Context');
    await expect(page.locator('#editor-title')).toBeVisible();
    await expect(page.locator('.editor-opening')).toBeHidden();
});

// --- The bar on edit.html ---

const PAGES = fixture('notebook-tool-gallery-pages.json');

// The bar's rows: a control starts a new row once it is below every one before it.
const barRows = (page) => page.evaluate(() => {
    const boxes = Array.from(document.querySelector('.nb-bar').children)
        .filter(el => el.checkVisibility()).map(el => el.getBoundingClientRect()).sort((a, b) => a.top - b.top);
    let rows = 0;
    let bottom = -Infinity;
    boxes.forEach(box => {
        if (box.top >= bottom - 1) rows++;
        bottom = Math.max(bottom, box.bottom);
    });
    return rows;
});

for (const [width, rows] of [[1400, 1], [390, 3]]) {
    test(`at ${width}px the bar has today's Cancel, Drafts, Save and Submit, in ${rows} row${rows > 1 ? 's' : ''}, each one reachable`, async ({ page }) => {
        await page.setViewportSize({ width, height: 844 });
        const errors = await openEditPage(page, { notebook: true });
        await newEditor(page);
        await phoneMonospace(page);
        const bar = page.locator('.nb-bar');
        await expect(bar.locator('.nb-bar-title')).toHaveText('EditingTestchar');
        expect(await bar.locator(':scope > button:visible, :scope > a:visible').allTextContents())
            .toEqual(['⮌', '⮎', 'Media', 'Notes', 'Config', 'Cancel', 'Drafts', 'Save', 'Submit', 'Feedback']);
        // The header's buttons take the bar's size, Undo's.
        const heights = await bar.locator(':scope > button:visible').evaluateAll(els => els.map(el => el.getBoundingClientRect().height));
        expect(new Set(heights).size).toBe(1);
        // Sync is left behind with the header: nothing waits for one here.
        await expect(page.locator('#btn-sync')).toBeHidden();
        expect(await barRows(page)).toBeLessThanOrEqual(rows);
        const covered = await page.evaluate(() => Array.from(document.querySelector('.nb-bar').children)
            .filter(el => el.checkVisibility())
            .filter(el => {
                const r = el.getBoundingClientRect();
                const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
                return !(hit && el.contains(hit));
            })
            .map(el => el.id || el.className));
        expect(covered).toEqual([]);

        // Save keeps what the open Block holds, which goes into the page first.
        await cell(page, 'overview', 0).click();
        await page.locator('.nb-cell.nb-open textarea').first().fill('Kept by Save.');
        await page.locator('#btn-save').click();
        await expect(page.locator('#btn-save')).toHaveText('Saved!');
        await expect(page.locator('.nb-cell.nb-open')).toHaveCount(0);
        expect(await page.evaluate(() => JSON.parse(localStorage.getItem('wiki_save_testchar')).desc_data.overview[0].content))
            .toEqual(['Kept by Save.']);

        await page.locator('#btn-drafts').click();
        await expect(page.locator('#draft-manager-modal')).toBeVisible();
        await expect(page.locator('#draft-list-container')).toContainText('SAVED');
        await page.keyboard.press('Escape');
        await expect(page.locator('#draft-manager-modal')).toBeHidden();

        await page.locator('#btn-cancel').click();
        await expect.poll(() => page.url()).not.toContain('edit.html');
        expect(errors).toEqual([]);
    });
}

// What one Submit sends, with the QA box answered as an editor would.
async function submitted(page) {
    await page.locator('#submit-payload-btn').click();
    await page.locator('#qa-changelog').fill('Fixed the opening line.');
    await page.locator('#btn-qa-confirm').click();
    await page.waitForFunction(() => window.__inserted.length > 0, null, { timeout: 15000 });
    return page.evaluate(() => window.__inserted.map(r => ({
        page_id: r.page_id, scope: r.target_scope, key: r.target_key, is_delta: r.is_delta, payload: r.delta_payload,
    })));
}

const KINDS = [
    { name: 'a character page', type: 'character', desc: CHARACTER, list: 'overview', index: 0 },
    // Its first Block is a heading: the first one written in a textarea is the next.
    { name: 'a system page', type: 'system', desc: SYSTEM, list: 'sys-0-0', index: 1 },
    { name: 'a tool page', type: 'tool', desc: PAGES.tool, list: 'intro', index: 0 },
];
for (const kind of KINDS) {
    test(`on ${kind.name} Submit sends what today's editor sends for the same edit, with the open Block's words in`, async ({ browser }) => {
        test.setTimeout(120000);
        const today = await browser.newPage();
        await openEditPage(today, { desc: kind.desc, type: kind.type });
        await todaysEditor(today);
        await today.locator('#block-list textarea').first().fill('Sent from either editor.');
        const expected = await submitted(today);
        expect(expected.length).toBeGreaterThan(0);
        await today.close();

        const page = await browser.newPage();
        const errors = await openEditPage(page, { desc: kind.desc, type: kind.type, notebook: true });
        await newEditor(page);
        await cell(page, kind.list, kind.index).click();
        await page.locator('.nb-cell.nb-open textarea').first().fill('Sent from either editor.');
        // Left open: Submit closes it into the page first.
        expect(await submitted(page)).toEqual(expected);
        await expect(page.locator('#submit-payload-btn')).toHaveText('UPDATE SUBMISSION');
        expect(errors).toEqual([]);
        await page.close();
    });
}

// --- What edit.html opens ---

const STATES = fixture('notebook-states-page.json');
const MOVES = fixture('notebook-moves-page.json');
const submittedDesc = () => {
    const desc = JSON.parse(JSON.stringify(CHARACTER));
    desc.overview[0].content = 'The submitted version.';
    return desc;
};
const TICKET = {
    id: 'rev-1', page_id: 'testchar', author_id: 'u-1', author_name: 'Someone', status: 'pending',
    is_delta: false, desc_data: submittedDesc(), frame_data: NO_MOVES, qa_metadata: {},
};

test('at 390px a submission\'s bar, with UPDATE SUBMISSION, keeps to 3 rows, each one reachable', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const errors = await openEditPage(page, { ticket: TICKET, notebook: true, query: '&editTicket=rev-1' });
    await newEditor(page);
    await phoneMonospace(page);
    await expect(page.locator('#submit-payload-btn')).toHaveText('UPDATE SUBMISSION');
    expect(await barRows(page)).toBeLessThanOrEqual(3);
    // Feedback goes up to the first row, beside the title, where there is room, and ends
    // it, as it ends the bar on a computer.
    const [title, feedback, submit] = await page.evaluate(() => ['.nb-bar-title', '#nb-feedback', '#submit-payload-btn']
        .map(sel => document.querySelector(sel).getBoundingClientRect().toJSON()));
    expect(Math.abs((feedback.top + feedback.bottom) / 2 - (title.top + title.bottom) / 2)).toBeLessThanOrEqual(6);
    expect(feedback.left).toBeGreaterThanOrEqual(title.right);
    expect(submit.top).toBeGreaterThan(feedback.bottom);
    await page.locator('#nb-feedback').click({ trial: true });
    await page.locator('#submit-payload-btn').click({ trial: true });
    expect(errors).toEqual([]);
});

test('a submission opens in the new editor with its changes, and UPDATE SUBMISSION sends what changed to it', async ({ page }) => {
    const errors = await openEditPage(page, { ticket: TICKET, notebook: true, query: '&editTicket=rev-1' });
    await newEditor(page);
    await expect(page.locator('.nb-bar-title')).toHaveText('SubmissionTestchar, by Someone');
    await expect(cell(page, 'overview', 0)).toHaveText('The submitted version.');
    await expect(page.locator('#submit-payload-btn')).toHaveText('UPDATE SUBMISSION');

    await cell(page, 'overview', 0).click();
    await page.locator('.nb-cell.nb-open textarea').first().fill('Changed again.');
    await page.locator('#submit-payload-btn').click();
    await page.locator('#qa-changelog').fill('Fixed the opening line.');
    await expect(page.locator('#btn-qa-confirm')).toHaveText('UPDATE SUBMISSION');
    await page.locator('#btn-qa-confirm').click();
    await page.waitForFunction(() => window.__updated.length > 0, null, { timeout: 15000 });
    const updated = await page.evaluate(() => window.__updated);
    expect(updated.map(u => u.val)).toEqual(['rev-1']);
    expect(JSON.stringify(updated[0].payload)).toContain('Changed again.');
    expect(await page.evaluate(() => window.__inserted.length)).toBe(0);
    expect(errors).toEqual([]);
});

test('with a submission waiting on the page, EDIT MY SUBMISSION opens it in the new editor', async ({ page }) => {
    const openRows = [{ id: 'rev-1', author_id: 'u-1', created_at: new Date().toISOString(), status: 'pending' }];
    const errors = await openEditPage(page, { ticket: TICKET, openRows, notebook: true });
    await expect(page.locator('#editor-modal-text')).toContainText('You already have a submission waiting for review on this page');
    await Promise.all([page.waitForEvent('load'), page.locator('#editor-modal-confirm').click()]);
    await newEditor(page);
    expect(page.url()).toContain('editTicket=rev-1');
    await expect(cell(page, 'overview', 0)).toHaveText('The submitted version.');
    expect(errors).toEqual([]);
});

test('after a reload the editor asks about the auto-save, and the new editor opens what was picked', async ({ page }) => {
    test.setTimeout(90000);
    const errors = await openEditPage(page, { notebook: true });
    await newEditor(page);
    await cell(page, 'overview', 0).click();
    await page.locator('.nb-cell.nb-open textarea').first().fill('Kept in the auto-save.');
    await page.locator('.nb-cell.nb-open [data-nb-tool="done"]').click();

    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('#editor-modal-text')).toContainText('An unsaved local draft was found');
    await page.locator('#editor-modal-confirm').click();
    await newEditor(page);
    await expect(cell(page, 'overview', 0)).toHaveText('Kept in the auto-save.');

    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('#editor-modal-text')).toContainText('An unsaved local draft was found');
    await page.locator('#editor-modal-cancel').click();
    await newEditor(page);
    await expect(cell(page, 'overview', 0)).toHaveText('The first overview paragraph.');
    expect(errors).toEqual([]);
});

test('Drafts opens a Saved version in the new editor', async ({ page }) => {
    test.setTimeout(90000);
    const errors = await openEditPage(page, { notebook: true });
    await newEditor(page);
    await cell(page, 'overview', 0).click();
    await page.locator('.nb-cell.nb-open textarea').first().fill('The version I saved.');
    await page.locator('#btn-save').click();
    await expect(page.locator('#btn-save')).toHaveText('Saved!');
    await cell(page, 'overview', 0).click();
    await page.locator('.nb-cell.nb-open textarea').first().fill('Typed after saving.');
    await page.locator('.nb-cell.nb-open [data-nb-tool="done"]').click();

    await page.locator('#btn-drafts').click();
    await page.locator('[data-draft-resume="wiki_save_testchar"]').click();
    await expect(page.locator('#editor-modal-text')).toContainText('Open the version you saved?');
    await Promise.all([page.waitForEvent('load'), page.locator('#editor-modal-confirm').click()]);
    await newEditor(page);
    await expect(cell(page, 'overview', 0)).toHaveText('The version I saved.');
    expect(errors).toEqual([]);
});

test('a link to a state opens the new editor on it', async ({ page }) => {
    const errors = await openEditPage(page, { desc: STATES.desc_data, frame: STATES.frame_data, notebook: true, query: '&mode=awakened' });
    await newEditor(page);
    expect(await page.evaluate(() => window.editorActiveMode)).toBe('awakened');
    await expect(cell(page, 'overview', 0)).toHaveText('The awakened overview.');
    expect(errors).toEqual([]);
});

test('a Skill Card\'s Edit Move link opens the new editor on that move, under the bar', async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 600 });
    const errors = await openEditPage(page, { desc: MOVES.desc_data, frame: MOVES.frame_data, tab: 'm1s', notebook: true, query: '&move=kick' });
    await page.waitForSelector('body.notebook-on .nb-move[data-nb-tab="m1s"]', { timeout: 45000 });
    await expect(page.locator('.nb-move[data-nb-tab="m1s"]')).toHaveCount(3);
    const kick = page.locator('.nb-move[data-nb-tab="m1s"]').filter({ has: page.locator('#strategy-kick') });
    const top = await kick.evaluate(el => el.getBoundingClientRect().top);
    const barBottom = await page.locator('.nb-bar').evaluate(el => el.getBoundingClientRect().bottom);
    expect(Math.abs(top - barBottom)).toBeLessThanOrEqual(2);
    expect(errors).toEqual([]);
});

test('the scope tip shows under the bar, and its × hides it for good', async ({ page }) => {
    const errors = await openEditPage(page, { notebook: true });
    await newEditor(page);
    const tip = page.locator('.nb-bar + #editor-scope-tip');
    await expect(tip).toBeVisible();
    await expect(tip).toContainText('One submission covers every tab.');
    await tip.locator('#btn-dismiss-tip').click();
    await expect(page.locator('#editor-scope-tip')).toBeHidden();
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('#editor-modal-text')).toBeHidden();
    await newEditor(page);
    await expect(page.locator('#editor-scope-tip')).toBeHidden();
    expect(errors).toEqual([]);
});

test('Config\'s Actions tab on edit.html has the Edit Conflict Check alone, and it reads the new editor\'s edits', async ({ page }) => {
    const scopes = [{ revision_id: 'rev-9', author_name: 'Another', created_at: new Date().toISOString(), is_mine: false, scope: 'overview', key: 'full' }];
    const errors = await openEditPage(page, { notebook: true, scopes });
    await newEditor(page);
    await cell(page, 'overview', 0).click();
    await page.locator('.nb-cell.nb-open textarea').first().fill('A clashing edit.');
    await page.locator('.nb-bar #btn-editor-config').click();
    const box = page.locator('#editor-config-modal');
    expect(await box.locator('[data-config-tab]').allTextContents()).toEqual(['Editor', 'Actions', 'Page']);
    await box.locator('[data-config-tab="actions"]').click();
    await expect(box.locator('[data-config-action]')).toHaveCount(0);
    await box.locator('[data-conflict-run]').click();
    await expect(box.locator('[data-conflict-result]')).toContainText('This submission changes the same part as your edits');
    await expect(box.locator('[data-conflict-result]')).toContainText('Another');
    expect(errors).toEqual([]);
});

test.describe('on a first visit', () => {
    test.use({ storageState: { cookies: [], origins: [] } });

    test('the editor\'s notice shows over the new editor, and the page is there once it is read', async ({ page }) => {
        const errors = await openEditPage(page, { notebook: true });
        await expect(page.getByText('BEFORE YOU EDIT')).toBeVisible();
        await page.locator('[data-notice-dismiss]').click();
        await expect(page.getByText('BEFORE YOU EDIT')).toBeHidden();
        await newEditor(page);
        await cell(page, 'overview', 0).click();
        await expect(page.locator('.nb-cell.nb-open')).toHaveCount(1);
        expect(errors).toEqual([]);
    });

    test('GOT IT pressed while the new editor is still opening never starts the legacy editor\'s tour', async ({ page }) => {
        let letGo;
        const held = new Promise(resolve => { letGo = resolve; });
        await page.route(/js\/editor\/notebook\/notebook\.js/, async route => { await held; await route.continue(); });
        const step = (sectionTitle) => ({ sectionTitle, blocks: [{ type: 'heading', size: 'h3', content: ['Workspace'] }, { type: 'paragraph', content: ['Where editing happens.'] }] });
        // The guide and the page are one answer here: every page_data read gets it.
        const guide = { ...CHARACTER, tabs: [{ tabId: 'basics', tabLabel: 'Basics', sections: [step('How to use the editor?')] }] };
        const asked = [];
        page.on('console', m => { if (m.text().includes('Editor tutorial unavailable')) asked.push(m.text()); });
        const errors = await openEditPage(page, { desc: guide, notebook: true });
        await page.locator('[data-notice-dismiss]').click();
        // The guide has no section for the new editor, so there is no tour yet.
        await expect.poll(() => asked.length).toBe(1);
        await expect(page.locator('#editor-tutorial')).toHaveCount(0);
        letGo();
        await newEditor(page);
        await expect(page.locator('#editor-tutorial')).toHaveCount(0);
        expect(errors).toEqual([]);
    });
});
