// The notebook editor's profile card and Playstyle: each the reader's own drawing
// and a cell, which opens in place into the current editor's own form and is drawn
// again from the data when it closes. A page without one has an Add where the
// reader would draw it. Frozen pages opened as the Playground's draft, so no live
// content is read.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const CHARACTER = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'notebook-character-page.json'), 'utf8'));
// Every field the card draws, a format tag in the quote and a Trivia line with its
// details.
const RICH = {
    ...CHARACTER,
    profile: {
        image: '/medias/portraits/black_death.webp',
        imageFocus: 'center top',
        banner: '/medias/banners/black_death.webp',
        stats: [{ label: 'Archetype', value: 'Rushdown' }, { label: 'Range', value: 'Close\nand mid' }],
        quote: 'Hold [b]block[/b].',
        quoteSpeaker: 'A sensei',
        trivia: ['Label | The detail', 'A plain fact'],
    },
    playstyle: { likes: ['Pressure', 'Combos'], dislikes: ['Waiting'] },
};
const NONE = { ...CHARACTER };
delete NONE.profile;
delete NONE.playstyle;

async function seed(page, desc, notebook = true) {
    await page.addInitScript(({ desc, notebook }) => {
        if (sessionStorage.getItem('nb-seeded')) return;
        sessionStorage.setItem('nb-seeded', '1');
        if (notebook) localStorage.setItem('dsl_notebook_editor', '1');
        localStorage.setItem('dsl_playground', JSON.stringify({
            timestamp: Date.now(), charId: 'playground', pageType: 'character', tabId: 'overview',
            desc_data: desc, frame_data: { m1s: [], skills: [], specials: [] },
        }));
    }, { desc, notebook });
}

