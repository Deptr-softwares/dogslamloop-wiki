// User badges: the ones earned by editing, the ones the review team votes on, and the
// two from the Halloween update. They live in user_profiles.badges, a list of ids, and an
// id earned on a page names it after a colon ('specialist:salaryman'). Up to three go
// beside a name, picked by their holder or the first three; the profile lists every one
// that is not hidden. Each is a skill slot with a picture in it.
//
// RLS, grants and the trigger that gives them are invisible to Playwright: the migration
// half here is static, and the SQL is probed on a local and a preview database.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');
const { fakeThreadRead } = require('./helpers/discussion-thread');

const MIGRATIONS = path.join(__dirname, '..', 'supabase', 'migrations');
const migration = name => fs.readFileSync(path.join(MIGRATIONS, name), 'utf8').replace(/--[^\n]*/g, ' ');
const FIRST = migration('20261023000000_user_badges.sql');
const CODE = migration('20261220000000_editor_badges.sql');
// A function as production runs it: its definition in the last migration that makes it.
function latest(fn) {
  const opener = `CREATE OR REPLACE FUNCTION "public"."${fn}"(`;
  let body = null;
  for (const file of fs.readdirSync(MIGRATIONS).filter(f => f.endsWith('.sql')).sort()) {
    const sql = migration(file);
    const start = sql.lastIndexOf(opener);
    if (start === -1) continue;
    const open = sql.indexOf('$$', start);
    body = sql.slice(start, sql.indexOf('$$', open + 2));
  }
  return body;
}
const GOLD = 'halloween-2026-gold';
const PLAIN = 'halloween-2026';
const THREAD = '/characters/Honored_one/index.html';

const SESSION = {
  access_token: 't',
  user: {
    id: 'u1', email: 'someone@site.test',
    user_metadata: { display_name: 'Boomcat' },
    app_metadata: { provider: 'email' }, identities: [{ provider: 'email' }],
  },
};

// supabase-js, with only the calls this feature makes answered.
async function mockSupabase(page, { session = null, profileRow = null, profiles = [], rows = [], approved = null, role = null } = {}) {
  await fakeThreadRead(page);
  await page.addInitScript((o) => {
    window.__upserts = [];
    window.__updates = [];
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
          client.auth.getSession = async () => ({ data: { session: o.session } });
          client.auth.onAuthStateChange = () => ({ data: { subscription: { unsubscribe() {} } } });
          client.rpc = async (name, params) => {
            if (name === 'get_discussion_thread') {
              return { data: window.__discussionThread(o.rows, params, { profiles: o.profiles }), error: null };
            }
            if (name === 'get_public_profiles') {
              return { data: o.profiles.filter(p => params.target_user_ids.includes(p.user_id)), error: null };
            }
            return { data: [], error: null };
          };
          const inert = new Proxy({}, {
            get(_t, prop) {
              if (prop === 'then') return (r) => r({ data: [], error: null });
              if (prop === 'single' || prop === 'maybeSingle') return async () => ({ data: null, error: null });
              return () => inert;
            },
          });
          client.from = (table) => {
            if (table === 'user_roles' && o.role) {
              const chain = { select: () => chain, eq: () => chain, single: async () => ({ data: { role: o.role }, error: null }) };
              return chain;
            }
            if (table === 'pending_revisions') {
              const asked = [];
              const chain = {
                select(...a) { asked.push(['select', ...a]); return chain; },
                eq(...a) { asked.push(['eq', ...a]); return chain; },
                then(resolve) { window.__counted = asked; return resolve({ data: null, count: o.approved, error: null }); },
              };
              return chain;
            }
            if (table === 'page_discussions') {
              const q = { top: false, parents: null, head: false };
              const chain = {
                select(_c, opt) { if (opt && opt.head) q.head = true; return this; },
                eq() { return this; },
                is(c, v) { if (c === 'parent_id' && v === null) q.top = true; return this; },
                in(c, v) { if (c === 'parent_id') q.parents = v; return this; },
                order() { return this; }, range() { return this; },
                then(resolve) {
                  if (q.head) return resolve({ data: null, count: o.rows.length, error: null });
                  if (q.parents) return resolve({ data: o.rows.filter(r => q.parents.includes(r.parent_id)), error: null });
                  return resolve({ data: q.top ? o.rows.filter(r => r.parent_id === null) : o.rows, error: null });
                },
              };
              return chain;
            }
            if (table === 'user_profiles') {
              const chain = {
                select() { return chain; }, eq() { return chain; },
                single: () => o.profileRow
                  ? Promise.resolve({ data: o.profileRow, error: null })
                  : Promise.reject(new Error('no rows')),
                upsert(payload) {
                  window.__upserts.push(payload);
                  return Promise.resolve({ data: [payload], error: null });
                },
                update(payload) {
                  return { eq: (col, val) => { window.__updates.push({ payload, where: [col, val] }); return Promise.resolve({ data: null, error: null }); } };
                },
              };
              return chain;
            }
            return inert;
          };
          return client;
        };
      },
    });
  }, { session, profileRow, profiles, rows, approved, role });
}

