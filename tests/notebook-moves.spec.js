// The notebook editor's move tabs: each move's Skill Card a cell, opened in place
// with the card kept and drawn again after every change, its name, metadata,
// accolades, stats and media edited on the card, the Frame Track's fields in the card
// under its track, a thin phase picked with the step buttons, and Undo over the frame
// data and the Blocks together. A frozen page opened as the
// Playground's draft (its blank page id, which it never fetches), so no live content
// is read; its clip is a file in the repo, which the dev server serves.
const { test, expect } = require('@playwright/test');
const { pickTab } = require('./helpers/notebook');
const fs = require('fs');
const path = require('path');

const PAGE = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'notebook-moves-page.json'), 'utf8'));

async function seed(page, notebook = true, desc = PAGE) {
    await page.addInitScript(({ p, notebook }) => {
        if (sessionStorage.getItem('nb-seeded')) return;
        sessionStorage.setItem('nb-seeded', '1');
        if (notebook) localStorage.removeItem('dsl_legacy_editor');
        localStorage.setItem('dsl_playground', JSON.stringify({
            timestamp: Date.now(), charId: 'playground', pageType: 'character', tabId: 'overview',
            desc_data: p.desc_data, frame_data: p.frame_data,
        }));
    }, { p: desc, notebook });
}

