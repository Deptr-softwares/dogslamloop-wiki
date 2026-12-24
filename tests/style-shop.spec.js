// The style shop: a look somebody shared is tried on over the whole site, kept or put
// back, and nothing a stranger wrote gets past the checks on the way in. The database's
// half (who may read a waiting style, who may approve one) is out of reach here: it is
// probed on a real database, as the supabase-migration skill says.
const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');

const ME = '11111111-1111-4111-8111-111111111111';
const SESSION = { user: { id: ME, email: 'me@site.test' }, access_token: 't' };
const ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const COLORS = '#101820 #1c2733 #f2f2f2 #ff7a59';
const DUSTY = fs.readFileSync(path.join(__dirname, '..', 'style', 'own', 'dusty.css'), 'utf8').replace(/\r\n/g, '\n').trim();

const style = (over = {}) => ({
    thread_id: ID, title: 'Night Shift', author_name: 'Kai', is_mine: false, settings: { look: 'classic', theme: 'custom', colors: COLORS },
    css_size: null, css: null, status: 'live', review_note: '', picture: null, replies: 2, updated_at: '2026-12-20T10:00:00.123456+00:00', ...over,
});

async function open(page, url, { styles = [], thread = null, session = null, role = null, answers = {} } = {}) {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(({ styles, thread, session, role, answers }) => {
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
                        window.__calls.push({ name, params });
                        if (answers[name]) return answers[name];
                        if (name === 'list_styles') return { data: styles.filter(s => params.p_status === 'live' || s.status === 'waiting'), error: null };
                        return { data: [], error: null };
                    };
                    const rowsOf = { shared_styles: styles, forum_threads: thread ? [thread] : [], user_roles: role ? [{ user_id: session && session.user.id, role, can_moderate: false }] : [] };
                    client.from = name => {
                        let rows = rowsOf[name] || [];
                        const q = new Proxy({}, { get(_t, prop) {
                            if (prop === 'then') return resolve => resolve({ data: rows, error: null });
                            if (prop === 'single' || prop === 'maybeSingle') return async () => ({ data: rows[0] || null, error: null });
                            // A row asked for by its post is that post's.
                            if (prop === 'eq') return (column, value) => { if (column === 'thread_id') rows = rows.filter(r => r.thread_id === value); return q; };
                            return () => q;
                        } });
                        return q;
                    };
                    return client;
                };
            },
        });
    }, { styles, thread, session, role, answers });
    await page.goto(url, { waitUntil: 'networkidle' });
    return errors;
}

const cardOf = (page, name) => page.locator('.style-card', { has: page.getByRole('heading', { name, exact: true }) });
const bar = page => page.locator('#style-bar');
const press = (page, name) => bar(page).getByRole('button', { name }).click();
const drawn = page => page.evaluate(() => ({
    classic: document.documentElement.classList.contains('look-classic'),
    still: document.documentElement.classList.contains('reduce-motion'),
    page: getComputedStyle(document.documentElement).getPropertyValue('--bg-main').trim(),
}));
const kept = page => page.evaluate(() => ({ ...JSON.parse(localStorage.getItem('dsl_site_settings') || '{}'), css: localStorage.getItem('dsl_own_css') }));

