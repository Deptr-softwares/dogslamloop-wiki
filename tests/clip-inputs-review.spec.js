// A clip's inputs where an edit is read before it goes live: the Overseer's DIFF VIEW,
// change list and Merge Compiler, the editor's VIEW DIFF, and the names a submission gets.
// An inputs-only edit changes no tab's own data, so each of these could call it no change.
const { test, expect } = require('@playwright/test');
const { openOverseer, review } = require('./helpers/overseer');
const { CLIP, serveClips } = require('./helpers/clip');

const OTHER = 'https://clips.test/__clip__/a%20other%20clip.webm';
// One character from the first clip's name.
const TWIN = CLIP.replace('combo.webm', 'combo-webm');
const video = (src) => ({ type: 'video', src, align: 'center', width: '50%' });
const words = (text) => ({ type: 'paragraph', content: [text], align: 'left' });
const OLD = [['M1', 10, 16], ['1', 40, 80]];
// One press added at the start, one changed.
const NEW = [['F', 2, 8], ['M1', 10, 16], ['1', 45, 80]];

const FIGHTER = {
    profile: { name: 'Test Fighter', image: '' }, playstyle: {}, overview: [words('Fights.')], strategy: [], extras: [],
    matchups: [], counterplay: [{ topic: 'Zoning', importance: 'High', content: [video(CLIP)], author: '' }], starterGuide: [],
    moveStrategies: {}, modeData: {}, clipInputs: { [CLIP]: OLD },
};
const SYSTEM = { tabs: [
    { tabId: 'one', tabLabel: 'One', sections: [{ sectionTitle: 'Words', blocks: [words('Text.')] }] },
    { tabId: 'two', tabLabel: 'Two', sections: [{ sectionTitle: 'Clips', blocks: [video(CLIP)] }] },
] };
const rev = (over) => ({
    id: '00000000-0000-4000-8000-000000000001', status: 'pending', author_id: 'u-author', author_name: 'Someone',
    created_at: '2026-12-18T10:00:00Z', is_delta: true, qa_metadata: { changelog: 'An edit.', confidence: 'high', evidence: '' },
    supporters: [], opposers: [], ticket_chat: [], page_id: 'test_fighter', page_type: 'character',
    target_scope: 'clipInputs', target_key: CLIP, delta_payload: NEW, ...over,
});
const openTicket = async (page, over = {}, live = FIGHTER, type = 'character', frame = undefined) => {
    await openOverseer(page, [rev({ page_type: type, ...over })], { test_fighter: live }, { test_fighter: type }, { test_fighter: frame });
    // After the helper's own, which refuses every clip: a refused one is drawn as missing.
    await serveClips(page);
    await review(page);
};
const list = (page) => page.locator('#admin-diff-container');

test('the Overseer names the clip in the queue, opens on the tab that shows it and marks it, each side with its own inputs', async ({ page }) => {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await openTicket(page);
    await expect(page.locator('#queue-container .badge-patch-delta')).toHaveText('[PATCH: VIDEO INPUTS: combo.webm]');
    await expect(page.locator('#nav-counterplay')).toHaveClass(/active/, { timeout: 15000 });
    const side = (which) => page.locator(`.sbs-col-${which} .wiki-clip-open`);
    await expect(side('left')).toHaveAttribute('data-clip-inputs', JSON.stringify(OLD), { timeout: 15000 });
    await expect(side('right')).toHaveAttribute('data-clip-inputs', JSON.stringify(NEW));
    await expect(page.locator('.sbs-count')).toContainText('1');
    await expect(page.locator('.sbs-note')).toBeHidden();
    expect(errors).toEqual([]);
});

test('the Overseer\'s change list says only which presses changed, and the clip can be watched there', async ({ page }) => {
    await openTicket(page);
    await page.click('#btn-view-list');
    await expect(list(page).locator('.diff-location-label')).toContainText('combo.webm');
    await expect(list(page).locator('.diff-section-title')).toHaveText(['VIDEO INPUTS']);
    await expect(list(page).locator('del')).toHaveText(['1: frame 40, held 40 frames']);
    await expect(list(page).locator('ins')).toHaveText(['F: frame 2, held 6 frames', '1: frame 45, held 35 frames']);
    await expect(list(page), 'what did not change is there to read it by').toContainText('M1: frame 10, held 6 frames');
    await expect(list(page).locator('.wiki-video-btn')).toHaveAttribute('data-clip-inputs', JSON.stringify(NEW));
});

