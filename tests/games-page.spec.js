// The games page (games/index.html): the page above each game's wiki, at its own address
// and reached only by typing it until a second game's wiki is live. The wiki's search box
// and account dock, a banner, a row for each game (only JJS opens anything), the News
// timeline (the blog, the Update Log and JJS's versions together), the Contribute and
// Tools boxes, named by page id from navigation.json, and the footer.
const { test, expect } = require('@playwright/test');
const { expectKeptEnglish } = require('./helpers/translate-marks');

const PAGE = '/games/index.html';
const GAMES = ['Jujutsu Shenanigans', 'Jojo Foolery', 'Allusions 2'];
// A frozen page list, so the boxes' test is the test's, not the owner's next rename.
const page_ = (id, name, url) => ({ id, name, url, cms_config: { pageId: id } });
const NAV = {
    'Site Info': [page_('writing_guide', 'Writing Guide', 'systems/writing_guide/index.html'), page_('Forum-Rules', 'Forum Rules', 'systems/forum-rules/index.html')],
    Guides: [page_('starter-guide', 'Starter Guide', 'systems/starter-guide/index.html'), page_('terminologies', 'Terminologies', 'systems/terminologies/index.html')],
    Community: [page_('Create-Tier-List', 'Create Tier List', 'tools/create-tier-list/index.html'), page_('Frame-Counter', 'Frame Counter', 'tools/frame-counter/index.html')],
    Creators: [page_('Editor-Playground', 'Editor Playground', 'tools/editor-playground/index.html')],
};
const GUIDES = ['writing_guide', 'starter-guide', 'terminologies', 'Forum-Rules'];
const TOOLS = ['Frame-Counter', 'Editor-Playground', 'Create-Tier-List'];
const SESSION = { user: { id: '11111111-1111-4111-8111-111111111111', email: 'me@site.test' }, access_token: 't' };

// A frozen Update Log, so the timeline's order is the test's, not the owner's next entry.
const LOG = { changelogs: [
    { date: '12/20/2026', type: 'site', title: 'Update <b>C</b>' },
    { date: '12/05/2026', type: 'site', title: 'Update B' },
    { date: '11/01/2026', type: 'site', title: 'Update A' },
] };
const post = (i, day, over = {}) => ({
    id: `p${i}`, kind: 'blog', status: 'published', title: `Post ${i}`, slug: `post-${i}`, summary: '',
    content: [], author_name: 'Deptr', published_at: `2026-${day}T12:00:00Z`, ...over,
});
const POSTS = [post(1, '12-24'), post(2, '12-10'), post(3, '12-01', { status: 'draft' })];
const VERSIONS = [{ version: 'V1.88', released_at: '2026-12-25T12:00:00+00:00' }, { version: 'V1.87', released_at: '2026-12-12T12:00:00+00:00' }, { version: 'V1.86', released_at: '2026-11-29T12:00:00+00:00' }];

// site_posts, list_game_updates and the session answered from fixtures. fail: the names
// of the sources whose reads error.
async function open(page, { posts = POSTS, versions = VERSIONS, session = null, fail = [], log = LOG, nav = null } = {}) {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/data/updates.json*', r => (fail.includes('log') ? r.fulfill({ status: 500, body: '' }) : r.fulfill({ contentType: 'application/json', body: JSON.stringify(log) })));
    if (nav) await page.route('**/data/navigation.json*', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify(nav) }));
    await page.addInitScript(({ posts, versions, session, fail }) => {
        window.__rpc = [];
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
                    const rpc = client.rpc.bind(client);
                    client.rpc = async (name, params) => {
                        window.__rpc.push({ name, params });
                        if (name !== 'list_game_updates') return rpc(name, params);
                        return fail.includes('games') ? { data: null, error: { message: 'Stopped here.' } } : { data: versions.slice(0, params.p_limit), error: null };
                    };
                    const from = client.from.bind(client);
                    client.from = table => {
                        if (table !== 'site_posts') return from(table);
                        const filters = {};
                        const chain = {
                            select() { return chain; },
                            eq(col, val) { filters[col] = val; return chain; },
                            order() { return chain; },
                            limit(n) { filters.limit = n; return chain; },
                            then(resolve, reject) {
                                if (fail.includes('blog')) return Promise.resolve({ data: null, error: { message: 'Stopped here.' } }).then(resolve, reject);
                                const data = posts.filter(r => r.status === filters.status && r.kind === filters.kind).slice(0, filters.limit);
                                return Promise.resolve({ data, error: null }).then(resolve, reject);
                            },
                        };
                        return chain;
                    };
                    return client;
                };
            },
        });
    }, { posts, versions, session, fail });
    await page.goto(PAGE, { waitUntil: 'networkidle' });
    return errors;
}

