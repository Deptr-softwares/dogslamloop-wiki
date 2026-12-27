// A page's badges: one for quality, one for how complete it is. Beside a system page's name;
// on a character page, by its discussion. The owner,
// v1.4: "any editors can add a quality indicating badges ... and completeness badges", their
// picks being the framed slot with a five-step bar, and a completeness badge that takes the
// Work In Progress banner's place. "Editors who put their own page a high quality badges
// can be refuted by reviewers", so the review screens have to say a badge out loud.
const { test, expect } = require('@playwright/test');
const { openReader, openEditor, deltas, openPageConfig } = require('./helpers/frozen-page');
const { openOverseer, review } = require('./helpers/overseer');
const { pickOption } = require('./helpers/site-dropdown');

const words = (text) => ({ type: 'paragraph', content: [text], align: 'left' });
const FIGHTER = { profile: { stats: [], image: '' }, overview: [words('Fights.')], strategy: [], extras: [], matchups: [], counterplay: [] };
const CROW = { url: '/characters/Crow_charmer/index.html', pageId: 'crow_charmer' };
const badges = (page) => page.locator('main .page-badges');
const bannerTitles = (page) => page.locator('#character-alerts-container .site-banner-title');
const quality = (page) => page.locator('.character-toolbar .page-badges');
const talk = (page) => page.locator('#discussion-section .discussion-page-row');
// A character page with an empty thread of its own, so the discussion draws from nothing live.
async function openCharacter(page, options) {
    await page.route('**/rest/v1/page_discussions**', route => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'content-range': '*/0' }, body: '[]' }));
    return openReader(page, { ...CROW, ...options });
}

// Owner, 2026-12-24: "make the quality badge a small badge next to the Discussion at the
// top of the page, while the completeness badge appear at the top of the discussion section
// (like how Talk Page on wikipedia does it)".
test('on a character page the quality badge is small beside the discussion button, and the completeness badge heads the discussion', async ({ page }) => {
    const errors = await openCharacter(page, { desc: { ...FIGHTER, pageBadges: { quality: 'boomcat', completeness: 'mostly' } } });
    await expect(quality(page).locator('.page-badge-name')).toHaveText('Boomcat Featured');
    await expect(quality(page).locator('.page-badge-completeness'), 'the quality badge alone').toHaveCount(0);
    const picture = quality(page).locator('.page-badge-slot img');
    await expect.poll(() => picture.evaluate(img => img.naturalWidth), 'its picture is there').toBeGreaterThan(0);
    await expect(page.locator('.page-title-row'), 'the name is on its own').toHaveCount(0);

    // Right of the button, on its row, and no taller than it.
    const place = await page.evaluate(() => {
        const jump = document.getElementById('btn-jump-discussion');
        const badge = document.querySelector('.character-toolbar .page-badges');
        const [j, s] = [jump.getBoundingClientRect(), badge.querySelector('.page-badge-slot').getBoundingClientRect()];
        return { next: jump.nextElementSibling === badge, right: s.left >= j.right, middle: Math.abs((s.top + s.bottom) / 2 - (j.top + j.bottom) / 2), tall: s.height - j.height };
    });
    expect(place.next).toBe(true);
    expect(place.right).toBe(true);
    expect(place.middle, 'on the button\'s row').toBeLessThan(2);
    expect(place.tall, 'small: the button\'s height').toBeLessThanOrEqual(1);

    // Under the discussion's heading, and nowhere else.
    await page.locator('#discussion-section').scrollIntoViewIfNeeded();
    await expect(talk(page).locator('.page-badge-completeness')).toHaveText('Mostly Complete');
    await expect(talk(page).locator('.page-badge-step.is-on')).toHaveCount(4);
    await expect(talk(page).locator('.page-badge-step')).toHaveCount(5);
    await expect(talk(page).locator('.page-badge-name'), 'the completeness badge alone').toHaveCount(0);
    await expect(page.locator('.page-badge-completeness')).toHaveCount(1);
    expect(await talk(page).evaluate(row => row.previousElementSibling.matches('h2.discussion-title'))).toBe(true);

    const tip = page.locator('#wiki-frame-tooltip');
    await quality(page).locator('.page-badge-name').hover();
    await expect(tip).toHaveText('One of the best pages on the wiki.');
    await talk(page).locator('.page-badge-completeness').focus();
    await expect(tip).toHaveText('Every main section is written, with small gaps.');

    // The thread draws itself again (a new post, another page of it): the row stays, once.
    await page.evaluate(() => window.initPageDiscussions('crow_charmer', { heading: window.discussionPageRow() }));
    await expect(talk(page)).toHaveCount(1);
    await expect(talk(page).locator('.page-badge-completeness')).toHaveText('Mostly Complete');
    expect(errors).toEqual([]);
});

