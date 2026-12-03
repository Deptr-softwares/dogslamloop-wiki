// Site Settings swatches (v1.3, C-4d). The owner's note "Site Settings Full build":
// "Background Base colors", "Default Color Tone: replace the default accent colors",
// "Base text color: only apply to regular text". Their picks, 2026-12-01: "One color,
// every theme" (the theme decides how light or dark a swatch is drawn), "As in the
// mockup" (seven colours a setting), "Reading text", "Rows of color dots".
//
// A swatch is on <html> as data-accent, data-background or data-text-color, set before
// the page paints by window.applySiteSettings (scripts/page-scripts.js) and drawn by
// Common.css's theme layer, which also colours each dot in the box. Every check reads
// what the browser computed.
const { test, expect } = require('@playwright/test');

const PAGE = '/privacy-policy.html';
const THEMES = ['', 'shadow', 'light', 'brown-paper', 'light-blue'];
const LIGHT = ['light', 'brown-paper', 'light-blue'];
let boots = 0;

async function boot(page, settings, url = PAGE) {
    // Saved once per boot, and only by the newest, so a reload keeps what the page
    // itself saved since.
    const n = ++boots;
    await page.addInitScript(([s, bootN]) => {
        try {
            if (bootN > (Number(sessionStorage.getItem('test-boot')) || 0)) {
                localStorage.setItem('dsl_site_settings', JSON.stringify(Object.assign({ motionOff: true }, s)));
                sessionStorage.setItem('test-boot', String(bootN));
            }
        } catch (e) {}
        // <html>'s attributes at the moment <body> arrives.
        new MutationObserver((_, obs) => {
            if (!document.body) return;
            window.__htmlAtBody = Object.fromEntries([...document.documentElement.attributes].map(a => [a.name, a.value]));
            obs.disconnect();
        }).observe(document, { childList: true, subtree: true });
    }, [settings, n]);
    await page.goto(url, { waitUntil: 'networkidle' });
}

// The colours a swatch reaches, read where the page reads them.
const read = page => page.evaluate(() => {
    document.getAnimations().forEach(a => { try { a.finish(); } catch (e) { /* endless */ } });
    const role = v => {
        const i = document.createElement('i');
        i.style.cssText = `color: var(${v}); transition: none`;
        document.body.appendChild(i);
        const c = getComputedStyle(i).color;
        i.remove();
        return c;
    };
    const box = document.getElementById('site-settings-overlay');
    return {
        accent: role('--accent-blue'),
        hover: role('--accent-blue-hover'),
        accentText: role('--accent-text'),
        ink: role('--character-ink'),
        boxEdge: box ? getComputedStyle(box).borderTopColor : null,
    };
});

const oklchL = colour => Number((colour.match(/oklch\(([\d.]+)/) || [0, 1])[1]);

test('Color tone: each swatch repaints the accent at once under every theme, in either look, in its dot\'s colour; Site Current Default takes it back', async ({ page }) => {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await boot(page, {});
    await page.locator('#dock-btn-settings').click();
    const dots = page.locator('#site-setting-swatches-accent input');
    const names = await dots.evaluateAll(els => els.map(e => e.getAttribute('aria-label')));
    expect(names).toEqual(['Site Current Default', 'Red', 'Orange', 'Yellow', 'Green', 'Teal', 'Purple', 'Pink']);
    await expect(dots.nth(0), 'Site Current Default by default').toBeChecked();
    const named = page.locator('#site-setting-swatches-accent + .site-setting-swatch-name');
    await expect(named).toHaveText('Site Current Default');

    for (const look of ['default', 'classic']) {
        await page.locator(`#site-setting-look-${look}`).check();
        for (const theme of THEMES) {
            const where = `${look}, ${theme || 'Dark'}`;
            await page.locator(`#site-setting-theme-${theme || 'dark'}`).check();
            await dots.nth(0).check();
            const own = await read(page);
            for (let i = 1; i < names.length; i++) {
                await dots.nth(i).check();
                const now = await read(page);
                const dot = await dots.nth(i).evaluate(el => getComputedStyle(el.nextElementSibling).backgroundColor);
                expect(now.accent, `${where}, ${names[i]}: the accent is its dot's colour`).toBe(dot);
                expect(now.accent, `${where}, ${names[i]}: not the theme's own`).not.toBe(own.accent);
                expect(now.hover, `${where}, ${names[i]}: its own hover`).not.toBe(own.hover);
                expect(now.boxEdge, `${where}, ${names[i]}: the box's own edge follows`).toBe(now.accent);
                expect(now.ink, `${where}, ${names[i]}: black ink on it`).toBe('rgb(0, 0, 0)');
                if (LIGHT.includes(theme)) expect(oklchL(now.accentText), `${where}, ${names[i]}: its text darker`).toBeLessThanOrEqual(0.48);
                else expect(now.accentText, `${where}, ${names[i]}: its text the colour itself`).toBe(now.accent);
            }
            await expect(named).toHaveText(names[names.length - 1]);
            await dots.nth(0).check();
            expect(await read(page), `${where}: Site Current Default is the theme's own again`).toEqual(own);
        }
    }
    expect(errors).toEqual([]);
});

test('a picked swatch stays after a reload and is on <html> before <body> arrives; one the site does not have reads as Site Current Default', async ({ page }) => {
    await boot(page, {});
    const plain = await read(page);
    await page.locator('#dock-btn-settings').click();
    await page.locator('#site-setting-swatches-accent input[value="green"]').check();
    const green = await read(page);
    await page.keyboard.press('Escape');
    await page.reload({ waitUntil: 'networkidle' });
    expect(await page.evaluate(() => window.__htmlAtBody['data-accent'])).toBe('green');
    expect((await read(page)).accent).toBe(green.accent);

    await boot(page, { accent: 'neon' });
    expect(await read(page)).toEqual(plain);
    expect(await page.evaluate(() => document.documentElement.hasAttribute('data-accent')), 'the store takes it off').toBe(false);
});

// "Character colour wins" (C-4): a coloured character page keeps its own accent over a
// swatch while Character colors is ticked. The Template page has no colour of its own,
// so it is given an invented one.
test('a coloured character page keeps its accent over a Color tone swatch while Character colors is ticked, and takes the swatch unticked', async ({ page }) => {
    await page.route('**/rest/v1/**', r => r.abort());
    await boot(page, { accent: 'red' }, '/characters/Template/index.html');
    const drawn = colour => page.evaluate(c => {
        const i = document.createElement('i');
        i.style.color = c;
        document.body.appendChild(i);
        return getComputedStyle(i).color;
    }, colour);
    await page.evaluate(() => {
        window.CHARACTER_COLORS[document.querySelector('.character-title').textContent.trim()] = 'hsl(200, 100%, 80%)';
        window.applyCharacterTheme();
    });
    const own = await drawn('hsl(200, 100%, 80%)');
    const red = await drawn('hsl(0, 85%, 68%)');
    for (const theme of ['', 'light']) {
        await page.evaluate(t => window.siteSettings.set('theme', t), theme);
        expect((await read(page)).accent, `${theme || 'Dark'}, ticked: the character's`).toBe(own);
        await page.evaluate(() => window.siteSettings.set('characterColors', false));
        expect((await read(page)).accent, `${theme || 'Dark'}, unticked: the swatch's`).toBe(red);
        await page.evaluate(() => window.siteSettings.set('characterColors', true));
    }
});
