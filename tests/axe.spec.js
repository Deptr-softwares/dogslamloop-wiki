// Accessibility on one page of each kind, checked with axe (WCAG 2.0 to 2.2,
// levels A and AA): in both looks and every theme at desktop size, and in both
// looks on Dark at phone size.
//
// Everything these pages read is frozen, so only a code change can change
// what axe finds: Supabase answers from here (Crow Charmer's page data from
// tests/fixtures, empty lists for the rest, no media), every local .json a
// page reads comes from tests/fixtures/axe-site.json, and site_lookups.js arrives with
// its character colours swapped for the copy in that file.
//
// Two kinds of finding are not axe's to judge:
// - text in a character's own colour in content (.sc-auto): those colours are
//   the owner's content;
// - stroked text (-webkit-text-stroke): axe scores it by its outline colour,
//   so it is measured again here by its fill against the ground axe found,
//   and kept as a finding only if the fill fails too.
//
// BASELINE is what axe found when the UI/UX pass (C-5) started. A new finding
// fails, and so does a listed one that is gone, so the list stays true.
// tests/accessibility.spec.js guards the v0.11 fixes.
const { test, expect } = require('@playwright/test');
const AxeBuilder = require('@axe-core/playwright').default;
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SITE = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'axe-site.json'), 'utf8'));
const CROW = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'crow-charmer-page-data.json'), 'utf8'));
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

const PAGES = [
    { url: '/index.html', ready: ['#global-sidebar-nav a'] },
    { url: '/characters/Crow_charmer/index.html', ready: ['#global-sidebar-nav a', '.wiki-section', '.toc-toggle-btn'] },
    { url: '/characters/index.html', ready: ['#global-sidebar-nav a'] },
    { url: '/systems/tierlist/index.html', ready: ['#global-sidebar-nav a'] },
    { url: '/privacy-policy.html', ready: ['#global-sidebar-nav a'] },
    { url: '/edit.html?page=crow_charmer', ready: ['#editor-splitter'] },
];

// Theme '' is Dark, each look's own colours.
const THEMES = ['', 'shadow', 'light', 'brown-paper', 'light-blue'];
const STATES = ['default', 'classic'].flatMap(look => [
    ...THEMES.map(theme => ({ look, theme, phone: false })),
    { look, theme: '', phone: true },
]);
const stateName = s => `${s.look} ${s.theme || 'dark'}${s.phone ? ' phone' : ''}`;
// The sizes the C-5 measurement used, as the snapshot does: at 1280 by 720 the editor's
// Block list is below the fold, where axe cannot see what is behind its text.
const DESKTOP = { width: 1400, height: 900 };
const PHONE = { width: 390, height: 844 };

