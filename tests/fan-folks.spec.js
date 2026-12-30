// Fan Folks (style/own/fan-folks.css), the Style Shop's second style from the site: the
// navigation as menus across the top, the page and its side card in the middle, Rubik, and
// the character's name over the infobox. Frozen content, the real controls, and what the
// browser drew. Its contrast and its gate are in own-css.spec.js, the hooks it asks for in
// style-hooks.spec.js.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');
const { openReader } = require('./helpers/frozen-page');

const FAN_FOLKS = fs.readFileSync(path.join(__dirname, '..', 'style', 'own', 'fan-folks.css'), 'utf8').replace(/\r\n/g, '\n');
const words = text => ({ type: 'paragraph', content: [text], align: 'left' });
const DESC = {
    profile: { stats: [{ label: 'Archetype', value: 'Rushdown' }, { label: 'HP', value: '100' }], image: '' },
    overview: [{ type: 'heading', content: 'Walk in', level: 'h3' }, words('The third hit links into the skill when it is delayed.')],
    strategy: [], extras: [], matchups: [], counterplay: [],
};

async function open(page, { width = 1400, look = 'classic' } = {}) {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(c => localStorage.setItem('dsl_own_css', c), FAN_FOLKS);
    const errors = await openReader(page, { url: '/characters/Boomcat/index.html', pageId: 'boomcat', desc: DESC, settings: { ownCss: true, look, characterColors: true } });
    await expect(page.locator('#global-sidebar-nav .sidebar-group-header').first()).toBeAttached();
    await expect(page.locator('html')).toHaveAttribute('data-hooks', 'on');
    return errors;
}
const box = (page, selector) => page.locator(selector).first().evaluate(el => {
    const r = el.getBoundingClientRect();
    return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
});
const noSideScroll = page => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

for (const width of [1400, 1920]) {
    test(`at ${width} wide the navigation is a bar of menus across the top, over the page and its side card, lined up with them`, async ({ page }) => {
        const errors = await open(page, { width });
        const bar = await box(page, '#master-sidebar');
        const main = await box(page, '.main-content-area');
        const side = await box(page, '.local-sidebar-right');
        expect(await noSideScroll(page), 'nothing past the window\'s edge').toBe(0);
        const headers = page.locator('#global-sidebar-nav .sidebar-group-header');
        expect(await headers.count()).toBeGreaterThan(1);
        const under = await headers.evaluateAll(all => Math.max(...all.map(h => h.getBoundingClientRect().bottom)));
        expect(under, 'every group above the page').toBeLessThanOrEqual(main.top);
        expect(Math.abs(main.left - bar.left), 'the page starts where the bar does').toBeLessThan(1);
        expect(Math.abs(side.right - bar.right), 'the side card ends where the bar does').toBeLessThan(1);
        expect(side.left, 'the side card beside the page').toBeGreaterThanOrEqual(main.right - 1);
        expect(bar.left, 'in the middle of the window').toBeCloseTo(width - bar.right, 0);
        // Like the reference: the logo at the left, the name beside it, and the menus under the name.
        const logo = await box(page, '.sidebar-site-logo');
        const title = await box(page, '.sidebar-title-container');
        const first = await box(page, '#global-sidebar-nav .sidebar-group-header');
        expect(logo.right, 'the name beside the logo').toBeLessThanOrEqual(title.left);
        expect(title.bottom, 'the menus under the name').toBeLessThanOrEqual(first.top);
        expect(Math.abs(first.left - title.left), 'and lined up with it').toBeLessThan(2);
        expect(logo.bottom, 'the logo beside the menus as well').toBeGreaterThan(first.top);
        const contents = await box(page, '#dynamic-toc');
        expect(side.bottom - contents.bottom, 'the side card as tall as what is in it').toBeLessThan(40);

        // A group opens over the page, and what is in it can be pressed.
        await headers.first().click();
        const list = page.locator('#global-sidebar-nav .toc-list:not(.hidden)');
        await expect(list).toHaveCount(1);
        const drawn = await box(page, '#global-sidebar-nav .toc-list:not(.hidden)');
        expect(drawn.bottom, 'over the page').toBeGreaterThan(main.top);
        expect((await box(page, '.main-content-area')).top, 'which stays where it is').toBe(main.top);
        const onTop = await list.locator('.btn-nav').first().evaluate(el => {
            const r = el.getBoundingClientRect();
            const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
            return !!hit && (el === hit || el.contains(hit));
        });
        expect(onTop, 'its first link can be pressed').toBe(true);
        await page.keyboard.press('Escape');
        await expect(list).toHaveCount(0);
        expect(errors).toEqual([]);
    });
}

test('on a phone the navigation stays in its drawer, and nothing runs past the screen', async ({ page }) => {
    const errors = await open(page, { width: 390 });
    expect((await box(page, '#master-sidebar')).right, 'the drawer is shut, off the left edge').toBeLessThanOrEqual(0);
    await expect(page.locator('.mobile-top-bar')).toBeVisible();
    expect(await noSideScroll(page)).toBe(0);
    expect(errors).toEqual([]);
});

test('its words are drawn in Rubik, the site\'s own copy, and a reader\'s font pick still wins', async ({ page }) => {
    const asked = [];
    page.on('request', r => { if (r.url().includes('/fonts/')) asked.push(new URL(r.url()).pathname); });
    await open(page);
    await page.evaluate(() => document.fonts.ready);
    expect(await page.evaluate(() => document.fonts.check('16px Rubik'))).toBe(true);
    expect(await page.evaluate(() => [...document.fonts].some(f => f.family.replace(/["']/g, '') === 'Rubik' && f.status === 'loaded'))).toBe(true);
    expect(asked).toContain('/fonts/Rubik-Latin.woff2');
    const face = () => page.locator('.character-title').evaluate(el => getComputedStyle(el).fontFamily);
    expect(await face()).toMatch(/^"?Rubik"?,/);
    await page.evaluate(() => window.siteSettings.set('fontTitle', 'serif'));
    expect(await face(), 'the reader\'s pick').not.toMatch(/^"?Rubik/);
});

test('the infobox carries the character\'s name, from the site, in a color that reads on its white', async ({ page }) => {
    await open(page);
    const name = (await page.locator('.character-title').textContent()).trim();
    const card = page.locator('.profile-card').first();
    await expect.poll(() => card.evaluate(el => getComputedStyle(el, '::before').content)).toBe(`"${name}"`);
    const ratio = await card.evaluate(el => {
        const pen = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
        const light = css => {
            pen.fillStyle = css;
            pen.fillRect(0, 0, 1, 1);
            return [...pen.getImageData(0, 0, 1, 1).data].slice(0, 3).map(v => v / 255)
                .map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
                .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
        };
        const s = getComputedStyle(el, '::before');
        const [x, y] = [light(s.color), light(s.backgroundColor)].sort((p, q) => q - p);
        return (x + 0.05) / (y + 0.05);
    });
    expect(ratio).toBeGreaterThanOrEqual(4.5);
});