async function openNotebook(page, desc = PAGE) {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await seed(page, true, desc);
    await page.goto('/edit.html?playground', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('body.notebook-on .nb-cell[data-nb-section]');
    return errors;
}

// Through the tab buttons above the page.
async function showTab(page, label) {
    await pickTab(page, label);
}

async function showMoves(page) {
    await showTab(page, 'M1s');
    // A move's Blocks are cells once the reader's own drawing of them has run.
    await expect(page.locator('#tab-m1s .nb-cell[data-nb-section="move-jab"]')).toHaveCount(2);
}

// In the middle of the pane: Playwright scrolls only as far as it must, which can
// leave the element under the notebook's sticky bar.
const centre = (locator) => locator.evaluate(el => el.scrollIntoView({ block: 'center' }));
const move = (page, tab, i) => page.locator(`.nb-move[data-nb-tab="${tab}"][data-nb-index="${i}"]`);
const openMove = (page) => page.locator('.nb-move.nb-open');
const done = (page) => page.locator('.nb-cell.nb-open > .nb-tools [data-nb-tool="done"]').click();
const frameData = (page) => page.evaluate(() => JSON.stringify(window.currentEditorFrameData));
const pageState = (page) => page.evaluate(() => JSON.stringify([window.currentEditorDescData, window.currentEditorFrameData]));

// Every control in the open cell under 24px either way, the drawn phases aside: the
// step buttons stand in for them.
const smallControls = (page) => page.evaluate(() => Array.from(document.querySelectorAll(
    '.nb-cell.nb-open :is(button, select, input, textarea, [role="combobox"])'))
    .filter(el => el.checkVisibility() && !el.closest('.phase-section'))
    .map(el => ({ el: el.className || el.tagName, r: el.getBoundingClientRect() }))
    .filter(({ r }) => r.width < 24 || r.height < 24)
    .map(({ el, r }) => `${el} ${Math.round(r.width)}x${Math.round(r.height)}`));

async function confirmDelete(page) {
    await page.locator('#editor-modal-confirm').click();
}

// --- Drawing ---

test('a move tab draws as the reader\'s, each Skill Card a cell and its Blocks cells of their own', async ({ page }) => {
    const errors = await openNotebook(page);
    await showMoves(page);
    await expect(page.locator('.nb-move[data-nb-tab="m1s"]')).toHaveCount(3);
    // Still cells once the reader's own drawing of a move's Blocks, which comes later, has run.
    await page.evaluate(() => window.moveStrategiesDrawn);
    await expect(page.locator('#tab-m1s .nb-cell[data-nb-section="move-jab"]')).toHaveCount(2);
    await expect(page.locator('.nb-cell[data-nb-section="move-jab"][data-nb-index="0"]')).toHaveText('Jab into grab.');
    await expect(page.locator('#tab-m1s > .tab-contributors-footer .author-badge')).toHaveText(['Writer One']);

    // Each card against the reader's own drawing of the same move, the notebook's
    // marks and the Blocks put aside (the reader fills those in later).
    const same = await page.evaluate(async () => {
        const scratch = document.createElement('div');
        scratch.hidden = true;
        document.body.appendChild(scratch);
        const plain = (card) => {
            const copy = card.cloneNode(true);
            copy.querySelectorAll('[id^="strategy-"], .skill-media-wrapper').forEach(el => el.replaceChildren());
            copy.querySelectorAll('[id^="strategy-"]').forEach(el => el.removeAttribute('class'));
            // The headings' anchors come after the drawing, for the contents list.
            copy.querySelectorAll('[id^="sec-"]').forEach(el => el.removeAttribute('id'));
            [copy, ...copy.querySelectorAll('*')].forEach(el => Object.keys(el.dataset)
                .filter(k => k.startsWith('nb')).forEach(k => delete el.dataset[k]));
            return copy.outerHTML;
        };
        const fresh = window.currentEditorFrameData.m1s.map((m) => {
            let card = null;
            window.drawSkillCard(m, { pageId: 'playground', pageType: 'character', sectionType: 'm1s' }, (c) => {
                scratch.appendChild(c);
                card = c;
            });
            return card;
        });
        // The site's tab strips take their roles a moment after they are drawn.
        await new Promise(resolve => setTimeout(resolve, 300));
        const result = fresh.map((card, i) => plain(card) === plain(
            document.querySelector(`.nb-move[data-nb-tab="m1s"][data-nb-index="${i}"] > .skill-entry-card`)));
        scratch.remove();
        return result;
    });
    expect(same).toEqual([true, true, true]);
    expect(errors).toEqual([]);
});

// --- Opening a move ---

test('an edit shows in the open Skill Card at once, with no Sync, and every other card, Block and the clip stay the same elements', async ({ page }) => {
    const errors = await openNotebook(page);
    await showMoves(page);
    await page.evaluate(() => {
        window.syncsSeen = 0;
        const sync = window.triggerManualSync;
        window.triggerManualSync = (...args) => { window.syncsSeen++; return sync(...args); };
        document.querySelectorAll('#tab-m1s *').forEach(el => { el.kept = true; });
    });
    await move(page, 'm1s', 0).locator('.skill-stats-box').click();
    await expect(openMove(page)).toHaveAttribute('data-nb-index', '0');
    await openMove(page).locator('.skill-media-img').evaluate(el => { window.clipSeen = el; });

    await openMove(page).locator('[data-nb-stat="0"][data-nb-part="value"]').fill('5');
    await expect(openMove(page).locator('[data-nb-stat="0"][data-nb-part="value"]')).toHaveValue('5');
    await openMove(page).locator('[data-nb-stat="1"][data-nb-part="label"]').fill('Start');
    await expect(openMove(page).locator('[data-nb-stat="1"][data-nb-part="label"]')).toHaveValue('Start');

    const kept = await page.evaluate(() => {
        const others = Array.from(document.querySelectorAll('#tab-m1s *'))
            .filter(el => !el.closest('.nb-open') || el.closest('[id="strategy-jab"]'));
        return {
            others: others.length > 40 && others.every(el => el.kept && el.isConnected),
            blocks: document.querySelectorAll('.nb-open [id="strategy-jab"] .nb-cell').length,
            clip: document.querySelector('.nb-move.nb-open .skill-media-img') === window.clipSeen && window.clipSeen.isConnected,
            syncs: window.syncsSeen,
            stats: window.currentEditorFrameData.m1s[0].stats.map(s => `${s.label}=${s.value}`),
        };
    });
    expect(kept).toEqual({ others: true, blocks: 2, clip: true, syncs: 0, stats: ['Damage=5', 'Start=6f'] });

    // With the Frame Track's fields open and a phase picked, no control on the card or
    // in them is under 24px but the phases.
    await openMove(page).locator('[data-nb-phase="0"]').first().click();
    await expect(openMove(page).locator('.frame-step-count')).toBeVisible();
    expect(await smallControls(page)).toEqual([]);
    expect(errors).toEqual([]);
});

test('a clip playing its copy stays the same element through an edit, as one playing the file does', async ({ page }) => {
    // The jab's clip a wiki-media file the list says has a copy (page_render.js), so the
    // element plays the copy's address while the drawing names the file's.
    const file = 'https://example.supabase.co/storage/v1/object/public/wiki-media/Nb%20Jab.webm';
    const desc = JSON.parse(JSON.stringify(PAGE));
    desc.frame_data.m1s[0].media.src = file;
    const clip = fs.readFileSync(path.join(__dirname, '..', 'medias', 'videos', 'example-video5.webm'));
    await page.route('**/data/video-stills.json*', route => route.fulfill({ status: 200, contentType: 'application/json',
        body: JSON.stringify({ 'Nb Jab.webm': { still: `medias/stills/${'a'.repeat(16)}.webp`, w: 1280, h: 720, etag: '"n1"', copied: '"n1"' } }) }));
    await page.route('https://media.dogslamloop.com/**', route => route.fulfill({ status: 200, contentType: 'video/webm', body: clip }));
    await page.route('**/storage/v1/object/public/wiki-media/**', route => route.abort());
    const errors = await openNotebook(page, desc);
    await showMoves(page);
    await move(page, 'm1s', 0).locator('.skill-stats-box').click();
    const playing = openMove(page).locator('.skill-media-img');
    await expect(playing).toHaveAttribute('src', 'https://media.dogslamloop.com/Nb%20Jab.webm?v=n1');
    await playing.evaluate(el => { window.clipSeen = el; });

    await openMove(page).locator('[data-nb-stat="0"][data-nb-part="value"]').fill('5');
    await expect(openMove(page).locator('[data-nb-stat="0"][data-nb-part="value"]')).toHaveValue('5');
    // Closing the move draws its card again, the clip moved into the new drawing.
    await done(page);
    await expect(openMove(page)).toHaveCount(0);
    expect(await page.evaluate(() => document.querySelector('.nb-move[data-nb-tab="m1s"][data-nb-index="0"] .skill-media-img') === window.clipSeen
        && window.clipSeen.isConnected), 'the clip started again from a new element').toBe(true);
    expect(errors).toEqual([]);
});

// Jab with a Strategy long enough that fields after it would open screens away.
const LONG_STRATEGY = JSON.parse(JSON.stringify(PAGE));
LONG_STRATEGY.desc_data.moveStrategies.jab = Array.from({ length: 12 }, (_, i) => ({
    type: 'paragraph', content: `Strategy line ${i + 1}, long enough to take a line of its own on the card.`, align: 'left',
}));

// Where the open move's fields are: in its card, how far under its body, whether
// above its Blocks and as wide as the card, and the card's rows in order.
const fieldsPlace = (page) => openMove(page).evaluate(cell => {
    const card = cell.querySelector(':scope > .skill-entry-card');
    const fields = cell.querySelector('.nb-move-fields');
    const body = card.querySelector(':scope > .skill-entry-body').getBoundingClientRect();
    const strategy = card.querySelector('[id="strategy-jab"]');
    const f = fields.getBoundingClientRect();
    return {
        rows: Array.from(card.children).map(el => (el === strategy ? 'blocks' : el.className.split(' ')[0])),
        gap: Math.round(f.top - body.bottom),
        aboveBlocks: f.bottom <= strategy.getBoundingClientRect().top + 0.5,
        wide: Math.abs(f.width - card.clientWidth) <= 1,
        blocksTall: Math.round(strategy.getBoundingClientRect().height),
    };
});

test('an open move\'s fields are under its media and Frame Track, above a long Strategy, and keep the focus as the card is drawn again', async ({ page }) => {
    const errors = await openNotebook(page, LONG_STRATEGY);
    await showTab(page, 'M1s');
    await expect(page.locator('#tab-m1s .nb-cell[data-nb-section="move-jab"]')).toHaveCount(12);
    await move(page, 'm1s', 0).locator('[data-nb-phase="1"]').first().click();
    const opened = await fieldsPlace(page);
    expect(opened.blocksTall, 'the Strategy really is long').toBeGreaterThan(400);
    expect(opened).toMatchObject({ rows: ['skill-entry-header', 'skill-entry-body', 'nb-move-fields', 'blocks'], aboveBlocks: true, wide: true });
    expect(opened.gap).toBeGreaterThanOrEqual(0);
    expect(opened.gap).toBeLessThanOrEqual(2);
    // A click on the form's own text is the form's, not a click on the card.
    await openMove(page).locator('.nb-move-fields .frame-step').evaluate(el => { window.formSeen = el; });
    await openMove(page).locator('.nb-move-fields .frame-step-count').click();
    expect(await page.evaluate(() => window.formSeen.isConnected)).toBe(true);

    // Each key typed draws the card again; the field keeps the focus and the keys.
    const label = openMove(page).locator('#daw-variant-label');
    await label.click();
    await page.keyboard.press('End');
    await page.keyboard.type(' Quick');
    await expect(label).toBeFocused();
    await expect(label).toHaveValue('Standard Quick');
    await expect(openMove(page).locator('.skill-tab-bar > [data-nb-path]').first()).toHaveText('Standard Quick');
    expect((await fieldsPlace(page)).rows).toEqual(['skill-entry-header', 'skill-entry-body', 'nb-move-fields', 'blocks']);

    // With no frame data the Strategy is drawn in the Frame Track's place, and the
    // fields stay under the body; ticked off again, the Strategy closes the card.
    const noFrames = openMove(page).locator('.nb-move-fields #move-no-frame-data');
    await noFrames.check();
    await expect(openMove(page).locator('.skill-right-col [id="strategy-jab"]')).toHaveCount(1);
    expect((await fieldsPlace(page)).rows).toEqual(['skill-entry-header', 'skill-entry-body', 'nb-move-fields']);
    await noFrames.uncheck();
    expect((await fieldsPlace(page)).rows).toEqual(['skill-entry-header', 'skill-entry-body', 'nb-move-fields', 'blocks']);
    await expect(openMove(page).locator('[id="strategy-jab"] .nb-cell')).toHaveCount(12);
    await done(page);
    await expect(page.locator('.nb-move-fields')).toHaveCount(0);
    expect(errors).toEqual([]);
});

test('a typed media address is measured, and the draft keeps its size', async ({ page }) => {
    await openNotebook(page);
    await showMoves(page);
    await move(page, 'm1s', 1).locator('.skill-stats-box').click();
    await openMove(page).locator('.nb-move-media-open').click();
    await openMove(page).locator('.nb-move-media-address').fill('/medias/portraits/black_death.webp');
    await expect(openMove(page).locator('.skill-media-img')).toHaveAttribute('src', '/medias/portraits/black_death.webp');
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('dsl_playground')).frame_data.m1s[1].media.width)).toBeGreaterThan(0);
});

