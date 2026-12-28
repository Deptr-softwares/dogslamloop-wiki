// A new page's first submissions, and two Skill Card edits made from one copy.
//
// THE NEW-PAGE BUG (found 2026-12-24 on the Items page). A system page with no tabs
// opens in the editor on a made-up tab, and the editor kept that tab as its copy of
// the cloud, so a submission never asked for the tab to be made. Approval dropped
// every section whose tab was missing (a console error only the reviewer could
// see) and saved the page empty. MERGE TICKETS dropped tab deltas altogether, so a
// merged ticket on a new page could never land at all: Items' carried 25 sections
// and no tab.
//
// THE LOST-EDITS BUG (reported by the owner, 2026-12-21). A Skill Card delta always
// carried both halves, the card and its strategies. One person added icons to a
// card and was approved; another wrote strategies from a copy loaded before that,
// and approving them wrote the old card back over the icons.
const { test, expect } = require('@playwright/test');
const { shownTabButton } = require('./helpers/notebook');

const NEW_PAGE = 'brand-new-test-page';
const sec = (title, text) => ({ sectionTitle: title, layout: 'full', blocks: [{ type: 'paragraph', content: text || title }] });
const readTabs = (desc) => (desc.tabs || []).map(t => ({
  id: t.tabId, label: t.tabLabel, sections: (t.sections || []).map(s => s.sectionTitle),
}));

// Serves the page's row as Items had it: created, with nothing in it.
function serveEmptyPage(page, desc = {}) {
  return page.route('**/rest/v1/page_data*', route => {
    if (!route.request().url().includes(`page_id=eq.${NEW_PAGE}`)) return route.continue();
    return route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({ page_id: NEW_PAGE, page_type: 'system', desc_data: desc, frame_data: {} }),
    });
  });
}

function serveTicket(page, deltaPayload) {
  return page.route('**/rest/v1/pending_revisions*', route => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({
      id: 'ticket-1', page_id: NEW_PAGE, page_type: 'system', author_id: 'someone-else', author_name: 'Samantha',
      status: 'pending', is_delta: true, target_scope: 'multi', target_key: 'batch',
      delta_payload: deltaPayload, desc_data: {}, frame_data: null, qa_metadata: {},
    }),
  }));
}

async function openNotebook(page, query = '') {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(() => localStorage.removeItem('dsl_legacy_editor'));
  await page.goto(`/edit.html?char=${NEW_PAGE}&type=system${query}`, { waitUntil: 'domcontentloaded' });
  // The made-up section has no Blocks, so no Block cell to wait for.
  await page.waitForSelector('body.notebook-on #nb-tab-edit');
  await page.waitForFunction(() => !!window.currentEditorDescData && !!window.originalCloudDescData);
  return errors;
}

// MERGE TICKETS on the real compiler, every pick left at its default (the latest
// ticket's). Returns the cards it showed and the merged ticket's deltas.
async function compileMerge(page, live, tickets) {
  await page.goto('/overseer.html', { waitUntil: 'networkidle' });
  return page.evaluate(async ({ live, tickets }) => {
    // The RBAC gate empties the page for a visitor who is not signed in: only what
    // the compiler reads is put back.
    // The script tag is markup and does not run: loadSiteFile reads the site's address
    // from it to load the words the box uses.
    document.body.innerHTML = `
      <dialog id="compiler-modal-overlay">
        <h3>MERGE COMPILER: <span id="compiler-char-name"></span></h3>
        <div id="compiler-modal-body"></div>
        <button id="btn-compiler-confirm"></button>
      </dialog>
      <script src="js/utility/site_utils.js"></script>`;
    const captured = {};
    window.supabaseClient = {
      from(table) {
        if (table === 'page_data') {
          return { select() { return this; }, eq() { return this; }, single: async () => ({ data: live, error: null }) };
        }
        return {
          update(payload) { captured.update = payload; return this; },
          delete() { return this; },
          eq() { return Promise.resolve({ error: null }); },
          in() { return Promise.resolve({ error: null }); },
        };
      },
    };
    window.adminConfirm = async () => true;
    window.adminAlert = (m) => { captured.alert = m; };
    window.currentUserId = 'staff-user';
    window.resetPreviewState = () => {};
    window.loadQueue = () => {};
    window.currentQueueData = tickets.map((t, i) => ({
      id: `ticket-${i}`, page_id: 'merged-page', author_name: t.author, created_at: `2026-12-2${i}T00:00:00Z`,
      is_delta: true, target_scope: 'multi', target_key: 'batch', delta_payload: t.deltas, qa_metadata: {},
    }));

    await window.openMergeCompiler('merged-page');
    const cards = Array.from(document.querySelectorAll('.compiler-conflict-title')).map(el => el.textContent);
    await document.getElementById('btn-compiler-confirm').onclick();
    return { cards, alert: captured.alert || '', deltas: captured.update ? captured.update.delta_payload : [] };
  }, { live, tickets });
}

