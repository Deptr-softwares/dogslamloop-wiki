// The Custom tab's own colors (Site Settings, v1.4): four pickers, Page, Panels, Text and
// Accent, in place of a theme. The rest follows from them, and what would not read is
// moved until it does, with a line that says so. Every check drives the real box or reads
// what the browser drew.
const { test, expect } = require('@playwright/test');

const PAGE = '/privacy-policy.html';

async function open(page, settings = {}, url = PAGE) {
    await page.addInitScript(s => {
        if (!localStorage.getItem('dsl_site_settings')) localStorage.setItem('dsl_site_settings', JSON.stringify({ motionOff: true, ...s }));
        // The ground at the moment <body> arrives: anything later shows Dark first.
        new MutationObserver((_, obs) => {
            if (!document.body) return;
            window.__groundAtBody = getComputedStyle(document.documentElement).getPropertyValue('--bg-main').trim();
            obs.disconnect();
        }).observe(document, { childList: true, subtree: true });
    }, settings);
    await page.goto(url, { waitUntil: 'networkidle' });
}

async function openCustom(page) {
    await page.locator('#dock-btn-settings').click();
    await page.locator('#site-settings-overlay').getByRole('tab', { name: 'Custom' }).click();
}

const picker = (page, name) => page.locator(`.site-setting-color input[aria-label="${name}"]`);

// What the browser's own color box does when a color is picked in it.
const pick = (page, name, color) => picker(page, name).evaluate((el, c) => {
    el.value = c;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
}, color);

const role = (page, name) => page.evaluate(n => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), name);
const ground = page => page.evaluate(() => {
    // A change of color still takes a frame with animations off.
    document.getAnimations().forEach(a => { try { a.finish(); } catch (e) { /* endless */ } });
    return getComputedStyle(document.body).backgroundColor;
});

test('the pickers start from the theme on the page, and the first color picked turns own colors on, over the theme and the swatches', async ({ page }) => {
    await open(page, { theme: 'brown-paper', accent: 'red' });
    await openCustom(page);
    const tick = page.locator('#site-setting-own-colors');
    await expect(tick).not.toBeChecked();
    await expect(picker(page, 'Page')).toHaveValue('#eadfc8');
    await expect(picker(page, 'Text')).toHaveValue('#3d3024');

    await pick(page, 'Page', '#10241c');
    await expect(tick).toBeChecked();
    expect(await ground(page)).toBe('rgb(16, 36, 28)');
    await pick(page, 'Accent', '#ffb454');
    expect(await role(page, '--accent-blue'), 'the picked accent, not the red swatch').toBe('#ffb454');

    await page.getByRole('tab', { name: 'Colors' }).click();
    await expect(page.locator('[data-setting="theme"]:checked')).toHaveCount(0);
    await expect(page.locator('#site-setting-own-note')).toBeVisible();
    await expect(page.locator('#site-setting-swatches-accent input:checked')).toHaveAttribute('aria-label', 'Site Current Default');
    // A swatch picked afterwards draws over them.
    await page.locator('#site-setting-swatches-accent input[value="teal"]').check();
    expect(await role(page, '--accent-blue')).toBe('hsl(178, 60%, 50%)');
    expect(await ground(page)).toBe('rgb(16, 36, 28)');
});

test('own colors are drawn before the page is, on every page, and unticked the theme from before comes back', async ({ page }) => {
    const missing = [];
    page.on('response', r => { if (r.status() === 404) missing.push(r.url()); });
    await open(page, { theme: 'light' });
    await openCustom(page);
    await pick(page, 'Page', '#203040');
    await pick(page, 'Text', '#fafafa');
    for (const url of ['/terms.html', '/edit.html', '/overseer.html']) {
        await page.goto(url, { waitUntil: 'domcontentloaded' });
        expect(await page.evaluate(() => window.__groundAtBody), url).toBe('#203040');
    }
    await page.goto(PAGE, { waitUntil: 'networkidle' });
    await openCustom(page);
    await expect(picker(page, 'Page'), 'the pickers remember').toHaveValue('#203040');
    await expect(picker(page, 'Text')).toHaveValue('#fafafa');

    await page.getByRole('tab', { name: 'Colors' }).click();
    await page.locator('#site-setting-theme-light').check();
    await page.getByRole('tab', { name: 'Custom' }).click();
    await expect(page.locator('#site-setting-own-colors'), 'a picked theme takes over').not.toBeChecked();
    await page.locator('#site-setting-own-colors').check();
    expect(await ground(page)).toBe('rgb(32, 48, 64)');
    await page.locator('#site-setting-own-colors').uncheck();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    expect(missing.filter(u => u.includes('/style/')), 'own colors have no file to ask for').toEqual([]);
});

