// The tier list team's tools under the Dogslamloop Tier List (js/pages/tier-lists/tier-team.js).
//
// A member sees the team's open submissions, each drawn as History's change list,
// votes on them, withdraws their own, and sees the team; a Trusted Tier List
// Maintainer also approves or rejects without the votes and changes the team. The
// tools load only for a signed-in member, so other readers download none of them.
//
// What the buttons offer is only what to show. Who may vote, decide or change the
// team is checked by the database (b18-api.js in the batch notes probes it on the
// local stack); these tests drive the page against a mock.
const { test, expect } = require('@playwright/test');

const PAGE = '/systems/tierlist/index.html';
const ME = 'u-me';

const TEAM = {
    id: 'id-team', slug: 'dogslamloop', author_name: 'Dogslamloop Tier List', kept_by_team: true, status: 'published',
    updated_at: new Date().toISOString(), intro: [], reasoning: [],
    tiers: [
        { name: 'S', color: '#ff0000', characters: ['ten_shadows'] },
        { name: 'A', color: '#00ff00', characters: ['boomcat'] },
    ],
};
const PERSON = {
    id: 'id-owner', slug: 'owner', author_name: 'Air Putrifier', status: 'published',
    updated_at: new Date().toISOString(), tiers: [{ name: 'S', color: '#ff0000', characters: ['vessel'] }],
};

const frames = [{ name: 'S', color: '#ff0000' }, { name: 'A', color: '#00ff00' }];
const keep = [{ name: 'S', color: '#ff0000', from: 0 }, { name: 'A', color: '#00ff00', from: 1 }];

const submission = (over = {}) => ({
    id: 'sub-1', list_id: 'id-team', author_id: 'u-other', author_name: 'Seed Member',
    created_at: new Date().toISOString(), status: 'open',
    base: { tiers: frames }, proposed: { tiers: keep },
    entries: [{ key: 'boomcat', from: 1, to: 0, before: 'boomcat', after: 'boomcat', note: 'Too strong after the patch.' }],
    supporters: ['u-other'], opposers: [], closed_at: null, forced: false, outdated_part: null,
    ...over,
});

const ROSTER = [
    { user_id: 'u-owner', display_name: 'Seed Owner', is_maintainer: true, site_owner: true, banned: false },
    { user_id: ME, display_name: 'Me Myself', is_maintainer: false, site_owner: false, banned: false },
    { user_id: 'u-other', display_name: 'Seed Member', is_maintainer: false, site_owner: false, banned: false },
];

async function openTeam(page, { role = 'member', open = [submission()], closed = [], roster = ROSTER, found = [], rpcResult = {}, lists = [TEAM, PERSON], url = PAGE } = {}) {
    await page.addInitScript(({ role, open, closed, roster, found, rpcResult, lists, ME }) => {
        window.__rpc = [];
        window.__listReads = 0;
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
                    client.auth.getSession = async () => ({ data: { session: { user: { id: ME, email: 'me@b.test' }, access_token: 't' } } });
                    client.from = (table) => {
                        const q = {};
                        const chain = {
                            select() { return chain; },
                            eq(c, v) { q[c] = v; return chain; },
                            neq(c, v) { q['not_' + c] = v; return chain; },
                            order() { return chain; },
                            limit() { return chain; },
                            range() { return chain; },
                            maybeSingle: async () => {
                                if (table === 'tier_lists') { window.__listReads += 1; return { data: lists.find(l => l.slug === q.slug) || null, error: null }; }
                                if (table === 'tier_page_settings') return { data: null, error: null };
                                return { data: null, error: null };
                            },
                            then(resolve) {
                                if (table === 'tier_lists') return resolve({ data: lists, error: null });
                                if (table === 'tier_list_submissions') return resolve({ data: q.status === 'open' ? open : closed, error: null });
                                return resolve({ data: [], count: 0, error: null });
                            },
                        };
                        return chain;
                    };
                    client.rpc = async (name, params) => {
                        window.__rpc.push({ name, params });
                        if (name === 'my_tier_team_role') return { data: role, error: null };
                        if (name === 'list_tier_team') return { data: roster, error: null };
                        if (name === 'find_tier_team_candidates') return { data: found, error: null };
                        if (name in rpcResult) return rpcResult[name];
                        return { data: null, error: null };
                    };
                    return client;
                };
            },
        });
    }, { role, open, closed, roster, found, rpcResult, lists, ME });
    await page.goto(url, { waitUntil: 'networkidle' });
    await page.waitForSelector('#tier-list-ui .ctl-row');
}