const approve = (page, desc, frame, deltas) => page.evaluate(({ desc, frame, deltas }) => {
  const res = window.applyDeltaToData(desc, frame, 'multi', 'batch', deltas);
  return { desc: res.newDesc, frame: res.newFrame };
}, { desc, frame, deltas });

// --- Approval ---

test('a merged ticket naming tabs the page lacks lands every section in one approval', async ({ page }) => {
  await page.goto('/overseer.html', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof window.applyDeltaToData === 'function');

  // The shape of Items' merged ticket: sections only, into three tabs.
  const parts = [
    { scope: 'system_section', key: 'public::cursed-sword', payload: sec('Cursed Sword') },
    { scope: 'system_section', key: 'public::shield', payload: sec('Shield') },
    { scope: 'system_section', key: 'limited::snow-globe', payload: sec('Snow Globe') },
    { scope: 'system_section', key: 'ps::hourglass', payload: sec('Hourglass') },
  ];
  const once = await approve(page, {}, {}, parts);
  const twice = await approve(page, once.desc, {}, parts);

  const expected = [
    { id: 'public', label: 'Public', sections: ['Cursed Sword', 'Shield'] },
    { id: 'limited', label: 'Limited', sections: ['Snow Globe'] },
    { id: 'ps', label: 'Ps', sections: ['Hourglass'] },
  ];
  expect(readTabs(once.desc)).toEqual(expected);
  // Approving it again changes nothing: each section replaces itself.
  expect(readTabs(twice.desc)).toEqual(expected);
});

test('a tab delta in the same batch names the tab, before or after its sections', async ({ page }) => {
  await page.goto('/overseer.html', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof window.applyDeltaToData === 'function');

  const section = { scope: 'system_section', key: 'overview::intro', payload: sec('Intro') };
  const tab = { scope: 'system_tab', key: 'overview', payload: { tabId: 'overview', tabLabel: 'Public Items', order: ['intro'] } };
  const named = [{ id: 'overview', label: 'Public Items', sections: ['Intro'] }];
  expect(readTabs((await approve(page, {}, {}, [tab, section])).desc)).toEqual(named);
  expect(readTabs((await approve(page, {}, {}, [section, tab])).desc)).toEqual(named);
  // Removing a section from a tab that is not there makes no tab.
  const removed = await approve(page, {}, {}, [{ scope: 'system_section', key: 'gone::intro', payload: null }]);
  expect(removed.desc.tabs || []).toEqual([]);
});

// --- The editor ---

test('the first submission on an empty page sends its tab, named as the author named it', async ({ page }) => {
  await serveEmptyPage(page);
  const errors = await openNotebook(page);

  // The tab the editor offers to write in is the editor's, not the page's.
  expect(await page.evaluate(() => window.originalCloudDescData)).toEqual({});
  await expect(shownTabButton(page)).toHaveText('Overview');

  await page.locator('#nb-tab-edit').click();
  await page.locator('.nb-bar-panel [data-nb-field="tab-name"]').fill('Public Items');
  await page.keyboard.press('Enter');
  await expect(page.locator('.nb-bar-panel')).toHaveCount(0);

  const deltas = await page.evaluate(async () => window.collectEditorDeltas());
  const sent = deltas.map(d => `${d.scope} ${d.key}`);
  // The tab is new, so its id follows its name and it goes first.
  expect(sent[0]).toBe('system_tab public-items');
  expect(sent).toContain('system_section public-items::recovered-data');
  expect(readTabs((await approve(page, {}, {}, deltas)).desc))
    .toEqual([{ id: 'public-items', label: 'Public Items', sections: ['Recovered Data'] }]);
  expect(errors).toEqual([]);
});

