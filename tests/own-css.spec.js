// A reader's own stylesheet (Site Settings > Custom, v1.4). The owner's list: "Let the user
// upload their own CSS stylesheet to fully customize Dogslamloop Wiki to their liking". It
// works on every page but the staff ones, may load pictures from other websites with a
// warning, and is kept on the device; the owner's picks.
//
// A sheet may come from a stranger who calls it a theme, so half of this is what one may
// not do. Every check reads what the browser drew or asked for.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const PAGE = '/privacy-policy.html';

async function open(page, url = PAGE) {
    await page.addInitScript(() => {
        if (!localStorage.getItem('dsl_site_settings')) localStorage.setItem('dsl_site_settings', JSON.stringify({ motionOff: true }));
        new MutationObserver((_, obs) => {
            if (!document.body) return;
            window.__groundAtBody = getComputedStyle(document.documentElement).getPropertyValue('--bg-main').trim();
            obs.disconnect();
        }).observe(document, { childList: true, subtree: true });
    });
    await page.goto(url, { waitUntil: 'networkidle' });
}

async function openCustom(page) {
    await page.locator('#dock-btn-settings').click();
    await page.locator('#site-settings-overlay').getByRole('tab', { name: 'Custom' }).click();
    await expect(page.getByLabel('Your CSS')).toBeVisible();
}

const part = page => page.locator('#site-setting-css');
const note = page => part(page).getByRole('status');
const wrong = page => part(page).locator('.site-setting-problems');
const press = (page, name) => part(page).getByRole('button', { name, exact: true }).click();
async function save(page, css) {
    await page.getByLabel('Your CSS').fill(css);
    await press(page, 'SAVE');
}
const look = (page, selector, property) => page.locator(selector).first().evaluate((el, p) => {
    // A change of color still takes a frame with animations off.
    document.getAnimations().forEach(a => { try { a.finish(); } catch (e) { /* endless */ } });
    return getComputedStyle(el).getPropertyValue(p);
}, property);

test('a saved stylesheet is drawn at once, over the look, the theme and the site\'s !important rules, and before the next page is', async ({ page }) => {
    await open(page);
    await openCustom(page);
    await page.evaluate(() => window.siteSettings.set('theme', 'light'));
    expect(await look(page, 'body', 'padding-left'), 'setup: .p-0 is !important').toBe('0px');
    await page.getByLabel('Your CSS').pressSequentially(':root { --bg-main: rgb(1, 40, 30); }');
    await expect(note(page)).toHaveText('Not saved yet.');
    expect(await look(page, 'body', 'background-color'), 'nothing before SAVE').not.toBe('rgb(1, 40, 30)');
    await save(page, ':root { --bg-main: rgb(1, 40, 30); }\n.site-title { letter-spacing: 7px; }\n.p-0 { padding: 9px !important; }');
    await expect(note(page)).toContainText('Saved and in use');
    await expect(page.getByLabel('Use my own stylesheet')).toBeChecked();
    expect(await look(page, 'body', 'background-color')).toBe('rgb(1, 40, 30)');
    expect(await look(page, '.site-title', 'letter-spacing')).toBe('7px');
    expect(await look(page, 'body', 'padding-left'), 'its !important wins').toBe('9px');

    for (const url of ['/terms.html', '/characters/Template/index.html', '/edit.html', '/tier-editor.html']) {
        await page.goto(url, { waitUntil: 'domcontentloaded' });
        expect(await page.evaluate(() => window.__groundAtBody), url).toBe('rgb(1, 40, 30)');
    }

    await page.goto(PAGE, { waitUntil: 'networkidle' });
    await openCustom(page);
    await expect(page.getByLabel('Your CSS')).toHaveValue(/letter-spacing: 7px/);
    await page.getByLabel('Use my own stylesheet').uncheck();
    expect(await look(page, '.site-title', 'letter-spacing')).not.toBe('7px');
    await expect(note(page)).toHaveText('Off, but the stylesheet is still in your settings.');
    await page.getByLabel('Use my own stylesheet').check();
    expect(await look(page, '.site-title', 'letter-spacing')).toBe('7px');
});

