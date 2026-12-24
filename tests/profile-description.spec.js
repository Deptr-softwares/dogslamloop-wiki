// Profile Description on a character page (v1.1). Owner's list: "Add Profile
// Description (have: Quote, Trivia, Next, and Previous) to a Character Page".
// Scoped 2026-10-19 and moved 2026-10-20 into the profile card under the
// stats, like a wiki infobox ("this really empty space directly under the
// Profile portrait"): a quote with an optional speaker, Trivia, both taking
// format tags, and Character Navigation rows in the Characters page order with
// base-only characters last and hidden ones left out, no wrap at the ends.
// Trivia was one "2 facts" row whose facts showed on hover until 2026-10-23,
// when the owner had it listed in the card, with "Label | text" showing the
// label and the text on hover.
//
// The page data AND the character list are fixtures, so nothing here reads
// what the owner has written or which characters exist.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const NAV = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'navigation.json'), 'utf8'));
const BOOMCAT = NAV.Characters.find(c => (c.cms_config || {}).pageId === 'boomcat');

const fake = (id, name, extra = {}) => ({
  id, name, url: `characters/${id}/index.html`, cms_config: { pageType: 'character', pageId: id.toLowerCase() }, ...extra,
});
// Page order as listed: A, H (hidden), B (base-only), Boomcat, U (unpublished), C.
// The order Previous / Next follow: A, Boomcat, C, then B.
const ROSTER = [
  fake('Zzq_alpha', 'Zzq Alpha'),
  fake('Zzq_hidden', 'Zzq Hidden', { isHidden: true }),
  fake('Zzq_base', 'Zzq Base', { isBaseOnly: true }),
  BOOMCAT,
  fake('Zzq_unpub', 'Zzq Unpublished', { published: false }),
  fake('Zzq_charlie', 'Zzq Charlie'),
];

const para = (text) => ({ type: 'paragraph', content: [text], align: 'left' });
const DESC = {
  overview: [para('overview text')],
  strategy: [para('strategy text')],
  extras: [],
  profile: {
    stats: [{ label: 'Archetype', value: 'Zoner' }], image: '',
    quote: 'I [b]never[/b] miss.', quoteSpeaker: 'Zzq Speaker',
    trivia: ['First [b]fact[/b]', 'Crazy fact | Second [b]detail[/b]'],
  },
};
const FRAME = { m1s: [], specials: [], skills: [] };

function mockSite(page, desc = DESC) {
  return Promise.all([
    page.route(/data\/navigation\.json/, route => route.fulfill({
      contentType: 'application/json', body: JSON.stringify({ ...NAV, Characters: ROSTER }),
    })),
    page.addInitScript(({ desc, frame }) => {
      try {
        localStorage.setItem('dsl_editor_tutorial_seen', '1');
        localStorage.setItem('dsl_notice_seen_editor', '1');
      } catch (e) { /* ignore */ }
      const rowsFor = (table) => {
        if (table === 'page_data') return { data: { page_id: 'boomcat', desc_data: JSON.parse(JSON.stringify(desc)), frame_data: JSON.parse(JSON.stringify(frame)) }, error: null };
        if (['user_roles', 'site_settings', 'page_permissions', 'pending_revisions'].includes(table)) return { data: null, error: null };
        return { data: [], error: null };
      };
      const builder = (table) => {
        const result = rowsFor(table);
        const chain = {
          select() { return chain; }, eq() { return chain; }, in() { return chain; }, neq() { return chain; },
          order() { return chain; }, limit() { return chain; }, is() { return chain; }, or() { return chain; },
          single: async () => result, maybeSingle: async () => result,
          then: (res) => Promise.resolve(result).then(res),
        };
        return chain;
      };
      Object.defineProperty(window, 'supabase', {
        configurable: true,
        get() { return window.__lib; },
        set(lib) {
          window.__lib = lib;
          if (lib && lib.createClient && !lib.__patched) {
            lib.createClient = () => ({
              auth: {
                getSession: async () => ({ data: { session: { user: { id: 'c-1', email: 'c@b.c' }, access_token: 't' } } }),
                onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
                signOut: async () => ({}),
              },
              from: builder,
              rpc: async () => ({ data: null, error: null }),
              storage: { from: () => ({ list: async () => ({ data: [], error: null }) }) },
            });
            lib.__patched = true;
          }
        },
      });
    }, { desc, frame: FRAME }),
  ]);
}