const BASELINE = {
    '/index.html': {
        'default dark phone': [
            'label-content-name-mismatch #mobile-nav-toggle',
        ],
        'classic dark': [
            'target-size #mobile-toc-drawer > .btn-nav',
            'target-size .sidebar-group-wrapper > .sidebar-group-header.sidebar-nav-title',
            'target-size a',
            'target-size li > .toc-link-major.btn-nav',
        ],
        'classic shadow': [
            'target-size #mobile-toc-drawer > .btn-nav',
            'target-size .sidebar-group-wrapper > .sidebar-group-header.sidebar-nav-title',
            'target-size a',
            'target-size li > .toc-link-major.btn-nav',
        ],
        'classic light': [
            'target-size #mobile-toc-drawer > .btn-nav',
            'target-size .sidebar-group-wrapper > .sidebar-group-header.sidebar-nav-title',
            'target-size a',
            'target-size li > .toc-link-major.btn-nav',
        ],
        'classic brown-paper': [
            'target-size #mobile-toc-drawer > .btn-nav',
            'target-size .sidebar-group-wrapper > .sidebar-group-header.sidebar-nav-title',
            'target-size a',
            'target-size li > .toc-link-major.btn-nav',
        ],
        'classic light-blue': [
            'target-size #mobile-toc-drawer > .btn-nav',
            'target-size .sidebar-group-wrapper > .sidebar-group-header.sidebar-nav-title',
            'target-size a',
            'target-size li > .toc-link-major.btn-nav',
        ],
        'classic dark phone': [
            'label-content-name-mismatch #mobile-nav-toggle',
        ],
    },
    '/characters/Crow_charmer/index.html': {
        'default dark': [
            'target-size a',
            'target-size li > .toc-group-row > .toc-toggle-btn',
            'target-size li > .toc-link-minor.btn-nav',
        ],
        'default shadow': [
            'target-size a',
            'target-size li > .toc-group-row > .toc-toggle-btn',
            'target-size li > .toc-link-minor.btn-nav',
        ],
        'default light': [
            'target-size a',
            'target-size li > .toc-group-row > .toc-toggle-btn',
            'target-size li > .toc-link-minor.btn-nav',
        ],
        'default brown-paper': [
            'target-size a',
            'target-size li > .toc-group-row > .toc-toggle-btn',
            'target-size li > .toc-link-minor.btn-nav',
        ],
        'default light-blue': [
            'target-size a',
            'target-size li > .toc-group-row > .toc-toggle-btn',
            'target-size li > .toc-link-minor.btn-nav',
        ],
        'default dark phone': [
            'label-content-name-mismatch #mobile-nav-toggle',
            'scrollable-region-focusable .wiki-table-wrapper',
        ],
        'classic dark': [
            'target-size .sidebar-group-wrapper > .sidebar-nav-title.sidebar-group-header',
            'target-size a',
            'target-size li > .toc-group-row > .toc-toggle-btn',
            'target-size li > .toc-link-major.btn-nav',
            'target-size li > .toc-link-minor.btn-nav',
        ],
        'classic shadow': [
            'target-size .sidebar-group-wrapper > .sidebar-nav-title.sidebar-group-header',
            'target-size a',
            'target-size li > .toc-group-row > .toc-toggle-btn',
            'target-size li > .toc-link-major.btn-nav',
            'target-size li > .toc-link-minor.btn-nav',
        ],
        'classic light': [
            'target-size .sidebar-group-wrapper > .sidebar-nav-title.sidebar-group-header',
            'target-size a',
            'target-size li > .toc-group-row > .toc-toggle-btn',
            'target-size li > .toc-link-major.btn-nav',
            'target-size li > .toc-link-minor.btn-nav',
        ],
        'classic brown-paper': [
            'target-size .sidebar-group-wrapper > .sidebar-nav-title.sidebar-group-header',
            'target-size a',
            'target-size li > .toc-group-row > .toc-toggle-btn',
            'target-size li > .toc-link-major.btn-nav',
            'target-size li > .toc-link-minor.btn-nav',
        ],
        'classic light-blue': [
            'target-size .sidebar-group-wrapper > .sidebar-nav-title.sidebar-group-header',
            'target-size a',
            'target-size li > .toc-group-row > .toc-toggle-btn',
            'target-size li > .toc-link-major.btn-nav',
            'target-size li > .toc-link-minor.btn-nav',
        ],
        'classic dark phone': [
            'label-content-name-mismatch #mobile-nav-toggle',
            'scrollable-region-focusable .wiki-table-wrapper',
        ],
    },
    '/characters/index.html': {
        'default dark phone': [
            'label-content-name-mismatch #mobile-nav-toggle',
        ],
        'classic dark': [
            'target-size .sidebar-group-wrapper > .sidebar-nav-title.sidebar-group-header',
            'target-size a',
        ],
        'classic shadow': [
            'target-size .sidebar-group-wrapper > .sidebar-nav-title.sidebar-group-header',
            'target-size a',
        ],
        'classic light': [
            'target-size .sidebar-group-wrapper > .sidebar-nav-title.sidebar-group-header',
            'target-size a',
        ],
        'classic brown-paper': [
            'target-size .sidebar-group-wrapper > .sidebar-nav-title.sidebar-group-header',
            'target-size a',
        ],
        'classic light-blue': [
            'target-size .sidebar-group-wrapper > .sidebar-nav-title.sidebar-group-header',
            'target-size a',
        ],
        'classic dark phone': [
            'label-content-name-mismatch #mobile-nav-toggle',
        ],
    },
    '/systems/tierlist/index.html': {
        'default dark phone': [
            'label-content-name-mismatch #mobile-nav-toggle',
        ],
        'classic dark': [
            'target-size .sidebar-group-wrapper > .sidebar-nav-title.sidebar-group-header',
        ],
        'classic shadow': [
            'target-size .sidebar-group-wrapper > .sidebar-nav-title.sidebar-group-header',
        ],
        'classic light': [
            'target-size .sidebar-group-wrapper > .sidebar-nav-title.sidebar-group-header',
        ],
        'classic brown-paper': [
            'target-size .sidebar-group-wrapper > .sidebar-nav-title.sidebar-group-header',
        ],
        'classic light-blue': [
            'target-size .sidebar-group-wrapper > .sidebar-nav-title.sidebar-group-header',
        ],
        'classic dark phone': [
            'label-content-name-mismatch #mobile-nav-toggle',
        ],
    },
    '/privacy-policy.html': {
        'default dark phone': [
            'label-content-name-mismatch #mobile-nav-toggle',
        ],
        'classic dark': [
            'target-size #mobile-toc-drawer > .btn-nav',
            'target-size .sidebar-group-wrapper > .sidebar-group-header.sidebar-nav-title',
            'target-size a',
        ],
        'classic shadow': [
            'target-size #mobile-toc-drawer > .btn-nav',
            'target-size .sidebar-group-wrapper > .sidebar-group-header.sidebar-nav-title',
            'target-size a',
        ],
        'classic light': [
            'target-size #mobile-toc-drawer > .btn-nav',
            'target-size .sidebar-group-wrapper > .sidebar-group-header.sidebar-nav-title',
            'target-size a',
        ],
        'classic brown-paper': [
            'target-size #mobile-toc-drawer > .btn-nav',
            'target-size .sidebar-group-wrapper > .sidebar-group-header.sidebar-nav-title',
            'target-size a',
        ],
        'classic light-blue': [
            'target-size #mobile-toc-drawer > .btn-nav',
            'target-size .sidebar-group-wrapper > .sidebar-group-header.sidebar-nav-title',
            'target-size a',
        ],
        'classic dark phone': [
            'label-content-name-mismatch #mobile-nav-toggle',
        ],
    },
    '/edit.html?page=crow_charmer': {
        'default dark': [
            'target-size .btn-collapse',
            'target-size .btn-delete',
            'target-size .btn-down',
            'target-size .btn-insert-below',
            'target-size .btn-up',
            'target-size .daw-tab-insert-btn',
            'target-size button',
        ],
        'default shadow': [
            'target-size .btn-collapse',
            'target-size .btn-delete',
            'target-size .btn-down',
            'target-size .btn-insert-below',
            'target-size .btn-up',
            'target-size .daw-tab-insert-btn',
            'target-size button',
        ],
        'default light': [
            'target-size .btn-collapse',
            'target-size .btn-delete',
            'target-size .btn-down',
            'target-size .btn-insert-below',
            'target-size .btn-up',
            'target-size .daw-tab-insert-btn',
            'target-size button',
        ],
        'default brown-paper': [
            'target-size .btn-collapse',
            'target-size .btn-delete',
            'target-size .btn-down',
            'target-size .btn-insert-below',
            'target-size .btn-up',
            'target-size .daw-tab-insert-btn',
            'target-size button',
        ],
        'default light-blue': [
            'target-size .btn-collapse',
            'target-size .btn-delete',
            'target-size .btn-down',
            'target-size .btn-insert-below',
            'target-size .btn-up',
            'target-size .daw-tab-insert-btn',
            'target-size button',
        ],
        'classic dark': [
            'target-size .btn-collapse',
            'target-size .btn-insert-below',
            'target-size .btn-up',
            'target-size .daw-tab-insert-btn',
            'target-size button',
        ],
        'classic shadow': [
            'target-size .btn-collapse',
            'target-size .btn-insert-below',
            'target-size .btn-up',
            'target-size .daw-tab-insert-btn',
            'target-size button',
        ],
        'classic light': [
            'target-size .btn-collapse',
            'target-size .btn-insert-below',
            'target-size .btn-up',
            'target-size .daw-tab-insert-btn',
            'target-size button',
        ],
        'classic brown-paper': [
            'target-size .btn-collapse',
            'target-size .btn-insert-below',
            'target-size .btn-up',
            'target-size .daw-tab-insert-btn',
            'target-size button',
        ],
        'classic light-blue': [
            'target-size .btn-collapse',
            'target-size .btn-insert-below',
            'target-size .btn-up',
            'target-size .daw-tab-insert-btn',
            'target-size button',
        ],
    },
};

