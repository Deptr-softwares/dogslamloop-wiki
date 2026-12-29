// The Forum page (v1.0 batch 2). Spec: V1.0-DEVLOG.md, "SPEC 2026-10-04:
// batch 2, the Forum".
//
// CAN: the list (rows, categories, the Discord chip, text never markup), the
// category filter, NEW POST for who may and the prompt for who may not, what a
// new post sends to create_forum_post, one post's page (its header, its
// conversation read oldest first with the reply box last), a removed post, and
// whole-post moderation; and the link on the Main Dashboard.
//
// CANNOT: forum_threads itself, its RLS, create_forum_post's rules or
// moderate_forum_thread's guard. 20261004000002_forum.sql is probed on the
// preview branch; tests/discord-relay-*.spec.js cover the Discord side.
const { test, expect } = require('@playwright/test');
const { expectKeptEnglish } = require('./helpers/translate-marks');
const { pickOption } = require('./helpers/site-dropdown');
const { fakeThreadRead } = require('./helpers/discussion-thread');

const ME = '11111111-1111-4111-8111-111111111111';
const SESSION = { user: { id: ME, email: 'me@site.test' }, access_token: 't' };
const T1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const T2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const T3 = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

const thread = (over = {}) => ({
    id: T1, title: 'Best Boomcat combo?', tag: 'Question', source: 'site', author_name: 'Kai',
    discord_author_handle: null, status: 'visible', created_at: '2026-10-04T10:00:00Z',
    last_post_at: '2026-10-04T11:00:00Z', post_count: 3, ...over,
});
const message = (over = {}) => ({
    id: 'm1', page_id: `forum:${T1}`, parent_id: null, author_id: 'x', author_name: 'Kai', body: 'opening',
    images: [], source: 'site', discord_author_id: null, discord_author_handle: null, edited_at: null,
    status: 'visible', created_at: '2026-10-04T10:00:00Z', removed_at: null, removed_by: null, ...over,
});

async function openForum(page, { path = '/forum.html', threads = [], messages = [], session = null, roleRow = null, createResult = null, titleEdits = [], rpcErrors = {} } = {}) {
    await fakeThreadRead(page);
    await page.addInitScript(({ threads, messages, session, roleRow, createResult, titleEdits, rpcErrors }) => {
        window.__queries = [];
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
                    client.auth.getSession = async () => ({ data: { session } });
                    client.auth.onAuthStateChange = () => ({ data: { subscription: { unsubscribe() {} } } });
                    client.rpc = async (name, params) => {
                        window.__rpcCalls.push({ name, params });
                        // Kept across a reload: moderating a post reloads the page.
                        const kept = JSON.parse(sessionStorage.getItem('__rpcCalls') || '[]');
                        kept.push({ name, params });
                        sessionStorage.setItem('__rpcCalls', JSON.stringify(kept));
                        if (rpcErrors[name]) return { data: null, error: rpcErrors[name] };
                        if (name === 'create_forum_post') return createResult || { data: null, error: { message: 'no' } };
                        if (name === 'get_discussion_thread') return { data: window.__discussionThread(messages, params), error: null };
                        if (name === 'get_public_profiles') return { data: [], error: null };
                        return { data: 'ok', error: null };
                    };
                    const table = (name, rows) => {
                        const q = { table: name, eq: {}, in: {}, is: {}, order: [], single: false, head: false };
                        window.__queries.push(q);
                        const run = () => {
                            let out = rows.filter(r => Object.entries(q.eq).every(([k, v]) => r[k] === v)
                                && Object.entries(q.in).every(([k, v]) => v.includes(r[k]))
                                && Object.entries(q.is).every(([k, v]) => r[k] === v));
                            const [first] = q.order;
                            if (first) out = [...out].sort((a, b) => (a[first.col] < b[first.col] ? -1 : a[first.col] > b[first.col] ? 1 : 0) * (first.asc ? 1 : -1));
                            return out;
                        };
                        const chain = {
                            select(_c, o) { if (o && o.head) q.head = true; return chain; },
                            eq(c, v) { q.eq[c] = v; return chain; },
                            in(c, v) { if (c === 'parent_id') { q.parents = v; } else { q.in[c] = v; } return chain; },
                            is(c, v) { q.is[c] = v; return chain; },
                            order(col, o) { q.order.push({ col, asc: !!(o && o.ascending) }); return chain; },
                            range() { return chain; },
                            maybeSingle: async () => { q.single = true; return { data: run()[0] || null, error: null }; },
                            // A message sent joins the conversation, as the trigger would make it.
                            insert: async (list) => {
                                list.forEach((row, i) => rows.push({ id: `sent-${rows.length + i}`, author_id: session && session.user.id, author_name: 'Me', status: 'visible', images: [], source: 'site', created_at: new Date().toISOString(), ...row }));
                                return { data: null, error: null };
                            },
                            then(resolve) {
                                if (q.head) return resolve({ data: null, count: run().length, error: null });
                                let out = run();
                                if (q.parents) out = rows.filter(r => q.parents.includes(r.parent_id));
                                return resolve({ data: out, error: null });
                            },
                        };
                        return chain;
                    };
                    client.from = (name) => {
                        if (name === 'forum_threads') return table(name, threads);
                        if (name === 'page_discussions') return table(name, messages);
                        if (name === 'forum_thread_edits') return table(name, titleEdits);
                        if (name === 'user_roles') {
                            return { select() { return this; }, eq() { return this; }, maybeSingle: async () => ({ data: roleRow, error: null }) };
                        }
                        const inert = new Proxy({}, { get(_t, prop) {
                            if (prop === 'then') return (resolve) => resolve({ data: [], error: null });
                            if (prop === 'single' || prop === 'maybeSingle') return async () => ({ data: null, error: null });
                            return () => inert;
                        } });
                        return inert;
                    };
                    return client;
                };
            },
        });
    }, { threads, messages, session, roleRow, createResult, titleEdits, rpcErrors });
    await page.goto(path, { waitUntil: 'networkidle' });
}

