// What the full-text index reads in a page's Blocks: collectSectionTargets with
// collectText (js/utility/character_tabs.js), the walk scripts/fetch-search-index.js
// runs over every page. It reads what Find and Replace reads (one list of fields
// that are not text, window.NOT_TEXT_FIELDS), inside Section Boxes too, and each
// character state's text, without adding a single search entry or link. Frozen
// data, never a live row. Node only.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

function vocab() {
  const w = {};
  new Function('window', fs.readFileSync(path.join(__dirname, '..', 'js', 'utility', 'character_tabs.js'), 'utf8'))(w);
  return w;
}
const shape = (targets) => targets.map(t => [t.id, t.tab, (t.children || []).map(c => c.id)]);
const textOf = (targets) => targets.flatMap(t => [t.title, ...(t.text || []),
  ...(t.children || []).flatMap(c => [c.title, ...(c.text || [])])]).join(' | ');

const CHARACTER = {
  overview: [
    { type: 'paragraph', content: 'Base words' },
    { type: 'sectionedbox', title: 'A box', intro: [{ type: 'paragraph', content: 'Intro words' }],
      sections: [{ title: 'Tab one', content: [{ type: 'heading', content: 'Inner heading' }, { type: 'paragraph', content: ['Panel words'] }] }] },
    { type: 'theorybox', title: 'Card own title', oneliner: 'Card own oneliner', multiSections: true,
      sections: [{ label: 'Short label', title: 'Card title', practicality: 'Practical words', damage: '19/23', video: '/medias/videos/clip.webm', content: [] }] },
    { type: 'theorybox', title: 'Single card', oneliner: 'Single words', multiSections: false,
      sections: [{ title: 'Leftover section', oneliner: 'Leftover words', content: [] }] },
    { type: 'image', src: '/medias/images/thing.webp', alt: 'Alt words', caption: 'Caption words', author: 'Some Author', folder: 'My folder' },
  ],
  modeData: { ultimate: { overview: [{ type: 'heading', content: 'State heading' }, { type: 'paragraph', content: 'State words' }] } },
};
const FRAME = { modes: [{ id: 'ultimate', label: 'Ultimate' }] };

test('search reads text in fields, Section Boxes and states, and nothing that is not text', () => {
  const v = vocab();
  const text = textOf(v.collectSectionTargets(CHARACTER, FRAME, { collectText: true }));
  for (const words of ['Base words', 'Intro words', 'Inner heading', 'Panel words', 'Tab one', 'Short label', 'Practical words', '19/23',
    'Alt words', 'Caption words', 'State heading', 'State words']) {
    expect(text, `search reads "${words}"`).toContain(words);
  }
  // Addresses, credits and editor-only names are not text; a multi-section card's own
  // fields and a single card's leftover sections are never drawn.
  for (const words of ['/medias/videos/clip.webm', '/medias/images/thing.webp', 'Some Author', 'My folder', 'Card own oneliner', 'Leftover words']) {
    expect(text, `search leaves out "${words}"`).not.toContain(words);
  }
});

test('reading more text adds no search entry and no link', () => {
  const v = vocab();
  const withText = v.collectSectionTargets(CHARACTER, FRAME, { collectText: true });
  expect(shape(withText)).toEqual(shape(v.collectSectionTargets(CHARACTER, FRAME)));
  // A state's headings are found in the text, never as entries of their own.
  const base = { ...CHARACTER };
  delete base.modeData;
  expect(shape(withText)).toEqual(shape(v.collectSectionTargets(base, FRAME)));
});

test('the people on a system page are searchable, and their links and pictures are not', () => {
  const v = vocab();
  const desc = { tabs: [{ tabId: 'people', tabLabel: 'People', sections: [{ sectionTitle: 'Team', blocks: [
    { type: 'collaborator', kind: 'card', name: 'Ana Person', role: 'Lead tester', description: 'Tested every frame',
      avatar: '/medias/images/ana.webp', badge: 'badge-general', links: [{ name: 'Channel', url: 'https://example.com/ana' }] },
  ] }] }] };
  const text = textOf(v.collectSectionTargets(desc, {}, { collectText: true }));
  for (const words of ['Ana Person', 'Lead tester', 'Tested every frame', 'Channel']) expect(text).toContain(words);
  for (const words of ['/medias/images/ana.webp', 'badge-general', 'https://example.com/ana']) expect(text).not.toContain(words);
});

test('an Audio Block\'s caption is searchable, and its file, waveform and length are not, nor a picture\'s sound', () => {
  const v = vocab();
  const desc = { overview: [
    { type: 'audio', src: '/medias/sounds/clip.mp3', caption: 'Boom words', align: 'center', width: '75%', peaks: [12, 99], duration: 29.4 },
    { type: 'image', src: '/medias/images/thing.webp', alt: 'Alt words', caption: '', sound: '/medias/sounds/ding.mp3' },
  ] };
  const text = textOf(v.collectSectionTargets(desc, {}, { collectText: true }));
  expect(text).toContain('Boom words');
  for (const words of ['clip.mp3', 'ding.mp3', '12', '99', '29.4']) expect(text).not.toContain(words);
});
