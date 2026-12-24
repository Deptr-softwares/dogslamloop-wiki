// My Submissions' WHAT CHANGED: each part of a submission under its tab, in words beside
// the page as it is now. A closed submission only names its parts.
const { test, expect } = require('@playwright/test');

const para = content => ({ type: 'paragraph', content });
const card = title => ({ type: 'theorybox', title, sequence: ['M1'] });
const bar = (startup, recovery) => [{ type: 'single', phases: [
  { label: 'Startup', duration: startup, styleClass: 'bg-tick-start' }, { label: 'Whiff', duration: recovery, styleClass: 'bg-tick-recov' },
] }];

// The page as it is now.
const DESC = {
  overview: [para('A rushdown character.')],
  strategy: [para('Stay close.')],
  profile: { image: '', stats: [{ label: 'Difficulty', value: 'Easy' }], trivia: ['One.'] },
  matchups: [{ opponent: 'Switcher', tier: 'Unloseable', content: [para('Even.')] }, { opponent: 'Vessel', tier: 'Equal', content: [para('Text.')] }],
  comboGroups: [{ title: 'BNB', content: [para('Start here.'), card('One'), card('Two')] }],
  comboList: [{ starter: 'M1', rows: [{ combo: 'M1 M1' }, { combo: 'M1 1' }] }],
  moveStrategies: { ratio: [para('Hits hard.')] },
  pageBadges: { completeness: 'developing' },
  clipInputs: { 'medias/clip one.webm': [['M1', 0, 4]] },
  modeData: { awake: { overview: [para('Awakened.')] } },
};
const MOVE = { id: 'ratio', name: 'Ratio', input: '1', type: 'Skill', accolades: ['blockbreak'], bars: bar(8, 20), media: { src: '' },
  stats: [{ label: 'On Block', value: '-4' }, { label: 'Damage', value: '[b]11[/b]' }, { label: 'Cooldown', value: '5' }] };
const FRAME = { m1s: [], skills: [MOVE], specials: [], modes: [{ id: 'base', label: 'Base Kit' }, { id: 'awake', label: 'Awakening' }], modeData: { awake: { skills: [MOVE] } } };

const multi = (edits, over = {}) => ({
  id: 'r1', page_id: 'salaryman', author_id: 'me', status: 'pending', is_delta: true, target_scope: 'multi', target_key: `${edits.length} changes`,
  delta_payload: edits, created_at: '2026-12-01T00:00:00Z', qa_metadata: {}, ...over,
});

// The page's own list, drawn from these submissions, with the live page as the table has it.
async function open(page, revisions, { live = { desc_data: DESC, frame_data: FRAME }, failFirst = false } = {}) {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(() => localStorage.setItem('umami.disabled', '1'));
  await page.goto('/submissions.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#submissions-login-btn')).toBeVisible({ timeout: 30000 });
  await page.evaluate(async ({ revisions, live, failFirst }) => {
    window.__reads = [];
    window.supabaseClient = {
      from: table => ({
        select() { return this; },
        eq(column, value) { this.asked = value; return this; },
        order: async () => ({ data: revisions, error: null }),
        async maybeSingle() {
          window.__reads.push([table, this.asked]);
          return failFirst && window.__reads.length === 1 ? { data: null, error: { message: 'timed out' } } : { data: live, error: null };
        },
      }),
    };
    await window.loadSubmissions();
  }, { revisions, live, failFirst });
  return errors;
}

// { 'Skills': { 'Ratio': 'Startup 8 to 10 frames. ...' } } as the list reads.
const said = (page, card = 0) => page.locator('.submission-card').nth(card).locator('.submission-changes-list').evaluate((list) => {
  const out = {};
  list.querySelectorAll('h4').forEach((h) => {
    out[h.textContent] = Object.fromEntries([...h.nextElementSibling.querySelectorAll('dt, li')]
      .map(part => [part.textContent, part.tagName === 'DT' ? part.nextElementSibling.textContent : null]));
  });
  return out;
});

async function openChanges(page, card = 0) {
  const btn = page.locator('.submission-card').nth(card).getByRole('button', { name: /WHAT CHANGED/ });
  await btn.click();
  await expect(page.locator('.submission-card').nth(card).locator('.submission-changes-list h4').first()).toBeVisible();
}