test('inputs taken out read as taken out, and a key that is markup stays text', async ({ page }) => {
    await openTicket(page, { target_scope: 'multi', target_key: 'batch', delta_payload: [
        { scope: 'clipInputs', key: CLIP, payload: null },
        { scope: 'clipInputs', key: OTHER, payload: [['<img src=x onerror=alert(1)>', 1, 5]] },
    ] });
    await page.click('#btn-view-list');
    await expect(list(page).locator('del')).toHaveText(['M1: frame 10, held 6 frames', '1: frame 40, held 40 frames']);
    await expect(list(page)).toContainText('a other clip.webm');
    await expect(list(page).locator('ins')).toHaveText(['<img src=x onerror=alert(1)>: frame 1, held 4 frames']);
    await expect(list(page).locator('img')).toHaveCount(0);
});

test('a system page marks the tab that shows the clip', async ({ page }) => {
    await openTicket(page, {}, SYSTEM, 'system');
    await expect(page.locator('#preview-tab-nav .tab-changed')).toHaveText(['Two'], { timeout: 15000 });
});

test('a clip only an awakening shows opens on that awakening', async ({ page }) => {
    const frame = { modes: [{ id: 'base', label: 'Base Kit' }, { id: 'shrine', label: 'Shrine' }], m1s: [], skills: [], specials: [], modeData: { shrine: {} } };
    const live = { ...FIGHTER, counterplay: [], modeData: { shrine: { overview: [video(CLIP)] } } };
    await openTicket(page, {}, live, 'character', frame);
    const chip = (name) => page.locator('#preview-mode-bar .character-mode-chip', { hasText: name });
    await expect(chip('Shrine')).toHaveClass(/active/, { timeout: 15000 });
    await expect(chip('Shrine')).toHaveClass(/tab-changed/);
    await expect(chip('Base Kit')).not.toHaveClass(/tab-changed/);
    await expect(page.locator('#nav-overview')).toHaveClass(/tab-changed/);
    await expect(page.locator('.sbs-col-right .wiki-clip-open')).toHaveAttribute('data-clip-inputs', JSON.stringify(NEW), { timeout: 15000 });
});

test('the Merge Compiler keeps two people\'s clips apart and sends what was picked', async ({ page }) => {
    const live = { ...FIGHTER, counterplay: [{ ...FIGHTER.counterplay[0], content: [video(CLIP), video(OTHER), video(TWIN)] }] };
    await openTicket(page, {}, live);
    const out = await page.evaluate(async ({ live, clip, other, twin, mine }) => {
        const sent = [];
        const real = window.supabaseClient.from;
        window.supabaseClient.from = (table) => {
            if (table !== 'pending_revisions') return real(table);
            const q = { update(row) { sent.push(row); return q; }, insert(rows) { sent.push(...[].concat(rows)); return q; }, delete: () => q, eq: () => q, in: () => q, select: () => q, then: (r) => Promise.resolve({ data: [], error: null }).then(r) };
            return q;
        };
        window.adminConfirm = async () => true;
        const ticket = (id, key, payload) => ({ id, page_id: 'test_fighter', is_delta: true, target_scope: 'clipInputs', target_key: key, delta_payload: payload, author_name: id, created_at: '2026-12-18T10:00:00Z', qa_metadata: {} });
        window.currentQueueData = [ticket('a', clip, mine), ticket('b', other, [['R', 1, 9]]), ticket('c', twin, [['F', 3, 9]])];
        await window.openMergeCompiler('test_fighter');
        const rows = Array.from(document.querySelectorAll('.compiler-conflict-title')).map(el => el.textContent);
        document.getElementById('btn-compiler-confirm').click();
        while (!sent.length) await new Promise(r => setTimeout(r, 20));
        const { newDesc } = window.applyDeltaToData(live, {}, sent[0].target_scope, sent[0].target_key, sent[0].delta_payload);
        return { rows, deltas: sent[0].delta_payload, inputs: newDesc.clipInputs };
    }, { live, clip: CLIP, other: OTHER, twin: TWIN, mine: NEW });
    expect(out.rows).toEqual(['the inputs of combo.webm', 'the inputs of a other clip.webm', 'the inputs of combo-webm']);
    expect(out.deltas).toEqual([
        { scope: 'clipInputs', key: CLIP, payload: NEW }, { scope: 'clipInputs', key: OTHER, payload: [['R', 1, 9]] }, { scope: 'clipInputs', key: TWIN, payload: [['F', 3, 9]] }]);
    expect(out.inputs).toEqual({ [CLIP]: NEW, [OTHER]: [['R', 1, 9]], [TWIN]: [['F', 3, 9]] });
});

