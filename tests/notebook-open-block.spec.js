// The new editor's open Block: one box, with its tools, type, folder and Done in
// the first row, alignment, formatting and the Media Library in the second, the
// Block's own one-line fields next, and what it holds last, in the page's own type
// and a little smaller, growing with its text. Every Block type is opened from a
// frozen page made of their own templates, as the Playground's draft, so no live
// content is read.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const LONG = 'Locust Guy, the antithesis of a balanced design, is the simplest M1 Merchant that JJS has to offer in terms of everything: combo game, neutral engagement, strategy, techs, and more.';

// A system page whose one section holds one Block of every type the page offers,
// each from its own template, and the list of their types.
async function openEveryBlock(page, width = 1400) {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/edit.html?playground', { waitUntil: 'domcontentloaded' });
    const types = await page.evaluate((LONG) => {
        const offered = Object.entries(window.BLOCK_TYPES).filter(([, d]) => !d.onlyOn).map(([type]) => type);
        const blocks = offered.map(type => {
            const b = JSON.parse(JSON.stringify(window.BLOCK_TYPES[type].template));
            b.type = type;
            if (type === 'paragraph') b.content = [LONG, '', LONG, '', LONG, '', LONG, '', LONG];
            // Full width: a narrower Block opens at its own width, where the rows wrap.
            if ('width' in b) b.width = '100%';
            return b;
        });
        sessionStorage.setItem('nb-seeded', '1');
        localStorage.removeItem('dsl_legacy_editor');
        localStorage.setItem('dsl_playground', JSON.stringify({
            timestamp: Date.now(), charId: 'playground', pageType: 'system', tabId: 'overview', frame_data: {},
            desc_data: { tabs: [{ tabId: 'overview', tabLabel: 'Overview', sections: [{ sectionTitle: 'All', layout: 'full', blocks }] }] },
        }));
        return offered;
    }, LONG);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('body.notebook-on .nb-cell[data-nb-section]');
    return { errors, types };
}

const cell = (page, i) => page.locator(`.nb-cell[data-nb-section="sys-0-0"][data-nb-index="${i}"]`);
// What a person clicks: the Block drawn in the cell, or the cell where nothing is drawn.
async function openBlock(page, i) {
    const c = cell(page, i);
    await c.scrollIntoViewIfNeeded();
    const drawn = c.locator(':scope > :not(.nb-fold)').first();
    await ((await drawn.count()) ? drawn : c).click();
    await expect(c).toHaveClass(/nb-open/);
}

