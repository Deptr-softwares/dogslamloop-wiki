// Lost edits at approval (owner's pick, 2026-12-24: "Reviewer picks"). A submission says
// which version of the page it started from (based_on). Approving it compares each of its
// parts with that version: a part nobody else touched since goes through as before, and a
// part somebody else changed too stops in MERGE TICKETS' box, where the reviewer keeps the
// live version or takes the submission's. The case that lost work: two edits to the same
// half of one Skill Card, the first approved, the second approved over it.
const { test, expect } = require('@playwright/test');
const { pickOption } = require('./helpers/site-dropdown');

const B = '2026-12-20T10:00:00+00:00';
const L = '2026-12-22T10:00:00+00:00';
const para = (text) => [{ type: 'paragraph', content: text }];
const JAB = { id: 'm1-1', name: 'Jab', startup: 8 };

const BASE = {
    desc: { overview: para('Base overview.'), moveStrategies: { 'm1-1': para('Base note.') } },
    frame: { m1s: [JAB] },
};
// After the first edit was approved: new notes on the Jab.
const LIVE = { desc: { ...BASE.desc, moveStrategies: { 'm1-1': para('Their note.') } }, frame: BASE.frame };

const REV = 'aaaaaaaa-0000-4000-8000-000000000001';
const revision = (over = {}) => ({
    id: REV, page_id: 'testchar', page_type: 'character', status: 'pending', author_id: 'u-author',
    author_name: 'Second Person', created_at: '2026-12-21T10:00:00Z', based_on: B,
    is_delta: true, target_scope: 'multi', target_key: 'batch',
    delta_payload: [
        { scope: 'move', key: 'm1s::m1-1', payload: { desc_data: para('My note.') } },
        { scope: 'overview', key: 'full', payload: para('My overview.') },
    ],
    desc_data: {}, frame_data: {}, qa_metadata: { changelog: 'notes' }, supporters: [], opposers: [], ticket_chat: [],
    ...over,
});

async function openOverseer(page, rev, { live = LIVE, base = BASE } = {}) {
    await page.addInitScript(({ rev, live, base, updatedAt }) => {
        window.__writes = [];
        window.__rpc = [];
        window.__tables = {
            pending_revisions: [rev],
            page_data: [{ page_id: 'testchar', page_type: 'character', desc_data: live.desc, frame_data: live.frame, updated_at: updatedAt }],
        };
        window.__asOf = { desc_data: base.desc, frame_data: base.frame, source: 'snapshot' };
        Object.defineProperty(window, 'supabase', {
            configurable: true,
            get() { return window.__lib; },
            set(lib) {
                window.__lib = lib;
                if (!lib || !lib.createClient || lib.__patched) return;
                lib.__patched = true;
                const orig = lib.createClient.bind(lib);
                lib.createClient = (...args) => {
                    const client = orig(...args);
                    client.auth.getSession = async () => ({ data: { session: { user: { id: 'u-staff', email: 'staff@example.com' }, access_token: 'tok' } } });
                    client.from = (table) => {
                        const q = {};
                        const write = (op) => (payload) => { window.__writes.push({ table, op, payload: JSON.parse(JSON.stringify(payload)) }); q.write = true; return chain; };
                        const answer = () => {
                            if (table === 'user_roles') return { data: [{ role: 'admin' }], error: null };
                            if (q.write) return { data: null, error: null };
                            const rows = JSON.parse(JSON.stringify(window.__tables[table] || []));
                            if (q.single) {
                                const row = rows.find(r => r.page_id === q.page_id || r.id === q.id);
                                return row ? { data: row, error: null } : { data: null, error: { code: 'PGRST116', message: 'no rows' } };
                            }
                            return { data: rows, error: null };
                        };
                        const chain = {
                            select() { return chain; }, in() { return chain; }, order() { return chain; },
                            limit() { return chain; }, range() { return chain; }, neq() { return chain; },
                            not() { return chain; }, is() { return chain; },
                            eq(col, val) { q[col] = val; return chain; },
                            upsert: write('upsert'), insert: write('insert'), update: write('update'), delete: write('delete'),
                            single: async () => { q.single = true; return answer(); },
                            maybeSingle: async () => { q.single = true; return answer(); },
                            then(resolve, reject) { return Promise.resolve(answer()).then(resolve, reject); },
                        };
                        return chain;
                    };
                    client.rpc = async (name, params) => {
                        window.__rpc.push({ name, params });
                        if (name === 'get_page_as_of') return window.__asOfError ? { data: null, error: { message: window.__asOfError } } : { data: window.__asOf, error: null };
                        return { data: null, error: null };
                    };
                    return client;
                };
            },
        });
    }, { rev, live, base, updatedAt: L });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto('/overseer.html', { waitUntil: 'networkidle' });
    await page.locator('#queue-container .update-log-item .admin-review-btn').first().click();
    await expect.poll(() => page.evaluate(() => window.activePreviewRevId)).toBe(rev.id);
    await page.evaluate(() => {
        window.__alerts = [];
        window.__realAdminAlert = window.adminAlert;
        window.adminAlert = (m) => window.__alerts.push(m);
        window.adminPrompt = async () => '';
    });
    return errors;
}

