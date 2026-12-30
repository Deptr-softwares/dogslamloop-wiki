// Counting visitors with Umami Cloud (v1.2; owner, 2026-11-17).
//
// The owner turned Cloudflare's Web Analytics off and counts visitors with
// Umami Cloud, because KLIPY asks for monthly active users before it issues a
// production API key. Their brief: "the least intrusive and minimal things".
// Their picks: reader pages only, and no speed data.
//
// js/others/analytics.js asks Umami for page views on dogslamloop.com only, without
// the ?query or #hash of an address, and not for a browser that sends Do Not
// Track. These tests serve the site under its real address from this checkout
// and stand a recorder in for Umami's script, so nothing here reaches Umami.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const SITE = 'https://dogslamloop.com';

// The pages that are not for reading the wiki: the owner's pick leaves them
// uncounted. Everything else that boots the site counts.
const STAFF = ['overseer.html', 'edit.html', 'owner.html', 'post-editor.html', 'tier-editor.html', 'submissions.html'];

const PAGES = execSync('git ls-files "*.html"', { cwd: ROOT, encoding: 'utf8' })
    .split('\n').filter(Boolean)
    .map(rel => ({ rel, html: fs.readFileSync(path.join(ROOT, rel), 'utf8') }))
    // A moved-page stub only redirects, and loads nothing at all.
    .filter(({ html }) => /src="[^"]*js\/utility\/site_utils\.js/.test(html));

test('every reader page loads the counter deferred, after site_utils.js, and no staff page does', () => {
    const tag = /<script\b[^>]*\bsrc="[^"]*js\/others\/analytics\.js[^"]*"[^>]*>/;
    const utils = /<script\b[^>]*\bsrc="[^"]*js\/utility\/site_utils\.js/;
    const missing = [];
    const wrong = [];
    const staff = [];
    for (const { rel, html } of PAGES) {
        const found = html.match(tag);
        if (STAFF.includes(rel)) { if (found) staff.push(rel); continue; }
        if (!found) missing.push(rel);
        // Deferred: it never stops the parser, and it runs after site_utils.js,
        // whose Site Settings it reads.
        else if (!/\bdefer\b/.test(found[0]) || found.index < html.match(utils).index) wrong.push(rel);
    }
    expect(PAGES.length).toBeGreaterThan(STAFF.length);
    expect(missing, 'reader pages without the counter').toEqual([]);
    expect(wrong, 'deferred, and after site_utils.js').toEqual([]);
    expect(staff, 'staff and editor pages are not counted').toEqual([]);
});

const TYPES = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json',
    '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.ico': 'image/x-icon' };

const COUNTER = path.join(ROOT, 'js', 'others', 'analytics.js');
const ID_LINE = /const WEBSITE_ID = '([^']*)';/;

// js/others/analytics.js with another Website ID in it, so a test never depends on
// the owner's: the tests' own, or '' (the off switch).
function counterWithId(websiteId) {
    const source = fs.readFileSync(COUNTER, 'utf8');
    if (!ID_LINE.test(source)) throw new Error('js/others/analytics.js no longer has its WEBSITE_ID line');
    return source.replace(ID_LINE, `const WEBSITE_ID = '${websiteId}';`);
}

test('the Website ID is one Umami Cloud could have given, or empty to count nothing', () => {
    // Tests never reach Umami, so a mangled ID (a lost character, a space)
    // would count nothing and nothing else here would notice. Umami's IDs
    // are UUIDs.
    const id = fs.readFileSync(COUNTER, 'utf8').match(ID_LINE);
    expect(id, 'js/others/analytics.js has its WEBSITE_ID line').not.toBeNull();
    expect(id[1]).toMatch(/^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})?$/);
});

