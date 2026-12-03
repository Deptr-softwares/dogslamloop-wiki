// The Combo Card (TheoryBox) - v0.15 item 4.
//
// A combo group is `{ title, content: [blocks] }`, which on its own is just a
// named container - structurally identical to a matchup. The Combo Card is
// what makes it a COMBO group: a card carrying the route and its numbers, plus
// a write-up that is itself blocks, nested exactly like an accordion.
//
// A new block type costs seven sites in four files, and the last two are the
// ones that hurt: miss them and the block renders for readers but is invisible
// to the reviewer approving it, or is silently lost on draft sync.
//
// It was six until v0.16 fine-tuning 1, which added the label map. A type
// missing from that map still works - it just shows up in the editor's dropdown
// as a raw uppercase key, which is the exact confusion that item existed to
// end, so it is a site now.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');

const CARD = {
  type: 'theorybox',
  title: 'Corner BnB',
  oneliner: 'The one you land 90% of the time.',
  difficulty: 'Medium',
  sequence: ['M1', 'M1', 'MURMURATE', 'R↑'],
  damage: '38-46',
  video: 'https://youtu.be/abc123',
  content: [{ type: 'paragraph', content: 'Delay the third M1 or the route drops.' }],
};

test('all seven sites handle the block, or it breaks somewhere invisible', () => {
  // Derived from the file list rather than asserted by rendering, because two
  // of the seven only ever run inside a reviewer's session or a draft sync -
  // exactly the two that are easiest to forget and hardest to notice.
  //
  // Site 2 used to look for the literal `data-type="theorybox"`, which was a
  // hand-written button in the Add Block menu. v0.16 generates that menu from
  // ADD_BLOCK_GROUPS so it cannot drift from the label map, so the declaration
  // is what this checks now. The rendered button is covered by "the editor
  // offers the card" further down, which drives the real menu - between the
  // two, both the declaration and the thing it produces are pinned.
  const sites = {
    'js/editor/blocks/editor-blocks.js': [
      /theorybox: \{ type: 'theorybox'/,          // 1. registry default shape
      /types: \[[^\]]*'theorybox'/,                // 2. offered by the picker
      /theorybox: '[^']+'/,                        // 3. has a human-readable name
      /block\.type === 'theorybox'/,               // 4. the editor form
      /field === 'sequence-lines'/,                // the route is an ARRAY
    ],
    'js/pages/core/page_render.js': [/block\.type === 'theorybox'/],   // 5. reader
    'js/overseer/admin-preview.js': [/b\.type === 'theorybox'/],     // 6. reviewer preview
    'js/editor/core/editor-sync.js': [/b\.type === 'theorybox'/],       // 7. draft sync
  };

  const missing = [];
  for (const [file, patterns] of Object.entries(sites)) {
    const src = fs.readFileSync(path.join(ROOT, file), 'utf8');
    patterns.forEach(p => { if (!p.test(src)) missing.push(`${file} :: ${p}`); });
  }
  expect(missing, 'a block type handled at fewer than seven sites fails silently').toEqual([]);
});

