// History shows what an edit changed, the page as it was for a game version, and a way to undo
// one edit.
//
// Before: History named the part an edit changed ("Changed: Overview") and drew the whole page
// after it, so a reader could not see what the part said before. RESTORE, staff only, put a
// whole page back and undid every later edit with it.
//
// Now: above the page, the Overseer's own change list (change_list.js), drawn against the page
// as it was right before the edit (get_page_before_revision). A Game version choice draws the
// page as it was the day the next version came out (get_page_as_of). UNDO THIS EDIT opens the
// editor with that edit's parts put back, for whoever can submit to the page.
//
// CAN: which lookups run and what is drawn from them, the colours as computed, who sees the
// button and where it goes. CANNOT: that the database pairs an edit with the right snapshots;
// that was probed on the local stack (notes, batch-17/b17-api.js).
const { test, expect } = require('@playwright/test');

const PAGE = 'boomcat';
const para = (text) => [{ type: 'paragraph', content: text }];

const LIVE = {
    page_id: PAGE, page_type: 'character',
    desc_data: { overview: para('Live overview text'), strategy: para('Live strategy') },
    frame_data: { skills: [] },
};
const BEFORE = { source: 'snapshot', desc_data: { overview: para('Old overview words'), strategy: para('Same strategy') }, frame_data: { skills: [] } };
const AFTER = { source: 'snapshot', desc_data: { overview: para('New overview words'), strategy: para('Same strategy') }, frame_data: { skills: [] } };

const rev = (over) => ({
    id: 'aaaaaaaa-0000-4000-8000-000000000001', page_id: PAGE, page_type: 'character', status: 'approved', author_name: 'Someone',
    qa_metadata: { reviewed_by: 'Staff', changelog: 'A change' }, is_delta: true,
    created_at: '2026-11-20T10:00:00Z', approved_at: '2026-11-20T10:05:00Z',
    target_scope: 'overview', target_key: 'full', delta_payload: para('New overview words'), ...over,
});

async function openHistory(page, { revisions = [rev()], before = BEFORE, beforeError = null, after = AFTER, versions = [], asOf = {},
    session = null, role = null, permission = null, permissionRow = undefined, locked = false, query = '' } = {}) {
    if (locked) {
        await page.route('**/data/navigation.json*', async route => {
            const res = await route.fetch();
            const nav = await res.json();
            Object.values(nav).flat().forEach(e => { if (e.cms_config && e.cms_config.pageId === PAGE) e.cms_config.editRole = 'locked'; });
            await route.fulfill({ response: res, json: nav });
        });
    }
    await page.addInitScript(({ revisions, before, beforeError, after, versions, asOf, session, role, permission, permissionRow, live }) => {
        window.__rpcCalls = [];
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
                    client.auth.getSession = async () => ({ data: { session: session ? { user: { id: session, email: 'me@test' }, access_token: 'x' } : null } });
                    client.auth.onAuthStateChange = () => ({ data: { subscription: { unsubscribe() {} } } });
                    const thenable = (result) => {
                        const chain = {
                            select() { return chain; }, eq() { return chain; }, in() { return chain; }, order() { return chain; }, limit() { return chain; },
                            single: async () => result, maybeSingle: async () => result,
                            then(resolve, reject) { return Promise.resolve(result).then(resolve, reject); },
                        };
                        return chain;
                    };
                    client.from = (table) => {
                        if (table === 'approved_revisions') return thenable({ data: revisions.map(r => ({ ...r })), error: null });
                        if (table === 'page_data') return thenable({ data: JSON.parse(JSON.stringify(live)), error: null });
                        if (table === 'user_roles') return thenable({ data: role ? { role } : null, error: null });
                        if (table === 'page_permissions') return thenable({ data: permissionRow !== undefined ? permissionRow : (permission ? { required_role: permission } : null), error: null });
                        return thenable({ data: [], error: null });
                    };
                    client.rpc = async (name, args) => {
                        window.__rpcCalls.push({ name, args });
                        if (name === 'get_page_after_revision') return { data: after, error: null };
                        if (name === 'get_page_before_revision') return beforeError ? { data: null, error: { message: beforeError } } : { data: before, error: null };
                        if (name === 'list_game_versions') return { data: versions, error: null };
                        if (name === 'get_page_as_of') return { data: asOf[args.p_at] || null, error: null };
                        return { data: [], error: null };
                    };
                    return client;
                };
            },
        });
    }, { revisions, before, beforeError, after, versions, asOf, session, role, permission, permissionRow, live: LIVE });
    await page.goto(`/history.html?page=${PAGE}${query}`, { waitUntil: 'networkidle' });
}

