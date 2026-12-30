// What the site does for a reader's own stylesheet that CSS cannot (js/utility/style_hooks.js,
// v1.4), and Dusty's navigation, contents and phone bars, which are built on it. The owner's
// check-in of 2026-12-20: the navigation folded and opened over the page, the contents lit
// where the reader is, the phone's bars out of the way while scrolling down, and nothing
// moving. Frozen content, the real controls, and what the browser drew.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');
const { openReader } = require('./helpers/frozen-page');

const DUSTY = fs.readFileSync(path.join(__dirname, '..', 'style', 'own', 'dusty.css'), 'utf8').replace(/\r\n/g, '\n');
const long = n => ({ type: 'paragraph', content: [Array(n).fill('The third hit links into the skill when it is delayed.').join(' ')], align: 'left' });
const part = title => [{ type: 'heading', content: title, level: 'h3' }, long(45)];
const DESC = {
    profile: { stats: [], image: '' }, overview: [...part('Walk in'), ...part('Say "hello"')],
    strategy: [...part('Third part'), ...part('Fourth part')], extras: [], matchups: [], counterplay: [],
};

async function open(page, css, { settings = {}, phone = false, hooks = true } = {}) {
    await page.setViewportSize(phone ? { width: 390, height: 800 } : { width: 1400, height: 900 });
    await page.addInitScript(c => localStorage.setItem('dsl_own_css', c), css);
    const errors = await openReader(page, { url: '/characters/Boomcat/index.html', pageId: 'boomcat', desc: DESC, settings: { ownCss: !!css, characterColors: false, ...settings } });
    await expect(page.locator('#dynamic-toc a').nth(3)).toBeAttached();
    await expect(page.locator('#global-sidebar-nav .btn-nav').first()).toBeAttached();
    if (hooks) await expect(page.locator('html')).toHaveAttribute('data-hooks', 'on');
    return errors;
}

const menu = page => page.locator('#global-sidebar-nav');
const fold = page => page.locator('#btn-sidebar-collapse');
const marked = page => page.locator('#dynamic-toc a.is-in-view').allTextContents().then(list => list.map(t => t.trim()));
async function scrollBy(page, by) {
    await page.evaluate(async dy => {
        for (let i = 0; i < 8; i++) {
            window.scrollBy({ top: dy / 8, behavior: 'instant' });
            await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        }
    }, by);
}

test('the helper is asked for with a stylesheet and by nobody else, and a stylesheet taken off gives the navigation back', async ({ page }) => {
    const asked = [];
    page.on('request', r => { if (r.url().includes('style_hooks.js')) asked.push(new URL(r.url()).search); });
    await open(page, '', { hooks: false });
    expect(asked).toEqual([]);
    await expect(menu(page)).toBeVisible();

    await page.evaluate(css => { localStorage.setItem('dsl_own_css', css); window.siteSettings.set('ownCss', true); }, DUSTY);
    await expect(page.locator('html')).toHaveAttribute('data-hooks', 'on');
    await expect(menu(page), 'folded at once').toBeHidden();
    expect(asked, 'once, with the page\'s stamp').toEqual([expect.stringMatching(/^\?v=\w{8}$/)]);
    await page.evaluate(() => window.siteSettings.set('ownCss', false));
    await expect(menu(page)).toBeVisible();
    await expect(fold(page)).toHaveAttribute('aria-label', 'Collapse sidebar');
});

