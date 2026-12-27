// The two Reviewer perks in owner.html's Staff Perks panel: a Reviewer voting on
// their own submission, and merging it once it has the votes. Both are columns of
// site_settings, off by default, and read by the Overseer's buttons only.
//
// The Overseer half opens a real submission in the real overseer.html as the
// account that wrote it, with only the database answered here, and clicks the
// buttons a Reviewer would. The owner half flips the real checkboxes on owner.html.
const { test, expect } = require('@playwright/test');

const ME = 'u-reviewer';

const rev = (over = {}) => ({
    id: '00000000-0000-4000-8000-0000000000a1',
    page_id: 'boomcat', page_type: 'character', status: 'ticket_open',
    author_id: ME, author_name: 'Me', author_roles: ['reviewer'], created_at: '2026-12-18T10:00:00Z',
    is_delta: true, target_scope: 'overview', target_key: 'full',
    delta_payload: [{ type: 'paragraph', content: 'An edit.' }],
    qa_metadata: { changelog: 'An edit.', confidence: 'high', evidence: '' },
    supporters: [], opposers: [], ticket_chat: [],
    ...over,
});

const liveDesc = {
    profile: { name: 'Boomcat', archetype: 'Rushdown', image: '' },
    playstyle: {}, overview: [{ type: 'paragraph', content: 'Live.' }], strategy: [], extras: [],
    matchups: [], counterplay: [], starterGuide: [],
    comboIntro: [], comboGroups: [], comboList: [], techIntro: [], techGroups: [], techList: [],
    moveStrategies: {}, modeData: {},
};

// overseer.html signed in as ME, with the given role row, settings row and queue.
// Every write to pending_revisions is recorded in window.__updates.
async function openOverseer(page, { role = { role: 'reviewer' }, settings, row = rev(), expertPages = [], settingsDelay = 0, review = true }) {
    await page.addInitScript(({ role, settings, row, liveDesc, expertPages, ME, settingsDelay }) => {
        window.__updates = [];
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
                    client.auth.getSession = async () => ({ data: { session: { user: { id: ME, email: 'me@example.com' }, access_token: 'tok' } } });
                    const thenable = (result, single = result, wait = 0) => {
                        const chain = {
                            select() { return chain; }, eq() { return chain; }, in() { return chain; },
                            order() { return chain; }, limit() { return chain; },
                            update(values) { window.__updates.push(values); return chain; },
                            single: async () => single,
                            maybeSingle: async () => { await new Promise(r => setTimeout(r, wait)); return single; },
                            then(resolve, reject) { return Promise.resolve(result).then(resolve, reject); },
                        };
                        return chain;
                    };
                    client.from = (table) => {
                        if (table === 'user_roles') return thenable({ data: [role], error: null });
                        if (table === 'site_settings') return thenable({ data: settings, error: null }, { data: settings, error: null }, settingsDelay);
                        if (table === 'pending_revisions') {
                            return thenable({ data: [{ ...row }], error: null }, { data: { ...row }, error: null });
                        }
                        if (table === 'page_data') return thenable({ data: { desc_data: liveDesc, frame_data: { modes: [], m1s: [], skills: [], specials: [] }, tab_settings: null }, error: null });
                        return thenable({ data: [], error: null });
                    };
                    client.rpc = async (name) => ({ data: name === 'get_user_expert_pages' ? expertPages : null, error: null });
                    const channel = { on() { return channel; }, subscribe() { return channel; } };
                    client.channel = () => channel;
                    client.removeChannel = () => {};
                    return client;
                };
            },
        });
    }, { role, settings, row, liveDesc, expertPages, ME, settingsDelay });
    await page.goto('/overseer.html', { waitUntil: review ? 'networkidle' : 'domcontentloaded' });
    if (!review) return;
    await expect(page.locator('#queue-container .admin-review-btn').first()).toBeVisible({ timeout: 15000 });
    await page.locator('#queue-container .admin-review-btn').first().click();
    await expect(page.locator('#ticket-workspace')).toBeVisible({ timeout: 15000 });
}

const actions = (page) => page.locator('#preview-action-buttons');
const votes = (page) => page.locator('#ticket-support-actions');

