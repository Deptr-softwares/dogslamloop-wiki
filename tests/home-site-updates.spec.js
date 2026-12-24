// The Main Dashboard's Site Updates column shows the four newest entries of the Update
// Log, newest first, and only as many as there are.
const { test, expect } = require('@playwright/test');

const entry = (n) => ({ date: `12/${10 + n}/2026`, type: 'site', title: `Update ${n}`, description: `Entry ${n}.`, changes: [], tableData: [] });

async function openHome(page, count) {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const changelogs = Array.from({ length: count }, (_, i) => entry(count - i));
    await page.route('**/data/updates.json*', route => route.fulfill({ json: { changelogs } }));
    await page.addInitScript(() => localStorage.setItem('umami.disabled', '1'));
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    return errors;
}

const titles = (page) => page.locator('#site-updates-dashboard .update-log-item .update-title');

test('the column shows the four newest updates', async ({ page }) => {
    const errors = await openHome(page, 6);
    await expect(titles(page)).toHaveText(['Update 6', 'Update 5', 'Update 4', 'Update 3']);
    expect(errors).toEqual([]);
});

test('with fewer than four, it shows those', async ({ page }) => {
    const errors = await openHome(page, 3);
    await expect(titles(page)).toHaveText(['Update 3', 'Update 2', 'Update 1']);
    expect(errors).toEqual([]);
});
