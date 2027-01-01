// A system page's submission in the Overseer, then another page's. The renderer drew the
// system page's own tab strip on the Overseer's stage, under the Overseer's strip and
// with the same button ids, let it write ?tab= into the Overseer's address, and took the
// stage's Overview pane away. The Overseer's strip then kept every character tab hidden,
// so the next character submission showed no tabs, the old system strip, and none of
// its Overview change. Every step here is a reviewer's click.
const { test, expect } = require('@playwright/test');
const { openOverseer, review } = require('./helpers/overseer');

const para = (text) => ({ type: 'paragraph', content: [text], align: 'left' });
const tab = (tabId, tabLabel, text) => ({ tabId, tabLabel, sections: [{ sectionTitle: 'Intro', layout: 'full', blocks: [para(text)] }] });
const SERVERS = { tabs: [tab('public', 'Public', 'Public text.'), tab('limited', 'Limited', 'Limited text.'), tab('ps', 'PS', 'PS text.')] };
const FIGHTER = {
    profile: { name: 'Test Fighter', image: '' }, playstyle: {}, overview: [para('Fights.')], strategy: [], extras: [],
    matchups: [], counterplay: [], starterGuide: [], moveStrategies: {}, modeData: {}, changelog: [],
};
const base = {
    status: 'pending', author_id: 'u-author', author_name: 'Someone', qa_metadata: { changelog: 'An edit.', confidence: 'high', evidence: '' },
    supporters: [], opposers: [], ticket_chat: [], is_delta: false, target_scope: 'full', target_key: null, delta_payload: null,
};
const ROWS = [
    { ...base, id: '00000000-0000-4000-8000-000000000001', created_at: '2026-12-18T10:00:00Z', page_id: 'test_servers', page_type: 'system',
      desc_data: { tabs: [SERVERS.tabs[0], SERVERS.tabs[1], tab('ps', 'PS', 'PS text, changed.')] }, frame_data: {} },
    { ...base, id: '00000000-0000-4000-8000-000000000002', created_at: '2026-12-18T11:00:00Z', page_id: 'test_fighter', page_type: 'character',
      desc_data: { ...FIGHTER, overview: [para('Fights harder.')] }, frame_data: { modes: [], m1s: [], skills: [], specials: [] } },
];

// Every tab strip a reviewer can see, with the buttons they can see in it.
const visibleStrips = (page) => page.evaluate(() => {
    const shown = (el) => el.getClientRects().length > 0;
    return [...document.querySelectorAll('nav')].filter(shown)
        .map(nav => [...nav.querySelectorAll('.btn-manga')].filter(shown).map(b => b.textContent.trim()))
        .filter(buttons => buttons.length);
});

async function openRow(page, pageId) {
    const row = page.locator('#queue-container .admin-review-btn').nth(ROWS.findIndex(r => r.page_id === pageId));
    if (!(await row.isVisible())) await page.click('#queue-toggle');
    await row.click();
    await expect(page.locator('#preview-status-text')).toContainText(pageId.toUpperCase(), { timeout: 15000 });
}

test('a system page shows one strip, keeps the address, and leaves the next page its own tabs and Overview', async ({ page }) => {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await openOverseer(page, ROWS, { test_servers: SERVERS, test_fighter: FIGHTER }, { test_servers: 'system', test_fighter: 'character' });
    await review(page, 0);
    await expect(page.locator('#preview-status-text')).toContainText('TEST_SERVERS', { timeout: 15000 });
    await expect(page.locator('#preview-content-area')).toContainText('Public text.', { timeout: 15000 });
    await expect.poll(() => visibleStrips(page)).toEqual([['Public', 'Limited', 'PS']]);
    // No contents list beside the submission: it only repeated the headings on screen.
    await expect(page.locator('#dynamic-toc, #admin-sidebar .toc-list')).toHaveCount(0);

    // The Overseer's own strip, and the address stays the Overseer's.
    const address = page.url();
    await page.locator('#preview-tab-nav').getByRole('tab', { name: 'PS', exact: true }).click();
    await expect(page.locator('#preview-content-area')).toContainText('PS text, changed.');
    expect(page.url()).toBe(address);

    await page.click('#btn-view-diff');
    await expect(page.locator('.sbs-col-right ins')).toContainText(['changed'], { timeout: 15000 });
    await expect.poll(() => visibleStrips(page)).toEqual([['Public', 'Limited', 'PS']]);

    // The next submission is a character's: its own tabs, no trace of the system page.
    await openRow(page, 'test_fighter');
    // One strip, the character's: the tabs from the Overseer's own markup, none of the system page's.
    const characterTabs = await page.locator('#preview-tab-nav > .btn-manga:not(.hidden)').allTextContents();
    expect(characterTabs).toContain('Overview & Strategy');
    await expect.poll(() => visibleStrips(page), { timeout: 15000 }).toEqual([characterTabs.map(t => t.trim())]);
    await page.locator('#preview-tab-nav').getByRole('tab', { name: 'Overview & Strategy', exact: true }).click();
    await page.click('#btn-view-diff');
    await expect(page.locator('.sbs-col-left')).toContainText('Fights.', { timeout: 15000 });
    await expect(page.locator('.sbs-col-right ins')).toContainText(['harder']);
    expect(errors).toEqual([]);
});
