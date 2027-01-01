// A person's profile page, dogslamloop.com/u/<username>.
//
// GitHub Pages serves 404.html for any address with no file behind it, and 404.html
// draws the profile page when the address is /u/<username>. The local test server
// serves its own error page instead, so these tests answer /u/ addresses with 404.html
// and a 404, as GitHub does, and everything after that is the real page: its routing,
// profile-page.js, the profile box's person (personCard, fillPerson) and the Style
// Shop's cards. Supabase is mocked; the functions behind it (user_by_handle,
// list_user_posts, list_styles with an author, user_page) are probed on a database, not
// here.
const { test, expect } = require('@playwright/test');
const path = require('path');
const { PAYLOAD, fuzzedBlocks } = require('./helpers/fuzzed-blocks');

const NOT_FOUND = path.join(__dirname, '..', '404.html');

const MANGO = {
    user_id: 'u-mango', display_name: 'Mango', handle: 'mango_kun', flair: 'Vessel main',
    bio: 'I lab Vessel all day', is_private: false, standing: 'reviewer',
    joined_at: '2026-08-01T00:00:00Z', badges: [], shown_badges: null,
};

// 25 posts, newest first: a character page's, a Forum post's with only a picture, then more.
const POSTS = Array.from({ length: 25 }, (_, i) => ({
    id: `p${i + 1}`,
    place: i === 1 ? 'How do I combo?' : 'Honored One',
    url: i === 1 ? 'forum.html?post=t1' : 'characters/Honored_one/index.html',
    body: i === 1 ? '' : `post number ${i + 1}`,
    pictures: i === 1 ? 1 : 0,
    created_at: new Date(Date.UTC(2026, 11, 30 - i)).toISOString(),
}));

const STYLE = {
    thread_id: 'b45a0000-0000-4000-8000-000000000004', title: 'Mango Style', author_name: 'Mango', is_mine: false,
    settings: { look: 'classic' }, css_size: 0, status: 'live', review_note: '', picture: null, replies: 2,
    updated_at: '2026-12-29T00:00:00Z', held: null,
};

async function servePage(page, address, { profile = MANGO, handles = { mango_kun: 'u-mango' }, posts = POSTS, styles = [], session = null, userPage = null, userPageError = null, editCount = null, waitUntil = 'load' } = {}) {
    await page.route('**/u/**', route => route.fulfill({ status: 404, path: NOT_FOUND }));
    await page.addInitScript(({ profile, handles, posts, styles, session, userPage, userPageError, editCount }) => {
        window.__calls = [];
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
                        // signedIn: asked through the client with the session, not the public reader.
                        window.__calls.push({ name, params, signedIn: client === window.supabaseClient });
                        // An answer comes later, as one from the network does, never in the same turn.
                        await new Promise(resolve => setTimeout(resolve, 5));
                        if (name === 'user_by_handle') {
                            // The database's own rule, probed on it: lowercase, no @.
                            const key = String(params.p_handle || '').trim().replace(/^@+/, '').toLowerCase();
                            return { data: handles[key] || null, error: null };
                        }
                        // window.__profile: what a save in the profile box made of them.
                        if (name === 'get_public_profiles') return { data: profile ? [window.__profile || profile] : [], error: null };
                        if (name === 'get_user_expert_pages') return { data: [{ page_id: 'vessel', page_name: 'Vessel' }], error: null };
                        if (name === 'list_user_posts') return { data: posts.slice(params.p_offset, params.p_offset + params.p_limit), error: null };
                        if (name === 'list_styles') return { data: styles.slice(params.p_offset, params.p_offset + params.p_limit), error: null };
                        if (name === 'user_page') return { data: userPageError ? null : userPage, error: userPageError };
                        if (name === 'user_page_edit_count') return { data: editCount, error: null };
                        return { data: null, error: null };
                    };
                    const chain = () => {
                        const c = {};
                        ['select', 'eq', 'neq', 'in', 'is', 'order', 'range', 'limit', 'or', 'gt', 'lt', 'not'].forEach(m => { c[m] = () => c; });
                        c.single = c.maybeSingle = async () => ({ data: null, error: null });
                        c.then = (ok, bad) => Promise.resolve({ data: [], error: null, count: 0 }).then(ok, bad);
                        return c;
                    };
                    client.from = (table) => { window.__calls.push({ name: `from:${table}` }); return chain(); };
                    return client;
                };
            },
        });
    }, { profile, handles, posts, styles, session, userPage, userPageError, editCount });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const answer = await page.goto(address, { waitUntil });
    return { errors, status: answer.status() };
}

