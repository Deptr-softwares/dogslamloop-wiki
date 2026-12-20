// One list of Block types (js/editor/blocks/block-types.js), and each part that
// handles a type keyed by it. A type the list names that a part lacks would be
// offered in Add Block and then go missing somewhere quieter: drawn as nothing on
// the page, or shown unchanged in VIEW DIFF and the review queue. Read off the
// editor page, which loads every part.
const { test, expect } = require('@playwright/test');

async function openEditor(page) {
  await page.goto('/edit.html?char=boomcat&type=character&tab=overview', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.BLOCK_TYPES && window.BLOCK_DIFFS && window.BLOCK_RENDERERS && window.BLOCK_FORMS && typeof window.spawnBlockWithAuthor === 'function');
}

test('every Block type in the list has a name, a menu group and a starting Block', async ({ page }) => {
  await openEditor(page);
  const seen = await page.evaluate(() => Object.keys(window.BLOCK_TYPES).map(type => {
    const t = window.BLOCK_TYPES[type];
    const expected = JSON.stringify({ type, ...t.template });
    const fresh = window.spawnBlockWithAuthor(type);
    const keys = Object.keys(fresh);
    // A new Block is a copy, nested lists too: filling one in must not change the
    // next one, or the list itself.
    fresh.marker = 'changed';
    Object.values(fresh).forEach(v => { if (Array.isArray(v)) v.push('changed'); });
    return {
      type, label: t.label, group: t.group, keys,
      templateKeys: Object.keys(t.template),
      next: JSON.stringify(window.spawnBlockWithAuthor(type)),
      expected,
    };
  }));

  expect(seen.length, 'setup: the list loaded').toBeGreaterThan(10);
  for (const t of seen) {
    expect(typeof t.label === 'string' && t.label.length > 0, `${t.type} has a name on screen`).toBe(true);
    expect(typeof t.group === 'string' && t.group.length > 0, `${t.type} has a menu group`).toBe(true);
    // The key is the type: a template carrying its own would be a second copy.
    expect(t.templateKeys, `${t.type}'s starting Block leaves its type to the key`).not.toContain('type');
    expect(t.keys, `a new ${t.type} Block is its type, then its starting fields`).toEqual(['type', ...t.templateKeys]);
    expect(t.next, `a new ${t.type} Block is a fresh copy`).toBe(t.expected);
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

// The types whose own text is compared. The rest have none (an address, a style, a
// choice of grid) or cannot be marked (a Collaborator's name is also its picture's
// alt text, and a marker in an attribute would become a tag inside it). A new type
// that compares its text joins this list.
const COMPARES_TEXT = ['heading', 'paragraph', 'table', 'list', 'callout', 'combo', 'accordion', 'theorybox', 'sectionedbox'];

test('a type that compares its own text marks a change in it, and the rest leave it alone', async ({ page }) => {
  // Every string of a new Block rewritten, its caption and credit left out (every
  // type's, checked below).
  await openEditor(page);
  const seen = await page.evaluate(() => {
    // JSON writes the control-character marker as an escape, so look for that.
    const hasMark = v => JSON.stringify(v).includes(JSON.stringify(window.DIFF_MARKERS.addOpen).slice(1, -1));
    const rewrite = v => (typeof v === 'string' ? `${v} rewritten`
      : Array.isArray(v) ? v.map(rewrite)
      : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'type' ? x : rewrite(x)]))
      : v);
    const marks = (type) => {
      const before = window.spawnBlockWithAuthor(type);
      delete before.caption; delete before.author;
      return hasMark(window.diffBlocks([before], [rewrite(before)]));
    };
    const types = Object.keys(window.BLOCK_TYPES);
    const shared = window.diffBlocks([{ type: 'image', caption: 'A clip', author: 'Ana' }], [{ type: 'image', caption: 'A new clip', author: 'Ana, Bo' }])[0];
    const retyped = window.diffBlocks([{ type: 'paragraph', content: 'Old words' }], [{ type: 'heading', content: 'New words' }]);
    return {
      types,
      caption: hasMark(shared.caption),
      credit: hasMark(shared.author),
      retyped: retyped.map(b => [b.type, hasMark(b.content), JSON.stringify(b.content).includes(JSON.stringify(window.DIFF_MARKERS.delOpen).slice(1, -1))]),
      withEntry: types.filter(t => typeof window.BLOCK_DIFFS[t] === 'function'),
      marking: types.filter(marks),
      oldName: hasMark(window.diffBlocks(
        [{ type: 'details', title: 'Old', content: [] }], [{ type: 'details', title: 'Old renamed', content: [] }])),
    };
  });
  const expected = seen.types.filter(t => COMPARES_TEXT.includes(t));
  expect(seen.withEntry, 'the types with a diff of their own').toEqual(expected);
  expect(seen.marking, 'the types that mark a change in their own text').toEqual(expected);
  expect(expected.length, 'every type named here is in the list').toBe(COMPARES_TEXT.length);
  expect(seen.oldName, 'an accordion stored as details is diffed as one').toBe(true);
  expect(seen.caption, 'every type\'s caption').toBe(true);
  expect(seen.credit, 'every type\'s credit').toBe(true);
  // [type, marked added, marked removed]: the old Block shown going, the new one coming.
  expect(seen.retyped, 'a Block whose type changed').toEqual([['paragraph', false, true], ['heading', true, false]]);
});

