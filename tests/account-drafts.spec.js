// Drafts kept with the account (editor_drafts). Signed in, the auto-save and Save go to the
// account as well as the browser, so a draft survives clearing the browser and follows its
// editor to another device. The account keeps only what was changed, against the version the
// draft began from, and a save from a device that has not seen the last one asks which to
// keep. The table is answered here, from one store every page of a test shares, so two
// contexts are two devices on one account; its policies and limits are the database's
// (supabase/migrations/20261224000002_editor_drafts.sql).
const { test, expect } = require('@playwright/test');

const B = '2026-12-20T10:00:00+00:00';
const L = '2026-12-22T10:00:00+00:00';
const para = (text) => [{ type: 'paragraph', content: text }];

// The page as a draft's author found it, and after somebody else's edit was approved.
const BASE = {
    desc: { profile: { name: 'Testchar' }, overview: para('Base overview.'), strategy: para('Base strategy.'), extras: [], matchups: [], moveStrategies: {} },
    frame: { m1s: [{ id: 'm1-1', name: 'Jab', startup: 8 }], skills: [] },
};
const LIVE = { desc: { ...BASE.desc, strategy: para('Their strategy.') }, frame: BASE.frame };

// The account's table, as PostgREST answers it: own rows only, a version per save, one row a
// page and kind. `fail` answers every call with an error.
function accountStore() {
    const db = { rows: [], calls: [], fail: null, delay: 0, clock: Date.parse('2026-12-24T10:00:00Z') };
    const pick = (row, cols) => {
        if (!cols || cols === '*') return { ...row };
        const out = {};
        cols.split(',').map(c => c.trim()).forEach((col) => {
            const path = col.match(/^(\w+):body->>(\w+)$/);
            if (path) out[path[1]] = row.body && row.body[path[2]] != null ? String(row.body[path[2]]) : null;
            else out[col] = row[col];
        });
        return out;
    };
    db.handle = async (user, q) => {
        db.calls.push({ user, op: q.op, filters: q.filters, payload: q.payload });
        // A slow network: each write answers `delay` ms after it arrived, in the order they came.
        if (db.delay && q.op !== 'select') await new Promise(res => setTimeout(res, db.delay));
        if (db.fail) return { data: null, error: { code: 'XX000', message: db.fail } };
        const hit = row => row.user_id === user && Object.entries(q.filters).every(([k, v]) => String(row[k]) === String(v));
        const now = new Date(db.clock += 1000).toISOString();
        const tooBig = p => p && p.body && JSON.stringify(p.body).length > 524288;
        let list = db.rows.filter(hit);
        if (q.op === 'insert') {
            if (db.rows.some(r => r.user_id === user && r.page_id === q.payload.page_id && r.kind === q.payload.kind)) {
                return { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint "editor_drafts_one_per_kind"' } };
            }
            if (tooBig(q.payload)) return { data: null, error: { code: '23514', message: 'new row for relation "editor_drafts" violates check constraint "editor_drafts_body_size"' } };
            list = [{ user_id: user, page_type: 'character', ...JSON.parse(JSON.stringify(q.payload)), version: 1, saved_at: now }];
            db.rows.push(list[0]);
        } else if (q.op === 'update') {
            if (tooBig(q.payload)) return { data: null, error: { code: '23514', message: 'new row for relation "editor_drafts" violates check constraint "editor_drafts_body_size"' } };
            list.forEach(row => Object.assign(row, JSON.parse(JSON.stringify(q.payload)), { version: row.version + 1, saved_at: now }));
        } else if (q.op === 'delete') {
            db.rows = db.rows.filter(row => !list.includes(row));
        }
        const out = list.map(row => pick(row, q.cols));
        if (q.one === 'single') return out.length === 1 ? { data: out[0], error: null } : { data: null, error: { code: 'PGRST116', message: 'no rows' } };
        if (q.one === 'maybe') return { data: out[0] || null, error: null };
        return { data: out, error: null };
    };
    db.put = (row) => db.rows.push({ user_id: 'u-1', page_id: 'testchar', page_type: 'character', version: 1, saved_at: new Date(db.clock += 1000).toISOString(), ...row });
    return db;
}

// The editor on testchar, signed in as u-1 (or not), talking to `db` for its drafts.
async function openEditor(page, db, { signedIn = true, live = LIVE, updatedAt = L, asOf = BASE, browserDraft = null, submissions = [], ticket = null, playground = false, url = '/edit.html?char=testchar&tab=overview', restore = null } = {}) {
    await page.exposeFunction('__draftsCall', (q) => db.handle('u-1', q));
    await page.addInitScript(({ signedIn, live, updatedAt, asOf, browserDraft, submissions, ticket, playground }) => {
        if (playground && !localStorage.getItem('dsl_playground')) {
            localStorage.setItem('dsl_playground', JSON.stringify({ timestamp: Date.now(), charId: 'playground', pageType: 'character', tabId: 'overview', desc_data: live.desc, frame_data: live.frame }));
        }
        if (browserDraft && !sessionStorage.getItem('draft-put')) {
            localStorage.setItem('wiki_draft_testchar', JSON.stringify(browserDraft));
            sessionStorage.setItem('draft-put', '1');
        }
        window.__live = { desc_data: live.desc, frame_data: live.frame, updated_at: updatedAt, page_id: 'testchar', page_type: 'character' };
        window.__inserted = [];
        window.__rpc = [];
        const drafts = () => {
            const q = { op: 'select', filters: {}, payload: null, cols: null, one: null };
            const run = () => window.__draftsCall(q);
            const chain = {
                select(cols) { if (q.op === 'select') q.cols = cols; else q.cols = q.cols || cols; return chain; },
                insert(p) { q.op = 'insert'; q.payload = p; q.cols = null; return chain; },
                update(p) { q.op = 'update'; q.payload = p; q.cols = null; return chain; },
                delete() { q.op = 'delete'; return chain; },
                eq(k, v) { q.filters[k] = v; return chain; },
                single() { q.one = 'single'; return run(); },
                maybeSingle() { q.one = 'maybe'; return run(); },
                then(resolve, reject) { return run().then(resolve, reject); },
            };
            return chain;
        };
        const nothing = new Proxy({}, {
            get(_t, prop) {
                if (prop === 'then') return (resolve) => resolve({ data: [], error: null });
                if (prop === 'single' || prop === 'maybeSingle') return async () => ({ data: null, error: null });
                return () => nothing;
            },
        });
        Object.defineProperty(window, 'supabase', {
            configurable: true,
            get() { return window.__lib; },
            set(lib) {
                window.__lib = lib;
                if (!lib || !lib.createClient || lib.__patched) return;
                const orig = lib.createClient.bind(lib);
                lib.createClient = (...args) => {
                    const client = orig(...args);
                    client.auth.getSession = async () => ({ data: { session: signedIn ? { user: { id: 'u-1', email: 'c@b.c' }, access_token: 't' } : null } });
                    client.rpc = async (name, params) => {
                        window.__rpc.push({ name, params });
                        if (name === 'get_page_as_of') return { data: { desc_data: asOf.desc, frame_data: asOf.frame, source: 'snapshot' }, error: null };
                        return { data: null, error: null };
                    };
                    client.from = (table) => {
                        if (table === 'editor_drafts') return drafts();
                        if (table === 'page_data') {
                            const row = () => JSON.parse(JSON.stringify(window.__live));
                            return { select() { return this; }, eq() { return this; }, single: async () => ({ data: row(), error: null }), maybeSingle: async () => ({ data: row(), error: null }) };
                        }
                        if (table === 'pending_revisions') {
                            const answer = { data: submissions, error: null };
                            const one = async () => (ticket ? { data: ticket, error: null } : { data: null, error: { code: 'PGRST116', message: 'no rows' } });
                            const list = { select: () => list, eq: () => list, in: () => list, order: () => list, limit: () => list, single: one, maybeSingle: one, then: (res) => Promise.resolve(answer).then(res) };
                            return {
                                insert: (rows) => {
                                    window.__inserted.push(...[].concat(rows));
                                    return { select: async () => ({ data: [].concat(rows).map((r, i) => ({ id: `new-${i}`, status: 'pending', ...r })), error: null }) };
                                },
                                select: () => list,
                            };
                        }
                        return nothing;
                    };
                    return client;
                };
                lib.__patched = true;
            },
        });
    }, { signedIn, live, updatedAt, asOf, browserDraft, submissions, ticket, playground });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    if (restore !== null) {
        await expect(page.locator('#editor-custom-modal')).toBeVisible({ timeout: 45000 });
        page.restoreText = await page.locator('#editor-modal-text').evaluate(el => el.innerText);
        await page.locator(restore ? '#editor-modal-confirm' : '#editor-modal-cancel').click();
    }
    await page.waitForFunction(() => window.currentEditorCharId && window.editorMasterDescData && document.querySelector('#block-list .block-card textarea.editor-textarea'), null, { timeout: 45000 });
    return errors;
}

const field = (page) => page.locator('#block-list .block-card').first().locator('textarea.editor-textarea');
const overviewOf = (page) => page.evaluate(() => window.editorMasterDescData.overview);
const draftCalls = (db, op) => db.calls.filter(c => !op || c.op === op);

test('a change reaches the account a moment after it, as only what changed and where it began', async ({ page }) => {
    const db = accountStore();
    const errors = await openEditor(page, db);
    await field(page).fill('My overview.');
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('wiki_draft_testchar') || 'null'))).not.toBeNull();
    expect(draftCalls(db, 'insert'), 'not while the editor is still at it').toEqual([]);

    await expect.poll(() => db.rows.length, { timeout: 8000 }).toBe(1);
    const [row] = db.rows;
    expect(row).toMatchObject({ page_id: 'testchar', kind: 'auto', page_type: 'character', version: 1 });
    expect(row.body.basedOn).toBe(L);
    expect(row.body.deltas).toEqual([{ scope: 'overview', key: 'full', payload: expect.any(Array) }]);
    expect(JSON.stringify(row.body.deltas[0].payload)).toContain('My overview.');
    expect(row.body, 'never the whole page').not.toHaveProperty('desc_data');
    expect(row.body.timestamp, 'the same save as the browser\'s').toBe(await page.evaluate(() => JSON.parse(localStorage.getItem('wiki_draft_testchar')).timestamp));

    // The next change names the version it read.
    await field(page).fill('My overview, again.');
    await expect.poll(() => db.rows[0].version, { timeout: 8000 }).toBe(2);
    expect(draftCalls(db, 'update').map(c => c.filters)).toEqual([{ page_id: 'testchar', kind: 'auto', version: 1 }]);
    expect(db.rows).toHaveLength(1);
    expect(errors).toEqual([]);
});