// The open Block as laid out: the controls' rows, where what it holds starts, and
// any box drawn inside it that is not a field or what it holds.
const layout = (page) => page.evaluate(() => {
    const open = document.querySelector('.nb-cell.nb-open');
    const shown = (el) => el && el.checkVisibility();
    const rect = (el) => el.getBoundingClientRect();
    const tops = (els) => els.filter(shown).map(el => Math.round(rect(el).top));
    const controls = [
        ...open.querySelectorAll(':scope > .nb-tools > *'),
        ...open.querySelectorAll('.block-type-row > .manga-select-wrapper, .align-group, .format-toolbar > *, #btn-media-library'),
    ].filter(shown);
    const rows = [];
    controls.forEach(el => {
        const r = rect(el);
        const row = rows.find(rw => r.top < rw.bottom && r.bottom > rw.top);
        if (row) { row.top = Math.min(row.top, r.top); row.bottom = Math.max(row.bottom, r.bottom); } else rows.push({ top: r.top, bottom: r.bottom });
    });
    const held = Array.from(open.querySelectorAll('.block-body > :is(textarea.editor-textarea, .block-heading-input, .block-table-wrapper)')).filter(shown);
    const inHeld = (el) => held.some(h => h.contains(el));
    const fields = Array.from(open.querySelectorAll('.block-body :is(input, select + .manga-select-wrapper, label)')).filter(shown)
        .filter(el => !inHeld(el));
    const box = rect(open);
    const boxes = Array.from(open.querySelectorAll('*')).filter(el => {
        if (!shown(el) || el.closest('input, textarea, button, table, .manga-select-wrapper, .format-toolbar, .align-group')) return false;
        if (held.some(h => h.contains(el) || el.contains(h))) return false;
        const cs = getComputedStyle(el);
        return parseFloat(cs.borderTopWidth) > 0 && parseFloat(cs.borderLeftWidth) > 0 && rect(el).width > box.width * 0.8;
    }).map(el => el.className);
    return {
        rows: rows.length,
        controlsBottom: Math.max(...controls.map(el => rect(el).bottom)),
        fieldsTop: fields.length ? Math.min(...fields.map(el => rect(el).top)) : null,
        fieldsBottom: fields.length ? Math.max(...fields.map(el => rect(el).bottom)) : null,
        heldTop: held.length ? Math.min(...held.map(h => rect(h).top)) : null,
        boxes,
        typeTop: tops([open.querySelector('.block-type-row > .manga-select-wrapper')])[0],
        doneTop: tops([open.querySelector('.nb-done')])[0],
        doneBottom: rect(open.querySelector('.nb-done')).bottom,
        secondRowTop: Math.min(...tops([...open.querySelectorAll('.align-group, .format-toolbar, #btn-media-library')])),
        overlaps: overlapping(),
        folderTop: tops([open.querySelector(':scope > .nb-tools > .manga-select-wrapper')])[0],
        // The type and folder dropdowns, in rem.
        dropdowns: [open.querySelector('.block-type-row > .manga-select-wrapper'), open.querySelector(':scope > .nb-tools > .manga-select-wrapper')]
            .map(el => rect(el).width / parseFloat(getComputedStyle(document.documentElement).fontSize)),
    };
    // Every pair of controls drawn over each other, by name. Each alignment button on
    // its own: its group's box can be narrower than the buttons.
    function overlapping() {
        const named = Array.from(open.querySelectorAll(
            ':scope > .nb-tools > *, .block-type-row > .manga-select-wrapper, .align-btn, .format-toolbar > *, #btn-media-library',
        )).filter(shown);
        const name = (el) => el.getAttribute('aria-label') || el.getAttribute('data-tip') || el.textContent.trim() || el.className;
        const pairs = [];
        named.forEach((a, i) => named.slice(i + 1).forEach(b => {
            const x = rect(a);
            const y = rect(b);
            const across = Math.min(x.right, y.right) - Math.max(x.left, y.left);
            const down = Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top);
            if (across > 1 && down > 1) pairs.push(`${name(a)} / ${name(b)}`);
        }));
        return pairs;
    }
});

test('every Block type opens as one box, with every control in two rows above its own fields and what it holds', async ({ page }) => {
    test.setTimeout(180000);
    const { errors, types } = await openEveryBlock(page);
    // A box opens on itself, laid out as the page draws it (notebook-boxes.spec.js).
    const boxes = await page.evaluate((types) => types.filter(type => window.notebookParts.isBox({ type })), types);
    expect(boxes).toContain('combo');
    for (let i = 0; i < types.length; i++) {
        if (boxes.includes(types[i])) continue;
        await openBlock(page, i);
        const l = await layout(page);
        expect(l.rows, types[i]).toBe(2);
        expect(l.overlaps, types[i]).toEqual([]);
        // With room to spare they keep their size rather than stretch across the row.
        l.dropdowns.forEach(rem => expect(rem, `${types[i]}: a dropdown`).toBeLessThanOrEqual(12.01));
        expect(l.boxes, types[i]).toEqual([]);
        expect(Math.abs(l.typeTop - l.doneTop), `${types[i]}: the type sits in the tools' row`).toBeLessThanOrEqual(4);
        expect(l.secondRowTop, `${types[i]}: alignment, formatting and Media Library under it`).toBeGreaterThanOrEqual(l.doneBottom);
        if (l.fieldsTop !== null) expect(l.fieldsTop, types[i]).toBeGreaterThanOrEqual(l.controlsBottom);
        if (l.heldTop !== null) {
            expect(l.heldTop, types[i]).toBeGreaterThanOrEqual(l.controlsBottom);
            if (l.fieldsBottom !== null) expect(l.heldTop, `${types[i]}: what it holds comes last`).toBeGreaterThanOrEqual(l.fieldsBottom);
        }
        await page.keyboard.press('Escape');
        await expect(page.locator('.nb-cell.nb-open'), `${types[i]} closes on Escape`).toHaveCount(0);
    }
    expect(errors).toEqual([]);
});

