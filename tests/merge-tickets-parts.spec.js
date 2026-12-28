// MERGE TICKETS builds its choices from each submission's own parts (submissionEdits), so
// every part the delta engine applies can be merged. Its own list of what to compare missed
// the Read First and Technical Overview intros, list orders and a gallery's items, and a
// merged ticket dropped those parts without a word. It merges one submission too, which
// stays its author's, and says a whole-page submission cannot be merged.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const para = (text) => [{ type: 'paragraph', content: text }];

// MERGE TICKETS on overseer.html signed out, whose access-denied screen has replaced the
// page: the box is put back bare. picks maps a card's title to 'live' or the author whose
// version to keep; a card not named keeps its default, the newest.
async function merge(page, { live, tickets, picks = {}, removalFails = false }) {
  await page.goto('/overseer.html', { waitUntil: 'networkidle' });
  return page.evaluate(async ({ live, tickets, picks, removalFails }) => {
    // The script tag is markup and does not run: loadSiteFile reads the site's address
    // from it to load the words the box uses.
    document.body.innerHTML = `
      <dialog id="compiler-modal-overlay">
        <h3>MERGE COMPILER: <span id="compiler-char-name"></span></h3>
        <div id="compiler-modal-body"></div>
        <button id="btn-compiler-confirm"></button>
      </dialog>
      <script src="js/utility/site_utils.js"></script>`;
    const out = { update: null, updateId: null, deletedIds: null, alerts: [], toasts: [] };
    window.supabaseClient = {
      from(table) {
        if (table === 'page_data') {
          return { select() { return this; }, eq() { return this; }, single: async () => ({ data: live, error: null }) };
        }
        return {
          update(payload) { out.update = payload; return this; },
          delete() { return this; },
          eq(_col, id) { out.updateId = id; return Promise.resolve({ error: null }); },
          in(_col, ids) { out.deletedIds = ids; return Promise.resolve({ error: removalFails ? { message: 'offline' } : null }); },
        };
      },
    };
    window.adminConfirm = async () => true;
    window.adminAlert = (m) => out.alerts.push(m);
    window.showToast = (m) => out.toasts.push(m);
    window.currentUserId = 'staff-user';
    window.resetPreviewState = () => {};
    window.loadQueue = () => {};
    window.currentQueueData = tickets;

    await window.openMergeCompiler('the-page');
    const body = document.getElementById('compiler-modal-body');
    out.notes = [...body.querySelectorAll(':scope > .compiler-clash-words')].map(p => p.textContent);
    out.empty = (body.querySelector('.compiler-empty-text') || {}).textContent || '';
    out.cards = [...body.querySelectorAll('.compiler-conflict-card')].map(card => {
      const title = card.querySelector('.compiler-conflict-title').textContent;
      const select = card.querySelector('select');
      const want = picks[title];
      if (want === 'live') select.value = 'live';
      else if (want) select.value = [...select.options].find(o => o.textContent.startsWith(`[MERGE] By ${want} (`)).value;
      return {
        title,
        versions: [...card.querySelectorAll('.compiler-clash-words')].map(p => p.textContent),
        picked: select.options[select.selectedIndex].textContent,
      };
    });
    const confirm = document.getElementById('btn-compiler-confirm');
    if (typeof confirm.onclick === 'function') await confirm.onclick();
    return out;
  }, { live, tickets, picks, removalFails });
}

const ticket = (id, author, created, deltas, extra = {}) => ({
  id, page_id: 'the-page', author_id: `user-${author}`, author_name: author, created_at: created,
  is_delta: true, target_scope: 'multi', target_key: 'batch', delta_payload: deltas,
  qa_metadata: { changelog: `${author}'s changes.`, confidence: 'high', evidence: '' }, ...extra,
});

const approve = (page, desc, frame, deltas) => page.evaluate(({ desc, frame, deltas }) => {
  const res = window.applyDeltaToData(desc, frame, 'multi', 'batch', deltas);
  return { desc: res.newDesc, frame: res.newFrame };
}, { desc, frame, deltas });

// --- The parts the old list missed ---

const CHARACTER = {
  comboIntro: para('Live read first'),
  techIntro: para('Live overview'),
  matchups: ['A', 'B', 'C'].map(opponent => ({ opponent, tier: 'even', content: [] })),
};

