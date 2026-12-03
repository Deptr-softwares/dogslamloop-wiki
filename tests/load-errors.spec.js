// A menu or list that fails to load says so, in the red the site uses for a failed
// load (.loading-msg-error, var(--red-text)). The rule once sat above .loading-msg,
// which it ties with, so every such line was grey.
const { test, expect } = require('@playwright/test');

// Whether a line is drawn in the error red, read against a probe of the variable.
const drawnRed = (line) => line.evaluate(el => {
  const probe = document.createElement('span');
  probe.style.color = 'var(--red-text)';
  el.appendChild(probe);
  const out = { drawn: getComputedStyle(el).color, red: getComputedStyle(probe).color };
  probe.remove();
  return out;
});

test('the sidebar says its menu is unavailable, in red, when the page list fails to load', async ({ page }) => {
  await page.route('**/data/navigation.json**', route => route.abort());
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  const line = page.locator('.global-sidebar-left .loading-msg-error');
  await expect(line).toHaveText('Menu unavailable.', { timeout: 15000 });
  const { drawn, red } = await drawnRed(line);
  expect(drawn).toBe(red);
});
