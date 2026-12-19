// The home page's Emotes column, in From The Blog's place (owner's list for v1.4):
// "a simple search emote field and a scrollable list of emotes. The "View All"
// button takes you to the Emote page", each emote "preview-able with a pop-up",
// and the Emotes button gone from the Others column.
//
// The real index.html, with the page list and the Emotes page's items answered
// here, so no owner edit can change what is asserted. Clips never reach the
// network: the one test that lets a clip through answers it here.
const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');

const EMOTES_URL = 'others/emotes-somewhere/index.html';
const NAV = {
    Characters: [],
    Misc: [
        { id: 'Emotes', name: 'Emotes', url: EMOTES_URL, cms_config: { pageId: 'emotes', pageType: 'gallery' } },
        { id: 'Duels', name: 'Duels', url: 'others/duels/index.html', cms_config: { pageId: 'duels', pageType: 'system' } },
    ],
};
const ITEMS = [
    { name: 'wave', src: 'https://example.test/wave.mp4', alt: 'wave', note: 'A friendly wave', tags: ['Stationary', 'Solo'] },
    { name: 'Chalk Toss', src: 'https://example.test/chalk.mp4', alt: 'chalk', note: 'Halloween 2026 exclusive.', tags: ['Interactive', 'Duo'] },
    { name: 'Boomcat', src: 'https://example.test/boom.png', alt: 'boom', note: 'Boom.', tags: [] },
];

async function openHome(page, { items = ITEMS, fail = false } = {}) {
    await page.route('**/*', route => route.request().resourceType() === 'media' ? route.abort() : route.fallback());
    await page.route('**/data/navigation.json*', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify(NAV) }));
    await page.route('**/rest/v1/page_data*', (route) => {
        if (!route.request().url().includes('page_id=eq.emotes')) return route.fallback();
        if (fail) return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ message: 'down' }) });
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ desc_data: { intro: [], items } }) });
    });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto('/index.html', { waitUntil: 'networkidle' });
    return errors;
}

const names = (page) => page.locator('#home-emote-list .home-emote-btn');

test('the column lists every emote A-Z, its View All goes to the Emotes page, and Others leaves it out', async ({ page }) => {
    const errors = await openHome(page);
    await expect(page.locator('#emotes-section h2')).toHaveText('Emotes');
    await expect(names(page)).toHaveText(['Boomcat', 'Chalk Toss', 'wave']);
    await expect(page.locator('#home-emote-view-all')).toHaveAttribute('href', `./${EMOTES_URL}`);
    await expect(page.locator('#others-grid .system-directory-btn')).toHaveText(['Duels']);
    await expect(page.locator('#home-blog-posts')).toHaveCount(0);
    expect(errors).toEqual([]);
});

test('the search reads names, descriptions and tags, and Escape clears it', async ({ page }) => {
    await openHome(page);
    const search = page.locator('#home-emote-search');
    await search.fill('halloween');
    await expect(names(page)).toHaveText(['Chalk Toss']);
    await search.fill('solo');
    await expect(names(page)).toHaveText(['wave']);
    await search.fill('zzz');
    await expect(page.locator('#home-emote-list')).toHaveText('No emote matches that search.');
    await search.press('Escape');
    await expect(names(page)).toHaveCount(3);
});

test('a name opens a box with its clip, description and tags, and closing it empties it', async ({ page }) => {
    await openHome(page);
    await names(page).filter({ hasText: 'Chalk Toss' }).click();

    const box = page.locator('#home-emote-dialog');
    await expect(box).toBeVisible();
    await expect(box.locator('h3')).toHaveText('Chalk Toss');
    await expect(box.locator('.gallery-card-note')).toHaveText('Halloween 2026 exclusive.');
    await expect(box.locator('.gallery-card-tag')).toHaveText(['Interactive', 'Duo']);
    await expect(box.locator('.gallery-card-media')).toHaveCount(1);
    await expect(box.locator('.emote-dialog-page')).toHaveAttribute('href', `./${EMOTES_URL}`);

    await box.getByRole('button', { name: 'CLOSE' }).click();
    await expect(box).toBeHidden();
    await expect(box.locator('.emote-dialog-body')).toBeEmpty();
});

