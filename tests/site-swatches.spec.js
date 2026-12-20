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

// Relative luminance of an rgb() colour, 0 for black to 1 for white.
function luminance(rgb) {
    const [r, g, b] = rgb.match(/\d+(\.\d+)?/g).slice(0, 3).map(Number).map(c => {
        c /= 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

// The hue of an rgb() colour, in degrees.
function hueOf(rgb) {
    const [r, g, b] = rgb.match(/\d+(\.\d+)?/g).slice(0, 3).map(Number);
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return h * 60;
}
const hueGap = (a, b) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));

// The owner's picked swatches ("As in the mockup"), by hue: a dot and the page read the
// same rule, so the rule's own value is held here. null is a grey.
const HUES = {
    accent: [0, 28, 48, 140, 178, 265, 325],
    background: [350, 30, 95, 180, 222, 268, 320],
    textColor: [35, 210, 150, 270, 345, 45, null],
};
const dotHuesOf = (page, setting) => page.locator(`#site-setting-swatches-${setting} input`).evaluateAll(els => els.slice(1).map(el => getComputedStyle(el.nextElementSibling).backgroundColor));
function expectHues(colours, setting) {
    colours.forEach((c, i) => {
        const [r, g, b] = c.match(/\d+/g).map(Number);
        if (HUES[setting][i] === null) expect(Math.max(r, g, b) - Math.min(r, g, b), `${setting} ${i + 1}: a grey`).toBeLessThanOrEqual(2);
        else expect(hueGap(hueOf(c), HUES[setting][i]), `${setting} ${i + 1}: ${c}`).toBeLessThan(8);
    });
}

// The page's surfaces as drawn, and a palette grey (the settings button's edge),
// which a theme's or a swatch's grey map points at the lines.
const surfaces = page => page.evaluate(() => {
    document.getAnimations().forEach(a => { try { a.finish(); } catch (e) { /* endless */ } });
    const role = v => {
        const i = document.createElement('i');
        i.style.cssText = `color: var(${v}); transition: none`;
        document.body.appendChild(i);
        const c = getComputedStyle(i).color;
        i.remove();
        return c;
    };
    return {
        ground: getComputedStyle(document.body).backgroundColor,
        panel: role('--bg-secondary'),
        line: role('--border-color'),
        muted: role('--text-muted'),
        settingsEdge: getComputedStyle(document.getElementById('dock-btn-settings')).borderTopColor,
    };
});

test('Color tone: each swatch repaints the accent at once under every theme, in either look, in its dot\'s colour; Site Current Default takes it back', async ({ page }) => {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await boot(page, {});
    await page.locator('#dock-btn-settings').click();
    const dots = page.locator('#site-setting-swatches-accent input');
    const names = await dots.evaluateAll(els => els.map(e => e.getAttribute('aria-label')));
    expect(names).toEqual(['Site Current Default', 'Red', 'Orange', 'Yellow', 'Green', 'Teal', 'Purple', 'Pink']);
    expectHues(await dotHuesOf(page, 'accent'), 'accent');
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
                if (LIGHT.includes(theme)) expect(oklchL(now.accentText), `${where}, ${names[i]}: its text darker`).toBeLessThanOrEqual(0.46);
                else expect(now.accentText, `${where}, ${names[i]}: its text the colour itself`).toBe(now.accent);
            }
            await expect(named).toHaveText(names[names.length - 1]);
            await dots.nth(0).check();
            expect(await read(page), `${where}: Site Current Default is the theme's own again`).toEqual(own);
        }
    }
    expect(errors).toEqual([]);
});