test('the list shows each post with its category, starter, replies and activity, as text', async ({ page }) => {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await openForum(page, { threads: [
        thread(),
        thread({ id: T2, title: '<img src=x onerror="window.__xss=1">', tag: 'Art', source: 'discord', author_name: 'Mo', discord_author_handle: 'mo', post_count: 2, last_post_at: '2026-10-04T12:00:00Z' }),
        thread({ id: T3, status: 'removed', title: '', post_count: 1 }),
    ] });

    const rows = page.locator('.forum-row');
    await expect(rows).toHaveCount(2);
    // Most recently active first.
    await expect(rows.nth(0)).toHaveAttribute('href', `forum.html?post=${T2}`);
    await expect(rows.nth(0).locator('.forum-row-title')).toHaveText('<img src=x onerror="window.__xss=1">');
    await expect(rows.nth(0).locator('.discussion-discord')).toHaveText('DISCORD');
    await expect(rows.nth(0).locator('.discussion-handle')).toHaveText('@mo');
    await expect(rows.nth(0).locator('.forum-row-count')).toHaveText('1 reply');
    await expect(rows.nth(1).locator('.forum-tag')).toHaveText('Question');
    await expect(rows.nth(1).locator('.forum-row-count')).toHaveText('2 replies');
    await expect(page.locator('.forum-row img')).toHaveCount(0);
    expect(await page.evaluate(() => window.__xss)).toBeUndefined();
    // Who started each post stays in English for a translator, and its title does not.
    await expectKeptEnglish(page, { selectors: ['.forum-author'] });
    await expect(rows.nth(0).locator('.forum-row-title')).not.toHaveAttribute('translate', 'no');
    expect(errors).toEqual([]);
});

test('a category shows only its posts, and All shows them all again', async ({ page }) => {
    await openForum(page, { threads: [thread(), thread({ id: T2, title: 'My art', tag: 'Art' })] });
    await expect(page.locator('.forum-row')).toHaveCount(2);
    await expect(page.locator('.forum-filter')).toHaveText(['All', 'Question', 'Guide', 'Discussion', 'Art', 'Game Update', 'Promotion', 'Style']);

    await page.locator('.forum-filter', { hasText: 'Art' }).click();
    await expect(page.locator('.forum-row')).toHaveCount(1);
    await expect(page.locator('.forum-row-title')).toHaveText('My art');
    await expect(page.locator('.forum-filter[aria-pressed="true"]')).toHaveText('Art');
    const last = await page.evaluate(() => window.__queries.filter(q => q.table === 'forum_threads').at(-1));
    expect(last.eq).toEqual({ tag: 'Art' });

    await page.locator('.forum-filter', { hasText: 'All' }).click();
    await expect(page.locator('.forum-row')).toHaveCount(2);
});