test('a ticket opened on an empty page shows its own tabs, and not the made-up one', async ({ page }) => {
  await serveEmptyPage(page);
  await serveTicket(page, [
    { scope: 'system_section', key: 'public::shield', payload: sec('Shield') },
    { scope: 'system_section', key: 'limited::snow-globe', payload: sec('Snow Globe') },
  ]);
  const errors = await openNotebook(page, '&editTicket=ticket-1');

  const tabs = await page.evaluate(() => window.currentEditorDescData.tabs.map(t => t.tabLabel));
  expect(tabs).toEqual(['Public', 'Limited']);
  expect(errors).toEqual([]);
});

test('a ticket with no tab of its own still opens on a tab to write in', async ({ page }) => {
  await serveEmptyPage(page);
  await serveTicket(page, [{ scope: 'pageConfig', key: 'full', payload: { houseStyle: 'Bold the item names.' } }]);
  const errors = await openNotebook(page, '&editTicket=ticket-1');

  await expect(shownTabButton(page)).toHaveText('Overview');
  const desc = await page.evaluate(() => window.currentEditorDescData);
  expect(desc.tabs.map(t => t.tabLabel)).toEqual(['Overview']);
  expect(desc.pageConfig).toEqual({ houseStyle: 'Bold the item names.' });
  expect(errors).toEqual([]);
});

// --- MERGE TICKETS ---

test('a merged ticket on an empty page carries each new tab under its own name', async ({ page }) => {
  const out = await compileMerge(page, { desc_data: {}, frame_data: {} }, [
    { author: 'Alice', deltas: [
      { scope: 'system_tab', key: 'public-items', payload: { tabId: 'public-items', tabLabel: 'Public Items', order: ['shield'] } },
      { scope: 'system_section', key: 'public-items::shield', payload: sec('Shield') },
    ] },
    { author: 'Bob', deltas: [
      { scope: 'system_section', key: 'limited::snow-globe', payload: sec('Snow Globe') },
    ] },
  ]);

  expect(out.alert).toBe('');
  expect(out.cards).toContain('Tab "Public Items"');
  expect(out.deltas.map(d => `${d.scope} ${d.key}`)).toContain('system_tab public-items');
  expect(readTabs((await approve(page, {}, {}, out.deltas)).desc)).toEqual([
    { id: 'public-items', label: 'Public Items', sections: ['Shield'] },
    { id: 'limited', label: 'Limited', sections: ['Snow Globe'] },
  ]);
});

test('a merged tab rename leaves the order of its sections alone', async ({ page }) => {
  // A tab made through a tab delta keeps the section order it was made with, as
  // live tabs do, long after its sections have moved.
  const live = {
    tabs: [{ tabId: 'basics', tabLabel: 'Basics', order: ['second', 'first'], sections: [sec('First'), sec('Second')] }],
  };
  const out = await compileMerge(page, { desc_data: live, frame_data: {} }, [
    { author: 'Alice', deltas: [
      { scope: 'system_tab', key: 'basics', payload: { tabId: 'basics', tabLabel: 'The Basics', order: ['first', 'second'] } },
    ] },
  ]);

  expect(out.cards).toEqual(['Tab "The Basics"']);
  expect(readTabs((await approve(page, live, {}, out.deltas)).desc))
    .toEqual([{ id: 'basics', label: 'The Basics', sections: ['First', 'Second'] }]);
});

// --- Skill Cards ---

const LIVE_FRAME = { skills: [{ id: 'blast', name: 'Blast', startup: 10, icons: [] }] };
const LIVE_DESC = { moveStrategies: { blast: [{ type: 'paragraph', content: 'Old strategy' }] } };

async function openPlayground(page) {
  await page.addInitScript(() => {
    localStorage.setItem('dsl_playground', JSON.stringify({
      timestamp: Date.now(), charId: 'playground', pageType: 'character', tabId: 'skills',
      desc_data: {}, frame_data: { m1s: [], skills: [], specials: [] },
    }));
  });
  await page.goto('/edit.html?playground', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof window.collectEditorDeltas === 'function' && !!window.currentEditorDescData);
}