test('the same draft again sends nothing, so no version goes up for nothing', async ({ page }) => {
    const db = accountStore();
    await openEditor(page, db);
    await field(page).fill('Once.');
    await expect.poll(() => db.rows.length, { timeout: 8000 }).toBe(1);
    // Sync writes the auto-save again with nothing changed, as Save and switching editors do.
    await page.evaluate(() => window.saveLocalDraft());
    await page.waitForTimeout(3800);
    expect(draftCalls(db, 'update')).toEqual([]);
    expect(db.rows[0].version).toBe(1);
});

test('a save still on its way is not taken for another device\'s', async ({ page }) => {
    const db = accountStore();
    await openEditor(page, db);
    db.delay = 4500;
    await field(page).fill('First.');
    await expect.poll(() => draftCalls(db, 'insert').length, { timeout: 8000 }).toBe(1);
    // The second is due while the first is still on its way.
    await field(page).fill('Second.');
    await expect.poll(() => JSON.stringify(db.rows.map(r => r.body.deltas)), { timeout: 15000 }).toContain('Second.');
    await expect(page.locator('#editor-custom-modal')).toBeHidden();
    expect(db.rows).toHaveLength(1);
    expect(db.rows[0].version).toBe(2);
});

test('Save sends at once, as its own row beside the auto-save', async ({ page }) => {
    const db = accountStore();
    await openEditor(page, db);
    await field(page).fill('Kept by Save.');
    await page.click('#btn-save');
    await expect(page.locator('#btn-save')).toHaveText('Saved!');
    const saved = db.rows.find(r => r.kind === 'saved');
    expect(saved, 'sent before Saved! shows').toBeTruthy();
    expect(JSON.stringify(saved.body.deltas)).toContain('Kept by Save.');
});