test('a style is tried on, stays over the next pages with its bar, and PUT MINE BACK brings the old look back', async ({ page }) => {
    const errors = await open(page, '/style-shop.html', { styles: [style()] });
    await page.evaluate(() => {
        window.siteSettings.set('theme', 'shadow');
        window.siteSettings.set('fontBody', 'serif');
        window.siteSettings.set('countVisits', false);
        localStorage.setItem('dsl_own_css', '.mine { color: red; }');
        window.siteSettings.set('ownCss', true);
        window.siteSettings.set('ownCssName', 'mine.css');
    });
    const before = await drawn(page);
    const mine = await kept(page);

    await expect(cardOf(page, 'Night Shift').locator('.style-card-holds')).toHaveText('Classic look · Own colors');
    await cardOf(page, 'Night Shift').getByRole('button', { name: 'Try Night Shift' }).click();
    await expect(bar(page)).toBeVisible();
    await expect(bar(page)).toContainText('You are trying Night Shift.');
    expect(await drawn(page)).toMatchObject({ classic: true, page: '#101820' });
    // Only the look changes hands: the old stylesheet is off, and what is not a look stays.
    expect(await kept(page)).toMatchObject({ css: null, ownCss: false, fontBody: '', countVisits: false });

    await page.goto('/privacy-policy.html', { waitUntil: 'networkidle' });
    await expect(bar(page)).toContainText('You are trying Night Shift.');
    expect((await drawn(page)).page).toBe('#101820');

    await press(page, 'PUT MINE BACK');
    await expect(bar(page)).toHaveCount(0);
    expect(await drawn(page)).toEqual(before);
    const back = await kept(page);
    Object.keys(mine).forEach(key => expect(back[key], key).toEqual(mine[key]));
    await page.reload({ waitUntil: 'networkidle' });
    await expect(bar(page)).toHaveCount(0);
    expect(errors).toEqual([]);
});

test('KEEP IT keeps the style and takes the bar away, and the shop can still bring the old look back', async ({ page }) => {
    await open(page, '/style-shop.html', { styles: [style()] });
    await page.evaluate(() => window.siteSettings.set('theme', 'shadow'));
    await expect(page.locator('.style-shop-back')).toBeHidden();
    await cardOf(page, 'Night Shift').getByRole('button', { name: 'Try Night Shift' }).click();
    await press(page, 'KEEP IT');
    await expect(bar(page)).toHaveCount(0);
    await page.reload({ waitUntil: 'networkidle' });
    await expect(bar(page)).toHaveCount(0);
    expect(await kept(page)).toMatchObject({ theme: 'custom', look: 'classic' });

    await page.getByRole('button', { name: 'PUT IT BACK' }).click();
    await expect(page.locator('.style-shop-back')).toBeHidden();
    expect(await kept(page)).toMatchObject({ theme: 'shadow', look: 'default' });
});

test('a second style tried before the first is settled goes back to the person\'s own look', async ({ page }) => {
    await open(page, '/style-shop.html', { styles: [style()] });
    await page.evaluate(() => window.siteSettings.set('theme', 'brown-paper'));
    await cardOf(page, 'Night Shift').getByRole('button', { name: 'Try Night Shift' }).click();
    await cardOf(page, 'Dusty').getByRole('button', { name: 'Try Dusty' }).click();
    await expect(bar(page)).toContainText('You are trying Dusty.');
    expect(await kept(page)).toMatchObject({ css: DUSTY, ownCss: true, look: 'classic', theme: '', motionOff: true });
    expect((await drawn(page)).still).toBe(true);
    await press(page, 'PUT MINE BACK');
    expect(await kept(page)).toMatchObject({ theme: 'brown-paper', ownCss: false, css: null, motionOff: false });
    expect((await drawn(page)).still).toBe(false);
});

test('a style cannot hide the bar, turn movement back on, or bring a value the site does not know', async ({ page }) => {
    const css = 'html body, #style-bar, #style-bar * { display: none !important; opacity: 0 !important; transform: scale(0) !important; }\n* { pointer-events: none !important; }';
    await open(page, '/style-shop.html', { styles: [style({ css, css_size: css.length, settings: { motionOff: false, countVisits: false, theme: '../evil', fontBody: 'x', look: 'classic', colors: COLORS, nonsense: 'y' } })] });
    await page.evaluate(() => window.siteSettings.set('motionOff', true));
    await cardOf(page, 'Night Shift').getByRole('button', { name: 'Try Night Shift' }).click();
    const button = bar(page).getByRole('button', { name: 'PUT MINE BACK' });
    await expect(button).toBeVisible();
    const now = await kept(page);
    expect(now).toMatchObject({ motionOff: true, look: 'classic', theme: '', fontBody: '', colors: '' });
    expect(now.countVisits).toBeUndefined();
    expect(now).not.toHaveProperty('nonsense');
    await button.click();
    await expect(page.locator('#style-shop-root')).toBeVisible();
    expect(await kept(page)).toMatchObject({ css: null, motionOff: true, look: 'default' });
});

