// The games page (games/index.html): the page above each game's wiki, at its own address
// and reached only by typing it until a second game's wiki is live. A row for each game,
// only JJS's opening anything, then the blog's newest posts and the site's newest
// updates, drawn by the helpers the Blog page and the Main Dashboard use.
const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { expectKeptEnglish } = require('./helpers/translate-marks');

const PAGE = '/games/index.html';
const GAMES = ['Jujutsu Shenanigans', 'Jojo Foolery', 'Allusions 2'];
const UPDATES = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'updates.json'), 'utf8')).changelogs;

const post = (i, over = {}) => ({
    id: `p${i}`, kind: 'blog', status: 'published', title: `Post ${i}`, slug: `post-${i}`, summary: `Summary ${i}`,
    content: [], author_name: 'Deptr', published_at: `2026-12-${String(20 - i).padStart(2, '0')}T00:00:00Z`, ...over,
});

// site_posts answered from rows, newest first as the database orders them; everything
// else goes through. fail: the read errors.
async function mockPosts(page, rows, { fail = false } = {}) {
    await page.addInitScript(({ rows, fail }) => {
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
                    const origFrom = client.from.bind(client);
                    client.from = table => {
                        if (table !== 'site_posts') return origFrom(table);
                        const filters = {};
                        const chain = {
                            select() { return chain; },
                            eq(col, val) { filters[col] = val; return chain; },
                            order() { return chain; },
                            limit(n) { filters.limit = n; return chain; },
                            then(resolve, reject) {
                                window.__postQuery = { ...filters };
                                if (fail) return Promise.resolve({ data: null, error: { message: 'Stopped here.' } }).then(resolve, reject);
                                let data = rows.filter(r => r.status === filters.status && (!filters.kind || r.kind === filters.kind));
                                if (filters.limit) data = data.slice(0, filters.limit);
                                return Promise.resolve({ data, error: null }).then(resolve, reject);
                            },
                        };
                        return chain;
                    };
                    return client;
                };
            },
        });
    }, { rows, fail });
}

async function open(page, rows = [], options) {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await mockPosts(page, rows, options);
    await page.goto(PAGE, { waitUntil: 'networkidle' });
    return errors;
}

test('a row for each game, names kept in English; only JJS opens, to the Main Dashboard', async ({ page }) => {
    const errors = await open(page);
    const rows = page.locator('.games-row');
    await expect(rows.getByRole('heading', { level: 2 })).toHaveText(GAMES);
    await expectKeptEnglish(page, { names: [...GAMES, 'dogslamloop'] });
    for (const name of GAMES.slice(1)) {
        await expect(rows.filter({ hasText: name }).getByRole('button', { name: 'COMING SOON' })).toBeDisabled();
    }
    await expect(rows.getByRole('link')).toHaveCount(1);
    await rows.filter({ hasText: GAMES[0] }).getByRole('link', { name: 'OPEN THE WIKI' }).click();
    await expect(page).toHaveURL(/\/index\.html$/);
    await expect(page.locator('#roster-section')).toBeVisible();
    expect(errors).toEqual([]);
});

test('search engines are asked to leave it out, and the sitemap does not name it', async ({ request }) => {
    const html = await (await request.get(PAGE)).text();
    expect(html).toMatch(/<meta name="robots" content="noindex">/);
    expect(fs.readFileSync(path.join(__dirname, '..', 'sitemap.xml'), 'utf8')).not.toContain('/games/');
});

test('the Blog box lists the newest three posts, each to its own post, and View All opens the Blog', async ({ page }) => {
    const errors = await open(page, [post(1), post(2), post(3, { status: 'draft' }), post(4), post(5), post(6, { kind: 'hotfix' })]);
    const box = page.locator('section', { has: page.getByRole('heading', { name: 'Blog', exact: true }) });
    await expect(box.locator('.post-card-title')).toHaveText(['Post 1', 'Post 2', 'Post 4']);
    expect(await page.evaluate(() => window.__postQuery)).toEqual({ status: 'published', kind: 'blog', limit: 3 });
    await box.getByRole('link', { name: 'Post 2' }).click();
    await expect(page).toHaveURL(/\/blog\.html\?post=post-2$/);
    await page.goto(PAGE, { waitUntil: 'networkidle' });
    await page.locator('section', { has: page.getByRole('heading', { name: 'Blog', exact: true }) }).getByRole('link', { name: 'View All' }).click();
    await expect(page).toHaveURL(/\/blog\.html$/);
    expect(errors).toEqual([]);
});

test('the Blog box says when there is nothing, and when the posts cannot be read', async ({ page }) => {
    await open(page, []);
    const box = page.locator('#games-blog-list');
    await expect(box).toHaveText('Nothing posted yet.');
    await open(page, [post(1)], { fail: true });
    await expect(box).toHaveText('Nothing posted yet.');
});

test('the Site updates box holds the Update Log\'s newest three, and View All opens the Update Log', async ({ page }) => {
    const errors = await open(page);
    const box = page.locator('section', { has: page.getByRole('heading', { name: 'Site updates', exact: true }) });
    const titles = await box.locator('.update-title').evaluateAll(els => els.map(el => el.textContent.trim()));
    expect(titles).toEqual(UPDATES.slice(0, 3).map(u => u.title.replace(/<[^>]*>/g, '').trim()));
    // Each opens to its words, as on the Main Dashboard.
    await box.locator('.update-log-summary').first().click();
    await expect(box.locator('.update-log-body').first()).toBeVisible();
    await box.getByRole('link', { name: 'View All' }).click();
    await expect(page).toHaveURL(/\/systems\/updatelog\/index\.html$/);
    expect(errors).toEqual([]);
});

test('the Site updates box says so when the Update Log cannot be read', async ({ page }) => {
    await page.route('**/data/updates.json*', r => r.fulfill({ status: 500, body: '' }));
    await open(page);
    await expect(page.locator('#games-updates-list')).toHaveText('Could not load the site updates. Try refreshing.');
});

test('on a phone nothing is wider than the screen, and each button spans its row under the name', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, [post(1)]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    for (const name of GAMES) {
        const row = page.locator('.games-row', { hasText: name });
        const [button, heading] = await Promise.all([row.locator('.btn-sys').boundingBox(), row.getByRole('heading').boundingBox()]);
        const inner = await row.evaluate(el => { const s = getComputedStyle(el); return el.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight); });
        expect(button.y, `${name}: the button is under the name`).toBeGreaterThanOrEqual(heading.y + heading.height);
        expect(Math.abs(button.width - inner), `${name}: the button spans the row`).toBeLessThan(2);
    }
    // The two boxes are one above the other.
    const [blog, updates] = await Promise.all(['#games-blog-list', '#games-updates-list'].map(id => page.locator(id).boundingBox()));
    expect(updates.y).toBeGreaterThan(blog.y + blog.height);
});

test('on a wide screen the page is its full width and centred, however little it holds', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await open(page, []);
    const main = page.locator('.games-page');
    const [box, most, middle] = await Promise.all([
        main.boundingBox(),
        main.evaluate(el => parseFloat(getComputedStyle(el).maxWidth)),
        page.evaluate(() => document.documentElement.clientWidth / 2),
    ]);
    expect(Math.abs(box.width - most)).toBeLessThan(1);
    expect(Math.abs(box.x + box.width / 2 - middle)).toBeLessThan(2);
});