test('leaving the page sends a waiting save at once', async ({ page }) => {
    const db = accountStore();
    await openEditor(page, db);
    await field(page).fill('Typed, then away.');
    await expect.poll(() => page.evaluate(() => !!localStorage.getItem('wiki_draft_testchar'))).toBe(true);
    await page.evaluate(() => {
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
        document.dispatchEvent(new Event('visibilitychange'));
    });
    await expect.poll(() => db.rows.length, { timeout: 1500 }).toBe(1);
});

test('a cleared browser is offered the account\'s draft, laid on the page as it is now', async ({ page }) => {
    const db = accountStore();
    db.put({ kind: 'auto', body: { timestamp: Date.parse('2026-12-21T09:00:00Z'), tabId: 'overview', moveId: '', mode: null, basedOn: B, bothChanged: [], deltas: [{ scope: 'overview', key: 'full', payload: para('My overview.') }] } });
    const errors = await openEditor(page, db, { restore: true });
    expect(page.restoreText).toBe(`There is a cloud draft for this character that was saved at ${await page.evaluate(() => new Date(Date.parse('2026-12-21T09:00:00Z')).toLocaleString())}.\n\nDo you want to restore the draft, or load just the live page?`);
    expect(await overviewOf(page)).toEqual(para('My overview.'));
    expect(await page.evaluate(() => window.editorMasterDescData.strategy), 'what was approved since stays').toEqual(para('Their strategy.'));
    expect(await page.evaluate(() => window.__rpc.filter(c => c.name === 'get_page_as_of').map(c => c.params))).toEqual([{ p_page_id: 'testchar', p_at: B }]);
    expect(errors).toEqual([]);
});

