// A page that is work in progress says so with its own banner, and nowhere else: no WIP
// chip in the navigation list and no mark on its roster tile (the owner's call, reversing
// the sidebar tag kept in v0.17; docs/page-shell.md). Early Access is still marked in both.
const { test, expect } = require('@playwright/test');
const { openReader } = require('./helpers/frozen-page');

const words = (text) => ({ type: 'paragraph', content: [text], align: 'left' });
const FIGHTER = { profile: { stats: [], image: '' }, overview: [words('Fights.')], strategy: [], extras: [], matchups: [], counterplay: [] };
const CROW = { url: '/characters/Crow_charmer/index.html', pageId: 'crow_charmer' };

// The page's own line in the navigation list, once its group is open the way a reader opens it.
async function ownLine(page) {
    const sidebar = page.locator('#global-sidebar-nav');
    await sidebar.locator('.sidebar-group-header', { hasText: 'Characters' }).click();
    const line = sidebar.locator('a[href*="Crow_charmer"]').first();
    await expect(line).toBeVisible();
    return { sidebar, line };
}

test('a WIP page keeps its banner and has no chip in the navigation', async ({ page }) => {
    const errors = await openReader(page, { ...CROW, desc: FIGHTER, flags: { isWip: true } });
    await expect(page.locator('#character-alerts-container .site-banner-title')).toContainText(['Work In Progress']);
    const { sidebar, line } = await ownLine(page);
    await expect(line.locator('.update-badge')).toHaveCount(0);
    await expect(sidebar.locator('.badge-wip')).toHaveCount(0);
    expect(errors).toEqual([]);
});

test('an Early Access page keeps its EA chip', async ({ page }) => {
    const errors = await openReader(page, { ...CROW, desc: FIGHTER, flags: { isEA: true } });
    const { line } = await ownLine(page);
    await expect(line.locator('.badge-ea')).toHaveText('EA');
    await expect(line.locator('.badge-ea')).toBeVisible();
    expect(errors).toEqual([]);
});

const NAV = {
    Characters: [
        { id: 'A', name: 'Alpha', url: 'characters/Alpha/index.html', isWip: true, cms_config: { pageType: 'character', pageId: 'alpha', editRole: 'open' } },
        { id: 'B', name: 'Bravo', url: 'characters/Bravo/index.html', isEA: true, cms_config: { pageType: 'character', pageId: 'bravo', editRole: 'open' } },
    ],
};

test('the roster marks an Early Access character and not a WIP one', async ({ page }) => {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/data/navigation.json*', route => route.fulfill({ json: NAV }));
    await page.goto('/characters/index.html', { waitUntil: 'domcontentloaded' });
    const wip = page.locator('.roster-card[data-page-id="alpha"]');
    const early = page.locator('.roster-card[data-page-id="bravo"]');
    await expect(wip).toBeVisible();
    await expect(early.locator('.ea-star-indicator')).toBeVisible();
    // Everything on the tile but its name: a mark of any kind would be in here.
    expect(await wip.evaluate(card => Array.from(card.children).filter(el => !el.matches('.roster-card-text, img')).length)).toBe(0);
    expect(await wip.textContent()).not.toContain('🚧');
    expect(errors).toEqual([]);
});
