// The badges found on the site (site_account.js, earnBadge): Boom!, Spooky Season, Lost,
// Slow Motion and Konami Code, hidden until earned, and Full Roster and Tourist for
// visiting. Each is found in the browser and claimed through claim_badge(); one found
// signed out waits in localStorage for the next sign-in. Which pages someone opened
// stays in the browser: only claim_badge() with the badge's id leaves it.
//
// Postgres is out of reach here: claim_badge() is probed on a local and a preview
// database. Every request is answered at the network, so these see what is sent.
const { test, expect } = require('@playwright/test');
const { CLIP, serveClips } = require('./helpers/clip');

function signIn(page, id = 'u-me') {
    return page.addInitScript((userId) => {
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
                    const session = { access_token: 'signed-in-token', user: { id: userId, email: 'me@example.test', user_metadata: {}, app_metadata: {}, identities: [] } };
                    client.auth.getSession = async () => ({ data: { session } });
                    client.auth.getUser = async () => ({ data: { user: session.user }, error: null });
                    client.auth.onAuthStateChange = () => ({ data: { subscription: { unsubscribe() {} } } });
                    return client;
                };
            },
        });
    }, id);
}

const json = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
const NAMES = { boom: 'Boom!', 'spooky-season': 'Spooky Season', lost: 'Lost', 'slow-motion': 'Slow Motion', 'konami-code': 'Konami Code', 'full-roster': 'Full Roster', tourist: 'Tourist' };

// Every request answered; claim_badge() records what it was asked and answers the name.
async function serve(page, { refuse = false } = {}) {
    const claims = [];
    await page.route('**/rest/v1/**', route => json(route, []));
    await page.route('**/rest/v1/rpc/check_my_badges*', route => route.fulfill({ status: 204, body: '' }));
    await page.route('**/rest/v1/rpc/claim_badge*', async (route) => {
        const asked = route.request().postDataJSON();
        claims.push(asked.badge_id);
        if (refuse) return json(route, { code: '42501', message: 'Permission denied: this account cannot earn badges.' }, 403);
        return json(route, NAMES[asked.badge_id] || null);
    });
    return claims;
}

const stored = (page, key) => page.evaluate(k => JSON.parse(localStorage.getItem(k) || 'null'), key);

test('Boomcat on the Main Dashboard: a click finds Boom!, claimed once, with a toast', async ({ page }) => {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await signIn(page);
    const claims = await serve(page);
    await page.goto('/index.html', { waitUntil: 'networkidle' });
    const boomcat = page.locator('[data-found-badge="boom"]');
    await boomcat.scrollIntoViewIfNeeded();
    await boomcat.click();
    await expect.poll(() => claims).toEqual(['boom']);
    await expect(page.locator('.site-toast', { hasText: 'Badge earned: Boom!' })).toBeVisible();
    await boomcat.click();
    await page.waitForTimeout(300);
    expect(claims, 'claimed, so not asked again').toEqual(['boom']);
    expect(await stored(page, 'dsl_badges_claimed_u-me')).toEqual(['boom']);
    expect(errors).toEqual([]);
});

test('the Konami Code finds its badge on the Main Dashboard and nowhere else', async ({ page }) => {
    await signIn(page);
    const claims = await serve(page);
    const code = ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'b', 'a'];
    await page.goto('/forum.html', { waitUntil: 'networkidle' });
    for (const key of code) await page.keyboard.press(key);
    await page.waitForTimeout(300);
    expect(claims).toEqual([]);
    await page.goto('/index.html', { waitUntil: 'networkidle' });
    // One key wrong, then the whole code.
    for (const key of [...code.slice(0, 9), 'x']) await page.keyboard.press(key);
    await page.waitForTimeout(200);
    expect(claims).toEqual([]);
    for (const key of code) await page.keyboard.press(key);
    await expect.poll(() => claims).toEqual(['konami-code']);
});

test('the Shadow theme with the orange accent finds Spooky Season the moment both are picked', async ({ page }) => {
    await signIn(page);
    const claims = await serve(page);
    await page.goto('/forum.html', { waitUntil: 'networkidle' });
    await page.evaluate(() => window.siteSettings.set('theme', 'shadow'));
    await page.waitForTimeout(200);
    expect(claims, 'Shadow alone is not it').toEqual([]);
    await page.evaluate(() => window.siteSettings.set('accent', 'orange'));
    await expect.poll(() => claims).toEqual(['spooky-season']);
});

test('a page that is not there finds Lost', async ({ page }) => {
    await signIn(page);
    const claims = await serve(page);
    await page.goto('/404.html', { waitUntil: 'networkidle' });
    await expect.poll(() => claims).toEqual(['lost']);
});