const section = (page) => page.locator('#tier-team-section');
const calls = (page, name) => page.evaluate(n => window.__rpc.filter(c => c.name === n), name);
const confirmBox = (page) => page.locator('#site-confirm-modal');

test('a member sees the open submissions under the team list, as a change list', async ({ page }) => {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await openTeam(page);

    await expect(section(page)).toBeVisible();
    const card = section(page).locator('.tier-team-open .tier-sub');
    await expect(card).toHaveCount(1);
    await expect(card.locator('.tier-sub-author')).toHaveText('Seed Member');
    await expect(card.locator('.tier-sub-score')).toHaveText('+1');
    await expect(card.locator('.diff-location-label')).toHaveText('Boomcat: A → S');
    await expect(card.locator('.tier-sub-note')).toHaveText('Too strong after the patch.');
    expect(errors).toEqual([]);
});

test('an introduction is drawn with its old words struck and its new ones added', async ({ page }) => {
    await openTeam(page, { open: [submission({
        base: { intro: [{ type: 'paragraph', content: 'The old opening.' }] },
        proposed: { intro: [{ type: 'paragraph', content: 'The new opening.' }] }, entries: [] })] });

    const card = section(page).locator('.tier-team-open .tier-sub');
    await expect(card.locator('.diff-section-title')).toHaveText('TIER LIST INTRODUCTION');
    await expect(card.locator('del')).toContainText('old');
    await expect(card.locator('ins')).toContainText('new');
});

test('tiers added, renamed, recoloured, removed and reordered are each named', async ({ page }) => {
    await openTeam(page, { open: [submission({
        base: { tiers: [{ name: 'S', color: '#ff0000' }, { name: 'A', color: '#00ff00' }, { name: 'C', color: '#0000ff' }] },
        proposed: { tiers: [{ name: 'A+', color: '#00ff00', from: 1 }, { name: 'S', color: '#ffffff', from: 0 }, { name: 'New', color: '#888888', from: null }] },
        entries: [{ key: 'vessel', from: 2, to: 2, before: 'vessel', after: 'vessel', note: 'C is gone.' }] })] });

    const lines = await section(page).locator('.tier-team-open .diff-location-label').allTextContents();
    expect(lines).toEqual([
        'Renamed tier: A → A+',
        'New colour: S',
        'Added tier: New',
        'Removed tier: C',
        'Tier order: S, A, C → A+, S, New',
        // Index 2 is C before and New after: another tier, so a move.
        'Vessel: C → New',
    ]);
});

test('a tier\'s new order reads as it was and as it will be, and a new tier\'s as it will be', async ({ page }) => {
    await openTeam(page, { open: [submission({
        base: { tiers: [{ ...frames[0], order: ['ten_shadows', 'vessel'] }, frames[1]] },
        proposed: { tiers: [{ ...keep[0], order: ['vessel', 'ten_shadows'] }, keep[1], { name: 'New', color: '#888888', from: null, order: ['switcher', 'boomcat'] }] },
        entries: [
            { key: 'boomcat', from: 1, to: 2, before: 'boomcat', after: { id: 'boomcat', label: 'Ult', color: '#123456' }, note: 'Into the new tier.' },
            { key: 'switcher', from: null, to: 2, before: null, after: 'switcher', note: 'New.' },
        ] })] });

    const lines = await section(page).locator('.tier-team-open .diff-location-label').allTextContents();
    expect(lines.slice(0, 3)).toEqual([
        'Added tier: New',
        'Order in S: Ten Shadows, Vessel → Vessel, Ten Shadows',
        'Order in New: Switcher, Boomcat [Ult]',
    ]);
});