const calls = (page, name) => page.evaluate(n => window.__calls.filter(c => c.name === n), name);

test('a username\'s address shows that person, then their posts newest first, each linking to itself', async ({ page }) => {
    const { errors, status } = await servePage(page, '/u/mango_kun');
    expect(status, 'the address is answered as GitHub answers it').toBe(404);

    const name = page.locator('.main-content-area h1');
    await expect(name).toHaveText('Mango');
    await expect(name).toHaveAttribute('translate', 'no');
    await expect(page.locator('#profile-page-handle')).toHaveText('@mango_kun');
    await expect(page.locator('#profile-page-standing')).toHaveText(/reviewer/i);
    await expect(page.locator('#profile-page-flair')).toHaveText('Vessel main');
    await expect(page.locator('#profile-page-bio')).toHaveText('I lab Vessel all day');
    await expect(page.locator('#profile-page-expertise')).toContainText('Vessel');
    await expect(page.locator('#profile-page-joined')).toContainText('2026');
    await expect(page).toHaveTitle('Mango | Dogslamloop Wiki');
    await expect(page.getByText('Whiffed.'), 'the not-found words are gone').toHaveCount(0);

    const rows = page.locator('.forum-list .forum-row');
    await expect(rows).toHaveCount(20);
    const first = await rows.first().evaluate(a => ({ href: a.href, place: a.querySelector('.forum-row-title').textContent, translate: a.querySelector('.forum-row-title').getAttribute('translate'), words: a.querySelector('.forum-row-words').textContent }));
    expect(first).toEqual({ href: 'http://localhost:8123/characters/Honored_one/index.html#post-p1', place: 'Honored One', translate: 'no', words: 'post number 1' });
    const forum = await rows.nth(1).evaluate(a => ({ href: a.href, place: a.querySelector('.forum-row-title').textContent, translate: a.querySelector('.forum-row-title').getAttribute('translate'), words: a.querySelector('.forum-row-words').textContent }));
    expect(forum).toEqual({ href: 'http://localhost:8123/forum.html?post=t1#post-p2', place: 'How do I combo?', translate: null, words: '[picture]' });
    await expect(rows.first().locator('.forum-row-time')).toHaveText(new Date(POSTS[0].created_at).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }));

    // Someone else's page, signed out: no button of one's own, and no styles to show.
    await expect(page.getByRole('button', { name: 'EDIT PROFILE' })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Styles' })).toHaveCount(0);
    expect((await calls(page, 'list_styles'))[0].params).toEqual({ p_status: 'live', p_limit: 1, p_offset: 0, p_author: 'u-mango' });

    await page.getByRole('button', { name: 'LOAD MORE' }).click();
    await expect(rows).toHaveCount(25);
    await expect(rows.nth(20)).toHaveAttribute('href', 'characters/Honored_one/index.html#post-p21');
    await expect(page.getByRole('button', { name: 'LOAD MORE' }), 'a page that came back short is the last').toHaveCount(0);
    expect((await calls(page, 'list_user_posts')).map(c => c.params)).toEqual([
        { p_user_id: 'u-mango', p_limit: 20, p_offset: 0 },
        { p_user_id: 'u-mango', p_limit: 20, p_offset: 20 },
    ]);
    expect(errors).toEqual([]);
});

