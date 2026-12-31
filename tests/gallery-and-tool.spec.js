// page_type 'gallery' and 'tool', added in v0.12.
//
// A gallery is a *simplified* system page - one flat searchable list of media
// rather than tabs of authored blocks - built for the Emotes page, where the
// content is ~100 short clips and the only navigation anyone wants is typing
// a name. A tool page hosts one of the owner's own tools rather than linking
// out to someone else's.
//
// Both are generated rather than hand-authored like the tierlist, which does
// not scale to a gallery per gamemode or a page per tool.
const { test, expect } = require('@playwright/test');
const { buildPages, PAGE_DIRECTORIES } = require('../scripts/generate-pages.js');
const { pickOption } = require('./helpers/site-dropdown');

const NAV = {
  Others: [{
    name: 'Emotes',
    url: 'others/emotes/index.html',
    cms_config: { pageId: 'emotes', pageType: 'gallery' },
  }],
  Tools: [{
    name: 'Skill Builder ID Reader',
    url: 'tools/id-reader/index.html',
    cms_config: { pageId: 'id_reader', pageType: 'tool' },
  }],
};

test('the generator produces stubs for gallery and tool pages', () => {
  const { pages, problems } = buildPages(NAV, {}, {});

  expect(problems).toEqual([]);
  expect(pages.map(p => p.relPath).sort()).toEqual([
    'others/emotes/index.html',
    'tools/id-reader/index.html',
  ]);

  const gallery = pages.find(p => p.relPath === 'others/emotes/index.html');
  const tool = pages.find(p => p.relPath === 'tools/id-reader/index.html');

  // Each loads its own renderer, and neither drags in the character stack.
  expect(gallery.html).toContain('pageType: "gallery"');
  expect(gallery.html).toContain('js/pages/types/gallery.js');
  expect(gallery.html).not.toContain('js/pages/core/skill_card.js');

  expect(tool.html).toContain('pageType: "tool"');
  expect(tool.html).toContain('js/pages/types/tool_page.js');

  // The description is what a search result and a Discord unfurl say, so
  // "a guide to Emotes" would be wrong for both of these.
  expect(gallery.html).toContain('searchable');
  expect(tool.html).toContain('a Jujutsu Shenanigans tool');
});

test('a page type with no renderer is still skipped, not generated blindly', () => {
  const { pages } = buildPages({
    Misc: [
      { name: 'Tier List', url: 'systems/tierlist/index.html', cms_config: { pageId: 'tierlist', pageType: 'tierlist' } },
      { name: 'Discord', url: 'https://discord.gg/x', cms_config: { pageId: 'discord', pageType: 'external' } },
    ],
  }, {}, {});

  // tierlist is hand-authored and in NEVER_TOUCH; external has no page at all.
  expect(pages).toEqual([]);
});

test('the directory list still covers every folder a page can be created in', () => {
  expect(PAGE_DIRECTORIES).toContain('others');
  expect(PAGE_DIRECTORIES).toContain('tools');
});

// --- the gallery renderer ------------------------------------------------

async function mountGallery(page, items, intro = []) {
  // The fixture's files are served, from real local media. They do not exist,
  // and since v0.20 a file that 404s is replaced by the missing-media notice
  // (js/pages/core/page_render.js), which is right on a real page and would leave this
  // test counting notices instead of the elements it is about.
  await page.route(/\/medias\/videos\/(wave|salute)\./, r =>
    r.fulfill({ path: 'medias/videos/example-video2.webm', contentType: 'video/webm' }));
  await page.route(/\/medias\/images\/(sit|point)\./, r =>
    r.fulfill({ path: 'medias/images/DogslamloopIcon.webp', contentType: 'image/webp' }));

  // A system page for the shared stack (site_utils, page_render.js), then the
  // real gallery renderer injected - no generated gallery page exists yet, and
  // hand-editing navigation.json to make one would be editing a generated file.
  await page.goto('/systems/hud/', { waitUntil: 'networkidle' });
  await page.addScriptTag({ path: 'js/pages/types/gallery.js' });
  return page.evaluate(async ({ items: rows, intro: introBlocks }) => {
    document.body.innerHTML = '<main class="main-content-area"></main>';
    window.publicReadClient = {
      from() {
        return {
          select() { return this; },
          eq() { return this; },
          maybeSingle: async () => ({ data: { desc_data: { intro: introBlocks, items: rows } }, error: null }),
        };
      },
    };
    await window.renderGalleryPage('emotes');
  }, { items, intro });
}