test('the Frame Track opens its own fields on the phase clicked, and the steps move along the track', async ({ page }) => {
    await openNotebook(page);
    await showMoves(page);
    const jab = move(page, 'm1s', 0);
    // The one-frame Hit.
    await jab.locator('[data-nb-phase="1"]').first().click();
    const fields = openMove(page);
    await expect(fields.locator('[data-frame-part="frames"]')).toHaveAttribute('aria-expanded', 'true');
    // The Frame Track's fields are the form's only part; the rest is on the card.
    await expect(fields.locator('[data-frame-part]')).toHaveCount(1);
    // No timeline of the form's own: the card's is the one.
    await expect(fields.locator('.daw-track, .daw-phase-block')).toHaveCount(0);
    await expect(fields.locator('.frame-step-count')).toHaveText('Phase 2 of 3');
    await expect(fields.locator('#insp-label')).toHaveValue('Hit');
    await expect(fields.locator('.nb-phase-picked')).toHaveAttribute('data-nb-phase', '1');
    expect(await fields.locator('.nb-phase-picked').evaluate(el => getComputedStyle(el).outlineStyle)).toBe('solid');

    await fields.locator('[data-frame-step="1"]').click();
    await expect(fields.locator('.frame-step-count')).toHaveText('Phase 3 of 3');
    await expect(fields.locator('.nb-phase-picked')).toHaveAttribute('data-nb-phase', '2');
    await expect(fields.locator('[data-frame-step="1"]')).toBeDisabled();
    await expect(fields.locator('[data-frame-step="-1"]')).toBeFocused();
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await expect(fields.locator('.frame-step-count')).toHaveText('Phase 1 of 3');
    await expect(fields.locator('#insp-label')).toHaveValue('Windup');
    await expect(fields.locator('[data-frame-step="1"]')).toBeFocused();

    // The track past its last phase is empty: a tap there picks the nearest phase.
    const trackBar = fields.locator('.skill-right-col .frame-bar-container[data-nb-bar="0"]').first();
    await centre(trackBar);
    const track = await trackBar.boundingBox();
    await page.mouse.click(track.x + track.width - 6, track.y + track.height / 2);
    await expect(fields.locator('.frame-step-count')).toHaveText('Phase 3 of 3');

    // A change to the phase shows in the card at once.
    await fields.locator('#insp-duration').fill('30');
    await fields.locator('#insp-duration').press('Tab');
    await expect(fields.locator('.nb-phase-picked')).toHaveAttribute('style', /width: 75%/);

    // The card's own Micro Variant tab: the form follows it.
    await fields.locator('.skill-tab-bar > [data-nb-path]', { hasText: 'Held' }).click();
    await expect(fields.locator('#daw-variant-label')).toHaveValue('Held');
    await expect(fields.locator('.skill-right-col [data-nb-leaf]:not(.hidden) .frame-bar-container[data-nb-bar="0"] > *')).toHaveCount(2);
    // A change on Held draws the card again, still on Held.
    await fields.locator('.skill-right-col [data-nb-leaf]:not(.hidden) [data-nb-phase="0"]').click();
    await fields.locator('#insp-duration').fill('24');
    await fields.locator('#insp-duration').press('Tab');
    await expect(fields.locator('.skill-tab-bar > .active')).toHaveText('Held');
    await expect(fields.locator('.nb-phase-picked')).toHaveAttribute('style', /width: 40%/);

    // Folded, the part is a tap away.
    await fields.locator('[data-frame-part="frames"]').click();
    await expect(fields.locator('.frame-step-count')).toHaveCount(0);
    await fields.locator('[data-frame-part="frames"]').click();
    await expect(fields.locator('.frame-step-count')).toBeVisible();
    await done(page);
    await expect(openMove(page)).toHaveCount(0);

    // A click on a stat opens the move on that stat, with the Frame Track's fields folded.
    await jab.locator('.skill-stats-box .stat-label').first().click();
    await expect(openMove(page).locator('[data-nb-stat="0"][data-nb-part="label"]')).toBeFocused();
    await expect(openMove(page).locator('[data-frame-part="frames"]')).toHaveAttribute('aria-expanded', 'false');
    await done(page);

    // From the keyboard: a phase is a Tab stop (its tooltip's), and Enter picks it.
    // The card still shows Held, the Micro Variant last edited.
    await jab.locator('[data-nb-leaf]:not(.hidden) [data-nb-phase="1"]').focus();
    await page.keyboard.press('Enter');
    await expect(openMove(page).locator('.frame-step-count')).toHaveText('Phase 2 of 2');
    await expect(openMove(page).locator('#insp-label')).toHaveValue('Release');
    // The step that took the focus may show its own hint, which the first Escape
    // closes, as it does anywhere on the site.
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(openMove(page)).toHaveCount(0);
});

