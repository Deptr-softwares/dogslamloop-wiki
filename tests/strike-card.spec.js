// Where the review team sees strikes and decides (the Terms' Moderation section): the
// author's live strikes after their name on the review screen, and the STRIKES box on
// somebody's card in Users, with TAKE BACK, + STRIKE, MAKE VIEWER and LIFT VIEWER. Who
// may do each is give_strike's, take_back_strike's, make_viewer's and lift_viewer's own
// check, probed on a database; this file proves what each screen offers and sends.
const { test, expect } = require('@playwright/test');
const { openOverseer, review } = require('./helpers/overseer');
const { pickOption } = require('./helpers/site-dropdown');

const PERSON = 'u-person';
const strike = (over = {}) => ({
    id: 's1', user_id: PERSON, kind: 'submission', target_id: 't1', given_for: 'a submission to BOOMCAT',
    reason: 'Wrong frame data', given_by: 'u-other', given_by_name: 'Seed Reviewer',
    created_at: '2026-12-20T10:00:00Z', expires_at: '2027-01-19T10:00:00Z', taken_back_at: null, taken_back_by: null, ...over,
});
const NOT_A_VIEWER = 'They are not a Viewer.';
const answers = ({ strikes = [strike()], standing = { account_role: null, make_viewer_refusal: null, lift_viewer_refusal: NOT_A_VIEWER }, live = null } = {}) => ({
    find_users: { data: [{ user_id: PERSON, display_name: 'Kai', role: standing.account_role, joined_at: '2026-10-01T00:00:00Z', approved: 1, declined: 2, waiting: 0 }], error: null },
    get_public_profiles: { data: [{ user_id: PERSON, display_name: 'Kai', bio: null, flair: null, is_private: false, standing: null, joined_at: '2026-10-01T00:00:00Z', badges: [], shown_badges: null }], error: null },
    get_user_expert_pages: { data: [], error: null },
    live_strikes: live || { data: strikes, error: null },
    strike_standing: { data: [standing], error: null },
});
const openCard = async (page, opts = {}) => {
    await openOverseer(page, [], {}, {}, {}, { role: opts.role || 'admin', rpc: answers(opts) });
    await page.locator('[data-queue-tab="users"]').click();
    // The search listens once the tab's files have loaded, which the vote list shows.
    await expect(page.locator('#badge-vote-list')).toHaveText('No open votes.', { timeout: 15000 });
    await page.fill('#user-search', 'Kai');
    await page.locator('#user-results .user-card').click();
    await expect(page.locator('#user-pane .user-pane-head h3')).toHaveText('Kai', { timeout: 15000 });
    return page.locator('#user-pane .user-strikes');
};
const rpcs = (page, name) => page.evaluate((n) => window.__rpcs.filter(c => c.name === n).map(c => c.args), name);
const confirmBox = async (page) => {
    await expect(page.locator('#admin-confirm-modal')).toBeVisible();
    await page.click('#btn-admin-confirm-ok');
};

// --- The review screen ---

const words = (text) => [{ type: 'paragraph', content: [text], align: 'left' }];
const FIGHTER = { profile: { name: 'Test Fighter', image: '' }, playstyle: {}, overview: words('Fights.'), strategy: [], extras: [], matchups: [], counterplay: [], starterGuide: [], moveStrategies: {}, modeData: {}, changelog: [] };
const rev = {
    id: '00000000-0000-4000-8000-000000000001', status: 'pending', author_id: PERSON, author_name: 'Kai',
    created_at: '2026-12-18T10:00:00Z', is_delta: true, qa_metadata: { changelog: 'An edit.', confidence: 'high', evidence: '' },
    supporters: [], opposers: [], ticket_chat: [], page_id: 'test_fighter', page_type: 'character',
    target_scope: 'overview', target_key: 'full', delta_payload: words('Fights better.'),
};

test("the review screen says the author's live strikes after their name, and nothing when they have none", async ({ page }) => {
    await openOverseer(page, [rev], { test_fighter: FIGHTER }, { test_fighter: 'character' }, {},
        { role: 'reviewer', rpc: { live_strikes: { data: [strike(), strike({ id: 's2' })], error: null } } });
    await review(page);
    const line = page.locator('#preview-status-text');
    await expect(line.locator('.admin-preview-strikes')).toHaveText('Strikes: 2 of 3');
    await expect(line).toContainText('(By Kai) Strikes: 2 of 3');
    expect(await rpcs(page, 'live_strikes')).toEqual([{ p_user_ids: [PERSON] }]);

    const none = await page.context().newPage();
    await openOverseer(none, [rev], { test_fighter: FIGHTER }, { test_fighter: 'character' }, {},
        { role: 'reviewer', rpc: { live_strikes: { data: [], error: null } } });
    await review(none);
    await expect.poll(() => rpcs(none, 'live_strikes')).toHaveLength(1);
    await expect(none.locator('#preview-status-text')).toContainText('(By Kai)');
    await expect(none.locator('.admin-preview-strikes')).toHaveCount(0);
});

// --- The card ---

