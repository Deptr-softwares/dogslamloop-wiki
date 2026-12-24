// A new page's first submissions.
//
// THE NEW-PAGE BUG (found 2026-12-24 on the Items page). A system page with no tabs
// opens in the editor on a made-up tab, and the editor kept that tab as its copy of
// the cloud, so a submission never asked for the tab to be made. Approval dropped
// every section whose tab was missing (a console error only the reviewer could
// see) and saved the page empty. MERGE TICKETS dropped tab deltas altogether, so a
// merged ticket on a new page could never land at all: Items' carried 25 sections
// and no tab.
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
