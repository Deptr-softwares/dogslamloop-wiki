// The character tab vocabulary has exactly one definition.
//
// js/utility/character_tabs.js owns the list of character tabs. Before it existed, the
// list was written out by hand at ~20 sites across 13 files - ten JS modules
// and three HTML pages. Crucially, none of those copies were wrong: each was a
// deliberately different subset (overseer.html has no Ultimate button because
// admin-modes.js injects it; gallery is absent everywhere in the editor because
// it has no editor). That is what made adding a tab dangerous - the correct
// answer differed per site, and nothing checked it.
//
// This project has already paid for that once, with page types: see
// scripts/page-types.js's header. Its lesson is the one applied here - derive
// the expectation, never restate the list, because restating it is how the
// drift happened.
//
// The test that matters most is the last one: it fails if a tab is added to the
// vocabulary but its button is missing from overseer.html or edit.html, which is
// precisely the mistake adding Combos and Starter Guide by hand would have made.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const VOCAB_FILE = path.join(ROOT, 'js', 'utility', 'character_tabs.js');

// Loaded by evaluating the real module against a stand-in window, so this file
// never holds a second copy of the list it is policing.
function loadVocabulary() {
  const src = fs.readFileSync(VOCAB_FILE, 'utf8');
  const fakeWindow = {};
  new Function('window', src)(fakeWindow);
  return fakeWindow;
}

const vocab = loadVocabulary();
const ALL_IDS = vocab.CHARACTER_TABS.map(t => t.id);
const ALL_LABELS = vocab.CHARACTER_TABS.map(t => t.label);

test('the vocabulary module loads and describes every tab', () => {
  expect(ALL_IDS.length).toBeGreaterThan(0);
  for (const tab of vocab.CHARACTER_TABS) {
    expect(tab.id, 'every tab needs an id').toBeTruthy();
    expect(tab.label, `${tab.id} needs a label`).toBeTruthy();
    expect(tab.panelClass, `${tab.id} needs a panel class`).toBeTruthy();
  }
  // Exactly one tab starts visible, or page_router and admin-preview disagree
  // about what a freshly loaded page looks like.
  expect(vocab.CHARACTER_TABS.filter(t => t.isDefault)).toHaveLength(1);
});