const changes = (page) => page.locator('#history-changes');
const rpcNames = (page) => page.evaluate(() => window.__rpcCalls.map(c => c.name).sort());
// What a colour variable is as the browser draws it.
const resolved = (page, variable) => page.evaluate((v) => {
    const probe = document.createElement('span');
    probe.style.color = `var(${v})`;
    document.body.appendChild(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
}, variable);

// --- What changed ---

test('an approved edit lists what it changed above the page: the old words struck in red, the new in green', async ({ page }) => {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await openHistory(page);

    await expect(changes(page)).toBeVisible({ timeout: 15000 });
    await expect(changes(page).locator('.diff-location-label')).toHaveText(['Changed: Overview & Strategy › Overview']);
    await expect(changes(page).locator('.diff-section-title')).toHaveText(['OVERVIEW']);
    const del = changes(page).locator('del.diff-del');
    const ins = changes(page).locator('ins.diff-add');
    await expect(del).toHaveText('Old');
    await expect(ins).toHaveText('New');
    expect(await del.evaluate(el => getComputedStyle(el).color)).toBe(await resolved(page, '--red-text'));
    expect(await del.evaluate(el => getComputedStyle(el).textDecorationLine)).toBe('line-through');
    expect(await ins.evaluate(el => getComputedStyle(el).color)).toBe(await resolved(page, '--green-text'));
    // A part the edit did not change is not listed.
    await expect(changes(page)).not.toContainText('strategy');

    // The list comes before the page, and the page is the one after the edit.
    expect(await page.evaluate(() => Boolean(document.getElementById('history-changes').compareDocumentPosition(document.getElementById('history-content-area')) & Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);
    await expect(page.locator('#tab-overview')).toContainText('New overview words');
    expect(await page.evaluate(() => window.__rpcCalls.filter(c => c.name === 'get_page_before_revision').map(c => c.args)))
        .toEqual([{ target_revision_id: 'aaaaaaaa-0000-4000-8000-000000000001' }]);
    expect(errors).toEqual([]);
});

test('a batch lists each of its parts, and only those', async ({ page }) => {
    await openHistory(page, {
        revisions: [rev({ target_scope: 'multi', target_key: 'batch', delta_payload: [
            { scope: 'overview', key: 'full', payload: para('New overview words') },
            { scope: 'counterplay', key: 'Spacing', payload: { topic: 'Spacing', content: para('Stay out of range.') } },
        ] })],
        before: { ...BEFORE, desc_data: { ...BEFORE.desc_data, counterplay: [{ topic: 'Spacing', content: para('Old advice.') }] } },
    });
    await expect(changes(page).locator('.diff-location-label')).toHaveCount(2, { timeout: 15000 });
    await expect(changes(page)).toContainText('Spacing');
    await expect(changes(page).locator('ins.diff-add')).toContainText(['New', 'Stay out of range.']);
});

test('contributor text in the list is shown as text', async ({ page }) => {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('dialog', d => { errors.push('dialog ' + d.message()); d.dismiss(); });
    await openHistory(page, {
        revisions: [rev({ target_scope: 'profile', target_key: 'full', delta_payload: { name: '<img src=x onerror=alert(1)>' } })],
        before: { ...BEFORE, desc_data: { profile: { name: 'Boomcat' } } },
    });
    await expect(changes(page).locator('ins.diff-add')).toContainText('<img src=x onerror=alert(1)>', { timeout: 15000 });
    await expect(changes(page).locator('img')).toHaveCount(0);
    expect(errors).toEqual([]);
});

test('an order change lists which entries moved, one a line', async ({ page }) => {
    await openHistory(page, {
        revisions: [rev({ target_scope: 'order', target_key: 'desc.counterplay', delta_payload: ['Reversals', 'Spacing'] })],
        before: { ...BEFORE, desc_data: { counterplay: [{ topic: 'Spacing', content: [] }, { topic: 'Reversals', content: [] }] } },
    });
    const moved = changes(page).locator('.diff-location-label', { hasText: 'Moved:' });
    await expect(moved).toBeVisible({ timeout: 15000 });
    expect(await moved.evaluate(el => el.innerText)).toBe('MOVED: Reversals: 2 → 1\nSpacing: 1 → 2');
});

test('an edit from before approvals were timed has no list, and nothing is asked', async ({ page }) => {
    await openHistory(page, { revisions: [rev({ approved_at: null })] });
    await expect(page.locator('#history-meta-card')).toContainText('Version', { timeout: 15000 });
    await expect(page.locator('#tab-overview')).toContainText('New overview words');
    await expect(changes(page)).toHaveCount(0);
    expect(await rpcNames(page)).not.toContain('get_page_before_revision');
});

test('no page before the edit means no list', async ({ page }) => {
    await openHistory(page, { before: null });
    await expect(page.locator('#tab-overview')).toContainText('New overview words', { timeout: 15000 });
    await expect(changes(page)).toHaveCount(0);
});

test('a failed read says so where the list would be', async ({ page }) => {
    await openHistory(page, { beforeError: 'network down' });
    await expect(changes(page).locator('.history-changes-error')).toBeVisible({ timeout: 15000 });
    expect(await changes(page).locator('.history-changes-error').evaluate(el => el.innerText)).toBe('(network down)\nCould not load what this edit changed.');
    await expect(page.locator('#tab-overview')).toContainText('New overview words');
});

// --- Game versions ---

const VERSIONS = [
    { version: 'v1.60', released_at: '2026-09-01T00:00:00Z' },
    { version: 'v1.70', released_at: '2026-10-01T00:00:00Z' },
    { version: 'v1.71', released_at: '2026-11-01T00:00:00Z' },
    { version: 'v1.80', released_at: '2026-12-01T00:00:00Z' },
];
const pickVersion = async (page, label) => {
    await page.locator('.history-version-pick .manga-select-trigger').click();
    await page.locator('.history-version-pick .manga-option', { hasText: new RegExp(`^${label}$`) }).click();
};

test('the Game version choice lists the versions since the page\'s first edit, newest first', async ({ page }) => {
    await openHistory(page, { versions: VERSIONS, revisions: [rev({ created_at: '2026-10-15T10:00:00Z' })] });
    const options = page.locator('#history-version option');
    await expect(options).toHaveText(['Every edit', 'v1.80', 'v1.71', 'v1.70'], { timeout: 15000 });
});

test('picking a version shows the page as it was the day the next one came out', async ({ page }) => {
    await openHistory(page, {
        versions: VERSIONS, revisions: [rev({ created_at: '2026-09-15T10:00:00Z' })],
        asOf: { '2026-11-01T00:00:00Z': { source: 'snapshot', desc_data: { overview: para('As it was for v1.70') }, frame_data: { skills: [] } } },
    });
    await expect(page.locator('#history-version option')).toHaveCount(5, { timeout: 15000 });
    await pickVersion(page, 'v1.70');
    await expect(page).toHaveURL(/[?&]version=v1\.70(&|$)/);
    await expect(page.locator('#tab-overview')).toContainText('As it was for v1.70', { timeout: 15000 });
    await expect(page.locator('#history-meta-card')).toContainText('v1.70');
    expect(await page.evaluate(() => window.__rpcCalls.filter(c => c.name === 'get_page_as_of').map(c => c.args)))
        .toEqual([{ p_page_id: PAGE, p_at: '2026-11-01T00:00:00Z' }]);
    await expect(changes(page)).toHaveCount(0);
    await expect(page.locator('#history-undo')).toHaveCount(0);

    // And back to every edit.
    await pickVersion(page, 'Every edit');
    await expect(page).not.toHaveURL(/version=/);
    await expect(page.locator('#tab-overview')).toContainText('New overview words', { timeout: 15000 });
});

test('the newest version is the live page', async ({ page }) => {
    await openHistory(page, { versions: VERSIONS, query: '&version=v1.80' });
    await expect(page.locator('#tab-overview')).toContainText('Live overview text', { timeout: 15000 });
    await expect(page.locator('#history-meta-card')).toContainText('v1.80');
    expect(await rpcNames(page)).not.toContain('get_page_as_of');
});

test('no game versions, no choice', async ({ page }) => {
    await openHistory(page);
    await expect(page.locator('#tab-overview')).toContainText('New overview words', { timeout: 15000 });
    await expect(page.locator('.history-version-pick')).toHaveCount(0);
});

test('a version the list does not have says so', async ({ page }) => {
    await openHistory(page, { versions: VERSIONS, query: '&version=v9.99' });
    await expect(page.locator('#history-meta-card')).toContainText('v9.99', { timeout: 15000 });
    await expect(page.locator('#history-content-area')).toBeEmpty();
});

// --- Undo ---

test('UNDO THIS EDIT opens the editor on that edit, for an account that can submit', async ({ page }) => {
    await openHistory(page, { session: 'u-1' });
    const undo = page.locator('#history-undo');
    await expect(undo).toBeVisible({ timeout: 15000 });
    await expect(undo).toHaveText('UNDO THIS EDIT');
    const href = new URL(await undo.evaluate(a => a.href));
    expect(href.pathname).toBe('/edit.html');
    expect(Object.fromEntries(href.searchParams)).toEqual({ page: PAGE, type: 'character', tab: 'overview', undo: 'aaaaaaaa-0000-4000-8000-000000000001' });
});

for (const [name, opts] of [
    ['signed out', {}],
    ['a banned account', { session: 'u-1', role: 'viewer' }],
    ['a locked page', { session: 'u-1', locked: true }],
    ['a page above the account\'s role', { session: 'u-1', permission: 'trusted_editor' }],
    ['an edit with no approval time', { session: 'u-1', revisions: [rev({ approved_at: null })] }],
]) {
    test(`no UNDO THIS EDIT: ${name}`, async ({ page }) => {
        await openHistory(page, opts);
        await expect(page.locator('#tab-overview')).toContainText('New overview words', { timeout: 15000 });
        await page.waitForTimeout(500);
        await expect(page.locator('#history-undo')).toHaveCount(0);
    });
}

test('a restricted page that names no role asks for a Trusted Editor', async ({ page }) => {
    await openHistory(page, { session: 'u-1', permissionRow: { required_role: null } });
    await expect(page.locator('#tab-overview')).toContainText('New overview words', { timeout: 15000 });
    await page.waitForTimeout(500);
    await expect(page.locator('#history-undo')).toHaveCount(0);
});

test('a trusted editor can undo on a page for trusted editors', async ({ page }) => {
    await openHistory(page, { session: 'u-1', role: 'trusted_editor', permission: 'trusted_editor' });
    await expect(page.locator('#history-undo')).toBeVisible({ timeout: 15000 });
});

test('an undo names the edit it undoes, as a link to it', async ({ page }) => {
    const undone = rev({ id: 'bbbbbbbb-0000-4000-8000-000000000002', created_at: '2026-11-10T10:00:00Z' });
    const undo = rev({ qa_metadata: { reviewed_by: 'Staff', changelog: 'Undo of #BBBBBBBB', undo_of: undone.id } });
    await openHistory(page, { revisions: [undo, undone] });
    const line = page.locator('#history-meta-card .history-undo-of');
    await expect(line).toHaveText('Undo of Revision #BBBBBBBB', { timeout: 15000 });
    expect(await line.locator('a').getAttribute('href')).toBe(`history.html?page=${PAGE}&rev=${undone.id}`);
});

test('an undo mark that is not an edit id is not shown', async ({ page }) => {
    await openHistory(page, { revisions: [rev({ qa_metadata: { reviewed_by: 'Staff', changelog: 'x', undo_of: '"><img src=x>' } })] });
    await expect(page.locator('#history-meta-card')).toContainText('Version', { timeout: 15000 });
    await expect(page.locator('#history-meta-card .history-undo-of')).toHaveCount(0);
    await expect(page.locator('#history-meta-card img')).toHaveCount(0);
});