test('a color text could not be read in is moved, and the box says which', async ({ page }) => {
    await open(page);
    await openCustom(page);
    const note = page.locator('#site-setting-own [role="status"]');
    await pick(page, 'Page', '#10241c');
    await expect(note).toBeEmpty();
    await pick(page, 'Text', '#2a2a2a');
    await expect(note).toHaveText('Text is lighter for this customization choice.');
    await pick(page, 'Panels', '#f0f0f0');
    await expect(note).toContainText('Panels are drawn darker than the text in them.');
    await expect(picker(page, 'Panels'), 'the pick itself stays').toHaveValue('#f0f0f0');
    await pick(page, 'Panels', '#17342a');
    await pick(page, 'Text', '#e4f2ea');
    await expect(note).toBeEmpty();

    // A page dark text reads on turns each note the other way.
    await pick(page, 'Page', '#f4f0e6');
    await pick(page, 'Panels', '#fbf8f1');
    await pick(page, 'Text', '#d6d6d6');
    await expect(note).toHaveText('Text is darker for this customization choice.');
    await pick(page, 'Panels', '#202020');
    await expect(note).toContainText('Panels are drawn lighter than the text in them.');
    // A grey between the two is moved itself: one ground, so "is" and "it".
    await pick(page, 'Panels', '#fbf8f1');
    await pick(page, 'Text', '#1a1a1a');
    await pick(page, 'Page', '#8a8a8a');
    await expect(note).toHaveText('Page is drawn lighter than the text in it.');
});

