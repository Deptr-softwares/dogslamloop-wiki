// The Overseer's Users tab: finding somebody by display name, their card, the badge votes
// about them, and the game updates First Responder counts from.
//
// The database here is a stand-in that keeps its state: a vote moves, +2 gives the badge,
// a message stays. Who may call what is the migration's job, probed on a real database.
const { test, expect } = require('@playwright/test');

const ME = 'u-me';
const JOINED = '2026-08-20T00:00:00Z';
const person = (user_id, display_name, over = {}) => ({
    user_id, display_name, bio: null, flair: null, is_private: false, standing: null,
    joined_at: JOINED, badges: [], shown_badges: null, ...over,
});
const PEOPLE = [
    person(ME, 'Me'),
    person('u-sora', 'sora', { standing: 'reviewer', badges: ['rank-senior', 'specialist:salaryman'] }),
    person('u-mango', 'mango_kun'),
    person('u-two', 'Reviewer Two', { standing: 'reviewer' }),
];
const vote = (over = {}) => ({
    id: 'v1', user_id: 'u-sora', badge: 'goat', status: 'open', supporters: ['u-two'], opposers: [],
    chat: [{ author_id: 'u-two', text: 'Answers every question.', at: '2026-12-19T10:00:00Z' }],
    opened_by: 'u-two', created_at: '2026-12-19T10:00:00Z', ...over,
});