// Shut, an accordion is only its title: a click there opens the Block, as anywhere in
// a Block does, rather than unfolding it as on the page.
test('a click on a shut accordion\'s title opens the Block, and it is drawn shut again when it closes', async ({ page }) => {
    const { errors, types } = await openEveryBlock(page);
    const accordion = cell(page, types.indexOf('accordion'));
    await accordion.scrollIntoViewIfNeeded();
    await expect(accordion.locator('details')).not.toHaveAttribute('open');
    await accordion.locator('summary').click();
    await expect(accordion).toHaveClass(/nb-open/);
    // Open on itself, unfolded, its Blocks in sight (notebook-boxes.spec.js).
    await expect(accordion.locator('.wiki-accordion-body')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(accordion).not.toHaveClass(/nb-open/);
    await expect(accordion.locator('details')).not.toHaveAttribute('open');
    expect(errors).toEqual([]);
});

// The Overview's paragraph beside the profile card, where a laptop's column is about
// 600px: the first row still holds Done, and no control covers another. The second
// row's controls wrap where it is full.
test('beside the profile card an open Block keeps its first row, and no control covers another', async ({ page }) => {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.setViewportSize({ width: 1536, height: 900 });
    const desc = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'notebook-character-page.json'), 'utf8'));
    await page.addInitScript((desc) => {
        if (sessionStorage.getItem('nb-seeded')) return;
        sessionStorage.setItem('nb-seeded', '1');
        localStorage.removeItem('dsl_legacy_editor');
        localStorage.setItem('dsl_playground', JSON.stringify({
            timestamp: Date.now(), charId: 'playground', pageType: 'character', tabId: 'overview',
            desc_data: desc, frame_data: { m1s: [], skills: [], specials: [] },
        }));
    }, desc);
    await page.goto('/edit.html?playground', { waitUntil: 'domcontentloaded' });
    const paragraph = page.locator('.nb-cell[data-nb-section="overview"][data-nb-index="0"]');
    await paragraph.click();
    await expect(paragraph).toHaveClass(/nb-open/);
    const width = await paragraph.evaluate(el => el.getBoundingClientRect().width);
    const card = await page.locator('#tab-overview .profile-card').evaluate(el => el.getBoundingClientRect().right);
    expect(await paragraph.evaluate(el => el.getBoundingClientRect().left)).toBeGreaterThan(card);
    expect(width).toBeLessThan(640);

    const l = await layout(page);
    expect(l.overlaps).toEqual([]);
    expect(l.secondRowTop, 'alignment, formatting and Media Library under it').toBeGreaterThanOrEqual(l.doneBottom);
    expect(Math.abs(l.folderTop - l.doneTop), 'the folder sits in the tools\' row').toBeLessThanOrEqual(4);
    expect(Math.abs(l.typeTop - l.doneTop), 'the type sits in the tools\' row').toBeLessThanOrEqual(4);
    expect(errors).toEqual([]);
});

test('what a Block holds is in the page\'s own type, a little smaller, and grows with its text', async ({ page }) => {
    const { errors, types } = await openEveryBlock(page);
    const at = (type) => types.indexOf(type);
    const drawn = await cell(page, at('paragraph')).locator('p').first().evaluate(p => ({
        family: getComputedStyle(p).fontFamily, size: parseFloat(getComputedStyle(p).fontSize),
    }));
    await openBlock(page, at('paragraph'));
    const field = page.locator('.nb-cell.nb-open .block-body > textarea.editor-textarea');
    const typed = await field.evaluate(ta => ({
        family: getComputedStyle(ta).fontFamily, size: parseFloat(getComputedStyle(ta).fontSize),
        height: ta.getBoundingClientRect().height, scrolls: ta.scrollHeight > ta.clientHeight + 1,
    }));
    expect(typed.family).toBe(drawn.family);
    expect(typed.size).toBeGreaterThanOrEqual(15);
    expect(typed.size).toBeGreaterThanOrEqual(drawn.size * 0.85);
    expect(typed.size).toBeLessThan(drawn.size);
    // Nine lines of text: past the Workspace's 260px, all of it in sight.
    expect(typed.height).toBeGreaterThan(260);
    expect(typed.scrolls).toBe(false);
    await field.press('End');
    await field.pressSequentially(' More.');
    expect(await field.evaluate(ta => ta.scrollHeight > ta.clientHeight + 1)).toBe(false);
    await page.keyboard.press('Escape');

    // A heading's text a little under each size its Block draws, picked in its form.
    const sizes = { h2: 'Main Section (H2)', h3: 'Subsection (H3)', h4: 'Minor (H4)' };
    for (const [size, label] of Object.entries(sizes)) {
        await openBlock(page, at('heading'));
        await page.locator('.nb-cell.nb-open [data-field="size"] + .manga-select-wrapper .manga-select-trigger').click();
        await page.locator('.nb-cell.nb-open [data-field="size"] + .manga-select-wrapper .manga-option').getByText(label, { exact: true }).click();
        const input = await page.locator('.nb-cell.nb-open .block-heading-input').evaluate(el => ({
            family: getComputedStyle(el).fontFamily, size: parseFloat(getComputedStyle(el).fontSize),
        }));
        await page.locator('.nb-cell.nb-open .nb-done').click();
        const heading = await cell(page, at('heading')).locator(size).evaluate(h => parseFloat(getComputedStyle(h).fontSize));
        expect(input.family, size).toBe(drawn.family);
        expect(input.size, size).toBeGreaterThanOrEqual(heading * 0.85);
        expect(input.size, size).toBeLessThan(heading);
    }
    expect(errors).toEqual([]);
});

