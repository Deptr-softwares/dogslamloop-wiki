// v0.16 bug 5: "Intercept-and-edit does not work on your own submission."
//
// The EDIT button on submissions.html built `edit.html?char=<id>&editTicket=<id>`
// and never passed the page type. js/editor/core/editor-core.js reads
// `urlParams.get('type') || 'character'`, so a submission against a system, tool
// or tier list page opened the editor in CHARACTER mode: a character tab strip
// over system data, and the intercepted ticket rendering into nothing.
//
// The page id survived either way, which is exactly why this looked like it
// worked - right up until the page was not a character.
//
// js/overseer/admin-actions.js had the identical omission, so a reviewer intercepting the
// same ticket from overseer.html hit it too. Both are fixed; the admin half is in
// tests/page-kind-from-list.spec.js.
//
// Since 2026-11-21 the kind comes from the site's page list, never from the
// row (owner: the submission's page_type is only the submitter's word). The
// list here is a frozen fixture, so no expectation rests on the owner's pages.
const { test, expect } = require('@playwright/test');

const entry = (pageId, pageType, url) => ({ id: pageId, name: pageId, url, cms_config: { pageId, pageType, editRole: 'open' } });
const PAGE_LIST = {
  Characters: [entry('boomcat', 'character', 'characters/Boomcat/index.html')],
  Guides: [
    entry('writing_guide', 'system', 'systems/writing_guide/index.html'),
    entry('tierlist', 'tierlist', 'systems/tierlist/index.html'),
  ],
  Community: [entry('id_reader', 'tool', 'tools/id-reader/index.html')],
};

async function loadSubmissions(page) {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/data/navigation.json**', route => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify(PAGE_LIST),
  }));
  await page.route('**/data/archived-pages.json**', route => route.fulfill({
    status: 200, contentType: 'application/json', body: '{}',
  }));
  await page.goto('/submissions.html', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof window.buildSubmissionEditUrl === 'function', { timeout: 45000 });
  return errors;
}

const build = (page, rev) => page.evaluate(r => window.buildSubmissionEditUrl(r), rev);

test('a system-page submission opens the editor as a system page', async ({ page }) => {
  const errors = await loadSubmissions(page);

  const url = await build(page, {
    id: 'abc-123', page_id: 'writing_guide', page_type: 'system',
    is_delta: true, target_scope: 'system_section', target_key: 'guide::intro',
  });

  const q = new URLSearchParams(url.split('?')[1]);
  expect(q.get('type'), 'the editor is told what kind of page this is').toBe('system');
  expect(q.get('char')).toBe('writing_guide');
  expect(q.get('editTicket')).toBe('abc-123');
  // A system page's editor builds its own tabs; deriving a character tab for it
  // would be inventing a destination that does not exist.
  expect(q.get('tab'), 'and is not sent to a character tab').toBeNull();
  expect(errors).toEqual([]);
});

test('a tool and a tier list submission open as their kind too', async ({ page }) => {
  await loadSubmissions(page);
  for (const [pageId, pageType] of [['id_reader', 'tool'], ['tierlist', 'tierlist']]) {
    const url = await build(page, { id: 'i', page_id: pageId, page_type: pageType, is_delta: false });
    expect(new URLSearchParams(url.split('?')[1]).get('type'), `${pageType} survives`).toBe(pageType);
  }
});

test('a submission opens as its page kind, not the kind it names', async ({ page }) => {
  await loadSubmissions(page);
  const kind = async (pageId, named) => new URLSearchParams((await build(page, {
    id: 'w', page_id: pageId, page_type: named, is_delta: false,
  })).split('?')[1]).get('type');
  expect(await kind('writing_guide', 'tierlist')).toBe('system');
  expect(await kind('tierlist', 'character')).toBe('tierlist');
});

test('character routing is unchanged, deep link and all', async ({ page }) => {
  // The half that already worked. A fix that sent every ticket to the editor's
  // default tab would satisfy the tests above and quietly undo the smart routing
  // that puts a reviewer on the move they are correcting.
  await loadSubmissions(page);

  const move = new URLSearchParams((await build(page, {
    id: 'r1', page_id: 'boomcat', page_type: 'character',
    is_delta: true, target_scope: 'move', target_key: 'skills::divine-flame',
  })).split('?')[1]);
  expect(move.get('type')).toBe('character');
  expect(move.get('tab'), 'straight to the move category').toBe('skills');
  expect(move.get('move'), 'and the move itself').toBe('divine-flame');

  const matchup = new URLSearchParams((await build(page, {
    id: 'r2', page_id: 'boomcat', page_type: 'character',
    is_delta: true, target_scope: 'matchup', target_key: 'vs Crow Charmer',
  })).split('?')[1]);
  expect(matchup.get('tab'), 'matchup -> matchups').toBe('matchups');

  const overview = new URLSearchParams((await build(page, {
    id: 'r3', page_id: 'boomcat', page_type: 'character',
    is_delta: true, target_scope: 'overview', target_key: 'full',
  })).split('?')[1]);
  expect(overview.get('tab')).toBe('overview');
});