test('a stylesheet that breaks a rule is refused, and one with another website\'s pictures asks first', async ({ page }) => {
    const bad = '@import "https://evil.example/a.css"; p { color: red; }';
    const pictures = 'body { background: url(https://pictures.example/a.png); }';
    const asked = [];
    await page.route(/example/, r => { asked.push(r.request().url()); return r.abort(); });
    await open(page, '/style-shop.html', { styles: [style({ css: bad, css_size: bad.length })] });
    await cardOf(page, 'Night Shift').getByRole('button', { name: 'Try Night Shift' }).click();
    await expect(cardOf(page, 'Night Shift').locator('.style-card-note')).toContainText('cannot be used');
    await expect(bar(page)).toHaveCount(0);

    await open(page, '/style-shop.html', { styles: [style({ css: pictures, css_size: pictures.length })] });
    await cardOf(page, 'Night Shift').getByRole('button', { name: 'Try Night Shift' }).click();
    const box = page.getByRole('dialog');
    await expect(box).toContainText('pictures.example');
    expect(asked).toEqual([]);
    await box.getByRole('button', { name: 'CANCEL' }).click();
    expect((await kept(page)).css).toBeNull();
    await expect(bar(page)).toHaveCount(0);
    await cardOf(page, 'Night Shift').getByRole('button', { name: 'Try Night Shift' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'TRY IT' }).click();
    await expect(bar(page)).toBeVisible();
    expect((await kept(page)).css).toBe(pictures);
});

