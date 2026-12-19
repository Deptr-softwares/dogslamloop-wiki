// The Dynamic Roster Icon (v0.16 feature 1).
//
// The contract this file exists to protect has three halves, and the third is
// the one that will rot quietly if nobody asserts it:
//
//  1. THE ICON PATH IS DERIVED, NOT STORED. navigation.json is generated from
//     site_pages, so an icon column would reach readers only through the
//     nightly regeneration job AND the next release. The convention
//     (pageId -> PascalCase + "Icon.webp") is what keeps the owner's job to
//     "drop a file in medias/images/".
//
//  2. A MISSING ICON FALLS BACK TO THE PRE-v0.16 CARD. Not to a broken image,
//     not to an empty square - to the solid colour with the name centred and
//     always visible, which is what the card was before this feature. The
//     fallback is the ABSENCE of `.has-icon`, so it cannot drift from the
//     design it is supposed to restore.
//
//  3. THE NAME IS STILL REACHABLE ON A TOUCH DEVICE. The slit is revealed by
//     hover, and a phone has none. The name therefore stays visible under
//     `@media (hover: none)`. A roster whose names are all invisible on mobile
//     is the exact class of mistake v0.5 and v0.6 spent two passes undoing.
const { test, expect } = require('@playwright/test');

const ROSTER = '/characters/index.html';

// --- 1. THE PATH CONVENTION ---

test('the icon path is derived from the page id', async ({ page }) => {
  await page.goto(ROSTER, { waitUntil: 'networkidle' });

  const resolved = await page.evaluate(() => ({
    twoWords: window.rosterIconPath('honored_one'),
    oneWord: window.rosterIconPath('perfection'),
    threeWords: window.rosterIconPath('head_hei'),
    secondState: window.rosterIconPath('honored_one', 2),
    empty: window.rosterIconPath(''),
    nullish: window.rosterIconPath(null),
    // Truthy, but every segment is empty. This is the ONLY input that reaches
    // the second guard - '' and null both return at `if (!pageId)`, so
    // asserting those two alone passes whether the second guard exists or not.
    // Found by falsifying: deleting that guard left all of this green.
    separatorsOnly: window.rosterIconPath('__'),
  }));

  expect(resolved.twoWords).toBe('medias/images/HonoredOneIcon.webp');
  expect(resolved.oneWord).toBe('medias/images/PerfectionIcon.webp');
  expect(resolved.threeWords).toBe('medias/images/HeadHeiIcon.webp');
  // An awakening state's, by its place among the character's states.
  expect(resolved.secondState).toBe('medias/images/HonoredOneIcon2.webp');

  // A page with no usable id must not produce "medias/images/Icon.webp", which
  // would be a real request for a file that will never exist.
  expect(resolved.empty).toBeNull();
  expect(resolved.nullish).toBeNull();
  expect(resolved.separatorsOnly).toBeNull();
});

// --- 2. THE ICONS ACTUALLY RESOLVE ---

test('every rendered card is in one of the two designed states', async ({ page }) => {
  // THIS TEST USED TO ASSERT THAT NO ICON 404ED, and its comment claimed that
  // "stays true as characters come and go". It does not. It holds only while
  // every character on the roster happens to have had its icon uploaded, so it
  // avoided the obvious trap - it counted nothing and named nobody - and
  // walked into a subtler one.
  //
  // The owner created "Sky Bender" on 2026-09-05 and had not dropped the
  // file in yet. That is an ordinary action, the site handles it by design
  // (the fallback test below), and it still took the regeneration job down,
  // because that job commits only after this suite passes. A missing icon is a
  // CONTENT STATE, not a fault.
  //
  // The contract that actually survives any roster: every card is in one of
  // the two designed states - icon shown, or cleanly fallen back - and none is
  // in the broken third one, marked as having an icon while showing nothing.
  await page.goto(ROSTER, { waitUntil: 'networkidle' });
  await page.waitForTimeout(800);

  const cards = await page.evaluate(() =>
    Array.from(document.querySelectorAll('.roster-card')).map(c => {
      const img = c.querySelector('.roster-card-icon');
      const text = c.querySelector('.roster-card-text');
      return {
        name: text ? text.textContent.trim() : '(unnamed)',
        marked: c.classList.contains('has-icon'),
        strayImg: !!img,
        decoded: img ? img.naturalWidth > 0 : false,
        nameVisible: text ? getComputedStyle(text).display !== 'none' : false,
      };
    }));

  expect(cards.length, 'the roster rendered at all').toBeGreaterThan(0);

  const broken = cards.filter(c => c.marked
    // Marked as having an icon, so the reader must actually see one.
    ? !c.decoded
    // Not marked, so it is the fallback card: no leftover <img> to render as a
    // broken-image glyph, and the name carrying the card on its own.
    : (c.strayImg || !c.nameVisible));

  expect(broken, `cards in neither designed state: ${JSON.stringify(broken)}`).toEqual([]);
});