const ITEMS = [
  { name: 'Wave', src: '/medias/videos/wave.mp4', tags: ['greeting'] },
  { name: 'Salute', src: '/medias/videos/salute.webm' },
  { name: 'Sit', src: '/medias/images/sit.gif', note: 'Loops forever' },
  { name: 'Point', src: '/medias/images/point.png' },
];

test('a gallery renders every item, video and image alike', async ({ page }) => {
  await mountGallery(page, ITEMS);

  const result = await page.evaluate(() => ({
    cards: document.querySelectorAll('.gallery-card').length,
    videos: document.querySelectorAll('.gallery-card video').length,
    images: document.querySelectorAll('.gallery-card img').length,
    // Videos are built lazy - a gallery is the one page where loading
    // everything at once genuinely matters. Checked on a freshly built card
    // rather than on the grid: initLazyMedia promotes data-lazy-src to src as
    // soon as an element is on screen, and in a test viewport they all are, so
    // asserting the attribute on the rendered grid would be asserting that
    // lazy loading had *failed*.
    builtLazy: window
      .characterGalleryCard({ name: 'X', src: '/a.mp4' })
      .querySelector('video')
      .hasAttribute('data-lazy-src'),
    // <video> has no alt attribute; the label has to go somewhere real.
    ariaLabels: Array.from(document.querySelectorAll('.gallery-card video')).map(v => v.getAttribute('aria-label')),
    count: document.getElementById('gallery-count').textContent,
  }));

  expect(result.cards).toBe(4);
  expect(result.videos, '.mp4 and .webm').toBe(2);
  expect(result.images, '.gif stays an image, and .png').toBe(2);
  expect(result.builtLazy, 'a card is built armed for the lazy observer').toBe(true);

  // Retrying assertions, not a one-shot read: initLazyMedia promotes
  // data-lazy-src via an IntersectionObserver callback, which fires
  // asynchronously after layout. Reading src straight after render passed
  // locally and failed on the slower CI runner, where the observer had not
  // run yet - the same race as the v0.11 skip-link geometry read.
  // A-Z: Point, Salute, Sit, Wave.
  await expect(page.locator('.gallery-card video').first())
    .toHaveAttribute('src', '/medias/videos/salute.webm');
  await expect(page.locator('.gallery-card video').nth(1))
    .toHaveAttribute('src', '/medias/videos/wave.mp4');
  expect(result.ariaLabels).toEqual(['Salute', 'Wave']);
  expect(result.count).toBe('4 total');
});

test('the search box filters the grid as you type', async ({ page }) => {
  await mountGallery(page, ITEMS);

  // The reason a gallery exists rather than a system page: finding one clip
  // among a hundred by typing, not by scrolling tabs.
  await page.fill('#gallery-search', 'sal');

  let visible = await page.evaluate(() =>
    Array.from(document.querySelectorAll('.gallery-card-name')).map(n => n.textContent));
  expect(visible).toEqual(['Salute']);
  await expect(page.locator('#gallery-count')).toHaveText('1 of 4');

  // Tags and notes are searchable too, not just names.
  await page.fill('#gallery-search', 'greeting');
  visible = await page.evaluate(() =>
    Array.from(document.querySelectorAll('.gallery-card-name')).map(n => n.textContent));
  expect(visible, 'matched on a tag').toEqual(['Wave']);

  await page.fill('#gallery-search', 'loops');
  visible = await page.evaluate(() =>
    Array.from(document.querySelectorAll('.gallery-card-name')).map(n => n.textContent));
  expect(visible, 'matched on a note').toEqual(['Sit']);

  // Escape clears, which is what a live filter should do.
  await page.locator('#gallery-search').press('Escape');
  visible = await page.evaluate(() => document.querySelectorAll('.gallery-card').length);
  expect(visible).toBe(4);
});

test('a search matching nothing says so instead of rendering an empty grid', async ({ page }) => {
  await mountGallery(page, ITEMS);
  await page.fill('#gallery-search', 'zzzzz');

  await expect(page.locator('#gallery-grid')).toContainText('Nothing matches');
  expect(await page.locator('.gallery-card').count()).toBe(0);
});

test('gallery item names are contributor-submitted and never parsed as markup', async ({ page }) => {
  await mountGallery(page, [
    { name: '<img src=x onerror="window.__galleryXss=1">Sneaky', src: '/medias/images/a.png', note: '<b>bold</b>' },
  ]);

  const result = await page.evaluate(() => ({
    name: document.querySelector('.gallery-card-name').textContent,
    note: document.querySelector('.gallery-card-note').textContent,
    injected: document.querySelectorAll('.gallery-card-caption img, .gallery-card-caption b').length,
    xss: !!window.__galleryXss,
  }));

  expect(result.name).toContain('Sneaky');
  expect(result.name).toContain('<img');
  expect(result.note).toBe('<b>bold</b>');
  expect(result.injected).toBe(0);
  expect(result.xss).toBe(false);
});