// Owner's list for the Halloween update: "Color code the Forum category
// buttons". Each category has its own colour, worn by its filter button and by
// every post's tag (picked from mockups, 2026-10-23); the one on show is filled
// with it. Compared with each other rather than against hex values, so the
// palette can change without this file.
test('each category has its own colour, on its filter button and on its posts\' tags', async ({ page }) => {
    const TAGS = ['Question', 'Guide', 'Discussion', 'Art', 'Game Update', 'Promotion', 'Style'];
    await openForum(page, { threads: TAGS.map((tag, i) => thread({
        id: `${String(i + 1).repeat(8)}-aaaa-4aaa-8aaa-aaaaaaaaaaaa`, title: `Zzq ${tag}`, tag,
        last_post_at: `2026-10-0${i + 1}T10:00:00Z`,
    })) });
    await expect(page.locator('.forum-row')).toHaveCount(TAGS.length);

    const read = () => page.evaluate(() => {
        const buttons = Object.fromEntries([...document.querySelectorAll('.forum-filter')].map(b => {
            const s = getComputedStyle(b);
            return [b.textContent, { text: s.color, edge: s.borderTopColor, filled: s.backgroundSize.includes('100% 100%') }];
        }));
        const tags = Object.fromEntries([...document.querySelectorAll('.forum-row .forum-tag')].map(t => {
            const s = getComputedStyle(t);
            return [t.textContent, { text: s.color, edge: s.borderTopColor }];
        }));
        return { buttons, tags };
    });

    const { buttons, tags } = await read();
    const edges = TAGS.map(t => buttons[t].edge);
    expect(new Set(edges).size, 'a colour of its own for each category').toBe(TAGS.length);
    expect(edges, 'none of them the plain gray of All').not.toContain(buttons.All.edge);
    for (const t of TAGS) {
        expect(buttons[t].text, `${t}: the button's text is its colour`).toBe(buttons[t].edge);
        expect(tags[t], `${t}: a post's tag wears the button's colour`).toEqual({ text: buttons[t].edge, edge: buttons[t].edge });
    }
    expect(buttons.All.filled, 'All is on show, so All is filled').toBe(true);
    expect(buttons.Art.filled).toBe(false);

    await page.locator('.forum-filter', { hasText: 'Art' }).click();
    await page.mouse.move(0, 0);
    await expect.poll(async () => (await read()).buttons.Art.filled).toBe(true);
    const after = (await read()).buttons;
    expect(after.All.filled).toBe(false);
    expect(after.Art.text, 'dark text on the filled button').toBe('rgb(0, 0, 0)');
});

// The category buttons cast a hard shadow (3px, 4px while hovered) and the
// list began right under them, so the shadow lay on top of the first post.
test("the category buttons' shadow ends above the first post, hovered or not", async ({ page }) => {
    await openForum(page, { threads: [thread()] });
    await expect(page.locator('.forum-row')).toHaveCount(1);

    // Room left between each button's shadow and the post; the shadow's
    // offset is read from the page, so this follows the button's style.
    const room = () => page.evaluate(() => {
        const post = document.querySelector('.forum-row').getBoundingClientRect().top;
        return Math.min(...[...document.querySelectorAll('.forum-filter')].map(b => {
            const offset = getComputedStyle(b).boxShadow.match(/(-?[\d.]+)px\s+(-?[\d.]+)px/);
            return post - (b.getBoundingClientRect().bottom + (offset ? parseFloat(offset[2]) : 0));
        }));
    });

    expect(await room()).toBeGreaterThan(0);
    // Hovered: once the shadow has finished growing to 4px (it animates, and
    // under load a read can land halfway), measure again.
    const hovered = page.locator('.forum-filter').nth(1);
    await hovered.hover();
    await expect.poll(() => hovered.evaluate(b => getComputedStyle(b).boxShadow)).toMatch(/ 4px 0px/);
    expect(await room()).toBeGreaterThan(0);
});

test('signed out, NEW POST asks to sign in; banned, it says the account cannot post', async ({ page }) => {
    await openForum(page);
    await page.locator('.forum-new-btn').click();
    await expect(page.locator('.forum-new-panel .discussion-signin')).toContainText('Sign in');
    await expect(page.locator('.forum-new-panel form')).toHaveCount(0);

    const banned = await page.context().newPage();
    await openForum(banned, { session: SESSION, roleRow: { role: 'viewer' } });
    await banned.locator('.forum-new-btn').click();
    await expect(banned.locator('.forum-new-panel')).toContainText('can read discussions but not post in them');
    await expect(banned.locator('.forum-new-panel form')).toHaveCount(0);
});

