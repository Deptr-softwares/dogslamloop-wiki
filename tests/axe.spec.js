// Accessibility on one page of each kind, checked with axe (WCAG 2.0 to 2.2,
// levels A and AA): in both looks and every theme at desktop size, and in both
// looks on Dark at phone size. The character page is checked on every tab.
//
// Everything these pages read is frozen, so only a code change can change
// what axe finds: Supabase answers from here (Crow Charmer's page data from
// tests/fixtures, one revision of it for History, empty lists for the rest, no
// media), every local .json a
// page reads comes from tests/fixtures/axe-site.json, and site_lookups.js arrives with
// its character colours swapped for the copy in that file.
//
// Two kinds of finding are not axe's to judge:
// - text in a character's own colour in content (.sc-auto), or in the colour a
//   [color=] tag asks for (.sc-color): those colours are the owner's content;
// - stroked text (-webkit-text-stroke): axe scores it by its outline colour,
//   so it is measured again here by its fill against the ground axe found,
//   and kept as a finding only if the fill fails too.
//
// Any other finding fails. The UI/UX pass (C-5) started from 400 findings of 105
// kinds over these states and took them all out. tests/accessibility.spec.js guards
// the v0.11 fixes.
const { test, expect } = require('@playwright/test');
const AxeBuilder = require('@axe-core/playwright').default;
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SITE = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'axe-site.json'), 'utf8'));
const CROW = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'crow-charmer-page-data.json'), 'utf8'));
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

// What Crow Charmer's page does not carry, so every colour the site's scales draw as
// text is checked: a Counterplay card per importance, a Combo Card per difficulty, and
// the matchups spread over the tiers.
const IMPORTANCE = ['Crucial', 'High', 'Moderate', 'Low', 'Situational'];
const DIFFICULTY = ['Very Easy', 'Easy', 'Medium', 'Slightly Hard', 'Hard', 'Very Hard', 'Extremely Hard', 'Demon Time'];
const TIERS = ['Hopeless', 'Extreme Disadvantage', 'Disadvantage', 'Slight Disadvantage', 'Equal',
    'Slight Advantage', 'Advantage', 'Extreme Advantage', 'Dominating'];
const words = text => [{ type: 'paragraph', content: [text], align: 'left' }];
CROW.desc_data.counterplay = IMPORTANCE.map(importance => ({ topic: `${importance} topic`, importance, content: words('A topic.') }));
// Every box of a change list, an empty one among them.
CROW.desc_data.changelogIntro = words('A short history.');
CROW.desc_data.changelog = [
    { title: 'V1.83', changes: { buffs: ['A buff'], adjustments: ['An adjustment'], nerfs: ['A nerf'] }, content: words('A write-up.') },
    { title: 'V1.62', changes: { buffs: [], adjustments: [], nerfs: ['A nerf'] }, content: [] },
];
CROW.desc_data.comboGroups = [{
    title: 'Beginner',
    content: DIFFICULTY.map(difficulty => ({
        type: 'theorybox', title: difficulty, oneliner: '', difficulty, practicality: '', sequence: ['M1', 'M1'],
        damage: '20', video: '', content: [], anchor: '', align: 'left', author: '', multiSections: false, sections: [],
    })),
}];
CROW.desc_data.matchups.forEach((m, i) => { m.tier = TIERS[i % TIERS.length]; });
// History's one revision: the whole page, so it draws without the database's snapshots.
const REVISION = {
    id: '8a159b25-0000-4000-8000-000000000000', page_id: 'crow_charmer', page_type: 'character',
    created_at: '2026-11-01T10:00:00Z', author_name: 'An editor', is_delta: false, target_scope: 'full', target_key: null,
    qa_metadata: { reviewed_by: 'A reviewer', changelog: 'Frame data for every move.' },
    desc_data: CROW.desc_data, frame_data: CROW.frame_data,
};

// A character page's tabs past the first, from the one list of them.
const VOCAB = {};
new Function('window', fs.readFileSync(path.join(ROOT, 'js', 'utility', 'character_tabs.js'), 'utf8'))(VOCAB);
const CHARACTER_TABS = VOCAB.CHARACTER_TABS.filter(t => !t.isDefault).map(t => t.id);

