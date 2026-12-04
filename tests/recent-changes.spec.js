// Coverage for Phase 4 of the reviewer-workflow redesign: a public,
// sitewide feed of approved edits, so a visitor doesn't have to check
// every page's own history.html one at a time to see what's changed
// recently. Public, no RBAC gate, same idiom as history.html.
const { test, expect } = require('@playwright/test');

const FAKE_REVISIONS = Array.from({ length: 20 }, (_, i) => ({
  id: `rev-${i}`,
  page_id: i % 2 === 0 ? 'boomcat' : 'aspiring_mangaka',
  page_type: 'character',
  author_name: `Contributor${i}`,
  status: 'approved',
  is_delta: true,
  target_scope: 'matchup',
  target_key: `vs Opponent ${i}`,
  created_at: new Date(2026, 7, 1, 0, 0, i).toISOString(),
  qa_metadata: { reviewed_by: `Reviewer${i}`, changelog: `Change number ${i}` },
}));

test('recent-changes.html: renders approved revisions across multiple pages for an anonymous visitor', async ({ page }) => {
  await page.route('**/rest/v1/approved_revisions**', route => {
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(FAKE_REVISIONS) });
  });

  await page.goto('/recent-changes.html', { waitUntil: 'networkidle' });

  await expect(page.locator('#recent-changes-list')).toContainText('BOOMCAT');
  await expect(page.locator('#recent-changes-list')).toContainText('ASPIRING MANGAKA');
  await expect(page.locator('#recent-changes-list')).toContainText('Contributor0');
  await expect(page.locator('#recent-changes-list')).toContainText('Reviewer0');
  await expect(page.locator('#recent-changes-list')).toContainText('Change number 0');
});

test('recent-changes.html: escapes author/changelog content (no raw HTML injection from submitted data)', async ({ page }) => {
  await page.route('**/rest/v1/approved_revisions**', route => {
    route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify([{
        id: 'rev-xss', page_id: 'boomcat', page_type: 'character',
        author_name: '<img src=x onerror=alert(1)>', status: 'approved', is_delta: false,
        created_at: new Date().toISOString(),
        qa_metadata: { reviewed_by: '<script>alert(2)</script>', changelog: 'safe text' },
      }]),
    });
  });

  const dialogs = [];
  page.on('dialog', d => { dialogs.push(d.message()); d.dismiss(); });

  await page.goto('/recent-changes.html', { waitUntil: 'networkidle' });
  await page.waitForTimeout(300);

  expect(dialogs).toEqual([]);
  // Positive, and on elements. The old check was that the HTML lacked
  // '<img src=x', which still held with '<' unescaped: the browser built the
  // <img> and serialised it back as <img src="x" ...> (v1.1 batch 9, found by
  // a mutation probe once this page began using site_utils.js's escaper).
  const list = page.locator('#recent-changes-list');
  await expect(list).toContainText('<img src=x onerror=alert(1)>');
  await expect(list).toContainText('<script>alert(2)</script>');
  expect(await list.locator('img, script').count()).toBe(0);
});

test('recent-changes.html: each card says where the edit was, in the tab strip\'s words', async ({ page }) => {
  // As History's card does, from the same function (revision_place.js), where the
  // card used to print the stored scope: "BATCHED MULTI-EDIT (3 targets)".
  const edit = (scope, key) => ({ scope, key, payload: null });
  const rev = (id, fields) => ({
    id, page_id: id === 'system' ? 'writing_guide' : 'boomcat', page_type: 'character', author_name: 'Someone', status: 'approved',
    created_at: new Date(2026, 7, 1).toISOString(), qa_metadata: { reviewed_by: 'Reviewer', changelog: id }, ...fields,
  });
  const revisions = [
    rev('whole', { is_delta: false }),
    rev('one', { is_delta: true, target_scope: 'multi', target_key: 'batch', delta_payload: [edit('move', 'skills::a'), edit('order', 'frame.skills')] }),
    rev('two', { is_delta: true, target_scope: 'multi', target_key: 'batch', delta_payload: [edit('move', 'specials::a'), edit('move', 'skills::b')] }),
    rev('five', { is_delta: true, target_scope: 'multi', target_key: 'batch', delta_payload: [edit('move', 'm1s::a'), edit('move', 'skills::b'),
      edit('move', 'specials::c'), edit('overview', 'full'), edit('matchup', 'Vessel')] }),
    rev('system', { is_delta: true, target_scope: 'system_section', target_key: 'how-to-write::rules' }),
    rev('gallery', { is_delta: true, target_scope: 'gallery_item', target_key: '<img src=x onerror="window.__rcPwn=1">' }),
  ];
  await page.route('**/rest/v1/approved_revisions**', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(revisions) }));

  await page.goto('/recent-changes.html', { waitUntil: 'networkidle' });
  await expect(page.locator('.change-card')).toHaveCount(revisions.length);
  const seen = await page.evaluate(() => ({
    labels: window.getCharacterTabLabels(),
    lines: [...document.querySelectorAll('.change-card .change-card-scope')].map(el => el.textContent.trim()),
    injected: !!document.querySelector('.change-card-scope img') || window.__rcPwn === 1,
    deltaEngine: typeof window.applyDeltaToData,
  }));
  const L = seen.labels;
  expect(seen.lines).toEqual([
    'Changed: the whole page',
    `Changed: ${L.skills}`,
    `Changed: ${L.skills} and ${L.specials}`,
    'Changed: 5 places',
    // No page's data here: the tab is named from its key, made from its name.
    'Changed: How to write',
    'Changed: <img src=x onerror="window.__rcPwn=1">',
  ]);
  expect(seen.injected, 'a gallery item\'s title is text, never markup').toBe(false);
  expect(seen.deltaEngine, 'the words come without the delta engine').toBe('undefined');
});

test('recent-changes.html: pagination - OLDER fetches the next page, NEWER is disabled at the start', async ({ page }) => {
  let lastRangeHeader = null;
  await page.route('**/rest/v1/approved_revisions**', route => {
    lastRangeHeader = route.request().headers()['range'] || null;
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(FAKE_REVISIONS) });
  });

  await page.goto('/recent-changes.html', { waitUntil: 'networkidle' });

  await expect(page.locator('.rc-newer-btn').first()).toBeDisabled();
  await expect(page.locator('.rc-older-btn').first()).toBeEnabled();

  await page.locator('.rc-older-btn').first().click();
  await page.waitForTimeout(300);

  await expect(page.locator('.rc-newer-btn').first()).toBeEnabled();
});

test('navigation.json validates cleanly with the new Recent Changes entry', async ({ page }) => {
  await page.goto('/index.html', { waitUntil: 'networkidle' });
  const navData = await page.evaluate(async () => {
    const res = await fetch('data/navigation.json');
    return res.json();
  });
  const allEntries = Object.values(navData).flat();
  const entry = allEntries.find(e => e.id === 'recent-changes');
  expect(entry).toBeTruthy();
  expect(entry.url).toBe('recent-changes.html');
});
