// Undo one edit: History's UNDO THIS EDIT opens the editor (?undo=<revision>) on the page as it
// is now, with the parts that edit changed put back as they were before it. A part a later
// edit changed again is asked about, one by one. Submit sends it to the queue like any edit,
// marked as the undo of that edit (qa_metadata.undo_of).
//
// Before: the only way back was RESTORE, staff only, which put a whole old page back and undid
// every later edit too.
//
// The page before and after the edit come from get_page_before_revision and
// get_page_after_revision, answered here; the database's side was probed on the local stack.
const { test, expect } = require('@playwright/test');

const REV = 'aaaaaaaa-0000-4000-8000-000000000001';
const para = (text) => [{ type: 'paragraph', content: text }];
const page0 = (over) => ({
    profile: { name: 'Testchar' }, overview: para('Before overview.'), strategy: para('Strategy one.'),
    counterplay: [{ topic: 'Spacing', content: para('Old advice.') }], extras: [], matchups: [], moveStrategies: {}, ...over,
});
const FRAME = { m1s: [], skills: [], specials: [] };
const BEFORE = page0();
const AFTER = page0({ overview: para('Edit overview.'), counterplay: [{ topic: 'Spacing', content: para('Edited advice.') }] });
// Somebody changed the strategy since, which the undo leaves alone.
const LIVE = { ...AFTER, strategy: para('Later strategy.') };
const EDIT = {
    id: REV, page_id: 'testchar', page_type: 'character', status: 'approved', approved_at: '2026-12-20T10:00:00Z', is_delta: true,
    target_scope: 'multi', target_key: 'batch', delta_payload: [
        { scope: 'overview', key: 'full', payload: para('Edit overview.') },
        { scope: 'counterplay', key: 'Spacing', payload: { topic: 'Spacing', content: para('Edited advice.') } },
    ],
};