test('opening and closing every move without an edit changes nothing', async ({ page }) => {
    await openNotebook(page);
    const before = await pageState(page);
    for (const [label, tab] of [['M1s', 'm1s'], ['Innate', 'specials']]) {
        await showTab(page, label);
        await expect(page.locator(`.nb-move[data-nb-tab="${tab}"]`).first()).toBeVisible();
        const count = await page.locator(`.nb-move[data-nb-tab="${tab}"]`).count();
        for (let i = 0; i < count; i++) {
            await move(page, tab, i).locator('.skill-title').click();
            await expect(openMove(page)).toHaveCount(1);
            await done(page);
            await expect(openMove(page)).toHaveCount(0);
            const phase = move(page, tab, i).locator('[data-nb-phase]').first();
            if (await phase.count()) {
                await phase.click();
                await expect(openMove(page).locator('.frame-step-count')).toBeVisible();
                await page.keyboard.press('Escape');
                await expect(openMove(page)).toHaveCount(0);
            }
            expect(await pageState(page), `${tab} ${i}`).toBe(before);
        }
    }
    await expect(page.locator('#btn-undo')).toBeDisabled();
});

// --- The open move's card ---

// The type a piece of the card's header is drawn in.
const typeOf = (locator) => locator.evaluate(el => {
    const cs = getComputedStyle(el);
    return `${cs.fontFamily} ${cs.fontSize} ${cs.fontWeight} ${cs.fontStyle} ${cs.letterSpacing} ${cs.textTransform}`;
});

// The middle of a word in a move's metadata line, as the reader draws it.
const wordInLine = (cell, word) => cell.locator('.skill-subtitle').evaluate((line, word) => {
    const text = line.firstChild;
    const range = document.createRange();
    range.setStart(text, text.data.indexOf(word));
    range.setEnd(text, text.data.indexOf(word) + word.length);
    const r = range.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}, word);

test('a move\'s name and metadata are typed over on its card in the card\'s type, the one clicked first, and typing draws nothing again', async ({ page }) => {
    const errors = await openNotebook(page);
    await showMoves(page);
    const jab = move(page, 'm1s', 0);
    await centre(jab);
    const nameType = await typeOf(jab.locator('.skill-title'));
    const lineType = await typeOf(jab.locator('.skill-subtitle'));
    const melee = await wordInLine(jab, 'Melee');
    await page.mouse.click(melee.x, melee.y);
    const card = openMove(page);
    const damage = card.locator('[data-nb-meta="damageType"]');
    await expect(damage).toBeFocused();

    const name = card.locator('.nb-move-name');
    await expect(name).toHaveValue('Jab');
    expect(await typeOf(name)).toBe(nameType);
    const metas = card.locator('.nb-move-meta');
    expect(await metas.evaluateAll(els => els.map(el => `${el.getAttribute('aria-label')}=${el.value}`)))
        .toEqual(['Input=M1', 'Skill Type=Basic Attack', 'Damage Type=Melee', 'Variant=Standard']);
    for (const meta of await metas.all()) expect(await typeOf(meta)).toBe(lineType);
    // The form under the card no longer has them, nor the accolade grid.
    await expect(card.locator('.nb-move-fields :is(.meta-inp[data-field="name"], .meta-inp[data-field="input"], .accolade-picker)')).toHaveCount(0);
    // Each field in the line is as wide as its text, and none cuts it off.
    expect(await metas.evaluateAll(els => els.filter(el => el.scrollWidth > el.clientWidth || el.offsetWidth > 120).map(el => el.value))).toEqual([]);

    // Typed key by key: the field keeps the focus, and the card is not drawn again.
    await card.locator('.skill-entry-header').evaluate(el => { window.headerSeen = el; });
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('Ranged');
    await expect(damage).toBeFocused();
    await expect(damage).toHaveValue('Ranged');
    expect(await page.evaluate(() => window.headerSeen.isConnected)).toBe(true);
    await name.click();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.type(' Prime');
    await expect(name).toHaveValue('Jab Prime');
    await card.locator('[data-nb-meta="variant"]').fill('');
    await done(page);

    await expect(jab.locator('.skill-title')).toHaveText('Jab Prime');
    await expect(jab.locator('.skill-subtitle')).toHaveText('Input: M1 | Skill Type: Basic Attack | Damage Type: Ranged |');
    await expect(jab.locator('.nb-move-field')).toHaveCount(0);
    const named = () => page.evaluate(() => ['name', 'damageType', 'variant'].map(key => window.currentEditorFrameData.m1s[0][key]));
    expect(await named()).toEqual(['Jab Prime', 'Ranged', '']);
    // Each change is a step of Undo, the last first.
    await page.locator('#btn-undo').click();
    expect(await named()).toEqual(['Jab Prime', 'Ranged', 'Standard']);
    await page.locator('#btn-redo').click();
    expect(await named()).toEqual(['Jab Prime', 'Ranged', '']);

    // A click on the name opens the move on the name.
    await jab.locator('.skill-title').click();
    await expect(openMove(page).locator('.nb-move-name')).toBeFocused();
    expect(errors).toEqual([]);
});

