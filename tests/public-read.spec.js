// The page data read is a request a browser sends with no CORS preflight before it: the
// key in the address and no header of the client's own, signed in or not
// (window.publicReadClient, site_utils.js). A preflight is a trip to the database's region
// before the read can start. What is left that the browser would ask about first is what
// these tests look for, so a header added to the read turns them red.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const KEY = fs.readFileSync(path.join(__dirname, '..', 'js', 'utility', 'site_utils.js'), 'utf8')
    .match(/const SUPABASE_KEY = '([^']+)'/)[1];
const TOKEN = 'signed-in-token';

// The headers that would make the browser ask first: every one but those it adds itself
// and Accept, which CORS lets through while its value holds none of these bytes
// (fetch.spec.whatwg.org, "CORS-safelisted request-header").
const BROWSER_OWN = /^(user-agent|referer|origin|accept-language|accept-encoding|host|connection|sec-.*)$/;
const unsafeHeaders = (headers) => Object.keys(headers)
    .filter(name => !BROWSER_OWN.test(name))
    .filter(name => !(name === 'accept' && headers.accept.length <= 128 && !/["():<>?@[\\\]{}\x7f]/.test(headers.accept)))
    .sort();

// Signed in as far as the client can tell: every client made answers this session.
function signIn(page) {
    return page.addInitScript((token) => {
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
                    const session = { access_token: token, user: { id: 'u-read', email: 'read@example.test' } };
                    client.auth.getSession = async () => ({ data: { session } });
                    client.auth.getUser = async () => ({ data: { user: session.user }, error: null });
                    client.auth.onAuthStateChange = () => ({ data: { subscription: { unsubscribe() {} } } });
                    return client;
                };
            },
        });
    }, TOKEN);
}

// Every other read answers empty, and says what it was sent with; the page row answers
// as PostgREST does, one object to .single() and a list otherwise.
async function serve(page, row) {
    const others = [];
    await page.route('**/rest/v1/**', async (route) => {
        others.push({ url: route.request().url(), headers: await route.request().allHeaders() });
        return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
    });
    const reads = [];
    await page.route('**/rest/v1/page_data*', async (route) => {
        const request = route.request();
        const headers = await request.allHeaders();
        reads.push({ method: request.method(), url: new URL(request.url()), headers });
        const one = /vnd\.pgrst\.object/.test(headers.accept || '');
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(one ? row : [row]) });
    });
    return { reads, others };
}

const CHARACTER = {
    page_id: 'boomcat', page_type: 'character', tab_settings: null,
    desc_data: { overview: [{ type: 'paragraph', content: 'Read with no preflight.' }], matchups: [], counterplay: [] },
    frame_data: { m1s: [], skills: [], specials: [] },
};

function expectPlain(read) {
    expect(read.method).toBe('GET');
    expect(read.url.searchParams.get('apikey')).toBe(KEY);
    expect(unsafeHeaders(read.headers), 'a header the browser would ask about first').toEqual([]);
}

test('a character page reads its page data with no header the browser asks about, and draws it', async ({ page }) => {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const { reads } = await serve(page, CHARACTER);
    await page.goto('/characters/Boomcat/index.html', { waitUntil: 'networkidle' });

    await expect(page.locator('#tab-overview')).toContainText('Read with no preflight.');
    expect(reads.length).toBeGreaterThan(0);
    reads.forEach(expectPlain);
    expect(reads[0].url.searchParams.get('page_id')).toBe('eq.boomcat');
    expect(errors).toEqual([]);
});

test('signed in, the page data read still goes as a signed-out reader, with no preflight', async ({ page }) => {
    await signIn(page);
    const { reads, others } = await serve(page, CHARACTER);
    await page.goto('/characters/Boomcat/index.html', { waitUntil: 'networkidle' });

    await expect(page.locator('#tab-overview')).toContainText('Read with no preflight.');
    // The sign-in took: the page's other reads carry the session.
    expect(others.some(r => r.headers.authorization === `Bearer ${TOKEN}`), 'no read carried the session').toBe(true);
    expect(reads.length).toBeGreaterThan(0);
    reads.forEach(expectPlain);
    expect(reads.map(r => r.headers.authorization)).toEqual(reads.map(() => undefined));
});

test('a gallery page and a tool page read theirs the same way', async ({ page }) => {
    const gallery = await serve(page, { page_id: 'emotes', desc_data: { intro: [], items: [{ name: 'Plain Read Card', src: '/medias/images/sit.gif' }] } });
    await page.goto('/others/emotes/index.html', { waitUntil: 'networkidle' });
    await expect(page.locator('main')).toContainText('Plain Read Card');
    expect(gallery.reads.length).toBeGreaterThan(0);
    gallery.reads.forEach(expectPlain);

    await page.unrouteAll({ behavior: 'ignoreErrors' });
    const tool = await serve(page, { page_id: 'skill_builder_id_reader', desc_data: { intro: [{ type: 'paragraph', content: 'Plain read tool.' }], tool: { url: 'https://example.test' } } });
    await page.goto('/tools/skill-builder-id-reader/index.html', { waitUntil: 'networkidle' });
    await expect(page.locator('main')).toContainText('Plain read tool.');
    expect(tool.reads.length).toBeGreaterThan(0);
    tool.reads.forEach(expectPlain);
});