const post = (over = {}) => ({
  id: 'p1', page_id: 'honored_one', parent_id: null,
  author_id: 'u-other', author_name: 'mango_kun', body: 'Divergent Fist into Black Flash',
  status: 'visible', created_at: '2026-10-23T10:00:00Z', removed_at: null, removed_by: null,
  ...over,
});
const person = (over = {}) => ({
  user_id: 'u-other', display_name: 'mango_kun', bio: null, flair: null,
  is_private: false, standing: null, joined_at: null, badges: [], ...over,
});

async function openThread(page, profiles, rows = [post()]) {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await mockSupabase(page, { rows, profiles });
  await page.goto(THREAD, { waitUntil: 'networkidle' });
  await page.waitForSelector('#discussion-section .discussion-title');
  return errors;
}

// --- THE MIGRATION ---

test('the badges the database names are exactly the ones the site draws, with the same names and numbers', async ({ page }) => {
  // A name in SQL doubles its apostrophe: 'Frame Data''er'.
  const named = Object.fromEntries([...latest('badge_name').matchAll(/WHEN '([a-z-]+)' THEN '((?:[^']|'')+)'/g)].map(m => [m[1], m[2].replace(/''/g, "'")]));
  const numbers = Object.fromEntries([...latest('edit_rank').matchAll(/WHEN "approved" >= (\d+) THEN '([a-z-]+)'/g)].map(m => [m[2], Number(m[1])]));
  const goesWith = Object.fromEntries([...latest('propose_badge').matchAll(/WHEN '([a-z-]+)' THEN '(boomcat|incredible|certified)'/g)].map(m => [m[1], m[2]]));
  const award = latest('award_edit_badges');
  const progress = latest('badge_counts');
  // award_edit_badges()'s list: each counted badge, the count it reads, the number that gives it.
  const thresholds = Object.fromEntries([...award.matchAll(/\(\d+, '([a-z-]+)', '([a-z_]+)', (\d+)\)/g)].map(m => [m[1], { counts: m[2], goal: Number(m[3]) }]));

  await page.goto('/404.html', { waitUntil: 'domcontentloaded' });
  const site = await page.evaluate(async () => {
    await window.loadSiteFile('js/utility/user_badges.js');
    return { badges: window.SITE_BADGES, groups: window.BADGE_GROUPS, pageBadges: Object.keys(window.PAGE_BADGES.quality), browser: Object.keys(await window.visitCounts()) };
  });
  const ids = Object.keys(site.badges).filter(id => !id.startsWith('halloween-'));
  expect(named).toEqual(Object.fromEntries(ids.map(id => [id, site.badges[id].name])));
  expect(Object.keys(numbers)).toHaveLength(9);
  expect(numbers).toEqual(Object.fromEntries(ids.filter(id => site.badges[id].edits).map(id => [id, site.badges[id].edits])));
  // The corner keys count up the ladder, 1 to 9.
  const ladder = Object.entries(numbers).sort((a, b) => a[1] - b[1]).map(([id]) => site.badges[id].key);
  expect(ladder).toEqual(ladder.map((_, i) => String(i + 1)));
  // What the badges page counts toward each: a number my_badge_progress() gives, and the
  // goal the database gives it at.
  expect(site.badges.specialist).toMatchObject({ counts: 'one_character', goal: Number(award.match(/c\."edits" >= (\d+)/)[1]) });
  // Every other badge with a fixed goal is on the list, with the same count and number.
  expect(Object.keys(thresholds).length, 'the list was read').toBeGreaterThan(5);
  const fixed = ids.filter(id => site.badges[id].counts && site.badges[id].goal && !site.badges[id].edits && id !== 'specialist');
  expect(Object.fromEntries(fixed.map(id => [id, { counts: site.badges[id].counts, goal: site.badges[id].goal }]))).toEqual(thresholds);
  // Master of all: every character page there is, so its goal is the database's count.
  expect(site.badges['master-of-all']).toMatchObject({ counts: 'characters', of: 'all_characters' });
  expect(award).toMatch(/>= \("counts"->>'all_characters'\)::bigint\s+THEN ARRAY\['master-of-all'\]/);
  for (const [id, b] of Object.entries(site.badges)) {
    expect(Object.keys(site.groups), `${id}'s group`).toContain(b.group);
    // Each count is the database's, or one this browser keeps (the visiting badges).
    for (const key of [b.counts, b.of].filter(Boolean)) {
      if (site.browser.includes(key)) continue;
      expect(progress, `${id} reads '${key}'`).toContain(`'${key}'`);
    }
  }
  // The page badge an editor badge goes with, and that it is one a page can have.
  expect(goesWith).toEqual(Object.fromEntries(ids.filter(id => typeof site.badges[id].vote === 'string').map(id => [id, site.badges[id].vote])));
  expect(site.pageBadges).toEqual(expect.arrayContaining(Object.values(goesWith)));
  // The two that can be taken back or voted on are the ones with a vote.
  const voted = CODE.match(/split_part\("badge_id", ':', 1\)\s*= ANY \(ARRAY\[([^\]]+)\]\)/)[1].split(',').map(s => s.trim().replace(/'/g, ''));
  expect(voted.sort()).toEqual(ids.filter(id => site.badges[id].vote).sort());
  // Every picture is a file that is there.
  for (const [id, b] of Object.entries(site.badges)) {
    const file = b.image || b.mask;
    if (file) expect(fs.existsSync(path.join(__dirname, '..', file)), `${id}: ${file}`).toBe(true);
    else expect(b.mark, id).toBeTruthy();
  }
});

test('a person can write which badges they hide or show by their name, never which they have', async () => {
  expect(FIRST).toMatch(/REVOKE INSERT, UPDATE ON TABLE "public"\."user_profiles" FROM "authenticated"/);
  const grants = [...(FIRST + CODE).matchAll(/GRANT (?:INSERT|UPDATE) \(([^)]+)\)\s+ON TABLE "public"\."user_profiles" TO "authenticated"/g)]
    .flatMap(g => g[1].split(',').map(c => c.trim().replace(/"/g, '')));
  expect(grants).toEqual(expect.arrayContaining(['bio', 'flair', 'is_private', 'hidden_badges', 'shown_badges']));
  expect(grants).not.toContain('badges');
  expect(CODE, 'three at most, and only ones they have').toMatch(/CHECK \("shown_badges" <@ "badges" AND "cardinality"\("shown_badges"\) <= 3\)/);
});

test('the profile reader keeps its privacy rules and hands out only shown badges', async () => {
  const fn = CODE.slice(CODE.indexOf('CREATE FUNCTION "public"."get_public_profiles"'));
  expect(fn).toMatch(/CASE WHEN COALESCE\(up\."is_private", false\) THEN NULL ELSE up\."bio" END/);
  expect(fn).not.toMatch(/au\."email"|->>'email'/);
  expect(fn).toMatch(/target_user_ids"\[1:200\]/);
  expect(fn).toMatch(/IS DISTINCT FROM 'viewer'/);
  expect(fn, 'a hidden badge is filtered out in the database').toMatch(/NOT \(held\.id = ANY \(COALESCE\(up\."hidden_badges"/);
  expect(fn, 'and out of the ones by their name').toMatch(/NOT \(picked\.id = ANY \(COALESCE\(up\."hidden_badges"/);
  expect(fn).toMatch(/GRANT EXECUTE ON FUNCTION "public"\."get_public_profiles"\(uuid\[\]\) TO "anon"/);
});

test('the Overseer search matches the display name and never touches an address', async () => {
  const fn = CODE.slice(CODE.indexOf('FUNCTION "public"."find_users"'), CODE.indexOf('ALTER FUNCTION "public"."add_game_update"'));
  expect(fn).toMatch(/IF NOT "public"\."is_staff"\(\)/);
  expect(fn).not.toMatch(/email/i);
  expect(fn).toMatch(/'Anonymous'/);
});

// --- BESIDE A NAME ---

test('shown badges sit after the flair as skill slots, named on hover, gold framed in gold', async ({ page }) => {
  const errors = await openThread(page, [person({ flair: 'Pro Player', badges: [GOLD, PLAIN, 'not-a-badge'] })]);
  const author = page.locator('.discussion-author-link').first();
  const slots = author.locator('.user-badge');
  await expect(slots).toHaveCount(2);

  const seen = await author.evaluate((a) => {
    const flair = a.querySelector('.discussion-flair');
    const [gold, plain] = a.querySelectorAll('.user-badge');
    const img = gold.querySelector('img');
    const named = el => el.getAttribute('role') === 'img' && el.getAttribute('aria-label');
    return {
      afterFlair: !!(flair.compareDocumentPosition(gold) & Node.DOCUMENT_POSITION_FOLLOWING),
      title: gold.dataset.tip, name: named(gold), src: img.getAttribute('src'),
      goldFrame: getComputedStyle(gold).borderTopColor, plainFrame: getComputedStyle(plain).borderTopColor,
      plainTitle: plain.dataset.tip,
    };
  });
  expect(seen).toMatchObject({ afterFlair: true, title: 'DSL Halloween 2026 - Gold Ver', name: 'DSL Halloween 2026 - Gold Ver', plainTitle: 'DSL Halloween 2026' });
  expect(seen.src).toMatch(/medias\/images\/GoldenPumpkin2026\.png$/);
  expect(seen.goldFrame).toBe('rgb(242, 201, 76)');
  expect(seen.plainFrame).not.toBe(seen.goldFrame);
  // The picture really loads from a page two folders deep.
  await expect.poll(() => slots.first().locator('img').evaluate(i => i.naturalWidth)).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});

test('a person with badges and no flair still shows them; one with none, or a site ahead of its database, shows none', async ({ page }) => {
  const errors = await openThread(page, [
    person({ badges: [PLAIN] }),
    person({ user_id: 'u-none', badges: [] }),
    // get_public_profiles before the release has no badges column at all.
    { user_id: 'u-old', display_name: 'old', bio: null, flair: null, is_private: false, standing: null, joined_at: null },
  ], [post(), post({ id: 'p2', author_id: 'u-none', author_name: 'nobody' }), post({ id: 'p3', author_id: 'u-old', author_name: 'old' })]);
  const author = (id) => page.locator(`.discussion-author-link[data-profile-user="${id}"]`);
  await expect(author('u-other').locator('.user-badge')).toHaveCount(1);
  await expect(author('u-other').locator('.user-badge')).toHaveAttribute('data-tip', 'DSL Halloween 2026');
  await expect(author('u-other').locator('.discussion-flair')).toHaveCount(0);
  // Drawn by now: the badge above came from the same pass.
  await expect(author('u-none')).toHaveText('nobody');
  await expect(author('u-none').locator('.user-badge')).toHaveCount(0);
  await expect(author('u-old')).toHaveText('old');
  await expect(author('u-old').locator('.user-badge')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('three at most go beside a name: voted ones first, then the rank, or the ones they picked', async ({ page }) => {
  const all = [PLAIN, 'first-responder', 'rank-senior', 'specialist:salaryman', 'goat'];
  const errors = await openThread(page, [
    person({ badges: all, shown_badges: null }),
    person({ user_id: 'u-picked', badges: all, shown_badges: [PLAIN, 'specialist:salaryman'] }),
    person({ user_id: 'u-none', badges: all, shown_badges: [] }),
  ], [post(), post({ id: 'p2', author_id: 'u-picked', author_name: 'picky' }), post({ id: 'p3', author_id: 'u-none', author_name: 'shy' })]);
  const tips = id => page.locator(`.discussion-author-link[data-profile-user="${id}"] .user-badge`)
    .evaluateAll(slots => slots.map(s => s.dataset.tip));
  await expect.poll(() => tips('u-other')).toEqual(['GOAT', 'Senior Editor', expect.stringMatching(/^Specialist: ./)]);
  expect(await tips('u-picked')).toEqual([expect.stringMatching(/^Specialist: ./), 'DSL Halloween 2026']);
  expect(await tips('u-none')).toEqual([]);
  expect(errors).toEqual([]);
});

test('every rank is the one pencil in its own color, and Virtuoso has its own picture', async ({ page }) => {
  await openThread(page, [
    person({ badges: ['rank-novice'] }), person({ user_id: 'u-2', badges: ['rank-master'] }), person({ user_id: 'u-3', badges: ['rank-virtuoso'] }),
  ], [post(), post({ id: 'p2', author_id: 'u-2' }), post({ id: 'p3', author_id: 'u-3' })]);
  const slot = id => page.locator(`.discussion-author-link[data-profile-user="${id}"] .user-badge`);
  await expect(slot('u-3').locator('img')).toHaveAttribute('src', /badge-virtuoso\.png$/);
  const painted = id => slot(id).evaluate(s => {
    const mask = s.querySelector('.px-icon');
    return { frame: getComputedStyle(s).borderTopColor, ink: getComputedStyle(mask).backgroundColor, art: getComputedStyle(mask).maskImage || getComputedStyle(mask).webkitMaskImage };
  });
  const [novice, master] = [await painted('u-other'), await painted('u-2')];
  for (const p of [novice, master]) {
    expect(p.art).toMatch(/medias\/images\/badge-pencil\.png/);
    expect(p.ink, 'the pencil is drawn in the frame\'s color').toBe(p.frame);
  }
  expect(novice.ink).not.toBe(master.ink);
});

// --- ON A PROFILE ---

test('their profile names each badge they show and how it was earned', async ({ page }) => {
  await openThread(page, [person({ badges: [GOLD] })]);
  await page.locator('.discussion-author-link').first().click();
  const box = page.locator('#pubprofile-badges');
  await expect(box).toBeVisible();
  await expect(box.locator('.pubprofile-badge')).toHaveCount(1);
  await expect(box).toContainText('DSL Halloween 2026 - Gold Ver');
  await expect(box).toContainText('Hit the final Black Flash on the first try');

  // Every badge there is, from theirs.
  await box.locator('.badges-page-link').click();
  await expect(page).toHaveURL(/\/badges\.html$/);
  await expect(page.locator('#badges-root .badges-card[data-badge="halloween-2026-gold"]')).toBeVisible();
});

test('their profile lists every badge, past three, and names the page of one earned on a page', async ({ page }) => {
  await openThread(page, [person({ badges: [GOLD, 'rank-senior', 'specialist:salaryman', 'jack-of-all-trades', 'not-a-badge'], shown_badges: [] })]);
  await page.locator('.discussion-author-link').first().click();
  const rows = page.locator('#pubprofile-badges .pubprofile-badge');
  await expect(rows).toHaveCount(4);
  await expect(rows.nth(0)).toContainText('Get at least 100 edits to be approved.');
  // The page's own name from the site's list, not its id.
  await expect(rows.nth(1)).toContainText(/40 edits approved on one character: [A-Z]/);
});

test('a profile with no badges shows no badge box, even after one that had them', async ({ page }) => {
  await openThread(page, [person({ badges: [GOLD] }), person({ user_id: 'u-none', display_name: 'nobody' })],
    [post(), post({ id: 'p2', author_id: 'u-none', author_name: 'nobody' })]);
  await page.locator('.discussion-author-link[data-profile-user="u-other"]').click();
  await expect(page.locator('#pubprofile-badges')).toBeVisible();
  await page.locator('#public-profile-overlay button', { hasText: 'CLOSE' }).click();
  await page.locator('.discussion-author-link[data-profile-user="u-none"]').click();
  await expect(page.locator('#pubprofile-name')).toHaveText('nobody');
  await expect(page.locator('#pubprofile-badges')).toBeHidden();
});

// --- YOUR OWN PROFILE: SHOW OR HIDE ---

async function openOwnProfile(page, profileRow, { approved = null, role = null } = {}) {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await mockSupabase(page, { session: SESSION, profileRow, approved, role });
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.locator('#dock-btn-auth').click();
  await expect(page.locator('#profile-modal-overlay')).toBeVisible();
  return errors;
}

test('each badge has SHOW, and the save sends which ones are hidden', async ({ page }) => {
  const errors = await openOwnProfile(page, {
    user_id: 'u1', bio: null, flair: null, is_private: false,
    badges: [GOLD, PLAIN, 'future-badge'], hidden_badges: [PLAIN, 'future-badge'],
  });
  const rows = page.locator('#profile-badges-field .profile-badge-row');
  await expect(page.locator('#profile-badges-field')).toBeVisible();
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText('DSL Halloween 2026 - Gold Ver');
  const gold = rows.nth(0).getByLabel('SHOW');
  const plain = rows.nth(1).getByLabel('SHOW');
  await expect(gold).toBeChecked();
  await expect(plain).not.toBeChecked();

  // The badge and its words are the label: clicking its name flips it.
  await rows.nth(0).locator('strong').click();
  await expect(gold).not.toBeChecked();
  await plain.check();
  await page.locator('#btn-profile-save').click();
  await expect.poll(() => page.evaluate(() => window.__updates.length)).toBe(1);
  const [{ payload: saved, where }] = await page.evaluate(() => window.__updates);
  // An UPDATE of their own row: an upsert cannot carry hidden_badges.
  expect(where).toEqual(['user_id', 'u1']);
  expect(await page.evaluate(() => window.__upserts)).toEqual([]);
  // A badge this page cannot draw stays hidden; the one unticked is hidden now.
  expect(saved.hidden_badges).toEqual(['future-badge', GOLD]);
  expect(saved).not.toHaveProperty('badges');
  // This row came from a database with no such column yet.
  expect(saved).not.toHaveProperty('shown_badges');
  await expect(page.locator('#profile-feedback')).not.toHaveClass(/profile-feedback-bad/);
  expect(errors).toEqual([]);
});

const HOLDS = ['rank-senior', 'specialist:salaryman', 'jack-of-all-trades', 'goat', GOLD];
const own = (over = {}) => ({ user_id: 'u1', bio: null, flair: null, is_private: false, badges: HOLDS, hidden_badges: [], shown_badges: null, ...over });
const nameTick = (page, badge) => page.getByLabel(`Show ${badge} beside your name`);
const saveProfile = async (page) => {
  await page.locator('#btn-profile-save').click();
  await expect.poll(() => page.evaluate(() => window.__updates.length)).toBe(1);
  return page.evaluate(() => window.__updates[0].payload);
};

test('NAME picks the three beside their name, and a fourth cannot be ticked', async ({ page }) => {
  const errors = await openOwnProfile(page, own());
  // Nothing picked yet: the ticks say what the site shows by itself.
  for (const on of ['GOAT', 'Senior Editor', 'Specialist']) await expect(nameTick(page, on)).toBeChecked();
  await expect(nameTick(page, 'Jack of all Trades')).not.toBeChecked();
  await expect(nameTick(page, 'Jack of all Trades')).toBeDisabled();

  await nameTick(page, 'Specialist').uncheck();
  await expect(nameTick(page, 'Jack of all Trades')).toBeEnabled();
  await nameTick(page, 'DSL Halloween 2026 - Gold Ver').check();
  await expect(nameTick(page, 'Jack of all Trades')).toBeDisabled();
  // A hidden badge cannot be beside the name either, and leaves its place free.
  await page.locator('.profile-badge-main', { hasText: 'GOAT' }).getByRole('checkbox').uncheck();
  await expect(nameTick(page, 'GOAT')).not.toBeChecked();
  await expect(nameTick(page, 'GOAT')).toBeDisabled();
  await expect(nameTick(page, 'Jack of all Trades')).toBeEnabled();

  const saved = await saveProfile(page);
  expect(saved.shown_badges).toEqual(['rank-senior', GOLD]);
  expect(saved.hidden_badges).toEqual(['goat']);
  expect(errors).toEqual([]);
});

test('someone who never touched NAME saves no pick, so a better badge later still shows', async ({ page }) => {
  await openOwnProfile(page, own());
  await page.locator('#profile-bio').fill('Hello');
  const saved = await saveProfile(page);
  expect(saved.bio).toBe('Hello');
  expect(saved).not.toHaveProperty('shown_badges');
});

test('a person sees how far the next rank is, from their own approved edits', async ({ page }) => {
  await openOwnProfile(page, own(), { approved: 137 });
  const next = page.locator('#profile-badges-next');
  await expect(next).toContainText('Next: Master Editor');
  await expect(next).toContainText('137 of 250 edits approved');
  const share = await next.locator('.profile-badges-bar').evaluate(bar =>
    bar.firstElementChild.getBoundingClientRect().width / bar.clientWidth);
  expect(share).toBeCloseTo(137 / 250, 2);
  const asked = await page.evaluate(() => window.__counted);
  expect(asked).toEqual(expect.arrayContaining([['eq', 'author_id', 'u1'], ['eq', 'status', 'approved']]));

  // Every badge there is, from their own.
  await page.locator('#profile-badges-field .badges-page-link').click();
  await expect(page).toHaveURL(/\/badges\.html$/);
  await expect(page.locator('#badges-root .badges-card').first()).toBeVisible();
});

test('the steps at 5 and 25 are goals on the way: 3 edits aim at Apprentice, 12 at Adept', async ({ page }) => {
  await openOwnProfile(page, own({ badges: ['rank-novice'] }), { approved: 3 });
  await expect(page.locator('#profile-badges-next')).toContainText('Next: Apprentice Editor');
  await expect(page.locator('#profile-badges-next')).toContainText('3 of 5 edits approved');
  const other = await page.context().newPage();
  await openOwnProfile(other, own({ badges: ['rank-journeyman'] }), { approved: 12 });
  await expect(other.locator('#profile-badges-next')).toContainText('Next: Adept Editor');
  await expect(other.locator('#profile-badges-next')).toContainText('12 of 25 edits approved');
  await other.close();
});

test('with no badge yet the first one is the goal; past Virtuoso, or banned, there is none', async ({ page }) => {
  await openOwnProfile(page, null, { approved: 0 });
  await expect(page.locator('#profile-badges-next')).toBeVisible();
  await expect(page.locator('#profile-badges-next')).toContainText('Next: Novice Editor');
  await expect(page.locator('#profile-badges-next')).toContainText('0 of 1 edits approved');
  await expect(page.locator('#profile-badges-hint')).toBeHidden();

  for (const given of [{ approved: 1000 }, { approved: 5, role: 'viewer' }]) {
    const other = await page.context().newPage();
    await openOwnProfile(other, own({ badges: ['rank-novice'] }), given);
    await expect(other.locator('.profile-badge-row')).toHaveCount(1);
    await other.waitForLoadState('networkidle');
    await expect(other.locator('#profile-badges-next')).toHaveText('');
    await other.close();
  }
});

test('before the release, with no badges column, the field stays away and the save sends nothing about badges', async ({ page }) => {
  await openOwnProfile(page, { user_id: 'u1', bio: 'hi', flair: null, is_private: false });
  await expect(page.locator('#profile-badges-field')).toBeHidden();
  await page.locator('#btn-profile-save').click();
  await expect.poll(() => page.evaluate(() => window.__upserts.length)).toBe(1);
  const [saved] = await page.evaluate(() => window.__upserts);
  expect(Object.keys(saved).sort()).toEqual(['bio', 'flair', 'is_private', 'user_id']);
});
