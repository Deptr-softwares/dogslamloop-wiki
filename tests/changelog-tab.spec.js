// The Changelog tab of a character page (owner's list for v1.4): a Read First, then a
// card per game version, each with an optional change list (Buffs, Adjustments and
// Nerfs) over its write-up. One changelog for the character, whatever state is open.
//
// Every page here reads data written below, so no owner edit can change a result.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const vocab = (() => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'js', 'utility', 'character_tabs.js'), 'utf8');
    const w = {};
    new Function('window', src)(w);
    return w;
})();

const words = (text) => [{ type: 'paragraph', content: [text], align: 'left' }];
const move = (id, name) => ({ id, name, stats: [{ label: 'Damage', value: '10' }] });

const CHANGELOG = [
    {
        title: 'V1.83', author: '',
        changes: { buffs: ['Swarm startup is [b]faster[/b]', 'M1s deal more'], adjustments: ['Front dash turns'], nerfs: ['Leap is slower'] },
        content: words('The patch moved the power into the M1s.'),
    },
    { title: 'V1.62', author: '', changes: { buffs: [], adjustments: [' '], nerfs: ['Less knockback'] }, content: [] },
    { title: 'V1.01', author: '', content: words('Released.') },
    { title: 'V1.00', author: '', content: [] },
];

const DESC = {
    overview: words('The base kit overview.'),
    matchups: [], counterplay: [],
    changelogIntro: words('A short history of the character.'),
    changelog: CHANGELOG,
    modeData: { shrine: { overview: words('The shrine overview.'), matchups: [], counterplay: [] } },
};
const FRAME = {
    modes: [{ id: 'base', label: 'Base Kit' }, { id: 'shrine', label: 'Shrine' }],
    m1s: [move('m1', 'Jab')], skills: [], specials: [],
    modeData: { shrine: { m1s: [move('s1', 'Shrine Jab')], skills: [], specials: [] } },
};

async function openCharacter(page, desc = DESC, { query = '', settings = null } = {}) {
    if (settings) await page.addInitScript(s => localStorage.setItem('dsl_site_settings', JSON.stringify(s)), settings);
    await page.route('**/rest/v1/page_data*', route => route.fulfill({
        status: 200, contentType: 'application/json',
        body: JSON.stringify({ page_id: 'boomcat', desc_data: desc, frame_data: FRAME, tab_settings: null }),
    }));
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(`/characters/Boomcat/index.html${query}`, { waitUntil: 'networkidle' });
    return errors;
}

async function openChangelog(page, ...args) {
    const errors = await openCharacter(page, ...args);
    await page.locator('#nav-changelog').click();
    await expect(page.locator('#tab-changelog')).toBeVisible();
    return errors;
}

const cards = (page) => page.locator('#tab-changelog > section.wiki-section:not(.combo-intro)');
// A change list as a reader sees it: each box's heading, then its marks and lines, or None.
const boxesOf = (card) => card.locator('.change-list .playstyle-col').evaluateAll(cols => cols.map(col => ({
    heading: col.querySelector('.playstyle-header').textContent,
    lines: Array.from(col.querySelectorAll('.playstyle-item')).map(li => li.innerText.replace(/\s+/g, ' ').trim()),
    none: col.querySelector('.change-list-none')?.textContent || null,
})));

test('every character has the tab, just before Gallery at the end of the strip', () => {
    const ids = vocab.getCharacterTabIds({ editableOnly: true });
    expect(ids[ids.length - 2]).toBe('changelog');
    expect(ids[ids.length - 1]).toBe('gallery');
    expect(vocab.getTabIntro('changelog').label).toBe('Read First');
    // The order code finds an entry by the field names it knows, title among them.
    expect(vocab.getKeyedSectionByTab('changelog').keyField).toBe('title');
});

test('the tab draws its Read First, then a card per version with its change list over its write-up', async ({ page }) => {
    const errors = await openChangelog(page);
    const tab = page.locator('#tab-changelog');
    await expect(tab.locator('.card-header-title')).toHaveText(['Read First', 'V1.83', 'V1.62', 'V1.01', 'V1.00']);
    await expect(tab.locator('#changelog-intro-content')).toContainText('A short history of the character.');

    expect(await boxesOf(cards(page).nth(0))).toEqual([
        { heading: 'Buffs', lines: ['+ Swarm startup is faster', '+ M1s deal more'], none: null },
        { heading: 'Adjustments', lines: ['/ Front dash turns'], none: null },
        { heading: 'Nerfs', lines: ['- Leap is slower'], none: null },
    ]);
    // Format tags are drawn, as in Playstyle's lines.
    await expect(cards(page).nth(0).locator('.playstyle-item').first().locator('strong, b')).toHaveText('faster');
    const order = await cards(page).nth(0).evaluate(card => Array.from(card.children).map(el => el.classList[0]));
    expect(order).toEqual(['card-header-flex', 'change-list', 'changelog-content']);

    // A blank line is no line, and a box with none says so.
    expect(await boxesOf(cards(page).nth(1))).toEqual([
        { heading: 'Buffs', lines: [], none: 'None' },
        { heading: 'Adjustments', lines: [], none: 'None' },
        { heading: 'Nerfs', lines: ['- Less knockback'], none: null },
    ]);
    // The list and the write-up are each enough alone.
    await expect(cards(page).nth(1).locator('.empty-notes-msg')).toHaveCount(0);
    await expect(cards(page).nth(2).locator('.change-list')).toHaveCount(0);
    await expect(cards(page).nth(2)).toContainText('Released.');
    await expect(cards(page).nth(3).locator('.empty-notes-msg')).toHaveText('No details recorded for this version yet.');

    await expect(page.locator('#dynamic-toc .toc-link-text')).toHaveText(['Read First', 'V1.83', 'V1.62', 'V1.01', 'V1.00']);
    expect(errors).toEqual([]);
});

