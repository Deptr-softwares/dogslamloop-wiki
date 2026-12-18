// The home page's Emotes column, in From The Blog's place (owner's list for v1.4):
// "a simple search emote field and a scrollable list of emotes. The "View All"
// button takes you to the Emote page", each emote "preview-able with a pop-up",
// and the Emotes button gone from the Others column.
//
// The real index.html, with the page list and the Emotes page's items answered
// here, so no owner edit can change what is asserted. Clips are never fetched.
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

test('a number in a name sorts as a number', async ({ page }) => {
    await openHome(page, { items: ['Emote 10', 'Emote 2'].map(name => ({ name, src: '', note: '', tags: [] })) });
    await expect(names(page)).toHaveText(['Emote 2', 'Emote 10']);
});