test('a clip at 0.25x in the video pop-up finds Slow Motion', async ({ page }) => {
    await signIn(page);
    await serveClips(page);
    const claims = await serve(page);
    await page.goto('/characters/Template/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof window.openWikiVideoModal === 'function' && typeof window.initLazyMedia === 'function');
    await page.evaluate((url) => {
        const host = document.createElement('div');
        host.id = 'clip-host';
        Object.assign(host.style, { position: 'fixed', top: '0', left: '0', width: '320px', zIndex: '10000' });
        host.innerHTML = window.wikiClipHTML(url);
        document.body.appendChild(host);
    }, CLIP);
    await page.locator('#clip-host .wiki-clip-open').click();
    const player = page.locator('#wiki-video-modal [data-wiki-player]');
    const pick = async (label) => {
        await player.getByRole('combobox', { name: 'Speed' }).click();
        await player.getByRole('option', { name: label, exact: true }).click();
    };
    await pick('0.5x');
    await page.waitForTimeout(200);
    expect(claims).toEqual([]);
    await pick('0.25x');
    await expect.poll(() => claims).toEqual(['slow-motion']);
});

test('found signed out, it waits in the browser and is claimed at the next sign-in', async ({ page, context }) => {
    const claims = await serve(page);
    await page.goto('/index.html', { waitUntil: 'networkidle' });
    const boomcat = page.locator('[data-found-badge="boom"]');
    await boomcat.scrollIntoViewIfNeeded();
    await boomcat.click();
    await expect.poll(() => stored(page, 'dsl_found_badges')).toEqual(['boom']);
    expect(claims, 'nothing leaves the browser signed out').toEqual([]);

    const later = await context.newPage();
    await signIn(later);
    const claimed = await serve(later);
    await later.goto('/forum.html', { waitUntil: 'networkidle' });
    await expect.poll(() => claimed).toEqual(['boom']);
    await expect.poll(() => stored(later, 'dsl_found_badges')).toEqual([]);
});

test('an account that cannot earn badges is answered once and not asked again', async ({ page }) => {
    await signIn(page);
    const claims = await serve(page, { refuse: true });
    await page.goto('/404.html', { waitUntil: 'networkidle' });
    await expect.poll(() => claims).toEqual(['lost']);
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForTimeout(300);
    expect(claims).toEqual(['lost']);
});

// The sidebar's pages, read in the page from the same list the site reads, so a page the
// owner adds is not a test to edit.
async function sidebar(page) {
    await page.goto('/forum.html', { waitUntil: 'networkidle' });
    return page.evaluate(async () => {
        const nav = await window.fetchNavigationData();
        const ids = list => (list || []).map(e => e && e.cms_config && e.cms_config.pageId).filter(Boolean);
        const urls = Object.fromEntries(Object.values(nav).flat().filter(e => e.cms_config).map(e => [e.cms_config.pageId, e.url]));
        return { characters: ids(nav.Characters), everything: ids(Object.values(nav).flat()), urls };
    });
}

test('opening the last character page finds Full Roster alone; the last page of all, Tourist', async ({ page }) => {
    await signIn(page);
    const claims = await serve(page);
    const { characters, everything, urls } = await sidebar(page);
    const urlOf = id => urls[id];
    const others = everything.filter(id => !characters.includes(id));
    const seed = (seen) => page.evaluate(list => localStorage.setItem('dsl_pages_visited', JSON.stringify(list)), seen);

    // Every character but one, and no other page: the last character is Full Roster only.
    await seed(characters.slice(0, -1));
    await page.goto(`/${urlOf(characters[characters.length - 1])}`, { waitUntil: 'networkidle' });
    await expect.poll(() => claims).toEqual(['full-roster']);
    expect(await stored(page, 'dsl_pages_visited')).toContain(characters[characters.length - 1]);

    // Every page but one that is not a character: that one is Tourist.
    await seed(everything.filter(id => id !== others[0]));
    await page.goto(`/${urlOf(others[0])}`, { waitUntil: 'networkidle' });
    await expect.poll(() => claims).toEqual(['full-roster', 'tourist']);
});

test('the pages opened never leave the browser: no request carries them', async ({ page }) => {
    await signIn(page);
    const sent = [];
    page.on('request', r => { if (/supabase\.co/.test(r.url())) sent.push(`${r.url()} ${r.postData() || ''}`); });
    await serve(page);
    const { characters: [a, b], urls } = await sidebar(page);
    await page.goto(`/${urls[a]}`, { waitUntil: 'networkidle' });
    await page.goto(`/${urls[b]}`, { waitUntil: 'networkidle' });
    expect(await stored(page, 'dsl_pages_visited')).toEqual(expect.arrayContaining([a, b]));
    // No request carries the list: none names both pages, and none claims a badge.
    expect(sent.filter(s => (s.includes(a) && s.includes(b)) || /claim_badge/.test(s))).toEqual([]);
});

test('the badges page shows a hidden badge as ??? until it is theirs, and the visiting bars from this browser', async ({ page }) => {
    await signIn(page);
    await serve(page);
    await page.route('**/rest/v1/rpc/my_badge_progress*', route => json(route, { approved: 0, characters: 0, all_characters: 26 }));
    await page.route('**/rest/v1/user_profiles*', route => json(route, { badges: ['lost'] }));
    const { characters } = await sidebar(page);
    await page.evaluate((seen) => localStorage.setItem('dsl_pages_visited', JSON.stringify(seen)), characters.slice(0, 3));
    await page.goto('/badges.html', { waitUntil: 'networkidle' });
    const card = id => page.locator(`.badges-card[data-badge="${id}"]`);
    await expect(card('boom').locator('.badge-words strong')).toHaveText('???');
    await expect(card('boom')).not.toContainText('Boomcat');
    await expect(card('boom').locator('img')).toHaveCount(0);
    await expect(card('lost').locator('.badge-words strong')).toHaveText('Lost');
    await expect(card('lost').locator('.badges-card-had')).toHaveText('OBTAINED');
    await expect(card('full-roster').locator('.badges-card-count')).toHaveText(`3 of ${characters.length}`);
});