test('the username in the address is passed on as typed, capitals and an @ included, and finds the same person', async ({ page }) => {
    const { errors } = await servePage(page, '/u/%40Mango_Kun/');
    await expect(page.locator('.main-content-area h1')).toHaveText('Mango');
    expect((await calls(page, 'user_by_handle')).map(c => c.params)).toEqual([{ p_handle: '@Mango_Kun' }]);
    expect(errors).toEqual([]);
});

test('a username nobody has says so in one line, with no error and nothing else asked', async ({ page }) => {
    const { errors } = await servePage(page, '/u/nobody_here');
    await expect(page.locator('.main-content-area')).toContainText('Nobody has this username.');
    await expect(page.locator('.main-content-area h1')).toHaveText('404. Page Not Found');
    expect(await calls(page, 'get_public_profiles')).toEqual([]);
    expect(await calls(page, 'list_user_posts')).toEqual([]);
    await expect(page).toHaveTitle('Page Not Found | Dogslamloop Wiki');
    expect(errors).toEqual([]);
});

test('a private profile shows the person without their description or either list', async ({ page }) => {
    const { errors } = await servePage(page, '/u/mango_kun', { profile: { ...MANGO, is_private: true, bio: null }, styles: [STYLE] });
    await expect(page.locator('.main-content-area h1')).toHaveText('Mango');
    await expect(page.locator('#profile-page-handle')).toHaveText('@mango_kun');
    await expect(page.locator('#profile-page-standing')).toHaveText(/reviewer/i);
    await expect(page.locator('#profile-page-expertise')).toContainText('Vessel');
    await expect(page.locator('#profile-page-bio')).toHaveText('This description is private.');
    await expect(page.locator('.main-content-area')).toContainText('Their posts and styles are private.');
    await expect(page.locator('.forum-row, .style-card')).toHaveCount(0);
    expect(await calls(page, 'list_user_posts')).toEqual([]);
    expect(await calls(page, 'list_styles')).toEqual([]);
    expect(errors).toEqual([]);
});

test('the styles a person shared show as the Style Shop\'s cards', async ({ page }) => {
    // A page of the shop's 24 and one more, so LOAD MORE asks for the rest.
    const styles = [STYLE, ...Array.from({ length: 24 }, (_, i) => ({ ...STYLE, thread_id: `b45a0000-0000-4000-8000-1000000000${String(i).padStart(2, '0')}`, title: `More ${i}` }))];
    const { errors } = await servePage(page, '/u/mango_kun', { styles });
    await expect(page.getByRole('heading', { name: 'Styles' })).toBeVisible();
    const card = page.locator('.style-card').first();
    await expect(page.locator('.style-card')).toHaveCount(24);
    await expect(card.getByRole('link', { name: 'Mango Style' })).toHaveAttribute('href', `forum.html?post=${STYLE.thread_id}`);
    await expect(card.getByRole('button', { name: 'Try Mango Style' })).toBeVisible();
    await expect(card).toContainText('Classic look');
    const asked = (await calls(page, 'list_styles')).map(c => c.params);
    expect(asked).toEqual([
        { p_status: 'live', p_limit: 1, p_offset: 0, p_author: 'u-mango' },
        { p_status: 'live', p_limit: 24, p_offset: 0, p_author: 'u-mango' },
    ]);
    await page.locator('.style-grid ~ .forum-more').click();
    await expect(page.locator('.style-card')).toHaveCount(25);
    expect((await calls(page, 'list_styles')).map(c => c.params).slice(2)).toEqual([{ p_status: 'live', p_limit: 24, p_offset: 24, p_author: 'u-mango' }]);
    // After the posts, as the page lists them.
    const order = await page.locator('.main-content-area h2.section-title').allTextContents();
    expect(order).toEqual(['Posts', 'Styles']);
    expect(errors).toEqual([]);
});