test('the card renders its route, numbers and nested write-up', async ({ page }) => {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));

  await page.goto('/characters/Boomcat/index.html', { waitUntil: 'networkidle' });

  const card = await page.evaluate((block) => {
    const host = document.createElement('div');
    host.id = 'tb-host';
    document.querySelector('main').appendChild(host);
    host.innerHTML = window.generateHTMLForBlocks([block]);
    const box = host.querySelector('.theorybox');
    return {
      title: box.querySelector('.theorybox-title')?.textContent,
      oneliner: box.querySelector('.theorybox-oneliner')?.textContent,
      difficulty: box.querySelector('.theorybox-difficulty')?.textContent,
      // The ramp class, so difficulty reads the same here as in the table.
      difficultyClass: [...(box.querySelector('.theorybox-difficulty')?.classList || [])]
        .find(c => /^combo-difficulty-\d+$/.test(c)),
      // And its colour, drawn: the one its slot names (--scale-color), read through a probe.
      ...(() => {
        const diff = box.querySelector('.theorybox-difficulty');
        const slot = getComputedStyle(diff).getPropertyValue('--scale-color').trim();
        const probe = document.createElement('span');
        probe.style.color = slot;
        host.appendChild(probe);
        const out = { slot, slotColour: getComputedStyle(probe).color, difficultyColour: getComputedStyle(diff).color };
        probe.remove();
        return out;
      })(),
      chips: [...box.querySelectorAll('.theorybox-route .combo-node')].map(n => n.textContent),
      seps: [...box.querySelectorAll('.theorybox-route .combo-sep')].map(s => s.textContent.trim()),
      damage: box.querySelector('.combo-damage')?.textContent,
      // A button that opens the modal player, not an anchor to the file
      // (v0.15 item 11). The link used to navigate the reader off the wiki to
      // a bare video on a Supabase domain, with no way back but the back
      // button.
      video: box.querySelector('.wiki-video-btn')?.getAttribute('data-wiki-video'),
      // The write-up is real blocks, not a string.
      bodyParagraph: box.querySelector('.theorybox-body p')?.textContent,
      anchor: box.getAttribute('id'),
    };
  }, CARD);

  expect(card.title).toBe('Corner BnB');
  expect(card.oneliner).toBe('The one you land 90% of the time.');
  expect(card.difficulty).toBe('Medium');
  expect(card.difficultyClass, 'difficulty uses the same ordinal ramp as the table').toBe('combo-difficulty-2');
  expect(card.slot, 'the slot names a colour').not.toBe('');
  expect(card.difficultyColour, 'difficulty draws its slot\'s colour').toBe(card.slotColour);
  expect(card.chips).toEqual(['M1', 'M1', 'MURMURATE', 'R↑']);
  expect(card.seps).toEqual(['>', '>', '>']);
  expect(card.damage).toBe('38-46');
  expect(card.video).toBe('https://youtu.be/abc123');
  expect(card.bodyParagraph).toContain('Delay the third M1');
  // Derived from the title, so a card is linkable without anyone thinking
  // about anchors.
  expect(card.anchor).toBe('combo-corner-bnb');
  expect(errors).toEqual([]);
});

test('a card nests inside a card, because the body is blocks', async ({ page }) => {
  // The property that makes a combo GROUP a group. If the body were a string
  // this would be impossible, and a card could not hold its own variants.
  await page.goto('/characters/Boomcat/index.html', { waitUntil: 'networkidle' });

  const depth = await page.evaluate((block) => {
    const outer = JSON.parse(JSON.stringify(block));
    outer.title = 'Outer';
    outer.content = [{ ...JSON.parse(JSON.stringify(block)), title: 'Inner variant' }];

    const host = document.createElement('div');
    document.querySelector('main').appendChild(host);
    host.innerHTML = window.generateHTMLForBlocks([outer]);
    return {
      nested: host.querySelectorAll('.theorybox .theorybox').length,
      titles: [...host.querySelectorAll('.theorybox-title')].map(t => t.textContent),
      // The ids must differ, or an anchor link lands on the wrong card.
      ids: [...host.querySelectorAll('.theorybox')].map(b => b.id),
    };
  }, CARD);

  expect(depth.nested).toBe(1);
  expect(depth.titles).toEqual(['Outer', 'Inner variant']);
  expect(new Set(depth.ids).size, 'nested cards need distinct anchors').toBe(2);
});

