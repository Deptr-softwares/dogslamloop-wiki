// The Tier List page's discussion: one thread, the team's list's, at the bottom of the
// page under the personal lists, hidden while a person's list is open. It is the page's
// own thread in page_discussions, under its registry id `tierlist`, so reply notices
// link back to the page. It has no jump button and no REPORT ISSUE, and it never goes
// to Discord (the relay opens threads for character pages only). Its scripts and its
// stylesheet load as the reader nears it, as on a character page.
//
// Supabase is stood in for. Who may post, and the rules on a post, are the database's
// and are tested with the character page's thread.
const { test, expect } = require('@playwright/test');

const PAGE = '/systems/tierlist/index.html';
const FAR = 6000;

const TEAM = {
    id: 'id-team', slug: 'dogslamloop', author_name: 'Dogslamloop Tier List', kept_by_team: true, owner_id: null,
    status: 'published', updated_at: new Date().toISOString(), intro: [], reasoning: [],
    tiers: [{ name: 'S', color: '#ff0000', characters: ['ten_shadows'] }],
};
const PERSON = {
    id: 'id-guest', slug: 'guest', author_name: 'Guest Writer', status: 'published',
    updated_at: new Date().toISOString(), tiers: [{ name: 'S', color: '#ff0000', characters: ['vessel'] }],
};
const POST = {
    id: 'p1', page_id: 'tierlist', parent_id: null, reply_to: null, author_id: 'u-other', author_name: 'Seed Member',
    body: 'Ten Shadows is too high.', images: [], status: 'visible', source: 'site',
    created_at: new Date().toISOString(), edited_at: null,
};

async function setUp(page, { lists = [TEAM, PERSON], signedIn = false, far = true } = {}) {
    const asked = [];
    page.on('request', request => {
        const m = /(js\/utility\/emoji|js\/pages\/community\/discussions)\.js|style\/discussions\.css/.exec(request.url());
        if (m) asked.push(m[1] || 'discussions.css');
    });
    await page.addInitScript(({ lists, signedIn, POST }) => {
        window.__threadReads = [];
        window.__inserts = [];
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
                    client.auth.getSession = async () => ({
                        data: { session: signedIn ? { user: { id: 'u-me', email: 'me@b.test' }, access_token: 't' } : null },
                    });
                    client.from = (table) => {
                        const q = { table };
                        const chain = {
                            select() { return chain; },
                            eq(c, v) { q[c] = v; return chain; },
                            is(c, v) { q['is_' + c] = v; return chain; },
                            in(c, v) { q['in_' + c] = v; return chain; },
                            or() { return chain; },
                            order() { return chain; },
                            limit() { return chain; },
                            range() { return chain; },
                            insert: async (rows) => { window.__inserts.push({ table, rows }); return { data: null, error: null }; },
                            maybeSingle: async () => {
                                if (table === 'tier_lists') return { data: lists.find(l => l.slug === q.slug) || null, error: null };
                                if (table === 'page_discussions' && q.id === POST.id) return { data: POST, error: null };
                                return { data: null, error: null };
                            },
                            then(resolve) {
                                if (table === 'tier_lists') return resolve({ data: lists, error: null });
                                return resolve({ data: [], count: 0, error: null });
                            },
                        };
                        return chain;
                    };
                    client.rpc = async (name, params) => {
                        if (name !== 'get_discussion_thread') return { data: null, error: null };
                        window.__threadReads.push(params.p_page_id);
                        const posts = params.p_page_id === 'tierlist' ? [POST] : [];
                        return { data: { count: posts.length, posts, replies: [], profiles: [], experts: [] }, error: null };
                    };
                    return client;
                };
            },
        });
    }, { lists, signedIn, POST });
    if (far) {
        await page.addInitScript(far => {
            const style = document.createElement('style');
            style.textContent = `#discussion-section { margin-top: ${far}px; }`;
            document.addEventListener('DOMContentLoaded', () => document.head.appendChild(style));
        }, FAR);
    }
    return asked;
}

const section = page => page.locator('#discussion-section');
const displayed = page => section(page).evaluate(el => getComputedStyle(el).display !== 'none');
const drawn = page => page.locator('#discussion-section .discussion-title');
const toBottom = page => page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));