test('an empty gallery invites the first entry rather than rendering nothing', async ({ page }) => {
  await mountGallery(page, []);
  await expect(page.locator('#gallery-grid')).toContainText('Nothing here yet');
});

// --- the tool renderer ---------------------------------------------------

async function mountTool(page, descData) {
  await page.goto('/systems/hud/', { waitUntil: 'networkidle' });
  await page.addScriptTag({ path: 'js/pages/types/tool_page.js' });
  return page.evaluate(async (data) => {
    document.body.innerHTML = '<main class="main-content-area"></main>';
    window.PAGE_ROUTE = { pageId: 'id_reader', pageType: 'tool', title: 'ID Reader' };
    window.publicReadClient = {
      from() {
        return {
          select() { return this; },
          eq() { return this; },
          maybeSingle: async () => ({ data: { desc_data: data }, error: null }),
        };
      },
    };
    await window.renderToolPage('id_reader');
  }, descData);
}

test('a tool with its own script takes over the page', async ({ page }) => {
  // The reason tool pages are a host rather than a renderer: a tool is an
  // application, not a document. The Certified Tier List has its own data
  // model and submission flow; only the ID Reader is genuinely just a link.
  await page.goto('/systems/hud/', { waitUntil: 'networkidle' });
  await page.addScriptTag({ path: 'js/pages/types/tool_page.js' });

  const result = await page.evaluate(async () => {
    document.body.innerHTML = '<main class="main-content-area"></main>';
    window.PAGE_ROUTE = { pageId: 'certified_tierlist', pageType: 'tool', title: 'Certified Tier List' };
    window.publicReadClient = {
      from() {
        return {
          select() { return this; },
          eq() { return this; },
          maybeSingle: async () => ({ data: { desc_data: { tool: { url: 'https://example.test' } } }, error: null }),
        };
      },
    };

    let receivedCtx = null;
    window.registerWikiTool('certified_tierlist', async (mount, ctx) => {
      receivedCtx = ctx;
      mount.innerHTML = '<div id="my-tool">the real tool</div>';
    });

    await window.renderToolPage('certified_tierlist');
    return {
      rendered: !!document.getElementById('my-tool'),
      // The fallback must not also render - the tool owns the mount.
      fallbackLink: !!document.querySelector('.tool-launch-btn'),
      ctxPageId: receivedCtx && receivedCtx.pageId,
      // Config reaches the tool, so it is configurable from owner tools
      // without a code change.
      ctxUrl: receivedCtx && receivedCtx.config.url,
    };
  });

  expect(result.rendered).toBe(true);
  expect(result.fallbackLink, 'a registered tool owns its mount').toBe(false);
  expect(result.ctxPageId).toBe('certified_tierlist');
  expect(result.ctxUrl).toBe('https://example.test');
});

test('a tool that throws does not take the page prose down with it', async ({ page }) => {
  await page.goto('/systems/hud/', { waitUntil: 'networkidle' });
  await page.addScriptTag({ path: 'js/pages/types/tool_page.js' });

  const result = await page.evaluate(async () => {
    document.body.innerHTML = '<main class="main-content-area"></main>';
    window.PAGE_ROUTE = { pageId: 'broken_tool', pageType: 'tool', title: 'Broken' };
    window.publicReadClient = {
      from() {
        return {
          select() { return this; },
          eq() { return this; },
          maybeSingle: async () => ({ data: { desc_data: { tool: { url: 'https://example.test' } } }, error: null }),
        };
      },
    };
    window.registerWikiTool('broken_tool', async () => { throw new Error('boom'); });
    await window.renderToolPage('broken_tool');
    return {
      saidSo: document.getElementById('tool-mount').textContent.includes('failed to load'),
      // The link still renders, so the page is not a dead end.
      fallbackLink: !!document.querySelector('.tool-launch-btn'),
    };
  });

  expect(result.saidSo).toBe(true);
  expect(result.fallbackLink).toBe(true);
});