test('nothing on the card is parsed as markup', async ({ page }) => {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));

  await page.goto('/characters/Boomcat/index.html', { waitUntil: 'networkidle' });
  const result = await page.evaluate(() => {
    const payload = '<img src=x onerror="window.__PWN=1">';
    const host = document.createElement('div');
    host.id = 'tb-xss';
    document.querySelector('main').appendChild(host);
    host.innerHTML = window.generateHTMLForBlocks([{
      type: 'theorybox',
      title: payload, oneliner: payload, difficulty: payload, damage: payload,
      sequence: [payload],
      // Not an escaping problem - a scheme check, the same one every other
      // block URL goes through.
      video: 'javascript:window.__PWN=1',
      // The anchor lands in an id ATTRIBUTE, where a quote breaks out.
      anchor: '" onmouseover="window.__PWN=1',
      content: [{ type: 'paragraph', content: payload }],
    }]);
    const box = host.querySelector('.theorybox');
    return {
      injected: host.querySelectorAll('img').length,
      videoRendered: !!host.querySelector('.wiki-video-btn'),
      id: box.getAttribute('id'),
      strayAttrs: box.getAttributeNames().filter(a => a !== 'class' && a !== 'id'),
    };
  });
  await page.waitForTimeout(300);

  expect(await page.evaluate(() => !!window.__PWN)).toBe(false);
  expect(result.injected).toBe(0);
  expect(result.videoRendered, 'a javascript: video link is dropped').toBe(false);
  expect(result.strayAttrs, 'the anchor must not manufacture attributes').toEqual([]);
  // Underscores go too - the class is [a-z0-9], not \w. Worth pinning: the
  // point is that NOTHING but letters, digits and hyphens survives into an id.
  expect(result.id, 'the anchor is reduced to letters, digits and hyphens').toBe('combo-onmouseover-window-pwn-1');
  expect(result.id).toMatch(/^combo-[a-z0-9-]*$/);
  expect(errors).toEqual([]);
});

test('the editor offers the card and writes its route as an array', async ({ page }) => {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));

  await page.setViewportSize({ width: 1400, height: 950 });
  await page.goto('/edit.html?char=boomcat&type=character&tab=combos', { waitUntil: 'networkidle' });
  await page.waitForTimeout(1200);

  // A card lives inside a group, and a group's editor is a LIST OF CARDS -
  // the block builder belongs to whichever card is open, not to the group.
  // Owner, 2026-08-16: an ADD BLOCK with no card selected has nowhere to put
  // the block, and one added there becomes a sibling of the cards.
  await page.locator('[onclick*="addDocumentGroup"]').click();
  await page.waitForTimeout(400);

  const beforeCard = await page.evaluate(() => ({
    addBlockOffered: !!document.getElementById('btn-toggle-add-menu'),
    builder: !!document.getElementById('strategy-block-target'),
  }));
  expect(beforeCard.addBlockOffered, 'no block toolbar before a card is selected').toBe(false);
  expect(beforeCard.builder).toBe(false);

  await page.locator('#combo-card-add').click();
  await page.waitForTimeout(400);

  await page.locator('[data-card-field="sequence"]').fill('M1\n\nMURMURATE\nR↑');
  await page.locator('[data-card-field="damage"]').fill('38-46');
  await page.waitForTimeout(500);

  const state = await page.evaluate(() => {
    const groups = window.currentEditorDescData.comboGroups || [];
    // The group THIS test opened, not groups[0]. Boomcat is the owner's real
    // page and already carries combo groups of their own, so indexing from the
    // front reads their content and compares it against this test's input.
    const openIdx = parseInt(String(window.currentDocSection || '').replace('group-', ''), 10);
    const group = groups[openIdx] || {};
    const card = (group.content || [])[window.currentDocCardIndex];
    return {
      groups: groups.length,
      card: card ? { type: card.type, sequence: card.sequence, damage: card.damage, hasContent: Array.isArray(card.content) } : null,
      previewCards: document.querySelectorAll('#tab-combos .theorybox').length,
      // Mounted now, and scoped to the open card's write-up.
      builderMounted: !!document.getElementById('strategy-block-target'),
    };
  });

  expect(state.card, 'the card was added to the group this test opened').toBeTruthy();
  expect(state.card.type).toBe('theorybox');
  // Blank lines dropped rather than becoming empty chips.
  expect(state.card.sequence).toEqual(['M1', 'MURMURATE', 'R↑']);
  expect(state.card.damage).toBe('38-46');
  expect(state.card.hasContent, 'content is an array so the card can nest').toBe(true);
  expect(state.previewCards, 'the live preview shows it').toBeGreaterThan(0);
  expect(state.builderMounted, 'the write-up builder is scoped to the open card').toBe(true);
  expect(errors).toEqual([]);
});