// The site under its real address, from this checkout. `websiteId` replaces
// the one in js/others/analytics.js; left out, the file is served as committed.
async function serveSite(page, { websiteId } = {}) {
    await page.route(`${SITE}/**`, route => {
        const url = new URL(route.request().url());
        let rel = decodeURIComponent(url.pathname).replace(/^\//, '') || 'index.html';
        const file = path.join(ROOT, rel);
        if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return route.fulfill({ status: 404, body: '' });
        let body = fs.readFileSync(file);
        if (rel === 'js/others/analytics.js' && websiteId !== undefined) body = Buffer.from(counterWithId(websiteId));
        route.fulfill({ status: 200, contentType: TYPES[path.extname(rel)] || 'application/octet-stream', body });
    });

    // Umami's script, replaced by a recorder: what it was loaded with, and
    // whether it may send. It sends where Umami's own does.
    await page.route('https://cloud.umami.is/**', route => route.fulfill({
        status: 200, contentType: 'application/javascript', body: `
            (function () {
                const s = document.currentScript;
                const attrs = {};
                for (const a of s.attributes) if (a.name.startsWith('data-')) attrs[a.name] = a.value;
                // What Umami collects for a page view, through the page's data-before-send.
                const seen = { website: attrs['data-website-id'], hostname: location.hostname, url: location.pathname, referrer: document.referrer, title: document.title };
                const hook = attrs['data-before-send'];
                window.__umami = { attrs, async: s.async, payload: hook ? window[hook]('event', seen) : seen };
                fetch('https://gateway.umami.is/api/send', { method: 'POST', body: JSON.stringify(attrs) })
                    .then(() => { window.__umami.sent = true; }, (e) => { window.__umami.blocked = String(e); });
            })();`,
    }));
    const sent = [];
    await page.route('https://gateway.umami.is/**', route => { sent.push(route.request().postData()); route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }); });
    return sent;
}

const umamiRequests = (page) => {
    const asked = [];
    page.on('request', r => { if (/umami\.(is|dev)/.test(r.url())) asked.push(r.url()); });
    return asked;
};

test('on dogslamloop.com a reader page loads Umami with the minimal settings, and nothing more', async ({ page }) => {
    const sent = await serveSite(page, { websiteId: 'test-website-id' });
    await page.goto(`${SITE}/terms.html`, { waitUntil: 'load' });

    await expect.poll(() => page.evaluate(() => window.__umami && window.__umami.sent)).toBe(true);
    const umami = await page.evaluate(() => window.__umami);
    expect(umami.async).toBe(true);
    // Exactly these. No speed data, no error reports (owner, 2026-11-17).
    expect(umami.attrs).toEqual({
        'data-website-id': 'test-website-id',
        'data-domains': 'dogslamloop.com',
        'data-exclude-search': 'true',
        'data-exclude-hash': 'true',
        'data-do-not-track': 'true',
        'data-before-send': 'umamiBeforeSend',
    });
    expect(sent.length).toBe(1);
    // Anywhere but a profile page, what Umami collects goes as it is.
    expect(umami.payload).toEqual({ website: 'test-website-id', hostname: 'dogslamloop.com', url: '/terms.html', referrer: '', title: await page.title() });
});

// A profile page (v1.5), dogslamloop.com/u/<username>, names a person in its address
// and its title. The privacy policy says page views only, so Umami learns that a
// profile page was seen, and not whose.
test('a profile page is counted as /u/, with one title for everyone, and is no page\'s referrer by name', async ({ page }) => {
    await serveSite(page, { websiteId: 'test-website-id' });
    // Only the count is about: whoever the page finds, it is the same to Umami.
    await page.route('https://*.supabase.co/**', route => route.abort());
    // GitHub Pages answers an address with no file behind it with 404.html.
    await page.route(`${SITE}/u/**`, route => route.fulfill({ status: 404, contentType: 'text/html', body: fs.readFileSync(path.join(ROOT, '404.html')) }));
    await page.goto(`${SITE}/u/Mango_Kun`, { waitUntil: 'load' });
    await expect.poll(() => page.evaluate(() => window.__umami && window.__umami.sent)).toBe(true);
    const { payload } = await page.evaluate(() => window.__umami);
    expect(payload).toEqual({ website: 'test-website-id', hostname: 'dogslamloop.com', url: '/u/', referrer: '', title: 'Profile page | Dogslamloop Wiki' });

    // Umami's own payload, in each form an address can take: the username never leaves.
    const hook = (payload) => page.evaluate(p => window.umamiBeforeSend('event', p), payload);
    expect(await hook({ url: 'https://dogslamloop.com/u/mango_kun', title: 'Mango | Dogslamloop Wiki', referrer: 'https://www.google.com/' }))
        .toEqual({ url: 'https://dogslamloop.com/u/', title: 'Profile page | Dogslamloop Wiki', referrer: 'https://www.google.com/' });
    expect(await hook({ url: '/systems/index.html', title: 'Side Dashboard | Dogslamloop Wiki', referrer: 'https://dogslamloop.com/u/mango_kun' }))
        .toEqual({ url: '/systems/index.html', title: 'Side Dashboard | Dogslamloop Wiki', referrer: 'https://dogslamloop.com/u/' });
    expect(await hook({ url: '/unicorns/u/x', referrer: 'https://www.reddit.com/u/someone' }), 'only this site\'s /u/')
        .toEqual({ url: '/unicorns/u/x', referrer: 'https://www.reddit.com/u/someone' });
});