test('each accolade has a "-", and + Accolade lists the ones the move lacks; a pick or a "-" leaves the focus on + Accolade', async ({ page }) => {
    const errors = await openNotebook(page);
    await showMoves(page);
    await move(page, 'm1s', 0).locator('.skill-title').click();
    const card = openMove(page);
    const add = card.locator('.nb-accolade-add');
    const menu = card.locator('.nb-accolade-menu');
    const badges = () => card.locator('.skill-accolade').evaluateAll(els => els.map(el => el.dataset.accolade));
    const all = await page.evaluate(() => window.ACCOLADES.map(a => a.id));
    await expect(menu).toBeHidden();
    expect(await badges()).toEqual([]);

    await add.click();
    await expect(menu).toBeVisible();
    // A click leaves the focus on +, so no description pops up over the badges.
    await expect(add).toBeFocused();
    expect(await menu.locator('.nb-accolade-pick').evaluateAll(els => els.map(el => el.dataset.accolade))).toEqual(all);
    await expect(menu.locator('.nb-accolade-pick > .px-icon:first-child')).toHaveCount(all.length);
    // A click elsewhere puts the list away.
    await card.locator('.nb-move-name').click();
    await expect(menu).toBeHidden();
    await add.click();
    await menu.locator('[data-accolade="safe-on-block"]').click();
    await expect(menu).toBeHidden();
    await expect(add).toBeFocused();
    expect(await badges()).toEqual(['safe-on-block']);

    // The list holds only what the move lacks; a pick of an opposite takes its place.
    await add.click();
    expect(await menu.locator('.nb-accolade-pick').evaluateAll(els => els.map(el => el.dataset.accolade)))
        .toEqual(all.filter(id => id !== 'safe-on-block'));
    await menu.locator('[data-accolade="punishable-on-block"]').click();
    await add.click();
    await menu.locator('[data-accolade="blockbreak"]').click();
    expect(await badges()).toEqual(['blockbreak', 'punishable-on-block']);

    // From the keyboard the list takes the focus, showing the first one's description.
    // Escape closes that, as anywhere on the site, then puts the list away alone.
    await add.focus();
    await page.keyboard.press('Enter');
    await expect(menu.locator('.nb-accolade-pick').first()).toBeFocused();
    await expect(page.locator('#wiki-frame-tooltip')).toContainText('This move ignores block');
    await page.keyboard.press('Escape');
    await expect(page.locator('#wiki-frame-tooltip')).toBeHidden();
    await expect(menu).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(add).toBeFocused();
    await expect(card).toHaveCount(1);

    await card.locator('.skill-accolade[data-accolade="blockbreak"] .nb-accolade-del').click();
    await expect(add).toBeFocused();
    expect(await badges()).toEqual(['punishable-on-block']);
    await card.locator('.skill-accolade .nb-accolade-del').click();
    expect(await badges()).toEqual([]);
    await done(page);
    expect('accolades' in await page.evaluate(() => window.currentEditorFrameData.m1s[0])).toBe(false);
    await expect(move(page, 'm1s', 0).locator('.skill-accolades')).toHaveCount(0);
    expect(errors).toEqual([]);
});

test('the name, metadata and accolades typed on the card are the data today\'s editor gives', async ({ browser }) => {
    const old = await browser.newPage();
    await seed(old, false);
    await old.goto('/edit.html?playground', { waitUntil: 'domcontentloaded' });
    await old.locator('#edit-nav-m1s').click();
    await old.locator('#move-nav-jab').click();
    const form = old.locator('#daw-editor-target');
    await form.locator('.meta-inp[data-field="name"]').fill('Jab Prime');
    await form.locator('.meta-inp[data-field="damageType"]').fill('Ranged');
    await form.locator('.meta-inp[data-field="variant"]').fill('');
    for (const id of ['safe-on-block', 'punishable-on-block', 'blockbreak']) await form.locator(`.accolade-chip[data-accolade="${id}"]`).click();
    await old.evaluate(() => window.triggerManualSync());
    const expected = await frameData(old);
    await old.close();

    const page = await browser.newPage();
    await openNotebook(page);
    await showMoves(page);
    await move(page, 'm1s', 0).locator('.skill-title').click();
    const card = openMove(page);
    await card.locator('.nb-move-name').fill('Jab Prime');
    await card.locator('[data-nb-meta="damageType"]').fill('Ranged');
    await card.locator('[data-nb-meta="variant"]').fill('');
    for (const id of ['safe-on-block', 'punishable-on-block', 'blockbreak']) {
        await card.locator('.nb-accolade-add').click();
        await card.locator(`.nb-accolade-pick[data-accolade="${id}"]`).click();
    }
    await done(page);
    expect(JSON.parse(expected).m1s[0].accolades, 'today\'s editor did them all').toEqual(['blockbreak', 'punishable-on-block']);
    expect(await frameData(page)).toBe(expected);
    await page.close();
});

const pickFromLibrary = (page, url) => page.evaluate((url) => {
    window.openMediaLibraryPicker = (onPick) => onPick(url, { name: url.split('/').pop() });
}, url);

