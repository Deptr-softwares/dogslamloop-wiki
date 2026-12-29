// A page's banners: the owner's, from the page's ticks, and the ones its editors added in
// Config > Page, followed from the form through a submission and its review to the page.
// The owner, v1.4: "the ability to add custom banner alongside preset ones defined by the
// owner". Until then the Subjective tick drew nothing on any page.
const { test, expect } = require('@playwright/test');
const { openReader, openEditor, deltas, openPageConfig } = require('./helpers/frozen-page');
const { openOverseer, review } = require('./helpers/overseer');

const words = (text) => ({ type: 'paragraph', content: [text], align: 'left' });
const FIGHTER = { profile: { stats: [], image: '' }, overview: [words('Fights.')], strategy: [], extras: [], matchups: [], counterplay: [] };
const CUSTOM = { kind: 'custom', tone: 'cyan', icon: '🧪', title: 'Being reworked', text: 'Numbers are from V1.84.' };
const CROW = { url: '/characters/Crow_charmer/index.html', pageId: 'crow_charmer' };

const banners = (page) => page.locator('#character-alerts-container .site-banner');
const titles = (page) => banners(page).locator('.site-banner-title');

// --- WHAT A READER SEES ---

test('the owner\'s banners come first, then the editors\', and the page\'s row is asked for once', async ({ page }) => {
    const errors = await openReader(page, { ...CROW, desc: { ...FIGHTER, pageBanners: [CUSTOM, { kind: 'outdated' }] }, flags: { isWip: true, isMissingMedia: true } });
    await expect(titles(page)).toHaveText(['Work In Progress', 'Media Missing', 'Being reworked', 'Outdated Patch']);
    await expect(banners(page).nth(2).locator('.site-banner-text')).toHaveText('Numbers are from V1.84.');
    await expect(banners(page).nth(2).locator('.site-banner-icon')).toHaveText('🧪');
    // Its own colour, not the first one's.
    const bars = await banners(page).evaluateAll(els => els.map(el => getComputedStyle(el).borderLeftColor));
    expect(new Set(bars).size).toBe(4);
    await expect(page.locator('#tab-overview')).toContainText('Fights.');
    expect(page.rowRequests).toBe(1);
    expect(errors).toEqual([]);
});

test('the Subjective tick shows its banner, once, though an editor added the ready-made one too', async ({ page }) => {
    await openReader(page, { ...CROW, desc: { ...FIGHTER, pageBanners: [CUSTOM, { kind: 'subjective' }] }, flags: { isSubjective: true } });
    // First, as the owner's: the editors' own order has it second.
    await expect(titles(page)).toHaveText(['Subjective Strategy', 'Being reworked']);
});

test('the Tier List shows the owner\'s banners and asks for no row to find more', async ({ page }) => {
    await openReader(page, { url: '/systems/tierlist/index.html', pageId: 'tierlist', desc: { pageBanners: [CUSTOM] }, flags: { isSubjective: true } });
    await expect(titles(page)).toHaveText(['Subjective Strategy']);
    expect(page.rowRequests).toBe(0);
});

test('what people wrote is text, and what a page cannot draw is left out', async ({ page }) => {
    const errors = await openReader(page, { ...CROW, desc: { ...FIGHTER, pageBanners: [
        null, 'x', { kind: 'nonsense' }, { kind: 'custom', title: '  ', text: '' },
        { kind: 'custom', tone: 'red;background:url(x)', icon: '<b>', title: '<img src=x onerror=alert(1)>', text: 'x'.repeat(500) },
        { kind: 'unverified' }, { kind: 'outdated' },
    ] } });
    // The two that can be drawn: the limit is two.
    await expect(titles(page)).toHaveText(['<img src=x onerror=alert(1)>', 'Unverified Data']);
    await expect(banners(page).first()).toHaveClass(/banner-yellow/);
    await expect(banners(page).locator('img, b')).toHaveCount(0);
    await expect(banners(page).first().locator('.site-banner-icon')).toHaveCount(0);
    expect((await banners(page).first().locator('.site-banner-text').textContent()).length).toBe(200);
    expect(errors).toEqual([]);
});

for (const [kind, url, pageId, desc] of [
    ['system', '/systems/hud/index.html', 'hud', { tabs: [{ tabId: 'one', tabLabel: 'One', sections: [{ sectionTitle: 'Words', layout: 'full', blocks: [words('Text.')] }] }] }],
    ['gallery', '/others/emotes/index.html', 'emotes', { items: [{ name: 'Wave', src: '', tags: [] }] }],
    ['tool', '/tools/skill-builder-id-reader/index.html', 'skill_builder_id_reader', { intro: [words('A tool.')] }],
]) {
    test(`a ${kind} page shows its own banners and asks for its row once`, async ({ page }) => {
        const errors = await openReader(page, { url, pageId, desc: { ...desc, pageBanners: [CUSTOM] }, flags: { isWip: true } });
        await expect(titles(page)).toHaveText(['Work In Progress', 'Being reworked']);
        expect(page.rowRequests).toBe(1);
        expect(errors).toEqual([]);
    });
}

