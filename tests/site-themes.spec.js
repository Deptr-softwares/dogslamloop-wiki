// Site settings themes (v1.3, C-4b). Owner, 2026-11-28, picking from mockups of real
// pages: "The four as drawn" (Light, Shadow, Brown Paper, Light Blue, each with its own
// accent; Dark is each look's own colours), over both looks on every page, with
// "Character colour wins" from C-4 (a character page keeps its colour as the accent)
// and "Darker shade for text" (on a light theme, text in a status or character colour
// takes a darker shade of its hue; borders and fills keep the colour).
//
// A theme is html[data-theme] and a sheet of its own, style/themes/<key>.css, put in the
// page before it paints by window.applySiteSettings (scripts/page-scripts.js) over the
// theme layer in style/Common.css. Every check reads what the browser computed. Supabase's REST API is refused on the staff pages:
// what is checked is the site's own chrome.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const PAGE = '/privacy-policy.html';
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
        // <html>'s theme at the moment <body> arrives: anything later shows Dark first.
        new MutationObserver((_, obs) => {
            if (!document.body) return;
            window.__themeAtBody = document.documentElement.getAttribute('data-theme');
            window.__classAtBody = document.documentElement.className;
            obs.disconnect();
        }).observe(document, { childList: true, subtree: true });
    }, [settings, n]);
    await page.goto(url, { waitUntil: 'networkidle' });
}

