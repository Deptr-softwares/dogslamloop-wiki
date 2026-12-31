// What a browser's translator leaves in English (owner: "Names, notation; staff pages",
// then "Frame data words" and "Terminologies' term names"). Character names, move
// names, combo notation and keys, people's names and the site's name are marked
// translate="no" where each element is built, as are the Skill Card's table, the
// legend's words and the frame data words in prose; the editors, the Overseer and the
// owner tools are marked whole. Ordinary prose, and the names of pages and tabs, are
// not. The helper finds a name wherever it is drawn, so a place nobody listed is
// found too. Other specs call it where they draw a kind of their own (authors, the
// Forum, the roster, the tier lists, the colour codes).
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');
const { openReader } = require('./helpers/frozen-page');
const { unmarkedNames, expectKeptEnglish, characterNames } = require('./helpers/translate-marks');

const ROOT = path.join(__dirname, '..');
const CROW = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'crow-charmer-page-data.json'), 'utf8'));
// Every move the page has, from each list of moves in its frame data.
const MOVES = Object.values(CROW.frame_data).filter(Array.isArray).flat().map(m => m && m.name).filter(Boolean);
// Another character, a key, a keybind badge, a frame data word, a timing and two words
// the page colours (one colour, a gradient), in prose.
const MENTIONS = 'Against Boomcat, press [kbd]R[/kbd] then [M1]: the Startup is 12f, as Murder Crow and Night Flock.';
const PAGE_WORDS = [{ word: 'Murder Crow', colors: ['#ff4444'] }, { word: 'Night Flock', colors: ['#ff4444', '#4444ff'] }];

// The frame data with one Frame Track whose legend is built from its phases, as a track
// with no legend of its own is, and a phase named by its frame data word alone.
function withBuiltLegend(frame) {
    const copy = JSON.parse(JSON.stringify(frame));
    const find = (node) => {
        if (!node || typeof node !== 'object') return null;
        if (Array.isArray(node.inlineLegend) && Array.isArray(node.bars)) return node;
        for (const value of Object.values(node)) {
            const hit = find(value);
            if (hit) return hit;
        }
        return null;
    };
    const track = find(copy);
    delete track.inlineLegend;
    track.bars[0].phases[0].label = 'Startup';
    return copy;
}

async function openCrow(page, query = '') {
    const desc = {
        ...CROW.desc_data,
        overview: [...CROW.desc_data.overview, { type: 'paragraph', align: 'left', content: [MENTIONS] }],
        // A move named in Combos prose takes its input's colour there.
        comboIntro: [{ type: 'paragraph', align: 'left', content: ['Start a route with Murmurate.'] }],
        pageConfig: { words: PAGE_WORDS },
    };
    const errors = await openReader(page, { url: `/characters/Crow_charmer/index.html${query}`, pageId: 'crow_charmer', desc, frame: withBuiltLegend(CROW.frame_data) });
    await expect(page.locator('.skill-title').first()).toBeAttached({ timeout: 20000 });
    await expect(page.locator('.sc-char').first()).toBeAttached();
    return errors;
}

test('a character page keeps its names, notation and frame data words in English, and its prose is translated', async ({ page }) => {
    const errors = await openCrow(page);
    const frameWords = await page.evaluate(() => Object.values(window.FRAME_COLOR_LABELS || {}));
    expect(frameWords.length).toBeGreaterThan(0);
    const names = [...await characterNames(page), ...MOVES, ...PAGE_WORDS.map(w => w.word)];
    const kinds = ['.combo-container', '.skill-subtitle', '.stat-row', '.frame-bar-container', '.legend-name', '.sc-kbd', '.keybind-badge', '.sc-auto', '.sc-timing', '.site-title', '.mobile-site-title'];
    const { checked, unmarked } = await unmarkedNames(page, { names, selectors: kinds });
    expect(unmarked).toEqual([]);
    expect(checked).toBeGreaterThan(20);
    // The frame data words, in the page's content: the sidebar's Misc is a group of pages.
    await expectKeptEnglish(page, { names: frameWords, root: 'main' });
    // Each kind is on the page, so none of the checks above is about nothing.
    for (const kind of kinds) expect(await page.locator(kind).count(), kind).toBeGreaterThan(0);
    const prose = page.locator('p', { hasText: 'Swiss Army Knife' }).first();
    await expect(prose).toBeVisible();
    expect(await prose.evaluate(p => !!p.closest('[translate="no"]'))).toBe(false);
    expect(errors).toEqual([]);
});