test('a new post sends its title, category and opening message, then opens the post', async ({ page }) => {
    await openForum(page, {
        session: SESSION, roleRow: null,
        threads: [thread({ id: T3, title: 'Brand new', post_count: 1 })],
        messages: [message({ page_id: `forum:${T3}`, body: 'first words' })],
        createResult: { data: T3, error: null },
    });
    await page.locator('.forum-new-btn').click();
    const panel = page.locator('.forum-new-panel');
    await expect(panel.locator('.forum-title-input')).toBeFocused();

    // Nothing is sent without a title and a category.
    await panel.locator('.discussion-textarea').fill('first words');
    await panel.locator('.discussion-submit').click();
    await expect(panel.locator('.discussion-composer-status')).toHaveText('Give the post a title.');
    await panel.locator('.forum-title-input').fill('  Brand new  ');
    await panel.locator('.discussion-submit').click();
    await expect(panel.locator('.discussion-composer-status')).toHaveText('Pick a category.');
    expect(await page.evaluate(() => window.__rpcCalls.filter(c => c.name === 'create_forum_post').length)).toBe(0);

    await pickOption(panel.locator('.forum-tag-select'), 'Guide');
    await panel.locator('.discussion-submit').click();
    // Made, so the browser goes to the new post. What was sent is the next
    // test's: this page's record of it went with the navigation.
    await page.waitForURL(`**/forum.html?post=${T3}`);
    await expect(page.locator('.forum-post-title')).toHaveText('Brand new');
});

test('what a new post sends to create_forum_post', async ({ page }) => {
    await openForum(page, { session: SESSION, createResult: { data: null, error: { message: 'Slow down - you can start a new post once every 2 minutes.' } } });
    await page.locator('.forum-new-btn').click();
    const panel = page.locator('.forum-new-panel');
    await panel.locator('.forum-title-input').fill('  Brand new  ');
    await pickOption(panel.locator('.forum-tag-select'), 'Game Update');
    await panel.locator('.discussion-textarea').fill('first words');
    await panel.locator('.discussion-submit').click();

    // Refused here, so the page stays and the reason is shown as written.
    await expect(panel.locator('.discussion-composer-status')).toHaveText('Slow down - you can start a new post once every 2 minutes.');
    const calls = await page.evaluate(() => window.__rpcCalls.filter(c => c.name === 'create_forum_post'));
    expect(calls).toEqual([{ name: 'create_forum_post', params: { p_title: 'Brand new', p_tag: 'Game Update', p_body: 'first words', p_images: [] } }]);
    await expect(panel.locator('.discussion-textarea')).toHaveValue('first words');
});

// v1.0 batch 4, D1. The thread's own box is tests/discussion-rules-link.spec.js's.
test('the new-post form links the Rules page once it exists', async ({ page }) => {
    const real = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'data', 'navigation.json'), 'utf8'));
    // The owner's own page is taken out, so moving or renaming it can never
    // turn this red.
    const nav = Object.fromEntries(Object.entries(real).map(([category, pages]) =>
        [category, pages.filter(p => !(p.cms_config && p.cms_config.pageId === 'forum_rules'))]));
    nav['Site Info'] = [...nav['Site Info'], {
        id: 'Forum-Rules', name: 'Forum Rules', url: 'systems/forum-rules/index.html',
        cms_config: { pageType: 'system', pageId: 'forum_rules', editRole: 'locked' },
    }];
    await page.route('**/data/navigation.json**', route => route.fulfill({ json: nav }));
    await openForum(page, { session: SESSION });
    await page.locator('.forum-new-btn').click();
    const link = page.locator('.forum-new-panel .discussion-rules-link');
    await expect(link).toBeVisible();
    expect(new URL(await link.evaluate(a => a.href)).pathname).toBe('/systems/forum-rules/index.html');
    await expect(link).toHaveAttribute('target', '_blank');
});

