// Where an approved edit was, in words (revisionPlace, revision_place.js).
// History's card, Recent Changes and the editor's past versions all say it from
// there, so they cannot drift: "Changed: Skills", "Changed: Skills and Innate",
// "Changed: 4 places", "Changed: the whole page". Tab names are read from the tab
// vocabulary (character_tabs.js), never typed here.
const { test, expect } = require('@playwright/test');

test('each kind of edit is named in the tab strip\'s words', async ({ page }) => {
  // Nothing from the database: only the two scripts' functions are wanted.
  await page.route('**/rest/v1/**', r => r.abort());
  await page.goto('/history.html?page=boomcat', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof window.revisionPlace === 'function' && typeof window.getCharacterTabLabels === 'function');

  const seen = await page.evaluate(() => {
    const place = window.revisionPlace;
    const edit = (scope, key) => ({ scope, key, payload: null });
    const multi = (...edits) => place({ is_delta: true, target_scope: 'multi', target_key: 'batch', delta_payload: edits });
    const SYSTEM = { tabs: [{ tabLabel: 'Basics', sections: [] }, { tabLabel: 'How to Write', sections: [] }] };
    return {
      labels: window.getCharacterTabLabels(),
      whole: place({ is_delta: false }),
      move: place({ is_delta: true, target_scope: 'move', target_key: 'skills::slam' }),
      stateMove: place({ is_delta: true, target_scope: 'mode', target_key: 'ultimate::move::specials::slam' }),
      matchup: place({ is_delta: true, target_scope: 'matchup', target_key: 'Vessel' }),
      reorder: place({ is_delta: true, target_scope: 'order', target_key: 'desc.matchups' }),
      oneTab: multi(edit('move', 'skills::a'), edit('move', 'skills::b'), edit('order', 'frame.skills')),
      // Given Innate first: the words follow the tab strip, not the payload.
      twoTabs: multi(edit('move', 'specials::a'), edit('move', 'skills::b')),
      fourTabs: multi(edit('move', 'm1s::a'), edit('move', 'skills::b'), edit('move', 'specials::c'), edit('overview', 'full')),
      unfetched: place({ is_delta: true, target_scope: 'multi', target_key: 'batch' }),
      states: place({ is_delta: true, target_scope: 'modes', target_key: 'full' }),
      wholeSystem: place({ is_delta: true, target_scope: 'system_data', target_key: 'full' }),
      systemSection: place({ is_delta: true, target_scope: 'system_section', target_key: 'how-to-write::rules' }, SYSTEM),
      goneTab: place({ is_delta: true, target_scope: 'system_section', target_key: 'gone::rules' }, SYSTEM),
      noTabKey: place({ is_delta: true, target_scope: 'system_tab', target_key: '' }, SYSTEM),
    };
  });
  const L = seen.labels;
  expect(seen.whole).toBe('the whole page');
  expect(seen.move).toBe(L.skills);
  expect(seen.stateMove, 'an edit to one state names its tab too').toBe(L.specials);
  expect(seen.matchup).toBe(L.matchups);
  expect(seen.reorder).toBe(L.matchups);
  expect(seen.oneTab, 'several edits in one tab name that tab').toBe(L.skills);
  expect(seen.twoTabs).toBe(`${L.skills} and ${L.specials}`);
  expect(seen.fourTabs).toBe('4 places');
  expect(seen.unfetched, 'the editor list does not fetch the edits').toBe('several places');
  expect(seen.states).toBe('the states');
  expect(seen.wholeSystem).toBe('the whole page');
  expect(seen.systemSection).toBe('How to Write');
  // A tab gone since is named from its key, which was made from its name.
  expect(seen.goneTab).toBe('Gone');
  expect(seen.noTabKey).toBe('a tab');
});