// Listed findings that hang on how fonts render, so they may be gone, by page.
const MAY_BE_GONE = {
    // The ToC's collapse button measures 22.9px on Windows and passes on CI's Linux runner.
    '/characters/Crow_charmer/index.html': ['target-size li > .toc-group-row > .toc-toggle-btn'],
};

async function freeze(page) {
    const unfrozen = [];
    await page.route(/\.supabase\.co\//, route => {
        const request = route.request();
        if (/\/storage\/v1\//.test(request.url())) return route.abort();
        // .single() and .maybeSingle() ask for one object; anything else, a list.
        const one = /vnd\.pgrst\.object/.test(request.headers()['accept'] || '');
        // Three visible posts, so the jump-to-discussion button shows its count.
        if (/\/rest\/v1\/page_discussions/.test(request.url()) && /count=exact/.test(request.headers()['prefer'] || '')) {
            return route.fulfill({
                status: 200, contentType: 'application/json', body: '[]',
                headers: { 'content-range': '*/3', 'access-control-expose-headers': 'content-range' },
            });
        }
        if (/\/rest\/v1\/page_data/.test(request.url()) && request.url().includes('page_id=eq.crow_charmer')) {
            return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(one ? CROW : [CROW]) });
        }
        return route.fulfill({ status: 200, contentType: 'application/json', body: one ? 'null' : '[]' });
    });
    await page.route(/^http:\/\/localhost:\d+\/[^?#]*\.json(?:[?#]|$)/, route => {
        const file = new URL(route.request().url()).pathname.slice(1);
        if (!(file in SITE.data)) {
            unfrozen.push(file);
            return route.abort();
        }
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(SITE.data[file]) });
    });
    await page.route('**/js/utility/site_lookups.js*', async route => {
        const response = await route.fetch();
        const body = (await response.text()).replace(
            /(\/\/ --- GENERATED REGION: CHARACTER_COLORS[^\n]*\n)[\s\S]*?(\n\/\/ --- END GENERATED REGION)/,
            (_, open, close) => `${open}${SITE.characterColorsRegion}${close}`);
        return route.fulfill({ response, body });
    });
    return unfrozen;
}