test('a completeness badge takes the Work In Progress banner\'s place, and a quality badge alone does not', async ({ page, context }) => {
    await openCharacter(page, { desc: { ...FIGHTER, pageBadges: { completeness: 'stub' } }, flags: { isWip: true, isMissingMedia: true } });
    await page.locator('#discussion-section').scrollIntoViewIfNeeded();
    await expect(talk(page).locator('.page-badge-step.is-on')).toHaveCount(1);
    await expect(page.locator('.page-badge-slot')).toHaveCount(0);
    await expect(bannerTitles(page)).toHaveText(['Media Missing']);
    // A WIP page is marked by its banner alone, which the badge takes the place of: the
    // sidebar lists it without a tag (wip-marks.spec.js).
    await expect(page.locator('#global-sidebar-nav a[href*="Crow_charmer"] .update-badge')).toHaveCount(0);

    const other = await context.newPage();
    await openCharacter(other, { desc: { ...FIGHTER, pageBadges: { quality: 'certified' } }, flags: { isWip: true } });
    await expect(quality(other).locator('.page-badge-name')).toHaveText('Certified Page');
    await expect(quality(other).locator('.page-badge-slot')).toHaveText('✓');
    await expect(other.locator('.page-badge-completeness')).toHaveCount(0);
    await other.locator('#discussion-section').scrollIntoViewIfNeeded();
    await expect(other.locator('#discussion-section .discussion-title')).toBeVisible();
    await expect(talk(other).locator('.page-badges'), 'no completeness badge under the heading').toHaveCount(0);
    await expect(talk(other).getByRole('button', { name: 'REPORT ISSUE' }), 'Report issue alone').toBeVisible();
    await expect(bannerTitles(other)).toHaveText(['Work In Progress']);
});

test('a thread that cannot load keeps the completeness badge under its heading', async ({ page }) => {
    await page.route('**/rest/v1/page_discussions**', route => route.fulfill({ status: 404, contentType: 'application/json', body: '{"code":"PGRST205","message":"no table"}' }));
    await openReader(page, { ...CROW, desc: { ...FIGHTER, pageBadges: { completeness: 'developing' } } });
    await page.locator('#discussion-section').scrollIntoViewIfNeeded();
    await expect(page.locator('#discussion-section .discussion-error')).toBeVisible();
    await expect(talk(page).locator('.page-badge-completeness')).toHaveText('Developing');
});

test('a system page has no discussion, so both stay beside its name, and a page with none is laid out as before', async ({ page, context }) => {
    const desc = { tabs: [{ tabId: 'one', tabLabel: 'One', sections: [{ sectionTitle: 'Words', layout: 'full', blocks: [words('Text.')] }] }] };
    const hud = { url: '/systems/hud/index.html', pageId: 'hud' };
    await openReader(page, { ...hud, desc: { ...desc, pageBadges: { quality: 'incredible', completeness: 'full' } } });
    await expect(page.locator('.home-main-header .page-title-row .page-badges .page-badge-name')).toHaveText('Incredible Page');
    await expect(page.locator('.home-main-header .page-title-row .page-badges .page-badge-step.is-on')).toHaveCount(5);
    const plain = await context.newPage();
    await openReader(plain, { ...hud, desc, flags: { isWip: true } });
    await expect(bannerTitles(plain)).toHaveText(['Work In Progress']);
    await expect(plain.locator('.page-title-row, .page-badges')).toHaveCount(0);
});

test('a badge nobody made is not drawn, and hides nothing', async ({ page }) => {
    for (const pageBadges of [{ quality: 'constructor', completeness: 'toString' }, { quality: '<img src=x>', completeness: 9 }, 'full', []]) {
        await openReader(page, { ...CROW, desc: { ...FIGHTER, pageBadges }, flags: { isWip: true } });
        await expect(bannerTitles(page)).toHaveText(['Work In Progress']);
        await expect(page.locator('.page-badges')).toHaveCount(0);
        await page.unrouteAll({ behavior: 'ignoreErrors' });
    }
});