test('a page whose content does not load keeps the owner\'s banners', async ({ page }) => {
    await openReader(page, { ...CROW, desc: null, flags: { isEA: true } });
    await expect(titles(page)).toHaveText(['Early Access Content']);
});

// Where what follows the banner box starts, and where it starts with the box taken out.
async function roomTakenByBox(page) {
    return page.evaluate(() => {
        const box = document.getElementById('character-alerts-container');
        const next = box.nextElementSibling;
        if (!next) return null;
        const before = next.getBoundingClientRect().top;
        const marker = document.createComment('box');
        box.replaceWith(marker);
        const without = next.getBoundingClientRect().top;
        marker.replaceWith(box);
        return before - without;
    });
}

const BOX_PAGES = [
    ['character', { ...CROW, desc: FIGHTER }, (page) => expect(page.locator('#tab-overview')).toContainText('Fights.')],
    ['system', { url: '/systems/hud/index.html', pageId: 'hud', desc: { tabs: [{ tabId: 'one', tabLabel: 'One', sections: [{ sectionTitle: 'Words', layout: 'full', blocks: [words('Text.')] }] }] } },
        (page) => expect(page.getByText('Text.', { exact: true })).toBeVisible()],
    ['Tier List', { url: '/systems/tierlist/index.html', pageId: 'tierlist', desc: {} },
        (page) => expect(page.locator('#tier-list-ui .loading-msg')).toHaveCount(0)],
];

for (const [kind, opts, drawn] of BOX_PAGES) {
    test(`a ${kind} page with no banner gives the banner box no room`, async ({ page }) => {
        await openReader(page, opts);
        await drawn(page);
        await page.waitForLoadState('networkidle');
        await expect(banners(page)).toHaveCount(0);
        await expect(page.locator('#character-alerts-container')).toBeHidden();
        expect(await roomTakenByBox(page)).toBe(0);
    });

    test(`a ${kind} page with a banner keeps the box's room under it`, async ({ page }) => {
        await openReader(page, { ...opts, flags: { isWip: true } });
        await drawn(page);
        await expect(titles(page)).toHaveText(['Work In Progress']);
        const box = page.locator('#character-alerts-container');
        const height = (await box.boundingBox()).height;
        const margin = await box.evaluate(el => parseFloat(getComputedStyle(el).marginBottom));
        expect(margin).toBeGreaterThan(0);
        expect(await roomTakenByBox(page)).toBeGreaterThan(height);
    });
}

// --- THE EDITORS ---

for (const [name, notebook] of [['the new editor', true], ['the legacy editor', false]]) {
    test(`${name}: a custom banner and a ready-made one go out as one edit of their own`, async ({ page }) => {
        const errors = await openEditor(page, { notebook, desc: FIGHTER });
        const config = await openPageConfig(page);
        const add = (label) => config.getByRole('button', { name: label, exact: true });
        await expect(config.locator('[data-banner-count]')).toHaveText('0 of 2');

        await add('+ CUSTOM').click();
        await expect(config.getByLabel('Title')).toBeFocused();
        // Nothing to show yet, so nothing is in the page's data.
        expect(await page.evaluate(() => window.editorMasterDescData.pageBanners)).toBeUndefined();
        await page.keyboard.type('Being reworked');
        const preview = config.locator('[data-banner-card] .site-banner');
        await expect(preview, 'it follows the typing').toContainText('Being reworked');
        await config.getByLabel('Text', { exact: true }).fill('Numbers are from V1.84.');
        await expect(preview).toContainText('Numbers are from V1.84.');
        await config.getByRole('button', { name: 'Cyan' }).click();
        await config.getByRole('button', { name: '🧪' }).click();
        await expect(preview).toHaveClass(/banner-cyan/);
        await expect(preview).toContainText('🧪Being reworkedNumbers are from V1.84.');
        await expect(config.getByRole('button', { name: 'Cyan' })).toHaveAttribute('aria-pressed', 'true');

        await add('+ OUTDATED PATCH').click();
        await expect(preview).toHaveCount(2);
        await expect(config.locator('[data-banner-count]')).toHaveText('2 of 2');
        for (const label of ['+ CUSTOM', '+ SUBJECTIVE STRATEGY', '+ UNVERIFIED DATA', '+ OUTDATED PATCH']) await expect(add(label)).toBeDisabled();

        await config.locator('[data-config-close]').click();
        expect(await deltas(page)).toEqual([{ scope: 'pageBanners', key: 'full', payload: [CUSTOM, { kind: 'outdated' }] }]);
        // Kept in this browser already: the tab could close now.
        expect(await page.evaluate(() => JSON.parse(localStorage.getItem('dsl_playground')).desc_data.pageBanners)).toHaveLength(2);
        expect(errors).toEqual([]);
    });
}

