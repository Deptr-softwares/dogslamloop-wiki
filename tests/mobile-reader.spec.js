// The reader's pages on a phone (owner's board, v1.2: "Add proper mobile layout
// to the wiki"). "Mobile users have been neglected for the longest time", and
// the card lists what was wrong. This spec holds the parts built so far, each
// under the line of the card it answers. Picks are the owner's, 2026-11-16.
//
// Styles are read off elements built here with the pages' own classes, so the
// checks follow the stylesheet and not what a page happens to hold today.
const { test, expect } = require('@playwright/test');

const PHONE = { hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } };
const DESKTOP = { viewport: { width: 1280, height: 900 } };

async function open(browser, device, url = '/index.html') {
  const context = await browser.newContext(device);
  const page = await context.newPage();
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  return { context, page };
}

// Builds markup in the page and reads something off it.
function withMarkup(page, html, read) {
  return page.evaluate(({ html, read }) => {
    const host = document.createElement('div');
    host.innerHTML = html;
    document.querySelector('.main-content-area, main, body').appendChild(host);
    const result = new Function('host', read)(host);
    host.remove();
    return result;
  }, { html, read });
}

// --- "Texts are too large" ---------------------------------------------------

const TEXT = `
  <p class="strategy-paragraph">Reading text.</p>
  <h2 class="section-title">Section</h2>
  <h1 class="character-title">Name</h1>
  <h2 class="skill-title">Skill</h2>
  <h2 class="wiki-block-heading">Heading Block</h2>`;
const SIZES = `
  const px = (sel) => getComputedStyle(host.querySelector(sel)).fontSize;
  return { body: px('.strategy-paragraph'), section: px('.section-title'), name: px('.character-title'),
           skill: px('.skill-title'), heading: parseFloat(px('.wiki-block-heading')) };`;

test('a phone reads 14px text under titles two steps down', async ({ browser }) => {
  const { context, page } = await open(browser, PHONE);
  const sizes = await withMarkup(page, TEXT, SIZES);

  expect(sizes.body).toBe('14px');
  expect(sizes.section).toBe('18px');
  expect(sizes.name).toBe('24px');
  expect(sizes.skill).toBe('20px');
  // A Heading Block sits under a section title, so it is never the bigger one.
  expect(sizes.heading).toBeLessThan(18);
  expect(sizes.heading).toBeGreaterThan(14);
  await context.close();
});

test('a desktop keeps its text sizes', async ({ browser }) => {
  const { context, page } = await open(browser, DESKTOP);
  const sizes = await withMarkup(page, TEXT, SIZES);

  expect(sizes.body).toBe('16px');
  expect(sizes.section).toBe('24px');
  expect(sizes.skill).toBe('28px');
  await context.close();
});

// --- ".section-wiki popping up when pressed on should be disabled" ------------

const PANEL = `<section class="wiki-section" id="probe-panel" style="height: 120px;">Panel</section>`;

async function hoverPanel(page) {
  await page.evaluate((html) => {
    const host = document.createElement('div');
    host.id = 'probe-host';
    host.innerHTML = html;
    document.querySelector('.main-content-area, main, body').prepend(host);
  }, PANEL);
  const panel = page.locator('#probe-panel');
  await panel.scrollIntoViewIfNeeded();
  // A phone keeps :hover on whatever was touched last. Moving the pointer in
  // is the same state, reached without depending on how a tap is emulated.
  await panel.hover();
  await page.waitForTimeout(250);
  return panel.evaluate(el => ({ hovered: el.matches(':hover'), transform: getComputedStyle(el).transform }));
}

test('a panel under a finger stays where it is', async ({ browser }) => {
  const { context, page } = await open(browser, PHONE);
  expect(await page.evaluate(() => matchMedia('(hover: hover)').matches), 'the emulated phone cannot hover').toBe(false);

  const seen = await hoverPanel(page);
  expect(seen.hovered).toBe(true);
  expect(seen.transform).toBe('none');
  await context.close();
});

