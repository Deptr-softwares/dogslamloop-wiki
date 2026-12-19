// What the roster's hover banner says about a character and how it looks (v1.4, owner's
// list, 2026-12-17): "Banners displaying character's functionality like archetype,
// difficulty, and full/base only could be displayed", and "Banners can have a stripped
// background like the character icon or the site background (Dogslamloop look-only).
// Banners can have the color tone based on the character being viewed override".
// 2026-12-19: "Chips can also have the version they got released in (If they are EA, say
// it instead)" and "Difficulty can also be displayed as a range to mean something
// inbetween (Easy-Moderate, Hard-Very Hard)".
//
// A made-up roster and its own banners.json, so no owner edit can change what is asserted.
const { test, expect } = require('@playwright/test');

const { bannerSources } = require('../scripts/fetch-banners.js');

const character = (pageId, name, more = {}) => ({
  id: pageId, name, url: `characters/${pageId}/index.html`, archetype: 'Rushdown', releaseDate: 'V1.40',
  cms_config: { pageId, pageType: 'character' }, ...more,
});
const ROSTER = [
  character('full', 'Full One'),
  character('base_only', 'Base One', { isBaseOnly: true }),
  character('early', 'Early One', { isEA: true, releaseDate: 'V2.00' }),
  character('bare', 'Bare One', { archetype: 'TBD', releaseDate: undefined }),
  character('long', 'A Character Whose Name Takes Two Lines Here'),
];
const line = { overview: 'A line from the Overview.' };
const BANNERS = {
  full: { ...line, archetype: 'Agile M1 Merchant', difficulty: 'Very Easy', modes: { ultimate: { difficulty: 'Hard' } } },
  base_only: { ...line, difficulty: 'Moderate' },
  early: { ...line, archetype: 'Setplay', difficulty: 'Varied' },
  bare: line,
  long: { ...line, archetype: 'Mixup Oppressor', difficulty: 'Slightly Hard-Extremely Hard' },
};

async function openRoster(page, { banners = BANNERS, url = '/characters/index.html', settings } = {}) {
  await page.setViewportSize({ width: 1400, height: 900 });
  if (settings) await page.addInitScript(s => localStorage.setItem('dsl_site_settings', JSON.stringify(s)), settings);
  await page.route('**/data/navigation.json*', route => route.fulfill({ json: { Characters: ROSTER } }));
  await page.route('**/data/banners.json*', route => route.fulfill({ json: banners }));
  await page.route('**/rest/v1/page_data*', route => decodeURIComponent(route.request().url()).includes('frame_data->modes')
    ? route.fulfill({ json: [{ page_id: 'full', modes: [{ id: 'base', label: 'Base Kit' }, { id: 'ultimate', label: 'First Form' }] }] })
    : route.fallback());
  await page.goto(url, { waitUntil: 'networkidle' });
  await expect(page.locator('.roster-card').first()).toBeVisible();
}
const popup = (page) => page.locator('#roster-banner');
const chips = (page) => popup(page).locator('.roster-chip');
async function hover(page, id) {
  await page.mouse.move(5, 5);
  await expect(popup(page)).toBeHidden();
  await page.locator(`.roster-card[data-page-id="${id}"]`).hover();
  await expect(popup(page)).toBeVisible();
}

// The two ends of the Difficulty chip's border as the browser paints them, with the
// scale's own colors to compare to.
const difficultyEnds = (page) => page.evaluate(() => {
  const probe = document.createElement('span');
  document.body.appendChild(probe);
  const color = (css) => { probe.style.color = ''; probe.style.color = css; return getComputedStyle(probe).color; };
  const scale = window.COMBO_DIFFICULTIES.map((_, i) => {
    probe.className = `combo-difficulty combo-difficulty-${i}`;
    return getComputedStyle(probe).color;
  });
  probe.className = '';
  const chip = document.querySelector('#roster-banner .roster-chip-difficulty');
  const painted = chip && (getComputedStyle(chip).borderImageSource.match(/rgba?\([^)]*\)|color\([^)]*\)/g) || []).map(color);
  probe.remove();
  return painted && painted.map(c => window.COMBO_DIFFICULTIES[scale.indexOf(c)] || c);
});

// --- THE CHIPS ---

for (const url of ['/index.html', '/characters/index.html']) {
  test(`${url}'s banner says the archetype, the difficulty, Full or Base Only, and the version`, async ({ page }) => {
    await openRoster(page, { url });
    await hover(page, 'full');
    // The Profile card's own archetype, not the roster filter's.
    await expect(chips(page)).toHaveText(['Agile M1 Merchant', 'Very Easy', 'Full', 'V1.40']);
    expect(await difficultyEnds(page)).toEqual(['Very Easy', 'Very Easy']);

    await hover(page, 'base_only');
    // No Archetype on its Profile card: the roster's. "Moderate" is the scale's Medium.
    await expect(chips(page)).toHaveText(['Rushdown', 'Moderate', 'Base Only', 'V1.40']);
    expect(await difficultyEnds(page)).toEqual(['Medium', 'Medium']);
  });
}