test('a tool page links out by default and does not embed', async ({ page }) => {
  await mountTool(page, { tool: { url: 'https://tools.example.test/id-reader' } });

  const result = await page.evaluate(() => {
    const link = document.querySelector('.tool-launch-btn');
    return {
      embedded: !!document.querySelector('.tool-embed'),
      href: link ? link.getAttribute('href') : null,
      target: link ? link.getAttribute('target') : null,
      rel: link ? link.getAttribute('rel') : null,
      label: link ? link.textContent.trim() : null,
    };
  });

  // Embedding is opt-in: a tool served with X-Frame-Options renders as a
  // permanently blank box the page cannot detect, which is worse than a link.
  expect(result.embedded).toBe(false);
  expect(result.href).toBe('https://tools.example.test/id-reader');
  expect(result.target).toBe('_blank');
  expect(result.rel).toContain('noopener');
  expect(result.label).toBe('Open the tool');
});

test('an embedded tool is sandboxed, and still offers the link as an escape hatch', async ({ page }) => {
  await mountTool(page, {
    tool: { url: 'https://tools.example.test/id-reader', embed: true, height: 500, launchLabel: 'Open in a new tab' },
  });

  const result = await page.evaluate(() => {
    const frame = document.querySelector('.tool-embed');
    return {
      src: frame.getAttribute('src'),
      height: frame.getAttribute('height'),
      sandbox: frame.getAttribute('sandbox'),
      hasTitle: !!frame.getAttribute('title'),
      link: document.querySelector('.tool-launch-btn')?.textContent.trim(),
    };
  });

  expect(result.src).toBe('https://tools.example.test/id-reader');
  expect(result.height).toBe('500');
  expect(result.sandbox, 'a different origin even when it is the owner\'s').toContain('allow-scripts');
  expect(result.hasTitle, 'an iframe needs a title to be reachable').toBe(true);
  expect(result.link, 'the escape hatch survives the embed').toBe('Open in a new tab');
});

test('a tool page with no tool yet says what to do about it', async ({ page }) => {
  await mountTool(page, {});
  await expect(page.locator('#tool-mount')).toContainText('No tool linked yet');
});

// The Emotes page: A-Z by default, a Sort, a chip for each of the fixed tags, and
// an Exclusive (every tag picked) or Inclusive (any tag picked) switch.
const TAGGED = [
  { name: 'wave', src: '/medias/images/point.png', note: 'A friendly wave', tags: ['Stationary', 'Solo'] },
  { name: 'Chalk Toss', src: '/medias/images/point.png', note: 'Throws chalk', tags: ['Interactive', 'Duo'] },
  { name: 'boomcat', src: '/medias/images/point.png', note: '', tags: ['Limited'] },
  { name: 'Run Around', src: '/medias/images/point.png', note: '', tags: ['Traversal', 'Solo'] },
];
const shownNames = (page) => page.locator('#gallery-grid .gallery-card-name');

test('a gallery opens A-Z whatever the case, and Sort puts it Z-A or in the page\'s own order', async ({ page }) => {
  await mountGallery(page, TAGGED);
  await expect(shownNames(page)).toHaveText(['boomcat', 'Chalk Toss', 'Run Around', 'wave']);

  await pickOption(page.locator('#gallery-sort'), 'za');
  await expect(shownNames(page)).toHaveText(['wave', 'Run Around', 'Chalk Toss', 'boomcat']);
  await pickOption(page.locator('#gallery-sort'), 'page');
  await expect(shownNames(page)).toHaveText(['wave', 'Chalk Toss', 'boomcat', 'Run Around']);
});

test('format tags in a name or note are never sorted or searched by', async ({ page }) => {
  await mountGallery(page, [
    { name: '[noauto]Puppet[/noauto]', src: '/medias/images/point.png', note: 'A [b]long[/b] note', tags: [] },
    { name: 'Zebra', src: '/medias/images/point.png', tags: [] },
    { name: 'Apple', src: '/medias/images/point.png', tags: [] },
    { name: '[color=#ff0000]Bass[/color] da da', src: '/medias/images/point.png', tags: [] },
  ]);
  // By the letters a reader sees; the tags themselves are drawn by format_tags.js,
  // which this mount leaves out.
  const order = async () => (await shownNames(page).allTextContents()).map(t => t.replace(/\[[^\]]*\]/g, ''));
  expect(await order()).toEqual(['Apple', 'Bass da da', 'Puppet', 'Zebra']);
  await pickOption(page.locator('#gallery-sort'), 'za');
  expect(await order()).toEqual(['Zebra', 'Puppet', 'Bass da da', 'Apple']);

  for (const tag of ['noauto', 'color=', '[b]']) {
    await page.fill('#gallery-search', tag);
    await expect(page.locator('#gallery-grid'), tag).toContainText('Nothing matches');
  }
  await page.fill('#gallery-search', 'a long note');
  await expect(shownNames(page)).toHaveCount(1);
  await expect(shownNames(page)).toContainText('Puppet');
});