// overseer.html as `role`, with this database. Every call is kept in window.__calls.
async function openOverseer(page, { role = 'reviewer', people = PEOPLE, votes = [], updates = [], pageBadges = [], refuse = {}, hold = null, userPages = {} } = {}) {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript((o) => {
        const db = window.__db = { ...o, calls: [] };
        window.__calls = db.calls;
        const edits = [
            ...Array(41).fill(['salaryman', 'approved']), ...Array(9).fill(['boomcat', 'approved']),
            ['boomcat', 'rejected'], ['boomcat', 'pending'], ['boomcat', 'ticket_open'],
        ].map(([page_id, status]) => ({ page_id, status, author_id: 'u-sora' }));
        const rpc = {
            find_users: ({ search_query: q }) => db.people.filter(p => p.display_name.toLowerCase().includes(q.toLowerCase()))
                .map(p => ({ ...p, role: p.standing, approved: p.user_id === 'u-sora' ? 50 : 0, declined: p.user_id === 'u-sora' ? 1 : 0, waiting: 0 })),
            get_public_profiles: ({ target_user_ids: ids }) => db.people.filter(p => ids.includes(p.user_id)),
            get_user_expert_pages: ({ target_user_id: id }) => (id === 'u-sora' ? [{ page_id: 'salaryman', page_name: 'Salaryman' }] : []),
            propose_badge: (a) => { db.votes.push({ id: 'v-new', user_id: a.target_user_id, badge: a.badge_id, status: 'open', supporters: [o.ME], opposers: [], opened_by: o.ME, created_at: new Date().toISOString(), chat: a.reason ? [{ author_id: o.ME, text: a.reason, at: new Date().toISOString() }] : [] }); return 'v-new'; },
            vote_on_badge: ({ vote_id, choice }) => {
                const v = db.votes.find(x => x.id === vote_id);
                v.supporters = v.supporters.filter(x => x !== o.ME); v.opposers = v.opposers.filter(x => x !== o.ME);
                if (choice === 'support') v.supporters.push(o.ME);
                if (choice === 'oppose') v.opposers.push(o.ME);
                const net = v.supporters.length - v.opposers.length;
                if (net >= 2) { v.status = 'given'; db.people.find(p => p.user_id === v.user_id).badges.push(v.badge); }
                if (net <= -2) v.status = 'declined';
                return v.status;
            },
            close_badge_vote: ({ vote_id, give }) => { const v = db.votes.find(x => x.id === vote_id); v.status = give ? 'given' : 'declined'; if (give) db.people.find(p => p.user_id === v.user_id).badges.push(v.badge); },
            post_badge_vote_message: ({ vote_id, message_text }) => { db.votes.find(x => x.id === vote_id).chat.push({ author_id: o.ME, text: message_text, at: new Date().toISOString() }); },
            take_back_badge: ({ target_user_id: id, badge_id }) => { const p = db.people.find(x => x.user_id === id); p.badges = p.badges.filter(b => b !== badge_id); },
            add_game_update: (a) => { db.updates.unshift({ id: 'g-new', version: a.update_version, released_at: a.update_released_at }); },
            remove_game_update: ({ update_id }) => { db.updates = db.updates.filter(u => u.id !== update_id); },
            user_page: ({ p_user_id: id }) => db.userPages[id] || null,
            clear_user_page: ({ target_user_id: id }) => { db.userPages[id] = { ...db.userPages[id], desc: {} }; },
        };
        const rows = {
            user_roles: () => (o.role ? [{ role: o.role }] : []), badge_votes: () => db.votes, game_updates: () => db.updates,
            pending_revisions: () => edits, page_data: () => db.pageBadges,
        };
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
                    client.auth.getSession = async () => ({ data: { session: { user: { id: o.ME, email: 'me@site.test' }, access_token: 't' } } });
                    client.rpc = async (name, params) => {
                        db.calls.push([name, params]);
                        if (o.hold && params && params.search_query === o.hold) await new Promise(r => { window.__release = r; });
                        if (o.refuse[name]) return { data: null, error: o.refuse[name] };
                        return { data: JSON.parse(JSON.stringify(rpc[name] ? rpc[name](params) ?? null : null)), error: null };
                    };
                    client.from = (table) => {
                        const tests = []; let head = false;
                        const run = () => {
                            const found = (rows[table] ? rows[table]() : []).filter(row => tests.every(t => t(row)));
                            return head ? { data: null, count: found.length, error: null } : { data: JSON.parse(JSON.stringify(found)), error: null };
                        };
                        const chain = {
                            select(_c, opt) { head = !!(opt && opt.head); return chain; },
                            eq(c, v) { if (table !== 'user_roles') tests.push(row => row[c] === v); return chain; },
                            in(c, list) { tests.push(row => list.includes(row[c])); return chain; },
                            not() { return chain; }, order() { return chain; }, limit() { return chain; },
                            single: async () => ({ data: run().data[0] || null, error: null }),
                            maybeSingle: async () => ({ data: run().data[0] || null, error: null }),
                            then(resolve, reject) { return Promise.resolve(run()).then(resolve, reject); },
                        };
                        return chain;
                    };
                    const channel = { on() { return channel; }, subscribe() { return channel; } };
                    client.channel = () => channel;
                    client.removeChannel = () => {};
                    return client;
                };
            },
        });
    }, { role, people, votes, updates, pageBadges, refuse, hold, userPages, ME });
    await page.goto('/overseer.html', { waitUntil: 'domcontentloaded' });
    return errors;
}

async function openUsers(page, options) {
    const errors = await openOverseer(page, options);
    await page.locator('[data-queue-tab="users"]').click();
    await expect(page.locator('#badge-vote-list')).not.toBeEmpty();
    return errors;
}
const results = page => page.locator('#user-results .user-card');
const pane = page => page.locator('#user-pane');
const calls = (page, name) => page.evaluate(n => window.__calls.filter(c => c[0] === n).map(c => c[1]), name);
const confirmIt = page => page.locator('#admin-confirm-modal').getByRole('button', { name: 'CONFIRM' }).click();
async function openSora(page, options) {
    const errors = await openUsers(page, options);
    await page.locator('#user-search').fill('sor');
    await results(page).first().click();
    await expect(pane(page).locator('h3')).toHaveText('sora');
    return errors;
}

// --- FINDING SOMEBODY ---