test('a Read First, a Technical Overview and an order are choices, and the merge holds exactly the picks', async ({ page }) => {
  const alice = ticket('t-alice', 'Alice', '2026-12-20T00:00:00Z', [
    { scope: 'comboIntro', key: 'full', payload: para('Alice read first') },
    { scope: 'order', key: 'desc.matchups', payload: ['C', 'A', 'B'] },
  ]);
  const bob = ticket('t-bob', 'Bob', '2026-12-21T00:00:00Z', [
    { scope: 'comboIntro', key: 'full', payload: para('Bob read first') },
    { scope: 'techIntro', key: 'full', payload: para('Bob overview') },
  ]);
  const out = await merge(page, {
    live: { desc_data: CHARACTER, frame_data: {}, updated_at: '2026-12-22T00:00:00Z' },
    tickets: [alice, bob],
    picks: { 'Read First': 'Alice', 'Technical Overview': 'live' },
  });

  expect(out.alerts).toEqual([]);
  // The same part in two submissions is one choice, its versions each said, the newest
  // picked until the reviewer picks.
  expect(out.cards.map(c => c.title)).toEqual(['Read First', 'the order of Matchups', 'Technical Overview']);
  const readFirst = out.cards[0];
  expect(readFirst.versions).toHaveLength(2);
  expect(readFirst.versions[0]).toMatch(/^By Alice \(.+\): .+\.$/);
  expect(readFirst.versions[1]).toMatch(/^By Bob \(.+\): .+\.$/);
  expect(out.cards[1].versions).toEqual([expect.stringMatching(/^By Alice \(.+\): Order changed\.$/)]);
  expect(out.cards[1].picked).toMatch(/^\[MERGE\] By Alice/);

  // Only Alice's parts were kept: her ticket, still hers, holds them in her order.
  expect(out.update.delta_payload).toEqual(alice.delta_payload);
  expect(out.updateId).toBe('t-alice');
  expect(out.deletedIds).toBeNull();
  expect('author_id' in out.update).toBe(false);
  expect('author_name' in out.update).toBe(false);
  expect(out.update.based_on).toBe('2026-12-22T00:00:00Z');
  expect(out.toasts).toEqual(['Successfully merged 1 ticket!']);

  const after = await approve(page, CHARACTER, {}, out.update.delta_payload);
  expect(after.desc.comboIntro).toEqual(para('Alice read first'));
  expect(after.desc.techIntro).toEqual(para('Live overview'));
  expect(after.desc.matchups.map(m => m.opponent)).toEqual(['C', 'A', 'B']);
});

test('a gallery item and its intro merge from two people, as a Staff Merge', async ({ page }) => {
  const gallery = { intro: para('Live intro'), items: [{ name: 'Gojo', image: 'gojo.webp' }] };
  const alice = ticket('t-alice', 'Alice', '2026-12-20T00:00:00Z', [
    { scope: 'intro', key: 'full', payload: para('Alice intro') },
    { scope: 'gallery_item', key: 'Sukuna', payload: { name: 'Sukuna', image: 'alice.webp' } },
  ]);
  const bob = ticket('t-bob', 'Bob', '2026-12-21T00:00:00Z', [
    { scope: 'gallery_item', key: 'Gojo', payload: { name: 'Gojo', image: 'gojo-2.webp' } },
    { scope: 'gallery_item', key: 'Sukuna', payload: { name: 'Sukuna', image: 'bob.webp' } },
  ]);
  const out = await merge(page, { live: { desc_data: gallery, frame_data: {} }, tickets: [alice, bob] });

  expect(out.cards.map(c => c.title)).toHaveLength(3);
  // Oldest submission first, each in the order it sent its parts, whatever order the
  // choices are shown in.
  expect(out.update.delta_payload).toEqual([alice.delta_payload[0], bob.delta_payload[0], bob.delta_payload[1]]);
  expect(out.update.author_name).toBe('Staff Merge (Credits: Alice, Bob)');
  expect(out.update.author_id).toBe('staff-user');
  expect(out.updateId).toBe('t-bob');
  expect(out.deletedIds).toEqual(['t-alice']);
  expect(out.toasts).toEqual(['Successfully merged 2 tickets!']);

  const after = await approve(page, gallery, {}, out.update.delta_payload);
  expect(after.desc.intro).toEqual(para('Alice intro'));
  expect(after.desc.items).toEqual([{ name: 'Gojo', image: 'gojo-2.webp' }, { name: 'Sukuna', image: 'bob.webp' }]);
});

test('a merged ticket whose merged-in tickets cannot be removed says so', async ({ page }) => {
  const live = { overview: ['Live'] };
  const out = await merge(page, {
    live: { desc_data: live, frame_data: {} },
    tickets: [
      ticket('t-a', 'Alice', '2026-12-20T00:00:00Z', [{ scope: 'overview', key: 'full', payload: ['Alice'] }]),
      ticket('t-b', 'Bob', '2026-12-21T00:00:00Z', [{ scope: 'strategy', key: 'full', payload: ['Bob'] }]),
    ],
    removalFails: true,
  });
  expect(out.deletedIds).toEqual(['t-a']);
  expect(out.alerts).toEqual(['The merged ticket was saved, but the tickets merged into it are still in the queue: offline']);
});

