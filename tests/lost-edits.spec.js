// Lost edits: an edit is measured against the page it started from, never today's page.
// The bug (owner, 2026-12-21): one person's edit is approved, and a second person's,
// started from the older page, deletes the first's work when it is approved. Restoring an
// old draft did it too: the draft replaced the whole page, so everything approved since
// counted as the author's change. Here the editor records where an edit started
// (based_on), rebases an old draft onto the live page, and at Submit names any part
// somebody else changed too. Approval's own check is admin-lost-edits.spec.js.
const { test, expect } = require('@playwright/test');

const B = '2026-12-20T10:00:00+00:00';
const L = '2026-12-22T10:00:00+00:00';
const para = (text) => [{ type: 'paragraph', content: text }];

// The page as the draft's author found it.
const BASE = {
    desc: { profile: { name: 'Testchar' }, overview: para('Base overview.'), strategy: para('Base strategy.'), extras: [], matchups: [], moveStrategies: {} },
    frame: { m1s: [{ id: 'm1-1', name: 'Jab', startup: 8 }], skills: [{ id: 'sk-1', name: 'Dash' }] },
};
// And after somebody else's edit was approved: the General Strategy and the Dash card's notes.
const LIVE = {
    desc: { ...BASE.desc, strategy: para('Their strategy.'), moveStrategies: { 'sk-1': para('Their note.') } },
    frame: BASE.frame,
};

async function openEditor(page, { live = LIVE, updatedAt = L, draft = null, asOf = { desc_data: BASE.desc, frame_data: BASE.frame, source: 'snapshot' }, asOfError = null } = {}) {
    await page.addInitScript(({ live, updatedAt, draft, asOf, asOfError }) => {
        if (draft && !sessionStorage.getItem('draft-put')) {
            localStorage.setItem('wiki_draft_testchar', JSON.stringify(draft));
            sessionStorage.setItem('draft-put', '1');
        }
        window.__live = { desc_data: live.desc, frame_data: live.frame, updated_at: updatedAt, page_id: 'testchar', page_type: 'character' };
        window.__inserted = [];
        window.__updated = [];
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
                    client.auth.getSession = async () => ({ data: { session: { user: { id: 'u-1', email: 'c@b.c' }, access_token: 't' } } });
                    client.rpc = async (name, params) => {
                        window.__rpc.push({ name, params });
                        if (name === 'get_page_as_of') return asOfError ? { data: null, error: { message: asOfError } } : { data: asOf, error: null };
                        return { data: null, error: null };
                    };
                    const nothing = new Proxy({}, {
                        get(_t, prop) {
                            if (prop === 'then') return (resolve) => resolve({ data: [], error: null });
                            if (prop === 'single' || prop === 'maybeSingle') return async () => ({ data: null, error: null });
                            return () => nothing;
                        },
                    });
                    client.from = (table) => {
                        if (table === 'page_data') {
                            const row = () => JSON.parse(JSON.stringify(window.__live));
                            return { select() { return this; }, eq() { return this; }, single: async () => ({ data: row(), error: null }), maybeSingle: async () => ({ data: row(), error: null }) };
                        }
                        if (table === 'pending_revisions') {
                            return {
                                insert: (rows) => {
                                    window.__inserted.push(...[].concat(rows));
                                    return { select: async () => ({ data: [].concat(rows).map((r, i) => ({ id: `new-${i}`, status: 'pending', ...r })), error: null }) };
                                },
                                update: (payload) => { window.__updated.push(payload); return { eq: async () => ({ error: null }) }; },
                                select: () => nothing,
                            };
                        }
                        return nothing;
                    };
                    return client;
                };
                lib.__patched = true;
            },
        });
    }, { live, updatedAt, draft, asOf, asOfError });

    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto('/edit.html?char=testchar&tab=overview', { waitUntil: 'domcontentloaded' });
    if (draft) await page.locator('#editor-modal-confirm', { hasText: 'RESTORE DRAFT' }).click();
    await page.waitForFunction(() => window.currentEditorCharId === 'testchar' && typeof window.openQAModal === 'function' && window.editorMasterDescData, null, { timeout: 45000 });
    await page.evaluate(() => {
        localStorage.removeItem('wiki_last_submit_time');
        window.openQAModal = async () => ({ changelog: 'test', confidence: 'high', evidence: '' });
        window.triggerManualSync = async () => {};
    });
    return errors;
}