const PAGES = [
    { url: '/index.html', ready: ['#global-sidebar-nav a'] },
    { url: '/characters/Crow_charmer/index.html', ready: ['#global-sidebar-nav a', '.wiki-section', '.toc-toggle-btn'],
      tabs: CHARACTER_TABS },
    { url: '/characters/index.html', ready: ['#global-sidebar-nav a'] },
    { url: '/systems/tierlist/index.html', ready: ['#global-sidebar-nav a'] },
    { url: '/privacy-policy.html', ready: ['#global-sidebar-nav a'] },
    { url: '/badges.html', ready: ['#global-sidebar-nav a', '.badges-card'] },
    // The Sign In box over the home page, on each of its two tabs, opened the way the
    // dock and the phone's bottom bar both open it.
    { url: '/index.html', title: 'the Sign In box', ready: ['#global-sidebar-nav a'],
      open: page => page.evaluate(() => window.openAuthModal()), openReady: '#auth-view-login',
      steps: [['Create account', page => page.locator('#auth-tab-register').click(), '#auth-view-register']] },
    { url: '/history.html?page=crow_charmer', ready: ['#global-sidebar-nav a', '#history-meta-card .wiki-section', '#history-content-area .wiki-section'] },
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
        if (/\/rest\/v1\/approved_revisions/.test(request.url())) {
            return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(one ? REVISION : [REVISION]) });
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

// What axe finds on the page as it stands, by kind.
async function findings(page) {
    const { violations } = await new AxeBuilder({ page }).withTags(TAGS).exclude('.sc-auto').exclude('.sc-color').analyze();
    const nodes = violations.flatMap(v => v.nodes.map(n => ({ rule: v.id, target: n.target, data: (n.any[0] && n.any[0].data) || {} })));
    const contrast = nodes.filter(n => n.rule === 'color-contrast');
    const readable = new Set((await strokedButReadable(page, contrast.map(n => ({
        target: n.target, bg: n.data.bgColor, need: n.data.expectedContrastRatio,
    })))).map(i => contrast[i]));
    return nodes.filter(n => !readable.has(n)).map(n => key(n.rule, n.target));
}

for (const { url, title, ready, tabs = [], open, openReady, steps = [] } of PAGES) {
    for (const state of STATES) {
        const name = stateName(state);
        test(`axe finds nothing on ${title || url} (${name})`, async ({ page }) => {
            await page.setViewportSize(state.phone ? PHONE : DESKTOP);
            await page.addInitScript(s => localStorage.setItem('dsl_site_settings', s),
                JSON.stringify({ look: state.look, theme: state.theme }));
            const unfrozen = await freeze(page);
            await page.goto(url, { waitUntil: 'networkidle' });
            for (const selector of ready) await expect(page.locator(selector).first()).toBeAttached();
            await page.evaluate(() => document.fonts.ready);

            if (open) {
                await open(page);
                await expect(page.locator(openReady)).toBeVisible();
            }
            const found = await findings(page);
            // Each tab in turn, through its own button; one the page does not draw is skipped.
            const visited = [];
            for (const tab of tabs) {
                const button = page.locator(`#nav-${tab}`);
                if (!(await button.isVisible())) continue;
                await button.click();
                await expect(page.locator(`#tab-${tab}`)).toBeVisible();
                found.push(...(await findings(page)).map(f => `${tab}: ${f}`));
                visited.push(tab);
            }
            if (tabs.length) expect(visited.length, `tabs visited: ${visited.join(', ')}`).toBeGreaterThan(tabs.length / 2);
            for (const [step, run, shown] of steps) {
                await run(page);
                await expect(page.locator(shown)).toBeVisible();
                found.push(...(await findings(page)).map(f => `${step}: ${f}`));
            }

            expect(unfrozen, 'a page read a data file the fixture does not freeze').toEqual([]);
            expect([...new Set(found)].sort()).toEqual([]);
        });
    }
}