test('a card edit and a strategy edit from the same copy both survive, in either order', async ({ page }) => {
  await openPlayground(page);

  const out = await page.evaluate(async ({ liveFrame, liveDesc }) => {
    const copy = (o) => JSON.parse(JSON.stringify(o));
    // What Submit sends from a copy of the page as both people loaded it.
    const send = async (editFrame, editDesc) => {
      window.originalCloudFrameData = window.originalCloudMasterFrame = copy(liveFrame);
      window.originalCloudDescData = window.originalCloudMasterDesc = copy(liveDesc);
      window.currentEditorFrameData = window.editorMasterFrameData = editFrame;
      window.currentEditorDescData = window.editorMasterDescData = editDesc;
      return (await window.collectEditorDeltas()).filter(d => d.scope === 'move');
    };

    const iconsFrame = copy(liveFrame);
    iconsFrame.skills[0].icons = ['ui/block'];
    const alice = await send(iconsFrame, copy(liveDesc));

    const strategyDesc = copy(liveDesc);
    strategyDesc.moveStrategies.blast = [{ type: 'paragraph', content: 'New strategy' }];
    const bob = await send(copy(liveFrame), strategyDesc);

    const approveInTurn = (tickets) => tickets.reduce((page, deltas) => {
      const res = window.applyDeltaToData(page.desc, page.frame, 'multi', 'batch', deltas);
      return { desc: res.newDesc, frame: res.newFrame };
    }, { desc: copy(liveDesc), frame: copy(liveFrame) });
    return { alice, bob, aliceFirst: approveInTurn([alice, bob]), bobFirst: approveInTurn([bob, alice]) };
  }, { liveFrame: LIVE_FRAME, liveDesc: LIVE_DESC });

  // Each sends only the half it changed.
  expect(out.alice.map(d => Object.keys(d.payload))).toEqual([['frame_data']]);
  expect(out.bob.map(d => Object.keys(d.payload))).toEqual([['desc_data']]);
  // Alice's icons and Bob's strategy, both on the page, whoever is approved first.
  for (const result of [out.aliceFirst, out.bobFirst]) {
    expect(result.frame.skills[0].icons).toEqual(['ui/block']);
    expect(result.desc.moveStrategies.blast[0].content).toBe('New strategy');
  }
});

test('a reviewer updating a strategy ticket sends the strategies alone', async ({ page }) => {
  await openPlayground(page);

  const out = await page.evaluate(({ liveFrame, liveDesc }) => {
    const copy = (o) => JSON.parse(JSON.stringify(o));
    const ticket = { is_delta: true, target_scope: 'move', target_key: 'skills::blast' };
    window.originalCloudFrameData = copy(liveFrame);
    window.originalCloudDescData = copy(liveDesc);
    window.currentEditorFrameData = copy(liveFrame);
    window.currentEditorDescData = copy(liveDesc);
    const unchanged = window.buildInterceptDelta(ticket);
    window.currentEditorDescData.moveStrategies.blast = [{ type: 'paragraph', content: 'Reviewer fixed this' }];
    return { unchanged, edited: window.buildInterceptDelta(ticket) };
  }, { liveFrame: LIVE_FRAME, liveDesc: LIVE_DESC });

  expect(out.unchanged).toBeNull();
  expect(out.edited.scope).toBe('move');
  expect(out.edited.delta).toEqual({ desc_data: [{ type: 'paragraph', content: 'Reviewer fixed this' }] });
});

test('a reviewer updating a card with no strategies sends the card alone', async ({ page }) => {
  await openPlayground(page);

  const delta = await page.evaluate(({ liveFrame }) => {
    const copy = (o) => JSON.parse(JSON.stringify(o));
    window.originalCloudFrameData = copy(liveFrame);
    window.originalCloudDescData = {};
    window.currentEditorFrameData = copy(liveFrame);
    window.currentEditorFrameData.skills[0].startup = 12;
    window.currentEditorDescData = {};
    return window.buildInterceptDelta({ is_delta: true, target_scope: 'move', target_key: 'skills::blast' }).delta;
  }, { liveFrame: LIVE_FRAME });

  // An empty strategy half here would wipe strategies approved meanwhile.
  expect(Object.keys(delta)).toEqual(['frame_data']);
});