test('Early Access stands in for the version, and what is missing draws no chip', async ({ page }) => {
  await openRoster(page);
  await hover(page, 'early');
  await expect(chips(page)).toHaveText(['Setplay', 'Varied', 'Full', 'Early Access']);
  expect(await difficultyEnds(page), 'a word off the scale keeps the plain border').toBeNull();
  await hover(page, 'bare');
  await expect(chips(page)).toHaveText(['Full']);
});

test('a difficulty range is shown as typed, its border running from one color to the other', async ({ page }) => {
  const ranges = {
    'Easy-Moderate': ['Easy', 'Medium'],
    'Hard - Very Hard': ['Hard', 'Very Hard'],
    'Easy to Hard': ['Easy', 'Hard'],
    'very easy / slightly hard': ['Very Easy', 'Slightly Hard'],
    'Moderate/High': ['Medium', 'Medium'], // "High" is not on the scale
    'High-Hard': ['Hard', 'Hard'],
  };
  let difficulty;
  await openRoster(page);
  for (const [typed, ends] of Object.entries(ranges)) {
    difficulty = typed;
    await page.route('**/data/banners.json*', route => route.fulfill({ json: { full: { ...line, difficulty } } }));
    await page.reload({ waitUntil: 'networkidle' });
    await hover(page, 'full');
    await expect(popup(page).locator('.roster-chip-difficulty')).toHaveText(typed);
    expect(await difficultyEnds(page), typed).toEqual(ends);
  }
});

test('a state\'s banner says Awakening, with its own stats first and no version', async ({ page }) => {
  await openRoster(page);
  await page.getByRole('button', { name: 'Awakening' }).click();
  await expect(page.locator('.roster-card').first()).toHaveAttribute('data-state', 'ultimate');
  await hover(page, 'full');
  await expect(chips(page)).toHaveText(['Agile M1 Merchant', 'Hard', 'Awakening']);
});

test('the chips are text, never HTML', async ({ page }) => {
  const hostile = '<img src=x onerror="window.__chipPwned = 1">';
  await openRoster(page, { banners: { full: { ...line, archetype: hostile, difficulty: hostile } } });
  await hover(page, 'full');
  await expect(chips(page)).toHaveText([hostile, hostile, 'Full', 'V1.40']);
  await expect(chips(page).locator('*')).toHaveCount(0);
  expect(await page.evaluate(() => window.__chipPwned)).toBeUndefined();
});

test('a long name keeps its four chips inside the banner', async ({ page }) => {
  await openRoster(page, { banners: { ...BANNERS, full: { ...line, archetype: 'An archetype far too long for one line of this banner to ever hold', difficulty: 'Easy' } } });
  for (const id of ['long', 'full']) {
    await hover(page, id);
    await expect(chips(page)).toHaveCount(4);
    const at = await popup(page).evaluate((el) => {
      const box = el.getBoundingClientRect();
      const name = el.querySelector('.roster-banner-name').getBoundingClientRect();
      const rects = [...el.querySelectorAll('.roster-chip')].map(c => c.getBoundingClientRect());
      const meet = (a, b) => !(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top);
      return {
        inside: rects.every(r => r.left >= box.left && r.right <= box.right && r.bottom <= box.bottom),
        onName: rects.some(r => meet(r, name)),
        below: rects.every(r => r.bottom <= el.querySelector('.roster-banner-overview').getBoundingClientRect().top),
        cutShort: [...el.querySelectorAll('.roster-chip')].filter(c => c.scrollWidth > c.clientWidth).length,
      };
    });
    // Only the one no line could hold is cut short: the rest wrap.
    expect(at, id).toEqual({ inside: true, onName: false, below: true, cutShort: id === 'full' ? 1 : 0 });
  }
});

// --- THE BACKGROUND ---

const paintIn = (page, colors) => page.evaluate((colors) => {
  Object.assign(window.CHARACTER_COLORS, colors);
  window.renderFilteredRoster();
}, colors);
// What is behind the banner's words, as pixels: its ground, and a stripe over it.
const behindWords = (page) => popup(page).locator('.roster-banner-body').evaluate((el) => {
  const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const paint = (...layers) => {
    c.clearRect(0, 0, 1, 1);
    layers.forEach((css) => { c.fillStyle = css; c.fillRect(0, 0, 1, 1); });
    return [...c.getImageData(0, 0, 1, 1).data].slice(0, 3);
  };
  const { backgroundColor, backgroundImage } = getComputedStyle(el);
  const panel = getComputedStyle(el.parentElement).backgroundColor;
  const stripe = backgroundImage === 'none' ? 'transparent' : backgroundImage.match(/(rgba?|color)\([^)]*\)/)[0];
  const words = [...el.querySelectorAll('.roster-banner-name, .roster-banner-overview')].map(w => paint(getComputedStyle(w).color));
  return { striped: backgroundImage.startsWith('repeating-linear-gradient'), panel: paint(panel), ground: paint(panel, backgroundColor), stripe: paint(panel, backgroundColor, stripe), words };
});