test('typing part of a display name lists who has it, with their role, join date and edits', async ({ page }) => {
    const errors = await openUsers(page);
    await page.locator('#user-search').fill('s');
    // Longer than the pause it waits for after a key.
    await page.evaluate(() => new Promise(r => setTimeout(r, 500)));
    await expect(page.locator('#user-results')).toHaveText('Type at least 2 letters of a display name.');
    await page.locator('#user-search').fill('so');
    await page.locator('#user-search').fill('SOR');
    await expect(results(page)).toHaveCount(1);
    await expect(results(page)).toContainText('sora');
    await expect(results(page)).toContainText('REVIEWER');
    await expect(results(page)).toContainText('50 approved, 1 declined');
    expect(await calls(page, 'find_users'), 'one letter asks nothing, and typing on asks once').toEqual([{ search_query: 'SOR' }]);

    await page.locator('#user-search').fill('mango');
    await expect(results(page)).toContainText('MEMBER');
    await expect(results(page)).toContainText('No edits yet');
    await page.locator('#user-search').fill('nobody');
    await expect(page.locator('#user-results')).toHaveText('Nobody has that display name.');
    expect(errors).toEqual([]);
});

test('a slow answer to an older search never replaces a newer one', async ({ page }) => {
    await openUsers(page, { hold: 'mango' });
    await page.locator('#user-search').fill('mango');
    await expect.poll(() => page.evaluate(() => typeof window.__release)).toBe('function');
    await page.locator('#user-search').fill('sora');
    await expect(results(page)).toContainText('sora');
    await page.evaluate(() => window.__release());
    await page.evaluate(() => new Promise(r => setTimeout(r, 50)));
    await expect(results(page)).toHaveCount(1);
    await expect(results(page)).toContainText('sora');
});

test('a name is shown as text wherever the tab shows it', async ({ page }) => {
    const bad = '<img src=x onerror="window.__hit=1">sor';
    const people = [...PEOPLE.filter(p => p.user_id !== 'u-sora'), person('u-sora', bad, { standing: 'reviewer' })];
    await openUsers(page, { people, votes: [vote({ opened_by: 'u-sora', chat: [{ author_id: 'u-sora', text: bad, at: JOINED }] })] });
    await expect(page.locator('#badge-vote-list')).toContainText(bad);
    await page.locator('#user-search').fill('sor');
    await results(page).first().click();
    await expect(pane(page).locator('h3')).toHaveText(bad);
    await expect(pane(page).locator('.ticket-chat-log')).toContainText(bad);
    await pane(page).getByRole('button', { name: 'PROPOSE A BADGE' }).click();
    await expect(pane(page).locator('.badge-proposal h4')).toContainText(bad);
    await expect(page.locator('#user-pane img[src="x"], #user-results img, #badge-vote-list img[src="x"]')).toHaveCount(0);
    expect(await page.evaluate(() => window.__hit)).toBeUndefined();
});

test('a site ahead of its database says when the search arrives', async ({ page }) => {
    await openUsers(page, { refuse: { find_users: { code: 'PGRST202', message: 'Could not find the function' } } });
    await page.locator('#user-search').fill('sora');
    await expect(page.locator('#user-results')).toContainText('It arrives with the next release.');
});

// --- THEIR CARD ---

test('a card shows their edits, the pages they edit most and their badges, in place of the preview', async ({ page }) => {
    const errors = await openSora(page);
    await expect(pane(page)).toContainText('Expert of Salaryman.');
    await expect(pane(page)).toContainText('50 approved, 1 declined, 2 waiting');
    const pages = pane(page).locator('.user-pane-list li');
    await expect(pages).toHaveCount(2);
    await expect(pages.nth(0)).toHaveText(/^Salaryman.*41$/);
    await expect(pane(page).locator('.user-pane-badges li')).toHaveCount(2);
    await expect(pane(page).locator('.user-pane-badges')).toContainText('40 edits approved on one character: Salaryman');
    await expect(page.locator('.admin-main-pane > .site-body')).toBeHidden();
    await expect(page.locator('#preview-status-text')).toHaveText('USER: sora');

    // Whatever else opens in the pane puts the card away.
    await page.evaluate(() => window.openPageHistoryFor('boomcat'));
    await expect(pane(page)).toBeHidden();
    await expect(page.locator('.admin-main-pane > .site-body')).toBeVisible();
    expect(errors).toEqual([]);
});