test('a card whose icon loaded is marked, and shows the icon', async ({ page }) => {
  await page.goto(ROSTER, { waitUntil: 'networkidle' });
  await page.waitForTimeout(500);

  const withIcon = page.locator('.roster-card.has-icon').first();
  await expect(withIcon).toHaveCount(1);

  // Asserting the class alone would prove the marking ran, not that a reader
  // sees an icon. Read back what the browser actually painted.
  const painted = await withIcon.locator('.roster-card-icon').evaluate(img => ({
    natural: img.naturalWidth,
    box: img.getBoundingClientRect().width,
    visible: getComputedStyle(img).display !== 'none',
  }));

  expect(painted.natural, 'the icon decoded').toBeGreaterThan(0);
  expect(painted.box, 'the icon occupies the card').toBeGreaterThan(0);
  expect(painted.visible).toBe(true);
});

// --- 3. THE FALLBACK ---

test('a character with no icon file falls back to the pre-v0.16 card', async ({ page }) => {
  // Every icon request fails, so this is the "character added, icon not
  // uploaded yet" case for the WHOLE roster at once.
  await page.route('**/medias/images/*Icon.webp', route => route.abort());

  await page.goto(ROSTER, { waitUntil: 'networkidle' });
  await page.waitForTimeout(800);

  const state = await page.evaluate(() => {
    const card = document.querySelector('.roster-card');
    const text = card.querySelector('.roster-card-text');
    const cs = getComputedStyle(text);
    return {
      marked: card.classList.contains('has-icon'),
      strayImg: !!card.querySelector('.roster-card-icon'),
      nameVisible: cs.visibility !== 'hidden' && cs.display !== 'none',
      // The pre-v0.16 card had no clip on the name. If a clip survives here the
      // name is invisible until hover on a card that has nothing to hover over.
      clip: cs.clipPath,
      solidColour: getComputedStyle(card).backgroundColor,
      nameText: text.textContent.trim(),
    };
  });

  expect(state.marked, 'a card with no icon must not be marked').toBe(false);
  expect(state.strayImg, 'the broken <img> is removed, not left to show an icon glyph').toBe(false);
  expect(state.nameVisible, 'the name stays visible').toBe(true);
  expect(state.clip === 'none' || state.clip === 'auto',
    `the name must not be clipped when there is no icon (got ${state.clip})`).toBe(true);
  expect(state.nameText.length, 'the name is actually written').toBeGreaterThan(0);
  expect(state.solidColour, 'the solid colour card is still there')
    .not.toBe('rgba(0, 0, 0, 0)');
});

// --- 4. THE SLIT ---

test('the name is hidden at rest and revealed on hover', async ({ page }) => {
  await page.goto(ROSTER, { waitUntil: 'networkidle' });
  await page.waitForTimeout(500);

  const card = page.locator('.roster-card.has-icon').first();
  const name = card.locator('.roster-card-text');

  const atRest = await name.evaluate(el => getComputedStyle(el).clipPath);
  // inset(0px 100% 0px 0px) - fully clipped from the right, so nothing shows.
  expect(atRest, 'the name starts clipped away').toContain('100%');

  await card.hover();
  await page.waitForTimeout(500);

  const hovered = await name.evaluate(el => getComputedStyle(el).clipPath);
  expect(hovered, 'hovering opens the slit').not.toContain('100%');
});

test('every slit spans the full card, short name or long', async ({ page }) => {
  // THIS TEST USED TO ASSERT THE OPPOSITE, and the reversal is the owner's
  // (2026-08-24). The concept said the slit's width followed the name's
  // length, so the first build sized it to the text - which left "Vessel" with
  // a stub of a bar beside "Blood Manipulator"'s full one. The owner wants them
  // consistent: every slit runs edge to edge, and a long name takes a second
  // line rather than a wider bar. Left as one test rather than deleted, so the
  // history is visible to whoever reads the concept image next and wonders.
  await page.goto(ROSTER, { waitUntil: 'networkidle' });
  await page.waitForTimeout(500);

  const rows = await page.evaluate(() => {
    return Array.from(document.querySelectorAll('.roster-card.has-icon')).map(c => {
      const t = c.querySelector('.roster-card-text');
      return {
        name: t.textContent.trim(),
        w: Math.round(t.getBoundingClientRect().width),
        inner: Math.round(c.clientWidth),
      };
    });
  });

  expect(rows.length).toBeGreaterThan(1);

  // Names of very different lengths must still produce the SAME width, which
  // is the whole claim - and one that a name-sized slit cannot pass.
  const distinct = [...new Set(rows.map(r => r.w))];
  expect(distinct, `slits differ in width: ${JSON.stringify(rows.slice(0, 4))}`)
    .toHaveLength(1);

  rows.forEach(r => {
    expect(Math.abs(r.w - r.inner),
      `"${r.name}" slit is ${r.w}px inside a ${r.inner}px card`).toBeLessThanOrEqual(1);
  });
});

