// The editor's own colors (Config > Editor > Colors, v1.4). The owner's list: "Editor page
// custom coloring, similar to the custom coloring in the reader site right now (fully
// custom background colors, color tones?, idk)"; the pick: its own, in Config, each the
// site's until changed. Driven through the real Config in both editors.
const { test, expect } = require('@playwright/test');
const { openEditor } = require('./helpers/frozen-page');
const { pickOption } = require('./helpers/site-dropdown');

const DESC = { profile: { stats: [], image: '' }, overview: [{ type: 'paragraph', content: ['One.'], align: 'left' }], strategy: [], extras: [], matchups: [], counterplay: [] };

async function open(page, { notebook = true, settings = {}, phone = false } = {}) {
    await page.addInitScript((s) => {
        if (!localStorage.getItem('dsl_site_settings')) localStorage.setItem('dsl_site_settings', JSON.stringify({ motionOff: true, ...s }));
        new MutationObserver((_, obs) => {
            if (!document.body) return;
            window.__groundAtBody = getComputedStyle(document.documentElement).getPropertyValue('--bg-main').trim();
            obs.disconnect();
        }).observe(document, { childList: true, subtree: true });
    }, settings);
    return openEditor(page, { notebook, desc: DESC, phone });
}

const section = page => page.locator('[data-config-section="colors"]');
const list = (page, name) => section(page).locator(`select[aria-label="${name}"]`);
async function openConfig(page) {
    await page.locator('#btn-editor-config').click();
    await expect(list(page, 'Background')).toBeAttached();
}
const role = (page, name) => page.evaluate(n => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), name);
const theme = page => page.evaluate(() => document.documentElement.getAttribute('data-theme'));

for (const notebook of [true, false]) {
    test(`in the ${notebook ? 'new' : 'legacy'} editor a picked theme is the editor's alone, at once and before the page is drawn, and "Same as the site" gives it back`, async ({ page }) => {
        const errors = await open(page, { notebook, settings: { theme: 'light', accent: 'red', background: 'teal' } });
        await openConfig(page);
        expect(await theme(page), 'the site\'s until picked').toBe('light');
        for (const name of ['Theme', 'Color tone', 'Background']) await expect(list(page, name)).toHaveValue('site');

        await pickOption(list(page, 'Theme'), 'shadow');
        expect(await theme(page)).toBe('shadow');
        expect(await role(page, '--bg-main'), 'its own ground, not the site\'s Background').toBe('#000');
        expect(await role(page, '--accent-blue')).toBe('#8ab4f8');
        await expect(list(page, 'Background')).toHaveValue('');

        await pickOption(list(page, 'Color tone'), 'pink');
        expect(await role(page, '--accent-blue')).toBe('hsl(325, 85%, 72%)');

        await page.reload({ waitUntil: 'domcontentloaded' });
        expect(await page.evaluate(() => window.__groundAtBody), 'before the page is drawn').toBe('#000');
        for (const url of ['/privacy-policy.html', '/tier-editor.html', '/overseer.html']) {
            await page.goto(url, { waitUntil: 'domcontentloaded' });
            expect(await theme(page), url).toBe('light');
            expect(await role(page, '--accent-blue'), url).toBe('hsl(0, 85%, 68%)');
        }

        await openEditor(page, { notebook, desc: DESC });
        await openConfig(page);
        await expect(list(page, 'Theme')).toHaveValue('shadow');
        await pickOption(list(page, 'Theme'), 'site');
        expect(await theme(page)).toBe('light');
        expect(await role(page, '--accent-blue')).toBe('hsl(0, 85%, 68%)');
        await expect(list(page, 'Color tone')).toHaveValue('site');
        expect(errors).toEqual([]);
    });
}

test('Your own colors: four pickers of the editor\'s own, apart from the site\'s, that read', async ({ page }) => {
    await open(page, { settings: { theme: 'brown-paper', textColor: 'mint' } });
    await openConfig(page);
    await expect(section(page).locator('.site-setting-colors')).toHaveCount(0);
    await pickOption(list(page, 'Theme'), 'custom-editor');
    const input = name => section(page).locator(`.site-setting-color input[aria-label="${name}"]`);
    await expect(input('Page'), 'from the colors on the page').toHaveValue('#eadfc8');
    const pick = (name, color) => input(name).evaluate((el, c) => { el.value = c; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); }, color);
    await pick('Page', '#101c30');
    await expect(section(page).getByRole('status')).toContainText('Panels are drawn darker');
    await pick('Panels', '#18263e');
    await pick('Text', '#202020');
    await expect(section(page).getByRole('status')).toHaveText('Text is drawn lighter than you picked, so it reads.');
    expect(await role(page, '--bg-main')).toBe('#101c30');
    expect(await page.evaluate(() => document.documentElement.hasAttribute('data-text-color')), 'the site\'s Text color would hide the picked one').toBe(false);

    await page.reload({ waitUntil: 'domcontentloaded' });
    expect(await page.evaluate(() => window.__groundAtBody)).toBe('#101c30');
    await page.goto('/privacy-policy.html', { waitUntil: 'domcontentloaded' });
    expect(await theme(page)).toBe('brown-paper');
    expect(await page.evaluate(() => window.siteSettings.get('colors')), 'the site\'s own colors are not touched').toBe('');
});

test('the color of the character being edited gives way to the editor\'s own, and comes back with the site\'s', async ({ page }) => {
    await open(page);
    const character = () => page.evaluate(() => {
        const title = document.querySelector('.character-title') || document.body.appendChild(Object.assign(document.createElement('div'), { className: 'character-title hidden' }));
        title.textContent = 'Testchar';
        window.CHARACTER_COLORS.Testchar = 'rgb(10, 200, 90)';
        window.applyCharacterTheme();
    });
    await character();
    expect(await role(page, '--accent-blue'), 'setup: the character\'s').toBe('rgb(10, 200, 90)');
    await openConfig(page);
    await pickOption(list(page, 'Background'), 'navy');
    expect(await role(page, '--accent-blue')).not.toBe('rgb(10, 200, 90)');
    expect(await role(page, '--tone-h')).toBe('222');
    await pickOption(list(page, 'Background'), 'site');
    expect(await role(page, '--accent-blue')).toBe('rgb(10, 200, 90)');
});

test('a theme that cannot load says so in Config, and on a phone every list fits its row', async ({ page }) => {
    await open(page, { phone: true });
    await openConfig(page);
    await page.route(/\/style\/themes\//, r => r.abort());
    await pickOption(list(page, 'Theme'), 'light-blue');
    await expect(section(page).getByRole('status')).toContainText('could not load');
    expect(await theme(page)).toBe(null);
    await page.unroute(/\/style\/themes\//);
    await pickOption(list(page, 'Theme'), 'custom-editor');
    const over = await section(page).evaluate(s => {
        const edge = s.getBoundingClientRect().right + 1;
        return [...s.querySelectorAll('*')].filter(el => el.checkVisibility() && el.getBoundingClientRect().right > edge).map(el => el.className);
    });
    expect(over).toEqual([]);
});