test('Background: each swatch tints the page in its hue under every theme, dark on dark themes and light on light ones, in either look; Site Current Default takes it back', async ({ page }) => {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await boot(page, {});
    await page.locator('#dock-btn-settings').click();
    const dots = page.locator('#site-setting-swatches-background input');
    const names = await dots.evaluateAll(els => els.map(e => e.getAttribute('aria-label')));
    expect(names).toEqual(['Site Current Default', 'Crimson', 'Amber', 'Moss', 'Teal', 'Navy', 'Violet', 'Rose']);
    const dotHues = await dotHuesOf(page, 'background');
    expectHues(dotHues, 'background');

    for (const look of ['default', 'classic']) {
        await page.locator(`#site-setting-look-${look}`).check();
        for (const theme of THEMES) {
            const where = `${look}, ${theme || 'Dark'}`;
            await page.locator(`#site-setting-theme-${theme || 'dark'}`).check();
            await dots.nth(0).check();
            const own = await surfaces(page);
            for (let i = 1; i < names.length; i++) {
                await dots.nth(i).check();
                const now = await surfaces(page);
                const at = `${where}, ${names[i]}`;
                expect(now.ground, `${at}: the page's own ground`).not.toBe(own.ground);
                expect(now.panel, `${at}: and its own panels`).not.toBe(own.panel);
                expect(hueGap(hueOf(now.line), hueOf(dotHues[i - 1])), `${at}: its lines in the dot's hue (${now.line})`).toBeLessThan(6);
                expect(hueGap(hueOf(now.muted), hueOf(dotHues[i - 1])), `${at}: and its muted text`).toBeLessThan(6);
                expect(now.settingsEdge, `${at}: a palette grey follows the lines`).toBe(now.line);
                if (LIGHT.includes(theme)) expect(luminance(now.ground), `${at}: light`).toBeGreaterThan(0.6);
                else expect(luminance(now.ground), `${at}: dark`).toBeLessThan(0.05);
            }
            await dots.nth(0).check();
            expect(await surfaces(page), `${where}: Site Current Default is the theme's own again`).toEqual(own);
        }
    }
    expect(errors).toEqual([]);
});

// "Reading text" (the owner's pick): paragraphs, lists, tables and Block text, and the
// bodies of discussion posts. Not headings, names, buttons, labels or muted text.
const READING = `<div id="t-reading">
    <p class="wiki-text">A paragraph.</p>
    <ul class="wiki-block-list"><li>A list item.</li></ul>
    <table class="update-table wiki-content-table"><tbody><tr><td>A table cell.</td></tr></tbody></table>
    <table class="update-table"><tbody><tr><td>An Update Log line.</td></tr></tbody></table>
    <div class="discussion-body">A post.</div>
    <div class="profile-quote"><blockquote><p>A quote.</p></blockquote></div>
    <table><tbody><tr><td class="combo-cell">A combo note.</td></tr></tbody></table>
</div>`;
const textColours = page => page.evaluate(html => {
    if (!document.getElementById('t-reading')) document.querySelector('.main-content-area').insertAdjacentHTML('beforeend', html);
    document.getAnimations().forEach(a => { try { a.finish(); } catch (e) { /* endless */ } });
    const colour = el => getComputedStyle(el).color;
    const i = document.createElement('i');
    i.style.cssText = 'color: var(--text-regular, transparent); transition: none';
    document.body.appendChild(i);
    const regular = colour(i);
    i.remove();
    return {
        reading: ['p', 'li', '.wiki-content-table td', '.update-table:not(.wiki-content-table) td', '.discussion-body', 'blockquote', '.combo-cell']
            .map(sel => colour(document.querySelector(`#t-reading ${sel}`))),
        regular,
        kept: ['.character-title', '.sidebar-master-title', '.site-footer-note', '#dock-btn-settings'].map(sel => colour(document.querySelector(sel))),
    };
}, READING);