// Relative luminance of an rgb() colour, 0 for black to 1 for white.
function luminance(rgb) {
    const [r, g, b] = rgb.match(/\d+(\.\d+)?/g).slice(0, 3).map(Number).map(c => {
        c /= 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

// The page's ground and text, and a role colour resolved where the page reads it, so
// an element can be compared with the role the theme set rather than with a literal.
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
    const cs = el => getComputedStyle(document.querySelector(el));
    return {
        theme: document.documentElement.getAttribute('data-theme'),
        ground: cs('body').backgroundColor,
        text: cs('body').color,
        // Three ways a colour reaches a theme: a role, a palette grey on the theme's map,
        // and a rare colour that keeps its own value until a theme is on.
        title: cs('.sidebar-master-title').color,
        settingsEdge: cs('#dock-btn-settings').borderTopColor,
        subtitle: cs('.site-subtitle').color,
        muted: role('--text-muted'),
        border: role('--border-color'),
    };
});

test('a theme picked in Site settings repaints the page at once in either look, stays after a reload, and Dark takes it back', async ({ page }) => {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await boot(page, {});
    const dark = await read(page);
    expect(dark.theme).toBeNull();

    await page.locator('#dock-btn-settings').click();
    const radios = page.locator('#site-settings-overlay [data-setting="theme"]');
    await expect(radios).toHaveCount(5);
    await expect(page.locator('#site-setting-theme-dark')).toBeChecked();
    for (const key of ['light', 'shadow', 'brown-paper', 'light-blue']) {
        await page.locator(`#site-setting-theme-${key}`).check();
        const now = await read(page);
        expect(now.theme, key).toBe(key);
        expect(now.ground, `${key}: the ground changed`).not.toBe(dark.ground);
        if (LIGHT.includes(key)) {
            expect(luminance(now.ground), `${key}: a light ground`).toBeGreaterThan(0.6);
            expect(luminance(now.text), `${key}: dark text`).toBeLessThan(0.1);
        } else {
            expect(now.ground, 'Shadow: a black ground').toBe('rgb(0, 0, 0)');
            expect(luminance(now.text), 'Shadow: light text').toBeGreaterThan(0.4);
        }
        expect(now.settingsEdge, `${key}: a palette grey follows the theme's line colour`).toBe(now.border);
        expect(now.subtitle, `${key}: a colour kept exact without a theme follows one`).toBe(now.muted);
    }

    // Over Classic as well, which keeps its own shapes.
    await page.locator('#site-setting-look-classic').check();
    const classic = await read(page);
    expect(classic.theme).toBe('light-blue');
    expect(luminance(classic.ground)).toBeGreaterThan(0.6);
    await page.keyboard.press('Escape');

    await page.reload({ waitUntil: 'networkidle' });
    expect(await page.evaluate(() => window.__themeAtBody)).toBe('light-blue');
    expect((await read(page)).ground).toBe(classic.ground);

    await page.locator('#dock-btn-settings').click();
    await expect(page.locator('#site-setting-theme-light-blue')).toBeChecked();
    await page.locator('#site-setting-theme-dark').check();
    await page.locator('#site-setting-look-default').check();
    expect(await read(page)).toEqual(dark);
    expect(errors).toEqual([]);
});

// C-4c (owner, 2026-11-29): "seperate the themes into two trays/boxes saying "Dark
// themes" and "Light themes"", side by side (their pick). A theme's tray and its
// ground are stated apart, in the store and in Common.css, so each is checked here.
test('the themes sit in two trays side by side, Dark themes and Light themes, and each tray\'s themes draw a ground of its kind', async ({ page }) => {
    await boot(page, {});
    await page.locator('#dock-btn-settings').click();
    const trays = page.locator('#site-settings-overlay .site-setting-tray');
    await expect(trays.locator(':scope > legend')).toHaveText(['Dark themes', 'Light themes']);
    await expect(trays.nth(0).locator('.site-setting-name')).toHaveText(['Dark', 'Shadow']);
    await expect(trays.nth(1).locator('.site-setting-name')).toHaveText(['Light', 'Brown Paper', 'Light Blue']);
    for (const width of [1400, 390]) {
        await page.setViewportSize({ width, height: 900 });
        const [dark, light] = [await trays.nth(0).boundingBox(), await trays.nth(1).boundingBox()];
        expect(Math.abs(dark.y - light.y), `${width}px: one row`).toBeLessThan(2);
        expect(light.x, `${width}px: Light themes to the right`).toBeGreaterThanOrEqual(dark.x + dark.width);
        expect(await page.locator('.site-settings-body').evaluate(b => b.scrollWidth <= b.clientWidth), `${width}px: nothing cut off`).toBe(true);
    }
    for (const [i, kind] of [[0, 'dark'], [1, 'light']]) {
        const radios = trays.nth(i).locator('input[type="radio"]');
        for (let r = 0; r < await radios.count(); r++) {
            await radios.nth(r).check();
            const { theme, ground } = await read(page);
            if (kind === 'light') expect(luminance(ground), `${theme}: a light ground`).toBeGreaterThan(0.6);
            else expect(luminance(ground), `${theme || 'Dark'}: a dark ground`).toBeLessThan(0.05);
        }
    }
});

test('a stored theme is on <html> before <body> arrives, on reader and staff pages', async ({ page }) => {
    await page.route('**/rest/v1/**', r => r.abort());
    for (const url of ['/index.html', PAGE, '/characters/Template/index.html', '/edit.html', '/overseer.html', '/owner.html', '/post-editor.html', '/tier-editor.html', '/submissions.html']) {
        await page.addInitScript(() => {
            try { localStorage.setItem('dsl_site_settings', JSON.stringify({ theme: 'brown-paper' })); } catch (e) {}
            new MutationObserver((_, obs) => {
                if (!document.body) return;
                window.__themeAtBody = document.documentElement.getAttribute('data-theme');
                obs.disconnect();
            }).observe(document, { childList: true, subtree: true });
        });
        await page.goto(url, { waitUntil: 'domcontentloaded' });
        expect(await page.evaluate(() => window.__themeAtBody), url).toBe('brown-paper');
    }
});

// The owner, 2026-12-17: "add new Themes to the site without making the user load slower
// ... Adding new themes should be CSS-only along with some simple code to add that theme."
const THEME_FILE = /\/style\/themes\/([\w-]+)\.css/;

test('a theme\'s sheet is asked for once, by the reader who picks it: nobody on Dark loads one, and a kept one is drawn with no request', async ({ page }) => {
    const asked = [];
    page.on('request', r => { const m = r.url().match(THEME_FILE); if (m) asked.push(m[1]); });
    await boot(page, {});
    await page.locator('#dock-btn-settings').click();
    expect(asked, 'Dark, with the box open').toEqual([]);

    await page.locator('#site-setting-theme-light').check();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    expect(asked, 'picked').toEqual(['light']);

    await page.goto('/terms.html', { waitUntil: 'networkidle' });
    expect(await page.evaluate(() => window.__themeAtBody), 'on before the page is').toBe('light');
    expect(await page.evaluate(() => window.__classAtBody)).toContain('theme-light');
    expect(asked, 'kept on the device').toEqual(['light']);
});

test('a copy kept from an older release is replaced before the page is drawn, and with no connection it is drawn as it is', async ({ page }) => {
    const old = '/*?v=00000000*/@layer theme.sheet { html { color-scheme: light; --bg-main: rgb(1, 2, 3); } }';
    const keep = () => page.evaluate(css => localStorage.setItem('dsl_theme_css_light', css), old);
    await boot(page, { theme: 'light' });
    const now = (await read(page)).ground;

    await keep();
    await page.reload({ waitUntil: 'networkidle' });
    expect((await read(page)).ground, 'the new sheet').toBe(now);

    await page.route(THEME_FILE, r => r.abort());
    await keep();
    await page.reload({ waitUntil: 'networkidle' });
    expect((await read(page)).ground, 'the old sheet, rather than Dark').toBe('rgb(1, 2, 3)');
});

test('a theme that cannot load says so and leaves the page as it was; picked again, it loads', async ({ page }) => {
    await boot(page, {});
    const dark = await read(page);
    await page.locator('#dock-btn-settings').click();
    await page.route(THEME_FILE, r => r.abort());
    await page.locator('#site-setting-theme-brown-paper').check();
    await expect(page.locator('.site-settings-error')).toContainText('could not load');
    expect(await read(page)).toEqual(dark);

    await page.unroute(THEME_FILE);
    await page.locator('#site-setting-theme-dark').check();
    await expect(page.locator('.site-settings-error')).toBeHidden();
    await page.locator('#site-setting-theme-brown-paper').check();
    await expect(page.locator('.site-settings-error')).toBeHidden();
    expect((await read(page)).theme).toBe('brown-paper');
});

test('a device with no room to keep a sheet still draws the theme, on every page', async ({ page }) => {
    await page.addInitScript(() => {
        const real = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key, value) {
            if (key.startsWith('dsl_theme_css_')) throw new Error('QuotaExceededError');
            return real.call(this, key, value);
        };
    });
    await boot(page, { theme: 'shadow' });
    expect(await page.evaluate(() => window.__themeAtBody)).toBe('shadow');
    expect((await read(page)).ground).toBe('rgb(0, 0, 0)');
});