test('the formatting pickers open down from the top of the box, on screen', async ({ page }) => {
    const { errors, types } = await openEveryBlock(page);
    await openBlock(page, types.indexOf('paragraph'));
    await page.locator('.nb-cell.nb-open #btn-format-color').click();
    const popup = page.locator('.nb-cell.nb-open #format-color-popup');
    await expect(popup).toBeVisible();
    const [button, box, bar] = await Promise.all([
        page.locator('.nb-cell.nb-open #btn-format-color').boundingBox(),
        popup.boundingBox(),
        page.locator('.nb-bar').boundingBox(),
    ]);
    expect(box.y).toBeGreaterThanOrEqual(button.y + button.height);
    expect(box.y).toBeGreaterThanOrEqual(bar.y + bar.height);
    expect(errors).toEqual([]);
});

test('the Workspace keeps its own layout and its 260px text field', async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
    await page.addInitScript((LONG) => {
        if (sessionStorage.getItem('nb-seeded')) return;
        sessionStorage.setItem('nb-seeded', '1');
        localStorage.setItem('dsl_playground', JSON.stringify({
            timestamp: Date.now(), charId: 'playground', pageType: 'system', tabId: 'overview', frame_data: {},
            desc_data: { tabs: [{ tabId: 'overview', tabLabel: 'Overview', sections: [{ sectionTitle: 'All', layout: 'full',
                blocks: [{ type: 'paragraph', content: Array(12).fill(LONG), align: 'left' }] }] }] },
        }));
    }, LONG);
    await page.goto('/edit.html?playground', { waitUntil: 'domcontentloaded' });
    const field = page.locator('#interactive-builder #block-list .block-card textarea.editor-textarea').first();
    await expect(field).toBeVisible();
    const sized = await field.evaluate(ta => ({ height: Math.round(ta.getBoundingClientRect().height), scrolls: ta.scrollHeight > ta.clientHeight }));
    expect(sized).toEqual({ height: 260, scrolls: true });
    expect(await page.locator('#block-list > .block-card').evaluate(el => getComputedStyle(el).display)).not.toBe('contents');
});

test.describe('on a phone', () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

    test('the open Block fits the width, and nothing in it is too small to tap', async ({ page }) => {
        const { errors, types } = await openEveryBlock(page, 390);
        for (const type of ['paragraph', 'image', 'table', 'callout']) {
            await openBlock(page, types.indexOf(type));
            const fit = await page.evaluate(() => {
                const pane = document.querySelector('.live-preview-pane');
                const open = document.querySelector('.nb-cell.nb-open');
                const small = Array.from(open.querySelectorAll('button, input, [role="combobox"]'))
                    .filter(el => el.checkVisibility() && !el.closest('.format-color-popup, .format-jump-popup'))
                    .filter(el => { const r = el.getBoundingClientRect(); return r.width < 24 || r.height < 24; })
                    .map(el => el.className || el.tagName);
                return { sideways: pane.scrollWidth > pane.clientWidth, right: open.getBoundingClientRect().right <= innerWidth, small };
            });
            expect(fit, type).toEqual({ sideways: false, right: true, small: [] });
            await page.keyboard.press('Escape');
        }
        expect(errors).toEqual([]);
    });
});

// --- Opening in its place ---