test('a panel under a mouse still pops', async ({ browser }) => {
  const { context, page } = await open(browser, DESKTOP);
  const seen = await hoverPanel(page);
  expect(seen.hovered).toBe(true);
  expect(seen.transform).not.toBe('none');
  await context.close();
});

// --- Stacked paddings on a phone ----------------------------------------------
// One page of each kind that draws panels. The phone padding sat in Layout.css,
// so on the kinds that load Cards.css after it, the desktop padding won.
const PANEL_PAGES = [
  '/index.html', '/characters/Boomcat/index.html', '/systems/fundamentals/index.html', '/others/emotes/index.html',
  '/tools/create-tier-list/index.html', '/404.html', '/systems/index.html', '/systems/tierlist/index.html',
  '/systems/updatelog/index.html', '/blog.html', '/forum.html', '/history.html', '/recent-changes.html',
  '/search.html', '/privacy-policy.html', '/submissions.html',
];
const PANEL_PADDING = `
  const panel = document.createElement('section');
  panel.className = 'wiki-section';
  host.appendChild(panel);
  return getComputedStyle(panel).paddingLeft;`;

test('on a phone a panel has 16px of padding on every kind of page, and 24px on a desktop', async ({ browser }) => {
  const phone = {};
  const desktop = {};
  for (const url of PANEL_PAGES) {
    for (const [device, out] of [[PHONE, phone], [DESKTOP, desktop]]) {
      const { context, page } = await open(browser, device, url);
      out[url] = await withMarkup(page, '', PANEL_PADDING);
      await context.close();
    }
  }
  expect(phone).toEqual(Object.fromEntries(PANEL_PAGES.map(url => [url, '16px'])));
  expect(desktop).toEqual(Object.fromEntries(PANEL_PAGES.map(url => [url, '24px'])));
});

// --- "Tables should just be able to scroll horizontally within its own box" ---

const SENTENCE = 'A long sentence about how this tech is done, when it works and what punishes it. '.repeat(4);
const BIG_TABLE = `
  <div class="wiki-table-wrapper"><table class="update-table wiki-content-table">
    <thead><tr><th>Name</th><th>How</th><th>Notes</th></tr></thead>
    <tbody>${[1, 2, 3].map(() => `<tr><td>Tech</td><td>${SENTENCE}</td><td>${SENTENCE}</td></tr>`).join('')}</tbody>
  </table></div>`;
const SMALL_TABLE = `
  <div class="wiki-table-wrapper"><table class="update-table wiki-content-table">
    <tbody><tr><td>A</td><td>1</td></tr></tbody>
  </table></div>`;
const TABLE = `
  const wrap = host.querySelector('.wiki-table-wrapper'), table = wrap.querySelector('table');
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
  return {
    box: wrap.clientWidth, table: Math.round(table.getBoundingClientRect().width), height: Math.round(table.getBoundingClientRect().height),
    scrollsInBox: wrap.scrollWidth > wrap.clientWidth + 1,
    widestColumn: Math.max(...[...table.rows[table.rows.length - 1].cells].map(c => c.getBoundingClientRect().width)) / rem,
    // Against the layout width, not window.innerWidth: an emulated phone zooms
    // out to fit wide content, and innerWidth grows with the very overflow
    // this is looking for.
    pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  };`;

test('on a phone a table of sentences scrolls sideways in its own box', async ({ browser }) => {
  const { context, page } = await open(browser, PHONE);
  const seen = await withMarkup(page, BIG_TABLE, TABLE);

  expect(seen.scrollsInBox, 'the table is wider than its box').toBe(true);
  expect(seen.pageOverflow, 'and the page itself does not scroll sideways').toBeLessThanOrEqual(0);
  // 16rem of text plus the cell's own padding.
  expect(seen.widestColumn).toBeLessThanOrEqual(18.5);
  expect(seen.widestColumn, 'a column of sentences gets room to be read').toBeGreaterThan(12);

  // The same table squeezed into the box is what the card complained about.
  const squeezed = await withMarkup(page, BIG_TABLE.replace('wiki-table-wrapper', 'wiki-table-wrapper" style="display:block'), `
    const t = host.querySelector('table'); t.style.width = '100%'; t.style.minWidth = '0';
    for (const c of t.querySelectorAll('td, th')) c.style.maxWidth = 'none';
    return Math.round(t.getBoundingClientRect().height);`);
  expect(seen.height, 'much shorter than the squeezed table').toBeLessThan(squeezed * 0.7);
  await context.close();
});