const section = (page) => page.locator('#tab-overview .profile-card .profile-desc');

test.beforeAll(() => {
  expect(BOOMCAT, 'the fixtures are built around the Boomcat page').toBeTruthy();
});

// --- THE READER PAGE ---

test('the profile card ends in the quote, Trivia and Character Navigation', async ({ page }) => {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await mockSite(page);
  await page.goto('/characters/Boomcat/index.html', { waitUntil: 'domcontentloaded' });
  await expect(section(page)).toBeVisible({ timeout: 20000 });

  // Under the stats, inside the card: the space under the portrait.
  const place = await page.evaluate(() => {
    const box = document.querySelector('#tab-overview .profile-desc');
    const card = box.closest('.profile-card');
    const kids = [...card.children];
    return {
      afterStats: kids.indexOf(box) === kids.findIndex(k => k.matches('.profile-stats-container')) + 1,
      fullWidthSection: !!document.querySelector('#tab-overview > .profile-desc, #tab-overview > section.profile-desc'),
    };
  });
  expect(place).toEqual({ afterStats: true, fullWidthSection: false });

  await expect(section(page).locator('.profile-quote blockquote')).toContainText('I never miss.');
  await expect(section(page).locator('.profile-quote figcaption')).toContainText('Zzq Speaker');
  await expect(section(page).locator('.profile-quote strong.sc-b'), 'format tags in the quote').toHaveText('never');

  // Every fact is in the card. A plain one shows in full; "Label | text" shows
  // the label, and the text only on hover.
  await expect(section(page).locator('.profile-trivia-title')).toHaveText('Trivia');
  const facts = section(page).locator('.profile-trivia li');
  await expect(facts).toHaveCount(2);
  await expect(facts.nth(0)).toBeVisible();
  await expect(facts.nth(0)).toHaveText('First fact');
  await expect(facts.nth(0).locator('strong.sc-b'), 'format tags in a fact').toHaveText('fact');
  const term = facts.nth(1).locator('.profile-trivia-term');
  const tip = page.locator('#wiki-frame-tooltip');
  await expect(term).toBeVisible();
  await expect(tip).toBeHidden();
  expect(await term.evaluate(t => t.firstChild.textContent)).toBe('Crazy fact');
  // Only the label shows in the line; the text waits for the tooltip.
  await expect(term).toHaveText('Crazy fact', { useInnerText: true });
  const underline = await term.evaluate(t => getComputedStyle(t).textDecorationLine);
  expect(underline, 'the label is marked as having more').toContain('underline');
  await term.hover();
  // At once, as a fact is content rather than a hint.
  await expect(tip).toBeVisible({ timeout: 300 });
  await expect(tip).toHaveText('Second detail');
  await expect(tip.locator('strong.sc-b'), 'format tags in the tooltip').toHaveText('detail');

  // Character Navigation skips the hidden and unpublished pages around Boomcat.
  await expect(section(page).locator('.profile-pager-title')).toHaveText('Character Navigation');
  const prev = section(page).locator('.profile-pager-prev');
  const next = section(page).locator('.profile-pager-next');
  await expect(prev.locator('.profile-pager-name')).toHaveText('Zzq Alpha');
  await expect(next.locator('.profile-pager-name')).toHaveText('Zzq Charlie');
  await expect(prev).toHaveAttribute('href', /characters\/Zzq_alpha\/index\.html$/);
  await expect(next).toHaveAttribute('href', /characters\/Zzq_charlie\/index\.html$/);
  expect(errors).toEqual([]);
});

