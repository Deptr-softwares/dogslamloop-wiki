// A frozen page to read, and one to edit in either editor, so no owner edit can change
// what a spec asserts.
const { expect } = require('@playwright/test');

/**
 * A reader's page whose content, and whose owner's ticks, are the spec's. Every request
 * for its row is counted on page.rowRequests.
 * @param {string} url its address; `pageId` its id in the registry; `updatedAt` the row's date
 */
async function openReader(page, { url, pageId, desc, frame = { m1s: [], skills: [], specials: [] }, flags = {}, settings = {}, updatedAt }) {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.rowRequests = 0;
    const row = desc && { page_id: pageId, desc_data: desc, frame_data: frame, tab_settings: null, ...(updatedAt && { updated_at: updatedAt }) };
    await page.route('**/rest/v1/page_data**', (route) => {
        if (!route.request().url().includes(`page_id=eq.${pageId}`)) return route.continue();
        page.rowRequests++;
        const one = /vnd.pgrst.object/.test(route.request().headers().accept || '');
        if (!row) return route.fulfill({ status: one ? 406 : 200, contentType: 'application/json', body: one ? '{"code":"PGRST116","message":"no rows"}' : '[]' });
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(one ? row : [row]) });
    });
    await page.route(/\/data\/navigation\.json(\?|$)/, async (route) => {
        // A test can end with the page still asking: there is then nobody to answer, and
        // the list never arriving fails any test that waits for it.
        const nav = await route.fetch().then(response => response.json()).catch(() => null);
        if (!nav) return;
        const entry = Object.values(nav).flat().find(e => e.cms_config && e.cms_config.pageId === pageId);
        ['isWip', 'isEA', 'isMissingMedia', 'isSubjective'].forEach(flag => { delete entry[flag]; });
        Object.assign(entry, flags);
        await route.fulfill({ json: nav }).catch(() => {});
    });
    await page.addInitScript((s) => {
        localStorage.setItem('umami.disabled', '1');
        localStorage.setItem('dsl_site_settings', JSON.stringify(s));
    }, settings);
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    return errors;
}

/**
 * The same page in an editor, as the Playground's draft, compared with itself as it was
 * opened. `notebook` picks the new editor.
 */
async function openEditor(page, { notebook, desc, frame = { m1s: [], skills: [], specials: [] }, pageType = 'character', phone = false }) {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.setViewportSize(phone ? { width: 390, height: 844 } : { width: 1400, height: 950 });
    await page.addInitScript(({ desc, frame, notebook, pageType }) => {
        if (sessionStorage.getItem('seeded')) return;
        sessionStorage.setItem('seeded', '1');
        if (notebook) localStorage.removeItem('dsl_legacy_editor');
        localStorage.setItem('dsl_playground', JSON.stringify({
            timestamp: Date.now(), charId: 'playground', pageType, tabId: 'overview', desc_data: desc, frame_data: frame,
        }));
    }, { desc, frame, notebook, pageType });
    await page.goto('/edit.html?playground', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction((notebook) => window.currentEditorTabId && !document.body.classList.contains('notebook-starting')
        && document.body.classList.contains('notebook-on') === notebook, notebook, { timeout: 45000 });
    // What Submit compares against: the Playground's own is its blank page.
    await page.evaluate(() => {
        window.originalCloudMasterDesc = JSON.parse(JSON.stringify(window.editorMasterDescData));
        window.originalCloudMasterFrame = JSON.parse(JSON.stringify(window.editorMasterFrameData));
        window.applyEditorModeView();
    });
    await expect(page.locator('#btn-editor-config')).toBeVisible();
    return errors;
}

/** What Submit would send. */
const deltas = (page) => page.evaluate(async () => JSON.parse(JSON.stringify(await window.collectEditorDeltas())));

/** Config, on its Page tab. */
async function openPageConfig(page) {
    await page.click('#btn-editor-config');
    await page.click('#editor-config-modal [data-config-tab="page"]');
    const marks = page.locator('#editor-config-modal [data-page-marks]');
    await expect(marks.first()).toBeVisible();
    return page.locator('#editor-config-modal');
}

module.exports = { openReader, openEditor, deltas, openPageConfig };