const signedIn = (id, name) => ({ access_token: 't', user: { id, email: `${name}@example.com`, user_metadata: { display_name: name }, identities: [] } });

test('on your own page, EDIT PROFILE opens your profile box, and what you saved shows when it closes', async ({ page }) => {
    const { errors } = await servePage(page, '/u/mango_kun', { session: signedIn('u-mango', 'Mango'), handles: { mango_kun: 'u-mango', mango_new: 'u-mango' } });
    const box = page.locator('#profile-modal-overlay');
    await page.getByRole('button', { name: 'EDIT PROFILE' }).click();
    await expect(box).toBeVisible();
    await expect(page.locator('#profile-current-name')).toHaveText('Mango');

    // Closed with nothing changed: the page stays as it is, asked nothing again.
    await box.getByRole('button', { name: 'CANCEL' }).click();
    await expect(box).toBeHidden();
    await page.waitForTimeout(300);
    expect(await calls(page, 'user_by_handle')).toHaveLength(1);

    // A new description and username, saved: the page shows them, at the new username's address.
    await page.getByRole('button', { name: 'EDIT PROFILE' }).click();
    await page.evaluate(p => { window.__profile = p; }, { ...MANGO, bio: 'New words', handle: 'mango_new' });
    await box.getByRole('button', { name: 'CANCEL' }).click();
    await expect(page.locator('#profile-page-bio')).toHaveText('New words');
    await expect(page.locator('#profile-page-handle')).toHaveText('@mango_new');
    expect(new URL(page.url()).pathname).toBe('/u/mango_new');
    await expect(page.locator('.forum-list .forum-row')).toHaveCount(20);

    // Drawn again, the page still answers one close with one redraw.
    await page.getByRole('button', { name: 'EDIT PROFILE' }).click();
    await page.evaluate(p => { window.__profile = p; }, { ...MANGO, bio: 'Newer words', handle: 'mango_new' });
    await box.getByRole('button', { name: 'CANCEL' }).click();
    await expect(page.locator('#profile-page-bio')).toHaveText('Newer words');
    await page.waitForTimeout(300);
    expect((await calls(page, 'user_by_handle')).map(c => c.params.p_handle)).toEqual(['mango_kun', 'mango_new', 'mango_new']);
    expect(errors).toEqual([]);
});

test('signed in on somebody else\'s page, there is no EDIT PROFILE', async ({ page }) => {
    const { errors } = await servePage(page, '/u/mango_kun', { session: signedIn('u-other', 'Kiwi') });
    await expect(page.locator('.forum-list .forum-row')).toHaveCount(20);
    await expect(page.getByRole('button', { name: 'EDIT PROFILE' })).toHaveCount(0);
    expect(errors).toEqual([]);
});