const box = (page) => page.locator('#compiler-modal-overlay');
const written = (page, table, op) => page.evaluate(({ table, op }) => window.__writes.filter(w => w.table === table && w.op === op).map(w => [].concat(w.payload)[0]), { table, op });
const approve = (page) => page.locator('#preview-action-buttons').getByRole('button', { name: 'FORCE APPROVE' }).click();

test('a part somebody else changed since the edit began stops approval, and keeping live keeps their work', async ({ page }) => {
    const errors = await openOverseer(page, revision());
    await approve(page);
    await expect(box(page)).toBeVisible();
    expect(await page.evaluate(() => window.__rpc.filter(c => c.name === 'get_page_as_of').map(c => c.params))).toEqual([{ p_page_id: 'testchar', p_at: B }]);
    // Only the clashing part is asked about, with what each side changed.
    const cards = box(page).locator('.compiler-conflict-card');
    await expect(cards).toHaveCount(1);
    await expect(box(page).locator('.compiler-instructions')).toHaveText('Other editors changed this part of this page after this edit was submitted. Pick a version of each part to keep.');
    await expect(cards.locator('.compiler-conflict-title')).toContainText('Jab');
    await expect(cards.locator('.compiler-clash-words')).toHaveText(['On the live page since: Notes changed.', 'This edit: Notes changed.']);
    const confirm = page.locator('#btn-compiler-confirm');
    await expect(confirm, 'nothing is picked for the reviewer').toBeDisabled();

    await pickOption(cards.locator('select'), 'live');
    await expect(confirm).toBeEnabled();
    await confirm.click();
    await expect(box(page)).toBeHidden();
    await expect.poll(() => written(page, 'page_data', 'upsert').then(w => w.length)).toBe(1);

    const [row] = await written(page, 'page_data', 'upsert');
    expect(row.desc_data.moveStrategies['m1-1'], 'the first edit survives').toEqual(para('Their note.'));
    expect(row.desc_data.overview, 'the part nobody else touched goes through').toEqual(para('My overview.'));
    // The submission is recorded as what was merged.
    const marked = (await written(page, 'pending_revisions', 'update')).find(u => u.status === 'approved');
    expect(marked.delta_payload).toEqual([{ scope: 'overview', key: 'full', payload: para('My overview.') }]);
    expect(errors).toEqual([]);
});

test('taking the submission\'s version writes it, as approval always did', async ({ page }) => {
    await openOverseer(page, revision());
    await approve(page);
    await pickOption(box(page).locator('.compiler-conflict-card select'), 'edit');
    await page.locator('#btn-compiler-confirm').click();
    await expect.poll(() => written(page, 'page_data', 'upsert').then(w => w.length)).toBe(1);
    const [row] = await written(page, 'page_data', 'upsert');
    expect(row.desc_data.moveStrategies['m1-1']).toEqual(para('My note.'));
    const marked = (await written(page, 'pending_revisions', 'update')).find(u => u.status === 'approved');
    expect(marked.delta_payload, 'nothing left out, so the submission is as sent').toBeUndefined();
});

test('the other half of the same Skill Card is not a clash', async ({ page }) => {
    // Somebody changed the Jab's card meanwhile; this edit changes its notes.
    await openOverseer(page, revision(), { live: { desc: BASE.desc, frame: { m1s: [{ ...JAB, startup: 7 }] } } });
    await approve(page);
    await expect.poll(() => written(page, 'page_data', 'upsert').then(w => w.length)).toBe(1);
    await expect(box(page)).toBeHidden();
    const [row] = await written(page, 'page_data', 'upsert');
    expect(row.frame_data.m1s[0].startup).toBe(7);
    expect(row.desc_data.moveStrategies['m1-1']).toEqual(para('My note.'));
});

test('a submission with no starting point is approved as before, with no lookup', async ({ page }) => {
    await openOverseer(page, revision({ based_on: null }));
    await approve(page);
    await expect.poll(() => written(page, 'page_data', 'upsert').then(w => w.length)).toBe(1);
    expect(await page.evaluate(() => window.__rpc.filter(c => c.name === 'get_page_as_of').length)).toBe(0);
    const [row] = await written(page, 'page_data', 'upsert');
    expect(row.desc_data.moveStrategies['m1-1']).toEqual(para('My note.'));
});

test('a part the author was told about at Submit is asked about, though the page has not moved since', async ({ page }) => {
    await openOverseer(page, revision({ based_on: L, qa_metadata: { changelog: 'notes', both_changed: [{ scope: 'move', key: 'm1s::m1-1' }] } }), { base: LIVE });
    await approve(page);
    await expect(box(page).locator('.compiler-conflict-card')).toHaveCount(1);
    await expect(box(page).locator('.compiler-conflict-title')).toContainText('Jab');
});