test('the banner is striped in a light tone of its character\'s color, and plain in Classic', async ({ page }) => {
  await openRoster(page);
  await paintIn(page, { 'Full One': '#ff0000', 'Base One': '#00ff00' });
  await hover(page, 'full');
  const red = await behindWords(page);
  await hover(page, 'base_only');
  const green = await behindWords(page);
  for (const [color, [on, off]] of [[red, [0, 1]], [green, [1, 0]]]) {
    expect(color.striped).toBe(true);
    expect(color.ground[on]).toBeGreaterThan(color.ground[off]);
    expect(color.stripe[on], 'a stripe is stronger than the ground under it').toBeGreaterThan(color.ground[on]);
  }
  const slant = () => chips(page).first().evaluate(el => getComputedStyle(el).transform);
  expect(await slant()).not.toBe('none');

  await page.evaluate(() => document.documentElement.classList.add('look-classic'));
  const plain = await behindWords(page);
  expect(plain.striped).toBe(false);
  expect(plain.ground).toEqual(plain.panel);
  expect(await slant()).toBe('none');
});

// Extremes rather than today's roster: a color between them tones the ground less.
test('the words on the tone read at 4.5:1 or more in every theme, whatever the character\'s color', async ({ page }) => {
  await openRoster(page);
  await hover(page, 'full');
  const light = ([r, g, b]) => [r, g, b].map(v => v / 255).map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  const contrast = (a, b) => { const [x, y] = [light(a), light(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const low = [];
  for (const theme of [null, 'light', 'shadow', 'brown-paper', 'light-blue']) {
    for (const color of ['#000000', '#ffffff', '#ff0000', '#00ff00', '#0000ff', '#ffff00', '#00ffff', '#ff00ff']) {
      await page.evaluate(({ theme, color }) => {
        if (theme) document.documentElement.setAttribute('data-theme', theme);
        document.getElementById('roster-banner').style.setProperty('--banner-color', color);
      }, { theme, color });
      const { ground, stripe, words, striped } = await behindWords(page);
      expect(striped).toBe(true);
      for (const word of words) for (const behind of [ground, stripe]) {
        const ratio = contrast(word, behind);
        if (ratio < 4.5) low.push(`${theme || 'dark'}, ${color}: ${ratio.toFixed(2)}:1`);
      }
    }
  }
  expect(low).toEqual([]);
});

// --- WHERE THE WORDS COME FROM ---

test('the nightly copy takes the archetype and difficulty off the Profile card, a state\'s own apart', () => {
  const strip = (s) => s.replace(/\[[^\]]*\]/g, '');
  const stats = (...pairs) => ({ stats: pairs.map(([label, value]) => ({ label, value })) });
  const rows = [
    {
      page_id: 'alpha', modes: [{ id: 'ultimate' }, { id: 'ultimate-2' }],
      desc_data: {
        // Labels are typed by hand, and a value may hold a format tag or a break.
        profile: stats(['Health', '100'], [' archetype ', '[b]Agile[/b]  M1<br>Merchant'], ['Difficulty', 'Easy-Moderate']),
        modeData: { ultimate: { profile: stats(['Difficulty', 'Hard']) }, 'ultimate-2': { profile: { stats: [] } } },
      },
    },
    { page_id: 'beta', desc_data: { profile: stats(['Archetype', '  '], ['Difficulty', null]), overview: [{ type: 'paragraph', content: 'Beta.' }] } },
    { page_id: 'gamma', desc_data: { profile: { stats: 'not a list' } } },
    { page_id: 'delta', desc_data: { profile: { stats: [null, { label: 'Difficulty', value: 3 }] } } },
  ];
  expect(bannerSources(rows, strip)).toEqual({
    alpha: { archetype: 'Agile M1 Merchant', difficulty: 'Easy-Moderate', modes: { ultimate: { difficulty: 'Hard' } } },
    beta: { overview: 'Beta.' },
    delta: { difficulty: '3' },
  });
});

// --- ONE THAT MOVES ---

test('a reader with motion off gets the still of the banner they are shown, never another one\'s', async ({ page }) => {
  const banners = { full: { ...line, image: 'medias/banners/moves.webp', still: 'medias/banners/moves.still.webp', modes: { ultimate: { image: 'medias/banners/state.webp' } } } };
  const shown = async () => (await popup(page).locator('img').getAttribute('src')).split('/').pop();
  await openRoster(page, { banners });
  await hover(page, 'full');
  expect(await shown()).toBe('moves.webp');

  await page.evaluate(() => document.documentElement.classList.add('reduce-motion'));
  await hover(page, 'full');
  expect(await shown()).toBe('moves.still.webp');
  // The state's own banner does not move, so it has no still: not its character's.
  await page.getByRole('button', { name: 'Awakening' }).click();
  await expect(page.locator('.roster-card').first()).toHaveAttribute('data-state', 'ultimate');
  await hover(page, 'full');
  expect(await shown()).toBe('state.webp');
});
