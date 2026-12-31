// Every block type the editor can create, with markup in every text field,
// rendered the two ways the site renders blocks: the reader's renderer (and
// the styling pass every page runs after it), and the editor's own block
// list, where a reviewer opens a submission. No submitted markup may run or
// become an element in either.
//
// The blocks come from the editor's own templates, so a type added later is
// covered without anyone coming back here. block-escaping.spec.js names its
// fields by hand; this one does not need to know them.
const { test, expect } = require('@playwright/test');

const { PAYLOAD, fuzzedBlocks } = require('./helpers/fuzzed-blocks');

async function openEditor(page) {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto('/edit.html?char=boomcat&type=character&tab=overview', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof window.initStrategyBlockBuilder === 'function'
        && typeof window.generateHTMLForBlocks === 'function', { timeout: 15000 });
    return errors;
}

const fired = (page) => page.evaluate(() => window.__PWN || 0);

test('the reader renderer turns no field of any block into markup', async ({ page }) => {
    const errors = await openEditor(page);
    const out = await page.evaluate(([fuzzSrc, payload]) => {
        const { types, blocks } = new Function(`return (${fuzzSrc})`)()(payload);
        document.body.innerHTML = '<div id="fuzz-host" class="main-content-area"></div>';
        const host = document.getElementById('fuzz-host');
        host.innerHTML = window.generateHTMLForBlocks(blocks);
        if (typeof window.applyInternalStyling === 'function') window.applyInternalStyling();
        return {
            types,
            injected: host.querySelectorAll('img[src="x"], [data-pwn]').length,
            shownAsText: host.textContent.split(payload).length - 1,
        };
    }, [fuzzedBlocks.toString(), PAYLOAD]);
    await page.waitForTimeout(500);

    expect(out.types.length, 'the editor offers its block types').toBeGreaterThan(10);
    // The payload reached the page, as text: at least once per type.
    expect(out.shownAsText).toBeGreaterThanOrEqual(out.types.length);
    expect(await fired(page), 'no submitted markup may run').toBe(0);
    expect(out.injected, 'no submitted markup may become an element').toBe(0);
    expect(errors).toEqual([]);
});

test('the editor turns no field of any block into markup', async ({ page }) => {
    const errors = await openEditor(page);
    const out = await page.evaluate(([fuzzSrc, payload]) => {
        const { types, blocks } = new Function(`return (${fuzzSrc})`)()(payload);
        document.body.innerHTML = '<div id="block-host"></div>';
        window.initStrategyBlockBuilder('block-host', blocks);
        (window.getActiveBlocks() || []).forEach(b => window.setEditorBlockExpanded(b, true));
        window.renderBlockList();
        const list = document.getElementById('block-list');
        const fields = [...list.querySelectorAll('input, textarea')].filter(el => el.value.includes(payload)).length;
        return {
            cards: list.querySelectorAll('.block-card').length,
            wanted: blocks.length,
            types: types.length,
            injected: list.querySelectorAll('img[src="x"], [data-pwn]').length,
            fields,
            shownAsText: list.textContent.split(payload).length - 1,
        };
    }, [fuzzedBlocks.toString(), PAYLOAD]);
    await page.waitForTimeout(500);

    expect(out.cards, 'every block got a card').toBe(out.wanted);
    // The payload reached the cards: in their fields, and once as the unknown
    // type's name.
    expect(out.fields).toBeGreaterThanOrEqual(out.types);
    expect(out.shownAsText).toBeGreaterThanOrEqual(1);
    expect(await fired(page), 'no submitted markup may run').toBe(0);
    expect(out.injected, 'no submitted markup may become an element').toBe(0);
    expect(errors).toEqual([]);
});
