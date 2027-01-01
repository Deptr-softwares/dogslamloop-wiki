// Regression coverage for a real pre-existing bug found while converting
// system pages to the v0.9 router.
//
// js/pages/core/page_shell.js's initTabEditorButtons adds the class
// `sidebar-tab-header-stacked` to the right sidebar's header container so the
// title stacks above the Edit/History buttons instead of sitting beside them.
// But the rule that does the stacking is a COMPOUND selector -
// `.sidebar-tab-header.sidebar-tab-header-stacked` (style/Layout.css) - and
// every system page styled that container with an inline `style` attribute
// rather than the `.sidebar-tab-header` class. So the compound selector never
// matched, the container stayed flex-direction: row, and the EDIT PAGE button
// was pushed off the right edge of the screen: measured at 1494px on a 1440px
// viewport, 54px out of view, on desktop.
//
// Character pages used the class and were unaffected, which is why this went
// unnoticed - the two templates diverged on exactly the attribute that made
// the rule apply.
//
// Fixed by the router emitting one skeleton that uses the class for both page
// types.
const { test, expect } = require('@playwright/test');

// All 8 routed system pages - every one of them carried this bug. The bespoke
// system pages (tierlist, updatelog) are deliberately excluded: they are
// hand-authored and outside the router, so they are not covered by this fix.
// color-codes and collaborators are routed since v1.2 but stay out of this
// list: the History button this waits for shows on an editable page only, and
// whether they are editable is the registry's call, not the code's.
const ROUTED_SYSTEM_PAGES = [
  'evasive', 'framedata', 'fundamentals', 'hud',
  'm1-trading', 'starter-guide', 'terminologies', 'writing_guide',
];
const CHARACTER_PAGES = ['Boomcat', 'Vessel'];

for (const dir of ROUTED_SYSTEM_PAGES) {
  test(`real bug fix: ${dir}'s sidebar header stacks, keeping the edit button on screen`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`/systems/${dir}/index.html`, { waitUntil: 'networkidle' });
    // initTabEditorButtons runs async (it awaits navigation data) before it
    // adds the class and injects the History button.
    await expect(page.locator('#btn-history-current-tab')).toBeAttached();

    const result = await page.evaluate(() => {
      // Found through its title, not as the sidebar's first div: the Ko-fi
      // button sits above it since 2026-10-06. Not by its class either, which
      // would make the class check below pass by construction.
      const title = document.querySelector('.local-sidebar-right .sidebar-master-title');
      const header = title.parentElement;
      const btnGroup = document.getElementById('sidebar-btn-group');
      return {
        hasBaseClass: header.classList.contains('sidebar-tab-header'),
        flexDirection: getComputedStyle(header).flexDirection,
        titleBottom: title.getBoundingClientRect().bottom,
        btnGroupTop: btnGroup.getBoundingClientRect().top,
      };
    });

    // The base class is what makes the compound rule match at all.
    expect(result.hasBaseClass).toBe(true);
    expect(result.flexDirection).toBe('column');
    // The property alone isn't proof, so also assert the structural
    // consequence: the buttons occupy a row BELOW the title rather than
    // sitting beside it and being pushed out of the sidebar.
    //
    // Deliberately not an absolute pixel check against the viewport width -
    // button width depends on text metrics, and CI's Linux fonts render
    // wider than a Windows dev machine's, so such a check passes locally and
    // fails on the runner for reasons unrelated to the bug.
    expect(result.btnGroupTop).toBeGreaterThanOrEqual(result.titleBottom);
  });
}