test('on a phone a card opens on screen, not behind the list', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openSora(page);
    await expect(pane(page).locator('h3')).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

// --- PROPOSING AND VOTING ---

test('proposing GOAT opens a vote with the reason, supported by whoever opened it', async ({ page }) => {
    const errors = await openSora(page);
    await pane(page).getByRole('button', { name: 'PROPOSE A BADGE' }).click();
    await expect(pane(page).getByRole('button', { name: 'OPEN VOTE' })).toBeDisabled();
    await pane(page).getByRole('radio', { name: /GOAT/ }).check();
    await expect(pane(page).locator('.badge-proposal select')).toHaveCount(0);
    await pane(page).getByLabel('Reason').fill('  Carried the Salaryman page.  ');
    await pane(page).getByRole('button', { name: 'OPEN VOTE' }).click();

    await expect(pane(page).locator('.badge-vote')).toContainText('BADGE VOTE: GOAT');
    await expect(pane(page).locator('.badge-vote')).toContainText('Net Approval Score: +1');
    await expect(pane(page).locator('.ticket-chat-log')).toContainText('Carried the Salaryman page.');
    await expect(page.locator('#badge-vote-list')).toContainText('GOAT for sora');
    await expect(page.locator('[data-queue-count="users"]')).toHaveText('1');
    expect(await calls(page, 'propose_badge')).toEqual([{ target_user_id: 'u-sora', badge_id: 'goat', reason: 'Carried the Salaryman page.' }]);
    expect(errors).toEqual([]);
});

test('an editor badge is proposed for a page that has its badge, with their edits on each', async ({ page }) => {
    await openSora(page, { pageBadges: [{ page_id: 'honored_one', quality: 'boomcat' }, { page_id: 'salaryman', quality: 'boomcat' }, { page_id: 'boomcat', quality: 'certified' }] });
    await pane(page).getByRole('button', { name: 'PROPOSE A BADGE' }).click();
    await pane(page).getByRole('radio', { name: /Boomcat Editor/ }).check();
    const options = pane(page).locator('.badge-proposal select option');
    await expect(options).toHaveCount(2);
    await expect(options.nth(0), 'the page they edit most first').toHaveText('Salaryman (41 edits by sora)');
    await expect(options.nth(1)).toHaveText(/\(0 edits by sora\)$/);

    // No page has this one, so there is nothing to vote on.
    await pane(page).getByRole('radio', { name: /Star Editor/ }).check();
    await expect(pane(page)).toContainText('No page has the Incredible Page badge for this one to go with.');
    await expect(pane(page).getByRole('button', { name: 'OPEN VOTE' })).toBeDisabled();

    await pane(page).getByRole('radio', { name: /Boomcat Editor/ }).check();
    await pane(page).getByRole('button', { name: 'OPEN VOTE' }).click();
    await expect(pane(page).locator('.badge-vote')).toContainText('For Salaryman');
    expect((await calls(page, 'propose_badge'))[0].badge_id).toBe('boomcat-editor:salaryman');
});

test('a refused proposal says why and keeps what was typed', async ({ page }) => {
    await openSora(page, { refuse: { propose_badge: { code: '22023', message: 'A vote on this badge is already open for them.' } } });
    await pane(page).getByRole('button', { name: 'PROPOSE A BADGE' }).click();
    await pane(page).getByRole('radio', { name: /GOAT/ }).check();
    await pane(page).getByLabel('Reason').fill('A long reason');
    await pane(page).getByRole('button', { name: 'OPEN VOTE' }).click();
    await expect(page.locator('#admin-alert-msg')).toHaveText('A vote on this badge is already open for them.');
    await expect(pane(page).getByLabel('Reason')).toHaveValue('A long reason');
});

test('votes move the score, can be taken back, and the second support gives the badge', async ({ page }) => {
    const errors = await openSora(page, { votes: [vote()] });
    const box = pane(page).locator('.badge-vote');
    await box.getByRole('button', { name: 'OPPOSE' }).click();
    await expect(box).toContainText('Net Approval Score: 0');
    await box.getByRole('button', { name: 'REMOVE OPPOSE' }).click();
    await expect(box).toContainText('Net Approval Score: +1');
    // A Reviewer waits for the score.
    await expect(box.getByRole('button', { name: 'GIVE NOW' })).toHaveCount(0);

    await box.getByRole('button', { name: 'SUPPORT' }).click();
    await expect(box).toHaveCount(0);
    await expect(pane(page).locator('.user-pane-badges')).toContainText('GOAT');
    await expect(page.locator('#badge-vote-list')).toHaveText('No open votes.');
    await expect(page.locator('[data-queue-count="users"]')).toHaveText('');
    expect((await calls(page, 'vote_on_badge')).map(c => c.choice)).toEqual(['oppose', 'none', 'support']);
    expect(errors).toEqual([]);
});

test('a message is added to the discussion, and a deleted account is named as one', async ({ page }) => {
    await openSora(page, { votes: [vote({ chat: [{ author_id: 'u-gone', text: 'I was here.', at: JOINED }] })] });
    const log = pane(page).locator('.ticket-chat-log');
    await expect(log).toContainText('Deleted user: I was here.');
    await pane(page).getByLabel('Add to discussion').fill('Agreed.');
    await pane(page).getByLabel('Add to discussion').press('Enter');
    await expect(log).toContainText('Me: Agreed.');
});

test('nobody votes on their own badge, or proposes one for themselves', async ({ page }) => {
    await openUsers(page, { role: 'admin', votes: [vote({ user_id: ME })] });
    await page.locator('#badge-vote-list .user-card').click();
    await expect(pane(page).locator('.badge-vote')).toContainText('Cannot vote on your own badge.');
    await expect(pane(page).locator('.ticket-vote-btn')).toHaveCount(0);
    await expect(pane(page).getByRole('button', { name: 'PROPOSE A BADGE' })).toHaveCount(0);
});

test('an admin gives a badge without waiting, and can take a voted one back but not an earned one', async ({ page }) => {
    await openSora(page, { role: 'admin', votes: [vote()] });
    await pane(page).getByRole('button', { name: 'GIVE NOW' }).click();
    await confirmIt(page);
    const goat = pane(page).locator('.user-pane-badges li', { hasText: 'GOAT' });
    await expect(goat).toHaveCount(1);
    expect(await calls(page, 'close_badge_vote')).toEqual([{ vote_id: 'v1', give: true }]);

    await expect(pane(page).getByRole('button', { name: 'TAKE BACK' })).toHaveCount(1);
    await goat.getByRole('button', { name: 'TAKE BACK' }).click();
    await confirmIt(page);
    await expect(goat).toHaveCount(0);
    expect(await calls(page, 'take_back_badge')).toEqual([{ target_user_id: 'u-sora', badge_id: 'goat' }]);
});

test('a Reviewer cannot take a badge back', async ({ page }) => {
    await openSora(page, { people: PEOPLE.map(p => (p.user_id === 'u-sora' ? { ...p, badges: ['goat'] } : p)) });
    await expect(pane(page).locator('.user-pane-badges')).toContainText('GOAT');
    await expect(pane(page).getByRole('button', { name: 'TAKE BACK' })).toHaveCount(0);
});

test('the tab says how many votes are open before anyone opens it, and loads nothing until then', async ({ page }) => {
    const asked = [];
    page.on('request', r => { if (/admin-users|admin-badge-votes|user_badges/.test(r.url())) asked.push(r.url()); });
    await openOverseer(page, { votes: [vote(), vote({ id: 'v2', user_id: 'u-mango' }), vote({ id: 'v3', status: 'given' })] });
    await expect(page.locator('[data-queue-count="users"]')).toHaveText('2');
    expect(asked).toEqual([]);
});

// --- GAME UPDATES ---

test.describe('from New York', () => {
test.use({ timezoneId: 'America/New_York' });
test('an admin adds a game update in their own time and removes one; a Reviewer has no such list', async ({ page }) => {
    const errors = await openUsers(page, { role: 'admin', updates: [{ id: 'g1', version: 'V1.80', released_at: '2026-11-01T12:00:00Z' }] });
    const list = page.locator('#game-update-list');
    await expect(list).toContainText('V1.80');
    await page.getByLabel('Version').fill(' V1.85 ');
    await page.getByLabel('Came out (your time)').fill('2026-12-12T22:30');
    await page.locator('#game-update-add').click();
    await expect(list).toContainText('V1.85');
    const [sent] = await calls(page, 'add_game_update');
    expect(sent).toEqual({ update_version: 'V1.85', update_released_at: '2026-12-13T03:30:00.000Z' });
    await expect(page.getByLabel('Version'), 'ready for the next').toHaveValue('');

    await list.locator('.game-update', { hasText: 'V1.80' }).getByRole('button', { name: 'REMOVE' }).click();
    await expect(page.locator('#admin-confirm-modal')).toContainText('loses the badge');
    await confirmIt(page);
    await expect(list).not.toContainText('V1.80');
    expect(await calls(page, 'remove_game_update')).toEqual([{ update_id: 'g1' }]);
    expect(errors).toEqual([]);

    const reviewer = await page.context().newPage();
    await openUsers(reviewer);
    await expect(reviewer.locator('#game-updates')).toBeHidden();
});
});

// --- THEIR USER PAGE ---

const userPageBox = page => pane(page).locator('.user-pane-box', { has: page.locator('h4', { hasText: 'USER PAGE' }) });
const SORA_PAGE = { desc: { tabs: [{ tabId: 'user-page', tabLabel: 'User page', sections: [] }] }, held: [], refused: [], updated_at: '2026-12-30T10:00:00Z' };

test('a card says when their User page was saved, links it, and takes it down with a reason for the log', async ({ page }) => {
    const people = PEOPLE.map(p => (p.user_id === 'u-sora' ? { ...p, handle: 'sora' } : p));
    const errors = await openSora(page, { people, userPages: { 'u-sora': SORA_PAGE } });
    const box = userPageBox(page);
    await expect(box).toContainText(`Saved ${new Date(SORA_PAGE.updated_at).toLocaleString()}.`);
    await expect(box.getByRole('link', { name: 'OPEN' })).toHaveAttribute('href', '/u/sora');
    expect(await calls(page, 'user_page')).toEqual([{ p_user_id: 'u-sora' }]);

    // Asked first; cancelled, nothing is taken down.
    await box.getByRole('button', { name: 'TAKE DOWN' }).click();
    const prompt = page.locator('#admin-prompt-modal');
    await expect(prompt.locator('h3')).toHaveText('TAKE DOWN USER PAGE');
    await expect(page.locator('#admin-prompt-msg')).toHaveText('Take down sora\'s User page? Say why, for the log.');
    await page.locator('#btn-admin-prompt-cancel').click();
    await expect(prompt).toBeHidden();
    expect(await calls(page, 'clear_user_page')).toEqual([]);

    await box.getByRole('button', { name: 'TAKE DOWN' }).click();
    await page.locator('#admin-prompt-input').fill('Rude words');
    await page.locator('#btn-admin-prompt-ok').click();
    await expect.poll(() => calls(page, 'clear_user_page')).toEqual([{ target_user_id: 'u-sora', reason: 'Rude words' }]);
    await expect(userPageBox(page)).toHaveText(/USER PAGE\s*None\./);
    await expect(userPageBox(page).getByRole('button', { name: 'TAKE DOWN' })).toHaveCount(0);
    expect(errors).toEqual([]);
});

test('someone with no User page, or no username, has nothing to open or take down', async ({ page }) => {
    let errors = await openSora(page);
    await expect(userPageBox(page)).toHaveText(/USER PAGE\s*None\./);
    await expect(userPageBox(page).locator('button, a')).toHaveCount(0);
    expect(errors).toEqual([]);

    errors = await openSora(page, { userPages: { 'u-sora': SORA_PAGE } });
    await expect(userPageBox(page).getByRole('button', { name: 'TAKE DOWN' })).toBeVisible();
    await expect(userPageBox(page).getByRole('link', { name: 'OPEN' })).toHaveCount(0);
    expect(errors).toEqual([]);
});