// A system page of the given Blocks, as the Playground's draft.
async function openPage(page, blocks, width = 1400) {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript((blocks) => {
        if (sessionStorage.getItem('nb-seeded')) return;
        sessionStorage.setItem('nb-seeded', '1');
        localStorage.removeItem('dsl_legacy_editor');
        localStorage.setItem('dsl_playground', JSON.stringify({
            timestamp: Date.now(), charId: 'playground', pageType: 'system', tabId: 'overview', frame_data: {},
            desc_data: { tabs: [{ tabId: 'overview', tabLabel: 'Overview', sections: [{ sectionTitle: 'Starter', layout: 'full', blocks }] }] },
        }));
    }, blocks);
    await page.goto('/edit.html?playground', { waitUntil: 'domcontentloaded' });
    // Attached: a cell holding only a floated picture has no height of its own.
    await page.waitForSelector('body.notebook-on .nb-cell[data-nb-section]', { state: 'attached' });
    await page.waitForFunction(() => document.querySelector('.nb-cell img') && document.querySelector('.nb-cell img').complete);
    return errors;
}
const picture = (align, width) => ({ type: 'image', src: '/medias/portraits/boomcat.webp', alt: 'Boomcat', caption: '', align, width });
const text = { type: 'paragraph', content: [`${LONG} ${LONG} ${LONG} ${LONG}`], align: 'left' };
// Measured from the section's own corner: the section lifts 2px under the pointer, over
// 0.1s, and a click puts the pointer there, so a page-wide x before a click and one after
// it differ by however far the lift had got.
const rectOf = (locator) => locator.evaluate(el => {
    const r = el.getBoundingClientRect();
    const s = el.closest('.wiki-section').getBoundingClientRect();
    return { x: r.x - s.x, y: r.y - s.y, width: r.width, right: r.right - s.x, bottom: r.bottom - s.y };
});
// The paragraph's first line, which a float beside it shortens.
const firstLine = (page) => page.locator('.nb-cell[data-nb-index="1"] p').evaluate(p => {
    const range = document.createRange();
    range.selectNodeContents(p);
    const line = range.getClientRects()[0];
    const s = p.closest('.wiki-section').getBoundingClientRect();
    return { y: line.y - s.y, right: line.right - s.x };
});

test('a floated Block opens where the page drew it, at its width, and the text beside it stays', async ({ page }) => {
    const errors = await openPage(page, [picture('right', '50%'), text]);
    const img = await rectOf(page.locator('.nb-cell[data-nb-index="0"] img'));
    const before = await firstLine(page);
    expect(before.right).toBeLessThanOrEqual(img.x);

    await page.locator('.nb-cell[data-nb-index="0"] img').click();
    const box = await rectOf(page.locator('.nb-cell.nb-open'));
    expect(Math.abs(box.x - img.x)).toBeLessThanOrEqual(2);
    expect(Math.abs(box.width - img.width)).toBeLessThanOrEqual(2);
    const after = await firstLine(page);
    expect(Math.abs(after.y - before.y)).toBeLessThanOrEqual(2);
    expect(after.right).toBeLessThanOrEqual(box.x);
    expect(errors).toEqual([]);
});

test('a centred Block opens in the middle at its width, and a narrow one at no less than 360px', async ({ page }) => {
    const errors = await openPage(page, [picture('center', '75%'), picture('right', '25%'), text]);
    const centred = await rectOf(page.locator('.nb-cell[data-nb-index="0"] img'));
    await page.locator('.nb-cell[data-nb-index="0"] img').click();
    const open = await rectOf(page.locator('.nb-cell.nb-open'));
    expect(Math.abs(open.x - centred.x)).toBeLessThanOrEqual(2);
    expect(Math.abs(open.width - centred.width)).toBeLessThanOrEqual(2);
    // Made full width, it opens across the column next time.
    const column = await rectOf(page.locator('#standard-preview-container .nb-cell[data-nb-index="2"]'));
    await page.locator('.nb-cell.nb-open [data-field="width"]').fill('100%');
    await page.locator('.nb-cell.nb-open .nb-done').click();
    await page.locator('.nb-cell[data-nb-index="0"] img').click();
    const wide = await rectOf(page.locator('.nb-cell.nb-open'));
    expect(Math.abs(wide.width - column.width)).toBeLessThanOrEqual(2);
    await page.keyboard.press('Escape');

    const narrow = await rectOf(page.locator('.nb-cell[data-nb-index="1"] img'));
    expect(narrow.width).toBeLessThan(360);
    await page.locator('.nb-cell[data-nb-index="1"] img').click();
    const opened = await rectOf(page.locator('.nb-cell.nb-open'));
    expect(Math.round(opened.width)).toBe(360);
    expect(Math.abs(opened.right - narrow.right)).toBeLessThanOrEqual(2);
    expect(errors).toEqual([]);
});