test('the team\'s list has the page\'s thread, loaded as the reader nears it', async ({ page }) => {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const asked = await setUp(page);
    await page.goto(PAGE, { waitUntil: 'networkidle' });
    await page.waitForSelector('#tier-list-ui .ctl-row');

    await expect.poll(() => displayed(page), 'shown, though empty until it loads').toBe(true);
    expect(asked, 'nothing of the thread is fetched with the page').toEqual([]);

    await toBottom(page);
    await expect(drawn(page)).toHaveCount(1);
    expect(asked).toEqual(expect.arrayContaining(['js/utility/emoji', 'js/pages/community/discussions', 'discussions.css']));
    expect(await page.evaluate(() => window.__threadReads)).toEqual(['tierlist']);
    await expect(section(page).locator('.discussion-post').first()).toContainText('Ten Shadows is too high.');

    // The thread's own stylesheet is on: its section has the rule it draws its line with.
    const rule = await section(page).evaluate(el => getComputedStyle(el).borderTopStyle);
    expect(rule).toBe('solid');
    expect(errors).toEqual([]);
});

test('it sits last, after the personal lists, with no jump button and no REPORT ISSUE', async ({ page }) => {
    await setUp(page, { far: false });
    await page.goto(PAGE, { waitUntil: 'networkidle' });
    await toBottom(page);
    await expect(drawn(page)).toHaveCount(1);
    const place = await page.evaluate(() => {
        const thread = document.getElementById('discussion-section');
        return { last: thread.parentElement.lastElementChild === thread, after: document.getElementById('tier-people-section').compareDocumentPosition(thread) & Node.DOCUMENT_POSITION_FOLLOWING };
    });
    expect(place.last).toBe(true);
    expect(place.after).toBeTruthy();
    await expect(page.locator('#btn-jump-discussion')).toHaveCount(0);
    await expect(page.locator('.page-report-open')).toHaveCount(0);
});

test('a person\'s list hides the thread, and the team\'s shows it again', async ({ page }) => {
    const asked = await setUp(page);
    await page.goto(`${PAGE}?list=guest`, { waitUntil: 'networkidle' });
    await page.waitForSelector('#tier-list-ui .ctl-row');
    await expect(section(page)).toBeHidden();
    await toBottom(page);
    await page.waitForTimeout(300);
    expect(asked, 'a hidden thread never loads').toEqual([]);

    await page.click('[data-list-slug="dogslamloop"]');
    await expect.poll(() => displayed(page), 'shown, though empty until it loads').toBe(true);
    await toBottom(page);
    await expect(drawn(page)).toHaveCount(1);

    await page.click('[data-list-slug="guest"]');
    await expect(section(page)).toBeHidden();
});

test('signed in, POST sends the post under the Tier List\'s page id', async ({ page }) => {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await setUp(page, { signedIn: true, far: false });
    await page.goto(PAGE, { waitUntil: 'networkidle' });
    await toBottom(page);
    const form = section(page).locator('.discussion-composer').first();
    const box = form.locator('.discussion-textarea');
    await expect(box).toHaveAttribute('placeholder', 'Start a discussion about the tier list…');
    await box.fill('Vessel belongs in S.');
    await form.locator('.discussion-submit').click();
    await expect.poll(() => page.evaluate(() => window.__inserts)).toEqual([
        { table: 'page_discussions', rows: [{ page_id: 'tierlist', parent_id: null, body: 'Vessel belongs in S.' }] },
    ]);
    expect(errors).toEqual([]);
});

test('a link to a post opens the thread at once', async ({ page }) => {
    const asked = await setUp(page);
    await page.goto(`${PAGE}#post-p1`, { waitUntil: 'networkidle' });
    await expect(drawn(page)).toHaveCount(1);
    expect(asked).toContain('js/pages/community/discussions');
});

test('with no team list there is no thread, even for a link to a post', async ({ page }) => {
    const asked = await setUp(page, { lists: [PERSON] });
    await page.goto(`${PAGE}#post-p1`, { waitUntil: 'networkidle' });
    await expect(page.locator('#tier-list-ui .ctl-nobody')).toBeVisible();
    // Not displayed at all: an empty section shown would still put the page's gap
    // between sections under the cards.
    expect(await displayed(page)).toBe(false);
    await toBottom(page);
    await page.waitForTimeout(300);
    expect(asked).toEqual([]);
    expect(await page.evaluate(() => window.__threadReads)).toEqual([]);
});