const news = page => page.locator('#games-news-list');
const titles = page => news(page).locator('.games-news-title').evaluateAll(els => els.map(el => el.textContent.trim()));
const box = (page, heading) => page.locator('section', { has: page.getByRole('heading', { name: heading, exact: true }) });

test('a row for each game, names kept in English; JJS opens its wiki and its tier list, the others are coming', async ({ page }) => {
    const errors = await open(page);
    const rows = page.locator('.games-row');
    await expect(rows.getByRole('heading', { level: 2 })).toHaveText(GAMES);
    await expectKeptEnglish(page, { names: [...GAMES, 'dogslamloop'] });
    for (const name of GAMES.slice(1)) {
        await expect(rows.filter({ hasText: name }).getByRole('button', { name: 'COMING SOON' })).toBeDisabled();
    }
    // Every picture there is drawn, the owner's own files included.
    expect(await rows.locator('img').evaluateAll(imgs => imgs.map(i => [new URL(i.src).pathname.split('/').pop(), i.complete && i.naturalWidth > 0])))
        .toEqual([['JJS_Icon.webp', true], ['Jojo_Foolery_Icon.webp', true], ['Allusions2_Icon.webp', true]]);
    // Each row is tinted from its own picture, which the stylesheet names a second time.
    expect(await rows.evaluateAll(els => els.map(row => getComputedStyle(row, '::before').backgroundImage.includes(new URL(row.querySelector('img').src).pathname.split('/').pop()))))
        .toEqual([true, true, true]);
    const jjs = rows.filter({ hasText: GAMES[0] });
    await expect(rows.getByRole('link')).toHaveCount(2);
    await jjs.getByRole('link', { name: 'TIER LIST' }).click();
    await expect(page).toHaveURL(/\/systems\/tierlist\/index\.html$/);
    await page.goBack({ waitUntil: 'networkidle' });
    await page.locator('.games-row', { hasText: GAMES[0] }).getByRole('link', { name: 'OPEN THE WIKI' }).click();
    await expect(page).toHaveURL(/\/index\.html$/);
    await expect(page.locator('#roster-section')).toBeVisible();
    expect(errors).toEqual([]);
});

test('the banner wears its picture, white words on it in any theme, and leads to the Forum, Discord and Ko-fi; the footer is there', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('dsl_site_settings', JSON.stringify({ theme: 'light' })));
    const asked = [];
    page.on('response', r => { if (/Dogslamloop_top_banner\.webp/.test(r.url())) asked.push(r.status()); });
    await open(page);
    const hero = page.locator('.games-hero');
    expect(await hero.evaluate(el => getComputedStyle(el).backgroundImage)).toContain('Dogslamloop_top_banner.webp');
    await expect.poll(() => asked).toContain(200);
    expect(await page.evaluate(() => document.documentElement.classList.contains('theme-light')), 'a light theme is on').toBe(true);
    expect(await hero.locator('h1').evaluate(el => getComputedStyle(el).color)).toBe('rgb(255, 255, 255)');
    const welcome = hero.locator('.games-hero-welcome');
    expect(await welcome.evaluate(el => el.innerText.split('\n'))).toEqual(['Welcome to Dogslamloop Wiki', 'A "competitive" community-built place of information for Roblox\'s best fighting games.']);
    expect(await welcome.evaluate(el => getComputedStyle(el).color), 'white in a light theme').toBe('rgb(255, 255, 255)');
    const links = page.locator('.games-hero-links a');
    await expect(links).toHaveText(['FORUM', 'DISCORD', 'KO-FI']);
    expect(await links.evaluateAll(as => as.map(a => [a.getAttribute('href'), a.target]))).toEqual([
        ['../forum.html', ''], ['https://discord.gg/nyTYVCDMBF', '_blank'], ['https://Ko-fi.com/deptr_software_coffee_corner', '_blank'],
    ]);
    const footer = page.locator('#site-footer');
    await expect(footer.getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute('href', '../privacy-policy.html');
    await expect(footer.getByRole('link', { name: 'Terms of Service' })).toHaveAttribute('href', '../terms.html');
});

test('search engines are asked to leave it out', async ({ request }) => {
    const html = await (await request.get(PAGE)).text();
    expect(html).toMatch(/<meta name="robots" content="noindex">/);
});

