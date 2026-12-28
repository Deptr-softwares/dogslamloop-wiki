// A search-only page (site_pages.is_search_only, the "Search only" tick in Page Meta)
// is left out of every list of pages: the left menu, the Main Dashboard's roster,
// columns and directory, and the Systems Hub. It stays in navigation.json, so search,
// its stub, the sitemap and every link still reach it. A category whose pages are all
// search-only is not drawn.
const { test, expect } = require('@playwright/test');

const { buildNavigation, NAV_FLAGS } = require('../scripts/fetch-registry.js');
const { buildSitemap } = require('../scripts/generate-sitemap.js');
const { buildPages } = require('../scripts/generate-pages.js');

const page_ = (id, name, url, pageType, extra = {}) =>
  ({ id, name, url, ...extra, cms_config: { pageType, pageId: id.toLowerCase(), editRole: 'open' } });

// One page kept and one left out in each list, and a category with nothing left.
const NAV = {
  Characters: [
    page_('Vessel', 'Vessel', 'characters/vessel/index.html', 'character'),
    page_('Ghost', 'Ghost Fighter', 'characters/ghost/index.html', 'character', { isSearchOnly: true }),
  ],
  Guides: [
    page_('HUD', 'HUD', 'systems/hud/index.html', 'system'),
    page_('Colors', 'Color Codes', 'systems/color-codes/index.html', 'system', { isSearchOnly: true }),
  ],
  'Site Info': [
    page_('Review', 'Dogslamloop:Review', 'systems/review/index.html', 'system', { isSearchOnly: true }),
  ],
  Gamemodes: [
    page_('Duels', 'Duels', 'others/duels/index.html', 'system'),
    page_('Hidden-Mode', 'Hidden Mode', 'others/hidden-mode/index.html', 'system', { isSearchOnly: true }),
  ],
  Tools: [
    page_('Reader', 'ID Reader', 'tools/id-reader/index.html', 'tool'),
    page_('Staff-Tool', 'Staff Tool', 'tools/staff-tool/index.html', 'tool', { isSearchOnly: true }),
  ],
};

const LEFT_OUT = ['Ghost Fighter', 'Color Codes', 'Dogslamloop:Review', 'Hidden Mode', 'Staff Tool'];

async function serveNav(page) {
  await page.route('**/data/navigation.json*', route => route.fulfill({
    contentType: 'application/json', body: JSON.stringify(NAV),
  }));
}

const clean = texts => texts.map(t => t.replace(/\s+/g, ' ').trim());

async function leftMenu(page) {
  await expect(page.locator('#global-sidebar-nav .sidebar-group-header').first()).toBeVisible();
  return {
    groups: clean(await page.locator('#global-sidebar-nav .sidebar-group-header').allTextContents())
      .map(t => t.replace(/\s*▼$/, '')),
    links: clean(await page.locator('#global-sidebar-nav .btn-nav .toc-link-text').allTextContents()),
  };
}

test('the Main Dashboard and the left menu leave search-only pages out', async ({ page }) => {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await serveNav(page);
  await page.goto('/', { waitUntil: 'networkidle' });

  const menu = await leftMenu(page);
  expect(menu.links).toEqual(['Vessel', 'HUD', 'Duels', 'ID Reader']);
  // Its one page is search-only, so the group is not drawn at all.
  expect(menu.groups).toEqual(['Characters', 'Guides', 'Gamemodes', 'Tools']);

  await expect(page.locator('#roster-grid .roster-card').first()).toBeVisible();
  const roster = await page.locator('#roster-grid .roster-card').evaluateAll(
    cards => cards.map(c => c.dataset.pageId));
  expect(roster).toEqual(['vessel']);

  await expect(page.locator('#systems-grid .system-directory-btn').first()).toBeVisible();
  expect(clean(await page.locator('#systems-grid .system-category-block h3').allTextContents())).toEqual(['Guides']);
  expect(clean(await page.locator('#systems-grid .system-directory-btn').allTextContents())).toEqual(['HUD']);
  expect(clean(await page.locator('#others-grid .system-directory-btn').allTextContents())).toEqual(['Duels']);
  expect(clean(await page.locator('#tools-grid .system-directory-btn').allTextContents())).toEqual(['ID Reader']);

  const shown = await page.locator('body').innerText();
  for (const name of LEFT_OUT) expect(shown, name).not.toContain(name);
  expect(errors).toEqual([]);
});

test('the Systems Hub leaves search-only pages out, and a category left empty', async ({ page }) => {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await serveNav(page);
  await page.goto('/systems/index.html', { waitUntil: 'networkidle' });

  await expect(page.locator('#systems-grid .system-directory-btn').first()).toBeVisible();
  expect(clean(await page.locator('#systems-grid .system-category-block h3').allTextContents())).toEqual(['Guides']);
  expect(clean(await page.locator('#systems-grid .system-directory-btn').allTextContents())).toEqual(['HUD']);
  expect((await leftMenu(page)).links).toEqual(['Vessel', 'HUD', 'Duels', 'ID Reader']);
  expect(errors).toEqual([]);
});

test('a search-only page stays in navigation.json, its stub and the sitemap', () => {
  expect(NAV_FLAGS.is_search_only).toBe('isSearchOnly');

  const nav = buildNavigation([
    { page_id: 'color_codes', nav_id: 'Colors', name: 'Color Codes', url: 'systems/color-codes/index.html',
      category: 'Guides', sort_order: 10, page_type: 'system', edit_role: 'open', status: 'live',
      is_search_only: true },
    { page_id: 'hud', nav_id: 'HUD', name: 'HUD', url: 'systems/hud/index.html',
      category: 'Guides', sort_order: 20, page_type: 'system', edit_role: 'open', status: 'live',
      is_search_only: false },
  ]);
  expect(nav.Guides.map(e => [e.name, e.isSearchOnly])).toEqual([['Color Codes', true], ['HUD', undefined]]);

  expect(buildSitemap(nav, [])).toContain('/systems/color-codes/index.html</loc>');
  const { pages } = buildPages(nav);
  expect(pages.map(p => p.relPath.replace(/\\/g, '/'))).toContain('systems/color-codes/index.html');
});
