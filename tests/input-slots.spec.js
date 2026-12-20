// Colouring combo notation by input slot.
//
// JJS combos are written NAME-FIRST - "MURMURATE > R^ > AIR UPDRAFT", not
// "2 > R > 1" - so colouring a route means knowing which of the ten inputs
// each move NAME belongs to, per character.
//
// DERIVED, NOT AUTHORED. That mapping already exists in frame_data's `input`
// field; a hand-written map beside it would be a second copy of the same fact,
// and the two would drift the first time someone edited a move. Measured on
// the live roster: 519 moves, 76% resolve from `input` alone, 33 multi-key,
// 90 with no input at all. `desc_data.characterSettings` is the thin override
// for the last group and for community shorthand.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');

// THE CROW CHARMER PAGE, WITH A FROZEN COPY OF ITS DATA. These tests used to
// read the live row, so an owner edit to Crow Charmer could turn them red, and
// a red test stops the nightly regeneration for the whole site: on 2026-10-12
// the owner added a second "Bounding" (in Skills, input M1, beside the Innate
// one on Q) and every regeneration failed from then on. The copy is the live
// row of 2026-10-13 without that second entry. Only Crow Charmer's own row
// is served from it; every other request goes through.
const CROW = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'crow-charmer-page-data.json'), 'utf8'));

async function openCrowCharmer(page, waitUntil = 'networkidle', row = CROW) {
  await page.route('**/rest/v1/page_data**', route => {
    if (!route.request().url().includes('page_id=eq.crow_charmer')) return route.continue();
    // .single() and .maybeSingle() ask for one object; anything else, a list.
    const one = /vnd.pgrst.object/.test(route.request().headers()['accept'] || '');
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(one ? row : [row]) });
  });
  await page.goto('/characters/Crow_charmer/index.html', { waitUntil });
}

// Both modules against one window, in the order every page loads them:
// input_slots.js reads the tab vocabulary for which categories hold moves,
// rather than keeping its own copy of that list.
const slots = (() => {
  const w = {};
  ['utility/character_tabs.js', 'utility/input_slots.js'].forEach(file => {
    new Function('window', fs.readFileSync(path.join(ROOT, 'js', file), 'utf8'))(w);
  });
  return w;
})();

// Frame data in the shapes the live roster actually uses - three different
// input conventions, because all three are real.
const FRAME = {
  m1s: [
    { id: 'first-m1', name: 'First M1', input: 'M1' },
    // The uppercut is an M1, not a jump: Space is a MODIFIER here.
    { id: 'uppercut', name: 'Uppercut', input: 'Space + M1' },
  ],
  skills: [
    { id: 'a', name: 'Impetus Updraft', input: '1' },
    { id: 'b', name: 'Air Updraft', input: '1' },
    { id: 'c', name: 'Circling', input: '2' },
    // Vessel writes them this way.
    { id: 'd', name: 'Divergent Fist', input: '3 Key' },
    { id: 'e', name: 'Aerial Crushing Blow', input: 'Air + 2 Key' },
    // Star Rage's whole kit looks like this - the override's reason to exist.
    { id: 'f', name: 'Garuda Stab', input: '' },
  ],
  specials: [
    { id: 'g', name: 'Flock', input: 'Q' },
    { id: 'h', name: 'Combat Instinct', input: 'R Key' },
    // A move that leads into another: the FIRST key is the move's own.
    { id: 'i', name: 'Discard', input: 'R into Any 4 Keys' },
  ],
};