test('Text color: each swatch colours reading text under every theme, light on dark themes and dark on light ones, in either look; headings, names, buttons and muted text keep theirs', async ({ page }) => {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    // A character page, which loads the sheets for Blocks and posts (the Template page has
    // no colour of its own, and needs none of the database to draw).
    await page.route('**/rest/v1/**', r => r.abort());
    await boot(page, {}, '/characters/Template/index.html');
    await page.locator('#dock-btn-settings').click();
    await page.getByRole('tab', { name: 'Text' }).click();
    // The look and the theme are on another tab: the dots are what this drives.
    const set = (key, value) => page.evaluate(([k, v]) => window.siteSettings.set(k, v), [key, value]);
    const dots = page.locator('#site-setting-swatches-textColor input');
    const names = await dots.evaluateAll(els => els.map(e => e.getAttribute('aria-label')));
    expect(names).toEqual(['Site Current Default', 'Warm', 'Cool', 'Mint', 'Lavender', 'Rose', 'Sand', 'Soft grey']);
    const dotColours = await dotHuesOf(page, 'textColor');
    expectHues(dotColours, 'textColor');
    const grey = rgb => { const [r, g, b] = rgb.match(/\d+/g).map(Number); return Math.max(r, g, b) - Math.min(r, g, b) <= 2; };

    for (const look of ['default', 'classic']) {
        await set('look', look);
        for (const theme of THEMES) {
            const where = `${look}, ${theme || 'Dark'}`;
            await set('theme', theme);
            await dots.nth(0).check();
            const own = await textColours(page);
            expect(own.regular, `${where}: no reading colour of its own until one is picked`).toBe('rgba(0, 0, 0, 0)');
            // The rules under test are on this page: a post, the quote and a combo note are
            // in their own colour, not the paragraph's.
            expect([own.reading[4], own.reading[5], own.reading[6]], `${where}: posts, quotes and combo notes in their own colour`).not.toContain(own.reading[0]);
            for (let i = 1; i < names.length; i++) {
                await dots.nth(i).check();
                const now = await textColours(page);
                const at = `${where}, ${names[i]}`;
                expect(now.reading, `${at}: every reading text in the swatch's colour`).toEqual(Array(now.reading.length).fill(now.regular));
                expect(now.reading[0], `${at}: not the theme's own`).not.toBe(own.reading[0]);
                if (grey(dotColours[i - 1])) expect(grey(now.regular), `${at}: a grey`).toBe(true);
                else expect(hueGap(hueOf(now.regular), hueOf(dotColours[i - 1])), `${at}: in the dot's hue (${now.regular})`).toBeLessThan(6);
                if (LIGHT.includes(theme)) expect(luminance(now.regular), `${at}: dark text`).toBeLessThan(0.1);
                else expect(luminance(now.regular), `${at}: light text`).toBeGreaterThan(0.5);
                expect(now.kept, `${at}: headings, names, buttons and muted text keep theirs`).toEqual(own.kept);
            }
            await dots.nth(0).check();
            expect(await textColours(page), `${where}: Site Current Default is the theme's own again`).toEqual(own);
        }
    }
    expect(errors).toEqual([]);
});

// "Swatches (6-8 per setting, contrast-checked against every theme)", the owner's C-4
// pick. What a swatch decides, in either look, on the page and its panels, read as drawn
// through a canvas, at WCAG AA's 4.5:1: every Color tone swatch's text and the ink on it,
// every Text color swatch, on every Background swatch and none; and on every Background
// swatch, the theme's text and the tone's muted text. The status colours' text and a
// theme's own colours on its own background are the theme's, measured apart (C-5): the
// purple text reads 4.1 to 4.4:1 on the dark panels with or without a swatch.
for (const theme of THEMES) {
    test(`on ${theme || 'Dark'}, every text reads at 4.5:1 or more on every Background swatch, in every Color tone and Text color swatch`, async ({ page }) => {
        await boot(page, { theme });
        const failures = await page.evaluate(() => {
            const canvas = Object.assign(document.createElement('canvas'), { width: 1, height: 1 });
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            const lum = colour => {
                ctx.clearRect(0, 0, 1, 1);
                ctx.fillStyle = colour;
                ctx.fillRect(0, 0, 1, 1);
                const [r, g, b] = [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3).map(v => {
                    v /= 255;
                    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
                });
                return 0.2126 * r + 0.7152 * g + 0.0722 * b;
            };
            const ratio = (a, b) => {
                const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
                return (x + 0.05) / (y + 0.05);
            };
            const probe = document.createElement('i');
            probe.style.transition = 'none';
            document.body.appendChild(probe);
            const role = v => { probe.style.color = `var(${v})`; return getComputedStyle(probe).color; };
            const set = (key, value) => window.siteSettings.set(key, value);
            const sw = window.siteSettings.SWATCHES;
            const found = [];
            for (const look of ['default', 'classic']) {
                set('look', look);
                for (const bg of ['', ...sw.background]) {
                    set('background', bg);
                    const grounds = { page: role('--bg-main'), panel: role('--bg-secondary') };
                    const check = (what, c) => Object.entries(grounds).forEach(([where, g]) => {
                        const r = ratio(c, g);
                        if (r < 4.5) found.push(`${look}, ${bg || 'own background'}: ${what} ${c} on the ${where} ${g} is ${r.toFixed(2)}:1`);
                    });
                    if (bg) ['--text-primary', '--text-white', '--text-muted'].forEach(v => check(v, role(v)));
                    for (const accent of ['', ...sw.accent]) {
                        set('accent', accent);
                        check(`the ${accent || 'own'} accent's text`, role('--accent-text'));
                        const ink = ratio(role('--character-ink'), role('--accent-blue'));
                        if (ink < 4.5) found.push(`${look}, ${bg || 'own background'}: the ink on the ${accent || 'own'} accent is ${ink.toFixed(2)}:1`);
                    }
                    set('accent', '');
                    for (const text of sw.textColor) {
                        set('textColor', text);
                        check(`${text} text`, role('--text-regular'));
                    }
                    set('textColor', '');
                }
            }
            return found;
        });
        expect(failures.slice(0, 15), `${failures.length} below 4.5:1`).toEqual([]);
    });
}