// --- One submission ---

test('one stale submission keeps only the parts picked, and stays its author\'s', async ({ page }) => {
  const live = { overview: ['Written since'], matchups: [{ opponent: 'A', tier: 'even', content: [] }] };
  const stale = ticket('t-carol', 'Carol', '2026-10-01T00:00:00Z', [
    { scope: 'overview', key: 'full', payload: ['Two months old'] },
    { scope: 'matchup', key: 'A', payload: { opponent: 'A', tier: 'winning', content: [] } },
  ], {
    based_on: '2026-10-01T00:00:00Z',
    qa_metadata: { changelog: 'The A matchup.', confidence: 'medium', evidence: 'clip', both_changed: [{ scope: 'overview', key: 'full' }] },
  });
  const out = await merge(page, {
    live: { desc_data: live, frame_data: {}, updated_at: '2026-12-27T00:00:00Z' },
    tickets: [stale],
    picks: { 'Character Overview': 'live' },
  });

  expect(out.cards.map(c => c.title)).toEqual(['Character Overview', 'Matchup "A"']);
  expect(out.update.delta_payload).toEqual([stale.delta_payload[1]]);
  expect(out.updateId).toBe('t-carol');
  expect('author_id' in out.update).toBe(false);
  expect('author_name' in out.update).toBe(false);
  // Its own notes, without the parts it was told about at Submit: picked against the live page now.
  expect(out.update.qa_metadata).toEqual({ changelog: 'The A matchup.', confidence: 'medium', evidence: 'clip' });
  expect(out.update.based_on).toBe('2026-12-27T00:00:00Z');
  expect(out.deletedIds).toBeNull();
});

// --- A whole page ---

test('a whole-page submission says it cannot be merged, and is left in the queue', async ({ page }) => {
  const live = { overview: ['Live'] };
  const wholePage = { id: 't-dan', page_id: 'the-page', author_name: 'Dan', created_at: '2026-12-19T00:00:00Z',
    is_delta: false, desc_data: { overview: ['Dan rewrote everything'] }, frame_data: {} };
  const alone = await merge(page, { live: { desc_data: live, frame_data: {} }, tickets: [wholePage] });
  expect(alone.empty).toContain('No mergeable changes detected');
  expect(alone.notes).toEqual([expect.stringMatching(/^By Dan \(.+\): This is a whole-page submission, so it can't be merged\.$/)]);
  expect(alone.update).toBeNull();

  // The other kind of whole page: one part that is the whole of desc_data.
  const asOnePart = { ...wholePage, is_delta: true, target_scope: 'system_data', target_key: 'full', delta_payload: { overview: ['Dan again'] } };
  const eve = ticket('t-eve', 'Eve', '2026-12-20T00:00:00Z', [{ scope: 'overview', key: 'full', payload: ['Eve'] }]);
  const both = await merge(page, { live: { desc_data: live, frame_data: {} }, tickets: [asOnePart, eve] });
  expect(both.notes).toHaveLength(1);
  expect(both.cards.map(c => c.versions)).toEqual([[expect.stringMatching(/^By Eve /)]]);
  expect(both.updateId).toBe('t-eve');
  expect(both.deletedIds).toBeNull();
});

// --- No list of its own ---

test('MERGE TICKETS names no scope of its own', () => {
  // Every scope the delta engine reads, from the sources that state them (the engine's own
  // branches, and the keyed and fixed sections it looks up), so a new one is covered here
  // without a change to this test. 'multi' is the batch, not a part.
  const read = (file) => fs.readFileSync(path.join(__dirname, '..', 'js', 'utility', file), 'utf8');
  const scopes = new Set([
    ...[...read('submission_delta.js').matchAll(/scope === '([a-zA-Z_]+)'/g)].map(m => m[1]),
    ...[...read('character_tabs.js').matchAll(/scope: '([a-zA-Z_]+)'/g)].map(m => m[1]),
  ]);
  scopes.delete('multi');
  for (const scope of ['system_section', 'move', 'order', 'gallery_item', 'comboIntro', 'techIntro', 'matchup']) {
    expect(scopes, scope).toContain(scope);
  }

  const merge = fs.readFileSync(path.join(__dirname, '..', 'js', 'overseer', 'admin-merge-compiler.js'), 'utf8');
  const named = [...merge.matchAll(/['"`]([a-zA-Z_]+)['"`]/g)].map(m => m[1]).filter(s => scopes.has(s));
  expect(named).toEqual([]);
});
