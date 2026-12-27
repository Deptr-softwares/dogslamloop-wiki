// A Changelog Card's change list where an edit is read before it goes live: the
// Overseer, and the editor's VIEW DIFF. Both compared an entry's name, dropdown and
// write-up only, so a submission that changed just the Nerfs read as no change at all.
// VIEW DIFF's change list had the same hole for a matchup's tier, a Combo List row, a
// Gallery item and the Read First of Combos and Techs.
const { test, expect } = require('@playwright/test');
const { openOverseer, review } = require('./helpers/overseer');

const words = (text) => [{ type: 'paragraph', content: [text], align: 'left' }];
const card = (nerfs, over = {}) => ({ title: 'V1.62', author: '', changes: { buffs: ['Same buff'], adjustments: [], nerfs }, content: words('A small nerf.'), ...over });

// --- The Overseer ---

const FIGHTER = {
    profile: { name: 'Test Fighter', image: '' }, playstyle: {}, overview: words('Fights.'), strategy: [], extras: [],
    matchups: [], counterplay: [{ topic: 'Zoning', importance: 'High', content: words('Go in.'), author: '' }], starterGuide: [],
    moveStrategies: {}, modeData: {}, changelog: [card(['Less knockback'])],
};
const rev = (over) => ({
    id: '00000000-0000-4000-8000-000000000001', status: 'pending', author_id: 'u-author', author_name: 'Someone',
    created_at: '2026-12-18T10:00:00Z', is_delta: true, qa_metadata: { changelog: 'An edit.', confidence: 'high', evidence: '' },
    supporters: [], opposers: [], ticket_chat: [], page_id: 'test_fighter', page_type: 'character', ...over,
});
const openTicket = async (page, over) => {
    await openOverseer(page, [rev(over)], { test_fighter: FIGHTER }, { test_fighter: 'character' });
    await review(page);
};

test('the Overseer opens a change to the Nerfs alone on the Changelog, the old line struck and the new one green', async ({ page }) => {
    await openTicket(page, { target_scope: 'changelog', target_key: 'V1.62', delta_payload: card(['More endlag']) });
    await expect(page.locator('#nav-changelog')).toHaveClass(/active/, { timeout: 15000 });
    await expect(page.locator('.sbs-col-left del')).toHaveText(['Less knockback'], { timeout: 15000 });
    await expect(page.locator('.sbs-col-right ins')).toHaveText(['More endlag']);

    await page.click('#btn-view-list');
    const list = page.locator('#admin-diff-container');
    await expect(list.locator('.diff-location-label')).toContainText('V1.62');
    await expect(list.locator('.diff-section-title')).toHaveText(['CHANGELOG CARD CHANGE LIST']);
    await expect(list.locator('del')).toContainText(['knockback']);
    await expect(list.locator('ins')).toContainText(['endlag']);
    await expect(list, 'what did not change is there to read it by').toContainText('Same buff');
});

test('the Overseer names each part of a new card, and a deleted one', async ({ page }) => {
    await openTicket(page, { target_scope: 'multi', target_key: 'batch', delta_payload: [
        { scope: 'changelog', key: 'V1.83', payload: card(['Slower'], { title: 'V1.83' }) },
        { scope: 'changelog', key: 'V1.62', payload: null },
    ] });
    await page.click('#btn-view-list');
    const list = page.locator('#admin-diff-container');
    await expect(list.locator('.diff-section-title')).toHaveText([
        'CHANGELOG CARD METADATA', 'CHANGELOG CARD CHANGE LIST', 'CHANGELOG CARD NOTES', 'CHANGELOG CARD DELETED']);
    await expect(list).toContainText('Slower');
});

test('a whole-page submission names the card its change list changed', async ({ page }) => {
    await openTicket(page, {
        is_delta: false, target_scope: 'full', target_key: null, delta_payload: null,
        desc_data: { ...FIGHTER, changelog: [card(['More endlag'])], counterplay: [{ ...FIGHTER.counterplay[0], importance: 'Low' }] },
        frame_data: { modes: [], m1s: [], skills: [], specials: [] },
    });
    // A whole page opens on PENDING SUBMISSION.
    await page.click('#btn-view-diff');
    await page.click('#btn-view-list');
    await expect(page.locator('#admin-diff-container .diff-section-title')).toHaveText([
        'COUNTERPLAY METADATA: ZONING', 'CHANGELOG CARD CHANGE LIST: V1.62']);
});

// --- VIEW DIFF in the editor ---

