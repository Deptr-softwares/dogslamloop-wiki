// Handles and @mentions (mentions.js, and the handle in the profile boxes).
//
// What this file proves: a post's @handle is a link only when the post's own list
// (page_discussions.mentions, worked out by the database) names that person, and it
// opens them; a character's @name is a link to its page in its colour; the @ list in a
// post box offers the thread's people, the database's search and the characters, and
// puts the choice in; the profile box shows the handle and changes it only through
// set_my_handle.
//
// What it cannot: who a post mentions, the notices, the 30 days and the reserved
// words. Those are the database's (20261230000000), probed on a local stack and the
// PR's preview. Every Supabase call here is a mock.
//
// The character is whichever the page's own navigation lists first with a colour, read
// in the browser, so no test names one: the owner can rename or add a character on any
// day.
const { test, expect } = require('@playwright/test');
const { fakeThreadRead } = require('./helpers/discussion-thread');

const PAGE = '/characters/Honored_one/index.html';
const SESSION = { user: { id: 'u-me', email: 'reader@site.test', user_metadata: { display_name: 'Me' }, identities: [{ provider: 'email' }] }, access_token: 't' };

const post = (over = {}) => ({
    id: over.id || 'p1',
    page_id: 'honored_one',
    parent_id: null,
    author_id: 'u-mango',
    author_name: 'Mango Kun',
    body: 'hello',
    status: 'visible',
    source: 'site',
    mentions: [],
    created_at: '2026-12-30T10:00:00Z',
    ...over,
});

const PROFILES = [
    { user_id: 'u-mango', display_name: 'Mango Kun', handle: 'mango_kun', flair: 'Vessel main', standing: null, badges: [], shown_badges: null },
    { user_id: 'u-me', display_name: 'Me', handle: 'me_here', flair: null, standing: null, badges: [], shown_badges: null },
];

// The client, before any page script runs. "{CHAR}" in a post's words becomes the
// character the test reads off the page (window.__char), so the fixture never names one.
async function mockSite(page, {
    rows = [], session = null, profiles = PROFILES, found = [], myHandle = null, setHandleError = null,
} = {}) {
    await fakeThreadRead(page);
    await page.addInitScript(({ rows, session, profiles, found, myHandle, setHandleError }) => {
        window.__rpcCalls = [];
        window.__inserts = [];

        // The first character with a colour, and one of its nicknames when it has any.
        window.__pickCharacter = async () => {
            if (window.__char) return window.__char;
            const nav = await window.fetchNavigationData();
            const colors = window.CHARACTER_COLORS || {};
            const aliases = window.CHARACTER_ALIASES || {};
            const list = (nav.Characters || []).filter(c => colors[c.name]);
            const withSpace = list.find(c => c.name.includes(' ')) || list[0];
            const nicknamed = list.find(c => (aliases[c.name] || []).some(a => !a.includes(' ')));
            window.__char = {
                name: withSpace.name, url: withSpace.url, pageId: (withSpace.cms_config || {}).pageId, color: colors[withSpace.name],
                nicknamed: nicknamed ? { name: nicknamed.name, alias: aliases[nicknamed.name].find(a => !a.includes(' ')) } : null,
            };
            return window.__char;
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
                    client.auth.getSession = async () => ({ data: { session } });
                    client.auth.onAuthStateChange = () => ({ data: { subscription: { unsubscribe() {} } } });
                    client.auth.updateUser = async () => ({ data: {}, error: null });

                    client.rpc = async (name, params) => {
                        window.__rpcCalls.push({ name, params });
                        if (name === 'get_discussion_thread') {
                            const c = await window.__pickCharacter();
                            const word = c.name.split(' ')[0].toLowerCase();
                            const filled = rows.map(r => ({
                                ...r,
                                body: r.body.split('{CHAR}').join(c.name).split('{char}').join(c.name.toLowerCase()),
                                mentions: (r.mentions || []).map(m => ({ ...m, handle: m.handle === '{charword}' ? word : m.handle })),
                            }));
                            return { data: window.__discussionThread(filled, params, { profiles }), error: null };
                        }
                        if (name === 'get_public_profiles') {
                            return { data: profiles.filter(p => (params.target_user_ids || []).includes(p.user_id)), error: null };
                        }
                        if (name === 'find_handles') return { data: found, error: null };
                        if (name === 'my_handle') {
                            return myHandle && myHandle.error ? { data: null, error: myHandle.error } : { data: myHandle, error: null };
                        }
                        if (name === 'set_my_handle') {
                            return setHandleError ? { data: null, error: setHandleError } : { data: { handle: params.p_handle, next_change_at: null }, error: null };
                        }
                        return { data: null, error: null };
                    };

                    const inert = new Proxy({}, {
                        get(_t, prop) {
                            if (prop === 'then') return (resolve) => resolve({ data: [], error: null });
                            if (prop === 'single' || prop === 'maybeSingle') return async () => ({ data: null, error: null });
                            return () => inert;
                        },
                    });
                    client.from = (table) => {
                        if (table === 'page_discussions') {
                            const chain = {
                                select() { return chain; }, eq() { return chain; }, is() { return chain; },
                                in() { return chain; }, order() { return chain; }, range() { return chain; },
                                insert(payload) {
                                    window.__inserts.push(payload);
                                    return Promise.resolve({ data: payload, error: null });
                                },
                                then(resolve) { return resolve({ data: [], count: rows.length, error: null }); },
                            };
                            return chain;
                        }
                        if (table === 'user_profiles') {
                            const chain = {
                                select() { return chain; }, eq() { return chain; },
                                single: () => Promise.resolve({ data: { user_id: 'u-me', bio: null, flair: null, is_private: false }, error: null }),
                                upsert: () => Promise.resolve({ data: [], error: null }),
                                update() { return chain; },
                                then(resolve) { return resolve({ data: [], error: null }); },
                            };
                            return chain;
                        }
                        return inert;
                    };
                    return client;
                };
            },
        });
    }, { rows, session, profiles, found, myHandle, setHandleError });
}

