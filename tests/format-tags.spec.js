// The format tags are listed once, in window.FORMAT_TAGS (js/utility/character_tabs.js),
// and every part that knows a tag reads that list: the renderer (format_tags.js), the
// stripper behind anchors and search, the writing checks, the keybind badges and the
// editor's toolbar. A tag added to the list without its drawing, or with no way in
// from the toolbar, fails here, and so does a part that keeps a list of its own.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');

function loadTable() {
  const w = {};
  new Function('window', read('js/utility/character_tabs.js'))(w);
  return w;
}

// A value for each tag that takes one. A new tag that takes a value needs one here.
const VALUES = { color: '#f4cc43', multicolor: '#f4cc43,#22d3ee', url: '#overview', icon: 'ui/edit' };

// Every tag as typed, in lower case and in capitals ([B] is [b]), and [noauto=all]
// beside [noauto].
function examples(tags) {
  const out = [];
  Object.entries(tags).forEach(([name, tag]) => {
    if (tag.value === 'required' && !(name in VALUES)) throw new Error(`[${name}=] takes a value: add one to VALUES`);
    const opens = tag.value === 'required' ? [`[${name}=${VALUES[name]}]`]
      : tag.value === 'all' ? [`[${name}]`, `[${name}=all]`] : [`[${name}]`];
    opens.forEach(open => {
      const typed = tag.alone ? open : `${open}word[/${name}]`;
      const words = tag.alone ? '' : 'word';
      out.push({ name, typed, words }, { name, typed: typed.toUpperCase(), words: words.toUpperCase() });
    });
  });
  return out;
}

test('the stripper takes every tag out, in any case', () => {
  const w = loadTable();
  const wrong = examples(w.FORMAT_TAGS)
    .filter(e => w.stripStyleShortcodes(e.typed) !== e.words)
    .map(e => `${e.typed} -> ${w.stripStyleShortcodes(e.typed)}`);
  expect(wrong).toEqual([]);
  // Brackets that are not tags stay: a keybind, a count.
  expect(w.stripStyleShortcodes('[M1] then [x3]')).toBe('[M1] then [x3]');
});

