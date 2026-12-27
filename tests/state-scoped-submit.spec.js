// Two bugs on the same axis: the editor knowing which CHARACTER STATE it is
// working in.
//
// Bug 3 - a contributor edits the base kit and two ultimate states, presses
// Submit once, and only the open state's edits become deltas. v0.13 fixed the
// TAB axis with a scan that sweeps every tab; it missed that every scan inside
// it reads currentEditorDescData / currentEditorFrameData, which
// applyEditorModeView points at the active state's slice. So it swept every
// tab inside one state. The scan now reads each state's slice of the versions
// it is given (editorDeltasBetween), and never moves the editor to scan it. The rest stayed in editorMasterDescData and rode along
// in the desc_data fallback, which the reviewer never applies.
//
// Bug 6 - pressing "edit this tab" while reading an ultimate state opened the
// base kit, because the link carried ?tab= but never ?mode=, and
// js/editor/core/editor-modes.js chooses the state by reading exactly that parameter.
//
// These are unit-shaped rather than driven through the editor UI, because the
// defect is in what the scan READS, and reproducing three edited states
// through the real editor would test the setup far more than the fix. The
// functions under test are pure enough to call directly.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const editorCore = fs.readFileSync(path.join(ROOT, 'js', 'editor', 'core', 'editor-core.js'), 'utf8');
const pageBuilder = fs.readFileSync(path.join(ROOT, 'js', 'pages', 'core', 'page_shell.js'), 'utf8');

// --------------------------------------------------------------------------
// Bug 6: the edit link carries the state
// --------------------------------------------------------------------------

// Driven through the real button on a real character page. Lifting the
// handler out and running it in isolation was the first attempt and it was
// worse: it tested a rewritten copy of the source, which can pass while the
// shipped code stays broken.
async function clickEditFrom(page, mode) {
    // edit.html is stubbed so the click can navigate without booting the whole
    // editor - the assertion is about the URL the button builds, not what the
    // editor then does with it.
    await page.route('**/edit.html*', route => route.fulfill({
        status: 200, contentType: 'text/html', body: '<!doctype html><title>stub</title>',
    }));

    // networkidle, not domcontentloaded: initCharacterModes (js/pages/core/character_modes.js)
    // awaits the page data and the registry, and only then decides the state.
    // Boomcat declares none, so it finishes by calling switchCharacterMode(null)
    // - which overwrites whatever this test poked into activeCharacterMode if
    // the poke got in first. That race was invisible until v0.15 added two tabs
    // and re-timed the page enough to lose it; the shipped code was never at
    // fault either way. Waiting for the fetches to settle removes the race
    // rather than hiding it behind a sleep.
    await page.goto('/characters/Boomcat/index.html', { waitUntil: 'networkidle' });
    await page.waitForFunction(() => window.declaredCharacterModes !== undefined, null, { timeout: 10000 });

    const btn = page.locator('#btn-edit-current-tab');
    await expect(btn).toBeVisible({ timeout: 10000 });

    // Stand where a reader stands: on the Skills tab, in the given state.
    await page.locator('#nav-skills').click();
    await page.evaluate(m => { window.activeCharacterMode = m; }, mode);

    await btn.click();
    await page.waitForURL(/edit\.html/, { timeout: 10000 });
    return page.url();
}

test('the edit link carries ?mode= so the editor opens the state you were reading', async ({ page }) => {
    const url = await clickEditFrom(page, 'ultimate');

    expect(url, 'reading an ultimate state must open that state').toContain('mode=ultimate');
    expect(url, 'the tab must still be carried').toContain('tab=skills');
    expect(url).toContain('page=boomcat');
});

test('the edit link drops the parameter on the base kit', async ({ page }) => {
    const url = await clickEditFrom(page, 'base');

    // Base sends no mode rather than ?mode=base, matching what
    // js/pages/core/character_modes.js does to the reading page's canonical URL.
    expect(url, 'base must not append a mode parameter').not.toContain('mode=');
    expect(url, 'the tab is still carried').toContain('tab=skills');
});

// --------------------------------------------------------------------------
// Bug 3: the submit scan visits every state
// --------------------------------------------------------------------------

// editorDeltasBetween scans each state through its slice of the two versions it is given,
// so it is called with them directly; the editor is open only to load its files.
async function openEditor(page) {
    await page.goto('/edit.html?playground', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof window.editorDeltasBetween === 'function' && !!window.editorMasterDescData, null, { timeout: 30000 });
}
const para = (content) => [{ type: 'paragraph', content }];

test('the submit scan collects states from the data, not the declared list', async ({ page }) => {
    await openEditor(page);
    const sent = await page.evaluate((para) => {
        const cloud = {
            desc: { overview: [], modeData: { ultimate: { overview: [] } } },
            frame: { modes: [{ id: 'base', label: 'Base Kit' }, { id: 'ultimate', label: 'Ultimate' }], modeData: { ultimate: { skills: [] } } },
        };
        const edited = JSON.parse(JSON.stringify(cloud));
        edited.desc.overview = para.base;
        edited.desc.modeData.ultimate.overview = para.ultimate;
        // Deliberately inconsistent: 'ultimate-2' has real data but was never added to
        // `modes`. Scanning the declaration would drop it, which is the failure mode this
        // whole fix exists to prevent, so the states must come from the data.
        edited.desc.modeData['ultimate-2'] = { matchups: [{ opponent: 'Vessel', tier: 'even', content: [] }] };
        return window.editorDeltasBetween(edited, cloud, 'character').map(d => `${d.scope} ${d.key}`);
    }, { base: para('Base.'), ultimate: para('Ultimate.') });

    expect(sent[0], 'base must be scanned first').toBe('overview full');
    expect(sent).toContain('mode ultimate::overview::full');
    expect(sent, 'a state with data but no declaration must still be scanned').toContain('mode ultimate-2::matchup::Vessel');
    expect(new Set(sent).size, 'states must not be scanned twice').toBe(sent.length);
});

test('a page with no states scans exactly once', async ({ page }) => {
    await openEditor(page);
    const sent = await page.evaluate((text) => window.editorDeltasBetween(
        { desc: { overview: text }, frame: { m1s: [] } },
        { desc: { overview: [] }, frame: { m1s: [] } }, 'character').map(d => `${d.scope} ${d.key}`), para('Base.'));

    // Most pages. The scan must be the single pass this code has always done, or every
    // ordinary submission changes behaviour.
    expect(sent).toEqual(['overview full']);
});

test('collecting what Submit sends leaves the editor in the state the user was actually in', async ({ page }) => {
    // A submit that left the editor pointed at whichever state happened to be scanned last
    // would move the user somewhere they never navigated.
    await openEditor(page);
    const out = await page.evaluate(async (text) => {
        window.editorMasterDescData.modeData = { ultimate: { overview: text } };
        window.editorActiveMode = 'ultimate';
        window.applyEditorModeView();
        const before = [window.editorActiveMode, window.currentEditorDescData, window.currentEditorFrameData, window.originalCloudDescData];
        const sent = (await window.collectEditorDeltas()).map(d => `${d.scope} ${d.key}`);
        const after = [window.editorActiveMode, window.currentEditorDescData, window.currentEditorFrameData, window.originalCloudDescData];
        return { kept: before.every((v, i) => v === after[i]), sent };
    }, para('Ultimate.'));

    expect(out.kept, 'the open state and its views are as they were').toBe(true);
    expect(out.sent, 'and the open state was scanned').toContain('mode ultimate::overview::full');
});