test('a part both the account\'s draft and somebody else changed is named at Submit', async ({ page }) => {
    const db = accountStore();
    db.put({ kind: 'auto', body: { timestamp: Date.parse('2026-12-21T09:00:00Z'), tabId: 'overview', moveId: '', mode: null, basedOn: B, bothChanged: [], deltas: [{ scope: 'strategy', key: 'full', payload: para('My strategy.') }] } });
    await openEditor(page, db, { restore: true });
    expect(await page.evaluate(() => window.editorMasterDescData.strategy), 'the draft\'s version stays').toEqual(para('My strategy.'));
    expect(await page.evaluate(() => window.editorBothChanged)).toEqual([{ scope: 'strategy', key: 'full' }]);
});

test('the browser\'s draft is offered when it is the newer of the two', async ({ page }) => {
    const db = accountStore();
    db.put({ kind: 'auto', body: { timestamp: Date.parse('2026-12-21T09:00:00Z'), tabId: 'overview', basedOn: L, bothChanged: [], deltas: [{ scope: 'overview', key: 'full', payload: para('Account overview.') }] } });
    const browserDraft = { timestamp: Date.parse('2026-12-21T10:00:00Z'), charId: 'testchar', pageType: 'character', tabId: 'overview', moveId: '', desc_data: { ...LIVE.desc, overview: para('Browser overview.') }, frame_data: LIVE.frame, mode: null, basedOn: L, bothChanged: [] };
    await openEditor(page, db, { browserDraft, restore: true });
    expect(page.restoreText).toContain('An unsaved local draft was found');
    expect(await overviewOf(page)).toEqual(para('Browser overview.'));
});