// index.html is the one page with a Content-Security-Policy. A clip from a host it
// does not name is refused before it is asked for, and the box shows
// "[ Missing Media ]". The address is the wiki's own Storage, read from site_utils.js.
test('the box asks for a clip from the wiki\'s Storage, and the page\'s policy lets it through', async ({ page }) => {
    const storage = fs.readFileSync(path.join(__dirname, '..', 'js', 'utility', 'site_utils.js'), 'utf8')
        .match(/const SUPABASE_URL = '([^']+)'/)[1];
    const clip = `${storage}/storage/v1/object/public/wiki-media/test-emote.webm`;
    await openHome(page, { items: [{ name: 'Storage clip', src: clip, alt: 'clip', note: '', tags: [] }] });

    await page.evaluate(() => {
        window.__refused = [];
        document.addEventListener('securitypolicyviolation', e => window.__refused.push(`${e.effectiveDirective} ${e.blockedURI}`));
    });
    const asked = [];
    await page.route(clip, (route) => { asked.push(route.request().resourceType()); return route.fulfill({ status: 200, contentType: 'video/webm', body: '' }); });

    // From the keyboard: a mouse would be left over the clip, and hovering plays one too.
    await names(page).first().press('Enter');
    await expect(page.locator('#home-emote-dialog')).toBeVisible();
    // By the video itself: opening the box plays its clip, with no hover or tap.
    await expect.poll(() => asked, { message: 'the clip is requested' }).toContain('media');
    expect(await page.evaluate(() => window.__refused)).toEqual([]);
});

test('an emote\'s name is text, never markup', async ({ page }) => {
    await openHome(page, { items: [{ name: '<img src=x onerror="window.__xss=1">', src: '', note: '<b>bold</b>', tags: [] }] });
    await expect(names(page)).toHaveText('<img src=x onerror="window.__xss=1">');
    await names(page).first().click();
    await expect(page.locator('#home-emote-dialog .gallery-card-note')).toHaveText('<b>bold</b>');
    expect(await page.evaluate(() => window.__xss)).toBeUndefined();
});

test('emotes that cannot be loaded say so', async ({ page }) => {
    await openHome(page, { fail: true });
    await expect(page.locator('#home-emote-list')).toHaveText('The emotes could not be loaded. Try refreshing.');
});

// Two live names carry [noauto], so their words are not colored. The page draws the
// tags, so a name sorts and is found without them.
test('format tags in a name are never shown, sorted or searched by', async ({ page }) => {
    const errors = await openHome(page, { items: [
        { name: '[noauto]Puppet[/noauto]', src: '', note: 'A [b]long[/b] note', tags: [] },
        { name: 'Zebra', src: '', note: '', tags: [] },
        { name: 'Apple', src: '', note: '', tags: [] },
        { name: '[color=#ff0000]Bass[/color] da da', src: '', note: '', tags: [] },
    ] });
    await expect(names(page)).toHaveText(['Apple', 'Bass da da', 'Puppet', 'Zebra']);

    const search = page.locator('#home-emote-search');
    for (const tag of ['noauto', 'color=', '[b]']) {
        await search.fill(tag);
        await expect(page.locator('#home-emote-list'), tag).toHaveText('No emote matches that search.');
    }
    // Words a tag splits are found as they read.
    await search.fill('a long note');
    await expect(names(page)).toHaveText(['Puppet']);

    await names(page).first().click();
    const box = page.locator('#home-emote-dialog');
    await expect(box.locator('h3')).toHaveText('Puppet');
    await expect(box.locator('.gallery-card-name')).toHaveText('Puppet');
    await expect(box.locator('.gallery-card-note')).toHaveText('A long note');
    await expect(box.locator('.gallery-card-note :is(b, strong)')).toHaveText('long');
    expect(errors).toEqual([]);
});

test('a number in a name sorts as a number', async ({ page }) => {
    await openHome(page, { items: ['Emote 10', 'Emote 2'].map(name => ({ name, src: '', note: '', tags: [] })) });
    await expect(names(page)).toHaveText(['Emote 2', 'Emote 10']);
});
