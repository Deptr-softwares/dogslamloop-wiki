// The real overseer.html as an admin, with the queue and the live pages answered here.
// `pages` ({ page_id: pageType }) are made up and added to the page list in flight, so
// no owner edit can change what a spec asserts. Clips are never fetched. `frames`
// ({ page_id: frame_data }) is for a page with moves or states.
const { expect } = require('@playwright/test');

async function openOverseer(page, rows, livePages, pages, frames = {}) {
    await page.route('**/*', route => route.request().resourceType() === 'media' ? route.abort() : route.fallback());
    await page.route('**/data/navigation.json*', async (route) => {
        // Null when the test is over before the list has arrived: there is nothing to answer.
        const nav = await route.fetch().then(response => response.json()).catch(() => null);
        if (!nav) return;
        const list = Object.values(nav).find(Array.isArray);
        for (const [pageId, pageType] of Object.entries(pages)) {
            list.push({ name: pageId, url: `others/${pageId}/index.html`, cms_config: { pageId, pageType } });
        }
        await route.fulfill({ json: nav });
    });
    await page.addInitScript(({ rows, livePages, frames }) => {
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
                            return chain((pageId) => ({ data: { desc_data: livePages[pageId], frame_data: frames[pageId] || { modes: [], m1s: [], skills: [], specials: [] }, tab_settings: null }, error: null }));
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
    }, { rows, livePages, frames });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/overseer.html', { waitUntil: 'networkidle' });
}

// Opens the nth ticket of the queue.
async function review(page, nth = 0) {
    await expect(page.locator('#queue-container .admin-review-btn').nth(nth)).toBeVisible({ timeout: 15000 });
    await page.locator('#queue-container .admin-review-btn').nth(nth).click();
}

module.exports = { openOverseer, review };