test('a post page reads oldest first, with the reply box after the conversation', async ({ page }) => {
    await openForum(page, {
        path: `/forum.html?post=${T1}`,
        session: SESSION,
        threads: [thread()],
        messages: [
            // Someone else, so the two stay two cards: one person within 7
            // minutes would stack (tests/discussion-stacks.spec.js).
            message({ id: 'm2', author_id: 'y', author_name: 'Mo', body: 'second', created_at: '2026-10-04T10:05:00Z' }),
            message({ id: 'm1', body: 'opening', created_at: '2026-10-04T10:00:00Z' }),
            message({ id: 'r1', parent_id: 'm1', body: 'a reply', created_at: '2026-10-04T10:01:00Z' }),
            message({ id: 'other', page_id: 'boomcat', body: 'not this thread' }),
        ],
    });
    await expect(page.locator('.forum-post-title')).toHaveText('Best Boomcat combo?');
    await expect(page).toHaveTitle('Best Boomcat combo? | Forum | Dogslamloop Wiki');
    await expect(page.locator('.forum-post-meta .forum-tag')).toHaveText('Question');
    await expect(page.locator('#forum-back')).toHaveAttribute('href', 'forum.html');

    const bodies = page.locator('.discussion-list > .discussion-post > .discussion-body');
    await expect(bodies).toHaveText(['opening', 'second']);
    await expect(page.locator('#post-m1 .discussion-replies .discussion-body')).toHaveText('a reply');

    const order = await page.evaluate(() => {
        const root = document.getElementById('discussion-section');
        const kids = [...root.children].map(c => c.className.split(' ')[0]);
        return kids;
    });
    expect(order.indexOf('discussion-list')).toBeLessThan(order.indexOf('discussion-composer'));
    await expect(page.locator('.discussion-composer .discussion-textarea')).toHaveAttribute('placeholder', 'Write a message…');

    const read = await page.evaluate(() => window.__threadReads[0]);
    expect(read.p_page_id).toBe(`forum:${T1}`);
    expect(read.p_oldest_first).toBe(true);
});

// The page it lands on is worked out from the count: asking for a page far past the
// end, as the thread once did, was refused by the database and drew "Could not load
// the discussion" after every new message.
test('a new message in a long conversation turns to the last page, where it lands', async ({ page }) => {
    const messages = Array.from({ length: 230 }, (_, i) => message({
        id: `m${String(i).padStart(3, '0')}`, author_id: i % 2 ? 'x' : 'y', body: `message ${i}`,
        created_at: new Date(Date.UTC(2026, 9, 4, 10, i)).toISOString(),
    }));
    await openForum(page, { path: `/forum.html?post=${T1}`, session: SESSION, threads: [thread()], messages });
    await expect(page.locator('.discussion-page-label').first()).toHaveText('Page 1 of 3');

    const box = page.locator('#discussion-section > .discussion-composer');
    await box.locator('.discussion-textarea').fill('the newest message');
    await box.locator('.discussion-submit').click();
    await expect(page.locator('.discussion-page-label').first()).toHaveText('Page 3 of 3');
    await expect(page.locator('.discussion-list')).toContainText('the newest message');
    await expect(page.locator('.discussion-error')).toHaveCount(0);
});

test('a removed post shows what happened and no conversation', async ({ page }) => {
    await openForum(page, { path: `/forum.html?post=${T1}`, threads: [thread({ status: 'removed', title: '' })], messages: [message()] });
    await expect(page.locator('.forum-post-title')).toHaveText('[removed by a moderator]');
    await expect(page.locator('#discussion-section')).toBeHidden();
    expect(await page.evaluate(() => window.__queries.some(q => q.table === 'page_discussions'))).toBe(false);
    expect(await page.evaluate(() => window.__threadReads.length)).toBe(0);

    const gone = await page.context().newPage();
    await openForum(gone, { path: `/forum.html?post=${T1}`, threads: [thread({ status: 'removed_on_discord', title: '' })] });
    await expect(gone.locator('.forum-post-title')).toHaveText('[removed on Discord]');
});

test('an address that is not a post says so', async ({ page }) => {
    await openForum(page, { path: '/forum.html?post=not-a-uuid', threads: [thread()] });
    await expect(page.locator('.forum-empty')).toHaveText('That post could not be found.');
    expect(await page.evaluate(() => window.__queries.some(q => q.table === 'forum_threads'))).toBe(false);
});

test('a moderator can hide a whole post, with a reason; nobody else sees the controls', async ({ page }) => {
    await openForum(page, { path: `/forum.html?post=${T1}`, session: SESSION, roleRow: { role: 'reviewer', can_moderate: true }, threads: [thread()], messages: [message()] });
    const mod = page.locator('.forum-mod');
    await expect(mod.locator('button')).toHaveText(['HIDE', 'REMOVE']);
    // Closed until an action is picked. `.forum-mod-form` sets display: flex,
    // which beats the browser's own [hidden] rule unless the sheet restates it.
    await expect(page.locator('.forum-mod-form')).toBeHidden();
    await mod.locator('button', { hasText: 'HIDE' }).click();
    await expect(page.locator('.forum-mod-form')).toBeVisible();
    await page.locator('.forum-mod-form .editor-input').fill('spam');
    await page.locator('.forum-mod-form button[type="submit"]').click();
    await expect.poll(() => page.evaluate(() => JSON.parse(sessionStorage.getItem('__rpcCalls') || '[]')
        .find(c => c.name === 'moderate_forum_thread'))).toEqual({
        name: 'moderate_forum_thread', params: { p_thread_id: T1, p_action: 'hide', p_reason: 'spam' },
    });

    const reader = await page.context().newPage();
    await openForum(reader, { path: `/forum.html?post=${T1}`, session: SESSION, roleRow: null, threads: [thread()], messages: [message()] });
    await expect(reader.locator('.forum-post-title')).toBeVisible();
    await expect(reader.locator('.forum-mod')).toHaveCount(0);
});