async function openUndo(page, { live = LIVE, before = BEFORE, after = AFTER, edit = EDIT, failBefore = null, open = [], url = `/edit.html?page=testchar&type=character&tab=overview&undo=${REV}` } = {}) {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(({ live, before, after, edit, failBefore, open, frame }) => {
        if (!sessionStorage.getItem('undo-seeded')) {
            sessionStorage.setItem('undo-seeded', '1');
            localStorage.setItem('dsl_legacy_editor', '1');
        }
        window.__inserted = [];
        window.__rpc = [];
        Object.defineProperty(window, 'supabase', {
            configurable: true,
            get() { return window.__lib; },
            set(lib) {
                window.__lib = lib;
                if (!lib || !lib.createClient || lib.__patched) return;
                const orig = lib.createClient.bind(lib);
                lib.createClient = (...args) => {
                    const client = orig(...args);
                    client.rpc = async (name, params) => {
                        window.__rpc.push({ name, params });
                        if (name === 'get_page_before_revision') return failBefore ? { data: null, error: { message: failBefore } } : { data: before && { desc_data: before, frame_data: frame, source: 'snapshot' }, error: null };
                        if (name === 'get_page_after_revision') return { data: { desc_data: after, frame_data: frame, source: 'snapshot' }, error: null };
                        if (name === 'latest_game_version') return { data: null, error: { code: 'PGRST202', message: 'no function' } };
                        return { data: name === 'get_open_submission_scopes' ? [] : null, error: null };
                    };
                    client.auth.getSession = async () => ({ data: { session: { user: { id: 'u-1', email: 'c@b.c' }, access_token: 't' } } });
                    const one = (data) => {
                        const c = { select() { return c; }, eq() { return c; }, single: async () => ({ data, error: null }), maybeSingle: async () => ({ data, error: null }) };
                        return c;
                    };
                    client.from = (table) => {
                        if (table === 'page_data') return one(JSON.parse(JSON.stringify({ page_id: 'testchar', desc_data: live, frame_data: frame, updated_at: '2026-12-22T10:00:00Z' })));
                        if (table === 'approved_revisions') return one(edit && JSON.parse(JSON.stringify(edit)));
                        if (table === 'pending_revisions') {
                            const c = {
                                select() { return c; }, eq() { return c; }, in() { return c; }, order() { return c; }, limit() { return c; },
                                single: async () => ({ data: null, error: { message: 'not found' } }),
                                then: (resolve) => resolve({ data: open, error: null }),
                                insert: (rows) => {
                                    window.__inserted.push(...[].concat(rows));
                                    return { select: async () => ({ data: [].concat(rows).map(r => ({ id: 'rev-new', status: 'pending', qa_metadata: {}, ...r })), error: null }) };
                                },
                            };
                            return c;
                        }
                        const chain = new Proxy({}, {
                            get(_t, prop) {
                                if (prop === 'then') return (resolve) => resolve({ data: [], error: null });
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
    }, { live, before, after, edit, failBefore, open, frame: FRAME });
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    return errors;
}

const ready = (page) => page.waitForFunction(() => window.currentEditorCharId && window.editorMasterDescData && document.querySelector('#block-list textarea'), null, { timeout: 45000 });
const master = (page) => page.evaluate(() => window.editorMasterDescData);
const sent = (page) => page.evaluate(async () => (await window.collectEditorDeltas()).map(d => d.scope).sort());
const ask = (page) => page.locator('#editor-custom-modal');

test('an edit nobody changed since opens with only its parts put back', async ({ page }) => {
    const errors = await openUndo(page);
    await ready(page);
    const desc = await master(page);
    expect(desc.overview).toEqual(para('Before overview.'));
    expect(desc.counterplay).toEqual([{ topic: 'Spacing', content: para('Old advice.') }]);
    expect(desc.strategy, 'what came later stays').toEqual(para('Later strategy.'));
    expect(await sent(page)).toEqual(['counterplay', 'overview']);
    await expect(ask(page)).toBeHidden();
    await expect(page.locator('#editor-title')).toHaveText('Undoing an Edit');
    // A refresh is the editor's own: the address no longer asks for the undo.
    await expect(page).not.toHaveURL(/undo=/);
    expect(await page.evaluate(() => window.__rpc.map(c => c.name).filter(n => /revision/.test(n)).sort()))
        .toEqual(['get_page_after_revision', 'get_page_before_revision']);
    expect(errors).toEqual([]);
});

test('Submit sends it as the undo of that edit, its changelog started', async ({ page }) => {
    await openUndo(page);
    await ready(page);
    await page.locator('#submit-payload-btn').click();
    await expect(page.locator('#qa-changelog')).toHaveValue('Undo of #AAAAAAAA');
    await page.locator('#btn-qa-confirm').click();
    await page.waitForFunction(() => window.__inserted.length > 0, null, { timeout: 15000 });
    const rows = await page.evaluate(() => window.__inserted);
    expect(rows.map(r => r.qa_metadata.undo_of)).toEqual(rows.map(() => REV));
    expect(rows[0].qa_metadata.changelog).toBe('Undo of #AAAAAAAA');
    const scopes = rows.flatMap(r => (r.target_scope === 'multi' ? r.delta_payload : [{ scope: r.target_scope }])).map(d => d.scope).sort();
    expect(scopes).toEqual(['counterplay', 'overview']);
});

test('a part changed again since is asked about, and PUT IT BACK puts it back', async ({ page }) => {
    await openUndo(page, { live: { ...LIVE, counterplay: [{ topic: 'Spacing', content: para('Later advice.') }] } });
    await expect(ask(page)).toBeVisible({ timeout: 45000 });
    const text = await page.locator('#editor-modal-text').evaluate(el => el.innerText);
    expect(text).toContain('Spacing');
    expect(text).toContain('got approved while you were editing');
    await page.locator('#editor-modal-confirm', { hasText: 'PUT IT BACK' }).click();
    await ready(page);
    expect((await master(page)).counterplay).toEqual([{ topic: 'Spacing', content: para('Old advice.') }]);
    expect(await sent(page)).toEqual(['counterplay', 'overview']);
});

test('and KEEP THE CHANGED ONE leaves it as it is now', async ({ page }) => {
    await openUndo(page, { live: { ...LIVE, counterplay: [{ topic: 'Spacing', content: para('Later advice.') }] } });
    await expect(ask(page)).toBeVisible({ timeout: 45000 });
    await page.locator('#editor-modal-cancel', { hasText: 'KEEP THE CHANGED ONE' }).click();
    await ready(page);
    const desc = await master(page);
    expect(desc.counterplay).toEqual([{ topic: 'Spacing', content: para('Later advice.') }]);
    expect(desc.overview).toEqual(para('Before overview.'));
    expect(await sent(page)).toEqual(['overview']);
});

test('only the parts changed again are asked about', async ({ page }) => {
    await openUndo(page, { live: { ...LIVE, counterplay: [{ topic: 'Spacing', content: para('Later advice.') }] } });
    await expect(ask(page)).toBeVisible({ timeout: 45000 });
    await page.locator('#editor-modal-confirm').click();
    await ready(page);
    await page.waitForTimeout(500);
    await expect(ask(page)).toBeHidden();
});

test('an edit already put back by somebody else leaves nothing to undo', async ({ page }) => {
    await openUndo(page, { live: { ...BEFORE } });
    await expect(page.locator('#editor-alert-msg')).toHaveText("This page is the same before and after this edit (how? I honestly don't know), so there is nothing to undo.", { timeout: 45000 });
    await page.locator('#editor-alert-ok').click();
    await ready(page);
    expect(await sent(page)).toEqual([]);
    expect(await page.evaluate(() => window.editorUndoOf || null)).toBeNull();
});

test('an edit with no page before it cannot be undone, and the live page opens', async ({ page }) => {
    await openUndo(page, { before: null });
    await expect(page.locator('#editor-alert-msg')).toHaveText('This edit cannot be undone, because the page as it was before it is not known.', { timeout: 45000 });
    await page.locator('#editor-alert-ok').click();
    await ready(page);
    expect((await master(page)).overview).toEqual(para('Edit overview.'));
    expect(await sent(page)).toEqual([]);
});

test('an edit of another page is not undone here', async ({ page }) => {
    await openUndo(page, { edit: { ...EDIT, page_id: 'vessel' } });
    await expect(page.locator('#editor-alert-msg')).toHaveText('This edit cannot be undone, because the page as it was before it is not known.', { timeout: 45000 });
});

test('a failed read says so, and the live page opens', async ({ page }) => {
    await openUndo(page, { failBefore: 'network down' });
    await expect(page.locator('#editor-alert-msg')).toHaveText('(network down)\nCould not load this edit to undo it.', { timeout: 45000 });
    await page.locator('#editor-alert-ok').click();
    await ready(page);
    expect(await sent(page)).toEqual([]);
});

test('the undo is kept with its draft, so a refresh still sends it as the undo', async ({ page }) => {
    await openUndo(page);
    await ready(page);
    await page.evaluate(() => window.saveLocalDraft());
    const kept = await page.evaluate(() => JSON.parse(localStorage.getItem('wiki_draft_testchar')));
    expect(kept.undoOf).toBe(REV);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(ask(page)).toBeVisible({ timeout: 45000 });
    await page.locator('#editor-modal-confirm').click();
    await ready(page);
    expect(await page.evaluate(() => window.editorUndoOf)).toBe(REV);
    expect((await master(page)).overview).toEqual(para('Before overview.'));
});

test('an open submission on the page does not take the undo\'s place', async ({ page }) => {
    await openUndo(page, { open: [{ id: 'bbbbbbbb-0000-4000-8000-000000000009', author_id: 'u-1', status: 'pending', created_at: '2026-12-23T10:00:00Z' }] });
    await ready(page);
    await expect(ask(page)).toBeHidden();
    expect((await master(page)).overview).toEqual(para('Before overview.'));
});