test('and the account\'s when it is newer than the browser\'s', async ({ page }) => {
    const db = accountStore();
    db.put({ kind: 'auto', body: { timestamp: Date.parse('2026-12-21T11:00:00Z'), tabId: 'overview', basedOn: L, bothChanged: [], deltas: [{ scope: 'overview', key: 'full', payload: para('Account overview.') }] } });
    const browserDraft = { timestamp: Date.parse('2026-12-21T10:00:00Z'), charId: 'testchar', pageType: 'character', tabId: 'overview', moveId: '', desc_data: { ...LIVE.desc, overview: para('Browser overview.') }, frame_data: LIVE.frame, mode: null, basedOn: L, bothChanged: [] };
    await openEditor(page, db, { browserDraft, restore: true });
    expect(page.restoreText).toContain('There is a cloud draft for this character');
    expect(await overviewOf(page)).toEqual(para('Account overview.'));
});

test('the "already submitted" warning comes from the account\'s own newest submission', async ({ page }) => {
    const db = accountStore();
    db.put({ kind: 'auto', body: { timestamp: Date.parse('2026-12-21T09:00:00Z'), tabId: 'overview', basedOn: L, bothChanged: [], deltas: [{ scope: 'overview', key: 'full', payload: para('Sent already.') }] } });
    await openEditor(page, db, { submissions: [{ page_id: 'testchar', created_at: '2026-12-21T12:00:00Z' }], restore: false });
    const sent = await page.evaluate(() => window.duplicateDraftWarning(Date.parse('2026-12-21T12:00:00Z')));
    expect(page.restoreText).toBe(`There is a cloud draft for this character that was already submitted by you.\n\n${sent}\n\nDo you want to restore it anyway, or load the live cloud version?`);
});

// Two devices on one account: a second context is a second browser.
async function secondDevice(browser) {
    const context = await browser.newContext({ storageState: test.info().project.use.storageState });
    return { context, page: await context.newPage() };
}

test('a save from a device that has not seen the other\'s asks, and KEEP THIS ONE writes over it', async ({ page, browser }) => {
    const db = accountStore();
    const other = await secondDevice(browser);
    await openEditor(other.page, db);
    await openEditor(page, db);
    await field(page).fill('From this device.');
    await expect.poll(() => db.rows.length, { timeout: 8000 }).toBe(1);

    await field(other.page).fill('From the other device.');
    const box = other.page.locator('#editor-custom-modal');
    await expect(box).toBeVisible({ timeout: 8000 });
    const at = await other.page.evaluate((iso) => new Date(iso).toLocaleString(), db.rows[0].saved_at);
    expect(await other.page.locator('#editor-modal-text').evaluate(el => el.innerText)).toBe(`Your draft of this page was changed on another device at ${at} while it was open here.\n\nDo you want to open that version, or keep the one here?`);
    expect(JSON.stringify(db.rows[0].body.deltas), 'nothing written over before the pick').toContain('From this device.');

    await other.page.locator('#editor-modal-alt', { hasText: 'KEEP THIS ONE' }).click();
    await expect.poll(() => JSON.stringify(db.rows[0].body.deltas)).toContain('From the other device.');
    expect(db.rows[0].version).toBe(2);
    expect(db.rows).toHaveLength(1);
    await other.context.close();
});