test('a badge changed in place reads as a badge change, with no note', async ({ page }) => {
    await openTeam(page, { open: [submission({ entries: [
        { key: 'boomcat', from: 1, to: 1, before: 'boomcat', after: { id: 'boomcat', label: 'Ult', color: '#123456' }, note: null }] })] });

    const card = section(page).locator('.tier-team-open .tier-sub');
    await expect(card.locator('.diff-location-label')).toHaveText('Boomcat [Ult]: badge none → Ult');
    await expect(card.locator('.tier-sub-note')).toHaveCount(0);
});

test('a vote goes to the database, and one that applies it redraws the list', async ({ page }) => {
    await openTeam(page, { rpcResult: { vote_tier_list_submission: { data: 'applied', error: null } } });
    const reads = await page.evaluate(() => window.__listReads);

    await section(page).getByRole('button', { name: 'SUPPORT' }).click();

    await expect.poll(() => calls(page, 'vote_tier_list_submission')).toEqual([
        { name: 'vote_tier_list_submission', params: { submission_id: 'sub-1', choice: 'support' } }]);
    await expect.poll(() => page.evaluate(() => window.__listReads)).toBeGreaterThan(reads);
});

test('pressing your own vote again takes it back', async ({ page }) => {
    await openTeam(page, { open: [submission({ supporters: ['u-other', ME] })] });

    const support = section(page).getByRole('button', { name: 'SUPPORT' });
    await expect(support).toHaveAttribute('aria-pressed', 'true');
    await expect(section(page).getByRole('button', { name: 'OPPOSE' })).toHaveAttribute('aria-pressed', 'false');
    await support.click();

    await expect.poll(async () => (await calls(page, 'vote_tier_list_submission')).map(c => c.params.choice)).toEqual(['none']);
});

test('its author withdraws it, after a question, and has no vote of their own', async ({ page }) => {
    await openTeam(page, { open: [submission({ author_id: ME, author_name: 'Me Myself', supporters: [ME] })] });

    const card = section(page).locator('.tier-team-open .tier-sub');
    await expect(card.getByRole('button', { name: 'SUPPORT' })).toHaveCount(0);
    await card.getByRole('button', { name: 'WITHDRAW' }).click();
    await expect(confirmBox(page)).toBeVisible();
    expect(await calls(page, 'withdraw_tier_list_submission')).toEqual([]);
    await confirmBox(page).getByRole('button', { name: 'WITHDRAW' }).click();

    await expect.poll(() => calls(page, 'withdraw_tier_list_submission')).toEqual([
        { name: 'withdraw_tier_list_submission', params: { submission_id: 'sub-1' } }]);
});

test('a maintainer may approve or reject without the votes; a member is not offered it', async ({ page }) => {
    await openTeam(page, { role: 'member' });
    await expect(section(page).getByRole('button', { name: 'SUPPORT' })).toBeVisible();
    await expect(section(page).getByRole('button', { name: 'APPROVE NOW' })).toHaveCount(0);
    await expect(section(page).getByRole('button', { name: 'MAKE MAINTAINER' })).toHaveCount(0);
    await expect(section(page).locator('.tier-team-find')).toHaveCount(0);
});

test('a maintainer\'s REJECT NOW asks first, then decides', async ({ page }) => {
    await openTeam(page, { role: 'maintainer', rpcResult: { decide_tier_list_submission: { data: 'rejected', error: null } } });

    await section(page).getByRole('button', { name: 'REJECT NOW' }).click();
    await confirmBox(page).getByRole('button', { name: 'REJECT' }).click();

    await expect.poll(() => calls(page, 'decide_tier_list_submission')).toEqual([
        { name: 'decide_tier_list_submission', params: { submission_id: 'sub-1', approve: false } }]);
});

