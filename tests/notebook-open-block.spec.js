// The new editor's open Block: one box, with its tools, type, folder and Done in
// the first row, alignment, formatting and the Media Library in the second, the
// Block's own one-line fields next, and what it holds last, in the page's own type
// and a little smaller, growing with its text. Every Block type is opened from a
// frozen page made of their own templates, as the Playground's draft, so no live
// content is read.
const { test, expect } = require('@playwright/test');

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
            return b;
        });
        sessionStorage.setItem('nb-seeded', '1');
        localStorage.setItem('dsl_notebook_editor', '1');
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
// A shut accordion is all header, whose click unfolds it: its inside opens the Block.
async function openBlock(page, i) {
    const c = cell(page, i);
    await c.scrollIntoViewIfNeeded();
    const summary = c.locator('details:not([open]) > summary');
    if (await summary.count()) {
        await summary.click();
        await c.locator('details[open] > :not(summary)').first().click();
    } else {
        const drawn = c.locator(':scope > *').first();
        await ((await drawn.count()) ? drawn : c).click();
    }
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
    const held = Array.from(open.querySelectorAll('.block-body > :is(textarea.editor-textarea, .block-heading-input, .block-table-wrapper, .accordion-inner-block-wrapper, .sbox-editor-sections)')).filter(shown);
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
    };
});

test('every Block type opens as one box, with every control in two rows above its own fields and what it holds', async ({ page }) => {
    test.setTimeout(180000);
    const { errors, types } = await openEveryBlock(page);
    for (let i = 0; i < types.length; i++) {
        await openBlock(page, i);
        const l = await layout(page);
        expect(l.rows, types[i]).toBe(2);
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