test('a move\'s stats are typed over on its card in their type, with Highlight, "-" and + Stat, each name and value one height', async ({ page }) => {
    const errors = await openNotebook(page);
    await showMoves(page);
    const jab = move(page, 'm1s', 0);
    await centre(jab.locator('.skill-stats-box'));
    const types = { label: await typeOf(jab.locator('.stat-label').first()), value: await typeOf(jab.locator('.stat-value').first()) };
    const colourOf = (locator) => locator.evaluate(el => getComputedStyle(el).color);
    const plain = await colourOf(jab.locator('.stat-value').first());
    const red = await colourOf(jab.locator('.stat-value').nth(1));
    expect(red, 'Startup is highlighted on the page').not.toBe(plain);

    await jab.locator('.stat-value').first().click();
    const card = openMove(page);
    const field = (i, part) => card.locator(`[data-nb-stat="${i}"][data-nb-part="${part}"]`);
    await expect(field(0, 'value')).toBeFocused();
    expect(await typeOf(field(0, 'label'))).toBe(types.label);
    expect(await typeOf(field(0, 'value'))).toBe(types.value);
    expect([await colourOf(field(0, 'value')), await colourOf(field(1, 'value'))]).toEqual([plain, red]);
    // A name and its value start and end together, also when the value wraps.
    const meet = () => card.locator('.stat-row:not(.stat-row-empty)').evaluateAll(rows => rows.map(row => {
        const [a, b] = Array.from(row.querySelectorAll('.nb-move-field')).map(el => el.getBoundingClientRect());
        return Math.abs(a.top - b.top) < 0.5 && Math.abs(a.height - b.height) < 0.5;
    }));
    expect(await meet()).toEqual([true, true]);
    await field(0, 'value').fill('3 on hit, 5 on a counter hit, and more against a wall');
    expect(await field(0, 'value').evaluate(el => el.offsetHeight)).toBeGreaterThan(await field(1, 'value').evaluate(el => el.offsetHeight));
    expect(await meet()).toEqual([true, true]);
    // Opened again with the long value, its fields are sized from the start.
    await done(page);
    await jab.locator('.skill-title').click();
    expect(await meet()).toEqual([true, true]);
    expect(await card.locator('.stat-row .nb-move-field').evaluateAll(els => els.filter(el => el.scrollHeight > el.clientHeight + 1).map(el => el.value))).toEqual([]);
    await field(0, 'value').fill('5');
    expect(await meet()).toEqual([true, true]);

    // Highlight draws the value in red, and the toggle keeps the focus.
    const mark = card.locator('.nb-move-stat-mark[data-nb-stat="0"]');
    await expect(mark).toHaveAttribute('aria-pressed', 'false');
    await mark.click();
    await expect(mark).toHaveAttribute('aria-pressed', 'true');
    await expect(mark).toBeFocused();
    expect(await colourOf(field(0, 'value'))).toBe(red);

    await card.locator('.nb-move-stat-del[data-nb-stat="1"]').click();
    await confirmDelete(page);
    await expect(card.locator('.stat-row:not(.stat-row-empty)')).toHaveCount(1);
    await expect(card.locator('.nb-move-stat-add')).toBeFocused();
    // A new stat's name is picked, so what is typed replaces it.
    await card.locator('.nb-move-stat-add').click();
    await expect(field(1, 'label')).toBeFocused();
    await page.keyboard.type('Range');
    await expect(field(1, 'label')).toHaveValue('Range');
    await done(page);
    expect(await page.evaluate(() => window.currentEditorFrameData.m1s[0].stats))
        .toEqual([{ label: 'Damage', value: '5', isHighlighted: true }, { label: 'Range', value: 'Value' }]);
    await expect(jab.locator('.stat-row')).toHaveCount(2);
    await expect(jab.locator('.nb-move-field')).toHaveCount(0);
    expect(errors).toEqual([]);
});

test('a click on a move\'s media opens its panel, and its address, alt text, Media Library and box shape change the card in place', async ({ page }) => {
    const errors = await openNotebook(page);
    await showMoves(page);
    const jab = move(page, 'm1s', 0);
    await jab.locator('.skill-title').click();
    const card = openMove(page);
    const panel = card.locator('.nb-move-media-panel');
    // The clip's own button opens it in the player, and not the panel, even for a
    // moment.
    await panel.evaluate(el => el.addEventListener('focusin', () => { window.panelFocused = true; }));
    await card.locator('.skill-media-wrapper .wiki-clip-open').click();
    await expect(page.locator('#wiki-video-modal')).toBeVisible();
    await expect(panel).toBeHidden();
    await page.locator('#wiki-video-modal [data-dialog-close]').click();
    await expect(page.locator('#wiki-video-modal')).toBeHidden();
    expect(await page.evaluate(() => window.panelFocused || false)).toBe(false);
    await done(page);

    // A click on the media, on a shut card, opens the move on the panel. A click at a
    // point scrolls nothing, and the page's tab buttons put the media below the window.
    await centre(jab.locator('.skill-media-wrapper'));
    const box = await jab.locator('.skill-media-wrapper').boundingBox();
    await page.mouse.click(box.x + 30, box.y + box.height / 2);
    await expect(panel).toBeVisible();
    const address = panel.locator('.nb-move-media-address');
    await expect(address).toBeFocused();
    await expect(address).toHaveValue('/medias/videos/example-video5.webm');

    // Typed, the box shows it at once; nothing else is drawn again, and the panel
    // keeps the focus.
    await card.locator('.skill-entry-body').evaluate(el => { window.bodySeen = el; });
    await address.fill('/medias/portraits/black_death.webp');
    // At once, not after the address is measured.
    expect(await card.locator('.skill-media-wrapper .skill-media-img').evaluate(el => el.getAttribute('src'))).toBe('/medias/portraits/black_death.webp');
    await expect(address).toBeFocused();
    expect(await page.evaluate(() => window.bodySeen.isConnected)).toBe(true);
    await panel.locator('.nb-move-media-alt').fill('Black Death');
    await expect(card.locator('.skill-media-img')).toHaveAttribute('alt', 'Black Death');
    await panel.locator('[data-nb-shape="square"]').click();
    await expect(card.locator('.skill-media-wrapper')).toHaveClass(/is-square/);
    expect(await panel.locator('[data-nb-shape]').evaluateAll(els => els.map(el => `${el.dataset.nbShape}=${el.getAttribute('aria-pressed')}`)))
        .toEqual(['auto=false', 'wide=false', 'square=true', 'tall=false']);
    await pickFromLibrary(page, '/medias/portraits/vessel.webp');
    await panel.locator('.nb-move-media-pick').click();
    await expect(address).toHaveValue('/medias/portraits/vessel.webp');
    await expect(card.locator('.skill-media-img')).toHaveAttribute('src', '/medias/portraits/vessel.webp');

    // Escape puts the panel away and leaves the move open.
    await address.focus();
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    await expect(card.locator('.nb-move-media-open')).toBeFocused();
    await expect(card).toHaveCount(1);
    await done(page);
    const media = await page.evaluate(() => window.currentEditorFrameData.m1s[0].media);
    expect([media.src, media.alt, media.framing]).toEqual(['/medias/portraits/vessel.webp', 'Black Death', 'square']);
    await expect(jab.locator('.skill-media-wrapper')).toHaveClass(/is-square/);
    expect(errors).toEqual([]);
});