test('no other JS file restates the tab list', () => {
  // Finds array literals whose quoted contents are all tab ids. Three is the
  // threshold: `['skills', 'specials']` is plausibly an unrelated pair, but
  // three known tab ids in a row is a copy of the vocabulary.
  //
  // Covers tests/ as well as js/. The first copy this missed lived in
  // tests/page-skeleton-parity.spec.js, and a spec holding its own copy is
  // worse than a module holding one - it turns a real regression into a green
  // suite, or a vocabulary change into a spurious failure.
  const offenders = [];
  const jsFiles = require('../scripts/asset-version.js').SHARED_MODULES
    .filter(f => f !== 'utility/character_tabs.js')
    .map(f => ['js', f]);
  const testFiles = fs.readdirSync(path.join(ROOT, 'tests'))
    .filter(f => f.endsWith('.spec.js') && f !== path.basename(__filename))
    .map(f => ['tests', f]);

  for (const [dir, name] of jsFiles.concat(testFiles)) {
    let src = fs.readFileSync(path.join(ROOT, dir, name), 'utf8');

    // Object-form lists count too. js/pages/core/page_boot.js held the tab list as
    // [{ id: 'overview' }, { id: 'm1s' }, …] and this scan walked straight
    // past it for months of edits, because it only understood arrays of bare
    // strings. Flattening `{ id: 'x' }` to `'x'` first makes both forms look
    // the same to the matcher below.
    src = src.replace(/\{\s*id:\s*('[^']*'|"[^"]*")\s*\}/g, '$1');

    const arrays = src.match(/\[[^[\]{}()]*\]/g) || [];

    for (const literal of arrays) {
      const quoted = (literal.match(/'[^']*'|"[^"]*"/g) || [])
        .map(s => s.slice(1, -1));
      if (quoted.length < 3) continue;

      // Ids or labels. Labels matter as much: three specs restated the strip
      // as ['Overview & Strategy', 'M1s', ...] and an id-only scan walked
      // straight past them.
      const vocabulary = quoted.every(s => ALL_IDS.includes(s)) ? ALL_IDS
        : quoted.every(s => ALL_LABELS.includes(s)) ? ALL_LABELS
          : null;
      if (!vocabulary) continue;

      // In vocabulary order, or it is not a copy of the vocabulary. A spec
      // asserting which tabs one fixture happens to touch legitimately lists
      // tab ids - tests/revision-tab-nav.spec.js has ['matchups', 'overview',
      // 'skills'] - and that is data, not a restatement. A copy of the list
      // keeps the list's order; unordered data almost never does.
      const positions = quoted.map(s => vocabulary.indexOf(s));
      const inOrder = positions.every((p, i) => i === 0 || p > positions[i - 1]);
      if (!inOrder) continue;

      offenders.push(`${dir}/${name}: ${literal.replace(/\s+/g, ' ')}`);
    }
  }

  expect(
    offenders,
    'derive these from window.getCharacterTabIds() instead - see js/utility/character_tabs.js'
  ).toEqual([]);
});

test('the reader page builds exactly the static tabs, in vocabulary order', async ({ page }) => {
  // Boomcat declares no modes and is not base-only, so it gets the plain strip.
  await page.goto('/characters/Boomcat/index.html', { waitUntil: 'networkidle' });

  // includeOptional: this asserts what page_router DRAWS, and it draws the
  // optional tabs too - hidden, for applyOptionalTabVisibility to un-hide once
  // the page row lands. Whether an optional tab is VISIBLE is
  // tests/techs-tab.spec.js's claim, not this one's.
  const expected = vocab.getCharacterTabIds({ includeOptional: true });
  const rendered = await page.evaluate(() =>
    Array.from(document.querySelectorAll('.character-nav button[id^="nav-"]')).map(b => b.id.slice(4))
  );

  expect(rendered).toEqual(expected);

  // And every one has the panel it switches to. A button with no panel is a
  // tab that looks present and does nothing when clicked.
  for (const id of expected) {
    await expect(page.locator(`#tab-${id}`)).toHaveCount(1);
  }
});

test('clicking EVERY tab actually switches to it', async ({ page }) => {
  // The strip rendering is not the claim; the strip working is.
  //
  // Every tab, not a representative one. The first version of this drove only
  // the LAST tab - Gallery - and passed while Combos and Starter Guide were
  // completely inert: js/pages/core/page_boot.js registered a hardcoded id list with
  // setupTabs that predated them, so their buttons existed, were drawn, and
  // did nothing when clicked. Gallery was in that stale list, so the one tab
  // this checked was the one tab that could not fail.
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));

  await page.goto('/characters/Boomcat/index.html', { waitUntil: 'networkidle' });

  for (const id of vocab.getCharacterTabIds()) {
    await page.locator(`#nav-${id}`).click();

    // Asserts the `hidden` class rather than toBeVisible(): a tab with no
    // content yet renders an empty div, and an empty div has zero height, so
    // it is never "visible" to Playwright even when the switch worked
    // perfectly. The structural claim is which panel is hidden.
    await expect(page.locator(`#tab-${id}`), `#tab-${id} should be showing`)
      .not.toHaveClass(/\bhidden\b/);
    await expect(page.locator(`#nav-${id}`), `#nav-${id} should be active`)
      .toHaveClass(/\bactive\b/);

    // And every other tab went away, which is what proves setupTabs owns the
    // whole strip rather than just un-hiding the one clicked.
    for (const other of vocab.getCharacterTabIds().filter(o => o !== id)) {
      await expect(page.locator(`#tab-${other}`), `#tab-${other} should be hidden while ${id} is open`)
        .toHaveClass(/\bhidden\b/);
    }
  }

  expect(errors, 'switching tabs must not throw').toEqual([]);
});

test('a base-only character gets Ultimate between Innate and Combos, and Gallery is last', async ({ page }) => {
  // The owner's order, 2026-12-27: "Overview & Strategy > M1s > Skills > Innate >
  // Ultimate (for Base-only character) > Combos > Techs > Starter Guide > Matchups >
  // Counterplay > Changelog > Gallery". Base-only characters carry one extra tab,
  // and its place is part of the contract: with the rest of the kit, and Gallery
  // still the end of the page (the owner, 2026-08-16).
  await page.addInitScript(() => {
    Object.defineProperty(window, 'supabase', {
      configurable: true,
      get() { return window.__lib; },
      set(lib) {
        window.__lib = lib;
        if (lib && lib.createClient && !lib.__patched) {
          const orig = lib.createClient.bind(lib);
          lib.createClient = (...args) => {
            const client = orig(...args);
            const origFrom = client.from.bind(client);
            client.from = (table) => {
              if (table !== 'page_data') return origFrom(table);
              const chain = {
                select() { return chain; },
                eq() { return chain; },
                single: async () => ({
                  data: {
                    desc_data: {},
                    frame_data: {
                      m1s: [], skills: [], specials: [],
                      ultimateAtk: [{ id: 'u', name: 'Locust Swarm', stats: [] }],
                    },
                  },
                  error: null,
                }),
              };
              return chain;
            };
            client.auth.getSession = async () => ({ data: { session: null } });
            return client;
          };
          lib.__patched = true;
        }
      },
    });
  });

  // locust_guy is flagged is_base_only in the real registry.
  await page.goto('/characters/Locust_guy/index.html', { waitUntil: 'networkidle' });
  await expect(page.locator('#nav-ultimateAtk')).toBeVisible();

  const rendered = await page.evaluate(() =>
    Array.from(document.querySelectorAll('.character-nav button[id^="nav-"]')).map(b => b.id.slice(4))
  );

  // Derived from the vocabulary's own ordering, so moving the entry in
  // character_tabs.js is what moves this expectation.
  expect(rendered).toEqual(vocab.getCharacterTabIds({ includeInjected: true, includeOptional: true }));

  const ultimateAt = rendered.indexOf('ultimateAtk');
  expect(rendered[ultimateAt - 1]).toBe('specials');
  expect(rendered[ultimateAt + 1]).toBe('combos');
  expect(rendered.slice(-2)).toEqual(['changelog', 'gallery']);
});

test('overseer.html and edit.html ship a button and a panel for every tab they own', () => {
  // THE point of this file. Adding a tab to the vocabulary without adding its
  // markup here gives a tab that exists for readers and is invisible to the
  // reviewer approving it - the same class of bug as v0.15's merged-ticket
  // diff, where a reviewer approved five edits while seeing two.
  //
  // The two surfaces genuinely differ, and the difference is data:
  //   overseer.html - static editable tabs. Ultimate is injected by admin-modes.js.
  //   edit.html  - the same plus Ultimate, which it ships hidden and
  //                editor-modes.js un-hides for a base-only character.
  const adminHtml = fs.readFileSync(path.join(ROOT, 'overseer.html'), 'utf8');
  const editHtml = fs.readFileSync(path.join(ROOT, 'edit.html'), 'utf8');

  const missing = [];

  for (const id of vocab.getCharacterTabIds({ editableOnly: true })) {
    if (!adminHtml.includes(`id="nav-${id}"`)) missing.push(`overseer.html is missing button nav-${id}`);
    if (!adminHtml.includes(`id="tab-${id}"`)) missing.push(`overseer.html is missing panel tab-${id}`);
  }

  for (const id of vocab.getCharacterTabIds({ includeInjected: true, editableOnly: true })) {
    if (!editHtml.includes(`id="edit-nav-${id}"`)) missing.push(`edit.html is missing button edit-nav-${id}`);
    // The PANEL as well as the button. Checking only the button was this
    // test's own blind spot: edit.html got its Starter Guide button and no
    // #tab-starterGuide, so the editor's live preview silently rendered
    // nothing while every other part of the tab worked.
    if (!editHtml.includes(`id="tab-${id}"`)) missing.push(`edit.html is missing panel tab-${id}`);
  }

  // Gallery became editable in v0.18 F9, and this is the deliberate change the
  // previous version of this assertion asked for. It stays as an assertion
  // rather than being deleted: the flag is what puts the tab in
  // EDITOR_MAJOR_TABS and ADMIN_CHARACTER_TABS, so flipping it back would drop
  // the tab out of both strips while the markup above still existed - which is
  // a harder failure to read than a missing panel.
  const galleryTab = vocab.CHARACTER_TABS.find(t => t.id === 'gallery');
  expect(galleryTab && galleryTab.editable, 'gallery is editable as of v0.18 F9').toBe(true);

  expect(missing).toEqual([]);
});

test('overseer.html and edit.html draw their strips in vocabulary order, with its labels', () => {
  // The test above checks that each button EXISTS, which is all it ever needed
  // to while the two static strips only ever gained tabs. The owner's 2026-09-28
  // reorder (M1s, Skills, Innate before Combos) and the Specials label becoming
  // Innate are the first changes it cannot see: a strip left in the old order,
  // or still reading "Specials", passes it. The reader page is built from the
  // vocabulary and cannot drift; these two are markup, so they are read here.
  const decode = s => s.replace(/&amp;/g, '&').trim();
  const stripOf = (html, navId, idPrefix) => {
    const nav = new RegExp(`<nav id="${navId}"[\\s\\S]*?</nav>`).exec(html);
    expect(nav, `${navId} not found`).not.toBeNull();
    const buttons = [];
    const re = new RegExp(`id="${idPrefix}([A-Za-z0-9]+)"[\\s\\S]*?class="btn-manga-text">([^<]*)<`, 'g');
    let m;
    while ((m = re.exec(nav[0]))) buttons.push(`${m[1]}: ${decode(m[2])}`);
    return buttons;
  };
  const expected = (opts, labelOf) => vocab.getCharacterTabIds(opts).map(id => {
    const tab = vocab.CHARACTER_TABS.find(t => t.id === id);
    return `${id}: ${labelOf(tab)}`;
  });

  // Optional tabs included: both strips draw Techs, hidden, for
  // applyOptionalTabVisibility to reveal.
  const adminHtml = fs.readFileSync(path.join(ROOT, 'overseer.html'), 'utf8');
  expect(stripOf(adminHtml, 'preview-tab-nav', 'nav-'))
    .toEqual(expected({ editableOnly: true, includeOptional: true }, t => t.label));

  const editHtml = fs.readFileSync(path.join(ROOT, 'edit.html'), 'utf8');
  expect(stripOf(editHtml, 'editor-tab-nav', 'edit-nav-'))
    .toEqual(expected({ editableOnly: true, includeOptional: true, includeInjected: true },
      t => t.editorLabel || t.label));
});
