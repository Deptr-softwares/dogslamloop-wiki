// The "Counts as a strike" tick in the Overseer: on REJECT, and on hiding or removing a
// reported post. The Terms give a strike for a declined submission or a hidden or
// removed post, with exceptions, so the tick is unticked and the reviewer decides. It is
// not offered where give_strike would refuse it (a Staff Merge, an author with no
// account, a post copied from Discord), and the strike is given after the decline or the
// moderation, which stand on their own.
//
// give_strike's own refusals are probed on a database (the supabase-migration skill);
// this file proves what the box offers and what it sends.
const { test, expect } = require('@playwright/test');
const { openOverseer, review } = require('./helpers/overseer');

const words = (text) => [{ type: 'paragraph', content: [text], align: 'left' }];
const FIGHTER = {
    profile: { name: 'Test Fighter', image: '' }, playstyle: {}, overview: words('Fights.'), strategy: [], extras: [],
    matchups: [], counterplay: [], starterGuide: [], moveStrategies: {}, modeData: {}, changelog: [],
};
const REV_ID = '00000000-0000-4000-8000-000000000001';
const rev = (over) => ({
    id: REV_ID, status: 'pending', author_id: 'u-author', author_name: 'Someone',
    created_at: '2026-12-18T10:00:00Z', is_delta: true, qa_metadata: { changelog: 'An edit.', confidence: 'high', evidence: '' },
    supporters: [], opposers: [], ticket_chat: [], page_id: 'test_fighter', page_type: 'character',
    target_scope: 'overview', target_key: 'full', delta_payload: words('Fights better.'), ...over,
});
const openTicket = async (page, over, opts = {}) => {
    await openOverseer(page, [rev(over)], { test_fighter: FIGHTER }, { test_fighter: 'character' }, {},
        { role: 'admin', ...opts, rpc: { give_strike: { data: 1, error: null }, ...opts.rpc } });
    await review(page);
};
const decline = async (page, button, { reason, tick }) => {
    await page.getByRole('button', { name: button, exact: true }).click();
    await expect(page.locator('#admin-prompt-modal')).toBeVisible();
    await page.fill('#admin-prompt-input', reason);
    if (tick) await page.locator('#admin-prompt-strike-box').check();
    await page.click('#btn-admin-prompt-ok');
};
const rpcs = (page, name) => page.evaluate((n) => window.__rpcs.filter(c => c.name === n), name);

test('REJECT carries the tick unticked, with what never counts, and a ticked one gives the strike after the decline', async ({ page }) => {
    await openTicket(page, {});
    await page.getByRole('button', { name: 'FORCE REJECT', exact: true }).click();
    const tick = page.locator('#admin-prompt-strike');
    await expect(tick).toBeVisible();
    await expect(tick).toHaveText('Counts as a strike');
    await expect(page.locator('#admin-prompt-strike-box')).not.toBeChecked();
    await expect(page.locator('#admin-prompt-strike-hint')).toBeVisible();
    await expect(page.locator('#admin-prompt-strike-hint')).toContainText('a grammar mistake, outdated info, an edit conflict, a duplicate, or a staff merge');

    await page.fill('#admin-prompt-input', 'Wrong startup');
    await page.locator('#admin-prompt-strike-box').check();
    await page.click('#btn-admin-prompt-ok');

    await expect.poll(() => rpcs(page, 'give_strike')).toHaveLength(1);
    const [strike] = await rpcs(page, 'give_strike');
    expect(strike.args).toEqual({ p_kind: 'submission', p_target_id: REV_ID, p_reason: 'Wrong startup' });
    const writes = await page.evaluate(() => window.__writes);
    const declined = writes.findIndex(w => w.table === 'pending_revisions' && w.row.status === 'rejected');
    expect(declined, 'the decline is written').toBeGreaterThanOrEqual(0);
    expect(strike.afterWrites, 'the strike comes after the decline').toBeGreaterThan(declined);
});

test('a decline left unticked gives no strike, and the next box is unticked again', async ({ page }) => {
    await openTicket(page, {});
    await decline(page, 'FORCE REJECT', { reason: 'A duplicate', tick: false });
    await expect.poll(() => page.evaluate(() => window.__writes.some(w => w.row && w.row.status === 'rejected'))).toBe(true);
    expect(await rpcs(page, 'give_strike')).toEqual([]);

    // A ticked box that was cancelled does not carry its tick to the next one.
    await page.evaluate(() => { window.adminPrompt('Why?', 'REJECT', 'DECLINE', true, '', { strike: { kind: 'submission' } }); });
    await page.locator('#admin-prompt-strike-box').check();
    await page.click('#btn-admin-prompt-cancel');
    const again = { kind: 'submission' };
    const answer = page.evaluate((s) => window.adminPrompt('Why?', 'REJECT', 'DECLINE', true, '', { strike: s }).then(note => ({ note, s })), again);
    await expect(page.locator('#admin-prompt-strike-box')).not.toBeChecked();
    await page.fill('#admin-prompt-input', 'note');
    await page.click('#btn-admin-prompt-ok');
    expect(await answer).toEqual({ note: 'note', s: { kind: 'submission', ticked: false } });
});