test('on a phone a small table still fills its box', async ({ browser }) => {
  const { context, page } = await open(browser, PHONE);
  const seen = await withMarkup(page, SMALL_TABLE, TABLE);

  expect(seen.scrollsInBox).toBe(false);
  expect(seen.table).toBeGreaterThanOrEqual(seen.box - 1);
  await context.close();
});

test('on a desktop a table stays inside its box', async ({ browser }) => {
  const { context, page } = await open(browser, DESKTOP);
  const seen = await withMarkup(page, BIG_TABLE, TABLE);
  expect(seen.scrollsInBox).toBe(false);
  await context.close();
});

// --- "Sometimes the sections would overflow to the right" --------------------
//
// A sweep of every page at 390px (2026-11-16) found two things that made the
// whole page scroll sideways: a Skill Card's Micro Variant tabs, which never
// wrapped, and a tech box's Practicality line, which never broke.

const variantTab = (label) => `<button class="btn-manga btn-manga-slanted btn-manga-gray"><div class="btn-manga-content"><span class="btn-manga-text">${label}</span></div></button>`;
const VARIANT_TABS = `
  <section class="skill-entry-card"><div class="skill-entry-body"><div class="skill-right-col">
    <div class="skill-tab-bar">${['On Hit', 'On Whiff', 'On Block (Front)', 'On Perfect Block', 'Air Variant, On Hit'].map(variantTab).join('')}</div>
  </div></div></section>`;
const TAB_ROWS = `
  const bar = host.querySelector('.skill-tab-bar'), box = bar.getBoundingClientRect();
  const tabs = [...bar.children].map(b => b.getBoundingClientRect());
  return {
    rows: new Set(tabs.map(t => Math.round(t.top))).size,
    widestPastTheBar: Math.max(...tabs.map(t => t.right - box.right)),
    pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  };`;

test('on a phone the Micro Variant tabs wrap, and the page does not scroll sideways', async ({ browser }) => {
  const { context, page } = await open(browser, PHONE);
  const seen = await withMarkup(page, VARIANT_TABS, TAB_ROWS);

  expect(seen.rows, 'more than one row of tabs').toBeGreaterThan(1);
  // The slant leans each tab a few pixels past its box.
  expect(seen.widestPastTheBar).toBeLessThanOrEqual(6);
  expect(seen.pageOverflow).toBeLessThanOrEqual(0);
  await context.close();
});

test('a Micro Variant name longer than the card is cut short, not spilled', async ({ browser }) => {
  const { context, page } = await open(browser, PHONE);
  const long = variantTab('A Micro Variant with a name far too long to fit across any phone screen at all');
  const seen = await withMarkup(page, VARIANT_TABS.replace(/<div class="skill-tab-bar">.*<\/div>\s*<\/div><\/div><\/section>/s, `<div class="skill-tab-bar">${long}</div></div></div></section>`), TAB_ROWS);

  expect(seen.widestPastTheBar).toBeLessThanOrEqual(6);
  expect(seen.pageOverflow).toBeLessThanOrEqual(0);
  await context.close();
});

const TECH_BOX = `
  <section class="theorybox"><div class="theorybox-head">
    <h4 class="theorybox-title">Tech</h4>
    <span class="theorybox-difficulty">Difficulty: Hard</span>
    <span class="theorybox-practicality">Practicality: only worth it in a ranked match when the opponent has no evasive left and is cornered</span>
  </div></section>`;