test('with both perks on, a Reviewer supports their own ticket and MERGE TO LIVE appears', async ({ page }) => {
    await openOverseer(page, { settings: { id: true, reviewer_self_vote: true, reviewer_self_merge: true } });

    await expect(actions(page).getByRole('button', { name: 'MERGE TO LIVE' })).toHaveCount(0);
    await expect(actions(page).getByRole('button', { name: 'WITHDRAW' })).toBeVisible();

    await votes(page).getByRole('button', { name: 'SUPPORT', exact: true }).click();

    // The vote is written, as the account's own, and counts toward the score.
    await expect.poll(() => page.evaluate(() => window.__updates.at(-1))).toEqual({ supporters: [ME], opposers: [] });
    await expect(page.locator('#ticket-support-text')).toHaveText('Net Approval Score: +1');
    await expect(actions(page).getByRole('button', { name: 'MERGE TO LIVE' })).toBeVisible();
    await expect(votes(page).getByRole('button', { name: 'UN-SUPPORT' })).toBeVisible();
    await expect(actions(page).getByRole('button', { name: 'WITHDRAW' })).toBeVisible();
});

test('with both perks off, their own ticket is as before: no vote, no merge, even at +1', async ({ page }) => {
    await openOverseer(page, {
        settings: { id: true, reviewer_self_vote: false, reviewer_self_merge: false },
        row: rev({ supporters: ['u-someone-else'] }),
    });
    await expect(votes(page)).toHaveText('Cannot vote on own submission.');
    await expect(actions(page).getByRole('button', { name: 'WITHDRAW' })).toBeVisible();
    await expect(actions(page).getByRole('button', { name: 'MERGE TO LIVE' })).toHaveCount(0);

    // Ctrl+Enter, the keyboard SUPPORT, is refused too.
    await page.locator('body').press('Control+Enter');
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => window.__updates)).toEqual([]);
});

test('with both perks off, someone else\'s ticket still takes the Reviewer\'s vote', async ({ page }) => {
    await openOverseer(page, {
        settings: { id: true, reviewer_self_vote: false, reviewer_self_merge: false },
        row: rev({ author_id: 'u-author', author_roles: [] }),
    });
    await votes(page).getByRole('button', { name: 'OPPOSE', exact: true }).click();
    await expect.poll(() => page.evaluate(() => window.__updates.at(-1))).toEqual({ supporters: [], opposers: [ME] });
    await expect(page.locator('#ticket-support-text')).toHaveText('Net Approval Score: -1');
});

test('a database without the columns reads both perks as off', async ({ page }) => {
    // The state between this code reaching next-update and the release applying
    // the migration.
    await openOverseer(page, {
        settings: { id: true, staff_bypass_submission_cooldown: true },
        row: rev({ supporters: ['u-someone-else'] }),
    });
    await expect(votes(page)).toHaveText('Cannot vote on own submission.');
    await expect(actions(page).getByRole('button', { name: 'MERGE TO LIVE' })).toHaveCount(0);
});

test('merging alone: MERGE TO LIVE shows at +1 from someone else, and the vote stays closed', async ({ page }) => {
    await openOverseer(page, {
        settings: { id: true, reviewer_self_vote: false, reviewer_self_merge: true },
        row: rev({ supporters: ['u-someone-else'] }),
    });
    await expect(actions(page).getByRole('button', { name: 'MERGE TO LIVE' })).toBeVisible();
    await expect(votes(page)).toHaveText('Cannot vote on own submission.');
});

test('a page expert gets neither perk on their own submission', async ({ page }) => {
    // The perks are the owner's for review staff. An expert reviews their pages by
    // can_review_page(), not by rank.
    await openOverseer(page, {
        role: { role: 'trusted_editor' },
        expertPages: ['boomcat'],
        settings: { id: true, reviewer_self_vote: true, reviewer_self_merge: true },
        row: rev({ author_roles: ['trusted_editor'], supporters: ['u-someone-else'] }),
    });
    await expect(votes(page)).toHaveText('Cannot vote on own submission.');
    await expect(actions(page).getByRole('button', { name: 'MERGE TO LIVE' })).toHaveCount(0);
});

