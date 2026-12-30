// The new editor draws the site's two sidebars beside the page, the left one empty and
// the right one holding the page's contents (tests/notebook-nav.spec.js), so its column
// is as wide as a reader's and lines and Blocks beside each other fall as they will on
// the site. Compared with a reader's page at the same width, whose data requests are
// answered empty here, so no live content is read; the editor's page is a frozen
// fixture opened as the Playground's draft.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const CHARACTER = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'notebook-character-page.json'), 'utf8'));

async function openNotebook(page) {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript((desc) => {
        if (sessionStorage.getItem('nb-seeded')) return;
        sessionStorage.setItem('nb-seeded', '1');
        localStorage.removeItem('dsl_legacy_editor');
        localStorage.setItem('dsl_playground', JSON.stringify({
            timestamp: Date.now(), charId: 'playground', pageType: 'character', tabId: 'overview',
            desc_data: desc, frame_data: { m1s: [], skills: [], specials: [] },
        }));
    }, CHARACTER);
    await page.goto('/edit.html?playground', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('body.notebook-on .nb-cell[data-nb-section]');
    return errors;
}

const box = (page, sel) => page.locator(sel).first().evaluate(el => {
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.x), width: Math.round(r.width) };
});
// The sidebars, as drawn: each one's width, or null where there is none. The right one
// is the contents where they are drawn, and empty where they are not.
const sidebars = (page) => page.evaluate(() => {
    const main = document.querySelector('.live-preview-pane > .main-content');
    const side = (which) => {
        const cs = getComputedStyle(main, which);
        return cs.content === 'none' || cs.display === 'none' ? null : Math.round(parseFloat(cs.width));
    };
    const contents = main.querySelector(':scope > .nb-toc');
    const right = contents && contents.checkVisibility() ? Math.round(contents.getBoundingClientRect().width) : side('::after');
    return [side('::before'), right];
});

for (const width of [1024, 1400, 1920]) {
    test(`at ${width}px the page's column is a reader's, between the site's two sidebars drawn empty`, async ({ browser }) => {
        const reader = await browser.newPage({ viewport: { width, height: 900 } });
        await reader.route('**/rest/v1/**', route => route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
        await reader.goto('/characters/Boomcat/index.html', { waitUntil: 'domcontentloaded' });
        await reader.waitForSelector('.global-sidebar-left');
        const expected = {
            column: await box(reader, '.main-content-area'),
            sides: [(await box(reader, '.global-sidebar-left')).width, (await box(reader, '.local-sidebar-right')).width],
        };
        await reader.close();

        const page = await browser.newPage({ viewport: { width, height: 900 } });
        const errors = await openNotebook(page);
        expect(await box(page, '#standard-preview-container')).toEqual(expected.column);
        expect(await sidebars(page)).toEqual(expected.sides);
        // The left one empty, and the right one the contents alone.
        await expect(page.locator('.live-preview-pane .global-sidebar-left')).toHaveCount(0);
        await expect(page.locator('.live-preview-pane .local-sidebar-right')).toHaveCount(1);
        await expect(page.locator('.live-preview-pane .local-sidebar-right > *')).toHaveCount(2);
        await expect(page.locator('.live-preview-pane .local-sidebar-right #dynamic-toc')).toHaveCount(1);
        expect(errors).toEqual([]);
        await page.close();
    });
}

// How far the left sidebar's line runs from the top of the page, against where the page
// ends and where the screen does. The page's end is its last drawn part's: the column
// itself stretches to the height of the sidebar beside it. The right one is the
// contents, a reader's sidebar: as tall as the screen under the bar, and kept there.
const lines = (page) => page.evaluate(() => {
    const pane = document.querySelector('.live-preview-pane');
    const main = pane.querySelector(':scope > .main-content');
    const top = main.getBoundingClientRect().top;
    const drawn = Array.from(document.getElementById('standard-preview-container').children).filter(el => el.checkVisibility());
    const contents = main.querySelector(':scope > .nb-toc').getBoundingClientRect();
    return {
        sides: [Math.round(parseFloat(getComputedStyle(main, '::before').height))],
        contents: [contents.top - pane.querySelector('.nb-bar').getBoundingClientRect().bottom, pane.getBoundingClientRect().bottom - contents.bottom]
            .map(gap => Math.round(gap) || 0),
        page: Math.round(Math.max(...drawn.map(el => el.getBoundingClientRect().bottom)) - top),
        screen: Math.round(pane.getBoundingClientRect().bottom - top),
    };
});

test('the sidebars\' lines run to the end of a page taller than the screen, and to the bottom of the screen on a short one', async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 700 });
    const errors = await openNotebook(page);
    const long = await lines(page);
    expect(long.page, 'the page is taller than the screen').toBeGreaterThan(long.screen);
    long.sides.forEach(side => expect(side).toBeGreaterThanOrEqual(long.page));
    expect(long.contents).toEqual([0, 0]);
    await page.locator('.live-preview-pane').evaluate(el => { el.scrollTop = el.scrollHeight; });
    expect((await lines(page)).contents).toEqual([0, 0]);

    await page.setViewportSize({ width: 1400, height: 2400 });
    const short = await lines(page);
    expect(short.page, 'the page is shorter than the screen').toBeLessThan(short.screen);
    short.sides.forEach(side => expect(side).toBeGreaterThanOrEqual(short.screen));
    // Measured again once the pane has its new size.
    await expect.poll(async () => (await lines(page)).contents).toEqual([0, 0]);
    expect(errors).toEqual([]);
});

test('on a phone, where a reader\'s page has no sidebars, there are none', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const errors = await openNotebook(page);
    expect(await sidebars(page)).toEqual([null, null]);
    const scrolls = await page.evaluate(() => document.querySelector('.live-preview-pane').scrollWidth > document.querySelector('.live-preview-pane').clientWidth);
    expect(scrolls).toBe(false);
    expect(errors).toEqual([]);
});

test('the side by side takes the width without them, and they are back after it', async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
    const errors = await openNotebook(page);
    await page.locator('#nb-tool-menu + .manga-select-wrapper .manga-select-trigger').click();
    await page.locator('#nb-tool-menu + .manga-select-wrapper .manga-option').getByText('View Diff', { exact: true }).click();
    await expect(page.locator('#diff-view-container')).toBeVisible();
    expect(await sidebars(page)).toEqual([null, null]);
    await page.locator('#nb-exit-diff').click();
    await expect(page.locator('#diff-view-container')).toHaveCount(0);
    // The widths as drawn: each variable is a share of the window with a floor, not a number.
    expect(await sidebars(page)).toEqual(await page.evaluate(() => ['--sidebar-left-width', '--sidebar-right-width'].map(v => {
        const probe = document.createElement('div');
        probe.style.width = `var(${v})`;
        document.body.appendChild(probe);
        const width = Math.round(probe.getBoundingClientRect().width);
        probe.remove();
        return width;
    })));
    expect(errors).toEqual([]);
});