test('on the staff pages a Background swatch reaches the editor\'s own colours in either look, and black and white stay true', async ({ page }) => {
    await page.route('**/rest/v1/**', r => r.abort());
    const editor = () => page.evaluate(() => {
        document.getAnimations().forEach(a => { try { a.finish(); } catch (e) { /* endless */ } });
        const role = v => {
            const i = document.createElement('i');
            i.style.cssText = `color: var(${v}); transition: none`;
            document.body.appendChild(i);
            const c = getComputedStyle(i).color;
            i.remove();
            return c;
        };
        return { ground: getComputedStyle(document.body).backgroundColor, bgMain: role('--bg-main'), black: role('--black'), white: role('--white') };
    });
    for (const look of ['default', 'classic']) {
        await page.addInitScript(l => {
            try {
                localStorage.setItem('dsl_site_settings', JSON.stringify({ look: l, motionOff: true }));
                localStorage.setItem('dsl_notice_seen_editor', '1');
            } catch (e) {}
        }, look);
        await page.goto('/edit.html?playground', { waitUntil: 'networkidle' });
        await expect(page.locator('#editor-title')).toBeVisible();
        const before = await editor();
        await page.evaluate(() => window.siteSettings.set('background', 'crimson'));
        const after = await editor();
        expect(after.ground, `${look}: the editor's ground is the swatch's`).toBe(after.bgMain);
        expect(after.ground, `${look}: and not what it was`).not.toBe(before.ground);
        expect(after.black, `${look}: black stays black`).toBe('rgb(0, 0, 0)');
        expect(after.white, `${look}: white stays white`).toBe('rgb(255, 255, 255)');
        await page.evaluate(() => window.siteSettings.set('background', ''));
    }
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

// "Character colour wins" (C-4): a coloured character page keeps its own accent and tone
// over the swatches while Character colors is ticked. The Template page has no colour of
// its own, so it is given an invented one.
test('a coloured character page keeps its accent and tone over the swatches while Character colors is ticked, and takes the swatches unticked', async ({ page }) => {
    await page.route('**/rest/v1/**', r => r.abort());
    await boot(page, { accent: 'red', background: 'navy' }, '/characters/Template/index.html');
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
        const where = theme || 'Dark';
        await page.evaluate(t => window.siteSettings.set('theme', t), theme);
        expect((await read(page)).accent, `${where}, ticked: the character's accent`).toBe(own);
        expect(hueGap(hueOf((await surfaces(page)).line), 200), `${where}, ticked: the character's tone`).toBeLessThan(6);
        await page.evaluate(() => window.siteSettings.set('characterColors', false));
        expect((await read(page)).accent, `${where}, unticked: the swatch's accent`).toBe(red);
        expect(hueGap(hueOf((await surfaces(page)).line), 222), `${where}, unticked: Navy's tone`).toBeLessThan(6);
        await page.evaluate(() => window.siteSettings.set('characterColors', true));
    }
});