test('the ten slots are declared, and every one has a colour in CSS', () => {
  expect(slots.INPUT_SLOT_IDS).toEqual(['M1', '1', '2', '3', '4', 'R', 'Q', 'F', 'Space', 'Shift']);

  // The palette lives in CSS, the same way FRAME_COLORS does - CSS is this
  // site's single source of truth for colour, and the color-codes page reads
  // it. A slot declared here with no token there renders unstyled.
  const css = fs.readFileSync(path.join(ROOT, 'style', 'ColorCoding.css'), 'utf8');
  const missing = [];
  slots.INPUT_SLOTS.forEach(s => {
    const token = `--input-color-${s.id.toLowerCase()}`;
    if (!css.includes(token)) missing.push(token);
    if (!new RegExp(`\\.${s.cls}\\b`).test(css)) missing.push(`.${s.cls}`);
  });
  expect(missing).toEqual([]);

  // Every slot is outlined, always - owner, 2026-08-17 - and since v0.18 FT1
  // every outline is BLACK. Asserted against the stylesheet rather than against
  // a field on the slot: there used to be an `outline: 'light' | 'dark'` here,
  // nothing read it, and it was silently wrong the moment the CSS changed.
  //
  // Both rules are checked, because the @supports block is what modern browsers
  // actually use and the text-shadow above it is the fallback - a change to one
  // and not the other splits the two populations of reader.
  const strokeRule = css.match(/-webkit-text-stroke-color:\s*([^;]+);/g) || [];
  expect(strokeRule.every(r => /#000\b|black/i.test(r)),
    `no slot may be outlined in white: ${strokeRule.join(' ')}`).toBe(true);

  const slotShadow = css.match(/^\.is-m1[^{]*\{\s*text-shadow:([^;]+);/m);
  expect(slotShadow, 'the no-paint-order fallback still has to exist').toBeTruthy();
  expect(/#fff|white/i.test(slotShadow[1]),
    'the fallback outline must be black too').toBe(false);
});

test('an input string resolves to one slot, modifiers aside', () => {
  const r = slots.resolveInputSlot;

  expect(r('1')).toBe('1');
  expect(r('2 Key')).toBe('2');
  expect(r('R Key')).toBe('R');
  expect(r('Q')).toBe('Q');

  // Space and Shift are slots in their own right AND modifiers. "Space + M1"
  // is the uppercut - an M1 - so the modifier drops out.
  expect(r('Space + M1'), 'the uppercut is an M1, not a jump').toBe('M1');
  expect(r('Air + 1 Key')).toBe('1');
  expect(r('Hold M1')).toBe('M1');
  // ...but Space alone is still Space.
  expect(r('Space')).toBe('Space');
  expect(r('Shift')).toBe('Shift');

  // A move that leads into another is named by the key that STARTS it.
  expect(r('R into Any 4 Keys')).toBe('R');
  expect(r('4 + 1 key')).toBe('4');

  // 90 moves on the live roster have no input at all. Those must resolve to
  // nothing rather than guess - a wrong colour is worse than none.
  expect(r('')).toBeNull();
  expect(r(null)).toBeNull();
  expect(r('Garuda Stab')).toBeNull();

  // Boundaries: "1" must not match inside "M1", "R" not inside "Release".
  expect(r('M1')).toBe('M1');
  expect(r('Release')).toBeNull();
});

test('the map derives from frame data without anyone authoring it', () => {
  const map = slots.deriveMoveSlots(FRAME);

  expect(map.get('first m1')).toBe('M1');
  expect(map.get('uppercut'), 'Space + M1 is an M1').toBe('M1');
  expect(map.get('impetus updraft')).toBe('1');
  expect(map.get('air updraft')).toBe('1');
  expect(map.get('circling')).toBe('2');
  expect(map.get('divergent fist')).toBe('3');
  expect(map.get('aerial crushing blow')).toBe('2');
  expect(map.get('flock')).toBe('Q');
  expect(map.get('combat instinct')).toBe('R');
  expect(map.get('discard')).toBe('R');

  // A blank input yields nothing rather than a guess.
  expect(map.has('garuda stab')).toBe(false);
});

test('characterSettings fills the gaps and names the shorthand', () => {
  const desc = {
    characterSettings: {
      // The 90 blank-input moves.
      slots: { 'Garuda Stab': '4' },
      // The one thing derivation genuinely cannot produce.
      aliases: { 'Garuda': 'Garuda Stab', 'Updraft': 'Impetus Updraft' },
    },
  };
  const map = slots.buildMoveSlotMap(FRAME, desc);

  expect(map.get('garuda stab'), 'an override fills a blank input').toBe('4');
  expect(map.get('garuda'), 'an alias inherits its target slot').toBe('4');
  // An alias may point at a DERIVED move, not just at another override.
  expect(map.get('updraft')).toBe('1');

  // Derivation still wins where it works - an override is a supplement, not a
  // replacement.
  expect(map.get('circling')).toBe('2');

  // An unknown slot id is ignored rather than written through.
  const bad = slots.buildMoveSlotMap(FRAME, { characterSettings: { slots: { 'X': 'Z' } } });
  expect(bad.has('x')).toBe(false);
});

test('a real character page colours its own route', async ({ page }) => {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));

  // Crow Charmer, because its live frame data uses three input conventions.
  await openCrowCharmer(page);
  await page.waitForTimeout(1000);

  const chips = await page.evaluate(() => {
    window.renderCombosTab({
      comboGroups: [{
        title: 'True Combos',
        content: [{
          type: 'theorybox', title: 'Test',
          sequence: ['M1', 'Impetus Updraft', 'Circling', 'Flock', 'R', '(X3)'],
        }],
      }],
    });
    window.applyInternalStyling();
    return [...document.querySelectorAll('#tab-combos .combo-node')].map(n => ({
      text: n.textContent,
      slot: [...n.classList].find(c => c.startsWith('is-') && c !== 'is-slotted') || null,
    }));
  });

  expect(chips.find(c => c.text === 'M1').slot).toBe('is-m1');
  expect(chips.find(c => c.text === 'Impetus Updraft').slot, 'derived from input "1"').toBe('is-1');
  expect(chips.find(c => c.text === 'Circling').slot).toBe('is-2');
  expect(chips.find(c => c.text === 'Flock').slot, 'a special on Q').toBe('is-q');
  expect(chips.find(c => c.text === 'R').slot, 'a bare key inside a chip is that slot').toBe('is-r');
  // Contributors write things like "(X3)" and "(PICK THE ONE YOU USED)". Those
  // are not moves, and guessing a colour for them would be worse than none.
  expect(chips.find(c => c.text === '(X3)').slot, 'unknown text stays uncoloured').toBeNull();

  expect(errors).toEqual([]);
});

test('slot colouring stays inside combo contexts', async ({ page }) => {
  // Owner, 2026-08-17: this belongs in combo blocks and the Combos tab, and
  // nowhere else. Site-wide it would tint the frame-data pages, where every
  // move name appears dozens of times, and turn a reference table into a
  // rainbow.
  //
  // Two separate rules, and both matter:
  //   a bare KEY only counts inside a chip - "1" and "2" are frame counts and
  //     damage figures in prose far more often than inputs;
  //   a move NAME only counts inside the Combos tab.
  await openCrowCharmer(page);
  await page.waitForTimeout(1000);

  const result = await page.evaluate(() => {
    const say = (parentId, text) => {
      const p = document.createElement('p');
      p.className = 'strategy-paragraph';
      p.textContent = text;
      document.getElementById(parentId).appendChild(p);
      return p;
    };

    window.renderCombosTab({
      comboGroups: [{ title: 'T', content: [{ type: 'paragraph', content: 'Circling is the follow-up.' }] }],
    });

    const outside = say('tab-overview', 'It does 2 damage over 1 second, and Circling is strong.');
    window.applyInternalStyling();

    return {
      // Nothing outside the Combos tab is touched - not the numbers, not the
      // move name.
      outside: outside.querySelectorAll('[class*="is-"]').length,
      // Inside it, the move name is coloured.
      inside: document.querySelectorAll('#tab-combos .is-2').length,
    };
  });

  expect(result.outside, 'prose outside the Combos tab is left alone').toBe(0);
  expect(result.inside, 'a move name inside the Combos tab is coloured').toBeGreaterThan(0);
});

test('a step keeps its colour when the contributor adds a note to it', async ({ page }) => {
  // "MURMURATE(MISS)" and "BIRD CONTROL(S)" are how the owner actually writes
  // them. The whole-chip match fails on those, so the name inside has to be
  // found instead - and a plain "MURMURATE" must still colour, which it did
  // not: the styling pass runs before frame data lands, and marking every chip
  // processed on that first pass left them flagged with no colour forever.
  await openCrowCharmer(page);
  await page.waitForTimeout(1200);

  const chips = await page.evaluate(() => {
    window.renderCombosTab({
      comboGroups: [{
        title: 'T',
        content: [{
          type: 'theorybox', title: 'Test',
          // R^ is how the owner writes a directional input, constantly.
          sequence: ['Murmurate', 'R↑', 'Air Updraft', 'Bird Control(s)', 'M1', 'R'],
        }],
      }],
    });
    window.applyInternalStyling();
    return [...document.querySelectorAll('#tab-combos .combo-node')].map(n => ({
      text: n.textContent,
      whole: [...n.classList].find(c => c.startsWith('is-') && c !== 'is-slotted') || null,
      inner: [...n.querySelectorAll('[class*="is-"]')].map(e => e.className.match(/is-[\w]+/)[0]),
    }));
  });

  const at = (t) => chips.find(c => c.text === t);
  expect(at('Murmurate').whole, 'a bare move name colours the whole chip').toBeTruthy();
  expect(at('Air Updraft').whole).toBe('is-1');
  // A trailing direction is part of the input, not a separate step.
  expect(at('R↑').whole, 'R↑ is still R').toBe('is-r');
  // The two the owner asked to be certain of, because contributors swap them.
  expect(at('M1').whole).toBe('is-m1');
  expect(at('R').whole).toBe('is-r');
  // A note appended to a step leaves the NAME coloured inside it.
  expect(at('Bird Control(s)').inner.length, 'the name inside is found').toBeGreaterThan(0);
});

test("the owner's real Crow Charmer combo colours every step", async ({ page }) => {
  // Typed by the owner on 2026-08-17, and it broke four different ways:
  //
  //   M1                              uncoloured - the editor preview never
  //                                   asked for styling, so only whatever the
  //                                   MutationObserver caught was coloured
  //   Murmurate                       same
  //   R (Upward, Cancel  Murmurate)   the leading R was never considered, so
  //                                   the parenthetical stole the step's
  //                                   colour - and the double space vanished,
  //                                   because .combo-node is inline-flex and a
  //                                   flex container drops whitespace between
  //                                   its items
  //   Dive Bomb                       frame data spells it "Dive-Bomb"
  await openCrowCharmer(page);
  await page.waitForTimeout(1200);

  const chips = await page.evaluate(() => {
    window.renderCombosTab({
      comboList: [{
        starter: 'M1 Starters',
        rows: [{
          sequence: ['M1', 'Bird Control (S)', 'Murmurate', 'R (Upward, Cancel  Murmurate)', 'Dive Bomb'],
          damage: '36',
        }],
      }],
    });
    window.applyInternalStyling();
    return [...document.querySelectorAll('#tab-combos .combo-node')].map(n => ({
      text: n.textContent,
      whole: [...n.classList].find(c => c.startsWith('is-') && c !== 'is-slotted') || null,
      inner: [...n.querySelectorAll('[class*="is-"]')].map(e => `${e.textContent}=${e.className.match(/is-[\w]+/)[0]}`),
    }));
  });

  const at = (t) => chips.find(c => c.text === t);

  expect(at('M1').whole, 'M1 is universal, and always red when written').toBe('is-m1');
  expect(at('Murmurate').whole, 'a bare move name colours the whole chip').toBe('is-3');
  // The frame data spells this "Dive-Bomb". A hyphen and a space are the same
  // separator, or every hyphenated move on the roster would need an alias.
  expect(at('Dive Bomb').whole, 'Dive Bomb finds Dive-Bomb').toBe('is-2');

  // A note appended to a step leaves the name coloured inside it.
  expect(at('Bird Control (S)').inner).toContain('Bird Control=is-4');

  // The step's OWN input comes first; the parenthetical is an annotation and
  // must not be the only thing that colours.
  const compound = at('R (Upward, Cancel  Murmurate)');
  expect(compound.inner, 'the leading R is the step, and is coloured').toContain('R=is-r');
  expect(compound.inner, 'and the move it references is coloured too').toContain('Murmurate=is-3');
  // Whitespace survives the rewrite.
  expect(compound.text).toContain('Cancel  Murmurate');
});

test('a move name with a hyphen in it colours whole inside a longer step, and in prose', async ({ page }) => {
  // Reported by an editor, 2026-11-20, on Blood Manipulator: "Flowing Red
  // Scale - Air variant doesnt highlight completely inside combo cards", in
  // the step "...Flowing Red Scale - Air". The leading dots make it a
  // compound step, and there only "Flowing Red Scale" was found: " - Air"
  // stayed white. Blood Manipulator's own names and inputs, added to the
  // frozen Crow Charmer row so nothing here reads the live page.
  const row = JSON.parse(JSON.stringify(CROW));
  row.frame_data.skills.push(
    { id: 'piercing-blood', name: 'Piercing Blood', input: '1' },
    { id: 'piercing-blood-charged', name: 'Piercing Blood - Charged', input: '1 + Hold' },
    { id: 'flowing-red-scale', name: 'Flowing Red Scale', input: '2' },
    { id: 'aerial-flowing-red-scale', name: 'Flowing Red Scale - Air', input: '2 + Air' },
  );
  await openCrowCharmer(page, 'networkidle', row);
  await page.waitForTimeout(1200);

  const seen = await page.evaluate(() => {
    window.renderCombosTab({
      comboGroups: [{
        title: 'T',
        content: [
          { type: 'paragraph', content: 'Flowing Red Scale - Air into Dive-Bomb.' },
          {
            type: 'theorybox', title: 'Test',
            // The editor's card, step for step, and Crow Charmer's own
            // hyphenated move with a note on it.
            sequence: ['...Flowing Red Scale - Air', 'Hold Piercing Blood', 'R', 'Piercing Blood - Charged', 'Dive-Bomb (whiff)'],
          },
        ],
      }],
    });
    window.applyInternalStyling();
    const coloured = (root) => [...root.querySelectorAll('.sc-auto')]
      .map(e => `${e.textContent}=${e.className.match(/is-[\w]+/)[0]}`);
    return {
      chips: Object.fromEntries([...document.querySelectorAll('#tab-combos .combo-node')].map(n => [n.textContent, coloured(n)])),
      prose: coloured(document.querySelector('#tab-combos .strategy-paragraph') || document.body),
    };
  });

  expect(seen.chips['...Flowing Red Scale - Air'], 'the whole name, " - Air" included').toEqual(['Flowing Red Scale - Air=is-2']);
  expect(seen.chips['Hold Piercing Blood']).toEqual(['Piercing Blood=is-1']);
  expect(seen.chips['Dive-Bomb (whiff)'], 'frame data spells it Dive-Bomb, the map dive bomb').toEqual(['Dive-Bomb=is-2']);
  expect(seen.prose, 'the same names in the Combos tab prose').toEqual(['Flowing Red Scale - Air=is-2', 'Dive-Bomb=is-2']);
});

test('universal mechanics colour even though no character owns them', async ({ page }) => {
  // Dashes, block and jump belong to every character, so they appear in NO
  // character's frame data and derivation can never find them. A route saying
  // "Side Dash" came out plain next to the moves around it (owner,
  // 2026-08-17).
  //
  // They fill GAPS rather than seeding the map, so a character whose own kit
  // has a move by one of these names keeps its own slot.
  await openCrowCharmer(page);
  await page.waitForTimeout(1200);

  const chips = await page.evaluate(() => {
    window.renderCombosTab({
      comboList: [{
        starter: 'S',
        rows: [{ sequence: ['Side Dash', 'Front Dash', 'Back Dash', 'Block', 'Jump', 'Circling', 'Bounding'] }],
      }],
    });
    window.applyInternalStyling();
    const out = {};
    document.querySelectorAll('#tab-combos .combo-node').forEach(n => {
      out[n.textContent] = [...n.classList].find(c => c.startsWith('is-') && c !== 'is-slotted') || null;
    });
    return out;
  });

  // Every dash is Q, jump is Space.
  expect(chips['Side Dash']).toBe('is-q');
  expect(chips['Front Dash']).toBe('is-q');
  expect(chips['Back Dash']).toBe('is-q');
  expect(chips['Jump']).toBe('is-space');

  // BLOCK IS DELIBERATELY NOT COLOURED (owner, 2026-08-20). It was a universal
  // and was removed as redundant: unlike a dash or a jump, "block" is a word
  // combo prose uses constantly as an ordinary verb, so colouring it tinted
  // running text instead of marking an input.
  expect(chips['Block'], 'block is no longer a universal').toBeNull();

  // A character's own moves are untouched by any of this.
  expect(chips['Circling'], "the character's own skill still wins").toBe('is-2');
  // Bounding is Crow Charmer's OWN Q special, derived from its input - not the
  // universal dash entry.
  expect(chips['Bounding']).toBe('is-q');
});

test('block is not a universal, but a character move named Block still is one', () => {
  // The universals are a fallback, not an override: a character who names a
  // skill "Block" must keep that skill's slot.
  // Block is no longer a universal, so this doubles as the proof that removing
  // it did not stop a character who genuinely HAS a move called Block from
  // getting that move's own slot.
  const frame = { skills: [{ id: 'x', name: 'Block', input: '3' }] };
  const map = slots.buildMoveSlotMap(frame, null);

  expect(map.get('block'), "the character's own move wins").toBe('3');
  // ...and the universals it did not shadow are still there.
  expect(map.get('side dash')).toBe('Q');
  expect(map.get('jump')).toBe('Space');
});

test('a slot class actually CHANGES THE COLOUR, on the chip as well as inside it', async ({ page }) => {
  // The bug this exists for, owner 2026-08-17: "thickened but not orange".
  //
  // .combo-node sets `color: var(--text-white)` in Layout.css, which loads
  // AFTER ColorCoding.css - so at equal specificity it won, and a slot class
  // sitting ON a chip applied its font-weight and not its colour. A span
  // nested INSIDE a chip was fine, because nothing competed with it, which is
  // why compound steps looked right and plain ones did not.
  //
  // Every earlier test here asserted the CLASS, which was present the whole
  // time. Asserting the class is asserting the setup; the colour is the
  // consequence, and it is what a reader actually sees.
  await openCrowCharmer(page);
  await page.waitForTimeout(1200);

  const measured = await page.evaluate((slotList) => {
    // One chip per slot, so every one of the ten is proven to paint.
    const host = document.createElement('div');
    host.id = 'colour-probe';
    document.querySelector('main').appendChild(host);
    host.innerHTML = slotList
      .map(s => `<span class="combo-node ${s.cls}">${s.id}</span>`).join('');

    const root = getComputedStyle(document.documentElement);
    const resolve = (value) => {
      const probe = document.createElement('span');
      probe.style.color = value;
      document.body.appendChild(probe);
      const out = getComputedStyle(probe).color;
      probe.remove();
      return out;
    };

    return slotList.map((s, i) => ({
      id: s.id,
      declared: root.getPropertyValue(`--input-color-${s.id.toLowerCase()}`).trim(),
      painted: getComputedStyle(host.children[i]).color,
      expected: resolve(root.getPropertyValue(`--input-color-${s.id.toLowerCase()}`).trim()),
      plain: resolve(root.getPropertyValue('--text-white').trim()),
      // What a chip shows when its slot colour fails to resolve: the text
      // colour around it, since an undefined variable makes `color` inherit.
      inherited: getComputedStyle(host).color,
    }));
  }, [...(await page.evaluate(() => window.INPUT_SLOTS.map(s => ({ id: s.id, cls: s.cls }))))]);

  for (const m of measured) {
    // Without this, a slot whose variable is missing passes the next line:
    // `expected` resolves the empty value to the inherited colour, which is
    // also what the chip paints. That hid M1 from v0.18 FT1 (2026-09-08) to
    // 2026-11-22, when a comment in ColorCoding.css closed early and the
    // browser dropped --input-color-m1 along with the stray text after it.
    expect(m.declared, `--input-color-${m.id.toLowerCase()} must reach the browser`).not.toBe('');
    expect(m.painted, `${m.id} must paint its own colour, not the chip default`).toBe(m.expected);
    expect(m.painted, `${m.id} must not fall back to plain text`).not.toBe(m.plain);
    expect(m.painted, `${m.id} must not fall back to the text around it`).not.toBe(m.inherited);
  }
});

test('a resolved step is coloured on the page, not merely classed', async ({ page }) => {
  // The same claim through the real renderer, for the two shapes that behaved
  // differently: a whole-chip match and a name found inside a compound step.
  await openCrowCharmer(page);
  await page.waitForTimeout(1200);

  const result = await page.evaluate(() => {
    window.renderCombosTab({
      comboList: [{ starter: 'S', rows: [{ sequence: ['Circling', 'Side Dash', 'Bird Control(S)'] }] }],
    });
    window.applyInternalStyling();

    const plain = (() => {
      const probe = document.createElement('span');
      probe.style.color = getComputedStyle(document.documentElement).getPropertyValue('--text-white').trim();
      document.body.appendChild(probe);
      const c = getComputedStyle(probe).color;
      probe.remove();
      return c;
    })();

    const chip = (text) => [...document.querySelectorAll('#tab-combos .combo-node')]
      .find(n => n.textContent === text);

    return {
      whole: getComputedStyle(chip('Circling')).color,
      universal: getComputedStyle(chip('Side Dash')).color,
      inner: getComputedStyle(chip('Bird Control(S)').querySelector('[class*="is-"]')).color,
      plain,
    };
  });

  expect(result.whole, 'a whole-chip match paints').not.toBe(result.plain);
  expect(result.universal, 'a universal mechanic paints').not.toBe(result.plain);
  expect(result.inner, 'a name inside a compound step paints').not.toBe(result.plain);
});

test('the same name can be a different slot in a different state', async ({ page }) => {
  // A character's ultimate state has different skills in the same slots, so
  // the map has to be per-state. Derivation handles this for free; a flat
  // hand-authored map could not.
  await openCrowCharmer(page, 'domcontentloaded');

  const result = await page.evaluate(() => {
    const base = { skills: [{ id: 'x', name: 'Shared Name', input: '1' }] };
    const ult = { skills: [{ id: 'x', name: 'Shared Name', input: '3' }] };
    return {
      base: window.deriveMoveSlots(base).get('shared name'),
      ult: window.deriveMoveSlots(ult).get('shared name'),
    };
  });

  expect(result.base).toBe('1');
  expect(result.ult).toBe('3');
});

test('every slot paints a black outline, and the four that were dark are brighter', async ({ page }) => {
  // v0.18 FT1. The owner asked for two things in one sentence - "black outline
  // while making them brighter" - and they are one change: a dark fill inside a
  // black outline is a dark smudge, so brightening 4, R, Q and Shift is what
  // makes the outline change legible rather than a separate polish pass.
  //
  // Measured off the browser, not read out of the stylesheet. The rule that
  // matters is whichever one wins after Layout.css loads, and this project has
  // already shipped nine passing tests against a colour that never painted.
  await openCrowCharmer(page);
  await page.waitForTimeout(1200);

  const measured = await page.evaluate(() => {
    const host = document.createElement('div');
    document.querySelector('main').appendChild(host);
    host.innerHTML = window.INPUT_SLOTS
      .map(s => `<span class="combo-node ${s.cls}">${s.id}</span>`).join('');

    // sRGB relative luminance, so "brighter" is a number rather than an
    // opinion about a hex string.
    const lum = (rgb) => {
      const [r, g, b] = rgb.match(/\d+(\.\d+)?/g).slice(0, 3).map(Number).map(v => {
        const c = v / 255;
        return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };

    return window.INPUT_SLOTS.map((s, i) => {
      const cs = getComputedStyle(host.children[i]);
      return {
        id: s.id,
        stroke: cs.webkitTextStrokeColor,
        shadow: cs.textShadow,
        colour: cs.color,
        luminance: lum(cs.color),
      };
    });
  });

  // 1. NOT ONE WHITE OUTLINE LEFT, on either the stroke or the fallback shadow.
  for (const m of measured) {
    expect(m.stroke, `${m.id} must be outlined in black`).toBe('rgb(0, 0, 0)');
    expect(m.shadow, `${m.id}'s fallback shadow must not be white`).not.toMatch(/255,\s*255,\s*255/);
  }

  // 2. THE FOUR THAT MOVED ARE ACTUALLY BRIGHTER - each against ITS OWN old
  //    value, which is the claim the owner made. A single shared floor was
  //    tried first and was simply wrong: it put Shift, which went from 12% to
  //    45% lightness, under a bar set by the brightest of the four. That would
  //    have been a test dictating a palette rather than checking one.
  //
  //    The old values are the ones recorded in ColorCoding.css's comments, and
  //    they are resolved by the browser here rather than converted by hand.
  const OLD = { '4': 'hsl(25, 90%, 48%)', 'R': 'hsl(295, 60%, 48%)',
                'Q': 'hsl(0, 0%, 40%)', 'Shift': 'hsl(0, 0%, 12%)' };
  const before = await page.evaluate((old) => {
    const lum = (rgb) => {
      const [r, g, b] = rgb.match(/\d+(\.\d+)?/g).slice(0, 3).map(Number).map(v => {
        const c = v / 255;
        return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const out = {};
    for (const [id, value] of Object.entries(old)) {
      const probe = document.createElement('span');
      probe.style.color = value;
      document.body.appendChild(probe);
      out[id] = lum(getComputedStyle(probe).color);
      probe.remove();
    }
    return out;
  }, OLD);

  for (const id of Object.keys(OLD)) {
    const m = measured.find(x => x.id === id);
    expect(m.luminance, `${id} was darkened or left alone, not brightened`)
      .toBeGreaterThan(before[id]);
  }

  // And brightening is only worth doing if it buys contrast against the page
  // it is read on - that is WHY the outline change forced it. 3:1 is the large
  // -text floor, and this notation is bold.
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const bgLum = await page.evaluate((c) => {
    const [r, g, b] = c.match(/\d+(\.\d+)?/g).slice(0, 3).map(Number).map(v => {
      const x = v / 255;
      return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }, bg);
  for (const id of Object.keys(OLD)) {
    const m = measured.find(x => x.id === id);
    const ratio = (Math.max(m.luminance, bgLum) + 0.05) / (Math.min(m.luminance, bgLum) + 0.05);
    expect(ratio, `${id} is still hard to read against the page`).toBeGreaterThan(3);
  }

  // 3. STILL TEN DISTINCT COLOURS. These slots are categorical, so brightening
  //    four of them must not collapse any two together - the three neutrals
  //    (Q, Space, Shift) are the ones at risk and the reason they are spread.
  const seen = new Set(measured.map(m => m.colour));
  expect(seen.size, `two slots share a colour: ${measured.map(m => m.id + '=' + m.colour).join(' ')}`)
    .toBe(measured.length);
});

// A step whose count looks like a key: "\1 M1" is one M1, not Skill 1 and an M1.
test('a \\ or [noauto] leaves part of a step without its color, and neither is printed', async ({ page }) => {
  await openCrowCharmer(page);
  await page.waitForFunction(() => window.buildMoveSlotMap(window.cachedMasterFrameData?.crow_charmer || {}, {})?.size > 0, null, { timeout: 30000 });
  const chips = await page.evaluate(() => {
    const steps = ['1 M1', '\\1 M1', '\\1', '\\Air Updraft (hold) R', '[noauto]Murmurate, 2[/noauto] M1', '[NOAUTO]R[/NOAUTO]', '[noauto]\\1[/noauto] R', '\\\\ M1', 'M1 \\ R', '\\<b>1</b>', '\\Air Updraft', '\\\\M1', '\\R M1'];
    window.renderCombosTab({ comboGroups: [{ title: 'T', content: [{ type: 'theorybox', title: 'Test', sequence: steps, notations: [{ label: 'Keys', sequence: ['\\2 M1'] }] }] }] });
    window.applyInternalStyling();
    // What a reader sees, and the color of each part of it.
    const plain = getComputedStyle(document.querySelector('#tab-combos .combo-node')).color;
    return [...document.querySelectorAll('#tab-combos .combo-node')].map((chip) => {
      const walker = document.createTreeWalker(chip, NodeFilter.SHOW_TEXT);
      const colored = [];
      while (walker.nextNode()) {
        const color = getComputedStyle(walker.currentNode.parentElement).color;
        if (color !== plain) colored.push(walker.currentNode.nodeValue);
      }
      return [chip.textContent, colored];
    });
  });
  expect(chips).toEqual([
    ['1 M1', ['1', 'M1']],
    ['1 M1', ['M1']],
    ['1', []],
    ['Air Updraft (hold) R', ['R']],
    ['Murmurate, 2 M1', ['M1']],
    ['R', []],
    ['1 R', ['R']],
    ['\\ M1', ['M1']],
    ['M1 \\ R', ['M1', 'R']],
    ['<b>1</b>', ['1']],
    ['Air Updraft', []],
    ['\\M1', ['M1']],
    ['R M1', ['M1']],
    ['2 M1', ['M1']],
  ]);
});

test('a compared step shows its \\ and its [noauto], so a reviewer sees them change', async ({ page }) => {
  await openCrowCharmer(page, 'domcontentloaded');
  await page.waitForFunction(() => typeof window.comboRouteHTML === 'function');
  const text = await page.evaluate(() => {
    const at = document.createElement('div');
    at.innerHTML = window.comboRouteHTML({ sequence: ['\u0013' + '1' + '\u0014' + '\u0011' + '\\1' + '\u0012' + ' M1', '\\2'] });
    return [...at.querySelectorAll('.combo-node')].map(chip => chip.textContent.replace(/[\u0011-\u0014]/g, ''));
  });
  expect(text).toEqual(['1\\1 M1', '2']);
});

test('the search index holds a step as a reader sees it', () => {
  const desc = { comboGroups: [{ title: 'Routes', content: [{ type: 'combo', sequence: ['\\1 M1', '[noauto]R[/noauto]'], notations: [{ label: 'Keys', sequence: ['\\2'] }], note: 'a \\1 in a note' }] }] };
  const text = slots.collectSectionTargets(desc, {}, { collectText: true }).flatMap(t => [t, ...(t.children || [])]).flatMap(t => t.text || []);
  expect(text).toEqual(expect.arrayContaining(['1 M1', 'R', '2', 'a \\1 in a note']));
});