test('a waiting submission says what changes in each part, under the tab it is on', async ({ page }) => {
  const errors = await open(page, [multi([
    { scope: 'move', key: 'skills::ratio', payload: {
      frame_data: { ...MOVE, accolades: ['blockbreak', 'hit-ragdoll'], bars: bar(10, 20), stats: [{ label: 'On Block', value: '-2' }, { label: 'Damage', value: '[b]11[/b]' }, { label: 'Range', value: '14' }] },
      desc_data: [para('Hits harder.')],
    } },
    { scope: 'move', key: 'skills::overtime', payload: { frame_data: { ...MOVE, id: 'overtime', name: 'Overtime' }, desc_data: [] } },
    { scope: 'matchup', key: 'Switcher', payload: { opponent: 'Switcher', tier: 'Disadvantage', content: [para('Hard.')] } },
    { scope: 'matchup', key: 'Vessel', payload: null },
    { scope: 'comboGroup', key: 'BNB', payload: { title: 'BNB', content: [para('Start here.'), card('One'), card('Three'), card('Four')] } },
    { scope: 'comboTable', key: 'M1', payload: { starter: 'M1', rows: [{ combo: 'M1 M1' }] } },
    { scope: 'pageBadges', key: 'full', payload: { completeness: 'mostly' } },
    { scope: 'order', key: 'desc.matchups', payload: ['Switcher'] },
    { scope: 'overview', key: 'full', payload: DESC.overview },
    { scope: 'profile', key: 'full', payload: { ...DESC.profile, image: 'https://x.test/a.webp', trivia: ['One.', 'Two.'], stats: [{ label: 'Difficulty', value: 'Hard' }] } },
    { scope: 'clipInputs', key: 'medias/clip one.webm', payload: [['M1', 0, 4], ['Q', 9, 12]] },
    { scope: 'mode', key: 'awake::move::skills::ratio', payload: { frame_data: { ...MOVE, input: '2' }, desc_data: [] } },
  ])]);
  await expect(page.locator('.submission-changes-list')).toBeHidden();
  const btn = page.getByRole('button', { name: 'WHAT CHANGED (12)' });
  await expect(btn).toHaveAttribute('aria-expanded', 'false');
  await openChanges(page);
  expect(await said(page)).toEqual({
    'Skills': {
      'Ratio': 'Accolades added: Hit Ragdoll. Startup 8 to 10 frames. Stats added: Range. Stats removed: Cooldown. On Block -4 to -2. Notes changed.',
      'Overtime': 'Added.',
    },
    'Matchups': { 'Switcher': 'Tier Dominating to Disadvantage. Text changed.', 'Vessel': 'Removed.', 'Matchups order': 'Order changed.' },
    'Combos': { 'BNB': '1 Combo Card added, 1 changed.', 'Combo List: M1': '1 combo removed.' },
    'Page': { 'Page Badges': 'Completeness Developing to Mostly Complete.' },
    'Overview & Strategy': {
      'Character Overview': 'The page already says this.',
      'Profile Card': 'Picture added. Difficulty Easy to Hard. Trivia added: Two.',
    },
    'Videos': { 'Inputs of clip one.webm': '1 input added.' },
    'Skills, Awakening': { 'Ratio': 'Input 1 to 2.' },
  });

  // The same button puts it away, and opening it again asks for nothing more.
  const hide = page.getByRole('button', { name: 'HIDE CHANGES' });
  await expect(hide).toHaveAttribute('aria-expanded', 'true');
  await hide.click();
  await expect(page.locator('.submission-changes-list')).toBeHidden();
  await openChanges(page);
  expect(await page.evaluate(() => window.__reads)).toEqual([['page_data', 'salaryman']]);
  expect(errors).toEqual([]);
});

test('a Skill Card edit that sends one half says only what changed in that half', async ({ page }) => {
  await open(page, [multi([
    // The base kit's card has notes, which this edit leaves as they are.
    { scope: 'move', key: 'skills::ratio', payload: { frame_data: { ...MOVE, bars: bar(10, 20) } } },
    { scope: 'mode', key: 'awake::move::skills::ratio', payload: { desc_data: [para('Hits harder.')] } },
  ])]);
  await openChanges(page);
  expect(await said(page)).toEqual({
    'Skills': { 'Ratio': 'Startup 8 to 10 frames.' },
    'Skills, Awakening': { 'Ratio': 'Notes added.' },
  });
});