const sent = (page) => page.evaluate(() => window.__inserted.flatMap(r => (r.target_scope === 'multi' ? r.delta_payload : [{ scope: r.target_scope, key: r.target_key, payload: r.delta_payload }])));
async function submitAndWait(page) {
    await page.locator('#submit-payload-btn').click();
    await page.waitForFunction(() => window.__inserted.length > 0 || window.__updated.length > 0, null, { timeout: 15000 });
}
const draftOf = (desc, extra = {}) => ({ timestamp: Date.parse('2026-12-21T09:00:00Z'), charId: 'testchar', pageType: 'character', tabId: 'overview', moveId: '', desc_data: desc, frame_data: BASE.frame, mode: null, ...extra });

test('an old draft keeps what was approved since: only what its author changed is sent', async ({ page }) => {
    const errors = await openEditor(page, { draft: draftOf({ ...BASE.desc, overview: para('My overview.') }, { basedOn: B }) });
    expect(await page.evaluate(() => window.__rpc.filter(c => c.name === 'get_page_as_of').map(c => c.params))).toEqual([{ p_page_id: 'testchar', p_at: B }]);
    // The editor holds the page as it is now, with the draft's own change on it.
    const held = await page.evaluate(() => ({ strategy: window.editorMasterDescData.strategy, note: window.editorMasterDescData.moveStrategies['sk-1'], overview: window.editorMasterDescData.overview }));
    expect(held).toEqual({ strategy: para('Their strategy.'), note: para('Their note.'), overview: para('My overview.') });

    await submitAndWait(page);
    expect(await sent(page)).toEqual([{ scope: 'overview', key: 'full', payload: para('My overview.') }]);
    expect(await page.evaluate(() => window.__inserted[0].based_on), 'started from the page it was rebased onto').toBe(L);
    expect(errors).toEqual([]);
});

test('a part both the draft and somebody else changed is named at Submit, and goes to the reviewer marked', async ({ page }) => {
    await openEditor(page, { draft: draftOf({ ...BASE.desc, overview: para('My overview.'), strategy: para('My strategy.') }, { basedOn: B }) });
    expect(await page.evaluate(() => window.editorMasterDescData.strategy), 'the draft\'s version stays').toEqual(para('My strategy.'));

    await page.locator('#submit-payload-btn').click();
    const box = page.locator('#editor-custom-modal');
    await expect(box).toBeVisible();
    await expect(page.locator('#editor-modal-text')).toContainText('General Strategy');
    await expect(page.locator('#editor-modal-text')).not.toContainText('Character Overview');
    await page.locator('#editor-modal-confirm', { hasText: 'SEND ANYWAY' }).click();
    await page.waitForFunction(() => window.__inserted.length > 0, null, { timeout: 15000 });

    const deltas = await sent(page);
    expect(deltas.map(d => d.scope).sort()).toEqual(['overview', 'strategy']);
    expect(deltas.find(d => d.scope === 'strategy').payload).toEqual(para('My strategy.'));
    expect(await page.evaluate(() => window.__inserted[0].qa_metadata.both_changed)).toEqual([{ scope: 'strategy', key: 'full' }]);
});

test('the Submit box names one part, or several, in the owner\'s words', async ({ page }) => {
    await openEditor(page, { draft: draftOf({ ...BASE.desc, strategy: para('My strategy.') }, { basedOn: B }) });
    await page.locator('#submit-payload-btn').click();
    const text = page.locator('#editor-modal-text');
    await expect(text).toBeVisible();
    expect(await text.evaluate(el => el.innerText)).toBe('Other editors changed this part of the page that you are editing: General Strategy.\n\nDo you want to correct it or send your edit anyway?');
});

test('two parts both changed are named as these parts', async ({ page }) => {
    await openEditor(page, { draft: draftOf({ ...BASE.desc, strategy: para('My strategy.'), moveStrategies: { 'sk-1': para('My note.') } }, { basedOn: B }) });
    await page.locator('#submit-payload-btn').click();
    const text = page.locator('#editor-modal-text');
    await expect(text).toBeVisible();
    expect(await text.evaluate(el => el.innerText)).toMatch(/^Other editors changed these parts of the page that you are editing: (General Strategy, .+|.+, General Strategy)\.\n\nDo you want to correct them or send your edits anyway\?$/);
});