test('a new theme is one sheet and one line: it is in its tray, changes more than colors, and a swatch still wins over it', async ({ page }) => {
    // The sheet is plain CSS a page author would write; the line joins the store's list.
    await page.route('**/style/themes/made-up.css*', r => r.fulfill({
        contentType: 'text/css',
        body: '@layer theme.sheet { html { color-scheme: light; --bg-main: rgb(250, 240, 230); --bg-secondary: #fff; --border-color: #ccc; --text-primary: #222; --text-white: #111; --text-muted: #555; --accent-blue: rgb(1, 90, 60); }\n.site-dialog { border-radius: 21px; } }',
    }));
    await page.route('**/js/utility/site_utils.js*', async r => {
        const text = fs.readFileSync(path.join(__dirname, '..', 'js', 'utility', 'site_utils.js'), 'utf8');
        const line = "shadow: { name: 'Shadow' },";
        expect(text.split(line).length, 'the store\'s list of themes').toBe(2);
        await r.fulfill({ contentType: 'text/javascript', body: text.replace(line, `${line} 'made-up': { name: 'Made Up', light: true },`) });
    });
    await boot(page, {});
    await page.locator('#dock-btn-settings').click();
    await page.locator('#site-setting-themes-light').getByText('Made Up').click();
    const made = await read(page);
    expect(made.ground).toBe('rgb(250, 240, 230)');
    expect(await page.locator('#site-settings-overlay').evaluate(el => getComputedStyle(el).borderRadius), 'a rule, not only a color').toBe('21px');
    const accent = () => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--accent-blue').trim());
    expect(await accent()).toBe('rgb(1, 90, 60)');
    // Text in a status color takes the light themes' darker shade with no word about it in the sheet.
    expect(await page.evaluate(() => document.documentElement.classList.contains('theme-light'))).toBe(true);
    await page.locator('#site-setting-swatches-accent input[value="red"]').check();
    expect(await accent(), 'the picked Color tone').toBe('hsl(0, 85%, 68%)');
});

test('every theme in the list has its sheet, every sheet its line, and "light" is said alike in both', async ({ page }) => {
    await boot(page, {});
    const list = await page.evaluate(() => window.siteSettings.THEMES);
    const dir = path.join(__dirname, '..', 'style', 'themes');
    const sheets = fs.readdirSync(dir).filter(f => f.endsWith('.css')).map(f => f.slice(0, -4));
    expect(Object.keys(list).filter(Boolean).sort()).toEqual(sheets.sort());
    for (const key of sheets) {
        const light = /color-scheme:\s*light/.test(fs.readFileSync(path.join(dir, `${key}.css`), 'utf8'));
        expect(!!list[key].light, `${key}: its tray and its sheet`).toBe(light);
    }
});

test('a stored theme the site does not have reads as Dark', async ({ page }) => {
    await boot(page, {});
    const dark = await read(page);
    await boot(page, { theme: 'neon' });
    expect(await read(page)).toEqual(dark);
});

test('on the staff pages a theme reaches the editor\'s own colours in either look, and black and white stay true', async ({ page }) => {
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
        return {
            ground: getComputedStyle(document.body).backgroundColor,
            title: getComputedStyle(document.getElementById('editor-title')).color,
            black: role('--black'), white: role('--white'), bgMain: role('--bg-main'),
        };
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
        // Classic draws the staff pages' greys as its own colours: black is its ground.
        if (look === 'classic') expect(before.black, 'Classic, no theme').toBe(before.bgMain);
        else expect(before.black).toBe('rgb(0, 0, 0)');

        await page.evaluate(() => window.siteSettings.set('theme', 'light'));
        const lit = await editor();
        expect(luminance(lit.ground), `${look}: the editor's ground`).toBeGreaterThan(0.6);
        expect(luminance(lit.title), `${look}: its white title turns dark`).toBeLessThan(0.1);
        expect(lit.black, `${look}: black stays black, for ink on a coloured fill`).toBe('rgb(0, 0, 0)');
        expect(lit.white, `${look}: white stays white`).toBe('rgb(255, 255, 255)');
        await page.evaluate(() => window.siteSettings.set('theme', ''));
    }
});

// C-4c (owner, 2026-11-29): "toggle for character color coded themes override (And
// character pages will get two tone, dark and light: dark would fit into: Dark, Shadow,
// and light would fit into: Light, Brown Paper, Light Blue." Their picks: ticked, "Two
// tones"; unticked, "No character colour", the page as any other in the theme; "Default
// look only". The Template page is a character page with no colour of its own, so the
// test gives it an invented one rather than relying on a real character's.
const TEMPLATE = '/characters/Template/index.html';
const HUE = 200;
const COLOUR = `hsl(${HUE}, 100%, 80%)`;

const giveColour = (page, colour) => page.evaluate(c => {
    window.CHARACTER_COLORS[document.querySelector('.character-title').textContent.trim()] = c;
    window.applyCharacterTheme();
}, colour);

// A character page's colours as drawn: its ground, its lines, its muted text, its
// accent and its name, and the character's own colour as the browser resolves it.
const painted = page => page.evaluate(own => {
    document.getAnimations().forEach(a => { try { a.finish(); } catch (e) { /* endless */ } });
    const probe = v => {
        const i = document.createElement('i');
        i.style.cssText = `color: ${v}; transition: none`;
        document.body.appendChild(i);
        const c = getComputedStyle(i).color;
        i.remove();
        return c;
    };
    return {
        ground: getComputedStyle(document.body).backgroundColor,
        panel: probe('var(--bg-secondary)'),
        line: probe('var(--border-color)'),
        muted: probe('var(--text-muted)'),
        accent: probe('var(--accent-blue)'),
        title: getComputedStyle(document.querySelector('.character-title')).color,
        own: probe(own),
    };
}, COLOUR);

// The hue of an rgb() colour, in degrees.
function hueOf(rgb) {
    const [r, g, b] = rgb.match(/\d+(\.\d+)?/g).slice(0, 3).map(Number);
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return h * 60;
}