test('a refused vote says why', async ({ page }) => {
    await openTeam(page, { rpcResult: { vote_tier_list_submission: { data: null, error: { message: 'This submission is closed.' } } } });

    await section(page).getByRole('button', { name: 'OPPOSE' }).click();
    await expect(page.locator('.site-toast-msg').filter({ hasText: 'This submission is closed.' })).toHaveCount(1);
});

test('the team is listed for a member, with no controls', async ({ page }) => {
    await openTeam(page, { role: 'member' });

    const rows = section(page).locator('.tier-team-roster .tier-team-row');
    await expect(rows).toHaveCount(3);
    await expect(rows.first().locator('.tier-team-role')).toHaveText('Site owner, Trusted Tier List Maintainer');
    await expect(rows.nth(1).locator('.tier-team-role')).toHaveText('Member');
    await expect(section(page).locator('.tier-team-roster button')).toHaveCount(0);
});

test('a maintainer promotes and removes, and nobody touches the site owner', async ({ page }) => {
    await openTeam(page, { role: 'maintainer' });

    const rows = section(page).locator('.tier-team-roster .tier-team-row');
    await expect(rows.first().locator('button')).toHaveCount(0);
    await rows.nth(2).getByRole('button', { name: 'MAKE MAINTAINER' }).click();
    await expect.poll(() => calls(page, 'set_tier_team_member')).toEqual([
        { name: 'set_tier_team_member', params: { target_user_id: 'u-other', team_role: 'maintainer' } }]);

    await rows.nth(2).getByRole('button', { name: 'REMOVE' }).click();
    await expect(confirmBox(page)).toContainText('Take Seed Member off the team?');
    await confirmBox(page).getByRole('button', { name: 'REMOVE' }).click();
    await expect.poll(async () => (await calls(page, 'set_tier_team_member')).map(c => c.params.team_role)).toEqual(['maintainer', 'none']);
});

test('a maintainer finds an account by its display name and adds it', async ({ page }) => {
    await openTeam(page, { role: 'maintainer', found: [
        { user_id: 'u-new', display_name: 'Newcomer', on_team: false },
        { user_id: 'u-other', display_name: 'Seed Member', on_team: true },
    ] });

    await section(page).locator('.tier-team-find').fill('new');
    await section(page).getByRole('button', { name: 'FIND' }).click();
    const found = section(page).locator('.tier-team-found .tier-team-row');
    await expect(found).toHaveCount(2);
    await expect(found.nth(1)).toContainText('On the team');
    await expect(found.nth(1).locator('button')).toHaveCount(0);
    await found.first().getByRole('button', { name: 'ADD', exact: true }).click();

    expect((await calls(page, 'find_tier_team_candidates'))[0].params).toEqual({ search_query: 'new' });
    await expect.poll(() => calls(page, 'set_tier_team_member')).toEqual([
        { name: 'set_tier_team_member', params: { target_user_id: 'u-new', team_role: 'member' } }]);
});

test('the tools sit after the personal lists, outside the board', async ({ page }) => {
    await openTeam(page);
    await expect(section(page)).toBeVisible();
    const place = await page.evaluate(() => {
        const team = document.getElementById('tier-team-section');
        return { previous: team.previousElementSibling && team.previousElementSibling.id, inBoard: !!team.closest('#tier-board-section') };
    });
    expect(place).toEqual({ previous: 'tier-people-section', inBoard: false });
});