test('the helper arriving before the page has wired its button still folds the navigation, and never shows it open first', async ({ page }) => {
    // Wired late on purpose: the page's own file waits until the helper has run.
    let release;
    const helped = new Promise(r => { release = r; });
    await page.route('**/js/pages/core/page_shell.js*', async r => { await helped; await r.continue(); });
    await page.addInitScript(() => {
        window.__seen = [];
        const look = () => { const nav = document.getElementById('global-sidebar-nav'); if (nav && nav.childElementCount) window.__seen.push(getComputedStyle(nav).display); requestAnimationFrame(look); };
        requestAnimationFrame(look);
    });
    page.on('response', r => { if (r.url().includes('style_hooks.js')) r.finished().then(() => setTimeout(release, 300)); });
    await open(page, DUSTY);
    await expect(menu(page)).toBeHidden();
    await expect(fold(page)).toHaveAttribute('aria-label', 'Expand sidebar');
    await expect.poll(() => page.evaluate(() => window.__seen.length), 'frames with the navigation in them').toBeGreaterThan(5);
    expect([...new Set(await page.evaluate(() => window.__seen))], 'every frame it was drawn in').toEqual(['none']);
});

test('a stylesheet that asks for nothing changes nothing the navigation does', async ({ page }) => {
    await open(page, '.site-title { letter-spacing: 2px; }');
    await expect(menu(page)).toBeVisible();
    await page.mouse.click(700, 500);
    await page.keyboard.press('Escape');
    await expect(menu(page)).toBeVisible();
    await fold(page).click();
    await expect(menu(page)).toBeHidden();
});

for (const look of ['classic', 'default']) {
    test(`Dusty on ${look}: the navigation starts folded and opens over the page with every group open; a click outside or Escape closes it`, async ({ page }) => {
        const errors = await open(page, DUSTY, { settings: { look } });
        const strip = page.locator('#master-sidebar');
        await expect(menu(page)).toBeHidden();
        expect((await strip.boundingBox()).width).toBe(60);
        await expect(fold(page)).toHaveAttribute('aria-label', 'Expand sidebar');
        // Where the page is and how wide, not how tall: the live discussion under it loads
        // when the reader nears it, and on a slow machine its posts can land while the
        // menu opens (CI, 2026-12-24: 3410 px tall before, 7709 after, nothing moved).
        const where = async () => {
            const { x, y, width } = await page.locator('.main-content-area').boundingBox();
            return { x, y, width };
        };
        const before = await where();

        await fold(page).click();
        await expect(menu(page)).toBeVisible();
        await expect(fold(page)).toHaveAttribute('aria-expanded', 'true');
        expect(await where(), 'the page stays where it is').toEqual(before);
        expect(await menu(page).locator('.sidebar-group-header[aria-expanded="false"]').count(), 'a group still closed').toBe(0);
        for (const what of ['#site-search-input', '#global-sidebar-nav .btn-nav', '#dock-btn-auth', '#dock-btn-settings']) {
            const onTop = await page.locator(what).first().evaluate(el => { const r = el.getBoundingClientRect(); const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!hit && (el === hit || el.contains(hit)); });
            expect(onTop, `${what} can be pressed`).toBe(true);
        }
        // Icons alone are left in the strip, so each has to be there in both looks.
        expect(await strip.locator('#sidebar-dynamic-dock .btn-manga-icon').evaluateAll(els => els.filter(el => !el.getBoundingClientRect().width).length), 'a button with nothing in it').toBe(0);
        await expect(strip.getByRole('button', { name: 'Settings', exact: false }), 'and a name').toBeVisible();

        // A script of the page's own adding a stylesheet must not shut it.
        await page.evaluate(() => {
            document.head.appendChild(document.createElement('style'));
            return new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        });
        await expect(menu(page), 'it stays open').toBeVisible();

        await page.mouse.click(1200, 820);
        await expect(menu(page)).toBeHidden();
        await fold(page).click();
        await page.locator('#site-search-input').focus();
        await page.keyboard.press('Escape');
        await expect(menu(page)).toBeHidden();
        await expect(fold(page), 'the focus goes back to its button').toBeFocused();
        expect(errors).toEqual([]);
    });
}