test('a Reviewer\'s REJECT carries the tick too', async ({ page }) => {
    await openTicket(page, { opposers: ['u-a', 'u-b'] }, { role: 'reviewer' });
    await decline(page, 'REJECT', { reason: 'Outdated after the patch', tick: true });
    await expect.poll(() => rpcs(page, 'give_strike')).toHaveLength(1);
});

test('a Staff Merge, and an author with no account, are declined with no tick', async ({ page }) => {
    for (const over of [{ author_id: 'u-merger', author_name: 'Staff Merge (Credits: Someone, Another)' }, { author_id: null, author_name: 'Deleted user' }]) {
        const tab = await page.context().newPage();
        await openTicket(tab, over);
        await tab.getByRole('button', { name: 'FORCE REJECT', exact: true }).click();
        await expect(tab.locator('#admin-prompt-modal')).toBeVisible();
        await expect(tab.locator('#admin-prompt-strike'), over.author_name).toBeHidden();
        await expect(tab.locator('#admin-prompt-strike-hint')).toBeHidden();
        await tab.fill('#admin-prompt-input', 'no');
        await tab.click('#btn-admin-prompt-ok');
        await expect.poll(() => tab.evaluate(() => window.__writes.some(w => w.row && w.row.status === 'rejected'))).toBe(true);
        expect(await rpcs(tab, 'give_strike')).toEqual([]);
        await tab.close();
    }
});

test('a strike that fails after the decline is said, and the decline stands', async ({ page }) => {
    await openTicket(page, {}, { rpc: { give_strike: { data: null, error: { message: 'That already counts as a strike.' } } } });
    await decline(page, 'FORCE REJECT', { reason: 'Wrong startup', tick: true });
    await expect(page.locator('#admin-alert-modal')).toBeVisible();
    await expect(page.locator('#admin-alert-msg')).toHaveText('The revision was declined, but the strike was not given: That already counts as a strike.');
    expect(await page.evaluate(() => window.__writes.some(w => w.row && w.row.status === 'rejected'))).toBe(true);
});

// --- Reports ---

const report = (over = {}) => ({
    id: 'r1', created_at: '2026-12-20T12:00:00Z', target_id: 'post-1', page_id: 'test_fighter',
    reporter_name: 'frameperfect', reason: 'harassment', note: null, status: 'open',
    post_body: 'mean words', post_status: 'visible', post_author: 'mango_kun', report_count: 1,
    post_images: [], post_author_id: 'u-poster', ...over,
});
const openReports = async (page, rows, rpc = {}) => {
    await openOverseer(page, [], {}, {}, {}, { role: 'admin', rpc: {
        list_content_reports: { data: rows, error: null },
        list_page_reports: { data: [], error: null },
        moderate_discussion_post: { data: 'Post hidden.', error: null },
        resolve_content_report: { data: 'ok', error: null },
        give_strike: { data: 1, error: null },
        ...rpc,
    } });
    await page.locator('[data-queue-tab="reports"]').click();
    await expect(page.locator('#report-r1')).toBeVisible({ timeout: 15000 });
};

test('hiding a reported post carries the tick, without the submission exceptions, and the strike comes before the report closes', async ({ page }) => {
    await openReports(page, [report()]);
    await page.locator('#report-r1 .report-action-btn', { hasText: 'HIDE POST' }).click();
    await expect(page.locator('#admin-prompt-strike')).toBeVisible();
    await expect(page.locator('#admin-prompt-strike-box')).not.toBeChecked();
    await expect(page.locator('#admin-prompt-strike-hint')).toBeHidden();
    await page.fill('#admin-prompt-input', 'Targeted harassment');
    await page.locator('#admin-prompt-strike-box').check();
    await page.click('#btn-admin-prompt-ok');

    await expect.poll(() => page.evaluate(() => window.__rpcs.map(c => c.name)
        .filter(n => ['moderate_discussion_post', 'give_strike', 'resolve_content_report'].includes(n))))
        .toEqual(['moderate_discussion_post', 'give_strike', 'resolve_content_report']);
    const [strike] = await rpcs(page, 'give_strike');
    expect(strike.args).toEqual({ p_kind: 'post', p_target_id: 'post-1', p_reason: 'Targeted harassment' });
});

test('a reported post copied from Discord is hidden with no tick', async ({ page }) => {
    await openReports(page, [report({ post_author_id: null })]);
    await page.locator('#report-r1 .report-action-btn', { hasText: 'REMOVE POST' }).click();
    await expect(page.locator('#admin-prompt-modal')).toBeVisible();
    await expect(page.locator('#admin-prompt-strike')).toBeHidden();
});