test('search reads the same text as Find and Replace in every Block type', async ({ page }) => {
  // Both read window.NOT_TEXT_FIELDS (character_tabs.js): a field one reads and the
  // other skips would be text search finds and Find and Replace cannot change, or
  // the other way round. Every string of a new Block is filled in first.
  await openEditor(page);
  const seen = await page.evaluate(() => Object.keys(window.BLOCK_TYPES).map(type => {
    let n = 0;
    const fill = v => (typeof v === 'string' ? `${type} words ${++n}`
      : Array.isArray(v) ? v.map(fill)
      : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'type' ? x : fill(x)]))
      : v);
    const block = fill(window.spawnBlockWithAuthor(type));
    const clean = s => window.stripStyleShortcodes(String(s)).trim();
    const replaceReads = [];
    window.walkEditorStrings(block, [], s => { if (clean(s)) replaceReads.push(clean(s)); });
    // The Block's section: its own name is the page's, so only its text and the
    // headings under it are the Block's.
    const section = window.collectSectionTargets({ overview: [block] }, {}, { collectText: true })[0];
    const searchReads = [...(section.text || []), ...(section.children || []).flatMap(c => [c.title, ...(c.text || [])])]
      .filter(s => s && clean(s)).map(clean);
    return { type, replaceReads: replaceReads.sort(), searchReads: searchReads.sort() };
  }));
  for (const t of seen) expect(t.searchReads, `${t.type}: search reads what Find and Replace reads`).toEqual(t.replaceReads);
});

test('a form\'s button acts on its own Block, wherever it sits', async ({ page }) => {
  // The accordion's EDIT INNER BLOCKS carries its Block's place in the list: with
  // the wrong one it opens another Block.
  await openEditor(page);
  // The page's own boot draws its own Blocks when it ends, over these if they came first.
  await page.waitForFunction(() => typeof initFullTabEditor === 'function' && window.currentEditorDescData && document.querySelector('#block-list textarea'), null, { timeout: 45000 });
  await page.evaluate(() => {
    window.currentEditorPageType = 'character';
    window.currentEditorCharId = 'testchar';
    window.currentOverviewSection = null;
    window.currentEditorDescData = {
      overview: [{ type: 'paragraph', content: 'Before it' },
                 { type: 'accordion', title: 'Second', content: [{ type: 'paragraph', content: 'Inside the second' }] }],
      strategy: [], extras: [], matchups: [], counterplay: [], moveStrategies: {},
      profile: { image: '', stats: [] }, playstyle: { likes: [], dislikes: [] },
    };
    window.currentEditorFrameData = { m1s: [], skills: [], specials: [] };
    initFullTabEditor('testchar', 'overview', window.currentEditorDescData, window.currentEditorFrameData);
    window.loadOverviewSectionIntoEditor('overview');
  });
  await page.locator('#block-list .block-card[data-index="1"] .accordion-inner-block-wrapper button').click();
  await expect(page.locator('#block-list .block-card textarea').first()).toHaveValue('Inside the second');
});

test('every Block type in the list has a form in the Workspace', async ({ page }) => {
  // Without one, a type offered in Add Block opens as "Complex block type detected".
  await openEditor(page);
  const seen = await page.evaluate(() => Object.keys(window.BLOCK_TYPES).map(type => {
    const entry = Object.prototype.hasOwnProperty.call(window.BLOCK_FORMS, type) ? window.BLOCK_FORMS[type] : null;
    const html = entry && typeof entry.form === 'function' ? entry.form(window.spawnBlockWithAuthor(type), 0) : '';
    return { type, fields: (html.match(/data-field=|data-sbox-|data-cardsec|table-header-input/g) || []).length };
  }));
  expect(seen.filter(t => !t.fields).map(t => t.type), 'Block types with no form, or a form with no field (BLOCK_FORMS, block-forms.js)').toEqual([]);
});

test('every Block type in the list is drawn', async ({ page }) => {
  await openEditor(page);
  const missing = await page.evaluate(() => Object.keys(window.BLOCK_TYPES).filter(type =>
    !Object.prototype.hasOwnProperty.call(window.BLOCK_RENDERERS, type)
    || typeof window.BLOCK_RENDERERS[type] !== 'function'));
  expect(missing, 'Block types with no entry in BLOCK_RENDERERS (page_render.js)').toEqual([]);
});

test('Blocks stored under an old name still draw, and an unknown type draws only its credit', async ({ page }) => {
  // A past version on History can hold them: an accordion saved as details,
  // a YouTube video as embed. A type named like a built-in (toString) is
  // unknown too, not a function to call.
  await openEditor(page);
  const seen = await page.evaluate(() => {
    const host = document.createElement('div');
    host.innerHTML = window.generateHTMLForBlocks([
      { type: 'details', title: 'Old accordion', content: [{ type: 'paragraph', content: 'Inside it' }] },
      { type: 'embed', videoId: 'dQw4w9WgXcQ' },
    ], '');
    const unknown = document.createElement('div');
    unknown.innerHTML = window.generateHTMLForBlocks([{ type: 'toString', author: 'Someone' }, { type: 'mystery' }], '');
    return {
      summary: (host.querySelector('details.manga-accordion summary') || {}).textContent || '',
      inside: (host.querySelector('details.manga-accordion .wiki-accordion-body') || {}).textContent || '',
      video: (host.querySelector('iframe.wiki-video-embed') || { getAttribute: () => '' }).getAttribute('data-lazy-src'),
      unknownText: unknown.textContent.replace(/\s+/g, ' ').trim(),
    };
  });
  expect(seen.summary).toContain('Old accordion');
  expect(seen.inside).toContain('Inside it');
  expect(seen.video).toBe('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ');
  expect(seen.unknownText, 'nothing but the credit footer').toBe('👥 Contributors Someone');
});