test('every kind of character edit opens on the tab it changed', async ({ page }) => {
  // Only matchups, Counterplay and moves had their tab: a Starter Guide, Combos, Techs,
  // Gallery or Changelog edit opened on the Overview.
  await loadSubmissions(page);
  const tabOf = async (target_scope, target_key = 'full', delta_payload = {}) => new URLSearchParams((await build(page, {
    id: 'r', page_id: 'boomcat', page_type: 'character', is_delta: true, target_scope, target_key, delta_payload,
  })).split('?')[1]).get('tab');
  for (const [scope, key, tab] of [
    ['matchup', 'Vessel', 'matchups'], ['counterplay', 'Zoning', 'counterplay'], ['starterGuide', 'Basics', 'starterGuide'],
    ['comboIntro', 'full', 'combos'], ['comboTable', 'M1', 'combos'], ['charGalleryItem', 'Clip', 'gallery'], ['changelog', 'V1.01', 'changelog'],
    ['extra', 'Myths', 'overview'], ['profile', 'full', 'overview'], ['order', 'frame.skills', 'skills'], ['order', 'desc.matchups', 'matchups'],
    ['mode', 'ultimate::starterGuide::Basics', 'starterGuide'], ['mode', 'ultimate::move::m1s::a', 'm1s'],
  ]) expect(await tabOf(scope, key), `${scope} ${key}`).toBe(tab);

  // Several edits: the first that has a tab. A whole-page field and a clip have none.
  expect(await tabOf('multi', 'batch', [{ scope: 'pageBadges', key: 'full' }, { scope: 'changelog', key: 'V1.01' }, { scope: 'matchup', key: 'x' }])).toBe('changelog');
  expect(await tabOf('pageBadges')).toBeNull();
  expect(await tabOf('clipInputs', 'https://clips.test/a.webm')).toBeNull();
});

for (const [name, frame, desc, place] of [
  ['the tab that shows the clip', {}, (clip) => ({ counterplay: [{ topic: 'Zoning', content: [clip] }] }), { tab: 'counterplay', mode: null }],
  ['the awakening that shows the clip', { modes: [{ id: 'base', label: 'Base Kit' }, { id: 'shrine', label: 'Shrine' }], modeData: { shrine: {} } },
    (clip) => ({ counterplay: [], modeData: { shrine: { starterGuide: [{ topic: 'Basics', content: [clip] }] } } }), { tab: 'starterGuide', mode: 'shrine' }],
]) {
  test(`EDIT on a submission of a clip's inputs alone opens on ${name}`, async ({ page }) => {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const clip = 'https://clips.test/a.webm';
    const row = { page_id: 'boomcat', desc_data: { profile: { stats: [], image: '' }, overview: [], strategy: [], extras: [], matchups: [], starterGuide: [], ...desc({ type: 'video', src: clip }) },
      frame_data: { m1s: [], skills: [], specials: [], ...frame }, tab_settings: null };
    const ticket = { id: 't-1', page_id: 'boomcat', author_id: 'a', author_name: 'A', status: 'pending', is_delta: true, target_scope: 'clipInputs', target_key: clip, delta_payload: [['M1', 1, 9]] };
    for (const [table, data] of [['page_data', row], ['pending_revisions', ticket]]) {
      await page.route(`**/rest/v1/${table}**`, (route) => {
        const one = /vnd.pgrst.object/.test(route.request().headers().accept || '');
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(one ? data : [data]) });
      });
    }
    await page.goto('/edit.html?char=boomcat&type=character&editTicket=t-1', { waitUntil: 'domcontentloaded' });
    await expect(page.locator(`#edit-nav-${place.tab}`)).toHaveClass(/active/, { timeout: 45000 });
    expect(await page.evaluate(() => window.currentEditorTabId)).toBe(place.tab);
    expect(await page.evaluate(() => (window.isBaseMode(window.editorActiveMode) ? null : window.editorActiveMode))).toBe(place.mode);
    await expect(page.locator(`.live-preview-pane #tab-${place.tab}`)).toBeVisible();
    await expect(page.locator('.live-preview-pane #tab-overview')).toBeHidden();
    // Kept in the address, so a reload is the same place.
    const query = new URL(page.url()).searchParams;
    expect([query.get('tab'), query.get('mode')]).toEqual([place.tab, place.mode]);
    expect(errors).toEqual([]);
  });
}

test('a page the list does not know opens as a character', async ({ page }) => {
  // The old default for a row with no kind, kept for a page with no entry:
  // the kind the row names is not a fallback.
  await loadSubmissions(page);
  const q = new URLSearchParams((await build(page, {
    id: 'old', page_id: 'unlisted', page_type: 'system', is_delta: false,
  })).split('?')[1]);
  expect(q.get('type')).toBe('character');
});

test('ids are escaped into the URL, not concatenated into it', async ({ page }) => {
  // page_id comes from a row a contributor caused to exist. Nothing here is
  // rendered as HTML, but an unescaped & or # silently truncates the query and
  // sends the editor somewhere else entirely.
  await loadSubmissions(page);
  const q = new URLSearchParams((await build(page, {
    id: 'x&tab=skills', page_id: 'a b&type=admin', page_type: 'character', is_delta: false,
  })).split('?')[1]);

  expect(q.get('char'), 'the whole id arrives as one value').toBe('a b&type=admin');
  expect(q.get('editTicket')).toBe('x&tab=skills');
  expect(q.get('type'), 'and cannot be overridden from the data').toBe('character');
});