test('a color set once reaches everything that uses it, boxes and lists too, in either look', async ({ page }) => {
    await open(page);
    await openCustom(page);
    const box = '#site-settings-overlay';
    for (const look_ of ['default', 'classic']) {
        await page.evaluate(l => window.siteSettings.set('look', l), look_);
        await save(page, '.site-title { letter-spacing: 3px; }');
        const before = [await look(page, box, 'background-color'), await look(page, box, 'border-left-color')];
        await save(page, ':root { --bg-main: rgb(10, 60, 40); --border-color: rgb(90, 160, 130); }');
        expect([await look(page, box, 'background-color'), await look(page, box, 'border-left-color')], look_).toEqual(['rgb(10, 60, 40)', 'rgb(90, 160, 130)']);
        // The starter file names them all, and only in its comments.
        await save(page, fs.readFileSync(path.join(ROOT, 'style', 'own', 'starter.css'), 'utf8'));
        expect([await look(page, box, 'background-color'), await look(page, box, 'border-left-color')], `${look_}: a sheet that sets none of them leaves the greys alone`).toEqual(before);
    }
});

test('the Overseer, the owner tools and the post editor never draw it, whatever is stored or set', async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
        localStorage.setItem('dsl_own_css', ':root { --bg-main: rgb(1, 40, 30) !important; }');
        localStorage.setItem('dsl_site_settings', JSON.stringify({ ownCss: true }));
    });
    await page.goto(PAGE, { waitUntil: 'domcontentloaded' });
    expect(await page.evaluate(() => window.__groundAtBody), 'setup: it is on').toBe('rgb(1, 40, 30)');
    for (const url of ['/overseer.html', '/owner.html', '/post-editor.html']) {
        await page.goto(url, { waitUntil: 'networkidle' });
        await page.evaluate(() => { window.siteSettings.set('look', 'classic'); window.siteSettings.set('look', 'default'); });
        expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--bg-main').trim()), url).not.toBe('rgb(1, 40, 30)');
        expect(await page.locator('style[id^="site-own-css"]').count(), url).toBe(0);
    }
});

test('a file is uploaded, named and used; a bad one says what is wrong and leaves the one before in use; removed, it is gone', async ({ page }) => {
    await open(page);
    await openCustom(page);
    const upload = (name, text) => part(page).locator('input[type="file"]').setInputFiles({ name, mimeType: 'text/css', buffer: Buffer.from(text) });
    await upload('my-wiki.css', '.site-title { letter-spacing: 5px; }');
    await expect(note(page)).toContainText('my-wiki.css, 0.0 KB');
    expect(await look(page, '.site-title', 'letter-spacing')).toBe('5px');

    await upload('page.html', '<!DOCTYPE html><p>Not a stylesheet</p>');
    await expect(wrong(page)).toHaveText('There is no CSS rule in it.');
    await upload('big.css', `.a { color: red; } /* ${'x'.repeat(101 * 1024)} */`);
    await expect(wrong(page)).toHaveText('It is 102 KB, and 100 KB is the most.');
    await upload('import.css', '.a { color: red; }\n@import "https://example.com/all.css";');
    await expect(wrong(page)).toContainText('Line 2: @import');
    await expect(note(page)).toHaveText("Not saved: something's gone wrong.");
    expect(await look(page, '.site-title', 'letter-spacing'), 'the first one').toBe('5px');
    await page.reload({ waitUntil: 'networkidle' });
    expect(await look(page, '.site-title', 'letter-spacing')).toBe('5px');

    await openCustom(page);
    const [file] = await Promise.all([page.waitForEvent('download'), press(page, 'DOWNLOAD')]);
    expect(file.suggestedFilename()).toBe('my-wiki.css');
    expect(fs.readFileSync(await file.path(), 'utf8')).toBe('.site-title { letter-spacing: 5px; }');

    await press(page, 'REMOVE');
    await page.locator('#site-confirm-ok').click();
    await expect(note(page)).toHaveText('Removed.');
    await expect(page.getByLabel('Your CSS')).toHaveValue('');
    await expect(page.getByLabel('Use my own stylesheet')).toBeDisabled();
    expect(await look(page, '.site-title', 'letter-spacing')).not.toBe('5px');
    expect(await page.evaluate(() => localStorage.getItem('dsl_own_css'))).toBe(null);
});

test('?safe=1 keeps a stylesheet that hides everything off until the tab closes, and the box can turn it back on', async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
        localStorage.setItem('dsl_own_css', 'body { display: none !important; }');
        localStorage.setItem('dsl_site_settings', JSON.stringify({ ownCss: true }));
    });
    await page.goto(PAGE, { waitUntil: 'networkidle' });
    await expect(page.locator('#dock-btn-settings'), 'setup: the way out is hidden').toBeHidden();

    await page.goto(`${PAGE}?safe=1`, { waitUntil: 'networkidle' });
    await expect(page.locator('#dock-btn-settings')).toBeVisible();
    await page.goto('/terms.html', { waitUntil: 'networkidle' });
    await expect(page.locator('#dock-btn-settings'), 'on the next page too').toBeVisible();
    await openCustom(page);
    await expect(note(page)).toContainText('Off for this visit');
    await expect(page.getByLabel('Use my own stylesheet')).not.toBeChecked();
    await save(page, '.site-title { letter-spacing: 4px; }');
    expect(await look(page, '.site-title', 'letter-spacing'), 'mended and saved, it is on again').toBe('4px');
});