// Owner's list for the Halloween update: "use the character icons next to the
// character name, make it more lively instead of boring white text (might as
// well color code them accordingly)". Picked from mockups (2026-10-23): two
// tiles, Previous on the left and Next on the right, each a framed icon and the
// name in the character's colour.
test('Character Navigation is two tiles, each with the icon and the name in the character\'s colour', async ({ page }) => {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  // The fixture characters' icons: one that loads, and one that does not exist.
  const icon = fs.readFileSync(path.join(__dirname, '..', 'medias', 'images', 'VesselIcon.webp'));
  await page.route(/ZzqAlphaIcon\.webp/, route => route.fulfill({ contentType: 'image/webp', body: icon }));
  await page.route(/ZzqCharlieIcon\.webp/, route => route.fulfill({ status: 404, body: '' }));
  await mockSite(page);
  await page.goto('/characters/Boomcat/index.html', { waitUntil: 'domcontentloaded' });
  await expect(section(page)).toBeVisible({ timeout: 20000 });

  // This test's own colours, one light and one dark, so nothing here depends
  // on the owner's palette.
  const LIGHT = 'hsl(0, 100%, 80%)';
  const DARK = 'hsl(233, 39%, 23%)';
  const out = await page.evaluate(async ({ LIGHT, DARK }) => {
    window.CHARACTER_COLORS['Zzq Alpha'] = LIGHT;
    window.CHARACTER_COLORS['Zzq Charlie'] = DARK;
    const host = document.createElement('div');
    host.className = 'profile-card';
    host.replaceChildren(window.profileDescription({ quote: 'q' }));
    document.body.appendChild(host);
    await window.fillProfilePager(host, 'boomcat');
    await new Promise(r => setTimeout(r, 800));

    const resolve = (c) => { const s = document.createElement('span'); s.style.color = c; host.appendChild(s); return getComputedStyle(s).color; };
    const tile = (sel) => {
      const a = host.querySelector(sel);
      const name = a.querySelector('.profile-pager-name');
      const img = a.querySelector('img.profile-pager-icon');
      const r = a.getBoundingClientRect();
      return {
        dir: a.querySelector('.profile-pager-dir').textContent,
        name: name.textContent,
        color: getComputedStyle(name).color,
        outlined: name.classList.contains('sc-outline'),
        icon: img ? { loaded: img.complete && img.naturalWidth > 0, frame: getComputedStyle(img).borderTopColor } : null,
        left: r.left, top: r.top,
      };
    };
    return { light: resolve(LIGHT), dark: resolve(DARK), prev: tile('.profile-pager-prev'), next: tile('.profile-pager-next') };
  }, { LIGHT, DARK });

  expect(out.prev).toMatchObject({ dir: '‹ Previous', name: 'Zzq Alpha', color: out.light, outlined: false });
  expect(out.prev.icon, 'an icon that loads is shown, framed in the colour').toEqual({ loaded: true, frame: out.light });
  expect(out.next).toMatchObject({ dir: 'Next ›', name: 'Zzq Charlie', color: out.dark });
  expect(out.next.outlined, 'a dark name gets the site\'s white outline').toBe(true);
  expect(out.next.icon, 'a missing icon leaves the name alone, not a broken image').toBeNull();
  // Side by side: Previous on the left, Next on the right.
  expect(out.prev.top).toBe(out.next.top);
  expect(out.prev.left).toBeLessThan(out.next.left);
  expect(errors).toEqual([]);
});

test.describe('on a touch screen', () => {
  test.use({ hasTouch: true });

  test('a tap opens the trivia too, since a phone has no hover', async ({ page }) => {
    // Long enough to reach the screen's edge if nothing held it back.
    const long = JSON.parse(JSON.stringify(DESC));
    long.profile.trivia = [`Crazy fact | ${'Locust Guy never used his other 2 arms at all. '.repeat(4)}`];
    await mockSite(page, long);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/characters/Boomcat/index.html', { waitUntil: 'domcontentloaded' });
    await expect(section(page)).toBeVisible({ timeout: 20000 });

    const term = section(page).locator('.profile-trivia-term');
    const tip = page.locator('#wiki-frame-tooltip');
    await expect(tip).toBeHidden();
    await term.tap();
    await expect(tip).toBeVisible();
    // Nothing past the screen's edge.
    const box = await tip.boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
  });
});

test('the keyboard reaches a trivia tooltip as well', async ({ page }) => {
  await mockSite(page);
  await page.goto('/characters/Boomcat/index.html', { waitUntil: 'domcontentloaded' });
  await expect(section(page)).toBeVisible({ timeout: 20000 });

  const term = section(page).locator('.profile-trivia-term');
  const tip = page.locator('#wiki-frame-tooltip');
  // The pointer is nowhere near it, so only focus can open it.
  await page.mouse.move(0, 0);
  await term.focus();
  await expect(tip).toBeVisible();
});

