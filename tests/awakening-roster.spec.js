// The Awakening roster (v1.4, owner's list, 2026-12-17): "An Awakening mode button in
// the Roster selection section in the Main Dashboard and the character dashboard: It
// will remove all the base-only characters, and all the character selection will
// quickly route that character awakening mode instead + Characters with mutliple states
// will have an appropiate amount of them in the selection section", and "Everything
// fallback to the base version".
//
// A made-up roster, so no owner edit can change what is asserted, with each case the
// real one has: two states, one state, none (Boomcat), base-only with a state (Sky
// Bender), and a hidden character.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const character = (pageId, name, more = {}) => ({
  id: pageId, name, url: `characters/${pageId}/index.html`, archetype: 'Rushdown',
  cms_config: { pageId, pageType: 'character' }, ...more,
});
const ROSTER = [
  character('two_state', 'Two State'),
  character('one_state', 'One State', { archetype: 'Zoner' }),
  character('no_state', 'No State'),
  character('base_only', 'Base Only', { isBaseOnly: true }),
  character('hidden_one', 'Hidden One', { isHidden: true }),
];
const base = { id: 'base', label: 'Base Kit' };
const STATES = [
  { page_id: 'two_state', modes: [base, { id: 'ultimate', label: 'First Form' }, { id: 'ultimate-2', label: 'Second <b>Form</b>' }] },
  // A state's id says nothing about its place.
  { page_id: 'one_state', modes: [base, { id: 'state', label: 'Temper' }] },
  { page_id: 'base_only', modes: [base, { id: 'ultimate', label: 'Not shown' }] },
  { page_id: 'hidden_one', modes: [base, { id: 'ultimate', label: 'Hidden Form' }] },
];

async function openRoster(page, { url = '/characters/index.html', states = STATES } = {}) {
  const net = { asked: 0, fail: false };
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.route('**/data/navigation.json*', route => route.fulfill({ json: { Characters: ROSTER } }));
  await page.route('**/rest/v1/page_data*', (route) => {
    if (!decodeURIComponent(route.request().url()).includes('frame_data->modes')) return route.fallback();
    net.asked++;
    return net.fail ? route.fulfill({ status: 500, json: { message: 'down' } }) : route.fulfill({ json: states });
  });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(url, { waitUntil: 'networkidle' });
  await expect(page.locator('.roster-card').first()).toBeVisible();
  return { net, errors };
}
const toggle = (page) => page.getByRole('button', { name: 'Awakening' });
const names = (page) => page.locator('.roster-card .roster-card-text');
const BASE_ROSTER = ['Two State', 'One State', 'No State', 'Base Only'];
const AWAKENED = ['First Form', 'Second <b>Form</b>', 'Temper', 'No State'];

// --- THE TOGGLE ---

for (const url of ['/index.html', '/characters/index.html']) {
  test(`Awakening turns ${url}'s roster into one card per state, and back`, async ({ page }) => {
    const { net, errors } = await openRoster(page, { url });
    await expect(names(page)).toHaveText(BASE_ROSTER);
    expect(net.asked, 'the states are not asked for before they are wanted').toBe(0);

    await toggle(page).click();
    await expect(names(page)).toHaveText(AWAKENED);
    const links = await page.locator('.roster-card').evaluateAll(cards => cards.map(c => c.getAttribute('href').replace(/^(\.\.?\/)+/, '')));
    expect(links).toEqual([
      'characters/two_state/index.html?mode=ultimate',
      'characters/two_state/index.html?mode=ultimate-2',
      'characters/one_state/index.html?mode=state',
      'characters/no_state/index.html',
    ]);
    // The strip names the state alone, so a screen reader is told whose it is.
    await expect(page.locator('.roster-card').first()).toHaveAttribute('aria-label', 'Two State: First Form');

    await toggle(page).click();
    await expect(names(page)).toHaveText(BASE_ROSTER);
    await toggle(page).click();
    await expect(names(page)).toHaveText(AWAKENED);
    expect(net.asked, 'asked for once').toBe(1);
    expect(errors).toEqual([]);
  });
}

test('Base Only is off while Awakening is on, and the other filters still apply', async ({ page }) => {
  await openRoster(page);
  const baseOnly = page.getByRole('button', { name: 'Base Only' });
  await baseOnly.click();
  await expect(names(page)).toHaveText(['Base Only']);

  await toggle(page).click();
  await expect(baseOnly).toBeDisabled();
  await expect(baseOnly, 'and does not look pressed').not.toHaveClass(/active/);
  await expect(names(page)).toHaveText(AWAKENED);
  await page.getByRole('button', { name: 'Show Hidden' }).click();
  await expect(names(page)).toHaveText([...AWAKENED, 'Hidden Form']);
  await page.evaluate(() => {
    const select = document.getElementById('filter-archetype');
    select.value = 'Zoner';
    select.dispatchEvent(new Event('change'));
  });
  await expect(names(page)).toHaveText(['Temper']);

  // Back to the ordinary roster, with Base Only usable and not still on.
  await toggle(page).click();
  await expect(baseOnly).toBeEnabled();
  await expect(names(page)).toHaveText(['One State']);
});

test('states that cannot be loaded say so, and pressing again asks again', async ({ page }) => {
  const { net } = await openRoster(page);
  net.fail = true;
  await toggle(page).click();
  await expect(page.locator('.roster-empty-msg')).toHaveText('The awakening states could not be loaded. Try refreshing.');
  await toggle(page).click();
  await expect(names(page)).toHaveText(BASE_ROSTER);

  net.fail = false;
  await toggle(page).click();
  await expect(names(page)).toHaveText(AWAKENED);
});

// --- THE STATES' ICONS ---

test('a state shows its own icon, then its character\'s, then the plain card', async ({ page }) => {
  const icon = fs.readFileSync(path.join(__dirname, '..', 'medias', 'images', 'DogslamloopIcon.webp'));
  const there = ['TwoStateIcon.webp', 'TwoStateIcon2.webp'];
  await page.route('**/medias/images/*StateIcon*.webp', route => there.includes(route.request().url().split('/').pop())
    ? route.fulfill({ contentType: 'image/webp', body: icon }) : route.fulfill({ status: 404, body: 'missing' }));
  await openRoster(page);
  await toggle(page).click();
  await expect(names(page)).toHaveText(AWAKENED);

  const shown = () => page.locator('.roster-card').evaluateAll(cards => cards.map((c) => {
    const img = c.querySelector('.roster-card-icon');
    return [c.classList.contains('has-icon'), img && img.naturalWidth > 0 ? img.src.split('/').pop() : null];
  }));
  await expect.poll(shown).toEqual([
    [true, 'TwoStateIcon.webp'],    // no TwoStateIcon1.webp: the character's
    [true, 'TwoStateIcon2.webp'],
    [false, null],                  // neither OneStateIcon1.webp nor OneStateIcon.webp
    [false, null],
  ]);
});