test('News is the blog, the Update Log and JJS\'s versions in one line, newest first, each to where it is', async ({ page }) => {
    const errors = await open(page);
    expect(await titles(page)).toEqual(['Jujutsu Shenanigans V1.88', 'Post 1', 'Update C', 'Jujutsu Shenanigans V1.87', 'Post 2', 'Update B', 'Jujutsu Shenanigans V1.86', 'Update A']);
    expect(await news(page).locator('.games-news-kind').allTextContents()).toEqual(['Game update', 'Blog', 'Site update', 'Game update', 'Blog', 'Site update', 'Game update', 'Site update']);
    expect(await page.evaluate(() => window.__rpc.filter(c => c.name === 'list_game_updates'))).toEqual([{ name: 'list_game_updates', params: { p_limit: 8 } }]);
    await expectKeptEnglish(page, { names: ['Jujutsu Shenanigans'], root: '#games-news-list' });
    expect(await news(page).locator('time').first().getAttribute('datetime')).toBe('2026-12-25');
    await news(page).getByRole('link', { name: 'Post 1' }).click();
    await expect(page).toHaveURL(/\/blog\.html\?post=post-1$/);
    await page.goBack({ waitUntil: 'networkidle' });
    await news(page).getByRole('link', { name: 'Update C' }).click();
    await expect(page).toHaveURL(/\/systems\/updatelog\/index\.html$/);
    expect(errors).toEqual([]);
});

test('News holds eight at most, and says so when a source or every source fails', async ({ page }) => {
    const many = Array.from({ length: 12 }, (_, i) => ({ version: `V2.${i}`, released_at: `2027-01-${String(20 - i).padStart(2, '0')}T12:00:00+00:00` }));
    await open(page, { versions: many });
    await expect(news(page).locator('.games-news-item')).toHaveCount(8);
    await open(page, { fail: ['games'] });
    expect(await titles(page)).toEqual(['Post 1', 'Update C', 'Post 2', 'Update B', 'Update A']);
    await expect(news(page).locator('li').last()).toHaveText('Some of the news could not be loaded. Try refreshing.');
    await open(page, { fail: ['blog'] });
    expect(await titles(page)).toEqual(['Jujutsu Shenanigans V1.88', 'Update C', 'Jujutsu Shenanigans V1.87', 'Update B', 'Jujutsu Shenanigans V1.86', 'Update A']);
    await expect(news(page).locator('li').last()).toHaveText('Some of the news could not be loaded. Try refreshing.');
    await open(page, { fail: ['games', 'blog', 'log'] });
    await expect(news(page).locator('li')).toHaveText(['Could not load the news. Try refreshing.']);
    await open(page, { posts: [], versions: [], log: { changelogs: [] } });
    await expect(news(page).locator('li')).toHaveText(['No news yet.']);
});

test('Contribute and Tools hold their pages as the page list names them, and a hidden one leaves', async ({ page }) => {
    const pages = Object.values(NAV).flat();
    const named = ids => ids.map(id => pages.find(p => p.id === id)).filter(p => p && !p.isHidden);
    await open(page, { nav: NAV });
    for (const [heading, ids] of [['Contribute', GUIDES], ['Tools', TOOLS]]) {
        const buttons = box(page, heading).locator('.games-buttons a');
        expect(await buttons.evaluateAll(as => as.map(a => [a.textContent, new URL(a.href).pathname])), heading)
            .toEqual(named(ids).map(p => [p.name, `/${p.url}`]));
    }
    // The page list changed under it: one renamed, one hidden.
    const changed = JSON.parse(JSON.stringify(NAV));
    for (const p of Object.values(changed).flat()) {
        if (p.id === 'terminologies') p.name = 'Words We Use';
        if (p.id === 'Frame-Counter') p.isHidden = true;
    }
    await open(page, { nav: changed });
    await expect(box(page, 'Contribute').locator('.games-buttons a', { hasText: 'Words We Use' })).toHaveCount(1);
    expect(await box(page, 'Tools').locator('.games-buttons a').allTextContents()).not.toContain(pages.find(p => p.id === 'Frame-Counter').name);
    await expect(box(page, 'Tools').locator('.games-buttons a')).toHaveCount(named(TOOLS).length - 1);
});

test('signed out, Contribute and the dock offer to sign in and open the box; signed in, Contribute does not', async ({ page }) => {
    await open(page);
    const line = page.locator('#games-sign-in');
    await expect(line).toBeVisible();
    await line.getByRole('button', { name: 'SIGN IN' }).click();
    await expect(page.locator('#auth-modal-overlay')).toBeVisible();
    await page.keyboard.press('Escape');
    await page.locator('#dock-btn-auth').click();
    await expect(page.locator('#auth-modal-overlay')).toBeVisible();
    await page.keyboard.press('Escape');
    await page.locator('#dock-btn-settings').click();
    await expect(page.locator('#site-settings-overlay')).toBeVisible();
    await open(page, { session: SESSION });
    await expect(page.locator('#dock-btn-auth')).toBeVisible();
    await expect(line).toBeHidden();
});