async function openThread(page) {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(PAGE, { waitUntil: 'networkidle' });
    await page.waitForSelector('#discussion-section .discussion-title');
    return errors;
}

// ---- Drawing a post's mentions ----

test('an @handle the post lists is a button that opens that person, and nothing else is', async ({ page }) => {
    await mockSite(page, {
        rows: [post({ body: 'Hey @mango_kun and @someone_else, and mail a@mango_kun.com', mentions: [{ handle: 'mango_kun', user_id: 'u-mango' }] })],
    });
    const errors = await openThread(page);

    const body = page.locator('.discussion-body').first();
    const mention = body.locator('button.discussion-mention');
    await expect(mention).toHaveCount(1);
    await expect(mention).toHaveText('@mango_kun');
    await expect(mention).toHaveAttribute('data-mention-user', 'u-mango');
    await expect(mention).toHaveAttribute('translate', 'no');
    // The words around it, and the handle nobody listed, stay text.
    await expect(body).toHaveText('Hey @mango_kun and @someone_else, and mail a@mango_kun.com');
    // The flair pass decorates the author's name, never a mention in the words.
    await expect(page.locator('.discussion-author .discussion-flair')).toHaveText('Vessel main');
    await expect(mention.locator('*')).toHaveCount(0);

    await mention.click();
    await expect(page.locator('#public-profile-overlay')).toBeVisible();
    await expect(page.locator('#pubprofile-name')).toHaveText('Mango Kun');
    await expect(page.locator('#pubprofile-handle')).toHaveText('@mango_kun');
    await expect(page.locator('#pubprofile-handle')).toBeVisible();
    expect(errors).toEqual([]);
});

test('a handle is matched whatever its case, once per mention, and a list that names nobody draws nothing', async ({ page }) => {
    await mockSite(page, {
        rows: [
            post({ id: 'p1', body: '@Mango_Kun twice: @mango_kun', mentions: [{ handle: 'mango_kun', user_id: 'u-mango' }] }),
            post({ id: 'p2', author_id: 'u-me', author_name: 'Me', created_at: '2026-12-30T09:00:00Z', body: '@mango_kun written, not listed', mentions: [] }),
        ],
    });
    await openThread(page);
    await expect(page.locator('#post-p1 button.discussion-mention')).toHaveText(['@Mango_Kun', '@mango_kun']);
    await expect(page.locator('#post-p2 button.discussion-mention')).toHaveCount(0);
});

// A one-pixel picture for every roster icon, so the test asks which address the page
// wanted, not whether a character has its icon uploaded today.
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