const TECH_FIT = `
  const box = host.querySelector('.theorybox').getBoundingClientRect();
  const line = host.querySelector('.theorybox-practicality').getBoundingClientRect();
  const lineHeight = parseFloat(getComputedStyle(host.querySelector('.theorybox-practicality')).fontSize) * 1.2;
  return { past: line.right - box.right, lines: Math.round(line.height / lineHeight),
           pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth };`;

test('on a phone a long Practicality line breaks inside its tech box', async ({ browser }) => {
  const { context, page } = await open(browser, PHONE);
  const seen = await withMarkup(page, TECH_BOX, TECH_FIT);

  expect(seen.past, 'the line ends inside the box').toBeLessThanOrEqual(0);
  expect(seen.lines).toBeGreaterThan(1);
  expect(seen.pageOverflow).toBeLessThanOrEqual(0);
  await context.close();
});

// --- "No quick way to start searching", the account, Site Settings, Ko-fi ----

const bar = (page) => page.locator('#mobile-bottom-bar');

// These load a real character page, sign-in dock and all, and a busy machine
// took most of the default 30 seconds doing only that.
test.beforeEach(async ({}, testInfo) => { testInfo.setTimeout(90000); });

async function openBoomcat(browser, device, init) {
  const context = await browser.newContext(device);
  const page = await context.newPage();
  if (init) await init(page);
  await page.goto('/characters/Boomcat/index.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#site-search-input')).toBeAttached({ timeout: 20000 });
  return { context, page };
}

test('a phone has a bottom bar with Search, Ko-fi, Settings and the account', async ({ browser }) => {
  const { context, page } = await openBoomcat(browser, PHONE);

  await expect(bar(page)).toBeVisible();
  await expect(bar(page).locator('.mobile-bottom-btn')).toHaveText(['Search', 'Ko-fi', 'Settings', 'Sign in']);

  // Fixed to the bottom edge, full width, and the page ends above it.
  const place = await page.evaluate(() => {
    const r = document.getElementById('mobile-bottom-bar').getBoundingClientRect();
    return { bottomGap: window.innerHeight - r.bottom, width: r.width, height: r.height,
             room: parseFloat(getComputedStyle(document.body).paddingBottom), screen: document.documentElement.clientWidth };
  });
  expect(Math.abs(place.bottomGap)).toBeLessThan(1);
  expect(place.width).toBe(place.screen);
  expect(place.room, 'the page makes room, so its last lines are not under the bar').toBeGreaterThanOrEqual(place.height - 1);
  await context.close();
});

test('Search opens the navigation drawer with the search box ready to type in', async ({ browser }) => {
  const { context, page } = await openBoomcat(browser, PHONE);

  await bar(page).locator('[data-bottom="search"]').tap();
  await expect(page.locator('#master-sidebar')).toHaveClass(/mobile-open/);
  await expect(page.locator('#site-search-input')).toBeFocused();
  await context.close();
});

test('Settings opens Site Settings, and the account button opens the sign-in box', async ({ browser }) => {
  const { context, page } = await openBoomcat(browser, PHONE);

  await bar(page).locator('[data-bottom="settings"]').tap();
  await expect(page.locator('#site-settings-overlay')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.evaluate(() => { const o = document.getElementById('site-settings-overlay'); if (o) o.remove(); });

  await bar(page).locator('[data-bottom="account"]').tap();
  await expect(page.locator('#auth-modal-overlay')).toBeVisible();
  await context.close();
});

test('Ko-fi goes where the page\'s own Ko-fi button goes', async ({ browser }) => {
  const { context, page } = await openBoomcat(browser, PHONE);

  // The resolved address of each: the page writes "Ko-fi.com", and a browser
  // reads a host back in lower case.
  const own = await page.locator('.kofi-btn-wrapper a').first().evaluate(a => a.href);
  const link = bar(page).locator('[data-bottom="kofi"]');
  expect(own).toMatch(/^https:\/\/ko-fi\.com\/\w+/);
  expect(await link.evaluate(a => a.href)).toBe(own);
  await expect(link).toHaveAttribute('target', '_blank');
  await context.close();
});

test('a signed-in reader sees Account, not Login', async ({ browser }) => {
  const { context, page } = await openBoomcat(browser, PHONE, (page) => page.addInitScript(() => {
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
          client.auth.getSession = async () => ({ data: { session: { user: { id: 'u1', email: 'reader@site.test' }, access_token: 't' } } });
          const origFrom = client.from.bind(client);
          client.from = (table) => {
            if (table !== 'user_roles' && table !== 'user_notifications') return origFrom(table);
            const chain = {
              select() { return chain; }, eq() { return chain; },
              single: () => Promise.resolve({ data: null, error: null }),
              maybeSingle: () => Promise.resolve({ data: null, error: null }),
              then(resolve) { return Promise.resolve({ data: [], count: 0, error: null }).then(resolve); },
            };
            return chain;
          };
          client.rpc = async () => ({ data: null, error: null });
          return client;
        };
      },
    });
  }));

  await expect(bar(page).locator('[data-bottom="account"]')).toHaveText('Account', { timeout: 15000 });
  await context.close();
});