test('the home page\'s own policy lets Umami load and send', async ({ page }) => {
    // index.html is the one page with a Content-Security-Policy, and it blocks
    // any script host or send address it does not name.
    await serveSite(page, { websiteId: 'test-website-id' });
    await page.goto(`${SITE}/index.html`, { waitUntil: 'load' });

    await expect.poll(() => page.evaluate(() => window.__umami && (window.__umami.sent || window.__umami.blocked))).toBeTruthy();
    expect(await page.evaluate(() => window.__umami.blocked || null)).toBe(null);
});

test('with the Website ID emptied, nothing is loaded, even on dogslamloop.com', async ({ page }) => {
    // Emptying the ID is how the counting is turned off.
    const asked = umamiRequests(page);
    await serveSite(page, { websiteId: '' });
    await page.goto(`${SITE}/terms.html`, { waitUntil: 'load' });
    await page.waitForTimeout(500);
    expect(asked).toEqual([]);
    expect(await page.evaluate(() => document.querySelectorAll('script[src*="umami"]').length)).toBe(0);
});

test('anywhere but dogslamloop.com nothing is loaded or sent: local runs, previews and tests never count', async ({ page }) => {
    const asked = umamiRequests(page);
    // An ID filled in, so only the address can be what stops it.
    await page.route('**/js/others/analytics.js*', route => route.fulfill({
        status: 200, contentType: 'application/javascript', body: counterWithId('test-website-id'),
    }));
    await page.goto('/terms.html', { waitUntil: 'load' });
    await page.waitForTimeout(500);
    expect(asked).toEqual([]);
    expect(await page.evaluate(() => document.querySelectorAll('script[src*="umami"]').length)).toBe(0);
});

// "Count my visits" in Site Settings (v1.3): unticked, Umami is never loaded on
// that device, so nothing at all is sent. The setting is the store's
// (window.siteSettings), read by js/others/analytics.js.
test('with "Count my visits" unticked, nothing is loaded on dogslamloop.com', async ({ page }) => {
    const asked = umamiRequests(page);
    await page.addInitScript(() => {
        try { localStorage.setItem('dsl_site_settings', JSON.stringify({ countVisits: false })); } catch (e) {}
    });
    await serveSite(page, { websiteId: 'test-website-id' });
    await page.goto(`${SITE}/terms.html`, { waitUntil: 'load' });
    await page.waitForTimeout(500);
    expect(asked).toEqual([]);
    expect(await page.evaluate(() => document.querySelectorAll('script[src*="umami"]').length)).toBe(0);
});

test('unticking "Count my visits" in the box stops the counting from the next page on', async ({ page }) => {
    const asked = umamiRequests(page);
    const sent = await serveSite(page, { websiteId: 'test-website-id' });
    await page.goto(`${SITE}/terms.html`, { waitUntil: 'load' });
    await expect.poll(() => sent.length).toBe(1);

    await page.locator('#dock-btn-settings').click();
    await page.getByRole('tab', { name: 'Other' }).click();
    const box = page.locator('#site-setting-count-visits');
    await expect(box).toBeChecked();
    await box.uncheck();
    await page.keyboard.press('Escape');

    const before = asked.length;
    await page.goto(`${SITE}/privacy-policy.html`, { waitUntil: 'load' });
    await page.waitForTimeout(500);
    expect(asked.length).toBe(before);
    expect(sent).toHaveLength(1);

    await page.locator('#dock-btn-settings').click();
    await page.getByRole('tab', { name: 'Other' }).click();
    await expect(box).not.toBeChecked();
    await box.check();
    await page.keyboard.press('Escape');
    await page.goto(`${SITE}/terms.html`, { waitUntil: 'load' });
    await expect.poll(() => sent.length).toBe(2);
});
