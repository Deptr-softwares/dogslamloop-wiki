// The editors' sounds: off until somebody ticks them, each action heard where it happens,
// and each with a set of its own or none. Save's and Submit's are in
// submission-continuation.spec.js, which has a page that can be submitted.
const { test, expect } = require('@playwright/test');
const { openEditor } = require('./helpers/frozen-page');
const { pickOption } = require('./helpers/site-dropdown');
const { wav } = require('./helpers/wav');

const words = text => ({ type: 'paragraph', content: [text], align: 'left' });
const DESC = { profile: { stats: [], image: '' }, overview: [words('One.'), words('Two.'), words('Three.')], strategy: [], extras: [], matchups: [], counterplay: [] };

// An editor with these settings on the device. page.heard() gives the actions that asked for
// a sound since the last time, and page.voices() how many oscillators and files really
// played. A set's files are a WAV made here, never the owner's own, and `sounds` lists
// the ones asked for, as <set>/<action>.wav.
async function open(page, { notebook = true, config = { sounds: true } } = {}) {
    const files = [];
    const sounds = [];
    page.on('request', req => { if (/editor-sounds/.test(req.url())) files.push(req.url()); });
    await page.route('**/medias/sounds/**', (route) => {
        sounds.push(new URL(route.request().url()).pathname.split('/medias/sounds/')[1]);
        return route.fulfill({ status: 200, contentType: 'audio/wav', body: wav(0.1) });
    });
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
    // A set's file plays once it is decoded, a moment after the press.
    page.voicesSoon = async (atLeast = 1) => {
        await expect.poll(() => page.evaluate(() => window.__voices)).toBeGreaterThanOrEqual(atLeast);
        return page.voices();
    };
    return { errors, files, sounds };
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
        expect(await page.voicesSoon(), 'and it is really played').toBeGreaterThan(0);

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

        if (notebook) await page.click('#nb-tab-nav [data-nb-show-tab="matchups"]');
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
    expect(await page.voicesSoon()).toBeGreaterThan(0);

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

test('the sets are the owner\'s Kagioto and Fawn, then Claudism, and each action takes one or none', async ({ page }) => {
    const { sounds } = await open(page, { notebook: true, config: { sounds: true, soundSet: 'soft' } });
    await page.click('#btn-editor-config');
    const section = page.locator('[data-config-section="sounds"]');
    const pick = (name, value) => pickOption(section.locator(`select[aria-label="${name}"]`), value);
    const press = async (name) => { await page.voices(); await section.getByRole('button', { name: `Play ${name}` }).click(); };
    await expect(section.getByRole('button', { name: /^Play / })).toHaveCount(11);
    const kept = () => page.evaluate(() => JSON.parse(localStorage.getItem('dsl_editor_config')));
    const setNames = await section.locator('select[aria-label="Set"] option').allTextContents();
    expect(setNames).toEqual(['Kagioto', 'Fawn', 'Claudism']);

    // Claudism's Submitted is four notes, made here; a set of files plays its one file.
    await press('Submitted');
    expect(await page.voices()).toBe(4);
    await pick('Submitted', 'kagioto');
    expect((await kept()).soundPicks).toEqual({ sent: 'kagioto' });
    await press('Submitted');
    expect(await page.voicesSoon()).toBe(1);
    expect(sounds).toContain('Kagioto/sent.wav');
    await pick('Submitted', 'off');
    await press('Submitted');
    await page.waitForTimeout(200);
    expect(await page.voices()).toBe(0);
    await pick('Submitted', '');
    expect((await kept()).soundPicks).toEqual({});
    // Picking a set plays its own Add, from a file decoded a moment later: heard first, so
    // it is not counted as Submitted's. The pick before it played Claudism's Submitted.
    await page.voices();
    await pick('Set', 'fawn');
    expect(await page.voicesSoon(), 'the set picked plays its Add').toBe(1);
    expect(sounds).toContain('Fawn/add.wav');
    await press('Submitted');
    expect(await page.voicesSoon(), 'the set it goes back to is the one picked now').toBe(1);
    expect(sounds).toContain('Fawn/sent.wav');

    // Every sound of every set plays, each of the owner's from its own file.
    for (const set of ['kagioto', 'fawn', 'soft']) {
        await page.evaluate((set) => {
            window.editorConfig.set('soundSet', set);
            window.__voices = 0;
            document.querySelectorAll('[data-sounds-host] button[aria-label^="Play "]').forEach(button => button.click());
        }, set);
        expect(await page.voicesSoon(11), set).toBeGreaterThanOrEqual(11);
    }
    const actions = ['type', 'add', 'lift', 'drop', 'delete', 'undo', 'tick', 'tab', 'saved', 'sent', 'wrong'];
    for (const folder of ['Kagioto', 'Fawn']) {
        for (const action of actions) expect(sounds, `${folder}/${action}.wav`).toContain(`${folder}/${action}.wav`);
    }
});

test('a device that kept Keyboard or Arcade hears the default set, and a pick of one the set', async ({ page }) => {
    const { sounds } = await open(page, { notebook: true, config: { sounds: true, soundSet: 'keyboard', soundPicks: { sent: 'arcade', drop: 'off' } } });
    await page.click('#btn-editor-config');
    const section = page.locator('[data-config-section="sounds"]');
    const value = name => section.locator(`select[aria-label="${name}"]`).evaluate(el => el.value);
    expect(await value('Set'), 'shown as the default').toBe('kagioto');
    expect(await value('Submitted'), 'shown as the set\'s').toBe('');
    expect(await value('Drop'), 'a pick of none is kept').toBe('off');
    await page.voices();
    await section.getByRole('button', { name: 'Play Submitted' }).click();
    expect(await page.voicesSoon()).toBe(1);
    expect(sounds).toContain('Kagioto/sent.wav');
    await section.getByRole('button', { name: 'Play Drop' }).click();
    await page.waitForTimeout(200);
    expect(await page.voices()).toBe(0);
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