test('the border is thicker than the shared card border, and so is the hover shadow colour', async ({ page }) => {
  await page.goto(ROSTER, { waitUntil: 'networkidle' });
  await page.waitForTimeout(500);

  const card = page.locator('.roster-card.has-icon').first();

  const border = await card.evaluate(el => parseFloat(getComputedStyle(el).borderTopWidth));
  // The shared `.roster-card, .image-card-container` rule sets 2px. The claim here is only "thicker than that", never a specific value:
  // the owner is tuning this by eye (5px, then 3.5px on 2026-08-24) and a test
  // that pins the number turns red on a taste decision, which teaches everyone
  // to stop trusting it. A value below 2 is not taste - it means the override
  // stopped applying.
  expect(border, 'roster cards carry a thicker border than the shared 2px')
    .toBeGreaterThan(2);

  // And .image-card-container must NOT have been dragged along with it - the
  // width is set on .roster-card alone, precisely so its co-tenant keeps its own.
  const imageBorder = await page.evaluate(() => {
    const probe = document.createElement('div');
    probe.className = 'image-card-container';
    document.body.appendChild(probe);
    const w = parseFloat(getComputedStyle(probe).borderTopWidth);
    probe.remove();
    return w;
  });
  expect(imageBorder, '.image-card-container keeps the shared 2px border').toBe(2);

  await card.hover();
  await page.waitForTimeout(300);

  const paint = await card.evaluate(el => {
    const cs = getComputedStyle(el);
    return { shadow: cs.boxShadow, border: cs.borderTopColor };
  });
  // Resolved values compared to each other, never to a literal colour.
  expect(paint.shadow, `hover shadow should wear the border colour (${paint.border})`)
    .toContain(paint.border);
});

