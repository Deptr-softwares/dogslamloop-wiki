// Gallery and tool pages, and a character's Gallery tab, in the Overseer's three
// views. A gallery page used to draw as a character page (both sides of DIFF VIEW
// read "Character Overview has not been written yet"), and the Gallery tab was
// drawn once per page, so DIFF VIEW showed it blank and PENDING SUBMISSION showed
// whichever version came first.
//
// The real overseer.html as an admin, with the queue and the live page answered
// here. The pages are made up and added to the page list in flight, so no owner
// edit can change what is asserted. Clips are never fetched.
const { test, expect } = require('@playwright/test');

const PAGES = { test_gallery: 'gallery', test_tool: 'tool', test_fighter: 'character' };

const item = (name, note) => ({ name, src: `https://example.test/${name}.mp4`, alt: name, note, tags: [] });

const rev = (id, over) => ({
    id: `00000000-0000-4000-8000-00000000000${id}`,
    status: 'pending', author_id: 'u-author', author_name: 'Someone', created_at: `2026-12-18T10:0${id}:00Z`,
    is_delta: true, qa_metadata: { changelog: 'An edit.', confidence: 'high', evidence: '' },
    supporters: [], opposers: [], ticket_chat: [],
    ...over,
});

// A gallery page draws A-Z, as its readers see it.
const GALLERY_LIVE = { intro: [], items: [item('wave', 'Hello there'), item('sit', 'Takes a seat')] };
const galleryRev = rev(1, {
    page_id: 'test_gallery', page_type: 'gallery',
    target_scope: 'gallery_item', target_key: 'wave', delta_payload: item('wave', 'Hello friend'),
});
const FIGHTER_LIVE = {
    profile: { name: 'Test Fighter', archetype: 'Rushdown', image: '' },
    playstyle: {}, overview: [{ type: 'paragraph', content: 'Fights.' }], strategy: [], extras: [],
    matchups: [], counterplay: [], starterGuide: [],
    comboIntro: [], comboGroups: [], comboList: [], techIntro: [], techGroups: [], techList: [],
    moveStrategies: {}, modeData: {},
    gallery: [item('wall', 'Corner only'), item('idle', 'Stands')],
};
const fighterRev = rev(2, {
    page_id: 'test_fighter', page_type: 'character',
    target_scope: 'charGalleryItem', target_key: 'wall', delta_payload: item('wall', 'Midscreen too'),
});
const TOOL_LIVE = { intro: [{ type: 'paragraph', content: 'Paste an ID below.' }], notes: [], tool: { url: 'https://example.test/tool', embed: false } };
const toolRev = rev(3, {
    page_id: 'test_tool', page_type: 'tool',
    target_scope: 'intro', target_key: 'full', delta_payload: [{ type: 'paragraph', content: 'Paste a skill ID below.' }],
});

async function openOverseer(page, rows, livePages) {
    await page.route('**/*', route => route.request().resourceType() === 'media' ? route.abort() : route.fallback());
    await page.route('**/data/navigation.json*', async (route) => {
        const response = await route.fetch();
        const nav = await response.json();
        const list = Object.values(nav).find(Array.isArray);
        for (const [pageId, pageType] of Object.entries(PAGES)) {
            list.push({ name: pageId, url: `others/${pageId}/index.html`, cms_config: { pageId, pageType } });
        }
        await route.fulfill({ response, json: nav });
    });
    await page.addInitScript(({ rows, livePages }) => {
        Object.defineProperty(window, 'supabase', {
            configurable: true,
            get() { return window.__lib; },
            set(lib) {
                window.__lib = lib;
                if (!lib || !lib.createClient || lib.__patched) return;
                lib.__patched = true;
                const orig = lib.createClient.bind(lib);
                lib.createClient = (...args) => {
                    const client = orig(...args);
                    client.auth.getSession = async () => ({ data: { session: { user: { id: 'u-staff', email: 'staff@example.com' }, access_token: 'tok' } } });
                    const chain = (answer) => {
                        let pageId = null;
                        const c = {
                            select() { return c; }, in() { return c; }, order() { return c; }, limit() { return c; },
                            eq(column, value) { if (column === 'page_id') pageId = value; return c; },
                            single: async () => answer(pageId), maybeSingle: async () => answer(pageId),
                            then(resolve, reject) { return Promise.resolve(answer(pageId)).then(resolve, reject); },
                        };
                        return c;
                    };
                    client.from = (table) => {
                        if (table === 'user_roles') return chain(() => ({ data: [{ role: 'admin' }], error: null }));
                        if (table === 'pending_revisions') return chain(() => ({ data: rows.map(r => ({ ...r })), error: null }));
                        if (table === 'page_data') {
                            return chain((pageId) => ({ data: { desc_data: livePages[pageId], frame_data: { modes: [], m1s: [], skills: [], specials: [] }, tab_settings: null }, error: null }));
                        }
                        return chain(() => ({ data: [], error: null }));
                    };
                    const channel = { on() { return channel; }, subscribe() { return channel; } };
                    client.channel = () => channel;
                    client.removeChannel = () => {};
                    return client;
                };
            },
        });
    }, { rows, livePages });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/overseer.html', { waitUntil: 'networkidle' });
}

async function review(page, nth = 0) {
    await expect(page.locator('#queue-container .admin-review-btn').nth(nth)).toBeVisible({ timeout: 15000 });
    await page.locator('#queue-container .admin-review-btn').nth(nth).click();
}