test('the contents mark every section on screen as the page is scrolled, and name the one being read', async ({ page }) => {
    await open(page, DUSTY);
    const names = (await page.locator('#dynamic-toc a').allTextContents()).map(t => t.trim());
    const name = () => page.evaluate(() => document.documentElement.style.getPropertyValue('--section-now'));
    await expect.poll(() => marked(page), 'before anybody scrolls').not.toEqual([]);

    const at = async (text) => {
        await page.evaluate(t => {
            const link = [...document.querySelectorAll('#dynamic-toc a')].find(a => a.textContent.trim() === t);
            const y = document.getElementById(link.getAttribute('href').slice(1)).getBoundingClientRect().top + window.scrollY;
            window.scrollTo({ top: y - 60, behavior: 'instant' });
        }, text);
        await expect.poll(() => marked(page).then(list => list[0])).toBe(text);
    };
    await at('Say "hello"');
    expect(await name(), 'a quote in it ends no string').toBe('"Say \\"hello\\""');
    await expect(page.locator('#dynamic-toc a[aria-current="location"]')).toHaveCount(1);
    expect(await marked(page)).not.toContain(names[0]);
    expect(await marked(page), 'nor one still below the screen').not.toContain('Fourth part');
    const [lit, plain] = await page.evaluate(() => ['.is-in-view', ':not(.is-in-view)'].map(s => {
        document.getAnimations().forEach(a => { try { a.finish(); } catch (e) { /* endless */ } });
        const c = getComputedStyle(document.querySelector(`#dynamic-toc a${s}`));
        return [c.color, c.borderLeftColor];
    }));
    expect(lit[0], 'lit').not.toBe(plain[0]);
    expect(lit[1], 'with its bar').not.toBe(plain[1]);
    // The page ends before its heading can come to the top.
    await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
    await expect.poll(() => marked(page)).toContain('Fourth part');
    expect(await marked(page)).not.toContain('Say "hello"');
});

test('--site-motion: off stops what moves, jumps included, as the setting does', async ({ page }) => {
    await open(page, '.site-title { color: red; }');
    expect(await page.evaluate(() => window.scrollMotion())).toBe('smooth');
    await open(page, ':root { --site-motion: off; }');
    expect(await page.evaluate(() => [document.documentElement.classList.contains('reduce-motion'), window.scrollMotion()])).toEqual([true, 'auto']);
    // Another setting changed must not bring them back.
    await page.evaluate(() => window.siteSettings.set('theme', 'shadow'));
    expect(await page.evaluate(() => window.scrollMotion())).toBe('auto');
    await page.evaluate(() => window.siteSettings.set('ownCss', false));
    expect(await page.evaluate(() => window.scrollMotion()), 'and the stylesheet off does').toBe('smooth');
});