test('on a phone, with three states beside them, both stay on the screen', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    const modes = [{ id: 'base', label: 'Base' }, { id: 'awake', label: 'Awakened Form' }, { id: 'ult', label: 'Ultimate' }];
    await openCharacter(page, { desc: { ...FIGHTER, pageBadges: { quality: 'boomcat', completeness: 'substantial' } }, frame: { m1s: [], skills: [], specials: [], modes } });
    await expect(page.locator('#character-mode-bar button')).toHaveCount(3);
    await expect(quality(page)).toBeVisible();
    const box = await quality(page).boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(360);
    await page.locator('#discussion-section').scrollIntoViewIfNeeded();
    const row = await talk(page).boundingBox();
    expect(row.x + row.width).toBeLessThanOrEqual(360);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

for (const theme of ['', 'light']) {
    test(`every badge's words read on the ${theme || 'default'} theme`, async ({ page }) => {
        // On a system page, where both are in one row with the name.
        const desc = { tabs: [{ tabId: 'one', tabLabel: 'One', sections: [{ sectionTitle: 'Words', layout: 'full', blocks: [words('Text.')] }] }] };
        await openReader(page, { url: '/systems/hud/index.html', pageId: 'hud', desc: { ...desc, pageBadges: { quality: 'boomcat', completeness: 'full' } }, settings: theme ? { theme } : {} });
        await expect(badges(page)).toBeVisible();
        const contrast = await page.evaluate(() => {
            const ctx = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
            const light = (colour) => {
                ctx.fillStyle = colour; ctx.fillRect(0, 0, 1, 1);
                const [r, g, b] = [...ctx.getImageData(0, 0, 1, 1).data].map(v => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
                return 0.2126 * r + 0.7152 * g + 0.0722 * b;
            };
            const ground = light(getComputedStyle(document.body).backgroundColor);
            const row = document.querySelector('.page-title-row');
            return Object.keys(window.PAGE_BADGES.quality).flatMap((quality) => {
                row.lastElementChild.replaceWith(window.pageBadgesEl({ quality, completeness: 'full' }));
                return ['.page-badge-name', '.page-badge-completeness'].map((part) => {
                    const ink = light(getComputedStyle(row.querySelector(part)).color);
                    return { quality, part, ratio: (Math.max(ink, ground) + 0.05) / (Math.min(ink, ground) + 0.05) };
                });
            });
        });
        expect(contrast).toHaveLength(6);
        contrast.forEach(({ quality, part, ratio }) => expect(ratio, `${quality} ${part}`).toBeGreaterThanOrEqual(4.5));
    });
}

for (const [name, notebook] of [['the new editor', true], ['the legacy editor', false]]) {
    test(`${name}: picking badges shows them, and they go out as one edit of their own`, async ({ page }) => {
        const errors = await openEditor(page, { notebook, desc: { ...FIGHTER, pageConfig: { words: [], houseStyle: 'Short.' } } });
        const config = await openPageConfig(page);
        const select = (kind) => config.locator(`#page-badge-${kind}`);
        const pick = async (kind, value) => {
            if (await select(kind).isVisible()) await select(kind).selectOption(value);
            else await pickOption(select(kind), value);
        };
        await expect(config.locator('.page-badges')).toHaveCount(0);
        await pick('quality', 'incredible');
        await expect(config.locator('.page-badge-name')).toHaveText('Incredible Page');
        await expect(config.locator('[data-badge-hint="quality"]')).toHaveText('Goes well beyond the Writing Guide.');
        await pick('completeness', 'developing');
        await expect(config.locator('.page-badge-step.is-on')).toHaveCount(2);
        expect(await deltas(page)).toEqual([{ scope: 'pageBadges', key: 'full', payload: { quality: 'incredible', completeness: 'developing' } }]);

        await pick('quality', '');
        await expect(config.locator('.page-badge-name')).toHaveCount(0);
        expect(await deltas(page)).toEqual([{ scope: 'pageBadges', key: 'full', payload: { completeness: 'developing' } }]);
        await pick('completeness', '');
        expect(await deltas(page), 'none picked is none changed').toEqual([]);
        expect(errors).toEqual([]);
    });
}

const rev = (over) => ({
    id: '00000000-0000-4000-8000-000000000001', status: 'pending', author_id: 'u-author', author_name: 'Someone',
    created_at: '2026-12-18T10:00:00Z', is_delta: true, qa_metadata: { changelog: 'An edit.', confidence: 'high', evidence: '' },
    supporters: [], opposers: [], ticket_chat: [], page_id: 'test_fighter', page_type: 'character',
    target_scope: 'pageBadges', target_key: 'full', delta_payload: { quality: 'boomcat', completeness: 'mostly' }, ...over,
});

test('a reviewer reads which badge a page is given, and which it had', async ({ page }) => {
    await openOverseer(page, [rev()], { test_fighter: { ...FIGHTER, pageBadges: { completeness: 'stub' } } }, { test_fighter: 'character' });
    await expect(page.locator('#queue-container .badge-patch-delta')).toHaveText('[PATCH: PAGE BADGES]');
    await review(page);
    await page.click('#btn-view-list');
    const list = page.locator('#admin-diff-container');
    await expect(list.locator('.diff-section-title')).toHaveText(['PAGE BADGES']);
    const lines = list.locator('li');
    await expect(lines.nth(0).locator('ins')).toHaveText(/Boomcat Featured/);
    await expect(lines.nth(0).locator('del')).toHaveText('None');
    await expect(lines.nth(1).locator('ins')).toHaveText(/Mostly Complete/);
    await expect(lines.nth(1).locator('del')).toHaveText('Stub');
});

test('approving a badge leaves the page\'s words, its banners and its text as they are', async ({ page }) => {
    await page.goto('/overseer.html', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof window.applyDeltaToData === 'function');
    const live = { ...FIGHTER, pageConfig: { words: [], houseStyle: 'Short.' }, pageBanners: [{ kind: 'outdated' }], modeData: { shrine: { overview: [] } } };
    const after = await page.evaluate(([live, r]) => window.applyDeltaToData(live, {}, r.target_scope, r.target_key, r.delta_payload).newDesc, [live, rev()]);
    expect(after).toEqual({ ...live, pageBadges: { quality: 'boomcat', completeness: 'mostly' } });
});

test('a past version in History has the badges and the banners it had, and none of the owner\'s', async ({ page }) => {
    const desc = { ...FIGHTER, pageBadges: { quality: 'certified' }, pageBanners: [{ kind: 'outdated' }] };
    await page.addInitScript(({ desc, row }) => {
        Object.defineProperty(window, 'supabase', {
            configurable: true, get() { return window.__lib; },
            set(lib) {
                window.__lib = lib;
                if (!lib || !lib.createClient || lib.__patched) return;
                lib.__patched = true;
                const orig = lib.createClient.bind(lib);
                lib.createClient = (...args) => {
                    const client = orig(...args);
                    client.auth.getSession = async () => ({ data: { session: null } });
                    const answer = (result) => { const c = { select: () => c, eq: () => c, in: () => c, order: () => c, limit: () => c, single: async () => result, maybeSingle: async () => result, then: (a, b) => Promise.resolve(result).then(a, b) }; return c; };
                    client.from = (table) => answer({ data: table === 'approved_revisions' ? [row]
                        : table === 'page_data' ? { page_id: 'crow_charmer', desc_data: { overview: [] }, frame_data: {} } : [], error: null });
                    client.rpc = async (name) => ({ data: name === 'get_page_after_revision' ? { desc_data: desc, frame_data: {} } : [], error: null });
                    return client;
                };
            },
        });
    }, { desc, row: rev({ page_id: 'crow_charmer', status: 'approved', approved_at: '2026-12-18T11:00:00Z' }) });
    await page.goto('/history.html?page=crow_charmer', { waitUntil: 'domcontentloaded' });
    const area = page.locator('#history-content-area');
    await expect(area.locator('.page-badge-name')).toHaveText('Certified Page', { timeout: 20000 });
    await expect(area.locator('.site-banner-title')).toHaveText(['Outdated Patch']);
    await expect(page.locator('#history-meta-card')).toContainText('Changed: Page Badges');
});
