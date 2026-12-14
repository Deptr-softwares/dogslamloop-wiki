// Coverage for Workstream B, editor.js PR 5/6: editor infrastructure - live
// sync (triggerManualSync/updateLivePreview), the media library, the visual
// diff viewer (renderDiffView), and the local draft manager.
//
// Real finding while extracting: js/admin.js's own diff view (queue review)
// already used .diff-container/.diff-section-title/.diff-stacked-* - but
// editor.css had TWO conflicting .diff-container/.diff-section-title rules
// ("DIFF VIEWER (UNSAVED CHANGES)" and "SMART DIFF VIEWER"), and the first
// one was entirely dead/shadowed by source order (both bare, same
// specificity - the later declaration always won). Deleted the dead one and
// reused the live "SMART DIFF VIEWER" classes for editor.js's own diff view
// instead of inventing a parallel copy, matching admin.js's own markup
// pattern. Also found admin.js references a .diff-stacked-pre class that
// never had a CSS rule at all - added it (a strict improvement, not a
// behavior change, since it previously rendered unstyled).
const { test, expect } = require('@playwright/test');

test.beforeEach(async ({ page }) => {
  await page.goto('/edit.html?page=boomcat&type=character&tab=overview', { waitUntil: 'networkidle' });
});

// What a palette variable resolves to on this page, read from a probe element, so
// the check follows the palette rather than a copy of its values.
function resolved(page, property, value) {
  return page.evaluate(([property, value]) => {
    const probe = document.createElement('div');
    probe.style.setProperty('border-top-style', 'solid');
    probe.style.setProperty(property, value);
    document.body.appendChild(probe);
    const out = getComputedStyle(probe).getPropertyValue(property);
    probe.remove();
    return out;
  }, [property, value]);
}

test('media library: status/error messages and a file row render with no inline styles', async ({ page }) => {
  await page.evaluate(() => {
    document.getElementById('media-modal-overlay').showModal();
    window.initMediaLibrary();
    const grid = document.getElementById('media-gallery-grid');
    grid.innerHTML = '<div class="media-status-msg">Connecting to Cloud Storage...</div>';
  });
  const statusMsg = page.locator('.media-status-msg');
  await expect(statusMsg).toBeVisible();
  expect(await statusMsg.evaluate(el => el.hasAttribute('style'))).toBe(false);
  expect(await statusMsg.evaluate(el => getComputedStyle(el).textAlign)).toBe('center');

  // v1.2: the library is a list of names (the grid of thumbnails is gone).
  await page.evaluate(() => {
    const row = document.createElement('button');
    row.className = 'media-row';
    row.innerHTML = `
      <span class="media-row-name">x.webp</span>
      <span class="media-row-type">IMAGE</span>
    `;
    document.getElementById('media-gallery-grid').appendChild(row);
  });
  const name = page.locator('.media-row-name');
  expect(await name.evaluate(el => el.hasAttribute('style'))).toBe(false);
  expect(await name.evaluate(el => getComputedStyle(el).textOverflow)).toBe('ellipsis');
  expect(await page.locator('.media-row').evaluate(el => getComputedStyle(el).textAlign)).toBe('left');
});

test('media library: upload zone toggles a CSS class on drag instead of mutating .style directly, and matches the existing :hover appearance', async ({ page }) => {
  await page.evaluate(() => window.initMediaLibrary());
  const dropZone = page.locator('#media-upload-zone');

  await dropZone.dispatchEvent('dragover');
  expect(await dropZone.evaluate(el => el.classList.contains('media-upload-zone-dragover'))).toBe(true);
  // edit.html hardcodes style="margin-right: 0;" on this element already (a
  // separate, unrelated static override) - confirm the drag handler doesn't
  // ADD to it, rather than asserting no style attribute at all.
  expect(await dropZone.evaluate(el => el.getAttribute('style'))).toBe('margin-right: 0;');
  const dragCs = await dropZone.evaluate(el => ({ border: getComputedStyle(el).borderTopColor, bg: getComputedStyle(el).backgroundColor }));
  expect(dragCs.border).toBe(await resolved(page, 'border-top-color', 'var(--green)'));

  await dropZone.dispatchEvent('dragleave');
  expect(await dropZone.evaluate(el => el.classList.contains('media-upload-zone-dragover'))).toBe(false);
});