test("a character's @name links to its page, in its colour, with its icon", async ({ page }) => {
    await page.route('**/medias/images/*Icon*.webp', route => route.fulfill({ contentType: 'image/png', body: PIXEL }));
    await mockSite(page, { rows: [post({ body: 'Fighting @{CHAR} today, and @{char} again', mentions: [{ handle: '{charword}', user_id: 'u-mango' }] })] });
    const errors = await openThread(page);
    const c = await page.evaluate(() => window.__char);

    const links = page.locator('.discussion-body a.discussion-mention-character');
    await expect(links).toHaveCount(2);
    await expect(links.first()).toHaveText(`@${c.name}`);
    await expect(links.nth(1)).toHaveText(`@${c.name.toLowerCase()}`);
    await expect(page.locator('.discussion-body button.discussion-mention')).toHaveCount(0);
    const href = await links.first().evaluate(a => a.href);
    expect(href).toBe(await page.evaluate(url => new URL(window.getRootPath() + url, location.href).href, c.url));
    await expect(links.first()).toHaveAttribute('translate', 'no');
    const icon = await links.first().locator('img.discussion-mention-icon').evaluate(img => img.src);
    expect(icon).toBe(await page.evaluate(id => new URL(window.getRootPath() + window.rosterIconPath(id), location.href).href, c.pageId));

    // Painted in the character's colour, which reached the browser as --char.
    const paint = await links.first().locator('.char-text').evaluate((name, color) => {
        const probe = document.createElement('span');
        probe.style.color = color;
        document.body.appendChild(probe);
        const expected = getComputedStyle(probe).color;
        probe.remove();
        const s = getComputedStyle(name);
        return { color: s.color, expected, char: s.getPropertyValue('--char').trim(), text: getComputedStyle(name.closest('.discussion-body')).color };
    }, c.color);
    expect(paint.char).not.toBe('');
    expect(paint.color).toBe(paint.expected);
    expect(paint.color).not.toBe(paint.text);
    expect(errors).toEqual([]);
});

// ---- The @ list ----

test('typing @ offers the thread\'s people, then the search, and Enter puts the handle in', async ({ page }) => {
    await mockSite(page, {
        session: SESSION,
        rows: [post()],
        found: [{ user_id: 'u-mango', handle: 'mango_kun', display_name: 'Mango Kun' }, { user_id: 'u-mandy', handle: 'mandy', display_name: 'Mandy' }],
    });
    const errors = await openThread(page);

    const area = page.locator('.discussion-composer .discussion-textarea').first();
    await area.click();
    await area.pressSequentially('Hi @man');

    const list = page.locator('.mention-list').first();
    await expect(list).toBeVisible();
    await expect(list).toHaveAttribute('role', 'listbox');
    // The thread's own person first; the search adds Mandy and does not repeat Mango.
    await expect(list.locator('.mention-option').nth(1)).toContainText('@mandy');
    const options = await list.locator('.mention-option').allTextContents();
    expect(options.slice(0, 2)).toEqual(['Mango Kun@mango_kun', 'Mandy@mandy']);
    expect(options.slice(2).every(o => !o.includes('@'))).toBe(true);
    const searches = await page.evaluate(() => window.__rpcCalls.filter(c => c.name === 'find_handles').map(c => c.params.p_query));
    expect(searches[searches.length - 1]).toBe('man');

    await area.press('ArrowDown');
    const second = list.locator('.mention-option').nth(1);
    await expect(second).toHaveAttribute('aria-selected', 'true');
    await expect(area).toHaveAttribute('aria-activedescendant', await second.getAttribute('id'));
    await area.press('Enter');

    await expect(area).toHaveValue('Hi @mandy ');
    await expect(list).toBeHidden();

    await page.locator('.discussion-composer .discussion-submit').first().click();
    await expect.poll(() => page.evaluate(() => window.__inserts.length)).toBe(1);
    const sent = await page.evaluate(() => { const p = window.__inserts[0]; return Array.isArray(p) ? p[0] : p; });
    expect(sent.body).toBe('Hi @mandy');
    // The page never sends who it mentions: the database works that out.
    expect(sent).not.toHaveProperty('mentions');
    expect(errors).toEqual([]);
});

test('the @ list finds a character by a nickname and puts in its name', async ({ page }) => {
    await mockSite(page, { session: SESSION, rows: [post()] });
    await openThread(page);
    const c = await page.evaluate(() => window.__pickCharacter());
    test.skip(!c.nicknamed, 'no character has a one-word nickname today');

    const area = page.locator('.discussion-composer .discussion-textarea').first();
    await area.click();
    await area.pressSequentially(`@${c.nicknamed.alias.toLowerCase()}`);
    const option = page.locator('.mention-list .mention-option', { hasText: c.nicknamed.name });
    await expect(option).toBeVisible();
    await expect(option.locator('.mention-option-detail')).toHaveText(c.nicknamed.alias);
    await option.click();
    await expect(area).toHaveValue(`@${c.nicknamed.name} `);
    await expect(area).toBeFocused();
});

test('Escape closes the @ list and keeps the words', async ({ page }) => {
    await mockSite(page, { session: SESSION, rows: [post()] });
    await openThread(page);
    const area = page.locator('.discussion-composer .discussion-textarea').first();
    await area.click();
    await area.pressSequentially('see @ma');
    await expect(page.locator('.mention-list').first()).toBeVisible();
    await area.press('Escape');
    await expect(page.locator('.mention-list').first()).toBeHidden();
    await expect(area).toHaveValue('see @ma');

    await area.pressSequentially('n');
    await expect(page.locator('.mention-list').first()).toBeVisible();
    await page.locator('#discussion-section .discussion-title').click();
    await expect(page.locator('.mention-list').first()).toBeHidden();
});