test('words on a card are text, its picture is only ever the wiki\'s, and one\'s own waiting style says so', async ({ page }) => {
    const errors = await open(page, '/style-shop.html', { styles: [
        style({ title: '<img src=x onerror="window.__xss=1">', picture: 'https://evil.example/x.png' }),
        style({ title: 'Mine', status: 'waiting', is_mine: true, css_size: 2048, picture: `${ME}/card.webp` }),
    ] });
    await expect(page.locator('.style-card')).toHaveCount(3);
    await expect(page.locator('.style-card-name').nth(1)).toHaveText('<img src=x onerror="window.__xss=1">');
    await expect(page.locator('.style-card-picture')).toHaveCount(1);
    await expect(cardOf(page, 'Mine').locator('.style-card-picture')).toHaveAttribute('src', /\/discussion-media\//);
    await expect(cardOf(page, 'Mine')).toContainText('Stylesheet, 2.0 KB');
    await expect(cardOf(page, 'Mine').locator('.style-card-note')).toContainText('Waiting for a reviewer');
    expect(await page.evaluate(() => window.__xss)).toBeUndefined();
    expect(errors).toEqual([]);
});

test('on a phone the bar leaves the bottom row in reach, also when the style makes that row tall', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const css = '#mobile-bottom-bar { height: 3000px !important; }';
    await open(page, '/style-shop.html', { styles: [style(), style({ title: 'Tall', thread_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', css, css_size: css.length })] });
    await cardOf(page, 'Night Shift').getByRole('button', { name: 'Try Night Shift' }).click();
    await expect(bar(page)).toBeVisible();
    await page.locator('#mobile-bottom-bar [data-bottom="settings"]').click({ timeout: 5000 });
    await page.locator('#site-settings-overlay').getByRole('button', { name: 'CLOSE' }).click();
    await cardOf(page, 'Tall').getByRole('button', { name: 'Try Tall' }).click();
    await expect(bar(page)).toContainText('Tall');
    expect(await page.locator('#mobile-bottom-bar').evaluate(row => row.offsetHeight)).toBeGreaterThan(2000);
    await press(page, 'PUT MINE BACK');
    await expect(bar(page)).toHaveCount(0);
});

test('a card without a picture shows the colors its style brings, never the reader\'s own', async ({ page }) => {
    await open(page, '/style-shop.html', { styles: [style(), style({ title: 'Paper', settings: { theme: 'brown-paper' } }), style({ title: 'Letters', settings: { fontBody: 'serif' } }), style({ title: 'Shade', settings: { theme: 'shadow' } })] });
    const stripes = name => cardOf(page, name).locator('.style-card-stripes > span').evaluateAll(all => all.map(s => getComputedStyle(s).backgroundColor));
    expect(await stripes('Night Shift')).toEqual(['rgb(16, 24, 32)', 'rgb(28, 39, 51)', 'rgb(242, 242, 242)', 'rgb(255, 122, 89)']);
    // Also while another theme is on.
    await page.evaluate(() => window.siteSettings.set('theme', 'light'));
    expect((await stripes('Shade'))[0]).toBe('rgb(0, 0, 0)');
    // Worn, the page takes the color its card showed first.
    const [paper] = await stripes('Paper');
    await cardOf(page, 'Paper').getByRole('button', { name: 'Try Paper' }).click();
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe(paper);
    expect(await stripes('Night Shift')).toHaveLength(4);
    await expect(cardOf(page, 'Letters').locator('.style-card-stripes')).toHaveText('No picture yet');
    await expect(cardOf(page, 'Dusty').locator('.style-card-holds')).toHaveText('Classic look · Stylesheet · No animations');
});

test('SHARE MY STYLE sends the look that is on, and nothing that is not a look', async ({ page }) => {
    await open(page, '/style-shop.html', { session: SESSION, answers: { share_style: { data: null, error: { message: 'Stopped here.' } } } });
    await page.getByRole('button', { name: 'SHARE MY STYLE' }).click();
    const look = page.locator('.style-share-look');
    await expect(look).toContainText('There is nothing to share yet');
    await page.evaluate(() => window.openSiteSettings());
    const settings = page.locator('#site-settings-overlay');
    await settings.getByLabel('Light', { exact: true }).check();
    await settings.locator('[data-settings-tab="other"]').click();
    await settings.getByLabel('Count my visits').uncheck();
    await settings.locator('[data-settings-tab="custom"]').click();
    await settings.getByLabel('Your CSS').fill('p { color: teal; }');
    await settings.getByRole('button', { name: 'SAVE', exact: true }).click();
    await settings.getByRole('button', { name: 'CLOSE' }).click();
    await page.locator('.forum-title-input').fill('Teal Deal');
    await expect(look).toContainText('Light theme · Stylesheet, 0.1 KB');
    await expect(look).toContainText('waits for a reviewer');
    await page.locator('#style-shop-root textarea').fill('Hello');
    await page.getByRole('button', { name: 'SHARE IT' }).click();
    await expect(page.locator('#style-shop-root')).toContainText('Stopped here.');
    const sent = await page.evaluate(() => window.__calls.find(c => c.name === 'share_style').params);
    expect(sent).toEqual({ p_title: 'Teal Deal', p_body: 'Hello', p_images: [], p_settings: { theme: 'light' }, p_css: 'p { color: teal; }' });
});

test('Dusty comes with the site: it draws its own page and asks nothing of another website', async ({ page }) => {
    const outside = [];
    page.on('request', r => { const { host, protocol } = new URL(r.url()); if (/^http/.test(protocol) && !/^localhost|supabase\.co$|jsdelivr\.net$|umami\.is$/.test(host)) outside.push(r.url()); });
    await open(page, '/style-shop.html');
    await page.route('**/style/own/dusty.css', r => r.fulfill({ status: 503, contentType: 'text/css', body: 'p { color: red; }' }));
    await cardOf(page, 'Dusty').getByRole('button', { name: 'Try Dusty' }).click();
    await expect(cardOf(page, 'Dusty').locator('.style-card-note')).toContainText('Could not load');
    await expect(bar(page)).toHaveCount(0);
    await page.unroute('**/style/own/dusty.css');
    await cardOf(page, 'Dusty').getByRole('button', { name: 'Try Dusty' }).click();
    await expect(bar(page)).toBeVisible();

    await page.goto('/characters/Template/index.html', { waitUntil: 'networkidle' });
    const look = await page.evaluate(() => {
        const banner = getComputedStyle(document.querySelector('.site-layout'), '::before');
        return { tabs: getComputedStyle(document.querySelector('.btn-manga-slanted')).transform, rows: getComputedStyle(document.querySelector('.character-nav')).flexWrap, tall: parseFloat(banner.height), torn: banner.maskImage };
    });
    expect(look).toMatchObject({ tabs: 'none', rows: 'wrap' });
    expect(look.tall).toBeGreaterThan(100);
    expect(look.torn).toContain('data:image/svg+xml');
    expect(outside).toEqual([]);
});

test('a Forum post in Style offers its style, and its author can put the look on now in its place', async ({ page }) => {
    const thread = { id: ID, title: 'Night Shift', tag: 'Style', source: 'site', author_id: ME, author_name: 'Me', discord_author_handle: null, status: 'visible', created_at: '2026-12-20T10:00:00Z' };
    await open(page, `/forum.html?post=${ID}`, { styles: [style()], thread, session: SESSION, answers: { update_my_style: { data: 'live', error: null } } });
    const panel = page.locator('.style-panel');
    await expect(panel.locator('.style-card-holds')).toHaveText('Classic look · Own colors');
    await page.evaluate(() => window.siteSettings.set('theme', 'shadow'));
    await panel.getByRole('button', { name: 'UPDATE IT' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'UPDATE IT' }).click();
    await expect.poll(() => page.evaluate(() => window.__calls.filter(c => c.name === 'update_my_style').map(c => c.params))).toEqual([{ p_thread_id: ID, p_settings: { theme: 'shadow' }, p_css: '' }]);
    await panel.getByRole('button', { name: 'Try Night Shift' }).click();
    await expect(bar(page)).toContainText('You are trying Night Shift.');
    // The post keeps its category: the database refuses any other for it.
    await page.getByRole('button', { name: 'EDIT', exact: true }).click();
    await expect(page.locator('.forum-edit-form select option')).toHaveText(['Style']);
});

test('the Overseer reads a waiting stylesheet as text, and approves the version it read', async ({ page }) => {
    const css = 'p { color: teal; }</textarea><img src=x onerror="window.__xss=1">';
    const errors = await open(page, '/overseer.html', { styles: [style({ css, css_size: css.length, status: 'waiting' })], session: SESSION, role: 'reviewer', answers: { review_style: { data: 'Style approved.', error: null } } });
    await page.locator('[data-queue-tab="styles"]').click();
    const card = page.locator('#style-queue-container .report-card');
    await expect(card.locator('textarea')).toHaveValue(css);
    await expect(card.locator('a')).toHaveAttribute('href', `forum.html?post=${ID}`);
    await expect(page.locator('[data-queue-count="styles"]')).toHaveText('1');
    await card.getByRole('button', { name: 'APPROVE' }).click();
    await expect.poll(() => page.evaluate(() => window.__calls.filter(c => c.name === 'review_style').map(c => c.params)))
        .toEqual([{ p_thread_id: ID, p_approve: true, p_note: '', p_updated_at: '2026-12-20T10:00:00.123456+00:00' }]);
    expect(await page.evaluate(() => window.__xss)).toBeUndefined();
    expect(errors).toEqual([]);
});