test('taking the last banner away asks first, and sends that it is gone', async ({ page }) => {
    await openEditor(page, { notebook: true, desc: { ...FIGHTER, pageBanners: [CUSTOM] } });
    const config = await openPageConfig(page);
    expect(await deltas(page), 'opening the form is no edit').toEqual([]);
    await config.getByRole('button', { name: 'Remove' }).click();
    await page.click('#editor-modal-cancel');
    await expect(config.locator('[data-banner-card]')).toHaveCount(1);
    await config.getByRole('button', { name: 'Remove' }).click();
    await page.click('#editor-modal-confirm');
    await expect(config.locator('[data-banner-card]')).toHaveCount(0);
    expect(await deltas(page)).toEqual([{ scope: 'pageBanners', key: 'full', payload: null }]);
});

test('an awakening being edited does not take the banner with it: it is the page\'s', async ({ page }) => {
    const frame = { modes: [{ id: 'base', label: 'Base Kit' }, { id: 'shrine', label: 'Shrine' }], m1s: [], skills: [], specials: [], modeData: { shrine: {} } };
    await openEditor(page, { notebook: false, desc: { ...FIGHTER, modeData: { shrine: { overview: [words('Awake.')] } } }, frame });
    await page.evaluate(() => { window.editorActiveMode = 'shrine'; window.applyEditorModeView(); });
    const config = await openPageConfig(page);
    await config.getByRole('button', { name: '+ UNVERIFIED DATA' }).click();
    expect(await deltas(page)).toEqual([{ scope: 'pageBanners', key: 'full', payload: [{ kind: 'unverified' }] }]);
});

test('a gallery page has the Page tab for its banners, without the words and the house style', async ({ page }) => {
    await openEditor(page, { notebook: true, desc: { items: [] }, pageType: 'gallery' });
    const config = await openPageConfig(page);
    await expect(config.locator('[data-word-add], [data-house-style]')).toHaveCount(0);
    await config.getByRole('button', { name: '+ SUBJECTIVE STRATEGY' }).click();
    expect(await deltas(page)).toEqual([{ scope: 'pageBanners', key: 'full', payload: [{ kind: 'subjective' }] }]);
});

test('the form that does not load says so, and the words are still there to edit', async ({ page }) => {
    await page.route('**/editor-page-marks.js*', route => route.abort());
    await openEditor(page, { notebook: false, desc: FIGHTER });
    await page.click('#btn-editor-config');
    await page.click('#editor-config-modal [data-config-tab="page"]');
    await expect(page.locator('[data-page-marks-host]')).toHaveText('The badges and banners could not be loaded. Close Config and open it again.');
    await expect(page.locator('[data-word-add]')).toBeVisible();
});

test('VIEW DIFF\'s change list says what changed in the banners and in the page\'s words', async ({ page }) => {
    await openEditor(page, { notebook: false, desc: { ...FIGHTER, pageBanners: [{ kind: 'outdated' }], pageConfig: { words: [], houseStyle: 'Old rule.' } } });
    await page.evaluate((custom) => {
        window.editorMasterDescData.pageBanners = [custom];
        window.editorMasterDescData.pageConfig = { words: [{ word: 'Domain', colors: ['#123456'] }], houseStyle: 'Old rule.' };
        window.renderDiffView();
    }, CUSTOM);
    const diff = page.locator('#diff-view-container');
    await expect(diff.locator('.diff-section-title')).toHaveText(['AUTO-COLOR WORDS', 'PAGE BANNERS']);
    await expect(diff.locator('ins').last()).toContainText('V1.84.');
    await expect(diff).toContainText('Being reworked (custom, cyan): Numbers are from V1.84.');
    await expect(diff).not.toContainText('No changes detected');
});

// --- REVIEW ---

const rev = (over) => ({
    id: '00000000-0000-4000-8000-000000000001', status: 'pending', author_id: 'u-author', author_name: 'Someone',
    created_at: '2026-12-18T10:00:00Z', is_delta: true, qa_metadata: { changelog: 'An edit.', confidence: 'high', evidence: '' },
    supporters: [], opposers: [], ticket_chat: [], page_id: 'test_fighter', page_type: 'character',
    target_scope: 'pageBanners', target_key: 'full', delta_payload: [CUSTOM], ...over,
});