test('Character colors: ticked, a character page takes its dark tone on dark themes and a light one on light themes; unticked, it is like any other page; Classic keeps its own', async ({ page }) => {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/rest/v1/**', r => r.abort());
    await boot(page, {}, TEMPLATE);
    await page.locator('#dock-btn-settings').click();
    const keys = await page.locator('#site-settings-overlay [data-setting="theme"]').evaluateAll(els => els.map(e => e.value));
    const lightKeys = await page.evaluate(() => Object.entries(window.siteSettings.THEMES).filter(([, t]) => t.light).map(([key]) => key));
    const radio = key => page.locator(`#site-setting-theme-${key || 'dark'}`);

    // Each theme on a page with no character colour: what every other page draws.
    const plain = {};
    for (const key of keys) {
        await radio(key).check();
        plain[key] = await painted(page);
    }

    await giveColour(page, COLOUR);
    const toggle = page.locator('#site-setting-character-colors');
    await expect(toggle, 'ticked by default').toBeChecked();
    for (const key of keys) {
        const name = key || 'Dark';
        await radio(key).check();
        const on = await painted(page);
        expect(on.accent, `${name}: the character's colour is the accent`).toBe(on.own);
        expect(on.ground, `${name}: the page has its own ground`).not.toBe(plain[key].ground);
        expect(on.panel, `${name}: and its own panels`).not.toBe(plain[key].panel);
        expect(Math.abs(hueOf(on.line) - HUE), `${name}: its lines lean to the character's hue (${on.line})`).toBeLessThan(6);
        expect(Math.abs(hueOf(on.muted) - HUE), `${name}: so does its muted text (${on.muted})`).toBeLessThan(6);
        if (lightKeys.includes(key)) expect(luminance(on.ground), `${name}: the light tone`).toBeGreaterThan(0.6);
        else expect(luminance(on.ground), `${name}: the dark tone`).toBeLessThan(0.05);

        await toggle.uncheck();
        const off = await painted(page);
        expect({ ...off, own: null }, `${name}, unticked: as on any other page`).toEqual({ ...plain[key], own: null });
        await toggle.check();
    }

    // Unticked stays after a reload, on <html> before <body> arrives.
    await toggle.uncheck();
    await page.keyboard.press('Escape');
    await page.reload({ waitUntil: 'networkidle' });
    expect(await page.evaluate(() => window.__classAtBody)).toContain('character-colors-off');
    await giveColour(page, COLOUR);
    const reloaded = await painted(page);
    expect(reloaded.accent, 'still no character colour').not.toBe(reloaded.own);

    // Classic never shows a character's colour, ticked or not.
    await page.locator('#dock-btn-settings').click();
    await page.locator('#site-setting-look-classic').check();
    for (const key of ['', 'light']) {
        await radio(key).check();
        const off = await painted(page);
        await toggle.check();
        const on = await painted(page);
        expect(on, `Classic, ${key || 'Dark'}: the box changes nothing`).toEqual(off);
        expect(on.accent, `Classic, ${key || 'Dark'}: the theme's accent`).not.toBe(on.own);
        await toggle.uncheck();
    }
    expect(errors).toEqual([]);
});

// C-4c: the light tone's text reads at WCAG AA, 4.5:1, whatever the character's hue,
// not only for today's characters: the theme's text, the tone's muted text, the status
// colours' text and text in the character's colour (its accent, a heading, its name),
// each on the tone's ground and panels. Read as drawn, through a canvas: a darker shade
// outside sRGB is clipped, not mapped, and clipping lightens it.
for (const theme of LIGHT) {
    test(`on ${theme}, every text on a character page's light tone reads at 4.5:1 or more, whatever the character's hue`, async ({ page }) => {
        await page.route('**/rest/v1/**', r => r.abort());
        await boot(page, { theme }, TEMPLATE);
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
            const sec = document.createElement('div');
            sec.className = 'wiki-section';
            sec.innerHTML = '<h2 class="section-title">Moves</h2><p class="wiki-text"><span class="char-text">Zelvaar</span> wins the trade.</p>';
            document.querySelector('.main-content-area').appendChild(sec);
            const mention = sec.querySelector('.char-text');
            const title = document.querySelector('.character-title');
            const name = title.textContent.trim();
            // Every third hue, a dark colour (by lightness), a full one and a pale one, and greys.
            const colours = [];
            for (let h = 0; h < 360; h += 3) for (const l of [45, 50, 75]) colours.push(`hsl(${h}, 100%, ${l}%)`);
            for (const l of [20, 49, 50, 80]) colours.push(`hsl(0, 0%, ${l}%)`);
            const found = [];
            for (const colour of colours) {
                window.CHARACTER_COLORS[name] = colour;
                window.applyCharacterTheme();
                // Another character's name in the text, in the same colour, as the site writes it.
                mention.style.cssText = `color: ${colour}; --char: ${colour}`;
                document.getAnimations().forEach(a => { try { a.finish(); } catch (e) { /* endless */ } });
                const texts = {
                    text: role('--text-primary'), white: role('--text-white'), muted: role('--text-muted'),
                    red: role('--red-text'), green: role('--green-text'), yellow: role('--yellow-text'), purple: role('--purple-text'),
                    'accent yellow': role('--accent-yellow-text'), 'system blue': role('--theme-blue-text'),
                    accent: role('--accent-text'), heading: getComputedStyle(sec.firstChild).color, name: getComputedStyle(title).color,
                    mention: getComputedStyle(mention).color,
                };
                for (const ground of ['--bg-main', '--bg-secondary']) {
                    const g = role(ground);
                    for (const [what, c] of Object.entries(texts)) {
                        const r = ratio(c, g);
                        if (r < 4.5) found.push(`${colour}: ${what} ${c} on ${ground} ${g} is ${r.toFixed(2)}:1`);
                    }
                }
            }
            return found;
        });
        expect(failures.slice(0, 12), `${failures.length} below 4.5:1`).toEqual([]);
    });
}

