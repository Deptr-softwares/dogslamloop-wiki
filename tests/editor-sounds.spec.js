// The editors' sounds: off until somebody ticks them, each action heard where it happens,
// and each with a set of its own or none. Save's and Submit's are in
// submission-continuation.spec.js, which has a page that can be submitted.
const { test, expect } = require('@playwright/test');
const { openEditor } = require('./helpers/frozen-page');
const { pickOption } = require('./helpers/site-dropdown');

const words = text => ({ type: 'paragraph', content: [text], align: 'left' });
const DESC = { profile: { stats: [], image: '' }, overview: [words('One.'), words('Two.'), words('Three.')], strategy: [], extras: [], matchups: [], counterplay: [] };

// An editor with these settings on the device. page.heard() gives the actions that asked for
// a sound since the last time, and page.voices() how many oscillators and bursts really played.
async function open(page, { notebook = true, config = { sounds: true } } = {}) {
    const files = [];
    page.on('request', req => { if (/editor-sounds/.test(req.url())) files.push(req.url()); });
    await page.addInitScript((config) => {
        if (!localStorage.getItem('dsl_editor_config')) localStorage.setItem('dsl_editor_config', JSON.stringify(config));
        window.__voices = 0;
        for (const kind of [AudioScheduledSourceNode, AudioBufferSourceNode]) {
            const start = kind.prototype.start;
            kind.prototype.start = function (...args) { window.__voices++; return start.apply(this, args); };
        }
    }, config);
    const errors = await openEditor(page, { notebook, desc: DESC });
    if (config.sounds) {
        await page.waitForFunction(() => !!window.editorSound);
        await page.evaluate(() => {
            window.__heard = [];
            const real = window.editorSound;
            window.editorSound = (action) => { window.__heard.push(action); real(action); };
        });
    }
    page.heard = () => page.evaluate(() => window.__heard.splice(0));
    page.voices = () => page.evaluate(() => { const n = window.__voices; window.__voices = 0; return n; });
    return { errors, files };
}

async function drag(page, handle, target, side) {
    await expect(handle).toBeVisible();
    const from = await handle.boundingBox();
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2 + 12, { steps: 3 });
    expect(await page.heard(), 'picked up').toEqual(['lift']);
    const to = await target.boundingBox();
    await page.mouse.move(to.x + 60, side === 'below' ? to.y + to.height - 2 : to.y + 2, { steps: 6 });
    await page.mouse.up();
    expect(await page.heard(), 'dropped').toEqual(['drop']);
}

for (const [name, notebook] of [['the new editor', true], ['the legacy editor', false]]) {
    test(`${name}: typing, adding, dragging, undoing, changing tab and deleting each have their sound`, async ({ page }) => {
        const { errors } = await open(page, { notebook });
        expect(await page.heard(), 'opening a page is silent').toEqual([]);
        const cards = page.locator(notebook ? '#tab-overview .nb-cell' : '#block-list .block-card');
        if (notebook) await page.locator('#tab-overview .is-styled', { hasText: 'One.' }).first().click();
        const field = page.locator(notebook ? '.nb-cell.nb-open textarea' : '#block-list .block-card textarea.editor-textarea').first();
        await field.click();
        await page.keyboard.press('End');
        await page.keyboard.type('a', { delay: 60 });
        await page.keyboard.press('Backspace', { delay: 60 });
        expect(await page.heard()).toEqual(['type', 'type']);
        expect(await page.voices(), 'and it is really played').toBeGreaterThan(0);

        if (notebook) {
            await page.locator('.nb-cell.nb-open [data-nb-add]').click();
            await page.locator('.nb-cell.nb-open [data-nb-add-type="divider"]').click();
        } else {
            await page.locator('.add-block-toolbar').getByText('ADD BLOCK').click();
            await page.locator('.add-block-btn[data-type="divider"]').click();
        }
        expect(await page.heard()).toEqual(['add']);

        await page.locator('#btn-undo').click();
        expect(await page.heard()).toEqual(['undo']);
        await page.locator('#btn-redo').click();
        expect(await page.heard()).toEqual(['undo']);

        if (notebook) {
            await page.locator('#tab-overview .is-styled', { hasText: 'One.' }).first().click();
            await drag(page, page.locator('.nb-cell.nb-open [data-nb-tool="drag"]'), cards.filter({ hasText: 'Three.' }).first(), 'below');
        } else {
            await drag(page, cards.nth(0).locator('.drag-handle'), cards.nth(1), 'below');
        }

        // A question answered no deletes nothing, and is silent.
        const remove = notebook ? page.locator('.nb-cell.nb-open [data-nb-tool="delete"]') : cards.first().locator('.btn-delete');
        if (notebook && !(await remove.isVisible())) await page.locator('#tab-overview .is-styled', { hasText: 'Two.' }).first().click();
        await remove.click();
        await page.click('#editor-modal-cancel');
        expect(await page.heard()).toEqual([]);
        await remove.click();
        await page.click('#editor-modal-confirm');
        await expect.poll(() => page.evaluate(() => window.__heard.length)).toBe(1);
        expect(await page.heard()).toEqual(['delete']);

        if (notebook) await page.evaluate(() => { const tab = document.getElementById('nb-tab'); tab.value = 'matchups'; tab.dispatchEvent(new Event('change', { bubbles: true })); });
        else await page.click('#edit-nav-matchups');
        expect(await page.heard()).toEqual(['tab']);

        await page.evaluate(() => window.editorAlert('No.'));
        expect(await page.heard()).toEqual(['wrong']);
        expect(errors).toEqual([]);
    });
}

