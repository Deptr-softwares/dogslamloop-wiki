// The page column and the sidebars on wide screens and under zoom (Layout.css, the two
// sidebar width variables).
//
// The column took at most 1000px and centred itself between the sidebars, so a wide
// window showed an empty band beside it (230px each side at 1920px wide). Now it takes
// all the room between them, and each sidebar is a share of the window, so zooming out
// keeps the proportions and only the words change size; zooming in, a sidebar keeps its
// words' width rather than cutting them.
//
// Zoom is a smaller window in CSS pixels with a larger device scale, which is how a
// browser does it. The widths are read off the page, never written here: the floor is
// read as 15rem and 13.75rem in the browser.
const { test, expect } = require('@playwright/test');

const PAGES = ['/', '/characters/Honored_one/index.html'];

async function columns(page) {
    return page.evaluate(() => {
        const r = sel => document.querySelector(sel).getBoundingClientRect();
        const left = r('.global-sidebar-left');
        const right = r('.local-sidebar-right');
        const main = document.querySelector('.main-content-area');
        const m = main.getBoundingClientRect();
        const first = [...main.children].find(c => c.getBoundingClientRect().width > 0).getBoundingClientRect();
        const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
        return { width: window.innerWidth, left: left.width, leftEdge: left.right, right: right.width, rightEdge: right.left, mainLeft: m.left, mainRight: m.right, firstLeft: first.left, firstRight: first.right, pad: parseFloat(getComputedStyle(main).paddingLeft), rem };
    });
}

async function open(browser, width, scale, url) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: scale });
    const page = await context.newPage();
    await page.goto(url, { waitUntil: 'networkidle' });
    return { page, context };
}

for (const url of PAGES) {
    test(`${url}: on a wide window the column fills from sidebar to sidebar`, async ({ browser }) => {
        const { page, context } = await open(browser, 1920, 1, url);
        const c = await columns(page);
        expect(c.mainLeft).toBeCloseTo(c.leftEdge, 0);
        expect(c.mainRight).toBeCloseTo(c.rightEdge, 0);
        // Only the column's own padding between a sidebar and the content.
        expect(c.firstLeft - c.leftEdge).toBeCloseTo(c.pad, 0);
        expect(c.rightEdge - c.firstRight).toBeCloseTo(c.pad, 0);
        await context.close();
    });
}

test('zooming out keeps the sidebars the same share of the window', async ({ browser }) => {
    // One screen 2371px across at 150% scaling: 100% zoom, then 67%.
    const at100 = await open(browser, 1581, 1.5, '/');
    const a = await columns(at100.page);
    await at100.context.close();
    const at67 = await open(browser, 2371, 1, '/');
    const b = await columns(at67.page);
    await at67.context.close();

    expect(b.left / b.width).toBeCloseTo(a.left / a.width, 2);
    expect(b.right / b.width).toBeCloseTo(a.right / a.width, 2);
    // And they did grow, in CSS pixels, so the ratio is not the floor's.
    expect(b.left).toBeGreaterThan(a.left + 50);
});

test('zooming in, a sidebar keeps the width its words need', async ({ browser }) => {
    const { page, context } = await open(browser, 1188, 2, '/');
    const c = await columns(page);
    expect(c.left).toBeCloseTo(15 * c.rem, 0);
    expect(c.right).toBeCloseTo(13.75 * c.rem, 0);
    // Nothing in the sidebars runs out of them.
    const spills = await page.evaluate(() => [...document.querySelectorAll('.global-sidebar-left, .local-sidebar-right')]
        .filter(s => s.scrollWidth > s.clientWidth + 1).map(s => s.className));
    expect(spills).toEqual([]);
    await context.close();
});

test('a window 1400px wide looks as it did', async ({ browser }) => {
    const { page, context } = await open(browser, 1400, 1, '/');
    const c = await columns(page);
    expect(c.left).toBeCloseTo(15 * c.rem, 0);
    expect(c.right).toBeCloseTo(13.75 * c.rem, 0);
    expect(c.mainRight - c.mainLeft).toBeCloseTo(1400 - 15 * c.rem - 13.75 * c.rem, 0);
    await context.close();
});

test('a column with no sidebars beside it, as on a moved page notice, keeps its own width, centred', async ({ browser }) => {
    const { page, context } = await open(browser, 1920, 1, '/');
    const c = await page.evaluate(() => {
        document.body.className = 'site-body';
        document.body.innerHTML = '<main class="main-content-area"><p>' + 'A page has a new address. '.repeat(100) + '</p></main>';
        const main = document.querySelector('.main-content-area');
        const r = main.getBoundingClientRect();
        const s = getComputedStyle(main);
        return { width: r.width, left: r.left, right: window.innerWidth - r.right, content: r.width - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight) };
    });
    expect(c.content).toBeCloseTo(1000, 0);
    expect(c.left).toBeCloseTo(c.right, 0);
    await context.close();
});