test('the stats, media and No frame data edited on the card are the data today\'s editor gives', async ({ browser }) => {
    test.setTimeout(60000);
    const sized = (page) => expect.poll(() => page.evaluate(() => window.currentEditorFrameData.m1s[0].media.width), { timeout: 15000 }).toBeGreaterThan(0);
    const old = await browser.newPage();
    await seed(old, false);
    await old.goto('/edit.html?playground', { waitUntil: 'domcontentloaded' });
    await old.locator('#edit-nav-m1s').click();
    await old.locator('#move-nav-jab').click();
    const form = old.locator('#daw-editor-target');
    await form.locator('.stat-inp[data-idx="0"][data-field="value"]').fill('5');
    await form.locator('.stat-highlight[data-idx="0"]').check();
    await form.locator('.btn-del-stat[data-idx="1"]').click();
    await confirmDelete(old);
    await form.locator('#btn-add-movestat').click();
    await form.locator('.stat-inp[data-idx="1"][data-field="label"]').fill('Range');
    await form.locator('.meta-inp[data-field="media.src"]').fill('/medias/portraits/black_death.webp');
    await form.locator('.meta-inp[data-field="media.alt"]').fill('Black Death');
    await form.locator('#move-media-framing').evaluate(el => { el.value = 'square'; el.dispatchEvent(new Event('change', { bubbles: true })); });
    await form.locator('#move-no-frame-data').check();
    await sized(old);
    await old.evaluate(() => window.triggerManualSync());
    const expected = await frameData(old);
    await old.close();

    const page = await browser.newPage();
    await openNotebook(page);
    await showMoves(page);
    await move(page, 'm1s', 0).locator('.skill-title').click();
    const card = openMove(page);
    await card.locator('[data-nb-stat="0"][data-nb-part="value"]').fill('5');
    await card.locator('.nb-move-stat-mark[data-nb-stat="0"]').click();
    await card.locator('.nb-move-stat-del[data-nb-stat="1"]').click();
    await confirmDelete(page);
    await card.locator('.nb-move-stat-add').click();
    await card.locator('[data-nb-stat="1"][data-nb-part="label"]').fill('Range');
    await card.locator('.nb-move-media-open').click();
    await card.locator('.nb-move-media-address').fill('/medias/portraits/black_death.webp');
    await card.locator('.nb-move-media-alt').fill('Black Death');
    await card.locator('[data-nb-shape="square"]').click();
    await card.locator('[data-frame-part="frames"]').click();
    await card.locator('.nb-move-fields #move-no-frame-data').check();
    await sized(page);
    await done(page);
    expect(JSON.parse(expected).m1s[0].noFrameData, 'today\'s editor did them all').toBe(true);
    expect(await frameData(page)).toBe(expected);
    await page.close();
});

// --- The tools on the open move ---

test('each action gives the same frame data as today\'s editor', async ({ browser }) => {
    test.setTimeout(90000);
    const old = await browser.newPage();
    await seed(old, false);
    await old.goto('/edit.html?playground', { waitUntil: 'domcontentloaded' });
    await old.locator('#edit-nav-m1s').click();
    await old.locator('#move-nav-jab').click();
    const form = old.locator('#daw-editor-target');
    await form.locator('.stat-inp[data-idx="0"][data-field="value"]').fill('5');
    await form.locator('.daw-phase-block').nth(1).click();
    await old.locator('#insp-duration').fill('3');
    await old.locator('#insp-duration').press('Tab');
    await form.locator('button[onclick="window.addDawPhase(0)"]').click();
    await old.locator('#move-nav-sweep').click();
    await old.locator('.daw-tab-move-btn[data-reorder-list="frame.m1s"][data-reorder-dir="-1"]').click();
    // Sweep has an entry for its Blocks, which goes with it.
    await old.locator('[data-move-remove="sweep"]').click();
    await confirmDelete(old);
    await old.locator('.sub-tabs-action', { hasText: '+ ADD MOVE' }).click();
    await old.locator('#new-move-name').fill('Dash');
    await old.locator('#btn-move-confirm').click();
    await old.evaluate(() => window.triggerManualSync());
    const expected = await frameData(old);
    const expectedBlocks = await old.evaluate(() => JSON.stringify(window.currentEditorDescData.moveStrategies));
    await old.close();

    const page = await browser.newPage();
    await openNotebook(page);
    await showMoves(page);
    await move(page, 'm1s', 0).locator('.skill-stats-box').click();
    await openMove(page).locator('[data-nb-stat="0"][data-nb-part="value"]').fill('5');
    await openMove(page).locator('[data-nb-phase="1"]').first().click();
    await openMove(page).locator('#insp-duration').fill('3');
    await openMove(page).locator('#insp-duration').press('Tab');
    await openMove(page).locator('button[onclick="window.addDawPhase(0)"]').click();
    await done(page);
    await move(page, 'm1s', 1).locator('.skill-title').click();
    await openMove(page).locator('[data-nb-tool="up"]').click();
    await done(page);
    await move(page, 'm1s', 0).locator('.skill-title').click();
    await openMove(page).locator('[data-nb-tool="delete"]').click();
    await confirmDelete(page);
    await expect(page.locator('.nb-move[data-nb-tab="m1s"]')).toHaveCount(2);
    // Kick is last; today's editor adds the new move at the end.
    await move(page, 'm1s', 1).locator('.skill-title').click();
    await openMove(page).locator('[data-nb-add-move]').click();
    await page.locator('#new-move-name').fill('Dash');
    await page.locator('#btn-move-confirm').click();
    await expect(openMove(page)).toHaveAttribute('data-nb-index', '2');
    await done(page);

    expect(JSON.parse(expected).m1s.map(m => m.id), 'the old editor did all six').toEqual(['jab', 'kick', 'dash']);
    expect(Object.keys(JSON.parse(expectedBlocks)), 'and took Sweep\'s Blocks with it').not.toContain('sweep');
    expect(await frameData(page)).toBe(expected);
    expect(await page.evaluate(() => JSON.stringify(window.currentEditorDescData.moveStrategies))).toBe(expectedBlocks);
    await page.close();
});