test('tag chips: Exclusive shows items with every tag picked, Inclusive items with any', async ({ page }) => {
  await mountGallery(page, TAGGED);
  const chip = (tag) => page.locator(`.gallery-tag-bar [data-gallery-tag="${tag}"]`);
  await expect(page.locator('.gallery-tag-bar [data-gallery-tag]')).toHaveText(
    ['Stationary', 'Traversal', 'Solo', 'Duo', 'Group', 'Interactive', 'Limited', 'Unobtainable']);
  await expect(page.locator('[data-gallery-every="true"]')).toHaveAttribute('aria-pressed', 'true');
  // Lit as well as pressed: Exclusive is what is applied before anything is clicked.
  await expect(page.locator('[data-gallery-every="true"]')).toHaveClass(/\bactive\b/);
  await expect(page.locator('[data-gallery-every="false"]')).not.toHaveClass(/\bactive\b/);
  // The site's tooltip says what each one does.
  await expect(page.locator('[data-gallery-every="true"]')).toHaveAttribute('data-tip', 'Items with every tag picked');
  await expect(page.locator('[data-gallery-every="false"]')).toHaveAttribute('data-tip', 'Items with any tag picked');

  await chip('Solo').click();
  await expect(chip('Solo')).toHaveAttribute('aria-pressed', 'true');
  await expect(shownNames(page)).toHaveText(['Run Around', 'wave']);
  await expect(page.locator('#gallery-count')).toHaveText('2 of 4');

  await chip('Duo').click();
  await expect(page.locator('#gallery-grid')).toContainText('Nothing matches');
  await page.locator('[data-gallery-every="false"]').click();
  await expect(page.locator('[data-gallery-every="false"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(shownNames(page)).toHaveText(['Chalk Toss', 'Run Around', 'wave']);

  // A search narrows what the tags let through.
  await page.fill('#gallery-search', 'chalk');
  await expect(shownNames(page)).toHaveText(['Chalk Toss']);
  await page.fill('#gallery-search', '');
  await chip('Solo').click();
  await chip('Duo').click();
  await expect(shownNames(page)).toHaveText(['boomcat', 'Chalk Toss', 'Run Around', 'wave']);
});

test('each card lists its tags, and the search says what it reads', async ({ page }) => {
  await mountGallery(page, TAGGED);
  const card = page.locator('#gallery-grid .gallery-card', { hasText: 'Chalk Toss' });
  await expect(card.locator('.gallery-card-tag')).toHaveText(['Interactive', 'Duo']);
  await expect(page.locator('#gallery-search')).toHaveAttribute('placeholder', 'Names, descriptions and tags...');
  // A tag is found by typing it too.
  await page.fill('#gallery-search', 'traversal');
  await expect(shownNames(page)).toHaveText(['Run Around']);
});

test('Exclusive and Inclusive stay on Sort\'s row however many tags are picked', async ({ page }) => {
  // In the tags' row, a picked chip drawn bold in the default look pushed the two
  // onto a line of their own (owner's screenshot, 2026-12-18).
  await page.setViewportSize({ width: 1650, height: 900 });
  await mountGallery(page, TAGGED);
  const top = (sel) => page.locator(sel).evaluate(el => el.getBoundingClientRect().top);
  for (const tag of ['Interactive', 'Limited', 'Unobtainable', 'Stationary', 'Traversal']) {
    await page.locator(`[data-gallery-tag="${tag}"]`).click();
  }
  expect(Math.abs(await top('.gallery-tag-mode') - await top('#gallery-sort + .manga-select-wrapper'))).toBeLessThan(12);
});

test('drawn again, the page starts from no filter, and its controls say so', async ({ page }) => {
  // The notebook editor and the Overseer draw a gallery page more than once.
  await mountGallery(page, TAGGED);
  await page.locator('[data-gallery-tag="Solo"]').click();
  await expect(shownNames(page)).toHaveCount(2);
  await page.evaluate(() => window.renderGalleryPage('emotes'));
  await expect(shownNames(page)).toHaveCount(4);
  await expect(page.locator('[data-gallery-tag="Solo"]')).toHaveAttribute('aria-pressed', 'false');
});

test('a number in a name sorts as a number', async ({ page }) => {
  await mountGallery(page, ['Emote 10', 'Emote 2', 'Emote 1'].map(name => ({ name, src: '/medias/images/point.png', tags: [] })));
  await expect(shownNames(page)).toHaveText(['Emote 1', 'Emote 2', 'Emote 10']);
});