test('Jojo Foolery\'s wordmark takes its name\'s place, drawn in the name\'s own colour in a dark theme and a light one', async ({ page }) => {
    const asked = [];
    page.on('response', r => { if (/Jojo_Foolery_Logo\.webp/.test(r.url())) asked.push(r.status()); });
    const inks = [];
    for (const theme of ['', 'light']) {
        if (theme) await page.addInitScript(t => localStorage.setItem('dsl_site_settings', JSON.stringify({ theme: t })), theme);
        const errors = await open(page);
        const row = page.locator('.games-row', { hasText: 'Jojo Foolery' });
        await expect(row.getByRole('heading', { level: 2 })).toHaveAccessibleName('Jojo Foolery');
        const mark = row.locator('.games-wordmark');
        await expect(mark).toBeVisible();
        const drawn = await mark.evaluate(el => ({
            mask: getComputedStyle(el).maskImage,
            fill: getComputedStyle(el).backgroundColor,
            ink: getComputedStyle(el.closest('h2')).color,
            wide: el.getBoundingClientRect().width / el.getBoundingClientRect().height,
        }));
        expect(drawn.mask).toContain('Jojo_Foolery_Logo.webp');
        expect(drawn.fill, `${theme || 'dark'}: the name's colour`).toBe(drawn.ink);
        expect(drawn.wide, 'as wide for its height as the picture').toBeCloseTo(640 / 145, 1);
        inks.push(drawn.ink);
        expect(errors).toEqual([]);
    }
    expect(inks[0], 'the light theme gives it another colour').not.toBe(inks[1]);
    await expect.poll(() => asked).toContain(200);
});

// The Default look lifts a card under the pointer, which makes the card a layer of its
// own, so a list hanging out of it would draw under the cards after it.
test('the search list stays over the cards after it while the pointer is on its card, wide and narrower', async ({ page }) => {
    for (const width of [1400, 1100]) {
        await page.setViewportSize({ width, height: 1000 });
        await open(page);
        const card = page.locator('.games-account');
        const input = card.locator('#site-search-input');
        await input.fill('wa');
        await expect(page.locator('#site-search-results .site-search-hit').first()).toBeVisible();
        await input.hover();
        await expect.poll(() => card.evaluate(el => getComputedStyle(el).transform), 'the card is lifted').not.toBe('none');
        const seen = await page.evaluate(() => {
            const bottom = document.querySelector('.games-account').getBoundingClientRect().bottom;
            const hits = [...document.querySelectorAll('#site-search-results .site-search-hit')]
                .map(hit => ({ hit, r: hit.getBoundingClientRect() }))
                .filter(({ r }) => r.top > bottom && r.bottom < innerHeight);
            return {
                below: hits.length,
                under: hits.filter(({ hit, r }) => !hit.contains(document.elementFromPoint(r.left + 20, r.top + r.height / 2))).map(({ hit }) => hit.textContent.trim()),
            };
        });
        expect(seen.below, `${width}px: suggestions hang below the card`).toBeGreaterThan(0);
        expect(seen.under, `${width}px: no suggestion under another card`).toEqual([]);
    }
});

test('the search box finds a character and leads to their page', async ({ page }) => {
    await open(page);
    // The search index is the real one, so the character is too, read where the page reads it.
    const character = await page.evaluate(async () => (await (await fetch(`${window.getRootPath()}data/navigation.json`)).json()).Characters[0]);
    const input = page.locator('.games-account #site-search-input');
    await input.fill(character.name);
    const result = page.locator('#site-search-results a').first();
    await expect(result).toBeVisible();
    await result.click();
    await expect.poll(() => new URL(page.url()).pathname).toContain('/' + character.url.replace(/index\.html$/, ''));
});

test('on a phone nothing is wider than the screen, a row\'s buttons span it under the name, and the boxes stack', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    for (const name of GAMES) {
        const row = page.locator('.games-row', { hasText: name });
        const [links, heading] = await Promise.all([row.locator('.games-row-links').boundingBox(), row.getByRole('heading').boundingBox()]);
        const inner = await row.evaluate(el => { const s = getComputedStyle(el); return el.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight); });
        expect(links.y, `${name}: the buttons are under the name`).toBeGreaterThanOrEqual(heading.y + heading.height);
        expect(Math.abs(links.width - inner), `${name}: the buttons span the row`).toBeLessThan(2);
    }
    // The search box and account first, then the games, News and the boxes.
    const [account, games, newsBox, contribute] = await Promise.all([page.locator('.games-account').boundingBox(), page.locator('.games-list').boundingBox(), box(page, 'News').boundingBox(), box(page, 'Contribute').boundingBox()]);
    expect(games.y).toBeGreaterThan(account.y + account.height);
    expect(newsBox.y).toBeGreaterThan(games.y + games.height);
    expect(contribute.y).toBeGreaterThan(newsBox.y + newsBox.height);
});

