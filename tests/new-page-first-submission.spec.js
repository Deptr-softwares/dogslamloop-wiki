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

// --- Approval ---

test('a merged ticket naming tabs the page lacks lands every section in one approval', async ({ page }) => {
  await page.goto('/overseer.html', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof window.applyDeltaToData === 'function');

  // The shape of Items' merged ticket: sections only, into three tabs.
  const out = await page.evaluate(({ sec }) => {
    const make = new Function('return ' + sec)();
    const parts = [
      { scope: 'system_section', key: 'public::cursed-sword', payload: make('Cursed Sword') },
      { scope: 'system_section', key: 'public::shield', payload: make('Shield') },
      { scope: 'system_section', key: 'limited::snow-globe', payload: make('Snow Globe') },
      { scope: 'system_section', key: 'ps::hourglass', payload: make('Hourglass') },
    ];
    const once = window.applyDeltaToData({}, {}, 'multi', 'batch', parts).newDesc;
    const twice = window.applyDeltaToData(once, {}, 'multi', 'batch', parts).newDesc;
    return { once, twice };
  }, { sec: sec.toString() });

  const expected = [
    { id: 'public', label: 'Public', sections: ['Cursed Sword', 'Shield'] },
    { id: 'limited', label: 'Limited', sections: ['Snow Globe'] },
    { id: 'ps', label: 'Ps', sections: ['Hourglass'] },
  ];
  expect(readTabs(out.once)).toEqual(expected);
  // Approving it again changes nothing: each section replaces itself.
  expect(readTabs(out.twice)).toEqual(expected);
});

test('a tab delta in the same batch names the tab, before or after its sections', async ({ page }) => {
  await page.goto('/overseer.html', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof window.applyDeltaToData === 'function');

  const out = await page.evaluate(({ sec }) => {
    const make = new Function('return ' + sec)();
    const section = { scope: 'system_section', key: 'overview::intro', payload: make('Intro') };
    const tab = { scope: 'system_tab', key: 'overview', payload: { tabId: 'overview', tabLabel: 'Public Items', order: ['intro'] } };
    return {
      tabFirst: window.applyDeltaToData({}, {}, 'multi', 'batch', [tab, section]).newDesc,
      tabLast: window.applyDeltaToData({}, {}, 'multi', 'batch', [section, tab]).newDesc,
      removed: window.applyDeltaToData({}, {}, 'system_section', 'gone::intro', null).newDesc,
    };
  }, { sec: sec.toString() });

  const named = [{ id: 'overview', label: 'Public Items', sections: ['Intro'] }];
  expect(readTabs(out.tabFirst)).toEqual(named);
  expect(readTabs(out.tabLast)).toEqual(named);
  // Removing a section from a tab that is not there makes no tab.
  expect(out.removed.tabs || []).toEqual([]);
});

// --- The editor ---

test('the first submission on an empty page sends its tab, named as the author named it', async ({ page }) => {
  await serveEmptyPage(page);
  const errors = await openNotebook(page);

  // The tab the editor offers to write in is the editor's, not the page's.
  expect(await page.evaluate(() => window.originalCloudDescData)).toEqual({});
  await expect(page.locator('#nb-tab + .manga-select-wrapper .manga-select-trigger')).toHaveText('Overview');

  await page.locator('#nb-tab-edit').click();
  await page.locator('.nb-bar-panel [data-nb-field="tab-name"]').fill('Public Items');
  await page.keyboard.press('Enter');
  await expect(page.locator('.nb-bar-panel')).toHaveCount(0);

  const out = await page.evaluate(async () => {
    const deltas = await window.collectEditorDeltas();
    return { sent: deltas.map(d => `${d.scope} ${d.key}`), approved: window.applyDeltaToData({}, {}, 'multi', 'batch', deltas).newDesc };
  });
  // The tab is new, so its id follows its name and it goes first.
  expect(out.sent[0]).toBe('system_tab public-items');
  expect(out.sent).toContain('system_section public-items::recovered-data');
  expect(readTabs(out.approved)).toEqual([{ id: 'public-items', label: 'Public Items', sections: ['Recovered Data'] }]);
  expect(errors).toEqual([]);
});

test('a ticket opened on an empty page shows its own tabs, and not the made-up one', async ({ page }) => {
  await serveEmptyPage(page);
  await page.route('**/rest/v1/pending_revisions*', route => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({
      id: 'ticket-1', page_id: NEW_PAGE, page_type: 'system', author_id: 'someone-else', author_name: 'Samantha',
      status: 'pending', is_delta: true, target_scope: 'multi', target_key: 'batch',
      delta_payload: [
        { scope: 'system_section', key: 'public::shield', payload: sec('Shield') },
        { scope: 'system_section', key: 'limited::snow-globe', payload: sec('Snow Globe') },
      ],
      desc_data: {}, frame_data: null, qa_metadata: {},
    }),
  }));
  const errors = await openNotebook(page, '&editTicket=ticket-1');

  const tabs = await page.evaluate(() => window.currentEditorDescData.tabs.map(t => t.tabLabel));
  expect(tabs).toEqual(['Public', 'Limited']);
  expect(errors).toEqual([]);
});

// --- MERGE TICKETS ---