test('a slow answer about the perks never holds up a Reviewer\'s queues, Reports with pages among them', async ({ page }) => {
    // The queues are set before the perks are read: waiting on the read first left
    // Reports showing to a Reviewer who did not moderate, for as long as it took. Since
    // v1.4 Reports is theirs too, for reported pages, and it has to be ready as soon.
    await openOverseer(page, { settings: { id: true }, settingsDelay: 3000, review: false });
    await expect(page.locator('[data-queue-tab="revisions"]')).toBeVisible();
    await expect(page.locator('[data-queue-tab="reports"]')).toBeVisible({ timeout: 1500 });
    await page.locator('[data-queue-tab="reports"]').click();
    await expect.poll(() => page.locator('#report-queue-kind option').evaluateAll(options => options.map(o => o.value)), { timeout: 1500 }).toEqual(['page']);
});

// --- owner.html ---

async function openOwner(page, settings) {
    await page.addInitScript((settings) => {
        window.__upserts = [];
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
                    client.auth.getSession = async () => ({ data: { session: { user: { id: 'u-owner', email: 'owner@example.com' }, access_token: 't' } } });
                    const empty = () => {
                        const chain = {
                            select() { return chain; }, eq() { return chain; }, order() { return chain; },
                            in() { return chain; }, limit() { return chain; },
                            single: async () => ({ data: null, error: null }), maybeSingle: async () => ({ data: null, error: null }),
                            then(r) { return Promise.resolve({ data: [], error: null }).then(r); },
                        };
                        return chain;
                    };
                    client.from = (table) => {
                        if (table === 'user_roles') return { select() { return this; }, eq: async () => ({ data: [{ role: 'owner' }], error: null }) };
                        if (table === 'site_settings') {
                            return {
                                select() { return this; },
                                maybeSingle: async () => ({ data: settings, error: null }),
                                upsert: async (rows) => { window.__upserts.push(rows[0]); return { error: null }; },
                            };
                        }
                        return empty();
                    };
                    client.rpc = async () => ({ data: [], error: null });
                    return client;
                };
            },
        });
    }, settings);
    await page.goto('/owner.html', { waitUntil: 'networkidle' });
    await expect(page.locator('#tool-staff-perks')).toBeVisible();
}

test('the owner turns on Reviewers voting on their own, and only that column is written', async ({ page }) => {
    await openOwner(page, { id: true, staff_bypass_submission_cooldown: true, reviewer_self_vote: false, reviewer_self_merge: false });
    const vote = page.getByLabel('Reviewers can vote on their own submissions');
    const merge = page.getByLabel('Reviewers can merge their own submissions');
    await expect(vote).not.toBeChecked();
    await expect(merge).not.toBeChecked();
    await expect(page.locator('#perk-cooldown-bypass')).toBeChecked();

    await vote.check();
    await expect.poll(() => page.evaluate(() => window.__upserts.length)).toBe(1);
    const sent = await page.evaluate(() => window.__upserts[0]);
    expect(sent.id).toBe(true);
    expect(sent.reviewer_self_vote).toBe(true);
    expect(Object.keys(sent).sort()).toEqual(['id', 'reviewer_self_vote', 'updated_at']);
    await expect(page.locator('#staff-perks-results')).toContainText('can vote on their own');

    await merge.check();
    await expect.poll(() => page.evaluate(() => window.__upserts.length)).toBe(2);
    expect(await page.evaluate(() => window.__upserts[1].reviewer_self_merge)).toBe(true);
});

test('before the migration, the two Reviewer perks are greyed out and the cooldown still works', async ({ page }) => {
    await openOwner(page, { id: true, staff_bypass_submission_cooldown: true });
    await expect(page.getByLabel('Reviewers can vote on their own submissions')).toBeDisabled();
    await expect(page.getByLabel('Reviewers can merge their own submissions')).toBeDisabled();
    await expect(page.locator('#staff-perks-results')).toContainText('not live yet');

    const cooldown = page.locator('#perk-cooldown-bypass');
    await expect(cooldown).toBeEnabled();
    await cooldown.uncheck();
    await expect.poll(() => page.evaluate(() => window.__upserts[0]?.staff_bypass_submission_cooldown)).toBe(false);
});