test('off by default: nothing of it is asked for, and nothing sounds', async ({ page }) => {
    const { files, errors } = await open(page, { notebook: false, config: {} });
    const field = page.locator('#block-list .block-card textarea.editor-textarea').first();
    await field.click();
    await page.keyboard.type('abc');
    expect(await page.voices()).toBe(0);
    expect(await page.evaluate(() => typeof window.editorSound)).toBe('undefined');
    expect(files).toEqual([]);

    // Config turns them on there and then, and they say so.
    await page.click('#btn-editor-config');
    const section = page.locator('[data-config-section="sounds"]');
    await expect(section.getByLabel('Volume')).toHaveCount(0);
    await section.getByLabel('Editor sounds').check();
    await expect(section.getByLabel('Volume')).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.__voices)).toBeGreaterThan(0);
    await page.locator('[data-config-close]').click();
    await page.voices();
    await field.click();
    await page.keyboard.type('a');
    expect(await page.voices()).toBeGreaterThan(0);

    // And off again, without a reload.
    await page.click('#btn-editor-config');
    await section.getByLabel('Editor sounds').uncheck();
    await expect(section.getByLabel('Volume')).toHaveCount(0);
    await page.locator('[data-config-close]').click();
    await page.voices();
    await field.click();
    await page.keyboard.type('a');
    expect(await page.voices()).toBe(0);
    expect(errors).toEqual([]);
});

test('each action takes the set, a set of its own, or none, with a button to hear it', async ({ page }) => {
    await open(page, { notebook: true, config: { sounds: true, soundSet: 'soft' } });
    await page.click('#btn-editor-config');
    const section = page.locator('[data-config-section="sounds"]');
    const pick = (name, value) => pickOption(section.locator(`select[aria-label="${name}"]`), value);
    const play = async (name) => { await page.voices(); await section.getByRole('button', { name: `Play ${name}` }).click(); return page.voices(); };
    await expect(section.getByRole('button', { name: /^Play / })).toHaveCount(11);
    const kept = () => page.evaluate(() => JSON.parse(localStorage.getItem('dsl_editor_config')));

    // Soft's Submitted is four notes, Arcade's five, Keyboard's four.
    expect(await play('Submitted')).toBe(4);
    await pick('Submitted', 'arcade');
    expect((await kept()).soundPicks).toEqual({ sent: 'arcade' });
    expect(await play('Submitted')).toBe(5);
    await pick('Submitted', 'off');
    expect(await play('Submitted')).toBe(0);
    await pick('Submitted', '');
    expect((await kept()).soundPicks).toEqual({});
    await pick('Set', 'arcade');
    expect(await play('Submitted'), 'the set it goes back to is the one picked now').toBe(5);

    // Every sound of every set plays.
    const each = await page.evaluate(() => {
        const out = [];
        for (const set of ['soft', 'keyboard', 'arcade']) {
            window.editorConfig.set('soundSet', set);
            for (const button of document.querySelectorAll('[data-sounds-host] button[aria-label^="Play "]')) {
                window.__voices = 0;
                button.click();
                out.push(window.__voices > 0);
            }
        }
        return out;
    });
    expect(each).toEqual(Array(33).fill(true));
});

test('the volume is the device\'s, and nought is silent', async ({ page }) => {
    await page.addInitScript(() => {
        // The first gain made is the one everything goes through.
        const make = AudioContext.prototype.createGain;
        AudioContext.prototype.createGain = function () { const gain = make.call(this); window.__master = window.__master || gain; return gain; };
    });
    await open(page, { notebook: true });
    await page.click('#btn-editor-config');
    const section = page.locator('[data-config-section="sounds"]');
    const loud = async (value) => {
        await section.getByLabel('Volume').fill(String(value));
        await section.getByRole('button', { name: 'Play Drop' }).click();
        return page.evaluate(() => Math.round(window.__master.gain.value * 100) / 100);
    };
    expect(await loud(50)).toBe(0.25);
    expect(await loud(100)).toBe(1);
    expect(await loud(0)).toBe(0);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('dsl_editor_config')).soundVolume)).toBe(0);
});

test('a key held down is not a buzz, and a ticked box has its own sound', async ({ page }) => {
    await open(page, { notebook: false });
    const took = await page.evaluate(() => {
        const field = document.querySelector('#block-list textarea.editor-textarea');
        const from = performance.now();
        for (let i = 0; i < 200; i++) field.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: 'a' }));
        return performance.now() - from;
    });
    // One each 40 milliseconds at most, however long the machine took over them.
    const heard = (await page.heard()).length;
    expect(heard).toBeGreaterThan(0);
    expect(heard).toBeLessThanOrEqual(1 + Math.ceil(took / 40));
    await page.click('#btn-editor-config');
    await page.getByLabel('Compact Blocks').check();
    expect(await page.heard()).toEqual(['tick']);
});