test('the queue names a banner edit, and the change list reads it out, both sides', async ({ page }) => {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await openOverseer(page, [rev()], { test_fighter: { ...FIGHTER, pageBanners: [{ kind: 'outdated' }] } }, { test_fighter: 'character' });
    await expect(page.locator('#queue-container .badge-patch-delta')).toHaveText('[PATCH: PAGE BANNERS]');
    await review(page);
    await page.click('#btn-view-list');
    const list = page.locator('#admin-diff-container');
    await expect(list.locator('.diff-location-label')).toContainText('Page Banners');
    await expect(list.locator('del').first()).toContainText('Outdated');
    await expect(list).toContainText('Being reworked (custom, cyan): Numbers are from V1.84.');
    await expect(page.locator('#preview-tab-nav .tab-changed')).toHaveCount(0);
    expect(errors).toEqual([]);
});

test('a reviewer who intercepts it sends back what is in the form, from any state', async ({ page }) => {
    await openEditor(page, { notebook: false, desc: { ...FIGHTER, pageBanners: [CUSTOM] } });
    const built = await page.evaluate((ticket) => {
        const full = window.buildInterceptDelta(ticket);
        window.currentEditorDescData = { overview: [] };
        const fromState = window.buildInterceptDelta(ticket);
        delete window.editorMasterDescData.pageBanners;
        return { full, fromState, gone: window.buildInterceptDelta(ticket) };
    }, rev());
    expect(built.full).toEqual({ scope: 'pageBanners', key: 'full', delta: [CUSTOM] });
    expect(built.fromState).toEqual(built.full);
    expect(built.gone).toEqual({ scope: 'pageBanners', key: 'full', delta: null });
});

test('the Merge Compiler keeps one person\'s banner beside another\'s house style', async ({ page }) => {
    await openOverseer(page, [rev()], { test_fighter: FIGHTER }, { test_fighter: 'character' });
    const out = await page.evaluate(async ({ live, custom }) => {
        const sent = [];
        const real = window.supabaseClient.from;
        window.supabaseClient.from = (table) => {
            if (table !== 'pending_revisions') return real(table);
            const q = { update(row) { sent.push(row); return q; }, insert(rows) { sent.push(...[].concat(rows)); return q; }, delete: () => q, eq: () => q, in: () => q, select: () => q, then: (r) => Promise.resolve({ data: [], error: null }).then(r) };
            return q;
        };
        window.adminConfirm = async () => true;
        const ticket = (id, scope, payload) => ({ id, page_id: 'test_fighter', is_delta: true, target_scope: scope, target_key: 'full', delta_payload: payload, author_name: id, created_at: '2026-12-18T10:00:00Z', qa_metadata: {} });
        window.currentQueueData = [ticket('a', 'pageBanners', [custom]), ticket('b', 'pageConfig', { words: [], houseStyle: 'Short.' })];
        await window.openMergeCompiler('test_fighter');
        const names = [...document.querySelectorAll('.compiler-conflict-title')].map(el => el.textContent.trim());
        document.querySelectorAll('.compiler-conflict-card select').forEach(s => { s.value = s.options[s.options.length - 1].value; });
        await document.getElementById('btn-compiler-confirm').onclick();
        const row = sent.find(r => r.delta_payload);
        return { names, page: window.applyDeltaToData(live, {}, row.target_scope, row.target_key, row.delta_payload).newDesc };
    }, { live: FIGHTER, custom: CUSTOM });
    expect(out.names.some(n => n.startsWith('Page Settings'))).toBe(true);
    expect(out.names.some(n => n.startsWith('Page Banners'))).toBe(true);
    expect(out.page.pageBanners).toEqual([CUSTOM]);
    expect(out.page.pageConfig).toEqual({ words: [], houseStyle: 'Short.' });
});

test('My Submissions and History call it Page Banners', async ({ page }) => {
    await page.goto('/submissions.html', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof window.loadSubmissions === 'function');
    const badge = await page.evaluate(async (row) => {
        window.supabaseClient = { from: () => ({ select() { return this; }, eq() { return this; }, order: async () => ({ data: [row], error: null }) }) };
        window.currentSessionUserId = 'me';
        await window.loadSubmissions();
        return document.querySelector('.submission-badges-row .badge-patch').textContent;
    }, rev());
    expect(badge).toBe('PAGE BANNERS');

    await page.goto('/recent-changes.html', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof window.revisionPlace === 'function');
    expect(await page.evaluate(r => window.revisionPlace(r), rev())).toBe('Page Banners');
});