// Strikes (the Terms' Moderation section): hiding or removing a whole post carries the
// same unticked tick as a reply, and the strike goes after the moderation.
const kept = (page) => page.evaluate(() => JSON.parse(sessionStorage.getItem('__rpcCalls') || '[]')
    .filter(c => ['moderate_forum_thread', 'give_strike'].includes(c.name)));

test('hiding or removing a whole post counts as a strike when ticked; RESTORE has no tick', async ({ page }) => {
    const moderator = { role: 'admin', can_moderate: false };
    await openForum(page, { path: `/forum.html?post=${T1}`, session: SESSION, roleRow: moderator, threads: [thread({ author_id: 'u-starter' })], messages: [message()] });
    await page.locator('.forum-mod button', { hasText: 'REMOVE' }).click();
    const tick = page.locator('.forum-mod-form .strike-tick');
    await expect(tick).toBeVisible();
    await expect(tick).toContainText('Counts as a strike');
    await expect(tick.locator('input')).not.toBeChecked();
    await page.locator('.forum-mod-form .editor-input').fill('spam');
    await tick.locator('input').check();
    await page.locator('.forum-mod-form button[type="submit"]').click();
    await expect.poll(() => kept(page)).toEqual([
        { name: 'moderate_forum_thread', params: { p_thread_id: T1, p_action: 'remove', p_reason: 'spam' } },
        { name: 'give_strike', params: { p_kind: 'forum_post', p_target_id: T1, p_reason: 'spam' } },
    ]);

    const hidden = await page.context().newPage();
    await openForum(hidden, { path: `/forum.html?post=${T1}`, session: SESSION, roleRow: moderator, threads: [thread({ author_id: 'u-starter', status: 'hidden' })], messages: [message()] });
    await hidden.evaluate(() => sessionStorage.removeItem('__rpcCalls'));
    await hidden.locator('.forum-mod button', { hasText: 'RESTORE' }).click();
    await expect(hidden.locator('.forum-mod-form .strike-tick')).toBeHidden();
    await hidden.locator('.forum-mod button', { hasText: 'REMOVE' }).click();
    await expect(hidden.locator('.forum-mod-form .strike-tick')).toBeVisible();
    await hidden.locator('.forum-mod-form .editor-input').fill('off topic');
    await hidden.locator('.forum-mod-form button[type="submit"]').click();
    await expect.poll(() => kept(hidden)).toEqual([
        { name: 'moderate_forum_thread', params: { p_thread_id: T1, p_action: 'remove', p_reason: 'off topic' } },
    ]);
});

test('a post started on Discord, or your own, has no strike tick', async ({ page }) => {
    const moderator = { role: 'admin', can_moderate: false };
    for (const over of [{ source: 'discord', author_id: null, discord_author_handle: 'kai' }, { author_id: ME }]) {
        const tab = await page.context().newPage();
        await openForum(tab, { path: `/forum.html?post=${T1}`, session: SESSION, roleRow: moderator, threads: [thread(over)], messages: [message()] });
        await tab.locator('.forum-mod button', { hasText: 'HIDE' }).click();
        await expect(tab.locator('.forum-mod-form')).toBeVisible();
        await expect(tab.locator('.forum-mod-form .strike-tick'), JSON.stringify(over)).toHaveCount(0);
        await tab.close();
    }
});

test('a strike that fails after a whole post is hidden says so, and CONFIRM stays off', async ({ page }) => {
    await openForum(page, {
        path: `/forum.html?post=${T1}`, session: SESSION, roleRow: { role: 'admin', can_moderate: false },
        threads: [thread({ author_id: 'u-starter' })], messages: [message()],
        rpcErrors: { give_strike: { message: 'That already counts as a strike.' } },
    });
    await page.locator('.forum-mod button', { hasText: 'HIDE' }).click();
    await page.locator('.forum-mod-form .editor-input').fill('spam');
    await page.locator('.forum-mod-form .strike-tick input').check();
    await page.locator('.forum-mod-form button[type="submit"]').click();
    await expect(page.locator('.forum-mod-status')).toHaveText('The post was hidden, but the strike was not given: That already counts as a strike.');
    await expect(page.locator('.forum-mod-form button[type="submit"]')).toBeDisabled();
});