test('a merged ticket on an empty page carries each new tab under its own name', async ({ page }) => {
  await page.goto('/overseer.html', { waitUntil: 'networkidle' });

  const out = await page.evaluate(async ({ sec }) => {
    const make = new Function('return ' + sec)();
    document.body.innerHTML = `
      <dialog id="compiler-modal-overlay">
        <h3>MERGE COMPILER: <span id="compiler-char-name"></span></h3>
        <div id="compiler-modal-body"></div>
        <button id="btn-compiler-confirm"></button>
      </dialog>`;
    const captured = {};
    window.supabaseClient = {
      from(table) {
        if (table === 'page_data') {
          return { select() { return this; }, eq() { return this; }, single: async () => ({ data: { desc_data: {}, frame_data: {} }, error: null }) };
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

    window.currentQueueData = [
      {
        id: 'ticket-a', page_id: 'items', author_name: 'Alice', created_at: '2026-12-20T00:00:00Z',
        is_delta: true, target_scope: 'multi', target_key: 'batch', qa_metadata: {},
        delta_payload: [
          { scope: 'system_tab', key: 'public-items', payload: { tabId: 'public-items', tabLabel: 'Public Items', order: ['shield'] } },
          { scope: 'system_section', key: 'public-items::shield', payload: make('Shield') },
        ],
      },
      {
        id: 'ticket-b', page_id: 'items', author_name: 'Bob', created_at: '2026-12-21T00:00:00Z',
        is_delta: true, target_scope: 'multi', target_key: 'batch', qa_metadata: {},
        delta_payload: [
          { scope: 'system_section', key: 'limited::snow-globe', payload: make('Snow Globe') },
        ],
      },
    ];

    await window.openMergeCompiler('items');
    const cards = Array.from(document.querySelectorAll('.compiler-conflict-title')).map(el => el.textContent);
    await document.getElementById('btn-compiler-confirm').onclick();
    const deltas = captured.update ? captured.update.delta_payload : [];
    return {
      cards,
      alert: captured.alert || '',
      sent: deltas.map(d => `${d.scope} ${d.key}`),
      approved: window.applyDeltaToData({}, {}, 'multi', 'batch', deltas).newDesc,
    };
  }, { sec: sec.toString() });

  expect(out.alert).toBe('');
  expect(out.cards).toContain('Tab: Public Items');
  expect(out.sent).toContain('system_tab public-items');
  expect(readTabs(out.approved)).toEqual([
    { id: 'public-items', label: 'Public Items', sections: ['Shield'] },
    { id: 'limited', label: 'Limited', sections: ['Snow Globe'] },
  ]);
});

// --- Skill Cards ---

const LIVE_FRAME = { skills: [{ id: 'blast', name: 'Blast', startup: 10, icons: [] }] };
const LIVE_DESC = { moveStrategies: { blast: [{ type: 'paragraph', content: 'Old strategy' }] } };

test('a card edit and a strategy edit from the same copy both survive their approvals', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('dsl_playground', JSON.stringify({
      timestamp: Date.now(), charId: 'playground', pageType: 'character', tabId: 'skills',
      desc_data: {}, frame_data: { m1s: [], skills: [], specials: [] },
    }));
  });
  await page.goto('/edit.html?playground', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof window.collectEditorDeltas === 'function' && !!window.currentEditorDescData);

  const out = await page.evaluate(async ({ liveFrame, liveDesc }) => {
    const copy = (o) => JSON.parse(JSON.stringify(o));
    // What Submit sends from a copy of the page as both people loaded it.
    const send = async (editFrame, editDesc) => {
      window.originalCloudFrameData = copy(liveFrame);
      window.originalCloudDescData = copy(liveDesc);
      window.currentEditorFrameData = editFrame;
      window.currentEditorDescData = editDesc;
      return (await window.collectEditorDeltas()).filter(d => d.scope === 'move');
    };

    const iconsFrame = copy(liveFrame);
    iconsFrame.skills[0].icons = ['ui/block'];
    const alice = await send(iconsFrame, copy(liveDesc));

    const strategyDesc = copy(liveDesc);
    strategyDesc.moveStrategies.blast = [{ type: 'paragraph', content: 'New strategy' }];
    const bob = await send(copy(liveFrame), strategyDesc);

    let page = { desc: copy(liveDesc), frame: copy(liveFrame) };
    [alice, bob].forEach(deltas => {
      const res = window.applyDeltaToData(page.desc, page.frame, 'multi', 'batch', deltas);
      page = { desc: res.newDesc, frame: res.newFrame };
    });
    return { alice, bob, page };
  }, { liveFrame: LIVE_FRAME, liveDesc: LIVE_DESC });

  // Each sends only the half it changed.
  expect(out.alice.map(d => Object.keys(d.payload))).toEqual([['frame_data']]);
  expect(out.bob.map(d => Object.keys(d.payload))).toEqual([['desc_data']]);
  // Alice's icons and Bob's strategy, both on the page.
  expect(out.page.frame.skills[0].icons).toEqual(['ui/block']);
  expect(out.page.desc.moveStrategies.blast[0].content).toBe('New strategy');
});

test('a reviewer updating a strategy ticket sends the strategies alone', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('dsl_playground', JSON.stringify({
      timestamp: Date.now(), charId: 'playground', pageType: 'character', tabId: 'skills',
      desc_data: {}, frame_data: { m1s: [], skills: [], specials: [] },
    }));
  });
  await page.goto('/edit.html?playground', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof window.buildInterceptDelta === 'function' && !!window.currentEditorDescData);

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

test('a new card sends both halves, and a ticket of both halves still applies', async ({ page }) => {
  await page.goto('/overseer.html', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof window.moveDeltaPayload === 'function');

  const out = await page.evaluate(() => {
    const card = { id: 'new-move', name: 'New Move' };
    const fresh = window.moveDeltaPayload(card, undefined, undefined, undefined);
    const same = window.moveDeltaPayload(card, { ...card }, [], []);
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
