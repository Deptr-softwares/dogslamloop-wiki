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

// The home page's three lists, in the site's words for a failed load.
const HOME_LISTS = [
  ['**/data/updates.json**', '#site-updates-dashboard', 'Could not load the site updates. Try refreshing.'],
  ['**/data/faq.json**', '#faq-dynamic-container', 'Could not load the FAQ. Try refreshing.'],
  ['**/collaborators_data.json**', '#credits-dynamic-list', 'Could not load the credits. Try refreshing.'],
];

test('each home page list whose file fails to load says so, and to try refreshing, in red', async ({ page }) => {
  for (const [file] of HOME_LISTS) await page.route(file, route => route.abort());
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });

  for (const [, box, words] of HOME_LISTS) {
    const line = page.locator(`${box} .loading-msg`);
    await expect(line).toHaveText(words, { timeout: 15000 });
    const { drawn, red } = await drawnRed(line);
    expect(drawn, `${box} is drawn in the error red`).toBe(red);
  }
});