test('Drag moves a move where it is dropped', async ({ page }) => {
    // Tall enough for the three cards at once: a drag does not scroll the page.
    await page.setViewportSize({ width: 1280, height: 2600 });
    await openNotebook(page);
    await showMoves(page);
    await move(page, 'm1s', 2).locator('.skill-title').click();
    const handle = await openMove(page).locator('[data-nb-tool="drag"]').boundingBox();
    const target = await move(page, 'm1s', 0).boundingBox();
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
    await page.mouse.down();
    await page.mouse.move(target.x + 20, target.y + 10, { steps: 10 });
    await page.mouse.up();
    expect(await page.evaluate(() => window.currentEditorFrameData.m1s.map(m => m.id))).toEqual(['kick', 'jab', 'sweep']);
    await expect(openMove(page)).toHaveAttribute('data-nb-index', '0');
    await expect(move(page, 'm1s', 1).locator('.skill-title')).toHaveText('Jab');
});

test('an empty tab gets + Add Move, a new move\'s Frame Track starts in a Micro Variant, and Edit Move opens the move here', async ({ page }) => {
    const errors = await openNotebook(page);
    await showTab(page, 'Skills');
    await expect(page.locator('#tab-skills .empty-tab-msg')).toBeVisible();
    await page.locator('#tab-skills [data-nb-add-move]').click();
    await page.locator('#new-move-name').fill('Big Hit');
    await page.locator('#btn-move-confirm').click();
    await expect(openMove(page)).toHaveAttribute('data-nb-tab', 'skills');
    await expect(openMove(page).locator('.nb-move-name')).toHaveValue('Big Hit');
    expect(await page.evaluate(() => window.currentEditorFrameData.skills.map(m => m.id))).toEqual(['big_hit']);

    await openMove(page).locator('[data-frame-part="frames"]').click();
    await expect(openMove(page).locator('button[onclick^="window.addDawPhase"]')).toHaveCount(0);
    await openMove(page).locator('[data-daw-add-variant]').click();
    await openMove(page).locator('button[onclick="window.initDawLeaf()"]').click();
    await openMove(page).locator('button[onclick="window.addDawPhase(0)"]').click();
    await expect(openMove(page).locator('.skill-right-col .frame-bar-container > [data-nb-phase]')).toHaveCount(1);
    await done(page);

    const url = page.url();
    await showMoves(page);
    await move(page, 'm1s', 1).locator('.skill-edit-move-btn').click();
    await expect(openMove(page)).toHaveAttribute('data-nb-index', '1');
    expect(page.url()).toBe(url);
    expect(errors).toEqual([]);
});

// --- Undo, Redo and the draft ---

test('Undo and Redo give back the frame data and the Blocks exactly, mixed, and the draft keeps each change', async ({ page }) => {
    await openNotebook(page);
    await showMoves(page);
    const states = [await pageState(page)];
    await move(page, 'm1s', 0).locator('.skill-stats-box').click();
    await openMove(page).locator('[data-nb-stat="0"][data-nb-part="value"]').fill('9');
    states.push(await pageState(page));
    await done(page);
    await page.locator('.nb-cell[data-nb-section="move-jab"][data-nb-index="0"]').click();
    await page.locator('.nb-cell.nb-open textarea').first().fill('Jab, then grab.');
    await done(page);
    states.push(await pageState(page));
    await move(page, 'm1s', 1).locator('.skill-title').click();
    await openMove(page).locator('[data-nb-tool="up"]').click();
    states.push(await pageState(page));
    const draft = await page.evaluate(() => JSON.parse(localStorage.getItem('dsl_playground')));
    expect(JSON.stringify([draft.desc_data, draft.frame_data])).toBe(states[3]);

    for (let i = states.length - 2; i >= 0; i--) {
        await page.locator('#btn-undo').click();
        await expect.poll(() => pageState(page)).toBe(states[i]);
    }
    await expect(page.locator('#btn-undo')).toBeDisabled();
    for (let i = 1; i < states.length; i++) {
        await page.locator('#btn-redo').click();
        await expect.poll(() => pageState(page)).toBe(states[i]);
    }
    // The page shows it too.
    await expect(move(page, 'm1s', 0).locator('.skill-title')).toHaveText('Sweep');
    await expect(move(page, 'm1s', 1).locator('.stat-value').first()).toHaveText('9');
    await expect(page.locator('.nb-cell[data-nb-section="move-jab"][data-nb-index="0"]')).toHaveText('Jab, then grab.');
});

// --- On a phone ---

test.describe('on a phone', () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

    test('a tap on a word of the wrapped metadata line opens the move on that word\'s field', async ({ page }) => {
        await openNotebook(page);
        await showMoves(page);
        const jab = move(page, 'm1s', 0);
        const line = jab.locator('.skill-subtitle');
        await centre(line);
        const lines = await line.evaluate(el => el.getClientRects().length);
        expect(lines, 'the line wraps here').toBeGreaterThan(1);
        for (const [word, key] of [['Melee', 'damageType'], ['Basic', 'type'], ['M1', 'input']]) {
            const at = await wordInLine(jab, word);
            await page.touchscreen.tap(at.x, at.y);
            await expect(openMove(page).locator(`[data-nb-meta="${key}"]`), word).toBeFocused();
            await done(page);
            await centre(line);
        }
    });

    test('a move opens with a tap, no control is under 24px but the phases, nothing scrolls sideways, and a phase steps', async ({ page }) => {
        await openNotebook(page);
        await showMoves(page);
        await move(page, 'm1s', 0).locator('.skill-title').tap();
        await expect(openMove(page)).toHaveCount(1);
        await openMove(page).locator('[data-frame-part="frames"]').tap();
        const windup = openMove(page).locator('.skill-right-col [data-nb-phase="0"]').first();
        await centre(windup);
        await windup.tap();
        await expect(openMove(page).locator('.frame-step-count')).toHaveText('Phase 1 of 3');
        await openMove(page).locator('[data-frame-step="1"]').tap();
        await expect(openMove(page).locator('.frame-step-count')).toHaveText('Phase 2 of 3');

        // Every control on the card and in the Frame Track's fields is measured.
        expect(await smallControls(page)).toEqual([]);
        const wide = await page.evaluate(() => {
            const pane = document.querySelector('.live-preview-pane');
            return { page: document.documentElement.scrollWidth - window.innerWidth, pane: pane.scrollWidth - pane.clientWidth };
        });
        expect(wide).toEqual({ page: 0, pane: 0 });
        await openMove(page).locator('.nb-tools [data-nb-tool="done"]').tap();
        await expect(openMove(page)).toHaveCount(0);
    });
});
