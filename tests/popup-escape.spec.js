// Escape on the editor's pickers (C-5a, WCAG 2.1.2 and the WAI-ARIA practice for a
// popup): each closes on Escape and gives the focus back to the button that opened
// it, the keyboard's way out, as a click elsewhere is the pointer's. A picker inside
// a box (Config's word colours) closes alone and leaves the box open.
const { test, expect } = require('@playwright/test');

const para = (text) => ({ type: 'paragraph', content: [text], align: 'left' });
const DESC = {
  overview: [{ type: 'heading', size: 'h3', content: 'A heading' }, para('The Domain opens wide.')],
  profile: { stats: [], image: '' }, extras: [], matchups: [],
};

function mockEditor(page, desc) {
  return page.addInitScript((desc) => {
    try {
      localStorage.setItem('dsl_editor_tutorial_seen', '1');
      localStorage.setItem('dsl_notice_seen_editor', '1');
    } catch (e) { /* ignore */ }
    const rowsFor = (table) => {
      if (table === 'page_data') return { data: { page_id: 'boomcat', desc_data: JSON.parse(JSON.stringify(desc)), frame_data: { m1s: [], specials: [], skills: [] } }, error: null };
      if (['user_roles', 'site_settings', 'page_permissions', 'pending_revisions'].includes(table)) return { data: null, error: null };
      return { data: [], error: null };
    };
    const builder = (table) => {
      const result = rowsFor(table);
      const chain = {
        select() { return chain; }, eq() { return chain; }, in() { return chain; }, neq() { return chain; },
        order() { return chain; }, limit() { return chain; },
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
  }, desc);
}

async function bootEditor(page) {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.setViewportSize({ width: 1400, height: 900 });
  await mockEditor(page, DESC);
  await page.goto('/edit.html?char=boomcat&type=character&tab=overview', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#block-list .block-card').first()).toBeVisible({ timeout: 45000 });
  await page.evaluate(() => {
    (window.getActiveBlocks() || []).forEach(b => window.setEditorBlockExpanded(b, true));
    window.renderBlockList();
  });
  return errors;
}

// The paragraph's text, selected the way the toolbar hears it (mouseup).
async function selectParagraph(page) {
  const field = page.locator('#block-list .block-card textarea').first();
  await field.click();
  await field.evaluate(el => {
    el.setSelectionRange(0, el.value.length);
    el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  });
}

test('Escape puts away each of the editor\'s pickers and gives the focus back to the button that opened it', async ({ page }) => {
  const errors = await bootEditor(page);

  // Add Block: shown by its .active class.
  const addBtn = page.locator('#btn-toggle-add-menu');
  await addBtn.click();
  await expect(page.locator('#add-block-popup')).toHaveClass(/\bactive\b/);
  await page.keyboard.press('Escape');
  await expect(page.locator('#add-block-popup')).not.toHaveClass(/\bactive\b/);
  await expect(addBtn).toBeFocused();

  // The format toolbar's three pickers, each with the focus left on its button.
  for (const [btn, popup] of [['#btn-format-color', '#format-color-popup'], ['#btn-format-jump', '#format-jump-popup'], ['#btn-format-icon', '#format-icon-popup']]) {
    await selectParagraph(page);
    await page.locator(btn).click();
    await expect(page.locator(popup), `${popup} opens`).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator(popup), `${popup} closes on Escape`).toBeHidden();
    await expect(page.locator(btn), `the focus is back on ${btn}`).toBeFocused();
  }

  // With the focus inside the picker: the colour picker's hex field.
  await selectParagraph(page);
  await page.locator('#btn-format-color').click();
  await page.locator('#format-color-popup #cp-hex').focus();
  await page.keyboard.press('Escape');
  await expect(page.locator('#format-color-popup')).toBeHidden();
  await expect(page.locator('#btn-format-color')).toBeFocused();

  // A heading's side bar swatch.
  const swatch = page.locator('#block-list .block-card [data-heading-bar]').first();
  await swatch.click();
  await expect(page.locator('.swatch-popup')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.swatch-popup')).toHaveCount(0);
  await expect(swatch).toBeFocused();
  await expect(swatch).toHaveAttribute('aria-expanded', 'false');

  expect(errors).toEqual([]);
});

test('Escape in Config\'s word colours closes the colours and leaves Config open', async ({ page }) => {
  const errors = await bootEditor(page);
  await page.click('#btn-editor-config');
  await page.click('#editor-config-modal [data-config-tab="page"]');
  await expect(page.locator('[data-config-panel="page"]')).toBeVisible();
  await page.click('[data-word-add]');
  await page.locator('[data-word-text]').fill('Domain');

  const swatch = page.locator('[data-word-swatch]').first();
  await swatch.click();
  await expect(page.locator('.config-word-popup')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.config-word-popup')).toBeHidden();
  await expect(page.locator('#editor-config-modal'), 'Config stays open').toBeVisible();
  await expect(swatch).toBeFocused();
  await expect(swatch).toHaveAttribute('aria-expanded', 'false');

  // With nothing left open inside it, Escape is Config's own again.
  await page.keyboard.press('Escape');
  await expect(page.locator('#editor-config-modal')).toBeHidden();
  expect(errors).toEqual([]);
});