test('the slit stays inside its card, and no name is cut off', async ({ page }) => {
  // The owner rejected an earlier build for letting a long name escape the
  // card. It must stay in, WITHOUT being ellipsized - "Blood Manipulato..."
  // identifies nothing on a roster - so a long name wraps instead.
  await page.goto(ROSTER, { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);

  const spilling = await page.evaluate(() => {
    return Array.from(document.querySelectorAll('.roster-card.has-icon')).map(c => {
      const t = c.querySelector('.roster-card-text');
      const cr = c.getBoundingClientRect();
      const tr = t.getBoundingClientRect();
      return {
        name: t.textContent.trim(),
        out: Math.max(cr.left - tr.left, tr.right - cr.right, cr.top - tr.top, tr.bottom - cr.bottom),
        ellipsized: t.scrollWidth > t.clientWidth + 1,
      };
    }).filter(r => r.out > 0.5 || r.ellipsized);
  });

  expect(spilling, `slits escaped or were cut off: ${spilling.map(s => s.name).join(', ')}`)
    .toEqual([]);

  // scrollWidth alone would NOT catch a card clipping the name - falsifying an
  // earlier version proved that, staying green while the card cut a name in
  // half. Ask the page what is actually painted at the end of the longest name.
  await page.evaluate(() => {
    const cards = Array.from(document.querySelectorAll('.roster-card.has-icon'));
    const worst = cards.reduce((a, b) =>
      b.querySelector('.roster-card-text').textContent.trim().length >
      a.querySelector('.roster-card-text').textContent.trim().length ? b : a);
    worst.setAttribute('data-longest-name', 'true');
  });
  await page.locator('[data-longest-name]').hover();
  await page.waitForTimeout(500);

  const endIsPainted = await page.evaluate(() => {
    const t = document.querySelector('[data-longest-name] .roster-card-text');
    const r = t.getBoundingClientRect();
    const hit = document.elementFromPoint(r.right - 3, r.bottom - 4);
    return { ok: !!hit && (hit === t || t.contains(hit)), hit: hit ? hit.className : null };
  });
  expect(endIsPainted.ok,
    `the end of the longest name is not visible (${endIsPainted.hit})`).toBe(true);
});

test('the card is dark and hatched; the character colour is the border and the slit', async ({ page }) => {
  // The owner's correction, 2026-08-24. The colour used to fill the whole card
  // and the slit was a flat --accent-blue; both were wrong. Each of the three
  // claims is read back from what the browser computed, not from the markup.
  await page.goto(ROSTER, { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);

  const seen = await page.evaluate(() => {
    const card = document.querySelector('.roster-card.has-icon');
    const cs = getComputedStyle(card);
    const text = getComputedStyle(card.querySelector('.roster-card-text'));
    const fallback = getComputedStyle(document.body).getPropertyValue('background-color');
    return {
      charColour: cs.getPropertyValue('--char-color').trim(),
      cardBg: cs.backgroundColor,
      cardImage: cs.backgroundImage,
      border: cs.borderTopColor,
      slitBg: text.backgroundColor,
      bodyBg: fallback,
    };
  });

  expect(seen.charColour, 'the card carries a character colour at all').not.toBe('');

  // Resolved values, not literals: --char-color is an hsl() string and the
  // browser reports rgb(), so compare the two rendered results to each other.
  expect(seen.border, 'the border wears the character colour').not.toBe(seen.cardBg);
  expect(seen.slitBg, 'the slit wears the character colour').toBe(seen.border);
  expect(seen.cardBg, 'the card itself is NOT the character colour').not.toBe(seen.slitBg);

  expect(seen.cardImage, 'the card is hatched like the site background')
    .toContain('repeating-linear-gradient');
});

test('the slit sits in the middle of the icon, not under it', async ({ page }) => {
  await page.goto(ROSTER, { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);

  const offset = await page.evaluate(() => {
    return Array.from(document.querySelectorAll('.roster-card.has-icon')).map(c => {
      const cr = c.getBoundingClientRect();
      const tr = c.querySelector('.roster-card-text').getBoundingClientRect();
      return Math.abs((tr.top + tr.height / 2) - (cr.top + cr.height / 2));
    });
  });

  expect(offset.length).toBeGreaterThan(0);
  // Centred, not bottom-aligned. A bottom-aligned slit in a 96px card sits
  // roughly 35px off centre, so this cannot pass by accident.
  offset.forEach(d => expect(d, `slit is ${Math.round(d)}px off centre`).toBeLessThan(3));
});

// --- 5. MOBILE ---

test('the name stays visible on a device that cannot hover', async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  const page = await context.newPage();

  await page.goto(ROSTER, { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);

  const state = await page.evaluate(() => {
    const card = document.querySelector('.roster-card.has-icon')
      || document.querySelector('.roster-card');
    const text = card.querySelector('.roster-card-text');
    const r = text.getBoundingClientRect();
    return { clip: getComputedStyle(text).clipPath, w: r.width, h: r.height };
  });

  // The slit rules live inside @media (hover: hover), so on a touch emulation
  // context they must not apply at all.
  expect(state.clip === 'none' || state.clip === 'auto',
    `names must not be hover-gated on touch (got ${state.clip})`).toBe(true);
  expect(state.w, 'the name occupies real space').toBeGreaterThan(0);
  expect(state.h).toBeGreaterThan(0);

  await context.close();
});

// --- 6. THE WIP MARKER ---

test('WIP renders as a corner marker, not as text under the name', async ({ page }) => {
  await page.goto(ROSTER, { waitUntil: 'networkidle' });
  await page.waitForTimeout(500);

  const wip = page.locator('.roster-wip-indicator').first();
  await expect(wip, 'at least one WIP character is on the roster').toHaveCount(1);

  // It has to survive the name being hidden: a "(WIP)" line inside a slit
  // nobody has hovered yet tells the reader nothing. That is why it moved.
  const box = await wip.evaluate(el => {
    const r = el.getBoundingClientRect();
    const card = el.closest('.roster-card').getBoundingClientRect();
    return {
      visible: getComputedStyle(el).display !== 'none',
      inTopLeft: r.left < card.left + card.width / 2 && r.top < card.top + card.height / 2,
      w: r.width,
    };
  });

  expect(box.visible).toBe(true);
  expect(box.w).toBeGreaterThan(0);
  expect(box.inTopLeft, 'the WIP marker sits in the top-left corner').toBe(true);

  // The old inline tag is gone, not merely restyled.
  await expect(page.locator('.roster-wip-tag')).toHaveCount(0);
});