test('every text reads at 4.5:1 on both grounds, whatever four colors are picked, with or without a Color tone', async ({ page }) => {
    await open(page);
    await openCustom(page);
    const low = await page.evaluate(() => {
        // The extremes, and colors from a fixed seed.
        let seed = 11;
        const next = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
        const any = () => `#${[0, 0, 0].map(() => Math.floor(next() * 256).toString(16).padStart(2, '0')).join('')}`;
        const ends = ['#000000', '#ffffff', '#808080', '#ff0000', '#00ff00', '#0000ff', '#ffff00', '#00ffff', '#ff00ff'];
        const sets = [];
        for (const a of ends) for (const b of ends) sets.push([a, b, ends[sets.length % 9], ends[(sets.length * 2 + 1) % 9]]);
        for (let i = 0; i < 150; i++) sets.push([any(), any(), any(), any()]);

        const pen = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
        const channels = css => {
            pen.fillStyle = css;
            pen.fillRect(0, 0, 1, 1);
            return [...pen.getImageData(0, 0, 1, 1).data].slice(0, 3);
        };
        const light = css => {
            return channels(css).map(v => v / 255)
                .map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
                .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
        };
        const ratio = (a, b) => { const [x, y] = [light(a), light(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
        const TEXTS = ['--text-primary', '--text-white', '--text-muted', '--grey-88', '--grey-d1', '--grey-text', '--accent-text', '--accent-hover-text', '--accent-yellow-text', '--red-text', '--green-text', '--yellow-text', '--purple-text'];
        // One element a role, read together: each set restyles the page once. With no
        // transition: animations off still gives every element one of a frame.
        const ROLES = [...TEXTS, '--bg-main', '--bg-secondary', '--character-ink', '--accent-blue'];
        document.body.replaceChildren(...ROLES.map(name => { const i = document.createElement('i'); i.style.cssText = `color: var(${name}); transition: none`; return i; }));
        const read = () => Object.fromEntries(ROLES.map((name, i) => [name, getComputedStyle(document.body.children[i]).color]));
        const found = [];
        for (const set of sets) {
            window.keepOwnColors('custom', set.join(' '));
            for (const accent of ['', 'purple', 'yellow']) {
                window.siteSettings.set('accent', accent);
                window.siteSettings.set('theme', 'custom');
                const drawn = read();
                const red = channels(drawn['--red-text']);
                if (Math.max(...red) - Math.min(...red) < 25) found.push(`${set} ${accent}: red text is a grey`);
                const inkOn = ratio(drawn['--character-ink'], drawn['--accent-blue']);
                if (inkOn < 4.5) found.push(`${set} ${accent}: ink on the accent ${inkOn.toFixed(2)}`);
                for (const text of TEXTS) for (const on of ['--bg-main', '--bg-secondary']) {
                    const r = ratio(drawn[text], drawn[on]);
                    if (r < 4.5) found.push(`${set} ${accent}: ${text} on ${on} ${r.toFixed(2)}`);
                }
            }
        }
        return { sets: sets.length, count: found.length, first: found.slice(0, 12) };
    });
    expect(low.sets).toBeGreaterThan(200);
    expect(low.first, `${low.count} too low`).toEqual([]);
});

test('where the browser blocks saving, the Custom tab says own colors cannot be used', async ({ page }) => {
    await page.addInitScript(() => {
        Storage.prototype.setItem = function () { throw new Error('blocked'); };
    });
    await page.goto(PAGE, { waitUntil: 'networkidle' });
    await openCustom(page);
    const before = await ground(page);
    await pick(page, 'Page', '#884422');
    await expect(page.locator('.site-settings-error')).toBeVisible();
    await expect(page.locator('.site-settings-error')).toContainText('cannot be used here');
    expect(await ground(page)).toBe(before);
});

test('the four tabs hold every setting between them, work from the keyboard, and the box keeps its height', async ({ page }) => {
    await open(page);
    await page.locator('#dock-btn-settings').click();
    const box = page.locator('#site-settings-overlay');
    const tabs = box.getByRole('tab');
    await expect(tabs).toHaveText(['Colors', 'Text', 'Custom', 'Other']);
    const shown = {};
    const tall = [];
    for (const name of ['Colors', 'Text', 'Custom', 'Other']) {
        await box.getByRole('tab', { name }).click();
        await expect(box.getByRole('tabpanel')).toHaveCount(1);
        await expect(box.getByRole('tabpanel', { name })).toBeVisible();
        shown[name] = await box.locator('.site-setting-group:visible > legend, [data-settings-pane="other"]:visible .site-setting-name').allTextContents();
        tall.push(Math.round((await box.boundingBox()).height));
        if (name === 'Text' || name === 'Other') expect(await box.evaluate(b => b.scrollHeight - b.clientHeight), `${name}: nothing to scroll to`).toBeLessThanOrEqual(0);
    }
    expect(shown).toEqual({
        Colors: ['Look', 'Theme', 'Color tone', 'Background'],
        Text: ['Text color', 'Fonts'],
        Custom: ['Your own colors', 'Your own stylesheet'],
        Other: ['Turn off animations', 'Count my visits'],
    });
    expect(Math.max(...tall) - Math.min(...tall), `heights ${tall}`).toBeLessThanOrEqual(60);

    await box.getByRole('tab', { name: 'Other' }).focus();
    await page.keyboard.press('ArrowLeft');
    await expect(box.getByRole('tab', { name: 'Custom' })).toHaveAttribute('aria-selected', 'true');
    await expect(box.getByRole('tabpanel', { name: 'Custom' })).toBeVisible();

    // Opened again, it is where it was left, with the focus in sight.
    await page.keyboard.press('Escape');
    await page.locator('#dock-btn-settings').click();
    await expect(box.getByRole('tab', { name: 'Custom' })).toBeFocused();
});