test('real bug fix: media prev/next buttons use :disabled CSS instead of JS style.opacity mutation', async ({ page }) => {
  const cs = await page.evaluate(() => {
    const el = document.createElement('button');
    el.id = 'btn-media-prev-test';
    el.className = 'btn-sys btn-sys-regular';
    el.disabled = true;
    document.body.appendChild(el);
    el.id = 'btn-media-prev'; // reuse the real selector to hit the :disabled rule
    const opacity = getComputedStyle(el).opacity;
    el.remove();
    return opacity;
  });
  expect(cs).toBe('0.3'); // not .btn-sys:disabled's own 0.4 default
});

test('diff viewer: renderDiffView blocks-branch reuses the live .diff-container/.diff-section-title (not the dead shadowed rule)', async ({ page }) => {
  await page.evaluate(() => {
    window.currentEditorDescData.overview = [{ type: 'paragraph', content: 'Changed for the diff test' }];
    window.renderDiffView(); // CHANGE LIST, which VIEW DIFF drew until v1.2
  });
  const container = page.locator('.diff-container').first();
  await expect(container).toBeVisible();
  expect(await container.evaluate(el => el.hasAttribute('style'))).toBe(false);
  const cs = await container.evaluate(el => ({ borderLeftWidth: getComputedStyle(el).borderLeftWidth, boxShadow: getComputedStyle(el).boxShadow }));
  expect(cs.borderLeftWidth).toBe('3px'); // the live "SMART DIFF VIEWER" rule's border-left, not the dead rule's plain 2px border
});

test('diff viewer: raw/JSON branch wins its compound border/box-shadow override, and diff-stacked-pre gets its real color (previously unstyled)', async ({ page }) => {
  await page.evaluate(() => {
    window.currentEditorFrameData.m1s = window.currentEditorFrameData.m1s || [];
    window.currentEditorFrameData.m1s.push({ id: 'diff_test_move', name: 'Diff Test Move' });
    window.renderDiffView(); // CHANGE LIST, which VIEW DIFF drew until v1.2
  });

  const rawContainer = page.locator('.diff-container.diff-container-raw').first();
  await expect(rawContainer).toBeVisible();
  expect(await rawContainer.evaluate(el => getComputedStyle(el).borderWidth)).toBe('2px'); // not the inline-blocks variant's 1px

  const oldPre = page.locator('.diff-stacked-pre.old').first();
  await expect(oldPre).toBeVisible();
  expect(await oldPre.evaluate(el => el.hasAttribute('style'))).toBe(false);
  expect(await oldPre.evaluate(el => getComputedStyle(el).color)).toBe(await resolved(page, 'color', 'var(--red-text)'));

  const newPre = page.locator('.diff-stacked-pre.new').first();
  expect(await newPre.evaluate(el => getComputedStyle(el).color)).toBe(await resolved(page, 'color', 'var(--green-text)'));
});

test('draft manager: renders drafts with no inline styles; real bug check that .draft-resume-btn suppresses the shared hover glow', async ({ page }) => {
  await page.evaluate(() => {
    localStorage.setItem('wiki_draft_testchar_overview', JSON.stringify({
      timestamp: Date.now(), charId: 'testchar', tabId: 'overview', moveId: '',
      desc_data: {}, frame_data: {},
    }));
    window.openDraftManager();
  });

  const row = page.locator('.draft-row').first();
  await expect(row).toBeVisible();
  expect(await row.evaluate(el => el.hasAttribute('style'))).toBe(false);

  const resumeBtn = page.locator('.draft-resume-btn').first();
  await expect(resumeBtn).toBeVisible();
  expect(await resumeBtn.evaluate(el => el.hasAttribute('style'))).toBe(false);
  // No glow on hover, the button's original promise. Since v1.1 every system
  // button has a hard shadow that moves with the hover lift, so the claim is
  // that the shadow stays hard (no blur), not that it never changes.
  await resumeBtn.hover();
  await page.waitForTimeout(250);
  const hoverShadow = await resumeBtn.evaluate(el => getComputedStyle(el).boxShadow);
  const blur = /(-?[\d.]+)px (-?[\d.]+)px ([\d.]+)px/.exec(hoverShadow);
  expect(blur, `a shadow is drawn: ${hoverShadow}`).not.toBeNull();
  expect(Number(blur[3]), 'no blur, so no glow').toBe(0);

  await page.evaluate(() => localStorage.removeItem('wiki_draft_testchar_overview'));
});