test('a link in the contents to a heading kept in English is kept too: each matchup, by name', async ({ page }) => {
    const errors = await openCrow(page, '?tab=matchups');
    const toc = page.locator('#dynamic-toc');
    await expect(toc.getByText('vs. Honored One', { exact: true })).toBeAttached({ timeout: 20000 });
    await expectKeptEnglish(page, { names: await characterNames(page), root: '#dynamic-toc' });
    expect(errors).toEqual([]);
});

test('the Terminologies page keeps its terms, its h3 headings, in English, and the contents follow them', async ({ page }) => {
    const desc = { tabs: [{ tabId: 'archetypes', sections: [{ width: 100, blocks: [
        { type: 'heading', size: 'h2', align: 'left', content: 'What is an archetype in JJS?' },
        { type: 'paragraph', align: 'left', content: ['An archetype is a character\'s best gameplan.'] },
        { type: 'heading', size: 'h3', align: 'left', content: 'Close In' },
        { type: 'paragraph', align: 'left', content: ['A character who wins up close.'] },
        { type: 'heading', size: 'h4', align: 'left', content: 'A few notes' },
    ] }] }] };
    const errors = await openReader(page, { url: '/systems/terminologies/index.html', pageId: 'terminologies', desc });
    const term = page.locator('h3.wiki-block-heading', { hasText: 'Close In' });
    await expect(term).toHaveAttribute('translate', 'no');
    for (const words of ['What is an archetype in JJS?', 'A few notes', 'A character who wins up close.']) {
        const el = page.getByText(words, { exact: true }).first();
        await expect(el).toBeAttached();
        expect(await el.evaluate(e => !!e.closest('[translate="no"]')), words).toBe(false);
    }
    await expectKeptEnglish(page, { names: ['Close In'] });
    expect(errors).toEqual([]);
});

test('the home page keeps people\'s names in its credits and the site\'s name in English, and what they did is translated', async ({ page }) => {
    await page.route(/collaborators_data\.json(\?|$)/, route => route.fulfill({ json: {
        mainContributors: [{ name: 'Ann', role: 'Wrote the frame data' }],
        specialThanks: [{ name: 'Bo', reason: 'Suggested the colors' }],
    } }));
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.credit-name')).toHaveText(['@Ann', '@Bo']);
    await expectKeptEnglish(page, { selectors: ['.credit-name', '.site-title', '.mobile-site-title'] });
    const note = page.getByText('Suggested the colors', { exact: false }).first();
    expect(await note.evaluate(e => !!e.closest('[translate="no"]'))).toBe(false);
    expect(errors).toEqual([]);
});

test('the characters page keeps every character\'s name in English', async ({ page }) => {
    await page.goto('/characters/index.html', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.roster-card-text').first()).toBeAttached({ timeout: 20000 });
    // The widgets that name characters (the tier snapshot among them) draw after their own
    // reads, later than the roster: check once every read has answered.
    await page.waitForLoadState('networkidle');
    await expectKeptEnglish(page, { names: await characterNames(page), selectors: ['.roster-card-text'] });
});

// The editors, the Overseer and the owner tools are not translated at all; a reader's
// page is, apart from what it marks.
test('the staff pages are marked whole, and a reader\'s page is not', () => {
    const html = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8').match(/<html[^>]*>/)[0];
    for (const file of ['overseer.html', 'owner.html', 'edit.html', 'post-editor.html', 'tier-editor.html', 'tools/editor-playground/index.html']) {
        expect(html(file), file).toMatch(/\btranslate="no"/);
    }
    for (const file of ['index.html', 'characters/index.html', 'characters/Crow_charmer/index.html', 'systems/terminologies/index.html', 'tools/frame-counter/index.html']) {
        expect(html(file), file).not.toMatch(/\btranslate=/);
    }
});