test('the toolbar offers every tag, and only tags', () => {
  const tags = Object.keys(loadTable().FORMAT_TAGS).sort();
  const blocks = read('js/editor/blocks/editor-blocks.js');
  const toolbar = read('js/editor/blocks/editor-format-toolbar.js');
  // A button that wraps the selection, the colour and link popups, and the icon picker.
  const offered = new Set([
    ...[...blocks.matchAll(/data-tag="(\w+)"/g)].map(m => m[1]),
    ...[...toolbar.matchAll(/applyFormat\('(\w+)'/g)].map(m => m[1]),
    ...[...toolbar.matchAll(/insertTag\(`\[(\w+)=/g)].map(m => m[1]),
  ]);
  expect([...offered].sort()).toEqual(tags);
});

// A paragraph and a table cell turn [M1] in capitals into a keybind badge before the
// tags draw. A tag's name is a tag in any case, so [B]...[/B] is bold there too, and
// a key with a tag's name is written [kbd]B[/kbd].
test('a tag in capitals is a tag in paragraphs and tables, and a keybind stays a keybind', async ({ page }) => {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto('/characters/Boomcat/index.html', { waitUntil: 'networkidle' });
  const result = await page.evaluate(() => {
    // [COLOR] opens nothing without a value, in any case, so it stays a key.
    const TEXT = '[B]bold[/B] [I]lean[/I] [S]gone[/S] [U]under[/U] [CODE]x[/CODE] [M1] [2+R] [COLOR] [I]';
    const host = document.createElement('div');
    document.querySelector('main').appendChild(host);
    host.innerHTML = window.generateHTMLForBlocks([
      { type: 'paragraph', content: TEXT },
      { type: 'table', headers: ['Notes'], rows: [[TEXT]] },
    ]);
    window.applyInternalStyling();
    const read = (el) => ({
      bold: [...el.querySelectorAll('strong.sc-b')].map(n => n.textContent),
      italic: [...el.querySelectorAll('em.sc-i')].map(n => n.textContent),
      struck: [...el.querySelectorAll('.sc-s')].map(n => n.textContent),
      underlined: [...el.querySelectorAll('.sc-u')].map(n => n.textContent),
      code: [...el.querySelectorAll('code.sc-code')].map(n => n.textContent),
      keys: [...el.querySelectorAll('kbd.keybind-badge')].map(n => n.textContent),
      text: el.textContent,
    });
    const out = { paragraph: read(host.querySelector('p')), cell: read(host.querySelector('td')) };
    host.remove();
    return out;
  });
  for (const where of ['paragraph', 'cell']) {
    const r = result[where];
    expect(r.bold, `${where}: [B] is bold`).toEqual(['bold']);
    expect(r.italic, `${where}: [I] is italic`).toEqual(['lean']);
    expect(r.struck, `${where}: [S] strikes through`).toEqual(['gone']);
    expect(r.underlined, `${where}: [U] underlines`).toEqual(['under']);
    expect(r.code, `${where}: [CODE] is code`).toEqual(['x']);
    expect(r.keys, `${where}: keybinds are still badges`).toEqual(['M1', '2+R', 'COLOR']);
    // An unclosed tag prints as typed, as it does in lower case.
    expect(r.text.trim().endsWith('[I]'), `${where}: a lone [I] is text`).toBe(true);
  }
  expect(errors).toEqual([]);
});

// A callout's title and text and a Frame Track phase's label show in the site's
// tooltip. Typed tags draw there as on the page; the automatic colours (character
// names, timings) stay on the page, so [noauto] only unwraps.
test('typed tags draw in a callout\'s tooltip and a phase\'s, and automatic colours stay out', async ({ page }) => {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto('/characters/Boomcat/index.html', { waitUntil: 'networkidle' });
  await page.evaluate(() => {
    const host = document.createElement('div');
    host.id = 'tip-host';
    host.style.cssText = 'position: fixed; top: 300px; left: 300px; z-index: 50;';
    document.querySelector('main').appendChild(host);
    populateTextSection('tip-host', '', [{
      type: 'callout', intent: 'info', title: '[b]Watch[/b] out',
      content: '[color=#f4cc43]Hot[/color] Gojo at 5f [noauto]Gojo[/noauto] [I]lean[/I]',
    }]);
    const phase = window.createPhase({ duration: 10, label: '[i]Startup[/i] Gojo 5f [noauto]x[/noauto]' }, 10);
    phase.id = 'tip-phase';
    phase.style.cssText += 'position: fixed; top: 500px; left: 300px; width: 200px; height: 30px; z-index: 50;';
    document.body.appendChild(phase);
  });
  const read = () => page.evaluate(() => {
    const t = document.getElementById('wiki-frame-tooltip');
    const all = (sel) => [...t.querySelectorAll(sel)].map(n => n.textContent);
    return {
      text: t.textContent, bold: all('strong.sc-b'), italic: all('em.sc-i'), colored: all('.sc-color'),
      automatic: t.querySelectorAll('.sc-auto, .sc-char, .sc-timing').length,
    };
  });

  await page.locator('#tip-host .inline-callout-btn').hover();
  await expect(page.locator('#wiki-frame-tooltip')).toBeVisible();
  const callout = await read();
  expect(callout.bold, 'the title\'s [b]').toEqual(['Watch']);
  expect(callout.colored, 'the text\'s [color=]').toEqual(['Hot']);
  expect(callout.italic, 'a tag in capitals').toEqual(['lean']);
  expect(callout.text, 'no tag is left as typed').not.toContain('[');
  expect(callout.text).toContain('Gojo at 5f Gojo');
  expect(callout.automatic, 'no automatic colour in a tooltip').toBe(0);

  await page.mouse.move(5, 5);
  await expect(page.locator('#wiki-frame-tooltip')).toBeHidden();
  // A tap and keyboard focus show the same drawn tooltip.
  await page.locator('#tip-host .inline-callout-btn').dispatchEvent('touchend');
  await expect(page.locator('#wiki-frame-tooltip')).toBeVisible();
  expect((await read()).bold, 'on a tap').toEqual(['Watch']);
  await page.evaluate(() => window.hideTooltip());
  await page.keyboard.press('Shift');
  await page.locator('#tip-host .inline-callout-btn').focus();
  await expect(page.locator('#wiki-frame-tooltip')).toBeVisible();
  expect((await read()).bold, 'on keyboard focus').toEqual(['Watch']);
  await page.evaluate(() => { document.activeElement.blur(); window.hideTooltip(); });

  await page.locator('#tip-phase').hover();
  await expect(page.locator('#wiki-frame-tooltip')).toBeVisible();
  const phase = await read();
  expect(phase.italic, 'the label\'s [i]').toEqual(['Startup']);
  expect(phase.text, 'no tag is left as typed').not.toContain('[');
  expect(phase.automatic).toBe(0);
  expect(errors).toEqual([]);
});

// The tooltip's tags go through the page's gates: markup stays text, a script address
// and a bad colour are refused.
test('a hostile callout stays text in its tooltip', async ({ page }) => {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto('/characters/Boomcat/index.html', { waitUntil: 'networkidle' });
  await page.evaluate(() => {
    const host = document.createElement('div');
    host.id = 'tip-host';
    host.style.cssText = 'position: fixed; top: 300px; left: 300px; z-index: 50;';
    document.querySelector('main').appendChild(host);
    populateTextSection('tip-host', '', [{
      type: 'callout', intent: 'danger', title: '<img src=x onerror="window.__pwn=1">[b]T[/b]',
      content: '[url=javascript:window.__pwn=1]link[/url] [color=red;background:url(x)]paint[/color] [url=" onmouseover="window.__pwn=1]q[/url]',
    }]);
  });
  await page.locator('#tip-host .inline-callout-btn').hover();
  const tip = page.locator('#wiki-frame-tooltip');
  await expect(tip).toBeVisible();
  const out = await tip.evaluate(t => ({
    imgs: t.querySelectorAll('img').length,
    links: [...t.querySelectorAll('a')].map(a => a.getAttribute('href')),
    styled: t.querySelectorAll('.sc-color').length,
    handlers: [...t.querySelectorAll('*')].flatMap(el => el.getAttributeNames().filter(n => n.startsWith('on'))),
    text: t.textContent,
  }));
  expect(out.imgs).toBe(0);
  expect(out.text, 'the markup shows as typed').toContain('<img src=x');
  expect(out.links.filter(h => /^javascript:/i.test(h || '')), 'no script address').toEqual([]);
  expect(out.styled, 'a colour that is not one is dropped').toBe(0);
  expect(out.handlers).toEqual([]);
  expect(await page.evaluate(() => !!window.__pwn)).toBe(false);
  expect(errors).toEqual([]);
});

// bindTooltip (site_media.js, on every page) draws the tags with format_tags.js, which
// only pages that draw Blocks load.
test('every kind of page with a script that binds a tooltip loads format_tags.js', () => {
  const { PAGE_SCRIPTS } = require('../scripts/page-scripts.js');
  const files = [];
  const walk = (dir) => fs.readdirSync(path.join(ROOT, 'js', dir), { withFileTypes: true }).forEach(d => {
    const rel = dir ? `${dir}/${d.name}` : d.name;
    if (d.isDirectory()) { if (d.name !== 'vendor') walk(rel); } else if (d.name.endsWith('.js')) files.push(rel);
  });
  walk('');
  const callers = files.filter(f => f !== 'utility/site_media.js' && read(`js/${f}`).includes('bindTooltip('));
  expect(callers.length, 'the callers are found').toBeGreaterThan(0);
  const missing = Object.entries(PAGE_SCRIPTS).filter(([, list]) => {
    const srcs = list.map(e => (typeof e === 'string' ? e : e.src)).filter(Boolean);
    return srcs.some(s => callers.includes(s)) && !srcs.includes('pages/core/format_tags.js');
  }).map(([kind]) => kind);
  expect(missing).toEqual([]);
});

test('every tag draws on the page and in a tooltip, and the writing checks know it', async ({ page }) => {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto('/characters/Boomcat/index.html', { waitUntil: 'networkidle' });
  // The writing checks live on the editor's pages; their file has no other needs.
  await page.addScriptTag({ path: path.join(ROOT, 'js/editor/tools/editor-writing-checks.js') });

  const result = await page.evaluate((list) => {
    const host = document.createElement('div');
    document.querySelector('main').appendChild(host);
    const out = list.map(e => {
      const p = document.createElement('p');
      p.className = 'wiki-text';
      p.textContent = e.typed;
      host.appendChild(p);
      window.applyInternalStyling();
      const tip = document.createElement('div');
      tip.innerHTML = window.formatTagsHTML(window.escapeHtml(e.typed));
      return {
        typed: e.typed,
        words: e.words,
        page: { html: p.innerHTML, text: p.textContent },
        tooltip: { html: tip.innerHTML, text: tip.textContent },
        issues: window.writingIssues(e.typed).map(i => i.text),
      };
    });
    host.remove();
    return {
      // eslint-disable-next-line no-undef
      drawn: Object.keys(FORMAT_TAG_HTML),
      listed: Object.keys(window.FORMAT_TAGS),
      out,
    };
  }, examples(loadTable().FORMAT_TAGS));

  expect(result.drawn, 'each listed tag has its drawing in format_tags.js, in the same order').toEqual(result.listed);
  const notDrawn = result.out.filter(o => o.page.html.includes('[') || o.page.text !== o.words).map(o => `${o.typed} -> ${o.page.html}`);
  expect(notDrawn, 'every tag draws on the page').toEqual([]);
  const notInTip = result.out.filter(o => o.tooltip.html.includes('[') || o.tooltip.text !== o.words).map(o => `${o.typed} -> ${o.tooltip.html}`);
  expect(notInTip, 'every tag draws in a tooltip').toEqual([]);
  const flagged = result.out.filter(o => o.issues.length).map(o => `${o.typed}: ${o.issues.join(' ')}`);
  expect(flagged, 'the writing checks call no tag a mistake').toEqual([]);
  expect(errors).toEqual([]);
});