// The contrast findings on stroked text whose fill reads at the ratio axe asked
// for, by index. Colours are read through a canvas, which resolves any CSS colour
// syntax to sRGB the way it is drawn.
function strokedButReadable(page, nodes) {
    return page.evaluate(nodes => {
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
        return nodes.flatMap(({ target, bg, need }, i) => {
            const el = target.length === 1 && document.querySelector(target[0]);
            if (!el || !bg || !need) return [];
            const cs = getComputedStyle(el);
            if (!(parseFloat(cs.webkitTextStrokeWidth) > 0)) return [];
            const [x, y] = [lum(cs.webkitTextFillColor), lum(bg)].sort((p, q) => q - p);
            return (x + 0.05) / (y + 0.05) >= parseFloat(need) ? [i] : [];
        });
    }, nodes);
}

// One entry per kind of element: a selector without its :nth-child() or
// attribute parts, so one more row of the same kind is the same finding.
const key = (rule, target) => `${rule} ${target.join(' ').replace(/:nth-child\(\d+\)/g, '').replace(/\[[^\]]*\]/g, '')}`;

for (const { url, ready } of PAGES) {
    for (const state of STATES) {
        const name = stateName(state);
        test(`axe finds nothing new on ${url} (${name})`, async ({ page }) => {
            await page.setViewportSize(state.phone ? PHONE : DESKTOP);
            await page.addInitScript(s => localStorage.setItem('dsl_site_settings', s),
                JSON.stringify({ look: state.look, theme: state.theme }));
            const unfrozen = await freeze(page);
            await page.goto(url, { waitUntil: 'networkidle' });
            for (const selector of ready) await expect(page.locator(selector).first()).toBeAttached();
            await page.evaluate(() => document.fonts.ready);

            const { violations } = await new AxeBuilder({ page }).withTags(TAGS).exclude('.sc-auto').analyze();
            const nodes = violations.flatMap(v => v.nodes.map(n => ({ rule: v.id, target: n.target, data: (n.any[0] && n.any[0].data) || {} })));
            const contrast = nodes.filter(n => n.rule === 'color-contrast');
            const readable = new Set((await strokedButReadable(page, contrast.map(n => ({
                target: n.target, bg: n.data.bgColor, need: n.data.expectedContrastRatio,
            })))).map(i => contrast[i]));
            const found = [...new Set(nodes.filter(n => !readable.has(n)).map(n => key(n.rule, n.target)))].sort();

            expect(unfrozen, 'a page read a data file the fixture does not freeze').toEqual([]);
            const listed = [...((BASELINE[url] || {})[name] || [])].sort();
            const mayBeGone = MAY_BE_GONE[url] || [];
            expect({ new: found.filter(f => !listed.includes(f)), gone: listed.filter(f => !found.includes(f) && !mayBeGone.includes(f)) })
                .toEqual({ new: [], gone: [] });
        });
    }
}