test('the edit box has the @ list too', async ({ page }) => {
    await mockSite(page, {
        session: SESSION,
        rows: [post({ id: 'mine', author_id: 'u-me', author_name: 'Me', body: 'my words' })],
        found: [{ user_id: 'u-mango', handle: 'mango_kun', display_name: 'Mango Kun' }],
    });
    await openThread(page);
    await page.locator('#post-mine [data-edit-post]').first().click();
    const area = page.locator('.discussion-edit-text');
    await area.click();
    await area.press('End');
    await area.pressSequentially(' @man');
    await expect(page.locator('.discussion-edit-form .mention-list')).toBeVisible();
    await expect(page.locator('.discussion-edit-form .mention-option').first()).toContainText('@mango_kun');
});

// ---- The handle in the profile box ----

async function openOwnProfile(page) {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.locator('#dock-btn-auth').click();
    await expect(page.locator('#profile-modal-overlay')).toBeVisible();
    return errors;
}

test('the profile box shows your handle, and a change goes through set_my_handle', async ({ page }) => {
    await mockSite(page, { session: SESSION, myHandle: { handle: 'me_here', next_change_at: null } });
    const errors = await openOwnProfile(page);

    const input = page.locator('#profile-handle');
    await expect(input).toBeVisible();
    await expect(input).toHaveValue('me_here');
    await expect(input).toBeEnabled();
    await expect(page.locator('label[for="profile-handle"]')).toHaveText('USERNAME');
    await expect(page.locator('#profile-handle-hint')).toHaveText('Hey.');
    // The way to your own profile page, at the username you have.
    await expect(page.locator('#profile-own-page')).toBeVisible();
    await expect(page.locator('#profile-own-page')).toHaveAttribute('href', '/u/me_here');

    await input.fill('@New_Me');
    await page.locator('#btn-profile-save').click();
    await expect(page.locator('#profile-modal-overlay')).toBeHidden();
    const calls = await page.evaluate(() => window.__rpcCalls.filter(c => c.name === 'set_my_handle').map(c => c.params));
    expect(calls).toEqual([{ p_handle: 'new_me' }]);
    expect(errors).toEqual([]);
});

test('saving without touching the handle never asks to change it', async ({ page }) => {
    await mockSite(page, { session: SESSION, myHandle: { handle: 'me_here', next_change_at: null } });
    await openOwnProfile(page);
    await expect(page.locator('#profile-handle')).toHaveValue('me_here');
    await page.locator('#btn-profile-save').click();
    await expect(page.locator('#profile-modal-overlay')).toBeHidden();
    expect(await page.evaluate(() => window.__rpcCalls.filter(c => c.name === 'set_my_handle').length)).toBe(0);
});

test('a refused handle says why in the box, which stays open', async ({ page }) => {
    await mockSite(page, {
        session: SESSION,
        myHandle: { handle: 'me_here', next_change_at: null },
        setHandleError: { code: '23505', message: 'That username is taken already, lol.' },
    });
    await openOwnProfile(page);
    await page.locator('#profile-handle').fill('mango_kun');
    await page.locator('#btn-profile-save').click();
    await expect(page.locator('#profile-feedback')).toHaveText('Could not save. username: That username is taken already, lol.');
    await expect(page.locator('#profile-modal-overlay')).toBeVisible();
});

test('inside its 30 days the handle is locked, and the box says until when', async ({ page }) => {
    const next = new Date(Date.now() + 10 * 86400000).toISOString();
    await mockSite(page, { session: SESSION, myHandle: { handle: 'me_here', next_change_at: next } });
    await openOwnProfile(page);
    await expect(page.locator('#profile-handle')).toBeDisabled();
    await expect(page.locator('#profile-handle-hint')).toContainText('You can change your own username again on');
});

test('a database without handles shows no handle field', async ({ page }) => {
    await mockSite(page, { session: SESSION, myHandle: { error: { code: 'PGRST202', message: 'Could not find the function' } } });
    const errors = await openOwnProfile(page);
    // The box has filled in (the standing is drawn) before the field is judged hidden.
    await expect(page.locator('#profile-standing-label')).not.toHaveText('');
    await expect(page.locator('#profile-handle-field')).toBeHidden();
    await expect(page.locator('#profile-own-page')).toBeHidden();
    expect(errors).toEqual([]);
});
