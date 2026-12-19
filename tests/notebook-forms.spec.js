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
        if (notebook) localStorage.removeItem('dsl_legacy_editor');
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

// The same edits in today's form and on the new editor's card.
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

// The Media Library hands back this address, as if it had been picked there. It
// opening is checked on its own, below.
const pickFromLibrary = (page, url) => page.evaluate((url) => {
    window.openMediaLibraryPicker = (onPick) => onPick(url, { name: url.split('/').pop() });
}, url);

async function cardSteps(page, box, { banner }) {
    const stats = await box.locator('.profile-stat-label').count();
    await box.locator('.nb-profile-add', { hasText: '+ Stat' }).click();
    await box.locator('.profile-stat-val').last().fill('Fast');
    await box.locator('.profile-stat-row .nb-profile-del').first().click();
    await confirmDelete(page);
    await expect(box.locator('.profile-stat-label')).toHaveCount(stats);
    await box.locator('[aria-label="Quote"]').fill('A new [i]line[/i].');
    // Today's Trivia box takes "One", a blank line and "Two | more": here each is a
    // line of its own, Enter adding the next.
    const lines = box.locator('.profile-trivia textarea');
    while (await lines.count()) {
        const written = (await lines.first().inputValue()).trim();
        await box.locator('.profile-trivia .nb-profile-del').first().click();
        if (written) await confirmDelete(page);
    }
    await box.locator('.nb-profile-add', { hasText: '+ Trivia' }).click();
    await page.keyboard.type('One');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Two | more');
    await expect(lines).toHaveCount(3);
    if (banner) {
        await pickFromLibrary(page, banner);
        await box.locator('.nb-profile-banner-change').click();
    } else if (await box.locator('.nb-profile-banner-remove').count()) {
        await box.locator('.nb-profile-banner-remove').click();
        await confirmDelete(page);
    }
    await box.locator('.nb-profile-portrait').click();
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

    // The card's own form in its place, and no UNDO or Media Library button of its own.
    await form(page, 'profile').click();
    await expect(page.locator('#tab-overview .profile-card:not(.nb-open)')).toHaveCount(0);
    await expect(openForm(page)).toHaveClass(/profile-card/);
    await expect(openForm(page).locator('.profile-stat-label').first()).toHaveValue('Archetype');
    await expect(openForm(page).locator('.profile-stat-label').first()).toBeFocused();
    await expect(openForm(page).locator('[data-form-media], [data-form-undo], [data-form-redo]')).toHaveCount(0);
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
    await expect(openForm(page).locator('[aria-label="Quote"]')).toBeFocused();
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

// --- The open profile card ---

// Each piece of text the card draws, beside the field that stands for it when open:
// its font, the edge its text lines up on, and its top from the portrait's foot.
const CARD_TEXT = [
    ['stat label', '.profile-stat-label'],
    ['stat value', '.profile-stat-val'],
    ['quote', '.profile-quote blockquote p', '[aria-label="Quote"]'],
    ['speaker', '.profile-quote figcaption p', '[aria-label="Who says it"]'],
    ['trivia', '.profile-trivia li', '.profile-trivia textarea'],
];
const cardText = (page, open) => page.evaluate(({ CARD_TEXT, open }) => {
    // Where the first line of text starts and ends: a reader's element through a Range
    // over its text, a field from its alignment and its text's measured width.
    const canvas = document.createElement('canvas').getContext('2d');
    const firstLine = (el, cs, r) => {
        if (!el.matches('textarea, input')) {
            const range = document.createRange();
            range.selectNodeContents(el);
            const line = range.getClientRects()[0] || r;
            return [line.left, line.right];
        }
        canvas.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
        const width = canvas.measureText(el.value.split('\n')[0]).width;
        const inner = [r.left + parseFloat(cs.paddingLeft) + parseFloat(cs.borderLeftWidth), r.right - parseFloat(cs.paddingRight) - parseFloat(cs.borderRightWidth)];
        return cs.textAlign === 'right' || cs.textAlign === 'end' ? [inner[1] - width, inner[1]] : [inner[0], inner[0] + width];
    };
    const card = document.querySelector(open ? '.nb-form.nb-open.profile-card' : '#tab-overview .profile-card:not(.nb-open)');
    const portrait = card.querySelector('.profile-portrait').getBoundingClientRect();
    const box = card.getBoundingClientRect();
    const pieces = {};
    CARD_TEXT.forEach(([name, text, field]) => {
        pieces[name] = Array.from(card.querySelectorAll(open && field ? field : text)).map(el => {
            const cs = getComputedStyle(el);
            const r = el.getBoundingClientRect();
            const [from, to] = firstLine(el, cs, r);
            const right = cs.textAlign === 'right' || cs.textAlign === 'end';
            // Open, a stat ends in its "-". Where its row puts the value at the row's end
            // (the Default look), the value's text ends just before its "-", clear of it.
            const del = open && el.nextElementSibling && el.nextElementSibling.matches('.nb-profile-del') ? el.nextElementSibling : null;
            const atEnd = getComputedStyle(el.parentElement).justifyContent === 'space-between' && name === 'stat value';
            return {
                font: `${cs.fontFamily} ${cs.fontSize} ${cs.fontWeight} ${cs.fontStyle}`,
                againstDel: del && atEnd ? Math.round(del.getBoundingClientRect().left - to) : null,
                edge: Math.round(right || atEnd ? box.right - to : from - box.left),
                top: Math.round(r.top - portrait.bottom),
            };
        });
    });
    // Its layout box: the Default look lifts a card under the pointer by a transform.
    return { width: card.offsetWidth, left: card.offsetLeft, pieces };
}, { CARD_TEXT, open });

test('the open card is the reader\'s card, its width and place, with each field over its text in that text\'s type', async ({ page }) => {
    const errors = await openNotebook(page);
    for (const look of ['default', 'classic']) {
        await page.evaluate((classic) => document.documentElement.classList.toggle('look-classic', classic), look === 'classic');
        const reader = await cardText(page, false);
        await form(page, 'profile').click();
        const mine = await cardText(page, true);
        expect(mine.width, look).toBe(reader.width);
        expect(mine.left, look).toBe(reader.left);
        for (const [name] of CARD_TEXT) {
            expect(mine.pieces[name].length, `${look} ${name}`).toBe(reader.pieces[name].length);
            mine.pieces[name].forEach((m, i) => {
                const r = reader.pieces[name][i];
                expect(m.font, `${look} ${name} ${i}`).toBe(r.font);
                if (m.againstDel !== null) expect(m.againstDel, `${look} ${name} ${i} against its "-"`).toBeLessThanOrEqual(10);
                else expect(Math.abs(m.edge - r.edge), `${look} ${name} ${i} edge`).toBeLessThanOrEqual(6);
            });
        }
        // Above the first + Stat, each stat's row starts where the card drew it.
        expect(Math.abs(mine.pieces['stat label'][0].top - reader.pieces['stat label'][0].top), look).toBeLessThanOrEqual(4);
        // No field's text cut off, a stat of two lines among them.
        expect(await openForm(page).evaluate(card => Array.from(card.querySelectorAll('.nb-profile-field'))
            .filter(f => f.scrollHeight > f.clientHeight + 1).map(f => f.value)), look).toEqual([]);
        await done(page);
    }
    expect(errors).toEqual([]);
});

test('the portrait\'s panel sets the image from its address or the Media Library, and its crop, and Escape puts it away', async ({ page }) => {
    const errors = await openNotebook(page);
    await form(page, 'profile').click();
    const card = openForm(page);
    const panel = card.locator('.nb-profile-panel');
    await expect(panel).toBeHidden();
    await card.locator('.nb-profile-portrait').click();
    await expect(panel).toBeVisible();
    const address = panel.locator('[aria-label="Image address"]');
    await expect(address).toBeFocused();
    await expect(address).toHaveValue(RICH.profile.image);

    // The real Media Library opens for a pick; closed with none, nothing changes.
    await panel.locator('.nb-profile-pick').click();
    await expect(page.locator('#media-modal-overlay')).toBeVisible();
    await page.evaluate(() => window.closeMediaLibrary());
    await expect(page.locator('#media-modal-overlay')).toBeHidden();
    expect((await desc(page)).profile.image).toBe(RICH.profile.image);

    await address.fill('/medias/portraits/vessel.webp');
    await expect(card.locator('.nb-profile-portrait img.profile-portrait')).toHaveAttribute('src', '/medias/portraits/vessel.webp');
    await pickFromLibrary(page, '/medias/portraits/boomcat.webp');
    await panel.locator('.nb-profile-pick').click();
    await expect(address).toHaveValue('/medias/portraits/boomcat.webp');
    await panel.locator('.portrait-focus-dot[data-focus="left bottom"]').click();
    await expect(panel.locator('.portrait-focus-dot.active')).toHaveAttribute('data-focus', 'left bottom');
    expect(await card.locator('img.profile-portrait').evaluate(img => getComputedStyle(img).objectPosition)).toBe('0% 100%');

    // Escape puts the panel away and leaves the card open; a click elsewhere on the card does too.
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    await expect(card).toBeVisible();
    await expect(card.locator('.nb-profile-portrait')).toBeFocused();
    await card.locator('.nb-profile-portrait').click();
    await expect(panel).toBeVisible();
    await card.locator('.nb-profile-banner .config-option-hint').click();
    await expect(panel).toBeHidden();

    // An image emptied draws the card's empty square.
    await card.locator('.nb-profile-portrait').click();
    await address.fill('');
    await expect(card.locator('.nb-profile-portrait .profile-portrait-missing')).toBeVisible();
    await address.fill('/medias/portraits/boomcat.webp');
    await done(page);
    const d = await desc(page);
    expect(d.profile.image).toBe('/medias/portraits/boomcat.webp');
    expect(d.profile.imageFocus).toBe('left bottom');
    await expect(page.locator('#tab-overview img.profile-portrait')).toHaveAttribute('src', '/medias/portraits/boomcat.webp');
    expect(errors).toEqual([]);
});

test('the banner row changes and removes the banner, and Previous and Next are drawn and cannot be edited', async ({ page }) => {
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
    const card = openForm(page);
    const row = card.locator('.nb-profile-banner');
    await expect(row.locator('.nb-profile-banner-img')).toHaveAttribute('src', RICH.profile.banner);
    await expect(row.locator('.config-option-hint')).toHaveText(await page.evaluate(() => window.PROFILE_BANNER_HINT));
    await row.locator('.nb-profile-banner-remove').click();
    await confirmDelete(page);
    await expect(row).toContainText('No banner yet');
    await expect(row.locator('.nb-profile-banner-remove')).toHaveCount(0);
    expect('banner' in (await desc(page)).profile).toBe(false);
    await pickFromLibrary(page, ' /medias/banners/vessel.webp ');
    await row.locator('.nb-profile-banner-change').click();
    await expect(row.locator('.nb-profile-banner-img')).toHaveAttribute('src', '/medias/banners/vessel.webp');

    // A clip for a banner plays in the row, and a reader who turned motion off gets it still.
    const clip = row.locator('video.nb-profile-banner-img');
    await pickFromLibrary(page, '/tests/fixtures/banner-moving.webm');
    await row.locator('.nb-profile-banner-change').click();
    await expect.poll(() => clip.evaluate(v => ({ plays: !v.paused && v.currentTime > 0, muted: v.muted, loop: v.loop }))).toEqual({ plays: true, muted: true, loop: true });
    await page.evaluate(() => document.documentElement.classList.add('reduce-motion'));
    await row.locator('.nb-profile-banner-change').click();
    await expect.poll(() => clip.evaluate(v => v.readyState >= 2 && v.paused)).toBe(true);
    await pickFromLibrary(page, '/medias/banners/vessel.webp');
    await row.locator('.nb-profile-banner-change').click();
    await expect(clip).toHaveCount(0);

    const pager = card.locator('[data-profile-pager]');
    await expect(pager.locator('.profile-pager-link')).toHaveCount(2);
    expect(await pager.evaluate(el => el.inert)).toBe(true);
    const url = page.url();
    await pager.locator('.profile-pager-link').first().click({ force: true });
    await expect(card).toBeVisible();
    expect(page.url()).toBe(url);
    await done(page);
    expect((await desc(page)).profile.banner).toBe('/medias/banners/vessel.webp');
    expect(errors).toEqual([]);
});

test('a stat holds one line, the quote keeps its breaks, and Enter in a Trivia line adds a line under it', async ({ page }) => {
    const errors = await openNotebook(page);
    await form(page, 'profile').click();
    const card = openForm(page);
    const label = card.locator('.profile-stat-label').first();
    await label.click();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.insertText(' and\nmore');
    await expect(label).toHaveValue('Archetype and more');
    const quote = card.locator('[aria-label="Quote"]');
    await quote.click();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Again.');
    await card.locator('.profile-trivia textarea').first().click();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await expect(card.locator('.profile-trivia textarea')).toHaveCount(3);
    await expect(card.locator('.profile-trivia textarea').nth(1)).toBeFocused();
    await page.keyboard.type('In between');
    await done(page);
    const d = await desc(page);
    expect(d.profile.stats[0].label).toBe('Archetype and more');
    expect(d.profile.quote).toBe('Hold [b]block[/b].\nAgain.');
    expect(d.profile.trivia).toEqual(['Label | The detail', 'In between', 'A plain fact']);

    // Every line taken out, the card has no Trivia, as today's form leaves it.
    await form(page, 'profile').click();
    for (let left = 3; left > 0; left--) {
        await card.locator('.profile-trivia .nb-profile-del').first().click();
        await confirmDelete(page);
    }
    await done(page);
    expect('trivia' in (await desc(page)).profile).toBe(false);
    expect(errors).toEqual([]);
});

// Each stat row of the open card that does not fit: its name and value not one
// height (so their lines would not meet), taller than the longer one's lines need,
// or its "-" closer than 4px to the value. The lines a field's text takes are read
// from a copy of the text at the field's width.
const statRowsUnfit = (page) => openForm(page).evaluate(card => {
    const needs = (el) => {
        const cs = getComputedStyle(el);
        const pad = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
        const copy = document.createElement('div');
        copy.textContent = el.value || ' ';
        copy.style.cssText = `position: absolute; visibility: hidden; white-space: pre-wrap; overflow-wrap: break-word;
            width: ${el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)}px;
            font: ${cs.font}; letter-spacing: ${cs.letterSpacing}; line-height: ${cs.lineHeight};`;
        document.body.appendChild(copy);
        const text = copy.getBoundingClientRect().height;
        copy.remove();
        return Math.max(parseFloat(cs.minHeight) || 0, text + pad);
    };
    const unfit = [];
    card.querySelectorAll('.profile-stat-row').forEach(row => {
        const [label, value] = row.querySelectorAll('.nb-profile-field');
        const [l, v] = [label, value].map(el => el.getBoundingClientRect());
        const want = Math.max(needs(label), needs(value));
        const name = label.value;
        if (Math.abs(l.top - v.top) > 0.5 || Math.abs(l.height - v.height) > 0.5) unfit.push(`${name}: ${l.height} and ${v.height} tall`);
        if (Math.abs(v.height - want) > 1) unfit.push(`${name}: ${v.height} tall, its lines need ${want}`);
        const gap = row.querySelector('.nb-profile-del').getBoundingClientRect().left - v.right;
        if (gap < 4) unfit.push(`${name}: its "-" ${gap}px from the value`);
    });
    return unfit;
});

test('a stat\'s name and value are one height, so their lines meet, and its "-" keeps clear of the value', async ({ page }) => {
    const errors = await openNotebook(page);
    const long = 'Close, and mid range when the wall is near, and far when it is not';
    for (const [width, look] of [[1400, 'default'], [1400, 'classic'], [390, 'default']]) {
        await page.setViewportSize({ width, height: 900 });
        await page.evaluate((classic) => document.documentElement.classList.toggle('look-classic', classic), look === 'classic');
        if (width <= 640 && await page.locator('.nb-profile-toggle[aria-expanded="false"]').count()) await page.locator('.nb-profile-toggle').click();
        await form(page, 'profile').click();
        const where = `${look} at ${width}px`;
        // A one-line stat, and one whose value keeps its break.
        expect(await statRowsUnfit(page), where).toEqual([]);
        // A value that wraps, then shortened again: the name grows and shrinks with it.
        const value = openForm(page).locator('.profile-stat-val').first();
        await value.fill(long);
        expect(await value.evaluate(el => el.offsetHeight), where).toBeGreaterThan(await openForm(page).locator('.profile-stat-val').nth(1).evaluate(el => el.offsetHeight) - 1);
        expect(await statRowsUnfit(page), `${where}, wrapped`).toEqual([]);
        await value.fill('Rushdown');
        expect(await statRowsUnfit(page), `${where}, shortened`).toEqual([]);
        await done(page);
    }
    expect(errors).toEqual([]);
});

test('a profile begun from + Add Profile is in the draft while its card is open', async ({ page }) => {
    await openNotebook(page, NONE);
    await page.locator('[data-nb-add-form="profile"]').click();
    await openForm(page).locator('[aria-label="Quote"]').fill('Kept on leaving.');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('body.notebook-on .nb-cell[data-nb-section]');
    await expect(page.locator('#tab-overview .profile-quote')).toContainText('Kept on leaving.');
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
    await cardSteps(page, openForm(page), { banner: '' });
    // The result shows when it closes, as a Block's does, format tags drawn.
    await expect(page.locator('#tab-overview .profile-card:not(.nb-open)')).toHaveCount(0);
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
    await cardSteps(page, openForm(page), { banner: '/medias/banners/black_death.webp' });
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
    await openForm(page).locator('[aria-label="Quote"]').fill('Paged.');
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
    await openForm(page).locator('[aria-label="Quote"]').fill('Two hits, $2^3$ damage.');
    await done(page);
    await expect(page.locator('#tab-overview .profile-quote .katex')).toHaveCount(1);
    expect(errors).toEqual([]);
});

// --- Undo ---

test('Undo gives back the profile and Playstyle exactly, and one open closes first', async ({ page }) => {
    const errors = await openNotebook(page);
    const states = [await desc(page)];
    await form(page, 'profile').click();
    await openForm(page).locator('[aria-label="Quote"]').fill('Step one.');
    await openForm(page).locator('.profile-stat-val').first().fill('Step one too');
    // The card is one step for Undo, taken when it closes, as a heading is: none
    // after the typing wait the other forms keep.
    await page.waitForTimeout(600);
    await expect(page.locator('#btn-undo')).toBeDisabled();
    await done(page);
    await expect(page.locator('#btn-undo')).toBeEnabled();
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('dsl_playground')).desc_data.profile.quote)).toBe('Step one.');
    states.push(await desc(page));
    await form(page, 'playstyle').click();
    await openForm(page).locator('.like-inp').first().fill('Step two');
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('dsl_playground')).desc_data.playstyle.likes[0])).toBe('Step two');
    await expect(openForm(page)).toHaveCount(1);
    await done(page);
    states.push(await desc(page));
    // Undo with a form open and an edit typed in it: the edit is a step of its own.
    await form(page, 'profile').click();
    await openForm(page).locator('.profile-stat-val').first().fill('Step three');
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
    await openForm(page).locator('[aria-label="Quote"]').fill('Typed just before leaving.');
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
        await openForm(page).locator('[aria-label="Quote"]').fill('Folded away.');
        await toggle.tap();
        await expect(openForm(page)).toHaveCount(0);
        await expect(page.locator('#tab-overview .profile-card')).toBeHidden();
        await expect(toggle).toHaveAttribute('aria-expanded', 'false');
        expect((await desc(page)).profile.quote).toBe('Folded away.');
        expect(errors).toEqual([]);
    });
});

test('on a computer the open profile card keeps its width and place beside the Overview, which stays where it was', async ({ page }) => {
    await openNotebook(page);
    const overview = page.locator('#overview-text-subnode');
    // Layout boxes, which the page scrolling to the card leaves alone, and so does the
    // Default look lifting a card under the pointer.
    const place = (el) => [el.offsetLeft, el.offsetTop, el.offsetWidth];
    const before = { overview: await overview.evaluate(place), card: await page.locator('#tab-overview .profile-card').evaluate(place) };
    await form(page, 'profile').click();
    expect(await openForm(page).evaluate(place)).toEqual(before.card);
    expect(await overview.evaluate(place)).toEqual(before.overview);
    await done(page);
    expect(await overview.evaluate(place)).toEqual(before.overview);
});