test('a merged pick that changes nothing on a card never deletes it', async ({ page }) => {
  // A ticket from before this fix: both halves, the card as it is and an empty list
  // for a move that has no strategies. Beside an edit that does change the page, so
  // there is a ticket to make.
  const live = { desc_data: {}, frame_data: LIVE_FRAME };
  const out = await compileMerge(page, live, [
    { author: 'Alice', deltas: [
      { scope: 'move', key: 'skills::blast', payload: { frame_data: LIVE_FRAME.skills[0], desc_data: [] } },
      { scope: 'overview', key: 'full', payload: ['New overview'] },
    ] },
  ]);

  // Not offered, so it cannot be picked or sent.
  expect(out.cards).toEqual(['Character Overview']);
  expect(out.deltas.filter(d => d.scope === 'move')).toEqual([]);
  const after = await approve(page, {}, LIVE_FRAME, out.deltas);
  expect(after.frame.skills).toEqual(LIVE_FRAME.skills);
});

test('a merged strategy edit keeps a card edit approved after the merge', async ({ page }) => {
  const strategies = [{ type: 'paragraph', content: 'New strategy' }];
  const out = await compileMerge(page, { desc_data: LIVE_DESC, frame_data: LIVE_FRAME }, [
    { author: 'Bob', deltas: [{ scope: 'move', key: 'skills::blast', payload: { desc_data: strategies } }] },
  ]);
  expect(out.deltas.map(d => Object.keys(d.payload || {}))).toEqual([['desc_data']]);

  // Icons approved while the merged ticket waited.
  const withIcons = JSON.parse(JSON.stringify(LIVE_FRAME));
  withIcons.skills[0].icons = ['ui/block'];
  const after = await approve(page, LIVE_DESC, withIcons, out.deltas);
  expect(after.frame.skills[0].icons).toEqual(['ui/block']);
  expect(after.desc.moveStrategies.blast).toEqual(strategies);
});

test('a new card sends both halves, and a ticket of both halves still applies', async ({ page }) => {
  await page.goto('/overseer.html', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof window.moveDeltaPayload === 'function');

  const out = await page.evaluate(() => {
    const card = { id: 'new-move', name: 'New Move' };
    const fresh = window.moveDeltaPayload(card, undefined, undefined, undefined);
    const same = window.moveDeltaPayload(card, { ...card }, [], undefined);
    const old = window.applyDeltaToData({}, {}, 'move', 'skills::new-move', { frame_data: card, desc_data: [{ type: 'paragraph', content: 'S' }] });
    return { fresh, same, old: { frame: old.newFrame, desc: old.newDesc } };
  });
  expect(out.fresh).toEqual({ frame_data: { id: 'new-move', name: 'New Move' }, desc_data: [] });
  expect(out.same).toBeNull();
  expect(out.old.frame.skills).toEqual([{ id: 'new-move', name: 'New Move' }]);
  expect(out.old.desc.moveStrategies['new-move'][0].content).toBe('S');
});

test('a reviewer reads a strategy-only edit as one, with the card left alone', async ({ page }) => {
  await page.goto('/overseer.html', { waitUntil: 'networkidle' });

  const render = (payload) => page.evaluate(async ({ payload, liveDesc, liveFrame }) => {
    document.body.innerHTML = `<div class="main-content-area"></div>`;
    window.currentQueueData = [{
      id: 'cov', page_id: 'boomcat', page_type: 'character', is_delta: true,
      target_scope: 'move', target_key: 'skills::blast', delta_payload: payload,
    }];
    window.activePreviewRevId = 'cov';
    window.activePreviewCharId = 'boomcat';
    window.activePreviewPageType = 'character';
    window.activePreviewMode = null;
    window.currentLiveDescData = JSON.parse(JSON.stringify(liveDesc));
    window.currentLiveFrameData = JSON.parse(JSON.stringify(liveFrame));
    window.currentPendingDescData = JSON.parse(JSON.stringify(liveDesc));
    window.currentPendingFrameData = JSON.parse(JSON.stringify(liveFrame));
    await switchVersionView('list');
    await new Promise(r => setTimeout(r, 250));
    return Array.from(document.querySelectorAll('#admin-diff-container .diff-section-title')).map(el => el.textContent);
  }, { payload, liveDesc: LIVE_DESC, liveFrame: LIVE_FRAME });

  expect(await render({ desc_data: [{ type: 'paragraph', content: 'New strategy' }] })).toEqual(['MOVE STRATEGY TEXT']);
  expect(await render({ frame_data: { ...LIVE_FRAME.skills[0], startup: 12 } })).toEqual(['MOVE STATS & FRAMES']);
});