test('only the first "|" splits a fact, and a fact with nothing on one side of it shows as written', async ({ page }) => {
  await mockSite(page);
  await page.goto('/characters/Boomcat/index.html', { waitUntil: 'domcontentloaded' });
  await expect(section(page)).toBeVisible({ timeout: 20000 });

  const items = await page.evaluate(() => {
    const host = document.createElement('div');
    host.replaceChildren(window.profileDescription({ trivia: ['A | b | c', '| no label', 'no text |', 'plain'] }));
    return [...host.querySelectorAll('.profile-trivia li')].map(li => {
      const term = li.querySelector('.profile-trivia-term');
      return term
        ? { label: term.firstChild.textContent, tip: term.querySelector('.profile-trivia-tip').textContent }
        : { line: li.textContent };
    });
  });
  expect(items).toEqual([
    { label: 'A', tip: 'b | c' },
    { line: '| no label' },
    { line: 'no text |' },
    { line: 'plain' },
  ]);
});

// Owner, 2026-12-24: "The trivia sections is collapsible, and only shows 2 trivias at the
// top, and is collapsed by default."
test('Trivia past its first two waits under its heading, which opens and closes it', async ({ page }) => {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const many = JSON.parse(JSON.stringify(DESC));
  many.profile.trivia = ['One', 'Two', 'Three [b]bold[/b]', 'Term | Its tip', 'Five'];
  await mockSite(page, many);
  await page.goto('/characters/Boomcat/index.html', { waitUntil: 'domcontentloaded' });
  await expect(section(page)).toBeVisible({ timeout: 20000 });

  const fold = section(page).locator('.profile-trivia-title button[data-trivia-fold]');
  const facts = section(page).locator('.profile-trivia li');
  const shown = async () => (await Promise.all([0, 1, 2, 3, 4].map(i => facts.nth(i).isVisible()))).join();
  await expect(fold).toHaveText(/^Trivia\s*3 more\s*▼$/);
  await expect(fold).toHaveAttribute('aria-expanded', 'false');
  await expect(facts).toHaveCount(5);
  expect(await shown(), 'folded at first: the first two only').toBe('true,true,false,false,false');

  // The heading reads as the heading it is, in both looks, not as a browser's button.
  const looks = await page.evaluate(() => {
    const button = document.querySelector('#tab-overview [data-trivia-fold]');
    const read = (el) => { const s = getComputedStyle(el); return [s.fontSize, s.fontFamily, s.color, s.textTransform, s.letterSpacing].join(' / '); };
    const out = { default: [read(button), read(button.parentElement)] };
    document.documentElement.classList.add('look-classic');
    out.classic = [read(button), read(button.parentElement)];
    document.documentElement.classList.remove('look-classic');
    return out;
  });
  expect(looks.default[0]).toBe(looks.default[1]);
  expect(looks.classic[0]).toBe(looks.classic[1]);
  expect(looks.classic[0], 'the two looks draw it differently, so both were read').not.toBe(looks.default[0]);

  // Under the pointer, "3 more" takes the accent.
  const accent = () => page.evaluate(() => {
    const side = document.querySelector('#tab-overview .profile-trivia-more-side');
    const probe = document.createElement('span');
    probe.style.color = 'var(--accent-text)';
    side.appendChild(probe);
    const out = { side: getComputedStyle(side).color, accent: getComputedStyle(probe).color };
    probe.remove();
    return out;
  });
  const resting = await accent();
  expect(resting.side).not.toBe(resting.accent);
  await fold.hover();
  const hovered = await accent();
  expect(hovered.side).toBe(hovered.accent);

  await fold.click();
  await expect(fold).toHaveAttribute('aria-expanded', 'true');
  expect(await shown(), 'opened: all five').toBe('true,true,true,true,true');
  await expect(fold).toHaveText(/^Trivia\s*▲$/);
  await expect(facts.nth(2).locator('strong.sc-b'), 'format tags in a fact that was folded').toHaveText('bold');
  await expect(facts.nth(3).locator('.profile-trivia-term')).toHaveText('Term', { useInnerText: true });

  await fold.click();
  expect(await shown(), 'closed again').toBe('true,true,false,false,false');
  await expect(fold).toHaveText(/^Trivia\s*3 more\s*▼$/);

  // The keyboard opens it too, and can see where it is.
  await fold.focus();
  await page.keyboard.press('Enter');
  await expect(fold).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(fold).toBeFocused();
  expect(await fold.evaluate(b => getComputedStyle(b).outlineStyle), 'a focus ring').toBe('solid');
  expect(errors).toEqual([]);
});