test('wide, News is left of the games and search, account and the boxes right; narrower, they go across the top', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1000 });
    await open(page);
    const where = () => Promise.all([box(page, 'News'), page.locator('.games-list'), box(page, 'Contribute'), page.locator('.games-account')].map(l => l.boundingBox()));
    let [left, middle, right, account] = await where();
    expect(left.x + left.width).toBeLessThanOrEqual(middle.x);
    expect(middle.x + middle.width).toBeLessThanOrEqual(right.x);
    expect(Math.abs(left.y - middle.y) + Math.abs(account.y - middle.y), 'one row').toBeLessThan(2);
    expect(Math.abs(account.x - right.x), 'search and account over the boxes').toBeLessThan(2);
    expect(right.y - (account.y + account.height), 'right under them').toBeLessThan(40);
    expect(middle.width, 'the games clearly the widest').toBeGreaterThan(1.5 * Math.max(left.width, right.width));
    await page.setViewportSize({ width: 1100, height: 1000 });
    [left, middle, right, account] = await where();
    expect(middle.y, 'the games under search and account').toBeGreaterThan(account.y + account.height);
    expect(left.y).toBeGreaterThan(middle.y + middle.height);
    expect(right.y).toBeGreaterThan(middle.y + middle.height);
    expect(left.x + left.width).toBeLessThanOrEqual(right.x);
});

test('the site\'s name is drawn in Finger Paint, in either look and whatever title font is picked', async ({ page }) => {
    for (const settings of [{}, { look: 'classic' }, { fontTitle: 'mono' }]) {
        await page.addInitScript(s => localStorage.setItem('dsl_site_settings', JSON.stringify(s)), settings);
        await open(page);
        const title = page.locator('.games-hero h1');
        expect(await title.evaluate(el => getComputedStyle(el).fontFamily), JSON.stringify(settings)).toMatch(/^"?Finger-Paint/);
        expect(await page.evaluate(async () => { await document.fonts.ready; return document.fonts.check('48px "Finger-Paint"', 'dogslamloop'); }), 'the face loaded').toBe(true);
    }
});

test('Allusions 2\'s name is drawn in Roboto Condensed bold italic, in either look and whatever title font is picked', async ({ page }) => {
    const asked = [];
    page.on('response', r => { if (/RobotoCondensed-BoldItalic-Latin\.woff2/.test(r.url())) asked.push(r.status()); });
    for (const settings of [{}, { look: 'classic' }, { fontTitle: 'mono' }]) {
        await page.addInitScript(s => localStorage.setItem('dsl_site_settings', JSON.stringify(s)), settings);
        const errors = await open(page);
        const name = page.locator('.games-row', { hasText: 'Allusions 2' }).getByRole('heading', { level: 2 });
        const drawn = await name.evaluate(async el => {
            await document.fonts.ready;
            const cs = getComputedStyle(el);
            // check() answers true for a family no @font-face names, so the face itself is read.
            const face = [...document.fonts].find(f => f.family.replace(/"/g, '') === 'Roboto Condensed' && f.style === 'italic');
            return { family: cs.fontFamily, style: cs.fontStyle, weight: cs.fontWeight, face: face && face.status };
        });
        expect(drawn, JSON.stringify(settings)).toEqual({ family: expect.stringMatching(/^"?Roboto Condensed/), style: 'italic', weight: '700', face: 'loaded' });
        expect(errors).toEqual([]);
    }
    expect(asked).toContain(200);
});

test('on a wide screen the page is its full width and centred, however little it holds', async ({ page }) => {
    await page.setViewportSize({ width: 1800, height: 900 });
    await open(page, { posts: [], versions: [], log: { changelogs: [] } });
    const main = page.locator('.games-page');
    const [mainBox, most, middle] = await Promise.all([
        main.boundingBox(),
        main.evaluate(el => parseFloat(getComputedStyle(el).maxWidth)),
        page.evaluate(() => document.documentElement.clientWidth / 2),
    ]);
    expect(Math.abs(mainBox.width - most)).toBeLessThan(1);
    expect(Math.abs(mainBox.x + mainBox.width / 2 - middle)).toBeLessThan(2);
});