test('Dusty on a phone: the bars leave while the page is scrolled down and come back on the way up; both drawers can be read and pressed', async ({ page }) => {
    const errors = await open(page, DUSTY, { phone: true });
    const inSight = s => page.locator(s).evaluate(el => { const r = el.getBoundingClientRect(); return r.height > 0 && r.top < window.innerHeight && r.bottom > 0; });
    const bars = ['#mobile-bottom-bar', '#mobile-nav-toggle', '#mobile-menu-toggle'];
    for (const bar of bars) expect(await inSight(bar), `${bar} at the top`).toBe(true);
    await scrollBy(page, 900);
    for (const bar of bars) expect(await inSight(bar), `${bar} on the way down`).toBe(false);
    await scrollBy(page, -200);
    for (const bar of bars) expect(await inSight(bar), `${bar} on the way up`).toBe(true);

    // The contents: a card over its button, on a ground of its own (it was see-through).
    const card = page.locator('.local-sidebar-right');
    await expect(card).toBeHidden();
    await page.locator('#mobile-menu-toggle').click();
    await expect(card).toBeVisible();
    const ground = el => getComputedStyle(el).backgroundColor;
    expect(await card.evaluate(ground)).toMatch(/^rgb\(/);
    const link = page.locator('#dynamic-toc a').nth(1);
    const words = (await link.textContent()).trim();
    await link.click();
    await expect(card).toBeHidden();
    await expect.poll(() => marked(page)).toContain(words);

    await scrollBy(page, -120);
    await page.locator('#mobile-nav-toggle').click();
    const drawer = page.locator('#master-sidebar');
    expect(await drawer.evaluate(ground)).toMatch(/^rgb\(/);
    await expect(menu(page), 'the navigation is in it').toBeVisible();
    await menu(page).locator('.sidebar-group-header').first().click();
    await expect(menu(page).locator('.btn-nav').first()).toBeVisible();
    expect(errors).toEqual([]);
});

// --site-navigation: menus, which Fan Folks asks for: the navigation open, and its groups
// as menus that open one at a time.
const MENUS = ':root { --site-navigation: menus; }';
const groups = page => menu(page).locator('.sidebar-group-header');
const openGroups = page => groups(page).evaluateAll(all => all.map((h, i) => h.getAttribute('aria-expanded') === 'true' ? i : -1).filter(i => i >= 0));

test('menus keeps the navigation open with every group shut, opens one group at a time, and a click outside or Escape shuts it', async ({ page }) => {
    const errors = await open(page, '', { hooks: false });
    // A group the reader opened before the stylesheet is shut once it asks for menus.
    await groups(page).nth(1).click();
    expect(await openGroups(page)).toEqual([1]);
    await page.evaluate(css => { localStorage.setItem('dsl_own_css', css); window.siteSettings.set('ownCss', true); }, MENUS);
    await expect(page.locator('html')).toHaveAttribute('data-hooks', 'on');
    await expect(menu(page)).toBeVisible();
    await expect(fold(page)).toHaveAttribute('aria-label', 'Collapse sidebar');
    await expect.poll(() => openGroups(page)).toEqual([]);
    expect(await groups(page).count()).toBeGreaterThan(1);

    await groups(page).nth(0).click();
    expect(await openGroups(page)).toEqual([0]);
    await groups(page).nth(1).click();
    expect(await openGroups(page), 'the second shuts the first').toEqual([1]);
    await groups(page).nth(1).click();
    expect(await openGroups(page), 'and shuts itself').toEqual([]);

    // Inside an open menu it stays open; anywhere else shuts it.
    await groups(page).nth(0).click();
    await groups(page).nth(0).locator('xpath=following-sibling::ul').dispatchEvent('pointerdown');
    expect(await openGroups(page)).toEqual([0]);
    await page.mouse.click(700, 600);
    expect(await openGroups(page)).toEqual([]);

    await groups(page).nth(1).click();
    await groups(page).nth(1).locator('xpath=following-sibling::ul//a').first().focus();
    await page.keyboard.press('Escape');
    expect(await openGroups(page)).toEqual([]);
    await expect(groups(page).nth(1), 'the focus goes back to its group').toBeFocused();
    expect(errors).toEqual([]);
});

test('menus is for a wide screen: in a narrower window the groups open and shut as they always have', async ({ page }) => {
    await open(page, MENUS);
    await page.setViewportSize({ width: 800, height: 900 });
    // The window's new width reaches the page's scripts a frame or two later.
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    await groups(page).nth(0).evaluate(h => h.click());
    await groups(page).nth(1).evaluate(h => h.click());
    expect(await openGroups(page)).toEqual([0, 1]);
});

test('the page\'s name is --page-title, and a character page\'s color is --page-color in either look, unless Character colors is off', async ({ page }) => {
    const value = name => page.evaluate(n => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), name);
    await open(page, '.x { }', { settings: { characterColors: true, look: 'classic' } });
    const name = (await page.locator('.character-title').textContent()).trim();
    await expect.poll(() => value('--page-title')).toBe(`"${name}"`);
    const color = await page.evaluate(n => window.CHARACTER_COLORS[n], name);
    expect(color, 'the character has a color').toBeTruthy();
    expect((await value('--page-color')).toLowerCase()).toBe(color.toLowerCase());
    await page.evaluate(() => window.siteSettings.set('look', 'default'));
    expect((await value('--page-color')).toLowerCase()).toBe(color.toLowerCase());
    await page.evaluate(() => window.siteSettings.set('characterColors', false));
    expect(await value('--page-color')).toBe('');
});