// C-5a: the same on the dark themes. Text in the character's colour takes a lighter
// shade of it where the colour is too dark to read (the owner's pick, "Lighter shade for
// text"), so it reads at 4.5:1 on the dark tone whatever the hue, and a focus ring drawn
// in it at 3:1 (WCAG 1.4.11). A dark character's name and headings keep the colour
// itself, with their white outline (the test after this one).
for (const theme of ['', 'shadow']) {
    test(`on ${theme || 'Dark'}, text and focus rings in a character's colour read on its page's dark tone, whatever the character's hue`, async ({ page }) => {
        await page.route('**/rest/v1/**', r => r.abort());
        await boot(page, { theme }, TEMPLATE);
        // A keyboard focus, so the focus ring is the one a keyboard reader sees.
        await page.locator('a[href]').first().focus();
        await page.keyboard.press('Shift+Tab');
        await page.keyboard.press('Tab');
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
            const focused = document.activeElement;
            if (!focused || focused === document.body || !focused.matches(':focus-visible')) return ['no keyboard focus to read a ring from'];
            const link = document.createElement('a');
            link.href = '#';
            link.className = 'wiki-link';
            link.textContent = 'a link';
            document.querySelector('.main-content-area').appendChild(link);
            const sec = document.createElement('div');
            sec.className = 'wiki-section';
            sec.innerHTML = '<h2 class="section-title">Moves</h2>';
            document.querySelector('.main-content-area').appendChild(sec);
            const title = document.querySelector('.character-title');
            const name = document.querySelector('.character-title').textContent.trim();
            const colours = [];
            for (let h = 0; h < 360; h += 3) for (const l of [20, 35, 45, 50, 60]) colours.push(`hsl(${h}, 100%, ${l}%)`);
            for (const l of [10, 20, 35, 49, 50, 60]) colours.push(`hsl(0, 0%, ${l}%)`);
            const found = [];
            for (const colour of colours) {
                window.CHARACTER_COLORS[name] = colour;
                window.applyCharacterTheme();
                document.getAnimations().forEach(a => { try { a.finish(); } catch (e) { /* endless */ } });
                const ring = getComputedStyle(focused);
                // A dark character's heading and name: the colour itself, with their outline.
                if (document.documentElement.classList.contains('page-character-dark')) {
                    probe.style.color = colour;
                    const own = getComputedStyle(probe).color;
                    for (const [what, el] of [['heading', sec.firstChild], ['name', title]]) {
                        if (getComputedStyle(el).color !== own) found.push(`${colour}: the ${what} is ${getComputedStyle(el).color}, not the colour itself ${own}`);
                    }
                }
                const texts = { accent: role('--accent-text'), link: getComputedStyle(link).color };
                for (const ground of ['--bg-main', '--bg-secondary']) {
                    const g = role(ground);
                    for (const [what, c] of Object.entries(texts)) {
                        const r = ratio(c, g);
                        if (r < 4.5) found.push(`${colour}: ${what} ${c} on ${ground} ${g} is ${r.toFixed(2)}:1`);
                    }
                    const r = ratio(ring.outlineColor, g);
                    if (ring.outlineStyle === 'none' || r < 3) found.push(`${colour}: focus ring ${ring.outlineStyle} ${ring.outlineColor} on ${ground} ${g} is ${r.toFixed(2)}:1`);
                }
            }
            return found;
        });
        expect(failures.slice(0, 12), `${failures.length} below the line`).toEqual([]);
    });
}