test('turning the box down sends nothing', async ({ page }) => {
    await openEditor(page, { draft: draftOf({ ...BASE.desc, strategy: para('My strategy.') }, { basedOn: B }) });
    await page.locator('#submit-payload-btn').click();
    await expect(page.locator('#editor-custom-modal')).toBeVisible();
    await page.locator('#editor-modal-cancel').click();
    await expect(page.locator('#submit-payload-btn')).toHaveText('Submit');
    expect(await page.evaluate(() => window.__inserted.length)).toBe(0);
});

test('a part somebody else changed while the editor was open is named; one they did not change is not', async ({ page }) => {
    await openEditor(page, { live: BASE, updatedAt: B });
    await page.evaluate((text) => { window.editorMasterDescData.overview = text; }, para('My overview.'));
    // Approved meanwhile: the overview by somebody else.
    await page.evaluate(({ desc, at }) => { window.__live = { ...window.__live, desc_data: desc, updated_at: at }; }, { desc: { ...BASE.desc, overview: para('Their overview.') }, at: L });
    await page.locator('#submit-payload-btn').click();
    await expect(page.locator('#editor-modal-text')).toContainText('Character Overview');
    await page.locator('#editor-modal-cancel').click();

    // Approved meanwhile instead: the strategy, which this edit leaves alone.
    await page.evaluate(({ desc }) => { window.__live = { ...window.__live, desc_data: desc }; }, { desc: { ...BASE.desc, strategy: para('Their strategy.') } });
    await submitAndWait(page);
    expect(await sent(page)).toEqual([{ scope: 'overview', key: 'full', payload: para('My overview.') }]);
    expect(await page.evaluate(() => window.__inserted[0].based_on)).toBe(B);
    expect(await page.evaluate(() => window.__inserted[0].qa_metadata.both_changed)).toBeUndefined();
});

test('a draft from before this was measured from the day it was saved', async ({ page }) => {
    const saved = Date.parse('2026-12-21T09:00:00Z');
    await openEditor(page, { draft: draftOf({ ...BASE.desc, overview: para('My overview.') }, { timestamp: saved }) });
    expect(await page.evaluate(() => window.__rpc.filter(c => c.name === 'get_page_as_of').map(c => c.params))).toEqual([{ p_page_id: 'testchar', p_at: new Date(saved).toISOString() }]);
    await submitAndWait(page);
    expect(await sent(page)).toEqual([{ scope: 'overview', key: 'full', payload: para('My overview.') }]);
});

test('a draft whose page has not changed since opens as it was, with no lookup', async ({ page }) => {
    await openEditor(page, { live: BASE, updatedAt: B, draft: draftOf({ ...BASE.desc, overview: para('My overview.') }, { basedOn: B }) });
    expect(await page.evaluate(() => window.__rpc.filter(c => c.name === 'get_page_as_of').length)).toBe(0);
    expect(await page.evaluate(() => window.editorMasterDescData.overview)).toEqual(para('My overview.'));
});

test('when the old page cannot be read, the draft opens as saved and the editor is told', async ({ page }) => {
    await openEditor(page, { draft: draftOf({ ...BASE.desc, overview: para('My overview.') }, { basedOn: B }), asOfError: 'network down' });
    await expect(page.locator('#editor-alert-modal')).toBeVisible();
    expect(await page.locator('#editor-alert-msg').evaluate(el => el.innerText)).toBe('(network down)\nThere has been an error preventing the check system from reading the page as it was when this draft began. There could be potential issues if you upload this edit.');
    expect(await page.evaluate(() => window.editorMasterDescData.strategy), 'as saved').toEqual(para('Base strategy.'));
});

test('the draft keeps where it started, and an update to the submission keeps the submission\'s own', async ({ page }) => {
    await openEditor(page, { live: BASE, updatedAt: B });
    await page.evaluate((text) => { window.editorMasterDescData.overview = text; window.saveLocalDraft(); }, para('My overview.'));
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('wiki_draft_testchar')).basedOn)).toBe(B);

    await submitAndWait(page);
    await expect(page.locator('#submit-payload-btn')).toBeEnabled({ timeout: 15000 });
    await page.evaluate(({ text, at }) => { window.editorMasterDescData.overview = text; window.__live = { ...window.__live, updated_at: at }; }, { text: para('Mine, again.'), at: L });
    await page.locator('#submit-payload-btn').click();
    await page.waitForFunction(() => window.__updated.length > 0, null, { timeout: 15000 });
    expect(await page.evaluate(() => Object.prototype.hasOwnProperty.call(window.__updated[0], 'based_on'))).toBe(false);
});