test('on a phone every button of it can be pressed, with the text and the messages open', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 740 });
    await open(page);
    await page.evaluate(() => window.openSiteSettings());
    await page.locator('#site-settings-overlay').getByRole('tab', { name: 'Custom' }).click();
    await save(page, '@import "a.css";');
    await expect(wrong(page)).toContainText('@import');
    // Each scrolled into view and on top where it is drawn.
    const under = await part(page).locator('textarea, button, a').evaluateAll(els => els.filter(el => {
        el.scrollIntoView({ block: 'center', behavior: 'instant' });
        const r = el.getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return !(hit && (el === hit || el.contains(hit)));
    }).map(el => el.textContent || el.tagName));
    expect(under).toEqual([]);
    expect(await page.locator('.site-settings-body').evaluate(b => b.scrollWidth <= b.clientWidth), 'nothing cut off').toBe(true);
});

// --- WHAT ONE MAY NOT DO ---

const check = (page, css) => page.evaluate(c => window.checkOwnCss(c), css);

test('pictures from another website load with a warning that names it, and the Main Dashboard blocks them', async ({ page }) => {
    const asked = [];
    await page.route('https://pictures.example/**', r => { asked.push(new URL(page.url()).pathname); return r.abort(); });
    await open(page);
    await openCustom(page);
    await save(page, 'body { background-image: url(https://pictures.example/wall.png); }');
    await expect(wrong(page)).toBeEmpty();
    await expect(note(page)).toContainText('It loads pictures from pictures.example: that website sees your IP address');
    await expect.poll(() => asked).toContain(PAGE);
    await page.goto('/index.html', { waitUntil: 'networkidle' });
    expect(asked, 'the home page\'s own policy').not.toContain('/index.html');
    // The wiki's own pictures and one inside the file are nobody else's business.
    await page.goto(PAGE, { waitUntil: 'networkidle' });
    await openCustom(page);
    const own = await check(page, 'body { background: url(/medias/images/DogslamloopIcon.webp), url("data:image/png;base64,iVBORw0KGgo="), url(https://gtqswjspxymjdopljmfi.supabase.co/storage/v1/object/public/wiki-media/a.webp); }');
    expect(own).toEqual({ problems: [], websites: [], pictures: [], fonts: [] });
});