// A dark character (lightness under 50%) has its headings and name drawn in its own
// colour with a white outline. Some of those colours are still bright to the eye, so on
// a light theme they take the darker shade, as text in a character's colour does there
// (#323, the owner's pick "Darker shade for text").
test('on a light theme, a dark character\'s headings and name take the darker shade of its colour', async ({ page }) => {
    await page.route('**/rest/v1/**', r => r.abort());
    const YELLOW = 'hsl(60, 100%, 45%)';
    const heads = () => page.evaluate(() => {
        const sec = document.createElement('div');
        sec.className = 'wiki-section';
        sec.innerHTML = '<h2 class="section-title">Moves</h2>';
        document.querySelector('.main-content-area').appendChild(sec);
        document.getAnimations().forEach(a => { try { a.finish(); } catch (e) { /* endless */ } });
        return {
            heading: getComputedStyle(sec.firstChild).color,
            name: getComputedStyle(document.querySelector('.character-title')).color,
            dark: document.documentElement.classList.contains('page-character-dark'),
        };
    });
    await boot(page, {}, TEMPLATE);
    await giveColour(page, YELLOW);
    const dark = await heads();
    expect(dark.dark, 'a dark character, by its lightness').toBe(true);
    expect(dark.heading, 'Dark: the colour itself').toBe('rgb(230, 230, 0)');
    expect(dark.name, 'Dark: the colour itself').toBe('rgb(230, 230, 0)');
    for (const theme of LIGHT) {
        await boot(page, { theme }, TEMPLATE);
        await giveColour(page, YELLOW);
        const lit = await heads();
        for (const what of ['heading', 'name']) {
            const [l, , h] = (lit[what].match(/oklch\(([\d.]+) ([\d.]+) ([\d.]+)/) || [0, 1, 0, 0]).slice(1).map(Number);
            expect(l, `${theme}: the ${what} darker (${lit[what]})`).toBeLessThanOrEqual(0.5);
            expect(Math.abs(h - 110), `${theme}: the ${what} still yellow`).toBeLessThan(10);
        }
    }
});

// A name the site colours itself comes with its colour inline. An invented character
// in a light yellow, so no real character's colour is relied on.
test('on a light theme, a character\'s name in text takes a darker shade of its colour', async ({ page }) => {
    const mention = () => page.evaluate(() => {
        window.CHARACTER_COLORS = { Zelvaar: '#ffe066' };
        const p = document.createElement('p');
        p.className = 'wiki-text';
        p.textContent = 'Zelvaar wins the trade.';
        document.querySelector('.main-content-area').appendChild(p);
        window.applyInternalStyling();
        const name = p.querySelector('.sc-char');
        return name ? getComputedStyle(name).color : 'no name drawn';
    });
    await boot(page, {}, '/systems/hud/index.html');
    expect(await mention(), 'Dark: the colour itself').toBe('rgb(255, 224, 102)');
    await boot(page, { theme: 'light' }, '/systems/hud/index.html');
    const lit = await mention();
    const [l, , h] = (lit.match(/oklch\(([\d.]+) ([\d.]+) ([\d.]+)/) || [0, 1, 0, 0]).slice(1).map(Number);
    expect(l, `light: darker (${lit})`).toBeLessThanOrEqual(0.5);
    expect(Math.abs(h - 95), 'still yellow').toBeLessThan(10);
});

// C-5a: words whose colour comes from a class or inline and not from a text shade: a
// banner's title in each banner colour, a Character Navigation name in its neighbour's
// colour, and a [color=] tag's words (through the real format engine). On a light
// theme each reads at 4.5:1 where the site draws it: a banner on its own panel, the
// names in a profile card, the words in a Block panel. Over every third hue for the
// two that take any colour, on a page with no character tone, whose panels are the
// theme's own.
for (const theme of LIGHT) {
    test(`on ${theme}, banner titles, Character Navigation names and [color=] words read at 4.5:1`, async ({ page }) => {
        await page.route('**/rest/v1/**', r => r.abort());
        await boot(page, { theme }, TEMPLATE);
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
            // The colour behind an element as drawn: every background up to the first
            // solid one, painted in order, so a translucent tint counts as it shows.
            const alpha = colour => {
                ctx.clearRect(0, 0, 1, 1);
                ctx.fillStyle = colour;
                ctx.fillRect(0, 0, 1, 1);
                return ctx.getImageData(0, 0, 1, 1).data[3];
            };
            const ground = el => {
                const layers = [];
                for (let n = el; n; n = n.parentElement) {
                    const bg = getComputedStyle(n).backgroundColor;
                    const a = alpha(bg);
                    if (a > 0) layers.push(bg);
                    if (a === 255) break;
                }
                ctx.clearRect(0, 0, 1, 1);
                ctx.fillStyle = '#fff';
                ctx.fillRect(0, 0, 1, 1);
                for (const bg of layers.reverse()) { ctx.fillStyle = bg; ctx.fillRect(0, 0, 1, 1); }
                const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
                return `rgb(${r}, ${g}, ${b})`;
            };
            const host = document.querySelector('.main-content-area');
            const found = [];
            const check = (what, el) => {
                if (getComputedStyle(el).color === getComputedStyle(el.closest('p, nav, .site-banner')).color) found.push(`${what}: drawn in the text colour around it`);
                const r = ratio(getComputedStyle(el).color, ground(el));
                if (r < 4.5) found.push(`${what}: ${getComputedStyle(el).color} on ${ground(el)} is ${r.toFixed(2)}:1`);
            };
            for (const tone of ['yellow', 'orange', 'red', 'magenta', 'cyan', 'grey', 'green']) {
                const banner = document.createElement('div');
                banner.className = `site-banner banner-${tone}`;
                banner.innerHTML = '<div class="site-banner-body"><strong class="site-banner-title">Work In Progress</strong></div>';
                host.appendChild(banner);
                check(`${tone} banner title`, banner.querySelector('.site-banner-title'));
            }
            const colours = [];
            for (let h = 0; h < 360; h += 3) for (const l of [45, 50, 75]) colours.push(`hsl(${h}, 100%, ${l}%)`);
            const card = document.createElement('div');
            card.className = 'wiki-section profile-card';
            card.innerHTML = `<nav class="profile-pager"><div class="profile-pager-tiles">${colours.map(c => `<a class="profile-pager-link" href="#" style="--pager-color: ${c};"><span class="profile-pager-name">Zelvaar</span></a>`).join('')}</div></nav>`;
            host.appendChild(card);
            card.querySelectorAll('.profile-pager-name').forEach((el, i) => check(`${colours[i]} Character Navigation name`, el));
            const panel = document.createElement('div');
            panel.className = 'wiki-section';
            const p = document.createElement('p');
            p.className = 'wiki-text';
            p.textContent = colours.map(c => `[color=${c}]words[/color]`).join(' ');
            panel.appendChild(p);
            host.appendChild(panel);
            window.applyInternalStyling();
            const tagged = p.querySelectorAll('.sc-color');
            if (tagged.length !== colours.length) found.push(`${tagged.length} [color=] spans drawn of ${colours.length}`);
            tagged.forEach((el, i) => check(`${colours[i]} [color=] words`, el));
            return found;
        });
        expect(failures.slice(0, 12), `${failures.length} below 4.5:1`).toEqual([]);
    });
}