test('two facts have nothing to fold, and three fold one', async ({ page }) => {
  await mockSite(page);
  await page.goto('/characters/Boomcat/index.html', { waitUntil: 'domcontentloaded' });
  await expect(section(page)).toBeVisible({ timeout: 20000 });
  await expect(section(page).locator('[data-trivia-fold]'), 'the page\'s two facts').toHaveCount(0);

  const out = await page.evaluate(() => ['One', 'One,Two,Three'].map(list => {
    const box = window.profileDescription({ trivia: list.split(',') });
    const fold = box.querySelector('[data-trivia-fold]');
    return { heading: box.querySelector('.profile-trivia-title').textContent, fold: !!fold, hidden: box.querySelectorAll('.profile-trivia li[hidden]').length };
  }));
  expect(out).toEqual([
    { heading: 'Trivia', fold: false, hidden: 0 },
    { heading: 'Trivia1 more▼', fold: true, hidden: 1 },
  ]);
});

test('the order: base-only last, hidden and unpublished left out, no wrap at the ends', async ({ page }) => {
  await mockSite(page);
  await page.goto('/characters/Boomcat/index.html', { waitUntil: 'domcontentloaded' });
  await expect(section(page)).toBeVisible({ timeout: 20000 });

  const pagerFor = (pageId) => page.evaluate(async (pageId) => {
    const host = document.createElement('div');
    host.replaceChildren(window.profileDescription({ quote: 'q' }));
    document.body.appendChild(host);
    await window.fillProfilePager(host, pageId);
    const nav = host.querySelector('[data-profile-pager]');
    const name = (sel) => { const a = nav.querySelector(`${sel} .profile-pager-name`); return a ? a.textContent : null; };
    const rows = [...nav.querySelectorAll('.profile-pager-link')]
      .map(a => (a.classList.contains('profile-pager-prev') ? 'Previous' : 'Next'));
    const out = { shown: !nav.hidden, rows, prev: name('.profile-pager-prev'), next: name('.profile-pager-next') };
    host.remove();
    return out;
  }, pageId);

  expect(await pagerFor('zzq_alpha'), 'the first has no Previous').toEqual({ shown: true, rows: ['Next'], prev: null, next: 'Boomcat' });
  expect(await pagerFor('zzq_charlie'), 'base-only comes after everyone else').toEqual({ shown: true, rows: ['Previous', 'Next'], prev: 'Boomcat', next: 'Zzq Base' });
  expect(await pagerFor('zzq_base'), 'the last has no Next, and nothing wraps').toEqual({ shown: true, rows: ['Previous'], prev: 'Zzq Charlie', next: null });
  expect(await pagerFor('zzq_hidden'), 'a hidden page gets none').toEqual({ shown: false, rows: [], prev: null, next: null });
});

test('with no quote or trivia only Character Navigation shows, and a hidden page shows none of it', async ({ page }) => {
  await mockSite(page);
  await page.goto('/characters/Boomcat/index.html', { waitUntil: 'domcontentloaded' });
  await expect(section(page)).toBeVisible({ timeout: 20000 });

  const out = await page.evaluate(async () => {
    const run = async (pageId) => {
      const host = document.createElement('div');
      host.replaceChildren(window.profileDescription({ stats: [] }));
      document.body.appendChild(host);
      await window.fillProfilePager(host, pageId);
      const s = host.querySelector('.profile-desc');
      const r = {
        visible: getComputedStyle(s).display !== 'none',
        extras: s.querySelectorAll('.profile-quote, .profile-trivia').length,
        links: s.querySelectorAll('.profile-pager-link').length,
      };
      host.remove();
      return r;
    };
    return { shown: await run('boomcat'), hidden: await run('zzq_hidden') };
  });

  expect(out.shown).toEqual({ visible: true, extras: 0, links: 2 });
  expect(out.hidden.visible, 'nothing to show, so nothing left empty in the card').toBe(false);
});