test('the same changelog on every state, opened there or switched to', async ({ page }) => {
    await openChangelog(page, DESC, { query: '?mode=shrine' });
    await expect(cards(page).locator('.card-header-title')).toHaveText(['V1.83', 'V1.62', 'V1.01', 'V1.00']);
    await expect(page.locator('#changelog-intro-content')).toContainText('A short history');
    await page.locator('#character-mode-bar button', { hasText: 'Base Kit' }).click();
    await expect(page.locator('#tab-overview')).toContainText('The base kit overview.');
    await expect(cards(page).locator('.card-header-title')).toHaveText(['V1.83', 'V1.62', 'V1.01', 'V1.00']);
});

test('an empty tab says nothing is written yet, and a Read First alone is drawn alone', async ({ page }) => {
    await openChangelog(page, { overview: words('An overview.') });
    await expect(page.locator('#tab-changelog')).toHaveText('No changelog has been written for this character yet.');
    await page.evaluate(() => window.drawKeyedTab(window.getKeyedSectionByTab('changelog'), {
        changelogIntro: [{ type: 'paragraph', content: ['Only this.'], align: 'left' }],
    }));
    await expect(page.locator('#tab-changelog > *')).toHaveCount(1);
    await expect(page.locator('#tab-changelog')).not.toContainText('No changelog');
});

test('a title and a line are text, never markup', async ({ page }) => {
    const bad = '<img src=x onerror="window.__xss=1">';
    await openChangelog(page, { changelog: [{ title: bad, changes: { buffs: [bad], adjustments: [bad], nerfs: [bad] }, content: [] }] });
    await expect(cards(page).locator('.card-header-title')).toHaveText(bad);
    await expect(cards(page).locator('.playstyle-item-text')).toHaveText([bad, bad, bad]);
    expect(await page.evaluate(() => window.__xss)).toBeUndefined();
});

// Read back from the browser against what each color variable resolves to.
for (const [name, settings] of [['Default', {}], ['Light', { theme: 'light' }], ['Classic', { look: 'classic' }]]) {
    test(`${name}: Buffs are green, Nerfs red and Adjustments a grey with no hue, each with its mark`, async ({ page }) => {
        await openChangelog(page, DESC, { settings });
        const seen = await cards(page).nth(0).locator('.playstyle-icon').evaluateAll((icons) => {
            const paint = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
            const rgb = (color) => { paint.fillStyle = color; paint.fillRect(0, 0, 1, 1); return Array.from(paint.getImageData(0, 0, 1, 1).data).slice(0, 3); };
            return icons.map(icon => ({
                mark: icon.textContent, shown: getComputedStyle(icon).display !== 'none',
                color: rgb(getComputedStyle(icon).color),
            }));
        });
        expect(seen.map(s => s.mark)).toEqual(['+', '+', '/', '-']);
        expect(seen.every(s => s.shown)).toBe(true);
        const [buff, , adjust, nerf] = seen.map(s => s.color);
        expect(buff[1], 'green leads').toBeGreaterThan(Math.max(buff[0], buff[2]) + 30);
        expect(nerf[0], 'red leads').toBeGreaterThan(Math.max(nerf[1], nerf[2]) + 30);
        expect(Math.max(...adjust) - Math.min(...adjust), `no hue: ${adjust}`).toBeLessThanOrEqual(2);
        // A bullet beside the mark would say it twice.
        expect(await cards(page).nth(0).locator('.playstyle-list').first().evaluate(el => getComputedStyle(el).listStyleType)).toBe('none');
    });
}

test('the three boxes share a row on a computer and stack on a phone, inside the card', async ({ page }) => {
    await openChangelog(page);
    const tops = () => cards(page).nth(0).locator('.playstyle-col').evaluateAll(cols => cols.map(c => Math.round(c.getBoundingClientRect().top)));
    expect(new Set(await tops()).size).toBe(1);
    await page.setViewportSize({ width: 390, height: 800 });
    const stacked = await tops();
    expect([...stacked].sort((a, b) => a - b)).toEqual(stacked);
    expect(new Set(stacked).size).toBe(3);
    expect(await cards(page).nth(0).evaluate(card => card.scrollWidth - card.clientWidth)).toBeLessThanOrEqual(0);
});

test('the search index reads the changes of a version, under its title and without format tags', () => {
    const targets = vocab.collectSectionTargets({ changelogIntro: words('A history.'), changelog: CHANGELOG }, {}, { collectText: true });
    const card = targets.find(t => t.title === 'V1.83');
    expect(card.tab).toBe('changelog');
    expect(card.text).toEqual([
        'Swarm startup is faster', 'M1s deal more', 'Front dash turns', 'Leap is slower',
        'The patch moved the power into the M1s.',
    ]);
    // The picker and the contents ask for no text, and get none.
    expect(vocab.collectSectionTargets({ changelog: CHANGELOG }, {}).find(t => t.title === 'V1.83').text).toBeUndefined();
});