test('closing the box writes nothing', async ({ page }) => {
    await openOverseer(page, revision());
    await approve(page);
    await expect(box(page)).toBeVisible();
    await box(page).getByRole('button', { name: 'CANCEL' }).click();
    await expect(box(page)).toBeHidden();
    await page.waitForTimeout(500);
    expect(await written(page, 'page_data', 'upsert')).toEqual([]);
    expect((await written(page, 'pending_revisions', 'update')).filter(u => u.status === 'approved')).toEqual([]);
});

test('every part kept live leaves nothing to merge, and nothing is written', async ({ page }) => {
    await openOverseer(page, revision({ target_scope: 'move', target_key: 'm1s::m1-1', delta_payload: { desc_data: para('My note.') } }));
    await approve(page);
    await pickOption(box(page).locator('.compiler-conflict-card select'), 'live');
    await page.locator('#btn-compiler-confirm').click();
    await expect.poll(() => page.evaluate(() => window.__alerts.length)).toBe(1);
    expect(await page.evaluate(() => window.__alerts)).toEqual(['Wait, what? Why did you keep all the live versions? There\'s nothing for this submission then!!']);
    expect(await written(page, 'page_data', 'upsert')).toEqual([]);
});

test('two parts both changed are named as these parts', async ({ page }) => {
    await openOverseer(page, revision(), { live: { desc: { overview: para('Their overview.'), moveStrategies: { 'm1-1': para('Their note.') } }, frame: BASE.frame } });
    await approve(page);
    await expect(box(page).locator('.compiler-conflict-card')).toHaveCount(2);
    await expect(box(page).locator('.compiler-instructions')).toHaveText('Other editors changed these parts of this page after this edit was submitted. Pick a version of each part to keep.');
});

test('when the old page cannot be read, nothing is merged and the error comes first, on its own line', async ({ page }) => {
    await openOverseer(page, revision());
    await page.evaluate(() => { window.adminAlert = window.__realAdminAlert; window.__asOfError = 'network down'; });
    await approve(page);
    const msg = page.locator('#admin-alert-msg');
    await expect(msg).toBeVisible();
    expect(await msg.evaluate(el => el.innerText)).toBe('network down\nCould not read what changed on the page since this edit began.');
    await page.waitForTimeout(300);
    expect(await written(page, 'page_data', 'upsert')).toEqual([]);
});

test('when the words cannot load, nothing is merged and the error comes first, on its own line', async ({ page }) => {
    await page.route('**/js/utility/change_words.js*', route => route.abort());
    await openOverseer(page, revision());
    await page.evaluate(() => { window.adminAlert = window.__realAdminAlert; });
    await approve(page);
    const msg = page.locator('#admin-alert-msg');
    await expect(msg).toBeVisible();
    const lines = (await msg.evaluate(el => el.innerText)).split('\n');
    expect(lines).toHaveLength(2);
    expect(lines[0]).not.toBe('');
    expect(lines[1]).toBe('Could not load what is needed to compare the versions.');
    await page.waitForTimeout(300);
    expect(await written(page, 'page_data', 'upsert')).toEqual([]);
});

test('a page that moves again while the reviewer picks is not written over', async ({ page }) => {
    await openOverseer(page, revision());
    await approve(page);
    await expect(box(page)).toBeVisible();
    await page.evaluate(() => { window.__tables.page_data[0].updated_at = '2026-12-23T10:00:00+00:00'; });
    await pickOption(box(page).locator('.compiler-conflict-card select'), 'edit');
    await page.locator('#btn-compiler-confirm').click();
    await expect.poll(() => page.evaluate(() => window.__alerts.length)).toBe(1);
    expect(await page.evaluate(() => window.__alerts)).toEqual(['This page was changed while you were picking this and that. Approve again to see what was changed.']);
    expect(await written(page, 'page_data', 'upsert')).toEqual([]);
});

test('MERGE TICKETS records the live page it merged against as the merged ticket\'s start', async ({ page }) => {
    const second = { ...revision(), id: 'aaaaaaaa-0000-4000-8000-000000000002', created_at: '2026-12-21T11:00:00Z', author_name: 'Third Person' };
    await openOverseer(page, revision());
    await page.evaluate((row) => { window.__tables.pending_revisions.push(row); window.currentQueueData.push(row); }, second);
    await page.evaluate(() => { window.adminConfirm = async () => true; window.openMergeCompiler('testchar'); });
    await expect(box(page).locator('.compiler-conflict-card').first()).toBeVisible();
    await page.locator('#btn-compiler-confirm').click();
    await expect.poll(() => written(page, 'pending_revisions', 'update').then(w => w.length)).toBeGreaterThan(0);
    const [merged] = await written(page, 'pending_revisions', 'update');
    expect(merged.based_on).toBe(L);
});