async function openNotebook(page, desc = RICH) {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await seed(page, desc);
    await page.goto('/edit.html?playground', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('body.notebook-on .nb-cell[data-nb-section]');
    return errors;
}

const form = (page, field) => page.locator(`[data-nb-form="${field}"]:not(.nb-open)`);
const openForm = (page) => page.locator('.nb-form.nb-open');
const done = (page) => openForm(page).locator('[data-nb-tool="done"]').click();
const desc = (page) => page.evaluate(() => JSON.parse(JSON.stringify(window.currentEditorDescData)));
const confirmDelete = (page) => page.locator('#editor-modal-confirm').click();

// The card and the Playstyle box as the notebook drew them, without its marks,
// beside the reader's own drawing of the same data, put in the same places and
// styled as the page styles them.
function readerAndMine(page) {
    return page.evaluate(() => {
        const d = window.currentEditorDescData;
        const tidy = (el) => {
            if (!el) return null;
            const copy = el.cloneNode(true);
            copy.classList.remove('nb-form', 'nb-profile-folded');
            ['tabindex', 'data-nb-form'].forEach(a => copy.removeAttribute(a));
            if (copy.getAttribute('class') === '') copy.removeAttribute('class');
            return copy.outerHTML.replace(/\s+/g, ' ').replace(/> </g, '><');
        };
        const card = document.querySelector('#tab-overview .profile-card');
        const box = document.querySelector('#tab-overview .playstyle-container')?.parentElement || null;
        const mine = { card: tidy(card), playstyle: tidy(box) };
        const readerCard = window.profileCard(d.profile);
        const readerBox = window.playstyleBox(d.playstyle);
        if (readerCard) document.querySelector('#tab-overview > .profile-top-split').append(readerCard);
        if (readerBox) document.getElementById('overview-text-subnode').after(readerBox);
        window.applyInternalStyling();
        const reader = { card: tidy(readerCard), playstyle: tidy(readerBox) };
        [readerCard, readerBox].forEach(el => el && el.remove());
        return { mine, reader };
    });
}

// The same steps in either editor: it is the same form.
async function profileSteps(page, box, { banner }) {
    const stats = await box.locator('.stat-label').count();
    await box.locator('#btn-add-stat').click();
    await box.locator('.stat-val').last().fill('Fast');
    await box.locator('.btn-del-stat').first().click();
    await confirmDelete(page);
    await expect(box.locator('.stat-label')).toHaveCount(stats);
    await box.locator('#profile-quote-input').fill('A new [i]line[/i].');
    await box.locator('#profile-trivia-input').fill('One\n\nTwo | more');
    await box.locator('#profile-banner-input').fill(banner);
    await box.locator('.portrait-focus-dot[data-focus="right bottom"]').click();
}

async function playstyleSteps(page, box) {
    const likes = await box.locator('.like-inp').count();
    await box.locator('#btn-add-like').click();
    await box.locator('.like-inp').last().fill('Reads');
    await box.locator('#btn-add-dislike').click();
    await box.locator('.dislike-inp').last().fill('Waiting around');
    await box.locator('#btn-add-like').click();
    await box.locator('.btn-del-like').first().click();
    await confirmDelete(page);
    await expect(box.locator('.like-inp')).toHaveCount(likes + 1);
}

async function todaysEditor(browser, start, banner) {
    const page = await browser.newPage();
    await seed(page, start, false);
    await page.goto('/edit.html?playground', { waitUntil: 'domcontentloaded' });
    await page.locator('#overview-nav-profile').click();
    await profileSteps(page, page.locator('#profile-editor-target'), { banner });
    await page.locator('#overview-nav-playstyle').click();
    await playstyleSteps(page, page.locator('#playstyle-editor-target'));
    await page.evaluate(() => window.triggerManualSync());
    const d = await desc(page);
    await page.close();
    return { profile: d.profile, playstyle: d.playstyle };
}

// --- Drawing ---

test('the profile card and Playstyle draw as the reader draws them, each a cell, with no Undo of the form\'s own', async ({ page }) => {
    const errors = await openNotebook(page);
    await expect(form(page, 'profile')).toHaveAttribute('tabindex', '0');
    await expect(form(page, 'playstyle')).toHaveAttribute('tabindex', '0');
    const start = await readerAndMine(page);
    expect(start.mine.card).toContain('profile-trivia');
    expect(start.mine).toEqual(start.reader);

    // Today's form in its place, with its Media Library and without its UNDO.
    await form(page, 'profile').click();
    await expect(page.locator('#tab-overview .profile-card')).toHaveCount(0);
    await expect(openForm(page).locator('#profile-image-input')).toHaveValue(RICH.profile.image);
    await expect(openForm(page).locator('#profile-image-input')).toBeFocused();
    await expect(openForm(page).locator('[data-form-media]')).toBeVisible();
    await expect(openForm(page).locator('[data-form-undo], [data-form-redo]')).toHaveCount(0);
    await done(page);
    await form(page, 'playstyle').click();
    await expect(openForm(page).locator('.like-inp')).toHaveCount(2);
    await expect(openForm(page).locator('[data-form-undo], [data-form-redo]')).toHaveCount(0);
    await done(page);
    expect(errors).toEqual([]);
});

test('opened and closed with nothing changed, the data and the page are as they were', async ({ page }) => {
    // The forms fill in what is missing when they open: stats, dislikes.
    const start = { ...CHARACTER, profile: { image: '/medias/portraits/black_death.webp', quote: 'Hi.' }, playstyle: { likes: ['Pressure'] } };
    const errors = await openNotebook(page, start);
    const before = await desc(page);
    const drawn = await readerAndMine(page);
    await page.evaluate(() => { window.__kept = document.querySelector('#overview-text-subnode .nb-cell'); });

    await form(page, 'profile').click();
    await page.keyboard.press('Escape');
    await expect(openForm(page)).toHaveCount(0);
    await expect(form(page, 'profile')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(openForm(page).locator('#profile-image-input')).toBeVisible();
    await done(page);
    await form(page, 'playstyle').click();
    // A click elsewhere closes it too.
    await page.locator('#overview-text-subnode .nb-cell').first().click();
    await expect(page.locator('.nb-cell.nb-open')).toHaveCount(1);
    await page.keyboard.press('Escape');

    expect(await desc(page)).toEqual(before);
    expect(await readerAndMine(page)).toEqual(drawn);
    expect(await page.evaluate(() => window.__kept.isConnected)).toBe(true);
    await expect(page.locator('#btn-undo')).toBeDisabled();
    expect(errors).toEqual([]);
});

// --- Playstyle's lines ---

const LONG_LIKE = 'Combos that end in a wall splat and loop back into pressure from the corner, for as long as the opponent is stuck there';
const LINES = { ...CHARACTER, playstyle: { likes: ['Pressure', LONG_LIKE], dislikes: ['Waiting'] } };
const lines = (box) => box.evaluate(b => Array.from(b.querySelectorAll('.like-inp, .dislike-inp')).map(f => {
    const cs = getComputedStyle(f);
    return {
        tag: f.tagName,
        family: cs.fontFamily,
        size: cs.fontSize,
        cut: f.scrollHeight > f.clientHeight + 1 || f.scrollWidth > f.clientWidth + 1,
        // It sizes itself, so it has no grip to drag.
        resize: cs.resize,
        rows: Math.round((f.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom)) / parseFloat(cs.lineHeight)),
    };
}));
// The font a reader's page draws Playstyle's text in, and the lines' own, in each look.
const fontsByLook = (page, selector) => page.evaluate((selector) => {
    const html = document.documentElement;
    const read = () => Array.from(document.querySelectorAll(selector)).map(el => `${getComputedStyle(el).fontFamily} ${getComputedStyle(el).fontSize}`);
    const fonts = { default: read() };
    html.classList.add('look-classic');
    fonts.classic = read();
    html.classList.remove('look-classic');
    return { default: [...new Set(fonts.default)], classic: [...new Set(fonts.classic)] };
}, selector);

test('Playstyle opens with the format toolbar over its lines and no Media Library, the lines wrapping in the page\'s own type', async ({ page }) => {
    const errors = await openNotebook(page, LINES);
    const reader = await fontsByLook(page, '#tab-overview .playstyle-item-text');
    expect(reader.default).toHaveLength(1);
    expect(reader.classic).toHaveLength(1);
    // So the check below can tell the looks apart.
    expect(reader.default).not.toEqual(reader.classic);
    await form(page, 'playstyle').click();
    const box = openForm(page);
    await expect(box.locator('[data-form-media]')).toHaveCount(0);
    const toolbar = box.locator('.format-toolbar');
    await expect(toolbar).toBeVisible();
    const toolbarBottom = await toolbar.evaluate(el => el.getBoundingClientRect().bottom);
    const firstTop = await box.locator('.like-inp').first().evaluate(el => el.getBoundingClientRect().top);
    expect(toolbarBottom).toBeLessThanOrEqual(firstTop);
    // One row of buttons, and the colour picker opens down from it, over the lines.
    const tops = await toolbar.evaluate(el => [...new Set(Array.from(el.children).filter(c => c.checkVisibility()).map(c => Math.round(c.getBoundingClientRect().top)))]);
    expect(tops).toHaveLength(1);
    await toolbar.locator('#btn-format-color').click();
    const popup = toolbar.locator('#format-color-popup');
    await expect(popup).toBeVisible();
    expect(await popup.evaluate(el => el.getBoundingClientRect().top)).toBeGreaterThanOrEqual(toolbarBottom);
    await toolbar.locator('#btn-format-color').click();
    await expect(popup).toBeHidden();

    const drawn = await lines(box);
    expect(drawn.map(l => l.tag)).toEqual(['TEXTAREA', 'TEXTAREA', 'TEXTAREA']);
    expect(drawn.filter(l => l.cut)).toEqual([]);
    expect([...new Set(drawn.map(l => l.resize))]).toEqual(['none']);
    expect(await fontsByLook(page, '.nb-form.nb-open :is(.like-inp, .dislike-inp)')).toEqual(reader);
    expect(drawn[0].rows).toBe(1);
    expect(drawn[1].rows).toBeGreaterThan(1);

    // B on words picked in the second line wraps them there.
    const second = box.locator('.like-inp').nth(1);
    await second.click();
    await page.keyboard.press('Control+Home');
    for (let i = 0; i < 'Combos'.length; i++) await page.keyboard.press('Shift+ArrowRight');
    await toolbar.locator('.format-btn[data-tag="b"]').click();
    await expect(second).toHaveValue(`[b]Combos[/b]${LONG_LIKE.slice('Combos'.length)}`);
    // And the hotkey, in the first.
    await box.locator('.like-inp').first().click();
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Control+i');
    await expect(box.locator('.like-inp').first()).toHaveValue('[i]Pressure[/i]');
    await done(page);
    expect((await desc(page)).playstyle.likes).toEqual(['[i]Pressure[/i]', `[b]Combos[/b]${LONG_LIKE.slice('Combos'.length)}`]);
    await expect(page.locator('#tab-overview .playstyle-col.likes .sc-b')).toHaveText('Combos');
    expect(errors).toEqual([]);
});

test('Enter in a Playstyle line adds a line under it, and a pasted break becomes a space', async ({ page }) => {
    const errors = await openNotebook(page, LINES);
    await form(page, 'playstyle').click();
    const box = openForm(page);
    await box.locator('.like-inp').first().click();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await expect(box.locator('.like-inp')).toHaveCount(3);
    await expect(box.locator('.like-inp').nth(1)).toBeFocused();
    await page.keyboard.type('Reads');
    await page.keyboard.insertText(' and\nmix-ups\n');
    await expect(box.locator('.like-inp').nth(1)).toHaveValue('Reads and mix-ups ');
    await page.keyboard.type('|');
    await expect(box.locator('.like-inp').nth(1)).toHaveValue('Reads and mix-ups |');

    await box.locator('.dislike-inp').first().click();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Zoning');
    await done(page);
    const d = await desc(page);
    expect(d.playstyle).toEqual({ likes: ['Pressure', 'Reads and mix-ups |', LONG_LIKE], dislikes: ['Waiting', 'Zoning'] });
    expect(errors).toEqual([]);
});

test('today\'s editor\'s Playstyle lines wrap too, and it keeps its Media Library', async ({ page }) => {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await seed(page, LINES, false);
    await page.goto('/edit.html?playground', { waitUntil: 'domcontentloaded' });
    await page.locator('#overview-nav-playstyle').click();
    const box = page.locator('#playstyle-editor-target');
    await expect(box.locator('[data-form-media]')).toBeVisible();
    await expect(box.locator('.format-toolbar')).toHaveCount(0);
    const drawn = await lines(box);
    expect(drawn.map(l => l.tag)).toEqual(['TEXTAREA', 'TEXTAREA', 'TEXTAREA']);
    expect(drawn.filter(l => l.cut)).toEqual([]);
    expect(drawn[0].rows).toBe(1);
    expect(drawn[1].rows).toBeGreaterThan(1);
    expect([...new Set(drawn.map(l => l.resize))]).toEqual(['none']);
    // A line grows as it is typed in.
    await box.locator('.dislike-inp').first().click();
    await page.keyboard.press('End');
    await page.keyboard.type(` ${LONG_LIKE}`);
    await expect.poll(async () => (await lines(box))[2].rows).toBeGreaterThan(1);
    expect((await lines(box))[2].cut).toBe(false);
    await page.keyboard.press('Enter');
    await expect(box.locator('.dislike-inp')).toHaveCount(2);
    expect(errors).toEqual([]);
});

// --- The same data as today's editor ---

test('the profile\'s stats, quote, Trivia, banner cleared and crop, and the Playstyle\'s lines, are the data today\'s editor gives', async ({ browser }) => {
    test.setTimeout(90000);
    const today = await todaysEditor(browser, RICH, '');
    expect(today.profile.banner, 'today\'s editor drops a cleared banner').toBeUndefined();

    const page = await browser.newPage();
    const errors = await openNotebook(page);
    await form(page, 'profile').click();
    await profileSteps(page, openForm(page), { banner: '' });
    // The result shows when it closes, as a Block's does, format tags drawn.
    await expect(page.locator('#tab-overview .profile-card')).toHaveCount(0);
    await done(page);
    const closed = await readerAndMine(page);
    expect(closed.mine.card).toBe(closed.reader.card);
    await form(page, 'playstyle').click();
    await playstyleSteps(page, openForm(page));
    await done(page);

    const d = await desc(page);
    expect({ profile: d.profile, playstyle: d.playstyle }).toEqual(today);
    const { mine, reader } = await readerAndMine(page);
    expect(mine).toEqual(reader);
    await expect(page.locator('#tab-overview .profile-quote')).toContainText('A new line.');
    await expect(page.locator('#tab-overview .profile-stat-val').last()).toHaveText('Fast');
    expect(errors).toEqual([]);
    await page.close();
});

test('a page with neither gets + Add Profile and + Add Playstyle where the reader would draw them, and what is written there is today\'s data', async ({ browser }) => {
    test.setTimeout(90000);
    const today = await todaysEditor(browser, NONE, '/medias/banners/black_death.webp');

    const page = await browser.newPage();
    const errors = await openNotebook(page, NONE);
    const addProfile = page.locator('#tab-overview > .profile-top-split > .nb-form-add:first-child [data-nb-add-form="profile"]');
    const addPlaystyle = page.locator('#overview-text-subnode + .nb-form-add [data-nb-add-form="playstyle"]');
    await expect(addProfile).toHaveText('+ Add Profile');
    await expect(addPlaystyle).toHaveText('+ Add Playstyle');
    // Opened and closed with nothing written, the page still has none.
    await addProfile.click();
    await done(page);
    await addPlaystyle.click();
    await done(page);
    expect('profile' in await desc(page) || 'playstyle' in await desc(page)).toBe(false);
    await expect(page.locator('#btn-undo')).toBeDisabled();

    await addProfile.click();
    await profileSteps(page, openForm(page), { banner: '/medias/banners/black_death.webp' });
    await done(page);
    await addPlaystyle.click();
    await playstyleSteps(page, openForm(page));
    await done(page);
    const d = await desc(page);
    expect({ profile: d.profile, playstyle: d.playstyle }).toEqual(today);
    await expect(page.locator('.nb-form-add')).toHaveCount(0);
    const { mine, reader } = await readerAndMine(page);
    expect(mine).toEqual(reader);
    expect(errors).toEqual([]);
    await page.close();
});

test('a profile card drawn again gets its Previous and Next, as the reader\'s does', async ({ page }) => {
    const errors = await openNotebook(page);
    // A character with someone on either side, read from the site's own list.
    const id = await page.evaluate(async () => {
        const nav = await window.fetchJson(`${window.getRootPath()}data/navigation.json`, { cache: true });
        const shown = (nav.Characters || []).filter(c => c.published !== false && !c.isHidden && !c.isBaseOnly);
        return shown.length > 2 ? shown[1].cms_config.pageId : null;
    });
    expect(id, 'the site lists characters to page between').not.toBeNull();
    await page.evaluate((id) => { window.currentEditorCharId = id; }, id);
    await form(page, 'profile').click();
    await openForm(page).locator('#profile-quote-input').fill('Paged.');
    await done(page);
    await expect(page.locator('#tab-overview .profile-card .profile-pager-link')).toHaveCount(2);
    const readers = await page.evaluate(async (id) => {
        const card = window.profileCard(window.currentEditorDescData.profile);
        document.querySelector('#tab-overview > .profile-top-split').append(card);
        await window.fillProfilePager(card, id);
        const pager = card.querySelector('[data-profile-pager]').outerHTML;
        card.remove();
        return pager;
    }, id);
    expect(await page.locator('#tab-overview .profile-card [data-profile-pager]').evaluate(el => el.outerHTML)).toBe(readers);
    expect(errors).toEqual([]);
});

test('math in a quote is drawn when the card is drawn again, as the reader draws it', async ({ page }) => {
    const errors = await openNotebook(page);
    await form(page, 'profile').click();
    await openForm(page).locator('#profile-quote-input').fill('Two hits, $2^3$ damage.');
    await done(page);
    await expect(page.locator('#tab-overview .profile-quote .katex')).toHaveCount(1);
    expect(errors).toEqual([]);
});

// --- Undo ---

test('Undo gives back the profile and Playstyle exactly, and one open closes first', async ({ page }) => {
    const errors = await openNotebook(page);
    const states = [await desc(page)];
    await form(page, 'profile').click();
    await openForm(page).locator('#profile-quote-input').fill('Step one.');
    // A step for Undo, and in the draft, while the form is still open.
    await expect(page.locator('#btn-undo')).toBeEnabled();
    await expect(openForm(page)).toHaveCount(1);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('dsl_playground')).desc_data.profile.quote)).toBe('Step one.');
    await done(page);
    states.push(await desc(page));
    await form(page, 'playstyle').click();
    await openForm(page).locator('.like-inp').first().fill('Step two');
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('dsl_playground')).desc_data.playstyle.likes[0])).toBe('Step two');
    await expect(openForm(page)).toHaveCount(1);
    await done(page);
    states.push(await desc(page));
    // Undo with a form open and an edit typed in it: the edit is a step of its own.
    await form(page, 'profile').click();
    await openForm(page).locator('.stat-val').first().fill('Step three');
    await page.locator('#btn-undo').click();
    await expect(openForm(page)).toHaveCount(0);
    await expect.poll(() => desc(page)).toEqual(states[2]);
    for (let at = 1; at >= 0; at--) {
        await page.locator('#btn-undo').click();
        await expect.poll(() => desc(page)).toEqual(states[at]);
    }
    await expect(page.locator('#btn-undo')).toBeDisabled();
    const { mine, reader } = await readerAndMine(page);
    expect(mine).toEqual(reader);
    await expect(page.locator('#tab-overview .profile-quote')).toContainText('Hold block.');
    // The draft keeps what is on screen.
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('dsl_playground')).desc_data.profile)).toEqual(states[0].profile);
    expect(errors).toEqual([]);
});

