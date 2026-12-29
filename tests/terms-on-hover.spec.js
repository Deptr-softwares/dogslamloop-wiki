// Terms on hover (v1.5). The owner: "Terms on hover: words from Terminologies explained
// on hover on character pages", with the first use of a term in each tab's prose, in
// the term's own capitals, and its explanation and a link to it on Terminologies.
//
// The character page is a frozen fixture (Crow Charmer) with prose written here, and
// the terms are a frozen file, so no owner edit can turn this red. The file's builder
// runs on a frozen Terminologies page, and that same page shows each term's anchor.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');
const { openReader } = require('./helpers/frozen-page');
const { buildTerms, loadVocabulary, TERM_TEXT_LIMIT } = require('../scripts/fetch-search-index.js');

const ROOT = path.join(__dirname, '..');
const CROW = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'crow-charmer-page-data.json'), 'utf8'));
const CROW_URL = '/characters/Crow_charmer/index.html';
const TERMINOLOGIES_URL = 'systems/terminologies/index.html';

const TERMS = {
    page: TERMINOLOGIES_URL,
    terms: [
        { term: 'Neutral', tab: 'fundamentals', tabLabel: 'Fundamentals', anchor: 'sec-neutral', text: 'The state of a match where neither player has the advantage.' },
        { term: 'Mixup', tab: 'archetypes', tabLabel: 'Archetypes', anchor: 'sec-mixup', text: 'A character built on making the opponent guess.' },
        { term: 'Mixup', tab: 'fundamentals', tabLabel: 'Fundamentals', anchor: 'sec-mixup-2', text: 'A choice the opponent has to guess.' },
        { term: 'Startup', tab: 'moves-frame-data', tabLabel: 'Moves & Frame Data', anchor: 'sec-startup', text: 'The frames before a move can hit.' },
        // Inside a move's name, a character's name and [noauto] below: never a hover there.
        { term: 'Control', tab: 'mechanics', tabLabel: 'Mechanics', anchor: 'sec-control', text: 'Inside Bird Control.' },
        { term: 'Honored', tab: 'mechanics', tabLabel: 'Mechanics', anchor: 'sec-honored', text: 'Inside Honored One.' },
        { term: 'Feint', tab: 'fundamentals', tabLabel: 'Fundamentals', anchor: 'sec-feint', text: 'A move started and cancelled to bait.' },
    ],
};

const para = (text) => ({ type: 'paragraph', align: 'left', content: [text] });
const SKILL = CROW.frame_data.skills[0];

function crowDesc({ overview = [], strategy = [], matchup = [], skill = [] } = {}) {
    return {
        ...CROW.desc_data,
        overview,
        strategy,
        extras: [],
        matchups: [{ ...CROW.desc_data.matchups[0], content: matchup }],
        moveStrategies: { [SKILL.id]: skill },
    };
}

async function openCrow(page, desc, { terms = TERMS, settings } = {}) {
    await page.route('**/data/terms.json*', route => (terms
        ? route.fulfill({ json: terms })
        : route.fulfill({ status: 404, body: '' })));
    const errors = await openReader(page, { url: CROW_URL, pageId: 'crow_charmer', desc, frame: CROW.frame_data, settings });
    await expect(page.locator('#tab-overview .strategy-paragraph').first()).toBeVisible();
    return errors;
}

const termLinks = (scope) => scope.locator('.sc-term');
const tooltip = (page) => page.locator('#wiki-frame-tooltip');
const href = (term) => `../../${TERMINOLOGIES_URL}?tab=${term.tab}#${term.anchor}`;