// C-5a: on a dark theme, in both looks, a banner's title in each banner colour reads at
// 4.5:1 on its panel. The magenta one (Unverified Data) read 4.2:1 on Classic's.
test('on Dark and Shadow, in both looks, every banner colour\'s title reads at 4.5:1', async ({ page }) => {
    const failures = [];
    for (const look of ['default', 'classic']) {
        for (const theme of ['', 'shadow']) {
            await boot(page, { look, theme });
            const found = await page.evaluate(() => {
                const ctx = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
                const lum = colour => {
                    ctx.clearRect(0, 0, 1, 1);
                    ctx.fillStyle = colour;
                    ctx.fillRect(0, 0, 1, 1);
                    return [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3).map(v => {
                        v /= 255;
                        return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
                    }).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
                };
                const out = [];
                for (const tone of ['yellow', 'orange', 'red', 'magenta', 'cyan', 'grey', 'green']) {
                    const banner = window.siteBanner({ tone, title: 'Unverified Data', text: 'A line.' });
                    document.querySelector('.main-content-area').appendChild(banner);
                    const title = getComputedStyle(banner.querySelector('.site-banner-title')).color;
                    const ground = getComputedStyle(banner).backgroundColor;
                    const [x, y] = [lum(title), lum(ground)].sort((p, q) => q - p);
                    const r = (x + 0.05) / (y + 0.05);
                    if (r < 4.5) out.push(`${tone}: ${title} on ${ground} is ${r.toFixed(2)}:1`);
                }
                return out;
            });
            failures.push(...found.map(f => `${look}, ${theme || 'Dark'}: ${f}`));
        }
    }
    expect(failures).toEqual([]);
});

