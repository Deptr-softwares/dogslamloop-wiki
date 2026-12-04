// The editor's diff mode shows a contributor their change as a diff, not as tags.
//
// Found 2026-09-25, fixed in v0.20 batch 3. edit.html never loaded the review
// queue's diff (then in js/overseer/admin-diff.js) and js/editor/core/editor-sync.js carried an
// older copy that returned real <ins>/<del> tags. Since v0.15 the block
// renderer escapes every field, so those tags were escaped as well: a
// paragraph changed from "Hold the dash" to "Hold the jump" read, to the
// contributor, as the literal text
//
//     Hold the <del class="diff-del">dash</del><ins class="diff-add">jump</ins>
//
// The call that would have turned markers into tags sat behind a typeof guard,
// so the missing script failed silently. Both screens now load
// js/utility/diff-markers.js and the editor's copy is gone.
//
// Both sides of the comparison are set by this test, so it never reads the
// owner's Boomcat content.
const { test, expect } = require('@playwright/test');

test('a changed matchup is listed once in CHANGE LIST', async ({ page }) => {
  // Matchups joined the keyed sections on 2026-08-16, and from then the list
  // compared them twice: once by name, once in the keyed sections' loop.
  await page.goto('/edit.html?page=boomcat&type=character&tab=overview', { waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.currentEditorDescData && window.originalCloudDescData
    && typeof window.renderDiffView === 'function', { timeout: 45000 });
  await page.evaluate(() => {
    window.originalCloudDescData.matchups = [{ opponent: 'Vessel', content: [{ type: 'paragraph', content: 'Old read.' }] }];
    window.currentEditorDescData.matchups = [{ opponent: 'Vessel', content: [{ type: 'paragraph', content: 'New read.' }] }];
    window.renderDiffView();
  });
  const titles = page.locator('#diff-view-container .diff-section-title', { hasText: 'MATCHUP: VESSEL' });
  await expect(titles.first()).toBeVisible();
  await expect(titles).toHaveCount(1);
});

test('a changed paragraph is marked, painted, and never printed as tags', async ({ page }) => {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));

  await page.goto('/edit.html?page=boomcat&type=character&tab=overview', { waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.currentEditorDescData && window.originalCloudDescData
    && typeof window.toggleDiffMode === 'function', { timeout: 45000 });

  await page.evaluate(() => {
    window.originalCloudDescData.overview = [{ type: 'paragraph', content: 'Hold the dash' }];
    window.currentEditorDescData.overview = [{ type: 'paragraph', content: 'Hold the jump' }];
    window.renderDiffView(); // CHANGE LIST, which VIEW DIFF drew until v1.2
  });

  const target = page.locator('#diff-view-container .diff-inline-target')
    .filter({ hasText: 'Hold the' }).first();
  await expect(target).toBeVisible();

  const seen = await target.evaluate(el => {
    const ins = el.querySelector('ins.diff-add');
    const del = el.querySelector('del.diff-del');
    const plain = getComputedStyle(el).color;
    return {
      text: el.textContent,
      added: ins ? ins.textContent : null,
      removed: del ? del.textContent : null,
      // What a contributor sees: the marked words are painted differently
      // from the text around them, and the removed one is struck through.
      addedPaintedApart: ins ? getComputedStyle(ins).color !== plain : false,
      removedStruck: del ? getComputedStyle(del).textDecorationLine.includes('line-through') : false,
    };
  });

  expect(seen.text, 'no tag is printed as text').not.toMatch(/<\/?(ins|del)\b/);
  expect(seen.text, 'no raw marker survives').not.toMatch(/[\u0011-\u0014]/);
  expect(seen.added).toBe('jump');
  expect(seen.removed).toBe('dash');
  expect(seen.addedPaintedApart).toBe(true);
  expect(seen.removedStruck).toBe(true);
  expect(errors).toEqual([]);
});

test('a paragraph saved as several lines keeps its line breaks in the diff', async ({ page }) => {
  // The diff joined the lines with a literal "<br>", which the renderer then
  // escaped like any text: every such paragraph in a changed section read
  // "First line<br>Second line" in VIEW DIFF and the review queue.
  await page.goto('/edit.html?page=boomcat&type=character&tab=overview', { waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.currentEditorDescData && window.originalCloudDescData
    && typeof window.renderDiffView === 'function', { timeout: 45000 });
  await page.evaluate(() => {
    window.originalCloudDescData.overview = [
      { type: 'paragraph', content: ['Kept line', 'Kept too'] },
      { type: 'paragraph', content: ['First line', 'Second line'] },
    ];
    window.currentEditorDescData.overview = [
      { type: 'paragraph', content: ['Kept line', 'Kept too'] },
      { type: 'paragraph', content: ['First line', 'Second line, edited'] },
    ];
    window.renderDiffView();
  });
  const target = page.locator('#diff-view-container .diff-inline-target').filter({ hasText: 'Kept line' }).first();
  await expect(target).toBeVisible();
  const seen = await target.evaluate(el => [...el.querySelectorAll('p')].map(p => ({
    text: p.textContent, breaks: p.querySelectorAll('br').length,
    added: [...p.querySelectorAll('ins.diff-add')].map(n => n.textContent).join(''),
  })));
  expect(seen.map(p => p.text).join(' '), 'no break printed as text').not.toContain('<br>');
  expect(seen.map(p => p.breaks), 'each paragraph keeps its line break').toEqual([1, 1]);
  expect(seen[0].added, 'an unchanged paragraph is not marked').toBe('');
  expect(seen[1].added, 'the edit is marked').toContain('edited');

  // Text saved as one string stays one, line breaks and all: a heading draws a
  // list of lines as "a,b".
  const heading = await page.evaluate(() => {
    const host = document.createElement('div');
    const block = { type: 'heading', content: 'Two\nwords' };
    host.innerHTML = window.generateHTMLForBlocks(window.diffBlocks([block], [block]), '');
    return host.textContent.trim();
  });
  expect(heading).toBe('Two\nwords');
});

test('both review screens load the one shared diff, and nothing else defines it', () => {
  // Two copies drifted once: one learned markers, the other kept tags. Derived
  // from the source, so a third copy, or a page that stops loading the shared
  // file, fails here.
  const fs = require('fs');
  const path = require('path');
  const ROOT = path.join(__dirname, '..');

  const modules = require('../scripts/asset-version.js').SHARED_MODULES;
  const read = f => fs.readFileSync(path.join(ROOT, 'js', f), 'utf8');
  const definers = modules
    .filter(f => /window\.diffTextLCS\s*=|window\.resolveDiffMarkers\s*=|window\.diffBlocks\s*=/.test(read(f)));
  expect(definers).toEqual(['utility/diff-markers.js']);
  // The Block diff, too: both screens call it, and no file diffs a Block's text
  // field by field but the one that defines it.
  for (const f of ['editor/core/editor-sync.js', 'overseer/admin-preview.js']) {
    expect(read(f), `${f} diffs Blocks through the shared diff`).toMatch(/window\.diffBlocks\(oldBlocks, newBlocks\)/);
  }
  const ownDiffs = modules.filter(f => f !== 'utility/diff-markers.js' && /diffTextLCS\(oldB\./.test(read(f)));
  expect(ownDiffs).toEqual([]);

  for (const page of ['overseer.html', 'edit.html']) {
    const html = fs.readFileSync(path.join(ROOT, page), 'utf8');
    expect(html, `${page} loads js/utility/diff-markers.js`).toMatch(/<script src="js\/utility\/diff-markers\.js/);
  }
});