test('a desktop has no bottom bar, and its page makes no room for one', async ({ browser }) => {
  const { context, page } = await openBoomcat(browser, DESKTOP);

  await expect(bar(page)).toBeHidden();
  expect(await page.evaluate(() => getComputedStyle(document.body).paddingBottom)).toBe('0px');
  await context.close();
});

// "not counting the editor and review queue": the card is about readers.
test('the editor has no bottom bar and keeps its own text size', async ({ browser }) => {
  const context = await browser.newContext(PHONE);
  const page = await context.newPage();
  await page.goto('/edit.html?char=boomcat&type=character', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1500);
  await expect(bar(page)).toHaveCount(0);
  expect(await page.evaluate(() => getComputedStyle(document.body).fontSize)).toBe('16px');
  await context.close();
});

// --- A character page's tabs: one row that scrolls (followTabStrip) -----------

const STRIP = '.character-header .character-nav';

// How many rows, how far it scrolls, how wide each edge's fade is (read off the
// computed mask: its first stop past the left edge, its last short of the right),
// and whether the open tab is clear of both.
const readStrip = (page) => page.evaluate((sel) => {
  const s = document.querySelector(sel);
  const tabs = [...s.querySelectorAll('button')].filter(b => b.getClientRects().length);
  const box = s.getBoundingClientRect();
  const open = s.querySelector('.active').getBoundingClientRect();
  const mask = getComputedStyle(s).maskImage;
  const first = mask === 'none' ? '' : mask.split('linear-gradient(')[1];
  const fadeLeft = Number((first.match(/\) (\d+)px,/) || [0, 0])[1]);
  const fadeRight = Number((first.match(/calc\(100% - (\d+)px\)/) || [0, 0])[1]);
  return {
    rows: new Set(tabs.map(t => Math.round(t.getBoundingClientRect().top))).size,
    scrolls: s.scrollWidth > s.clientWidth,
    left: s.scrollLeft,
    ids: tabs.map(t => t.id.replace(/^nav-/, '')),
    fadeLeft, fadeRight,
    openInView: open.left >= box.left + fadeLeft - 1 && open.right <= box.right - fadeRight + 1,
    pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  };
}, STRIP);
// The page's content can bring a tab (Techs, the Ultimate tab), and the strip then goes to
// the open one, unless the reader has moved it. A script's scroll is no reader's, so it
// waits for the content, and for the strip to have followed.
async function contentIn(page) {
  await expect(page.locator('#tab-overview .profile-card')).toBeAttached({ timeout: 20000 });
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
}
const scrollStrip = (page, to) => page.evaluate(({ sel, to }) => {
  const s = document.querySelector(sel);
  s.scrollLeft = to === 'end' ? s.scrollWidth : to === 'middle' ? (s.scrollWidth - s.clientWidth) / 2 : to;
}, { sel: STRIP, to });