test('the card lists each live strike, what it was for, why, who gave it and when it expires, and TAKE BACK sends it', async ({ page }) => {
    const box = await openCard(page, { strikes: [strike(), strike({ id: 's2', kind: 'rules', target_id: null, given_for: 'breaking the rules', reason: 'Spam in the Forum', given_by: 'u-admin', given_by_name: 'Seed Admin', expires_at: '2027-01-25T10:00:00Z' })] });
    await expect(box.locator('h4')).toHaveText('STRIKES');
    await expect(box.locator('p').first()).toHaveText('Strikes: 2 of 3');
    const rows = box.locator('.user-strike');
    await expect(rows).toHaveCount(2);
    const expiry = await page.evaluate(() => new Date('2027-01-19T10:00:00Z').toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }));
    await expect(rows.nth(0)).toContainText('A submission to BOOMCAT: Wrong frame data');
    await expect(rows.nth(0)).toContainText(`By Seed Reviewer. Expires ${expiry}.`);
    await expect(rows.nth(1)).toContainText('Breaking the rules: Spam in the Forum');

    await rows.nth(1).getByRole('button', { name: 'TAKE BACK' }).click();
    await confirmBox(page);
    await expect.poll(() => rpcs(page, 'take_back_strike')).toEqual([{ p_strike_id: 's2' }]);
});

test('+ STRIKE gives one by hand, 1 or 3 at once, and asks for a reason first', async ({ page }) => {
    const box = await openCard(page, { strikes: [] });
    await expect(box.locator('p').first()).toHaveText('Strikes: 0 of 3');
    const form = box.locator('.user-strike-form');
    await expect(form).toBeHidden();
    await box.getByRole('button', { name: '+ STRIKE' }).click();
    await expect(form).toBeVisible();
    await form.getByRole('button', { name: 'GIVE' }).click();
    expect(await rpcs(page, 'give_strike'), 'no reason, nothing sent').toEqual([]);

    await form.locator('input').fill('Slurs in a post');
    await pickOption(form.locator('select'), '3');
    await form.getByRole('button', { name: 'GIVE' }).click();
    await expect.poll(() => rpcs(page, 'give_strike')).toEqual([{ p_kind: 'rules', p_user_id: PERSON, p_reason: 'Slurs in a post', p_count: 3 }]);
});

test('MAKE VIEWER is offered only when nothing stands against it, and sends it', async ({ page }) => {
    const box = await openCard(page, { strikes: [strike(), strike({ id: 's2' }), strike({ id: 's3' })] });
    await box.getByRole('button', { name: 'MAKE VIEWER' }).click();
    await confirmBox(page);
    await expect.poll(() => rpcs(page, 'make_viewer')).toEqual([{ p_user_id: PERSON }]);
    await expect(box.getByRole('button', { name: 'LIFT VIEWER' })).toHaveCount(0);

    for (const refusal of ['Only an account with 3 live strikes can be made a Viewer.', "A staff account's role is changed in the owner tools."]) {
        const tab = await page.context().newPage();
        const other = await openCard(tab, { standing: { account_role: null, make_viewer_refusal: refusal, lift_viewer_refusal: NOT_A_VIEWER } });
        await expect(other.getByRole('button', { name: '+ STRIKE' })).toBeVisible();
        await expect(other.getByRole('button', { name: 'MAKE VIEWER' }), refusal).toHaveCount(0);
        await tab.close();
    }
});

test('a Viewer MAKE VIEWER made reads as one on their card, with LIFT VIEWER', async ({ page }) => {
    const box = await openCard(page, { standing: { account_role: 'viewer', make_viewer_refusal: 'They are a Viewer already.', lift_viewer_refusal: null } });
    await expect(page.locator('#user-pane .user-pane-head .update-badge')).toHaveText('VIEWER');
    await expect(box.getByRole('button', { name: 'MAKE VIEWER' })).toHaveCount(0);
    await box.getByRole('button', { name: 'LIFT VIEWER' }).click();
    await confirmBox(page);
    await expect.poll(() => rpcs(page, 'lift_viewer')).toEqual([{ p_user_id: PERSON }]);
});

test('a Viewer set in the owner tools has no LIFT VIEWER on their card', async ({ page }) => {
    const box = await openCard(page, { standing: { account_role: 'viewer', make_viewer_refusal: 'They are a Viewer already.', lift_viewer_refusal: 'This Viewer was set in the owner tools, and is changed there.' } });
    await expect(page.locator('#user-pane .user-pane-head .update-badge')).toHaveText('VIEWER');
    await expect(box.getByRole('button', { name: '+ STRIKE' })).toBeVisible();
    for (const name of ['MAKE VIEWER', 'LIFT VIEWER']) await expect(box.getByRole('button', { name })).toHaveCount(0);
});

test('a Reviewer reads the strikes and takes back only their own, with no admin buttons', async ({ page }) => {
    const box = await openCard(page, {
        role: 'reviewer',
        strikes: [strike({ id: 'mine', given_by: 'u-staff' }), strike({ id: 'theirs', given_by: 'u-other' })],
    });
    await expect(box.locator('.user-strike')).toHaveCount(2);
    await expect(box.getByRole('button', { name: 'TAKE BACK' })).toHaveCount(1);
    await expect(box.locator('.user-strike').nth(0).getByRole('button', { name: 'TAKE BACK' })).toHaveCount(1);
    for (const name of ['+ STRIKE', 'MAKE VIEWER', 'LIFT VIEWER']) await expect(box.getByRole('button', { name })).toHaveCount(0);
});

test('a strike read that fails says so in the box', async ({ page }) => {
    const box = await openCard(page, { live: { data: null, error: { code: 'PGRST202', message: 'Could not find the function in the schema cache' } } });
    await expect(box.locator('.admin-error-text')).toHaveText("This isn't available yet. It arrives with the next release.");
    await expect(box.getByRole('button', { name: '+ STRIKE' })).toHaveCount(0);
});