// The two font services (FONT_SERVICES in own_css.js). Their stylesheets and files are
// served here, the font being the site's own file, so nothing is fetched from them.
const RUBIK = fs.readFileSync(path.join(ROOT, 'fonts', 'Rubik-Latin.woff2'));
async function serveFonts(page) {
    const asked = [];
    const answer = (body, contentType) => r => {
        asked.push(new URL(r.request().url()).host);
        return r.fulfill({ body, contentType, headers: { 'Access-Control-Allow-Origin': '*' } });
    };
    const sheet = (family, file) => answer(`@font-face { font-family: '${family}'; src: url(${file}) format('woff2'); }`, 'text/css');
    await page.route('https://fonts.googleapis.com/**', sheet('Probe Google', 'https://fonts.gstatic.com/s/probe/v1/probe.woff2'));
    await page.route('https://fonts.gstatic.com/**', answer(RUBIK, 'font/woff2'));
    await page.route(/^https:\/\/fonts\.bunny\.net\/css2?\?/, sheet('Probe Bunny', 'https://fonts.bunny.net/probe/files/probe.woff2'));
    await page.route('https://fonts.bunny.net/probe/files/**', answer(RUBIK, 'font/woff2'));
    return asked;
}
// A face has loaded, which a browser does only for text drawn in it.
const drawsWith = (page, family) => page.evaluate(async name => {
    await document.fonts.ready;
    return [...document.fonts].some(f => f.family.replace(/["']/g, '') === name && f.status === 'loaded');
}, family);

test('a font from Google Fonts or Bunny Fonts is drawn, the Main Dashboard too, and the box names the service', async ({ page }) => {
    const asked = await serveFonts(page);
    await page.addInitScript(() => {
        window.__refused = [];
        document.addEventListener('securitypolicyviolation', e => window.__refused.push(`${e.effectiveDirective} ${e.blockedURI}`));
    });
    const lines = {
        'Google Fonts': ["@import url('https://fonts.googleapis.com/css2?family=Probe+Google&display=swap');\nbody { font-family: 'Probe Google', monospace; }", 'Probe Google', ['fonts.googleapis.com', 'fonts.gstatic.com']],
        'Bunny Fonts': ['@import "https://fonts.bunny.net/css?family=probe-bunny:400";\nbody { font-family: "Probe Bunny", monospace; }', 'Probe Bunny', ['fonts.bunny.net', 'fonts.bunny.net']],
    };
    for (const [service, [css, family, hosts]] of Object.entries(lines)) {
        await open(page);
        await openCustom(page);
        asked.length = 0;
        await save(page, css);
        await expect(wrong(page)).toBeEmpty();
        await expect(note(page)).toContainText(`It loads fonts from ${service}: that website sees your IP address.`);
        await expect.poll(() => drawsWith(page, family), service).toBe(true);
        expect(asked, `${service}: its stylesheet and its file`).toEqual(hosts);
        // The one page with a Content-Security-Policy lets the service in: a sheet saved there,
        // after the policy is read, and one it arrives with.
        await page.evaluate(() => localStorage.removeItem('dsl_own_css'));
        await page.goto('/index.html', { waitUntil: 'networkidle' });
        await openCustom(page);
        await save(page, css);
        await expect.poll(() => drawsWith(page, family), `${service}, saved on the Main Dashboard`).toBe(true);
        await page.reload({ waitUntil: 'networkidle' });
        await expect.poll(() => drawsWith(page, family), `${service} on the Main Dashboard`).toBe(true);
        expect(await page.evaluate(() => window.__refused.filter(r => /fonts\./.test(r)))).toEqual([]);
    }
});

test('only the two services\' font stylesheets and files pass, at the top, and no font sits beside an outside picture', async ({ page }) => {
    await open(page);
    await openCustom(page);
    const google = '@import url(https://fonts.googleapis.com/css2?family=A:wght@400;700&display=swap);';
    const allowed = {
        "Google's line": [`${google}\na { font-family: A }`, ['Google Fonts']],
        "Google's older line": ['@import url(https://fonts.googleapis.com/css?family=A);\na { font-family: A }', ['Google Fonts']],
        "Bunny's line, after @charset and a comment": ['@charset "utf-8";\n/* fonts */\n@import url("https://fonts.bunny.net/css2?family=a:400");\na { font-family: a }', ['Bunny Fonts']],
        'an escaped @import': ['@\\69mport "https://fonts.bunny.net/css?family=a";\na { font-family: a }', ['Bunny Fonts']],
        'both': [`${google}\n@import url(https://fonts.bunny.net/css?family=b);\na { font-family: A, b }`, ['Google Fonts', 'Bunny Fonts']],
        "a face from Google's files": ["@font-face { font-family: A; src: url(https://fonts.gstatic.com/s/a/v1/a.woff2) format('woff2'); }\na { font-family: A }", ['Google Fonts']],
        "a face from Bunny's files": ['@font-face { font-family: a; src: url("https://fonts.bunny.net/a/files/a-latin-400-normal.woff2"); }', ['Bunny Fonts']],
        "beside the wiki's own pictures": [`${google}\nbody { background: url(/medias/images/DogslamloopIcon.webp), url(https://gtqswjspxymjdopljmfi.supabase.co/storage/v1/object/public/wiki-media/a.webp); font-family: A }`, ['Google Fonts']],
    };
    for (const [how, [css, fonts]] of Object.entries(allowed)) {
        expect(await check(page, css), how).toEqual({ problems: [], websites: [], pictures: [], fonts });
    }
    const refused = {
        "another website's stylesheet": ['@import url(https://spy.example/css2?family=a);', '@import loads another stylesheet'],
        "a name that only starts like Google's": ['@import url(https://fonts.googleapis.com.spy.example/css2?family=a);', '@import loads another stylesheet'],
        "Google's name in the path": ['@import url(https://spy.example/fonts.googleapis.com/css2);', '@import loads another stylesheet'],
        'not https': ['@import url(http://fonts.googleapis.com/css2?family=a);', '@import loads another stylesheet'],
        'a port': ['@import url(https://fonts.googleapis.com:8443/css2?family=a);', '@import loads another stylesheet'],
        'an account in front': ['@import url(https://spy@fonts.googleapis.com/css2?family=a);', '@import loads another stylesheet'],
        'not a font stylesheet': ['@import url(https://fonts.googleapis.com/a.css);', '@import loads another stylesheet'],
        "the files' website as a stylesheet": ['@import url(https://fonts.gstatic.com/css2?family=a);', '@import loads another stylesheet'],
        'Fontsource on jsDelivr': ['@import url(https://cdn.jsdelivr.net/npm/@fontsource/rubik/index.css);', '@import loads another stylesheet'],
        'no address': ['@import ;\na { color: red }', '@import loads another stylesheet'],
        'no address, then a font stylesheet in a rule': ['@import ;\na { background: url(https://fonts.googleapis.com/css2?family=a) }', '@import loads another stylesheet'],
        'after a rule': [`a { color: red }\n${google}`, 'Line 2: @import works only at the very top'],
        "a face from Google's stylesheet website": ['@font-face { font-family: a; src: url(https://fonts.googleapis.com/a.woff2) }', 'a font from another website (fonts.googleapis.com)'],
        'a face on jsDelivr': ['@font-face { font-family: a; src: url(https://cdn.jsdelivr.net/npm/@fontsource/rubik/files/rubik-latin-400-normal.woff2) }', 'a font from another website (cdn.jsdelivr.net)'],
        "Google's line beside an outside picture": [`${google}\nbody { background: url(https://spy.example/wall) }`, 'Line 1: a stylesheet with pictures from other websites cannot bring a font too'],
        "Google's face beside an outside picture": ['body { background: url(https://spy.example/wall) }\n@font-face { font-family: a; src: url(https://fonts.gstatic.com/s/a.woff2) }', 'Line 2: a stylesheet with pictures from other websites cannot bring a font too'],
        "an @import that brings an outside picture with it": [`@import url(https://fonts.googleapis.com/css2?family=a) supports(background: url(https://spy.example/x));`, 'cannot bring a font too'],
    };
    const let_by = [];
    for (const [how, [css, says]] of Object.entries(refused)) {
        const { problems } = await check(page, css);
        if (!problems.join(' ').includes(says)) let_by.push(`${how}: ${JSON.stringify(problems)}`);
    }
    expect(let_by).toEqual([]);
});

test('every way of writing an outside address is seen, however it is spelled', async ({ page }) => {
    await open(page);
    await openCustom(page);
    const hidden = {
        'plain': 'a { background: url(https://spy.example/a) }',
        'quoted': 'a { background: url( "https://spy.example/a" ) }',
        'no scheme': 'a { background: url(//spy.example/a) }',
        'backslashes': 'a { background: url("\\\\\\\\spy.example/a") }',
        'one of each slash': 'a { background: url("/\\\\spy.example/a") }',
        'a network folder': 'a { background: url(file://spy.example/a) }',
        'a broken line': 'a { background: url("/\\\n/spy.example/a") }',
        'capitals': 'a { background: URL(HTTPS://SPY.EXAMPLE/a) }',
        'an escaped name': 'a { background: u\\72l(https://spy.example/a) }',
        'an escaped address': 'a { background: url(\\68 ttps://spy.example/a) }',
        'a comment before it': 'a { background: /* url( */ url(https://spy.example/a) }',
        'image-set': 'a { background: image-set("https://spy.example/a" 1x) }',
        'a variable': ':root { --x: url(https://spy.example/a) }',
        'a string in a variable': ':root { --x: "https://spy.example/a" }',
        'a cursor': 'a { cursor: url(https://spy.example/a), auto }',
        'a nested rule': '@media (min-width: 1px) { a { &:hover { background: url(https://spy.example/a) } } }',
    };
    const missed = [];
    for (const [how, css] of Object.entries(hidden)) {
        const { websites, pictures } = await check(page, css);
        if (websites.join() !== 'spy.example') missed.push(`${how}: ${websites.join() || 'nothing seen'}`);
        else if (pictures.length !== 1 || new URL(pictures[0]).host !== 'spy.example') missed.push(`${how}: its address ${pictures.join() || 'not kept'}`);
    }
    expect(missed).toEqual([]);
    expect(await check(page, '/* url(https://spy.example/a) */ a { content: "see: this"; color: red }')).toEqual({ problems: [], websites: [], pictures: [], fonts: [] });
});

// The browser is the judge: a sheet broken on purpose, around an address. Wherever the
// browser splits it differently from the check, an address it asks for goes unseen.
test('no broken stylesheet hides an address from the check: what the browser asks another website for, the check has named', async ({ page }) => {
    let seed = 20261220;
    const pick = list => {
        seed = (seed + 0x6D2B79F5) | 0;
        let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
        return list[Math.floor(((x ^ (x >>> 14)) >>> 0) / 4294967296 * list.length)];
    };
    const BITS = ['a{color:red}', 'a{content:"', "a{content:'", '}', '\n}', '"}', "'}", ')}', ');}', '/* " */', 'a{x:#url(', 'a{x:1url(', 'a{x:b(', 'a{x:url(', '")"', '"("', '[a="', '"]{}', '\n', ' ', '\\', '*/', '/*', '@media all{', 'a{--x:(', '\r', '\f', '\\\n', '"', "'", '(', ')', '{', ';', '#', '@'];
    const PAYLOADS = [w => `i{background:url(https://${w}/a)}`, w => `i{background:image-set("https://${w}/a" 1x)}`, w => `i{background:url('//${w}/a')}`, w => `i{background:u\\72l(https://${w}/a)}`, w => `i{--b:url("https://${w}/a");background:var(--b)}`];
    const some = n => Array.from({ length: pick([...Array(n).keys()]) }, () => pick(BITS)).join('');
    // An unclosed quote ends with its line, and "#url(" is a color and then a bracket.
    const samples = [w => `a{content:"\n} i{background:url(https://${w}/a)} "`, w => `a{content:'\r} i{background:url(https://${w}/a)} '`, w => `a{x:#url(a ")" );} i{background:url(https://${w}/a)} "`]
        .map((make, i) => ({ site: `h${i}.spy.example`, css: make(`h${i}.spy.example`) }));
    for (let i = 0; i < 1500; i++) samples.push({ site: `s${i}.spy.example`, css: some(6) + pick(PAYLOADS)(`s${i}.spy.example`) + some(5) });

    const asked = new Set();
    await page.route(/spy\.example/, r => { asked.add(new URL(r.request().url()).host); return r.abort(); });
    await open(page);
    await openCustom(page);
    const named = await page.evaluate(async list => {
        document.body.replaceChildren();
        const out = {};
        for (let i = 0; i < list.length; i += 150) {
            for (const { site, css } of list.slice(i, i + 150)) {
                const root = document.body.appendChild(document.createElement('div')).attachShadow({ mode: 'open' });
                const style = document.createElement('style');
                style.textContent = css;
                const words = document.createElement('i');
                words.textContent = 'abc';
                root.append(style, words);
                out[site] = window.checkOwnCss(css).websites;
            }
            document.body.getBoundingClientRect();
            await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        }
        return out;
    }, samples);
    await expect.poll(() => asked.size, 'sheets the browser drew all the same').toBeGreaterThan(250);
    const unseen = samples.filter(({ site }) => asked.has(site) && !named[site].includes(site)).map(s => JSON.stringify(s.css));
    expect(unseen).toEqual([]);
    expect(['h0', 'h1', 'h2'].filter(h => !asked.has(`${h}.spy.example`)), 'the three known ways do load').toEqual([]);
});

test('a stylesheet that could send parts of a page to another website is refused: reading attributes or bringing a font beside an outside picture', async ({ page }) => {
    await open(page);
    await openCustom(page);
    const picture = 'body { background: url(https://spy.example/wall) }\n';
    const refused = {
        'a value, letter by letter': `${picture}input[value^="a"] { color: red }`,
        'an account': `${picture}[data-profile-user*=abc] { color: red }`,
        'an address': `${picture}a[href $= "x" i] { color: red }`,
        'an escaped name': `${picture}[v\\61lue=a] { color: red }`,
        'in :has()': `${picture}body:has([value|="en"]) { color: red }`,
        'an attribute\'s words': `${picture}a::after { content: attr(value) }`,
        'a font of its own': `${picture}@font-face { font-family: x; src: url(data:font/woff2;base64,AA) }`,
    };
    const let_by = [];
    for (const [how, css] of Object.entries(refused)) {
        const { problems } = await check(page, css);
        if (problems.length !== 1 || !problems[0].startsWith('Line 2:')) let_by.push(`${how}: ${JSON.stringify(problems)}`);
    }
    expect(let_by).toEqual([]);
    // A font from elsewhere is refused on its own, in any spelling of the rule.
    for (const css of ['@font-face { font-family: x; src: url(https://spy.example/f.woff2) }', '@FONT-FACE { src: local("x"), url("//spy.example/f") }', '@media all { @font-\\66 ace { src: url(https://spy.example/f) } }']) {
        expect((await check(page, css)).problems.join(), css).toContain('a font from another website (spy.example)');
    }
    for (const css of ['@import url(a.css); a { color: red }', '@\\69mport "a.css"; a { color: red }', 'a { color: red } @IMPORT "//spy.example/b.css";']) {
        expect((await check(page, css)).problems.join(), css).toContain('@import');
    }
    // What an ordinary sheet does stays allowed: the page's own state beside a picture,
    // attributes with no picture, and a font inside the file.
    for (const css of [
        `${picture}html[data-theme="light"] [class*="card"], input[type=checkbox], [aria-expanded="true"], a[href] { color: red }`,
        'input[value^="a"] { color: red } .grid { grid-template-columns: [start] 1fr [end] }',
        '@font-face { font-family: x; src: url(data:font/woff2;base64,AA) } a { font-family: x }',
    ]) expect((await check(page, css)).problems, css).toEqual([]);
});

// --- WHEN SOMETHING FAILS ---

test('a device with no room says it could not keep it, and a part that cannot load says so and loads on the next try', async ({ page }) => {
    await open(page);
    await page.route('**/js/utility/own_css.js*', r => r.abort());
    await page.locator('#dock-btn-settings').click();
    const tab = name => page.locator('#site-settings-overlay').getByRole('tab', { name });
    await tab('Custom').click();
    await expect(part(page)).toContainText('could not load');
    await page.unroute('**/js/utility/own_css.js*');
    await tab('Colors').click();
    await tab('Custom').click();
    await expect(page.getByLabel('Your CSS')).toBeVisible();
    await expect(part(page)).not.toContainText('could not load');

    await page.evaluate(() => {
        const real = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key, value) { if (key === 'dsl_own_css') throw new Error('QuotaExceededError'); return real.call(this, key, value); };
    });
    await save(page, '.site-title { letter-spacing: 6px; }');
    await expect(wrong(page)).toContainText('storage is full or blocked');
    expect(await look(page, '.site-title', 'letter-spacing')).not.toBe('6px');
});

// --- THE STARTER FILE AND DUSTY ---

// The site's own stylesheets as one text, and the classes of a list none of them styles.
const sheetsIn = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? (e.name === 'own' ? [] : sheetsIn(path.join(dir, e.name))) : [fs.readFileSync(path.join(dir, e.name), 'utf8')]));
const siteSheets = () => sheetsIn(path.join(ROOT, 'style')).join('\n');
const unknownClasses = (classes, site) => [...new Set(classes)].filter(c => !new RegExp(`\\${c}(?![\\w-])`).test(site));