test('the Main Dashboard links to the Forum under Sitewide, above the contents', async ({ page }) => {
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    const links = await page.evaluate(() => {
        const side = document.querySelector('.local-sidebar-right');
        const kids = [...side.children];
        const forum = side.querySelector('a[href="forum.html"]');
        const sitewide = kids.find(k => k.textContent.trim() === 'Sitewide');
        const contents = kids.find(k => k.textContent.trim() === 'On this page');
        return { text: forum && forum.textContent.trim(), after: kids.indexOf(forum) > kids.indexOf(sitewide), before: kids.indexOf(forum) < kids.indexOf(contents) };
    });
    expect(links).toEqual({ text: '→ Forum', after: true, before: true });
});

test('on a phone, a long title never pushes the page sideways', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await openForum(page, { threads: [thread({ title: 'A'.repeat(100), author_name: 'B'.repeat(60) })] });
    await expect(page.locator('.forum-row')).toHaveCount(1);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
});

// --- EDITING A POST'S TITLE AND CATEGORY (batch 3) ---

test('the person who started a post can rename it and change its category', async ({ page }) => {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await openForum(page, { path: `/forum.html?post=${T1}`, session: SESSION, threads: [thread({ author_id: ME })], messages: [message()] });

    const open = page.locator('.forum-edit-btn');
    const form = page.locator('.forum-edit-form');
    await expect(open).toBeVisible();
    await expect(form).toBeHidden();
    await open.click();
    // .btn-sys sets display, so this is the [hidden] rule doing its job.
    await expect(open).toBeHidden();
    await expect(form).toBeVisible();
    await expect(form.locator('.forum-title-input')).toHaveValue('Best Boomcat combo?');
    await expect(form.locator('.forum-tag-select')).toHaveValue('Question');

    await form.locator('.forum-title-input').fill('Best Boomcat route?');
    await pickOption(form.locator('.forum-tag-select'), 'Guide');
    await form.locator('button[type="submit"]').click();
    await expect.poll(() => page.evaluate(() => JSON.parse(sessionStorage.getItem('__rpcCalls') || '[]')
        .find(c => c.name === 'edit_my_forum_post'))).toEqual({
        name: 'edit_my_forum_post', params: { p_thread_id: T1, p_title: 'Best Boomcat route?', p_tag: 'Guide' },
    });
    expect(errors).toEqual([]);
});

test('EDIT is offered to nobody but the person who started the post, and not to them once banned', async ({ page }) => {
    const cases = [
        { threads: [thread({ author_id: 'someone-else' })], session: SESSION },
        { threads: [thread({ author_id: null, source: 'discord', discord_author_handle: 'mo' })], session: SESSION },
        { threads: [thread({ author_id: ME })], session: SESSION, roleRow: { role: 'viewer' } },
        { threads: [thread({ author_id: ME })], session: null },
    ];
    for (const c of cases) {
        const p = await page.context().newPage();
        await openForum(p, { path: `/forum.html?post=${T1}`, messages: [message()], ...c });
        await expect(p.locator('.forum-post-title')).toBeVisible();
        await expect(p.locator('.forum-edit-btn')).toHaveCount(0);
        await p.close();
    }
});

test('a moderator can see what a post was called before; a reader cannot', async ({ page }) => {
    const titleEdits = [
        { thread_id: T1, title: '<img src=x onerror="window.__xss=1">', tag: 'Discussion', edited_at: '2026-10-04T10:30:00Z', edited_by: ME },
        { thread_id: T1, title: 'First title', tag: 'Question', edited_at: '2026-10-04T10:10:00Z', edited_by: null },
    ];
    await openForum(page, { path: `/forum.html?post=${T1}`, session: SESSION, roleRow: { role: 'reviewer', can_moderate: true }, threads: [thread()], messages: [message()], titleEdits });
    const btn = page.locator('.forum-post-meta .discussion-edited-open');
    await expect(btn).toHaveText('title edited');
    const box = page.locator('.forum-post-header .discussion-edits');
    await expect(box).toBeHidden();
    await btn.click();
    await expect(box.locator('.discussion-edits-body')).toHaveText(['[Discussion] <img src=x onerror="window.__xss=1">', '[Question] First title']);
    await expect(box.locator('.discussion-edits-when').nth(1)).toContainText('changed on Discord');
    await expect(box.locator('img')).toHaveCount(0);
    expect(await page.evaluate(() => window.__xss)).toBeUndefined();

    const reader = await page.context().newPage();
    await openForum(reader, { path: `/forum.html?post=${T1}`, session: SESSION, threads: [thread()], messages: [message()], titleEdits });
    await expect(reader.locator('.forum-post-title')).toBeVisible();
    await expect(reader.locator('.discussion-edited-open')).toHaveCount(0);
});