test('while the profile loads, the page says Loading and never the not-found words', async ({ page }) => {
    let release;
    const held = new Promise(resolve => { release = resolve; });
    await page.route('**/js/pages/community/profile-page.js*', async route => { await held; await route.continue(); });
    const { errors } = await servePage(page, '/u/mango_kun', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.main-content-area')).toHaveText('Loading...');
    await expect(page.getByText('Whiffed.')).toHaveCount(0);
    await expect(page.getByRole('heading', { name: '404. Page Not Found' })).toHaveCount(0);
    release();
    await expect(page.locator('.main-content-area h1')).toHaveText('Mango');
    expect(errors).toEqual([]);
});

test('any other missing address is still the not-found page, which still asks whether a page lives there', async ({ page }) => {
    for (const address of ['/u/', '/u/mango_kun/posts', '/others/not-a-page/index.html']) {
        await page.route(`**${address}`, route => route.fulfill({ status: 404, path: NOT_FOUND }));
        const asked = [];
        page.on('request', r => { if (/profile-page\.js/.test(r.url())) asked.push(r.url()); });
        await servePage(page, address);
        await expect(page.getByText('Whiffed.'), address).toBeVisible();
        await expect.poll(() => calls(page, 'from:site_pages').then(c => c.length), { message: `${address}: the rescue asked the registry` }).toBeGreaterThan(0);
        expect(asked, `${address}: the profile page's file is not loaded`).toEqual([]);
        expect(await calls(page, 'user_by_handle'), address).toEqual([]);
    }
});

// A User page as user_page gives it: one tab of sections of Blocks.
const userPageOf = (blocks, more = {}) => ({
    desc: { tabs: [{ tabId: 'user-page', tabLabel: 'User page', sections: [{ sectionTitle: 'About me', layout: 'full', blocks }] }] },
    held: [], refused: [], updated_at: '2026-12-31T00:00:00Z', ...more,
});
const STORAGE_PATH = '/storage/v1/object/public';

test('someone with a User page has it first, under their name, and their posts on Activity', async ({ page }) => {
    const userPage = userPageOf([
        { type: 'paragraph', content: 'Hello from Mango', author: 'Mango' },
        { type: 'image', src: '', alt: 'nothing yet' },
        // A storage address saved with another host: drawn from the site's own.
        { type: 'image', src: `https://elsewhere.example${STORAGE_PATH}/wiki-media/Crow.webp`, alt: 'crow' },
    ]);
    const { errors } = await servePage(page, '/u/mango_kun', { userPage });
    const tabs = page.locator('.character-header .character-nav button');
    await expect(tabs).toHaveText(['User page', 'Activity']);
    await expect(tabs.first()).toHaveClass(/active/);

    // One heading, the title line: the name and the username, as Wikipedia puts User:Name.
    const title = page.locator('.main-content-area h1');
    await expect(title).toHaveCount(1);
    await expect(title).toHaveText('Mango');
    await expect(title).toHaveAttribute('translate', 'no');
    await expect(page.locator('.profile-page-title .pubprofile-handle')).toHaveText('@mango_kun');

    // Only what they put there: their section and Blocks, and no person card or credits line.
    const own = page.locator('#profile-pane-user');
    await expect(own).toBeVisible();
    await expect(own.locator('h2.section-title')).toHaveText('About me');
    await expect(own).toContainText('Hello from Mango');
    await expect(own.locator('.tab-contributors-footer')).toHaveCount(0);
    await expect(own.locator('#profile-page-standing')).toHaveCount(0);
    const pictures = await own.locator('img').evaluateAll(imgs => imgs.map(i => i.getAttribute('src')));
    const site = await page.evaluate(() => SUPABASE_URL);
    expect(pictures, 'the picture with no address is left out, the other drawn from the site\'s storage').toEqual([`${site}${STORAGE_PATH}/wiki-media/Crow.webp`]);
    await expect(page.locator('#profile-pane-activity')).toBeHidden();
    await expect(page.locator('#profile-page-standing')).toBeHidden();

    await tabs.nth(1).click();
    await expect(page.locator('#profile-pane-activity')).toBeVisible();
    await expect(own).toBeHidden();
    await expect(tabs.nth(1)).toHaveClass(/active/);
    await expect(page.locator('#profile-page-name')).toHaveText('Mango');
    await expect(page.locator('#profile-page-standing')).toHaveText(/reviewer/i);
    await expect(page.locator('#profile-pane-activity .forum-list .forum-row')).toHaveCount(20);
    await expect(page.getByRole('link', { name: 'EDIT USER PAGE' }), 'signed out, nothing of one\'s own').toHaveCount(0);
    expect((await calls(page, 'user_page')).map(c => c.params)).toEqual([{ p_user_id: 'u-mango' }]);
    // Through the signed-in client: user_page shows a private profile to its person and
    // staff only, which the public reader never is.
    expect((await calls(page, 'user_page')).map(c => c.signedIn)).toEqual([true]);
    expect(errors).toEqual([]);
});

test('a User page with nothing written in it, or none at all, gives no tabs', async ({ page }) => {
    for (const userPage of [userPageOf([]), { desc: {}, held: [], refused: [], updated_at: '2026-12-31T00:00:00Z' }, null]) {
        const { errors } = await servePage(page, '/u/mango_kun', { userPage });
        await expect(page.locator('.forum-list .forum-row')).toHaveCount(20);
        await expect(page.locator('.character-nav')).toHaveCount(0);
        await expect(page.locator('.main-content-area h1')).toHaveText('Mango');
        expect(errors).toEqual([]);
    }
});

test('a User page that could not be read says so, and the rest of the profile is drawn', async ({ page }) => {
    const { errors } = await servePage(page, '/u/mango_kun', { userPageError: { message: 'boom', code: '500' } });
    await expect(page.locator('.loading-msg-error')).toHaveText('Could not load their User page. Try refreshing.');
    await expect(page.locator('#profile-page-name')).toHaveText('Mango');
    await expect(page.locator('.forum-list .forum-row')).toHaveCount(20);
    await expect(page.locator('.character-nav')).toHaveCount(0);
    expect(errors).toEqual([]);
});

test('on your own page, EDIT USER PAGE opens the editor on it, beside EDIT PROFILE or by your name', async ({ page }) => {
    const editor = '/edit.html?type=user&page=user%3Au-mango';
    const { errors } = await servePage(page, '/u/mango_kun', { session: signedIn('u-mango', 'Mango') });
    const actions = page.locator('.profile-page-actions');
    await expect(actions.getByRole('button', { name: 'EDIT PROFILE' })).toBeVisible();
    await expect(actions.getByRole('link', { name: 'EDIT USER PAGE' })).toHaveAttribute('href', editor);

    const held = 'u-mango/waits_here.webp';
    const site = await page.evaluate(() => SUPABASE_URL);
    const userPage = userPageOf([
        { type: 'image', src: `${site}${STORAGE_PATH}/discussion-media/${held}`, alt: 'mine' },
        { type: 'image', src: `${site}${STORAGE_PATH}/wiki-media/Crow.webp`, alt: 'crow' },
    ], { held: [held] });
    await servePage(page, '/u/mango_kun', { session: signedIn('u-mango', 'Mango'), userPage });
    await expect(page.locator('.profile-page-title').getByRole('link', { name: 'EDIT USER PAGE' })).toHaveAttribute('href', editor);
    // Counted hidden or not: Activity, where EDIT PROFILE is, is hidden at first.
    await expect(page.locator('a', { hasText: 'EDIT USER PAGE' })).toHaveCount(1);
    // Under the picture nobody else sees yet, and only that one.
    const marks = page.locator('#profile-pane-user .profile-page-waiting');
    await expect(marks).toHaveText(['Waiting for a reviewer']);
    expect(await marks.evaluate(p => p.previousElementSibling.getAttribute('alt'))).toBe('mine');
    await page.locator('#profile-tab-activity').click();
    await expect(page.locator('#profile-pane-activity').getByRole('button', { name: 'EDIT PROFILE' })).toBeVisible();
    await expect(page.locator('#profile-pane-activity').getByRole('link', { name: 'EDIT USER PAGE' })).toHaveCount(0);
    expect(errors).toEqual([]);
});

test('every Block type on a User page shows markup typed into it as text', async ({ page }) => {
    // The editor's own Blocks, fuzzed where its templates are.
    await page.goto('/edit.html?char=boomcat&type=character&tab=overview', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof window.spawnBlockWithAuthor === 'function' && !!window.BLOCK_TYPES, { timeout: 15000 });
    const { types, blocks } = await page.evaluate(([src, payload]) => new Function(`return (${src})`)()(payload), [fuzzedBlocks.toString(), PAYLOAD]);
    const userPage = { desc: { tabs: [{ tabId: PAYLOAD, tabLabel: PAYLOAD, sections: [{ sectionTitle: PAYLOAD, blocks }] }] }, held: [PAYLOAD], refused: [PAYLOAD], updated_at: '2026-12-31T00:00:00Z' };

    const { errors } = await servePage(page, '/u/mango_kun', { userPage, profile: { ...MANGO, display_name: PAYLOAD, handle: 'mango_kun' } });
    const own = page.locator('#profile-pane-user');
    await expect(own).toBeVisible();
    await expect(page.locator('.main-content-area h1')).toHaveText(PAYLOAD);
    const out = await page.evaluate(payload => {
        const main = document.querySelector('.main-content-area');
        return { injected: main.querySelectorAll('img[src="x"], [data-pwn]').length, shownAsText: main.textContent.split(payload).length - 1 };
    }, PAYLOAD);
    await page.waitForTimeout(500);
    expect(types.length, 'the editor offers its Block types').toBeGreaterThan(10);
    expect(out.shownAsText, 'the markup reached the page, as text').toBeGreaterThanOrEqual(types.length);
    expect(await page.evaluate(() => window.__PWN || 0), 'no markup may run').toBe(0);
    expect(out.injected, 'no markup may become an element').toBe(0);
    expect(errors).toEqual([]);
});

// The Profile Block: the person's own standing, from their account, never typed in.
const profileBlock = (off = {}) => ({ type: 'profile', role: true, rank: true, badges: true, expert: true, joined: true, edits: true, ...off });
const blockRows = (box) => box.locator('.profile-stat-row').evaluateAll(rows => rows.map(row => [
    row.querySelector('.profile-stat-label').textContent,
    [...row.querySelector('.profile-stat-val').childNodes].map(n => (n.nodeType === 3 ? n.textContent : n.getAttribute('aria-label') || n.textContent)).join('|').trim(),
]));

test('a Profile Block draws its person\'s role, rank, badges, Expert of, joined and edits, in the rows left ticked', async ({ page }) => {
    const userPage = userPageOf([profileBlock(), profileBlock({ badges: false, edits: false })]);
    const profile = { ...MANGO, badges: ['rank-apprentice', 'goat', 'rank-journeyman', 'rank-novice'] };
    const { errors } = await servePage(page, '/u/mango_kun', { userPage, profile, editCount: 1234 });
    const boxes = page.locator('#profile-pane-user .profile-block');
    await expect(boxes).toHaveCount(2);
    await expect(boxes.first()).toHaveAttribute('data-filled', 'true');
    // The highest rank is the Rank row, and no rank is among the badges.
    expect(await blockRows(boxes.first())).toEqual([
        ['Role', '|Reviewer'], ['Rank', '|Journeyman Editor'], ['Badges', 'GOAT'], ['Expert of', 'Vessel'], ['Joined', 'August 2026'], ['Edits', '1,234 approved'],
    ]);
    expect(await blockRows(boxes.nth(1))).toEqual([['Role', '|Reviewer'], ['Rank', '|Journeyman Editor'], ['Expert of', 'Vessel'], ['Joined', 'August 2026']]);
    // One ask each for the two Blocks.
    expect((await calls(page, 'user_page_edit_count')).map(c => c.params)).toEqual([{ p_user_id: 'u-mango' }]);
    expect(errors).toEqual([]);
});

test('a Profile Block leaves out a row with nothing in it: no count from the database, no rank, no badges', async ({ page }) => {
    const userPage = userPageOf([profileBlock()]);
    const { errors } = await servePage(page, '/u/mango_kun', { userPage, profile: { ...MANGO, badges: [] }, editCount: null });
    const box = page.locator('#profile-pane-user .profile-block');
    await expect(box).toHaveAttribute('data-filled', 'true');
    const rows = (await blockRows(box)).map(([label]) => label);
    expect(rows).toEqual(expect.arrayContaining(['Role', 'Joined']));
    expect(rows).not.toContain('Edits');
    expect(rows).not.toContain('Rank');
    expect(rows).not.toContain('Badges');
    expect(errors).toEqual([]);
});