test('quote, speaker and trivia are shown as text, never as markup', async ({ page }) => {
  const hostile = JSON.parse(JSON.stringify(DESC));
  hostile.profile.quote = '<img src=x onerror="window.__PWN=1">quote';
  hostile.profile.quoteSpeaker = '<b>who</b>';
  hostile.profile.trivia = ['<script>window.__PWN=1</script>fact', '<b>term</b> | <img src=x onerror="window.__PWN=1">tip'];
  await mockSite(page, hostile);
  await page.goto('/characters/Boomcat/index.html', { waitUntil: 'domcontentloaded' });
  await expect(section(page)).toBeVisible({ timeout: 20000 });

  await expect(section(page).locator('.profile-quote blockquote')).toContainText('<img src=x');
  await expect(section(page).locator('.profile-quote figcaption')).toContainText('<b>who</b>');
  await expect(section(page).locator('.profile-trivia li').first()).toContainText('<script>');
  // Both halves of a split fact.
  const term = section(page).locator('.profile-trivia-term');
  expect(await term.evaluate(t => t.firstChild.textContent)).toBe('<b>term</b>');
  expect(await term.locator('.profile-trivia-tip').evaluate(t => t.textContent)).toBe('<img src=x onerror="window.__PWN=1">tip');
  // Counted in the quote and trivia, where the hostile text is. Character
  // Navigation under them draws its neighbors' icons, and a made-up
  // character's is an <img> until its 404 comes back: on a busy runner the
  // count saw one (PR #284's CI, passed on the retry).
  expect(await section(page).locator('.profile-quote, .profile-trivia').locator('img, b, script').count()).toBe(0);
  expect(await page.evaluate(() => window.__PWN)).toBeUndefined();
});

// --- THE EDITOR ---

async function openProfileCard(page, desc) {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.setViewportSize({ width: 1400, height: 900 });
  await mockSite(page, desc);
  await page.goto('/edit.html?char=boomcat&type=character&tab=overview', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#overview-nav-profile')).toBeVisible({ timeout: 45000 });
  await page.locator('#overview-nav-profile').click();
  await expect(page.locator('#profile-quote-input')).toBeVisible();
  return errors;
}

const NO_PROFILE_TEXT = { ...DESC, profile: { stats: [], image: '' } };
const profileNow = (page) => page.evaluate(() => JSON.parse(JSON.stringify(window.editorMasterDescData.profile)));
const profileDeltas = (page) => page.evaluate(async () =>
  (await window.collectEditorDeltas()).filter(d => d.scope === 'profile').map(d => d.payload));

test('the Profile Card form edits the quote, speaker and trivia, the preview shows them, and Submit carries them', async ({ page }) => {
  const errors = await openProfileCard(page, NO_PROFILE_TEXT);

  await page.locator('#profile-quote-input').fill('Typed [b]quote[/b]');
  await page.locator('#profile-quote-speaker-input').fill('Typed Speaker');
  await page.locator('#profile-trivia-input').fill('One\n\nTwo');

  await expect.poll(async () => {
    const p = await profileNow(page);
    return { quote: p.quote, quoteSpeaker: p.quoteSpeaker, trivia: p.trivia };
  }).toEqual({ quote: 'Typed [b]quote[/b]', quoteSpeaker: 'Typed Speaker', trivia: ['One', 'Two'] });

  const preview = page.locator('.live-preview-pane #tab-overview .profile-card .profile-desc');
  await expect(preview.locator('.profile-quote blockquote')).toContainText('Typed quote');
  await expect(preview.locator('.profile-trivia li')).toHaveCount(2);

  const deltas = await profileDeltas(page);
  expect(deltas).toHaveLength(1);
  expect(deltas[0]).toMatchObject({ quote: 'Typed [b]quote[/b]', quoteSpeaker: 'Typed Speaker', trivia: ['One', 'Two'] });
  expect(errors).toEqual([]);
});

test('emptying the fields leaves no change behind to submit', async ({ page }) => {
  await openProfileCard(page, NO_PROFILE_TEXT);

  await page.locator('#profile-quote-input').fill('temporary');
  await page.locator('#profile-trivia-input').fill('temporary');
  await page.locator('#profile-quote-input').fill('   ');
  await page.locator('#profile-trivia-input').fill('\n');

  await expect.poll(async () => Object.keys(await profileNow(page)).sort()).toEqual(['image', 'stats']);
  expect(await profileDeltas(page)).toEqual([]);
});

test('undo on the Profile Card puts the quote back', async ({ page }) => {
  await openProfileCard(page, NO_PROFILE_TEXT);

  await page.locator('#profile-quote-input').fill('first version');
  await expect.poll(async () => (await profileNow(page)).quote).toBe('first version');
  // History records on the same 400ms pause as the preview.
  await page.waitForTimeout(600);
  await page.locator('#profile-quote-input').fill('second version');
  await page.waitForTimeout(600);

  await page.locator('[data-form-undo]').click();
  await expect(page.locator('#profile-quote-input')).toHaveValue('first version');
  expect((await profileNow(page)).quote).toBe('first version');
});