// --- YouTube links in a post ---

// Everything bound for YouTube, answered here and recorded, so a test can say what asked.
async function watchYouTube(page) {
    const asked = [];
    await page.route(/^https:\/\/([\w-]+\.)?(youtube(-nocookie)?\.com|youtu\.be|ytimg\.com|googlevideo\.com)\//, r => {
        asked.push(r.request().url());
        return r.fulfill({ status: 200, contentType: 'text/html', body: '<!DOCTYPE html><title>player</title>' });
    });
    return asked;
}

test('a YouTube link in a post plays in the site\'s pop-up, and nothing asks YouTube before the press', async ({ page }) => {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const asked = await watchYouTube(page);
    await openForum(page, { path: `/forum.html?post=${T1}`, threads: [thread()], messages: [message({ body: 'my combo https://youtu.be/dQw4w9WgXcQ?t=12 try it' })] });
    const play = page.locator('#post-m1 .discussion-video');
    await expect(play).toHaveText('PLAY VIDEO');
    // The link stays in the words, to copy.
    await expect(page.locator('#post-m1 .discussion-body')).toHaveText('my combo https://youtu.be/dQw4w9WgXcQ?t=12 try it');
    expect(await page.evaluate(() => typeof window.openGuideModal), 'the pop-up\'s script waits for the press').toBe('undefined');
    expect(asked).toEqual([]);

    await play.click();
    const modal = page.locator('#wiki-video-modal');
    await expect(modal.locator('iframe.wiki-guide-player')).toHaveAttribute('src', 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1');
    await expect(modal.locator('.wiki-guide-link')).toHaveAttribute('href', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    await expect.poll(() => asked.length).toBeGreaterThan(0);
    expect(asked.every(u => u.startsWith('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ')), asked.join(' ')).toBe(true);
    expect(errors).toEqual([]);
});

test('a post\'s videos are one button that steps through them, four at most, and a link with no real id gets none', async ({ page }) => {
    await watchYouTube(page);
    const ids = ['aaaaaaaaaaa', 'bbbbbbbbbbb', 'ccccccccccc', 'ddddddddddd', 'eeeeeeeeeee'];
    await openForum(page, { path: `/forum.html?post=${T1}`, threads: [thread()], messages: [
        message({ body: [`https://www.youtube.com/watch?v=${ids[0]}`, `https://youtu.be/${ids[0]}`, `https://youtube.com/shorts/${ids[1]}`, `https://m.youtube.com/watch?feature=share&v=${ids[2]}`, `https://www.youtube.com/live/${ids[3]}`, `https://youtu.be/${ids[4]}`].join('\n') }),
        message({ id: 'm2', author_id: 'y', author_name: 'Mo', created_at: '2026-10-04T10:05:00Z', body: 'https://youtube.com/watch?v=short https://notyoutube.com/watch?v=fffffffffff https://evil.example/watch?v=fffffffffff' }),
    ] });
    await expect(page.locator('#post-m1 .discussion-video')).toHaveText('PLAY 4 VIDEOS');
    await expect(page.locator('#post-m2 .discussion-body')).toBeVisible();
    await expect(page.locator('#post-m2 .discussion-video')).toHaveCount(0);

    await page.locator('#post-m1 .discussion-video').click();
    const modal = page.locator('#wiki-video-modal');
    await expect(modal.locator('.wiki-guide-count')).toHaveText('1 of 4');
    await expect(modal.locator('iframe')).toHaveAttribute('src', new RegExp(`/embed/${ids[0]}\\?`));
    for (const at of [2, 3, 4]) {
        await modal.getByRole('button', { name: 'NEXT' }).click();
        await expect(modal.locator('.wiki-guide-count')).toHaveText(`${at} of 4`);
    }
    await expect(modal.locator('iframe')).toHaveAttribute('src', new RegExp(`/embed/${ids[3]}\\?`));
});