test('a system page names its tabs and sections, and tells an order from a new name', async ({ page }) => {
  const live = { frame_data: {}, desc_data: { tabs: [
    { tabId: 'basics', tabLabel: 'The Basics', sections: [{ sectionTitle: 'How to read', layout: 'full', blocks: [para('Read.')] }, { sectionTitle: 'Sources', blocks: [] }] },
    { tabId: 'media', tabLabel: 'Media', sections: [] },
  ] } };
  await open(page, [multi([
    { scope: 'system_section', key: 'basics::how-to-read', payload: { sectionTitle: 'How to read', layout: 'half', blocks: [para('Read.'), { type: 'image', src: 'a.webp' }] } },
    { scope: 'system_section', key: 'basics::new-part', payload: { sectionTitle: 'New Part', blocks: [para('New.')] } },
    { scope: 'system_tab', key: 'media', payload: { tabId: 'media', tabLabel: 'Media & Clips', order: [] } },
    { scope: 'system_tab', key: 'basics', payload: { tabId: 'basics', tabLabel: 'The Basics', order: ['sources', 'how-to-read'] } },
    { scope: 'system_tab_order', key: 'full', payload: ['media', 'basics'] },
  ])], { live });
  await openChanges(page);
  expect(await said(page)).toEqual({
    'The Basics': { 'How to read': 'Layout full to half. 1 Image added.', 'New Part': 'Added.', 'Tab settings': 'Sections added, removed or moved.' },
    'Media & Clips': { 'Tab settings': 'Tab name Media to Media & Clips.' },
    'Page': { 'Order of the tabs': 'Order changed.' },
  });
});

test('a closed submission names its parts and compares nothing; only an approved one leads to History', async ({ page }) => {
  const edits = [{ scope: 'move', key: 'skills::ratio', payload: { frame_data: { ...MOVE, input: '9' }, desc_data: [] } }, { scope: 'strategy', key: 'full', payload: [] }];
  await open(page, [
    multi(edits, { id: 'a', status: 'approved' }), multi(edits, { id: 'b', status: 'rejected' }),
    multi(edits, { id: 'c', status: 'withdrawn' }), multi([], { id: 'd', status: 'approved', is_delta: false, target_scope: null, target_key: null, delta_payload: null }),
  ]);
  for (const card of [0, 1, 2]) {
    await openChanges(page, card);
    expect(await said(page, card)).toEqual({ 'Skills': { 'Ratio': null }, 'Overview & Strategy': { 'General Strategy': null } });
  }
  const history = page.locator('.submission-changes-history');
  await expect(history).toHaveCount(1);
  await expect(page.locator('.submission-card').first().locator('.submission-changes-history')).toHaveAttribute('href', 'history.html?page=salaryman');
  // A whole page sent in one piece has no parts to list.
  await expect(page.locator('.submission-card').nth(3).getByRole('button')).toHaveCount(0);
});

test('when the page cannot be read the parts are still named, and opening it again retries', async ({ page }) => {
  await open(page, [multi([{ scope: 'strategy', key: 'full', payload: [para('Keep away.')] }])], { failFirst: true });
  await openChanges(page);
  expect(await said(page)).toEqual({ 'Overview & Strategy': { 'General Strategy': null } });
  await expect(page.locator('.submission-changes-list')).toContainText('Could not read the page to compare with: timed out.');
  await page.getByRole('button', { name: 'HIDE CHANGES' }).click();
  await openChanges(page);
  await expect(page.locator('.submission-changes-list dd')).toHaveText('Text changed.');
});

test('what an editor wrote is shown as text, never as markup', async ({ page }) => {
  const bad = '<img src=x onerror=window.pwned=1>';
  await open(page, [multi([
    { scope: 'move', key: 'skills::ratio', payload: { frame_data: { ...MOVE, name: bad, stats: [{ label: bad, value: bad }] }, desc_data: [] } },
    { scope: 'extra', key: bad, payload: { title: bad, content: [] } },
  ])]);
  await openChanges(page);
  await expect(page.locator('.submission-changes-list')).toContainText(bad);
  await expect(page.locator('.submission-changes-list img')).toHaveCount(0);
  expect(await page.evaluate(() => window.pwned)).toBeUndefined();
});

test('on a phone each part stands above its words, inside the card', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await open(page, [multi([{ scope: 'strategy', key: 'full', payload: [para('Keep away.')] }])]);
  await openChanges(page);
  // Both in one look: the page can still be settling between two.
  const { name, words } = await page.locator('.submission-changes-list').evaluate(list => ({
    name: list.querySelector('dt').getBoundingClientRect().bottom, words: list.querySelector('dd').getBoundingClientRect().top,
  }));
  expect(words).toBeGreaterThanOrEqual(name);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});