test('the first use of a term in a tab links to it, with its explanation on hover, and the next use does not', async ({ page }) => {
    const errors = await openCrow(page, crowDesc({
        overview: [para('Win the Neutral first. Neutral again, then a Mixup.')],
        strategy: [para('In Neutral, keep moving.')],
    }));
    const overview = page.locator('#tab-overview');
    await expect(termLinks(overview)).toHaveText(['Neutral', 'Mixup']);

    const neutral = termLinks(overview).first();
    await expect(neutral).toHaveAttribute('href', href(TERMS.terms[0]));
    await expect(neutral).toHaveAttribute('translate', 'no');
    await neutral.hover();
    await expect(tooltip(page)).toBeVisible();
    await expect(tooltip(page)).toHaveText(TERMS.terms[0].text);

    // A term in two tabs of Terminologies: both explanations, each under its tab, and
    // the link goes to the first.
    const mixup = termLinks(overview).nth(1);
    await expect(mixup).toHaveAttribute('href', href(TERMS.terms[1]));
    await mixup.hover();
    await expect(tooltip(page)).toContainText('Fundamentals:');
    expect(await tooltip(page).innerText()).toBe(`Archetypes: ${TERMS.terms[1].text}\n\nFundamentals: ${TERMS.terms[2].text}`);

    await neutral.click();
    await page.waitForURL(/\/systems\/terminologies\/index\.html\?tab=fundamentals#sec-neutral$/);
    expect(errors).toEqual([]);
});

test('each tab has its own first use', async ({ page }) => {
    await openCrow(page, crowDesc({
        overview: [para('Neutral is where it starts.')],
        matchup: [para('In Neutral she wins.')],
    }));
    await expect(termLinks(page.locator('#tab-overview'))).toHaveText(['Neutral']);
    await expect(termLinks(page.locator('#tab-matchups'))).toHaveText(['Neutral']);
});

test('a term inside a move or character name, in [noauto], in another case, a heading or a Skill Card is left', async ({ page }) => {
    await openCrow(page, crowDesc({
        overview: [
            { type: 'heading', size: 'h3', content: 'Feint and Neutral' },
            para('Bird Control beats Honored One. [noauto]Feint[/noauto], a feint, a neutral, then the Neutral.'),
        ],
        skill: [para('Feint with it in Neutral.')],
    }));
    const overview = page.locator('#tab-overview');
    // What is linked shows the pass ran over this paragraph.
    await expect(termLinks(overview)).toHaveText(['Neutral']);
    await expect(overview.locator('.strategy-paragraph .sc-term')).toHaveText(['Neutral']);
    await expect(page.locator('#tab-skills .skill-entry-card').getByText('Feint with it in Neutral.')).toBeAttached();
    await expect(termLinks(page.locator('#tab-skills'))).toHaveCount(0);
});

test('a frame data word keeps its colour inside the link', async ({ page }) => {
    await openCrow(page, crowDesc({ overview: [para('The Startup is short.')] }));
    const link = page.locator('#tab-overview .sc-term');
    await expect(link).toHaveText(['Startup']);
    const colours = await link.evaluate(a => ({
        word: getComputedStyle(a.querySelector('.sc-auto')).color,
        text: getComputedStyle(a.closest('p')).color,
    }));
    expect(colours.word).not.toBe(colours.text);
});

for (const look of ['dogslamloop', 'classic']) {
    test(`a term is the text's own colour with a dotted line under it, ${look} look`, async ({ page }) => {
        await openCrow(page, crowDesc({ overview: [para('Win the Neutral first.')] }), { settings: { look } });
        const link = page.locator('#tab-overview .sc-term');
        await expect(link).toHaveText(['Neutral']);
        const drawn = await link.evaluate(a => ({
            colour: getComputedStyle(a).color,
            text: getComputedStyle(a.closest('p')).color,
            line: getComputedStyle(a).textDecorationLine,
            style: getComputedStyle(a).textDecorationStyle,
        }));
        expect(drawn.colour).toBe(drawn.text);
        expect(drawn).toMatchObject({ line: 'underline', style: 'dotted' });
    });
}

test('without the terms file the prose is the same, with no links', async ({ page }) => {
    const errors = await openCrow(page, crowDesc({ overview: [para('Win the Neutral first.')] }), { terms: null });
    await expect(page.locator('#tab-overview .strategy-paragraph')).toHaveText('Win the Neutral first.');
    await expect(termLinks(page)).toHaveCount(0);
    expect(errors).toEqual([]);
});

test.describe('on a phone', () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

    test('the first tap shows the explanation, and the next opens the term', async ({ page }) => {
        await openCrow(page, crowDesc({ overview: [para('Win the Neutral first.')] }));
        const link = page.locator('#tab-overview .sc-term');
        await link.tap();
        await expect(tooltip(page)).toHaveText(TERMS.terms[0].text);
        expect(new URL(page.url()).pathname).toBe(CROW_URL);
        await link.tap();
        await page.waitForURL(/\/systems\/terminologies\/index\.html\?tab=fundamentals#sec-neutral$/);
    });
});

// --- THE FILE'S BUILDER, AND THE PAGE IT POINTS AT ---

const LONG = 'Two options at once, and the opponent can only answer one of them, so every guess they get wrong is a hit. '
    + 'It works best after a knockdown, when the opponent has to commit to a wake-up option before they can see yours.';
const TERMINOLOGIES = {
    tabs: [
        { tabId: 'mechanics', tabLabel: 'Mechanics', sections: [{ sectionTitle: 'Movement', layout: 'full', blocks: [
            { type: 'heading', size: 'h2', content: 'Getting around' },
            { type: 'heading', size: 'h3', content: 'Sidedash' },
            para('A quick step to the side.'),
            { type: 'heading', size: 'h4', content: 'A note' },
            para('Not part of the term.'),
            // No size: drawn as an h3, so a term.
            { type: 'heading', content: 'Mixup' },
            para(LONG),
        ] }] },
        { tabId: 'fundamentals', tabLabel: 'Fundamentals', sections: [{ sectionTitle: 'Basics', layout: 'full', blocks: [
            { type: 'heading', size: 'h3', content: 'Mixup' },
            para('A guess between two options.'),
        ] }] },
    ],
};
const REGISTRY = new Map([['terminologies', { name: 'Terminologies', url: TERMINOLOGIES_URL, type: 'system' }]]);
const built = () => buildTerms([{ page_id: 'terminologies', desc_data: TERMINOLOGIES, frame_data: {} }], loadVocabulary(), REGISTRY);

test('the file lists each heading drawn at the term size, with its tab, anchor and first text', () => {
    const file = built();
    expect(file.page).toBe(TERMINOLOGIES_URL);
    expect(file.terms.map(t => [t.term, t.tab, t.anchor])).toEqual([
        ['Sidedash', 'mechanics', 'sec-sidedash'],
        ['Mixup', 'mechanics', 'sec-mixup'],
        ['Mixup', 'fundamentals', 'sec-mixup-2'],
    ]);
    expect(file.terms[0].text).toBe('A quick step to the side.');
    // Cut at a word, with an ellipsis.
    const cut = file.terms[1].text;
    expect(cut.length).toBeLessThanOrEqual(TERM_TEXT_LIMIT + 1);
    expect(cut.endsWith('…')).toBe(true);
    expect(LONG.startsWith(cut.slice(0, -1))).toBe(true);
    expect(LONG[cut.length - 1]).toBe(' ');
});

test('a Terminologies page with no terms, or no row, gives no file', () => {
    const vocab = loadVocabulary();
    expect(buildTerms([], vocab, REGISTRY)).toBeNull();
    const none = { tabs: [{ tabId: 'x', tabLabel: 'X', sections: [{ sectionTitle: 'S', blocks: [{ type: 'heading', size: 'h2', content: 'Not one' }] }] }] };
    expect(buildTerms([{ page_id: 'terminologies', desc_data: none, frame_data: {} }], vocab, REGISTRY)).toBeNull();
});

test('every term in the file is a heading on the Terminologies page, and its link opens it', async ({ page }) => {
    const file = built();
    await openReader(page, { url: `/${TERMINOLOGIES_URL}`, pageId: 'terminologies', desc: TERMINOLOGIES });
    await expect(page.getByRole('heading', { name: 'Sidedash' })).toBeAttached();
    for (const t of file.terms) {
        await expect(page.locator(`#${t.anchor}`), t.anchor).toHaveText(t.term);
    }
    // A term in a tab not shown first: its link opens that tab at it.
    await page.goto(`/${TERMINOLOGIES_URL}?tab=fundamentals#sec-mixup-2`);
    await expect(page.locator('#sec-mixup-2')).toBeVisible();
    await expect(page.locator('#sec-mixup')).toBeHidden();
});