test('OPEN THAT VERSION opens the other device\'s draft', async ({ page, browser }) => {
    const db = accountStore();
    const other = await secondDevice(browser);
    await openEditor(other.page, db);
    await openEditor(page, db);
    await field(page).fill('From this device.');
    await expect.poll(() => db.rows.length, { timeout: 8000 }).toBe(1);

    await field(other.page).fill('From the other device.');
    await expect(other.page.locator('#editor-custom-modal')).toBeVisible({ timeout: 8000 });
    await other.page.locator('#editor-modal-confirm', { hasText: 'OPEN THAT VERSION' }).click();
    await other.page.waitForURL(/draftKey=account%3Aauto/);
    await other.page.waitForFunction(() => window.editorMasterDescData && document.querySelector('#block-list .block-card textarea.editor-textarea'), null, { timeout: 45000 });
    expect(JSON.stringify(await overviewOf(other.page))).toContain('From this device.');
    expect(JSON.stringify(db.rows[0].body.deltas), 'and nothing was written over').toContain('From this device.');
    await other.context.close();
});

test('closing the box writes nothing, and the next save asks again', async ({ page, browser }) => {
    const db = accountStore();
    const other = await secondDevice(browser);
    await openEditor(other.page, db);
    await openEditor(page, db);
    await field(page).fill('From this device.');
    await expect.poll(() => db.rows.length, { timeout: 8000 }).toBe(1);

    await field(other.page).fill('From the other device.');
    await expect(other.page.locator('#editor-custom-modal')).toBeVisible({ timeout: 8000 });
    await other.page.locator('#editor-modal-cancel').click();
    await expect(other.page.locator('#editor-custom-modal')).toBeHidden();
    await field(other.page).fill('From the other device, again.');
    await expect(other.page.locator('#editor-custom-modal')).toBeVisible({ timeout: 8000 });
    expect(JSON.stringify(db.rows[0].body.deltas)).toContain('From this device.');
    expect(db.rows[0].version).toBe(1);
    await other.context.close();
});

test('Drafts lists a draft kept only with the account, and RESUME opens it', async ({ page }) => {
    const db = accountStore();
    db.put({ kind: 'saved', body: { timestamp: Date.parse('2026-12-21T09:00:00Z'), tabId: 'overview', moveId: '', basedOn: L, bothChanged: [], deltas: [{ scope: 'overview', key: 'full', payload: para('Saved on the other device.') }] } });
    await openEditor(page, db);
    await page.evaluate(() => window.openDraftManager());
    const row = page.locator('#draft-list-container .draft-row-saved');
    await expect(row).toHaveCount(1);
    await expect(row.locator('.draft-row-title')).toContainText('Testchar');
    await expect(row.locator('.draft-row-timestamp')).toContainText(await page.evaluate(() => new Date(Date.parse('2026-12-21T09:00:00Z')).toLocaleString()));
    await row.locator('.draft-resume-btn').click();
    // This page's own Save asks first.
    await page.locator('#editor-modal-confirm', { hasText: 'OPEN SAVED' }).click();
    await page.waitForURL(/draftKey=account%3Asaved/);
    await page.waitForFunction(() => window.editorMasterDescData && document.querySelector('#block-list .block-card textarea.editor-textarea'), null, { timeout: 45000 });
    expect(await overviewOf(page)).toEqual(para('Saved on the other device.'));
});

test('one draft in both places is one row, and DISCARD removes both', async ({ page }) => {
    const db = accountStore();
    await openEditor(page, db);
    await field(page).fill('Here and there.');
    await expect.poll(() => db.rows.length, { timeout: 8000 }).toBe(1);
    await page.evaluate(() => window.openDraftManager());
    const rows = page.locator('#draft-list-container .draft-row-auto');
    await expect(rows).toHaveCount(1);
    await expect.poll(() => db.calls.filter(c => c.op === 'select').length).toBeGreaterThan(1);
    await expect(rows).toHaveCount(1);
    await rows.locator('.draft-discard-btn').click();
    await page.locator('#editor-confirm-delete-btn, #editor-modal-confirm', { hasText: 'DISCARD DRAFT' }).first().click();
    await expect.poll(() => db.rows.length).toBe(0);
    expect(await page.evaluate(() => localStorage.getItem('wiki_draft_testchar'))).toBeNull();
    expect(draftCalls(db, 'delete').map(c => c.filters)).toEqual([{ page_id: 'testchar', kind: 'auto' }]);
});