test('an inbox notice\'s link to the team\'s queue scrolls to it once it is drawn', async ({ page }) => {
    // The section is drawn after load; page_shell.js waits for a link's target. Far
    // below the first screen here, as on a list with every character placed.
    await page.addInitScript(() => {
        document.addEventListener('DOMContentLoaded', () => {
            const style = document.createElement('style');
            style.textContent = '#tier-people-section { margin-bottom: 4000px; }';
            document.head.appendChild(style);
        });
    });
    await openTeam(page, { url: `${PAGE}#tier-team-section` });
    await expect(section(page)).toBeVisible();
    await expect.poll(() => section(page).evaluate(el => Math.round(el.getBoundingClientRect().top))).toBeLessThan(200);
    const top = await section(page).evaluate(el => el.getBoundingClientRect().top);
    expect(top).toBeGreaterThan(-5);
});

test('the tools follow the team list: hidden on a person\'s list, back on the team\'s', async ({ page }) => {
    await openTeam(page);
    const edit = page.locator('#btn-edit-team-list');
    await expect(edit).toBeVisible();
    await expect(edit).toHaveAttribute('href', /tier-editor\.html\?list=dogslamloop$/);

    await page.click('[data-list-slug="owner"]');
    await expect(section(page)).toBeHidden();
    await expect(edit).toBeHidden();

    await page.click('[data-list-slug="dogslamloop"]');
    await expect(section(page)).toBeVisible();
    await expect(edit).toBeVisible();
});

test('a closed submission says how it closed, and what changed first when outdated', async ({ page }) => {
    await openTeam(page, { open: [], closed: [
        submission({ id: 'sub-2', status: 'outdated', outdated_part: 'entry:boomcat', closed_at: new Date().toISOString() }),
        submission({ id: 'sub-3', status: 'applied', forced: true, closed_at: new Date().toISOString() }),
        submission({ id: 'sub-4', status: 'outdated', outdated_part: 'intro', closed_at: new Date().toISOString() }),
        submission({ id: 'sub-5', status: 'outdated', outdated_part: 'order:S', closed_at: new Date().toISOString() }),
    ] });

    await expect(section(page).locator('.tier-team-open')).toContainText('Nothing waiting for a vote.');
    const statuses = await section(page).locator('.tier-team-closed .tier-sub-status').allTextContents();
    expect(statuses).toEqual(['Outdated: Boomcat\'s place changed first', 'Applied by a maintainer', 'Outdated: the introduction changed first', 'Outdated: the order in S changed first']);
    // Folded until asked for.
    const first = section(page).locator('.tier-team-closed .tier-sub').first();
    await expect(first.locator('.diff-location-label')).toHaveCount(0);
    await first.locator('summary').click();
    await expect(first.locator('.diff-location-label')).toHaveText('Boomcat: A → S');
});

test('names and notes are text, never markup', async ({ page }) => {
    await openTeam(page, {
        open: [submission({ author_name: '<img src=x onerror="window.__xss=1">',
            entries: [{ key: 'boomcat', from: 1, to: 0, before: 'boomcat', after: 'boomcat', note: '<b>bold</b><script>window.__xss=2</script>' }] })],
        roster: [{ user_id: 'u-x', display_name: '<i>name</i>', is_maintainer: false, site_owner: false, banned: false }],
    });

    const card = section(page).locator('.tier-team-open .tier-sub');
    await expect(card.locator('.tier-sub-author')).toHaveText('<img src=x onerror="window.__xss=1">');
    await expect(card.locator('.tier-sub-note')).toHaveText('<b>bold</b><script>window.__xss=2</script>');
    await expect(section(page).locator('.tier-team-name').first()).toHaveText('<i>name</i>');
    await expect(section(page).locator('img, b, i, script')).toHaveCount(0);
    expect(await page.evaluate(() => window.__xss)).toBeUndefined();
});

test('somebody off the team gets no tools at all', async ({ page }) => {
    const asked = [];
    page.on('request', r => { if (/tier-team\.(js|css)/.test(r.url())) asked.push(r.url()); });
    await openTeam(page, { role: null });

    await expect(page.locator('#tier-team-section')).toHaveCount(0);
    await expect(page.locator('#btn-edit-team-list')).toHaveCount(0);
    expect(asked).toEqual([]);
});