test('leaving within the form\'s typing wait keeps what was typed', async ({ page }) => {
    await openNotebook(page);
    await form(page, 'profile').click();
    await openForm(page).locator('#profile-quote-input').fill('Typed just before leaving.');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('body.notebook-on .nb-cell[data-nb-section]');
    await expect(page.locator('#tab-overview .profile-quote')).toContainText('Typed just before leaving.');
});

// Today's cards reach past the Workspace's padding; in a cell they keep inside it.
function cardsOutside(page) {
    return page.evaluate(() => {
        const box = document.querySelector('.nb-form.nb-open').getBoundingClientRect();
        return Array.from(document.querySelectorAll('.nb-form.nb-open .block-card'))
            .map(card => card.getBoundingClientRect())
            .filter(r => r.left < box.left - 0.5 || r.right > box.right + 0.5).length;
    });
}

// --- On a phone ---

test.describe('on a phone', () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

    test('the forms open with a tap, nothing is too small or too wide, and the row still folds the card', async ({ page }) => {
        const errors = await openNotebook(page);
        const toggle = page.locator('.nb-profile-toggle');
        await expect(page.locator('#tab-overview .profile-card')).toBeHidden();
        await toggle.tap();
        await form(page, 'profile').tap();
        await expect(openForm(page)).toBeVisible();
        for (const field of ['profile', 'playstyle']) {
            if (field === 'playstyle') {
                await done(page);
                await form(page, 'playstyle').tap();
            }
            const small = await page.evaluate(() => Array.from(document.querySelectorAll(
                '.nb-form.nb-open :is(button, select, input, textarea, [role="combobox"])'))
                .filter(el => el.checkVisibility())
                .map(el => ({ el: el.className || el.tagName, r: el.getBoundingClientRect() }))
                .filter(({ r }) => r.width < 24 || r.height < 24)
                .map(({ el, r }) => `${el} ${Math.round(r.width)}x${Math.round(r.height)}`));
            expect(small, field).toEqual([]);
            const wide = await page.evaluate(() => {
                const pane = document.querySelector('.live-preview-pane');
                return { page: document.documentElement.scrollWidth - window.innerWidth, pane: pane.scrollWidth - pane.clientWidth };
            });
            expect(wide, field).toEqual({ page: 0, pane: 0 });
            expect(await cardsOutside(page), field).toBe(0);
        }
        await openForm(page).locator('.like-inp').first().fill('Tapped in');
        await openForm(page).locator('[data-nb-tool="done"]').tap();
        await expect(page.locator('#tab-overview .playstyle-col.likes')).toContainText('Tapped in');

        // The card drawn again stays shown, and the row folds it; the row folds the
        // card's form too, closing it first.
        await expect(page.locator('#tab-overview .profile-card')).toBeVisible();
        await expect(toggle).toHaveAttribute('aria-expanded', 'true');
        await form(page, 'profile').tap();
        await openForm(page).locator('#profile-quote-input').fill('Folded away.');
        await toggle.tap();
        await expect(openForm(page)).toHaveCount(0);
        await expect(page.locator('#tab-overview .profile-card')).toBeHidden();
        await expect(toggle).toHaveAttribute('aria-expanded', 'false');
        expect((await desc(page)).profile.quote).toBe('Folded away.');
        expect(errors).toEqual([]);
    });
});

test('on a computer the open profile card\'s form takes the row beside the Overview, and the page is otherwise as it was', async ({ page }) => {
    await openNotebook(page);
    const overview = page.locator('#overview-text-subnode');
    const before = await overview.boundingBox();
    await form(page, 'profile').click();
    const box = await openForm(page).boundingBox();
    const split = await page.locator('#tab-overview > .profile-top-split').boundingBox();
    expect(Math.round(box.width)).toBe(Math.round(split.width));
    expect(await cardsOutside(page)).toBe(0);
    // The Overview moves under the form, at the split's full width or its own.
    expect((await overview.boundingBox()).y).toBeGreaterThan(box.y + box.height - 1);
    await done(page);
    expect(await overview.boundingBox()).toEqual(before);
});