test('a draft over 512 KB stays in this browser, and the editor is told once', async ({ page }) => {
    const db = accountStore();
    await openEditor(page, db);
    await page.evaluate(() => { window.editorMasterDescData.overview = [{ type: 'paragraph', content: 'x'.repeat(530 * 1024) }]; window.saveLocalDraft(); });
    await expect(page.locator('#editor-alert-msg')).toHaveText('The limit for a cloud draft is 512 KB, so this draft will be saved in the browser instead.', { timeout: 8000 });
    await page.locator('#editor-alert-ok').click();
    await page.evaluate(() => window.saveLocalDraft());
    await page.waitForTimeout(3800);
    await expect(page.locator('#editor-alert-modal')).toBeHidden();
    expect(db.rows).toEqual([]);
});

test('when the account cannot be read, the editor is told and this browser\'s drafts still work', async ({ page }) => {
    const db = accountStore();
    db.fail = 'network down';
    await openEditor(page, db, { url: '/edit.html?char=testchar&tab=overview' }).catch(() => {});
    await expect(page.locator('#editor-alert-msg')).toHaveText('(network down)\nCould not read your cloud drafts.', { timeout: 45000 });
    await page.locator('#editor-alert-ok').click();
    await field(page).fill('Kept here.');
    await expect.poll(() => page.evaluate(() => JSON.stringify(JSON.parse(localStorage.getItem('wiki_draft_testchar') || '{}').desc_data || {}))).toContain('Kept here.');
    await page.waitForTimeout(3800);
    expect(draftCalls(db).filter(c => c.op !== 'select'), 'nothing is saved against versions never read').toEqual([]);
});

test('Drafts says when the account cannot be read, the error on its own line', async ({ page }) => {
    const db = accountStore();
    await openEditor(page, db);
    db.fail = 'network down';
    await page.evaluate(() => window.openDraftManager());
    const notes = page.locator('#draft-list-container .draft-empty-msg');
    await expect(notes).toHaveCount(2);
    expect(await notes.evaluateAll(els => els.map(el => el.innerText))).toEqual(['No drafts found.', '(network down)\nCould not read your cloud drafts.']);
});

for (const [name, opts] of [
    ['signed out', { signedIn: false }],
    ['a submission being updated', {
        url: '/edit.html?char=testchar&tab=overview&editTicket=aaaaaaaa-0000-4000-8000-000000000001',
        ticket: { id: 'aaaaaaaa-0000-4000-8000-000000000001', page_id: 'testchar', page_type: 'character', author_id: 'u-1', author_name: 'Me', status: 'pending', is_delta: true, target_scope: 'overview', target_key: 'full', delta_payload: para('Ticket overview.'), desc_data: {}, frame_data: {}, qa_metadata: {}, created_at: '2026-12-21T10:00:00Z' },
    }],
    ['the Playground', { url: '/edit.html?playground', playground: true }],
]) {
    test(`${name}: drafts stay in this browser, and the account is never asked`, async ({ page }) => {
        test.setTimeout(90000);
        const db = accountStore();
        await openEditor(page, db, opts).catch(() => {});
        await page.waitForFunction(() => window.editorMasterDescData, null, { timeout: 45000 });
        await page.evaluate(() => { window.editorMasterDescData.overview = [{ type: 'paragraph', content: 'Not for the account.' }]; window.saveLocalDraft(); });
        await page.waitForTimeout(3800);
        expect(db.calls).toEqual([]);
    });
}