const PAGE = {
    overview: words('The overview.'),
    matchups: [{ opponent: 'Vessel', tier: 'Equal', content: [], author: '' }],
    counterplay: [], changelog: [card(['Less knockback'])], changelogIntro: words('A history.'),
    comboIntro: words('Read this.'), comboGroups: [], comboList: [{ starter: 'M1', rows: [{ combo: 'M1 M1', damage: '10' }] }],
    gallery: [{ name: 'Launcher', src: '', alt: '', note: 'A note', tags: [] }],
    modeData: { shrine: { overview: words('The shrine overview.') } },
};
const FRAME = {
    modes: [{ id: 'base', label: 'Base Kit' }, { id: 'shrine', label: 'Shrine' }],
    m1s: [], skills: [], specials: [], modeData: { shrine: { m1s: [], skills: [], specials: [] } },
};

async function openEditor(page, { state = null, tab = 'changelog' } = {}) {
    await page.addInitScript(({ desc, frame }) => {
        if (sessionStorage.getItem('seeded')) return;
        sessionStorage.setItem('seeded', '1');
        localStorage.setItem('dsl_playground', JSON.stringify({
            timestamp: Date.now(), charId: 'playground', pageType: 'character', tabId: 'overview', desc_data: desc, frame_data: frame,
        }));
    }, { desc: PAGE, frame: FRAME });
    await page.goto('/edit.html?playground', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#edit-nav-changelog');
    // The live page is the draft as it was opened: the Playground's own is blank.
    await page.evaluate(() => {
        window.originalCloudMasterDesc = JSON.parse(JSON.stringify(window.editorMasterDescData));
        window.originalCloudMasterFrame = JSON.parse(JSON.stringify(window.editorMasterFrameData));
        window.applyEditorModeView();
    });
    if (state) {
        await page.locator('#editor-mode-bar .character-mode-chip', { hasText: state }).click();
        await expect.poll(() => page.evaluate(() => window.editorActiveMode)).toBe('shrine');
    }
    await page.locator(`#edit-nav-${tab}`).click();
}
const viewDiff = (page) => page.locator('#btn-toggle-diff').click();
async function changeList(page) {
    await page.getByRole('button', { name: 'CHANGE LIST' }).click();
    return page.locator('#diff-view-container .diff-section-title');
}

for (const state of [null, 'Shrine']) {
    test(`VIEW DIFF shows a change to the Nerfs alone, opened ${state ? 'from a state' : 'on the base kit'}`, async ({ page }) => {
        await openEditor(page, { state });
        await page.locator('#changelog-nav-0').click();
        await page.locator('#change-list-editor .nerf-inp').fill('More endlag');
        await viewDiff(page);
        await expect(page.locator('.sbs-col-left .change-list')).toHaveCount(1, { timeout: 15000 });
        await expect(page.locator('.sbs-col-left del')).toHaveText(['Less knockback']);
        await expect(page.locator('.sbs-col-right ins')).toHaveText(['More endlag']);

        await expect(await changeList(page)).toHaveText(['CHANGELOG CARD CHANGE LIST: V1.62']);
        await expect(page.locator('#diff-view-container del')).toContainText(['knockback']);
        await expect(page.locator('#diff-view-container')).not.toContainText('No changes detected');
    });
}

test('VIEW DIFF\'s change list has every part Submit sends', async ({ page }) => {
    await openEditor(page);
    await page.evaluate(() => {
        const d = window.editorMasterDescData;
        d.changelogIntro[0].content = ['Another history.'];
        d.comboIntro[0].content = ['Read that.'];
        d.matchups[0].tier = 'Advantage';
        d.comboList[0].rows[0].damage = '12';
        d.gallery[0].note = 'Another note';
    });
    // Away from what is open, whose buffer is the old text.
    await page.evaluate(() => { window.clearEditorSubSelection(); });
    await viewDiff(page);
    const shown = (await (await changeList(page)).allTextContents()).sort();
    expect(shown).toEqual([
        'CHANGELOG: READ FIRST', 'CHARACTER GALLERY ITEM: LAUNCHER', 'COMBO LIST TABLE ROWS: M1', 'COMBOS: READ FIRST', 'MATCHUP METADATA: VESSEL']);
    const scopes = await page.evaluate(async () => (await window.collectEditorDeltas()).map(d => d.scope).sort());
    expect(scopes).toEqual(['changelogIntro', 'charGalleryItem', 'comboIntro', 'comboTable', 'matchup']);
});