const left = (page) => page.locator('.sbs-col-left');
const right = (page) => page.locator('.sbs-col-right');
const shownNotes = (page) => page.locator('#tab-overview .gallery-card-note, #tab-gallery:not(.hidden) .gallery-card-note');

test('a gallery page\'s item opens side by side, its old note struck and its new one green', async ({ page }) => {
    await openOverseer(page, [galleryRev], { test_gallery: GALLERY_LIVE });
    await review(page);

    await expect(right(page).locator('.gallery-card')).toHaveCount(2, { timeout: 15000 });
    await expect(left(page).locator('.gallery-card-name')).toHaveText(['sit', 'wave']);
    await expect(left(page).locator('del')).toHaveText(['there']);
    await expect(right(page).locator('ins')).toHaveText(['friend']);
    await expect(page.locator('.sbs-count')).toHaveText('1 change on this tab');
    // No tab strip: a gallery page has no tabs.
    await expect(page.locator('#preview-tab-nav')).toBeHidden();
    await expect(page.locator('.sbs-col-left', { hasText: 'Character Overview' })).toHaveCount(0);
});

test('a gallery page\'s PENDING SUBMISSION and LIVE VERSION each draw their own items', async ({ page }) => {
    await openOverseer(page, [galleryRev], { test_gallery: GALLERY_LIVE });
    await review(page);
    await expect(right(page).locator('.gallery-card')).toHaveCount(2, { timeout: 15000 });

    await page.click('#btn-view-pending');
    await expect(shownNotes(page)).toHaveText(['Takes a seat', 'Hello friend']);
    await page.click('#btn-view-live');
    await expect(shownNotes(page)).toHaveText(['Takes a seat', 'Hello there']);
    await page.click('#btn-view-pending');
    await expect(shownNotes(page)).toHaveText(['Takes a seat', 'Hello friend']);
});

test('a character\'s Gallery item draws on both sides of DIFF VIEW, and each plain view draws its own', async ({ page }) => {
    await openOverseer(page, [fighterRev], { test_fighter: FIGHTER_LIVE });
    await review(page);

    await expect(page.locator('#nav-gallery')).toHaveClass(/active/, { timeout: 15000 });
    await expect(right(page).locator('.gallery-card')).toHaveCount(2, { timeout: 15000 });
    await expect(left(page).locator('.gallery-card')).toHaveCount(2);
    await expect(left(page).locator('del')).toHaveText(['Corner only']);
    await expect(right(page).locator('ins')).toHaveText(['Midscreen too']);

    await page.click('#btn-view-pending');
    await expect(page.locator('#tab-gallery .gallery-card-note')).toHaveText(['Midscreen too', 'Stands']);
    await page.click('#btn-view-live');
    await expect(page.locator('#tab-gallery .gallery-card-note')).toHaveText(['Corner only', 'Stands']);
});

test('a tool page\'s intro opens side by side as its readers see the page', async ({ page }) => {
    await openOverseer(page, [toolRev], { test_tool: TOOL_LIVE });
    await review(page);

    await expect(right(page).locator('ins')).toHaveText(['a skill'], { timeout: 15000 });
    await expect(left(page)).toContainText('Paste an ID below.');
    await expect(right(page).locator('.tool-launch-btn')).toBeVisible();
    await expect(page.locator('#preview-tab-nav')).toBeHidden();
});

test('a character page after a gallery page gets its tab strip back, and no gallery is left behind', async ({ page }) => {
    await openOverseer(page, [galleryRev, fighterRev], { test_gallery: GALLERY_LIVE, test_fighter: FIGHTER_LIVE });
    const galleryRow = page.locator('#queue-container .admin-review-btn').nth(0);
    await review(page, 0);
    await expect(right(page).locator('.gallery-card')).toHaveCount(2, { timeout: 15000 });
    await page.click('#btn-view-pending');
    await expect(page.locator('#tab-overview .gallery-shell')).toHaveCount(1);

    if (!(await galleryRow.isVisible())) await page.locator('#queue-toggle').click();
    await review(page, 1);
    await expect(page.locator('#preview-tab-nav')).toBeVisible({ timeout: 15000 });
    await page.click('#btn-view-pending');
    await page.locator('#nav-overview').click();
    await expect(page.locator('#tab-overview')).toContainText('Fights.');
    await expect(page.locator('#tab-overview .gallery-shell')).toHaveCount(0);
});

// A submission of the whole page opens on PENDING SUBMISSION with no tab of its
// own to open on, so the strip's last tab would hide the page.
const galleryWholeRev = rev(4, {
    page_id: 'test_gallery', page_type: 'gallery', is_delta: false,
    target_scope: null, target_key: null, delta_payload: null,
    desc_data: { intro: [], items: [item('wave', 'Hello friend'), item('sit', 'Takes a seat')] }, frame_data: {},
});

test('a whole gallery page after a character page left on its Gallery tab still shows its cards', async ({ page }) => {
    await openOverseer(page, [fighterRev, galleryWholeRev], { test_gallery: GALLERY_LIVE, test_fighter: FIGHTER_LIVE });
    await review(page, 0);
    await expect(page.locator('#nav-gallery')).toHaveClass(/active/, { timeout: 15000 });

    if (!(await page.locator('#queue-container .admin-review-btn').nth(1).isVisible())) await page.locator('#queue-toggle').click();
    await review(page, 1);
    await expect(page.locator('#tab-overview .gallery-card-note')).toHaveText(['Takes a seat', 'Hello friend'], { timeout: 15000 });
    await expect(page.locator('#tab-overview .gallery-card').first()).toBeVisible();
});
