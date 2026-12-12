// The new editor on edit.html: Config's "Try the new editor" switch, on edit.html
// and in the Playground, which opens the page again in the other editor with what
// was on screen. The pages are frozen fixtures served in place of Supabase, with a
// signed-in session made up here, so nothing is read from or sent to the live
// database.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const fixture = (name) => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', name), 'utf8'));
const CHARACTER = fixture('notebook-character-page.json');
const SYSTEM = fixture('notebook-system-page.json');
const NO_MOVES = { m1s: [], skills: [], specials: [] };

// A signed-in editor on a page served from `desc`. `ticket` is what a .single() read
// of one submission returns; `notebook` the switch at the start, seeded once per test
// so a reload keeps what the page itself stored.
async function openEditPage(page, { desc = CHARACTER, frame = NO_MOVES, type = 'character', ticket = null, notebook = false, query = '' } = {}) {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(({ desc, frame, ticket, notebook }) => {
        // Cancel's step back reaches the blank page the test started on.
        if (location.protocol === 'about:') return;
        if (!sessionStorage.getItem('nb-seeded')) {
            sessionStorage.setItem('nb-seeded', '1');
            if (notebook) localStorage.setItem('dsl_notebook_editor', '1');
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
                    client.rpc = async () => ({ data: null, error: null });
                    client.auth.getSession = async () => ({
                        data: { session: { user: { id: 'u-1', email: 'c@b.c' }, access_token: 't' } },
                    });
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
                                then: (resolve) => resolve({ data: [], error: null }),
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
    }, { desc, frame, ticket, notebook });
    await page.goto(`/edit.html?page=testchar&type=${type}&tab=overview${query}`, { waitUntil: 'domcontentloaded' });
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
    test(`at ${width}px Config's switch opens the page in the new editor and back, with what was typed`, async ({ page }) => {
        test.setTimeout(120000);
        await page.setViewportSize({ width, height: 844 });
        const errors = await openEditPage(page);
        await todaysEditor(page);
        expect(await page.evaluate(() => [typeof window.startNotebook,
            document.querySelectorAll('script[src*="notebook"], link[href*="notebook"]').length])).toEqual(['undefined', 0]);
        await page.locator('#block-list textarea').first().fill('Typed in today\'s editor.');

        const visits = await page.evaluate(() => history.length);
        await page.locator('#btn-editor-config').click();
        await expect(theSwitch(page)).not.toBeChecked();
        await expect(page.locator('#editor-config-modal [data-config-section="new-editor"]')).toContainText('Try the new editor');
        await Promise.all([page.waitForEvent('load'), theSwitch(page).click()]);
        await newEditor(page);
        // Opened from the draft the switch wrote, without asking which to load.
        await expect(page.locator('#editor-modal-confirm')).toBeHidden();
        await expect(cell(page, 'overview', 0)).toHaveText('Typed in today\'s editor.');
        await expect(page.locator('.editor-workspace')).toBeHidden();
        // The switch took this visit's place, so Cancel's step back leaves the editor.
        expect(await page.evaluate(() => history.length)).toBe(visits);

        await cell(page, 'overview', 0).click();
        await page.locator('.nb-cell.nb-open textarea').first().fill('Then in the new editor.');
        await page.locator('.nb-cell.nb-open [data-nb-tool="done"]').click();

        await useTool(page, 'Config');
        await expect(theSwitch(page)).toBeChecked();
        await Promise.all([page.waitForEvent('load'), theSwitch(page).click()]);
        await todaysEditor(page);
        await expect(page.locator('.nb-bar')).toHaveCount(0);
        await expect(page.locator('#block-list textarea').first()).toHaveValue('Then in the new editor.');
        expect(await page.evaluate(() => localStorage.getItem('dsl_notebook_editor'))).toBeNull();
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
    await theSwitch(page).check();
    await expect(page.locator('#editor-modal-text')).toContainText('changes not yet sent with UPDATE SUBMISSION are lost');
    await page.locator('#editor-modal-cancel').click();
    await expect(theSwitch(page)).not.toBeChecked();
    await expect(theSwitch(page)).toBeEnabled();
    expect(await page.evaluate(() => localStorage.getItem('dsl_notebook_editor'))).toBeNull();
    await expect(page.locator('.nb-bar')).toHaveCount(0);
    expect(errors).toEqual([]);
});

test('the Playground turns it on in Config too, and its banner has no switch of its own', async ({ page }) => {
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
        .toEqual(['Tab…', '⮌', '⮎', 'Cancel', 'New', 'Pull', 'Feedback']);
    expect(errors).toEqual([]);
});

test('the Tier List stays in today\'s editor with the switch on, and says so', async ({ page }) => {
    await openEditPage(page, { type: 'tierlist', desc: { tabs: [{ id: 'overall', label: 'Overall', tiers: [], changelog: [] }] }, notebook: true });
    await expect(page.locator('#editor-alert-msg')).toHaveText('The Tier List is edited in the current editor, so it stays open there.');
    expect(await page.evaluate(() => document.body.classList.contains('notebook-on'))).toBe(false);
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
        const bar = page.locator('.nb-bar');
        await expect(bar.locator('.nb-bar-title')).toHaveText('EditingTestchar');
        expect(await bar.locator(':scope > button:visible, :scope > a:visible').allTextContents())
            .toEqual(['⮌', '⮎', 'Cancel', 'Drafts', 'Save', 'Submit', 'Feedback']);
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