test('the text beside a float opens beside it, not under it', async ({ page }) => {
    const errors = await openPage(page, [picture('right', '50%'), text]);
    const img = await rectOf(page.locator('.nb-cell[data-nb-index="0"] img'));
    const before = await firstLine(page);
    // On its text: the paragraph's box runs on under the picture.
    await page.locator('.nb-cell[data-nb-index="1"] p').click({ position: { x: 10, y: 10 } });
    const box = await rectOf(page.locator('.nb-cell.nb-open'));
    expect(Math.abs(box.y - before.y)).toBeLessThanOrEqual(24);
    expect(box.y).toBeLessThan(img.bottom);
    expect(box.right).toBeLessThanOrEqual(img.x);
    expect(errors).toEqual([]);
});

// --- Blocks with little or nothing to click ---

test('a Block the page draws nothing for says what it is, and it and a thin divider open on a click', async ({ page }) => {
    const text = (n) => ({ type: 'paragraph', content: [`Line ${n}`], align: 'left' });
    const divider = (style, padding) => ({ type: 'divider', style, padding });
    const unseen = [divider('invisible', 'none'), divider('invisible', 'small'), divider('invisible', 'massive'),
        { type: 'paragraph', content: [''], align: 'left' }, { type: 'heading', size: 'h3', content: '', align: 'left' }];
    const thin = [divider('solid', 'small'), divider('fade', 'normal'), divider('dashed', 'none')];
    const blocks = [...unseen, ...thin].flatMap((b, n) => [text(n), b]).concat(text('last'));
    const errors = await openPage(page, [...blocks, picture('left', '20%')]);

    for (let i = 1; i < blocks.length; i += 2) {
        const c = cell(page, i);
        await c.evaluate(el => el.scrollIntoView({ block: 'center' }));
        // Down the middle of the page: where a click lands in this cell, and whether the
        // text above keeps its own last pixels.
        const at = await c.evaluate((el) => {
            const r = el.getBoundingClientRect();
            const x = r.left + r.width / 2;
            const cellAt = (y) => { const hit = document.elementFromPoint(x, y); return hit && hit.closest('.nb-cell'); };
            const ys = [];
            for (let y = Math.floor(r.top) - 40; y < r.bottom + 40; y++) if (cellAt(y) === el) ys.push(y);
            const before = document.querySelector(`.nb-cell[data-nb-index="${Number(el.dataset.nbIndex) - 1}"]`);
            const line = document.createRange();
            line.selectNodeContents(before);
            return { x, ys, textKept: cellAt(line.getBoundingClientRect().bottom - 1) === before,
                label: getComputedStyle(el, '::after').content };
        });
        const what = JSON.stringify(blocks[i]);
        const isUnseen = unseen.includes(blocks[i]);
        expect(at.label !== 'none', `${what} ${isUnseen ? 'says' : 'does not say'} what it is`).toBe(isUnseen);
        // 24px is the smallest target the site allows; a line with no space round it has less.
        expect(at.ys.length, `${what} can be clicked`).toBeGreaterThanOrEqual(blocks[i].padding === 'none' && !isUnseen ? 12 : 24);
        expect(at.textKept, `${what} leaves the text above it its own`).toBe(true);

        // Under the pointer the label is what lights up, and no empty outline beside it.
        const middle = at.ys[Math.floor(at.ys.length / 2)];
        await page.mouse.move(2, 2);
        const quiet = await c.evaluate(el => getComputedStyle(el, '::after').borderTopColor);
        await page.mouse.move(at.x, middle);
        const lit = await c.evaluate(el => ({ label: getComputedStyle(el, '::after').borderTopColor, outline: getComputedStyle(el.querySelector(':scope > :not(.nb-fold)')).outlineStyle }));
        expect(lit.outline, `${what} under the pointer`).toBe(isUnseen ? 'none' : 'dashed');
        if (isUnseen) expect(lit.label).not.toBe(quiet);

        await page.mouse.click(at.x, middle);
        await expect(c).toHaveClass(/nb-open/);
        await page.keyboard.press('Escape');
        await expect(page.locator('.nb-cell.nb-open')).toHaveCount(0);
    }
    expect(errors).toEqual([]);
});