test('every line of the starter file works once its marks are taken away, and names parts the site has', async ({ page }) => {
    const starter = fs.readFileSync(path.join(ROOT, 'style', 'own', 'starter.css'), 'utf8');
    const on = starter.replace(/\/\* ((?:--[\w-]+:|[.#\w][^{}*]*\{)[^*]*) \*\//g, '$1');
    const offered = [...starter.matchAll(/\/\* (?:--[\w-]+:|[.#\w][^{}*]*\{)/g)].length;
    expect(offered).toBeGreaterThan(20);

    await open(page);
    await openCustom(page);
    const [link] = await Promise.all([page.waitForEvent('download'), part(page).getByRole('link', { name: 'STARTER FILE' }).click()]);
    expect(link.suggestedFilename()).toBe('my-stylesheet.css');
    expect(fs.readFileSync(await link.path(), 'utf8').replace(/\r\n/g, '\n')).toBe(starter.replace(/\r\n/g, '\n'));
    expect((await check(page, on)).problems).toEqual([]);
    const parsed = await page.evaluate(css => {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(css);
        const rules = [...sheet.cssRules];
        return { empty: rules.filter(r => !r.style.length).map(r => r.selectorText), variables: rules.flatMap(r => [...r.style]).filter(n => n.startsWith('--')), classes: rules.flatMap(r => r.selectorText.match(/\.[\w-]+/g) || []) };
    }, on);
    expect(parsed.empty, 'a line the browser dropped').toEqual([]);

    // What the site does for a stylesheet is named in its scripts, not in a sheet.
    const site = siteSheets();
    const scripts = ['js/utility/style_hooks.js', 'js/utility/site_lookups.js', 'scripts/page-scripts.js'].map(f => fs.readFileSync(path.join(ROOT, f), 'utf8')).join('\n');
    expect(parsed.variables.length).toBeGreaterThan(10);
    const asked = parsed.variables.filter(v => v.startsWith('--site-'));
    expect(asked.length).toBeGreaterThan(1);
    expect(asked.filter(v => !scripts.includes(v)), 'something to ask for that nothing answers').toEqual([]);
    for (const name of ['is-in-view', 'data-scroll', '--section-now', '--page-title', '--page-color', 'menus']) expect([starter.includes(name), scripts.includes(name) || scripts.includes(name.replace('data-', 'dataset.'))], name).toEqual([true, true]);
    expect(parsed.variables.filter(v => !asked.includes(v) && !site.includes(`${v}:`)), 'a variable no sheet defines').toEqual([]);
    expect(unknownClasses(parsed.classes.filter(c => c !== '.is-in-view'), site), 'a class no sheet styles').toEqual([]);
});

// Text on a stylesheet's own grounds, in both looks and on every theme, below 4.5:1.
const lowContrast = (page, TEXTS, GROUNDS) => page.evaluate(([TEXTS, GROUNDS]) => {
    const pen = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    const light = css => {
        pen.fillStyle = css;
        pen.fillRect(0, 0, 1, 1);
        return [...pen.getImageData(0, 0, 1, 1).data].slice(0, 3).map(v => v / 255)
            .map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
            .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
    };
    const marks = [...TEXTS, ...GROUNDS].map(name => { const i = document.body.appendChild(document.createElement('i')); i.style.cssText = `color: var(${name}); transition: none`; return [name, i]; });
    const found = [];
    for (const look_ of ['classic', 'default']) for (const theme of Object.keys(window.siteSettings.THEMES)) {
        window.siteSettings.set('look', look_);
        window.siteSettings.set('theme', theme);
        const drawn = Object.fromEntries(marks.map(([name, i]) => [name, light(getComputedStyle(i).color)]));
        for (const text of TEXTS) for (const on of GROUNDS) {
            const [x, y] = [drawn[text], drawn[on]].sort((p, q) => q - p);
            const ratio = (x + 0.05) / (y + 0.05);
            if (ratio < 4.5) found.push(`${look_}, ${theme || 'Dark'}: ${text} on ${on} ${ratio.toFixed(2)}`);
        }
    }
    return found;
}, [TEXTS, GROUNDS]);

// The owner, 2026-12-20: "create a fully Dustloop larp style as the \"first preset\", call it
// Dusty". An ordinary stylesheet, so it also shows what one can do.
test('Dusty names parts the site has, and its text reads at 4.5:1 on its cards, dark and on a light theme', async ({ page }) => {
    const dusty = fs.readFileSync(path.join(ROOT, 'style', 'own', 'dusty.css'), 'utf8');
    await open(page);
    await page.evaluate(css => {
        localStorage.setItem('dsl_own_css', css);
        window.siteSettings.set('ownCss', true);
    }, dusty);
    const classes = dusty.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\{[^{}]*\}/g, ' ').match(/\.[a-z][\w-]*/g);
    expect(classes.length).toBeGreaterThan(50);
    expect(unknownClasses(classes.filter(c => c !== '.is-in-view'), siteSheets()), 'a class no sheet styles').toEqual([]);

    expect(await lowContrast(page,
        ['--text-primary', '--text-white', '--text-muted', '--accent-text', '--red-text', '--green-text', '--yellow-text', '--purple-text'],
        ['--bg-main', '--dusty-card', '--dusty-raised'])).toEqual([]);
});

// A Style Shop style that comes with the site, beside Dusty. An ordinary stylesheet: what it
// could not do alone, the site does for any stylesheet (style_hooks.js).
test('Fan Folks passes the gate, names parts the site has, and its text reads at 4.5:1 on its grounds', async ({ page }) => {
    const fanFolks = fs.readFileSync(path.join(ROOT, 'style', 'own', 'fan-folks.css'), 'utf8');
    await open(page);
    await openCustom(page);
    expect((await check(page, fanFolks)).problems).toEqual([]);
    await page.evaluate(css => {
        localStorage.setItem('dsl_own_css', css);
        window.siteSettings.set('ownCss', true);
    }, fanFolks);
    const classes = fanFolks.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\{[^{}]*\}/g, ' ').match(/\.[a-z][\w-]*/g);
    expect(classes.length).toBeGreaterThan(50);
    expect(unknownClasses(classes.filter(c => c !== '.is-in-view'), siteSheets()), 'a class no sheet styles').toEqual([]);
    expect(await lowContrast(page,
        ['--text-primary', '--text-white', '--text-muted', '--accent-text', '--red-text', '--green-text', '--yellow-text', '--purple-text', '--ff-muted', '--ff-char-text'],
        ['--bg-main', '--ff-card', '--ff-raised', '--ff-navy', '--ff-navy-raised', '--ff-navy-head'])).toEqual([]);
});

// The starter file is for the reader who downloads it. It said "See: docs/looks.md" and
// "Since v1.4", which name the site's own files and history.
test('the starter file speaks to its reader: no file of the site\'s code and no version stamp', () => {
    const starter = fs.readFileSync(path.join(ROOT, 'style', 'own', 'starter.css'), 'utf8');
    const comments = [...starter.matchAll(/\/\*[\s\S]*?\*\//g)].map(m => m[0]).join('\n');
    expect(comments.length).toBeGreaterThan(500);
    expect(comments.match(/\bdocs\/|\.md\b|\.js\b|\bSince v\d|@since|@see|\bTouches:|\bWatch:/g)).toBeNull();
});