// C-5b: a callout's hover text and its tooltip's title are drawn in the callout's colour,
// and axe sees neither: one is a hover state, the other opens on hover. Like the tier
// labels, each takes the text floor on a dark theme and the darker shade on a light one.
test('a callout\'s hover text and its tooltip\'s title read at 4.5:1 under every theme', async ({ page }) => {
    const failures = [];
    for (const theme of ['', 'shadow', ...LIGHT]) {
        await boot(page, { look: 'default', theme }, TEMPLATE);
        for (const intent of ['tip', 'warning', 'danger', 'info']) {
            await page.evaluate(intent => {
                document.querySelector('.test-callout')?.remove();
                const wrap = Object.assign(document.createElement('div'), { className: 'test-callout' });
                wrap.innerHTML = window.generateHTMLForBlocks([{ type: 'callout', intent, title: 'A title', content: 'Some words.' }]);
                document.querySelector('.main-content-area').prepend(wrap);
            }, intent);
            const callout = page.locator('.test-callout .inline-callout-btn');
            await callout.hover();
            const found = await callout.evaluate(el => {
                document.getAnimations().forEach(a => { try { a.finish(); } catch (e) { /* endless */ } });
                const ctx = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
                const lum = colour => {
                    ctx.clearRect(0, 0, 1, 1);
                    ctx.fillStyle = colour;
                    ctx.fillRect(0, 0, 1, 1);
                    return [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3).map(v => {
                        v /= 255;
                        return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
                    }).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
                };
                const ratio = (fg, bg) => { const [x, y] = [lum(fg), lum(bg)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
                window.showTooltipFor(el, decodeURIComponent(el.dataset.tooltip));
                const tip = document.getElementById(el.getAttribute('aria-describedby'));
                const title = tip.querySelector('.callout-tooltip-title');
                const pairs = {
                    hover: [getComputedStyle(el).color, getComputedStyle(el).backgroundColor],
                    tooltip: [getComputedStyle(title).color, getComputedStyle(tip).backgroundColor],
                };
                window.hideTooltip();
                return Object.entries(pairs).map(([what, [fg, bg]]) => [what, fg, bg, ratio(fg, bg)]).filter(([, , , r]) => r < 4.5);
            });
            failures.push(...found.map(([what, fg, bg, r]) => `${theme || 'Dark'}, ${intent} ${what}: ${fg} on ${bg} is ${r.toFixed(2)}:1`));
        }
    }
    expect(failures).toEqual([]);
});

// C-5a: a link with no colour of its own drew the browser's blue, made for a white
// page (2:1 on Dark). It takes the accent's text shade, in both looks and every theme.
test('a plain link in a page\'s text reads at 4.5:1 in both looks under every theme, in the accent and not the browser\'s blue', async ({ page }) => {
    for (const look of ['default', 'classic']) {
        for (const theme of ['', 'shadow', ...LIGHT]) {
            await boot(page, { look, theme });
            const seen = await page.evaluate(() => {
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
                const link = document.querySelector('.strategy-paragraph a[href="terms.html"]');
                const probe = document.createElement('i');
                probe.style.cssText = 'color: var(--accent-text); transition: none';
                link.parentElement.appendChild(probe);
                const colour = getComputedStyle(link).color;
                const ground = getComputedStyle(document.body).backgroundColor;
                const [x, y] = [lum(colour), lum(ground)].sort((p, q) => q - p);
                return { colour, accent: getComputedStyle(probe).color, ratio: (x + 0.05) / (y + 0.05) };
            });
            const where = `${look}, ${theme || 'Dark'}`;
            expect(seen.colour, `${where}: the accent's text shade`).toBe(seen.accent);
            expect(seen.ratio, `${where}: ${seen.colour} reads`).toBeGreaterThanOrEqual(4.5);
        }
    }
});

// C-5a: the status colours' words on their own tinted buttons, muted text and the footer
// note read at 4.5:1 in both looks under every theme. Red and purple read 3.8 and 3.6:1 on
// Classic's tinted buttons on Dark, Brown Paper's green 4.3:1 on its own, Brown Paper's
// muted text 3.9 to 4.4:1, the footer note was muted text at 70% (2.5 to 4.4:1), and the
// grey Dark used for labels and the subtitle 3.5:1.
test('status words on their buttons, muted text and the footer note read at 4.5:1 in both looks under every theme', async ({ page }) => {
    const failures = [];
    for (const look of ['default', 'classic']) {
        for (const theme of ['', 'shadow', ...LIGHT]) {
            await boot(page, { look, theme });
            const found = await page.evaluate(() => {
                document.getAnimations().forEach(a => { try { a.finish(); } catch (e) { /* endless */ } });
                const canvas = Object.assign(document.createElement('canvas'), { width: 1, height: 1 });
                const ctx = canvas.getContext('2d', { willReadFrequently: true });
                const paint = colours => {
                    ctx.clearRect(0, 0, 1, 1);
                    for (const c of colours) { ctx.fillStyle = c; ctx.fillRect(0, 0, 1, 1); }
                    return [...ctx.getImageData(0, 0, 1, 1).data];
                };
                const lum = colour => paint([colour]).slice(0, 3).map(v => {
                    v /= 255;
                    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
                }).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
                const ratio = (a, b) => {
                    const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
                    return (x + 0.05) / (y + 0.05);
                };
                // Every background up to the first solid one, painted in order.
                const ground = el => {
                    const layers = [];
                    for (let n = el; n; n = n.parentElement) {
                        const bg = getComputedStyle(n).backgroundColor;
                        const a = paint([bg])[3];
                        if (a > 0) layers.push(bg);
                        if (a === 255) break;
                    }
                    const [r, g, b] = paint(['#fff', ...layers.reverse()]);
                    return `rgb(${r}, ${g}, ${b})`;
                };
                const out = [];
                const check = (what, el) => {
                    const cs = getComputedStyle(el);
                    if (cs.opacity !== '1') out.push(`${what}: drawn at opacity ${cs.opacity}`);
                    const r = ratio(cs.color, ground(el));
                    if (r < 4.5) out.push(`${what}: ${cs.color} on ${ground(el)} is ${r.toFixed(2)}:1`);
                };
                const host = document.querySelector('.main-content-area');
                const panel = document.createElement('div');
                panel.className = 'wiki-section';
                host.appendChild(panel);
                for (const where of [host, panel]) {
                    const label = where === panel ? 'on a panel' : 'on the page';
                    for (const tone of ['regular', 'blue', 'green', 'red', 'yellow', 'purple']) {
                        const b = document.createElement('button');
                        b.className = `btn-sys btn-sys-${tone}`;
                        b.textContent = 'Clear all';
                        where.appendChild(b);
                        check(`${tone} button ${label}`, b);
                    }
                    for (const role of ['--text-muted', '--grey-88']) {
                        const i = document.createElement('i');
                        i.style.cssText = `color: var(${role}); transition: none`;
                        i.textContent = 'muted';
                        where.appendChild(i);
                        check(`${role} ${label}`, i);
                    }
                }
                check('the footer note', document.querySelector('.site-footer-note'));
                return out;
            });
            failures.push(...found.map(f => `${look}, ${theme || 'Dark'}: ${f}`));
        }
    }
    expect(failures).toEqual([]);
});

test('a box\'s title reads at 4.5:1 in every tone and Color tone, under every theme', async ({ page }) => {
    await boot(page, {});
    await page.locator('#dock-btn-settings').click();
    await expect(page.locator('#site-settings-overlay')).toBeVisible();
    const low = await page.evaluate(() => {
        const pen = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
        const light = css => {
            pen.fillStyle = css;
            pen.fillRect(0, 0, 1, 1);
            return [...pen.getImageData(0, 0, 1, 1).data].slice(0, 3).map(v => v / 255)
                .map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
                .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
        };
        const box = document.getElementById('site-settings-overlay');
        const { THEMES, SWATCHES, set } = window.siteSettings;
        const found = [];
        for (const look of ['default', 'classic']) for (const theme of Object.keys(THEMES)) for (const accent of ['', ...SWATCHES.accent]) {
            set('look', look); set('theme', theme); set('accent', accent);
            for (const tone of ['', 'tone-red', 'tone-yellow', 'tone-green', 'tone-purple']) {
                box.className = `site-dialog ${tone}`;
                // A change of color still takes a frame with animations off.
                document.getAnimations().forEach(a => { try { a.finish(); } catch (e) { /* endless */ } });
                const [x, y] = [getComputedStyle(box.querySelector('h3')).color, getComputedStyle(box.querySelector('.dialog-header')).backgroundColor].map(light).sort((p, q) => q - p);
                const ratio = (x + 0.05) / (y + 0.05);
                if (ratio < 4.5) found.push(`${look}, ${theme || 'Dark'}, ${accent || 'own accent'}, ${tone || 'blue'}: ${ratio.toFixed(2)}`);
            }
        }
        return found;
    });
    expect(low).toEqual([]);
});

test('on a light theme, text in a status colour takes a darker shade of its hue, and its border keeps the colour', async ({ page }) => {
    const kofi = () => page.evaluate(() => {
        document.getAnimations().forEach(a => { try { a.finish(); } catch (e) { /* endless */ } });
        const cs = getComputedStyle(document.querySelector('.kofi-btn-wrapper .btn-sys-yellow'));
        return { text: cs.color, edge: cs.borderTopColor };
    });
    await boot(page, {});
    const dark = await kofi();
    expect(dark.text, 'Dark: the words are the colour itself').toBe(dark.edge);

    await boot(page, { theme: 'shadow' });
    expect(await kofi(), 'a dark theme keeps the colour').toEqual(dark);

    for (const theme of LIGHT) {
        await boot(page, { theme });
        const lit = await kofi();
        expect(lit.edge, `${theme}: the border keeps the colour`).toBe(dark.edge);
        // oklch(L C H): at most half lightness, and the same hue as the colour's.
        const [l, , h] = lit.text.match(/oklch\(([\d.]+) ([\d.]+) ([\d.]+)/).slice(1).map(Number);
        expect(l, `${theme}: darker`).toBeLessThanOrEqual(0.5);
        expect(Math.abs(h - 86), `${theme}: still yellow`).toBeLessThan(10);
    }
});