for (const dir of CHARACTER_PAGES) {
  test(`${dir}: character pages keep the stacking they already had`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`/characters/${dir}/index.html`, { waitUntil: 'networkidle' });
    await expect(page.locator('#btn-history-current-tab')).toBeAttached();

    const result = await page.evaluate(() => {
      // Found through its title, not as the sidebar's first div: the Ko-fi
      // button sits above it since 2026-10-06. Not by its class either, which
      // would make the class check below pass by construction.
      const title = document.querySelector('.local-sidebar-right .sidebar-master-title');
      const header = title.parentElement;
      const btnGroup = document.getElementById('sidebar-btn-group');
      return {
        flexDirection: getComputedStyle(header).flexDirection,
        titleBottom: title.getBoundingClientRect().bottom,
        btnGroupTop: btnGroup.getBoundingClientRect().top,
      };
    });

    expect(result.flexDirection).toBe('column');
    expect(result.btnGroupTop).toBeGreaterThanOrEqual(result.titleBottom);
  });
}

// HISTORY and EDIT TAB filled the right sidebar's row to the pixel at 1600px on Windows,
// so a style that made buttons any wider scrolled the sidebar sideways. They go onto a
// second line instead, and stay side by side while both fit. Whether they fit with no
// style depends on the fonts (Linux draws them wider), so each layout is made on purpose.
const rowOf = (page) => page.evaluate(() => {
  const row = document.getElementById('sidebar-btn-group');
  const side = row.closest('.local-sidebar-right');
  const buttons = [...row.children];
  const [history, edit] = buttons.map(b => b.getBoundingClientRect());
  // The buttons stretch to fill the row, so the room is read from what each one holds.
  const needs = buttons.map(b => {
    const cs = getComputedStyle(b);
    const range = document.createRange();
    range.selectNodeContents(b);
    return range.getBoundingClientRect().width + ['paddingLeft', 'paddingRight', 'borderLeftWidth', 'borderRightWidth'].reduce((sum, k) => sum + parseFloat(cs[k]), 0);
  });
  const room = row.clientWidth - needs.reduce((a, b) => a + b, 0) - parseFloat(getComputedStyle(row).columnGap);
  return { rowFits: row.scrollWidth <= row.clientWidth, sideFits: side.scrollWidth <= side.clientWidth, sameLine: history.top === edit.top, room, editRight: edit.right, sideRight: side.getBoundingClientRect().right };
});

test('HISTORY and EDIT TAB sit side by side while both fit, and a style that widens them puts EDIT TAB underneath, never off the side', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto('/characters/Boomcat/index.html', { waitUntil: 'networkidle' });
  await expect(page.locator('#btn-history-current-tab')).toBeVisible({ timeout: 20000 });
  const alone = await rowOf(page);
  expect(alone).toMatchObject({ rowFits: true, sideFits: true });
  expect(alone.editRight).toBeLessThanOrEqual(alone.sideRight);

  const narrower = await page.addStyleTag({ content: '.btn-sys { letter-spacing: 0; padding-left: 0.2rem; padding-right: 0.2rem; font-size: 0.45rem; }' });
  const narrowed = await rowOf(page);
  expect(narrowed.room, 'the narrowing style leaves room to spare').toBeGreaterThan(16);
  expect(narrowed).toMatchObject({ rowFits: true, sideFits: true, sameLine: true });
  await narrower.evaluate(el => el.remove());

  await page.addStyleTag({ content: '.btn-sys { letter-spacing: 0.2em; padding-left: 1rem; padding-right: 1rem; }' });
  const widened = await rowOf(page);
  expect(widened.room, 'the widening style leaves no room').toBeLessThan(0);
  expect(widened).toMatchObject({ rowFits: true, sideFits: true, sameLine: false });
  expect(widened.editRight).toBeLessThanOrEqual(widened.sideRight);
});

// Measured at 1400px: a system page's EDIT PAGE ran 2px past the row, 10px in Classic,
// with no style at all. The owner's pick: "Stack only when they don't fit".
test('at 1400px a system page\'s HISTORY and EDIT PAGE stay inside the row', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto('/systems/hud/index.html', { waitUntil: 'networkidle' });
  await expect(page.locator('#btn-history-current-tab')).toBeVisible({ timeout: 20000 });
  const row = await rowOf(page);
  expect(row).toMatchObject({ rowFits: true, sideFits: true });
  expect(row.editRight).toBeLessThanOrEqual(row.sideRight);
});