test('on a phone the tabs sit in one row that scrolls, fading only where more tabs are past the edge', async ({ browser }) => {
  const { context, page } = await openBoomcat(browser, PHONE);
  await expect.poll(async () => (await readStrip(page)).scrolls, { timeout: 15000 }).toBe(true);

  const start = await readStrip(page);
  expect(start.rows).toBe(1);
  expect(start.pageOverflow, 'the page itself does not scroll sideways').toBeLessThanOrEqual(0);
  expect([start.fadeLeft > 0, start.fadeRight > 0]).toEqual([false, true]);

  await contentIn(page);
  await scrollStrip(page, 'middle');
  await expect.poll(async () => { const s = await readStrip(page); return [s.fadeLeft > 0, s.fadeRight > 0]; }).toEqual([true, true]);
  await scrollStrip(page, 'end');
  await expect.poll(async () => { const s = await readStrip(page); return [s.fadeLeft > 0, s.fadeRight > 0]; }).toEqual([true, false]);

  // The arrow keys still move along it: Left from the first tab wraps to the last.
  await scrollStrip(page, 0);
  await page.locator(`${STRIP} .active`).focus();
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator(`${STRIP} #nav-${start.ids[start.ids.length - 1]}`)).toHaveClass(/\bactive\b/);
  await expect.poll(async () => (await readStrip(page)).openInView).toBe(true);
  await context.close();
});

test('on a phone the tab a page opens on is in view, stays there when a tab appears before it, and a swipe away holds', async ({ browser }) => {
  const first = await openBoomcat(browser, PHONE);
  await expect.poll(async () => (await readStrip(first.page)).scrolls, { timeout: 15000 }).toBe(true);
  const { ids } = await readStrip(first.page);
  await first.context.close();

  const last = ids[ids.length - 1];
  const context = await browser.newContext(PHONE);
  const page = await context.newPage();
  await page.goto(`/characters/Boomcat/index.html?tab=${last}`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator(`${STRIP} #nav-${last}`)).toHaveClass(/\bactive\b/, { timeout: 20000 });
  await expect.poll(async () => { const s = await readStrip(page); return s.openInView && s.left > 0; }).toBe(true);
  await contentIn(page);

  // A tab shown late (Techs, the Ultimate tab) pushes the open one along.
  const middle = `${STRIP} #nav-${ids[2]}`;
  await page.locator(middle).evaluate(b => b.classList.add('hidden'));
  await scrollStrip(page, 0);
  await page.locator(middle).evaluate(b => b.classList.remove('hidden'));
  await expect.poll(async () => (await readStrip(page)).openInView).toBe(true);

  // The reader swipes back to the start (a real wheel over the strip), and then a
  // tab appears late: it must not pull the strip back to the open tab.
  const box = await page.locator(STRIP).boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(-5000, 0);
  await expect.poll(async () => (await readStrip(page)).left).toBe(0);
  await page.locator(middle).evaluate(b => b.classList.add('hidden'));
  await page.locator(middle).evaluate(b => b.classList.remove('hidden'));
  await page.waitForTimeout(300);
  const after = await readStrip(page);
  expect(after.left, 'the swipe holds').toBe(0);
  expect(after.fadeLeft).toBe(0);

  // Their next tab brings the strip to it again. Clicked in the page: Playwright's
  // own click would scroll the tab into view first.
  await page.locator(`${STRIP} #nav-${ids[ids.length - 2]}`).evaluate(b => b.click());
  await expect.poll(async () => (await readStrip(page)).openInView).toBe(true);
  await context.close();
});

test('a desktop keeps the tabs in rows, with no fade', async ({ browser }) => {
  const { context, page } = await openBoomcat(browser, DESKTOP);
  await expect(page.locator(`${STRIP} .active`)).toBeVisible({ timeout: 15000 });
  const seen = await readStrip(page);
  expect(seen.scrolls).toBe(false);
  expect([seen.fadeLeft, seen.fadeRight]).toEqual([0, 0]);
  await context.close();
});