test('an intercepted inputs edit sends that clip\'s inputs alone, or null once they are gone', async ({ page }) => {
    await page.goto('/edit.html?playground', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.editorMasterDescData && typeof window.buildInterceptDelta === 'function');
    const out = await page.evaluate(([clip, other]) => {
        const ticket = { is_delta: true, target_scope: 'clipInputs', target_key: clip };
        window.editorMasterDescData.clipInputs = { [clip]: [['M1', 1, 5]], [other]: [['R', 1, 9]] };
        const one = window.buildInterceptDelta(ticket);
        delete window.editorMasterDescData.clipInputs[clip];
        return [one, window.buildInterceptDelta(ticket)];
    }, [CLIP, OTHER]);
    expect(out).toEqual([{ scope: 'clipInputs', key: CLIP, delta: [['M1', 1, 5]] }, { scope: 'clipInputs', key: CLIP, delta: null }]);
});

test('VIEW DIFF marks the clip, each side with its own inputs, and its change list names it', async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 950 });
    await serveClips(page);
    await page.addInitScript((desc) => {
        localStorage.setItem('dsl_playground', JSON.stringify({
            timestamp: Date.now(), charId: 'playground', pageType: 'character', tabId: 'overview', desc_data: desc, frame_data: { modes: [], m1s: [], skills: [], specials: [] },
        }));
    }, { overview: [words('The overview.'), video(CLIP)], matchups: [], counterplay: [], clipInputs: { [CLIP]: OLD } });
    await page.goto('/edit.html?playground', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#tab-overview .wiki-clip-open');
    await page.evaluate(([clip, now]) => {
        window.originalCloudMasterDesc = JSON.parse(JSON.stringify(window.editorMasterDescData));
        window.originalCloudMasterFrame = JSON.parse(JSON.stringify(window.editorMasterFrameData));
        window.applyEditorModeView();
        window.editorMasterDescData.clipInputs[clip] = now;
    }, [CLIP, NEW]);
    await page.locator('#btn-toggle-diff').click();
    await expect(page.locator('.sbs-col-left .wiki-clip-open')).toHaveAttribute('data-clip-inputs', JSON.stringify(OLD), { timeout: 15000 });
    await expect(page.locator('.sbs-col-right .wiki-clip-open')).toHaveAttribute('data-clip-inputs', JSON.stringify(NEW));
    expect(await page.evaluate(() => window.comparedClipInputs), 'put away once drawn').toBeUndefined();
    await page.getByRole('button', { name: 'CHANGE LIST' }).click();
    await expect(page.locator('#diff-view-container .diff-section-title')).toHaveText(['INPUTS OF COMBO.WEBM']);
    await expect(page.locator('#diff-view-container ins')).toHaveText(['F: frame 2, held 6 frames', '1: frame 45, held 35 frames']);
    // As Submit would send it.
    expect(await page.evaluate(async () => (await window.collectEditorDeltas()).map(d => d.scope))).toEqual(['clipInputs']);
});

test('History and Recent Changes say where the edit was, and Find and Replace never touches a key', async ({ page }) => {
    await page.goto('/edit.html?playground', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof window.revisionPlace === 'function' && typeof window.findEditorMatches === 'function');
    const out = await page.evaluate(([clip, inputs]) => ({
        place: window.revisionPlace({ is_delta: true, target_scope: 'clipInputs', target_key: clip }),
        found: window.findEditorMatches({ overview: [{ type: 'paragraph', content: ['M1 here'] }], clipInputs: { [clip]: inputs } }, 'M1', {}).length,
    }), [CLIP, OLD]);
    expect(out).toEqual({ place: 'a video\'s inputs', found: 1 });
});
