// One list of Block types (js/editor/blocks/block-types.js), and each part that
// handles a type keyed by it. A type the list names that a part lacks would be
// offered in Add Block and then go missing somewhere quieter: drawn as nothing on
// the page, or shown unchanged in VIEW DIFF and the review queue. Read off the
// editor page, which loads every part.
const { test, expect } = require('@playwright/test');

async function openEditor(page) {
  await page.goto('/edit.html?char=boomcat&type=character&tab=overview', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.BLOCK_TYPES && window.BLOCK_DIFFS && window.BLOCK_RENDERERS && typeof window.spawnBlockWithAuthor === 'function');
}

test('every Block type in the list has a name, a menu group and a starting Block', async ({ page }) => {
  await openEditor(page);
  const seen = await page.evaluate(() => Object.keys(window.BLOCK_TYPES).map(type => {
    const t = window.BLOCK_TYPES[type];
    const fresh = window.spawnBlockWithAuthor(type);
    // A new Block is a copy: filling it in must not change the next one.
    fresh.marker = 'changed';
    return {
      type, label: t.label, group: t.group,
      keys: Object.keys(fresh).filter(k => k !== 'marker'),
      templateKeys: Object.keys(t.template),
      untouched: !('marker' in window.spawnBlockWithAuthor(type)),
      freshType: fresh.type,
    };
  }));

  expect(seen.length, 'setup: the list loaded').toBeGreaterThan(10);
  for (const t of seen) {
    expect(typeof t.label === 'string' && t.label.length > 0, `${t.type} has a name on screen`).toBe(true);
    expect(typeof t.group === 'string' && t.group.length > 0, `${t.type} has a menu group`).toBe(true);
    // The key is the type: a template carrying its own would be a second copy.
    expect(t.templateKeys, `${t.type}'s starting Block leaves its type to the key`).not.toContain('type');
    expect(t.keys, `a new ${t.type} Block is its type, then its starting fields`).toEqual(['type', ...t.templateKeys]);
    expect(t.freshType).toBe(t.type);
    expect(t.untouched, `a new ${t.type} Block is a fresh copy`).toBe(true);
  }
});

test('every Block type in the list says how a change in it is marked', async ({ page }) => {
  // null is allowed and means "only the caption and credit": what matters is that
  // each type was decided, so a new one cannot show unchanged in VIEW DIFF by
  // default.
  await openEditor(page);
  const missing = await page.evaluate(() => Object.keys(window.BLOCK_TYPES).filter(type =>
    !Object.prototype.hasOwnProperty.call(window.BLOCK_DIFFS, type)
    || !(window.BLOCK_DIFFS[type] === null || typeof window.BLOCK_DIFFS[type] === 'function')));
  expect(missing, 'Block types with no entry in BLOCK_DIFFS (diff-markers.js)').toEqual([]);
});

test('every Block type in the list is drawn', async ({ page }) => {
  await openEditor(page);
  const missing = await page.evaluate(() => Object.keys(window.BLOCK_TYPES).filter(type =>
    !Object.prototype.hasOwnProperty.call(window.BLOCK_RENDERERS, type)
    || typeof window.BLOCK_RENDERERS[type] !== 'function'));
  expect(missing, 'Block types with no entry in BLOCK_RENDERERS (page_render.js)').toEqual([]);
});

test('Blocks stored under an old name still draw', async ({ page }) => {
  // A past version on History can hold them: an accordion saved as details,
  // a YouTube video as embed.
  await openEditor(page);
  const seen = await page.evaluate(() => {
    const host = document.createElement('div');
    host.innerHTML = window.generateHTMLForBlocks([
      { type: 'details', title: 'Old accordion', content: [{ type: 'paragraph', content: 'Inside it' }] },
      { type: 'embed', videoId: 'dQw4w9WgXcQ' },
    ], '');
    return {
      summary: (host.querySelector('details.manga-accordion summary') || {}).textContent || '',
      inside: (host.querySelector('details.manga-accordion .wiki-accordion-body') || {}).textContent || '',
      video: (host.querySelector('iframe.wiki-video-embed') || { getAttribute: () => '' }).getAttribute('data-lazy-src'),
    };
  });
  expect(seen.summary).toContain('Old accordion');
  expect(seen.inside).toContain('Inside it');
  expect(seen.video).toBe('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ');
});
