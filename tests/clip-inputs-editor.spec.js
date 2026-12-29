// Edit inputs in the video pop-up, in both editors (owner, v1.4: "Press along with a
// countdown at the begining", "Both editors"). Real key presses and a real pointer, on a
// clip that really plays; what is saved is read from the page's data and from what Submit
// would send. Times are asserted within a few frames: a press lands when it lands.
//
// Frozen pages opened as the Playground's draft, so no live content is read.
const { test, expect } = require('@playwright/test');
const { CLIP, serveClips } = require('./helpers/clip');

const OTHER = 'https://clips.test/__clip__/other.webm';
const video = (src) => ({ type: 'video', src, align: 'center', width: '50%' });
const words = (text) => ({ type: 'paragraph', content: [text], align: 'left' });
// 143 frames long.
const RECORDED = [['M1', 10, 16], ['1', 40, 80], ['R', 60, 66]];
const desc = (clipInputs) => ({
    overview: [words('The overview.'), video(CLIP), { type: 'theorybox', title: 'Bread and butter', sequence: ['M1'], video: CLIP, content: [] }, video(OTHER)],
    matchups: [], counterplay: [], modeData: { shrine: { overview: [video(CLIP)] } }, ...(clipInputs ? { clipInputs } : {}),
});
const FRAME = {
    modes: [{ id: 'base', label: 'Base Kit' }, { id: 'shrine', label: 'Shrine' }],
    m1s: [], skills: [], specials: [], modeData: { shrine: { m1s: [], skills: [], specials: [] } },
};

async function open(page, { notebook, inputs = null, phone = false }) {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.setViewportSize(phone ? { width: 390, height: 844 } : { width: 1400, height: 950 });
    await serveClips(page);
    await page.addInitScript(({ desc, frame, notebook }) => {
        if (sessionStorage.getItem('seeded')) return;
        sessionStorage.setItem('seeded', '1');
        if (notebook) localStorage.removeItem('dsl_legacy_editor');
        localStorage.setItem('dsl_playground', JSON.stringify({
            timestamp: Date.now(), charId: 'playground', pageType: 'character', tabId: 'overview', desc_data: desc, frame_data: frame,
        }));
    }, { desc: desc(inputs && { [CLIP]: inputs }), frame: FRAME, notebook });
    await page.goto('/edit.html?playground', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector(notebook ? 'body.notebook-on .nb-cell[data-nb-section]' : '#edit-nav-overview');
    // The page as it was opened, which Submit compares against: the Playground's own is
    // its blank page.
    await page.evaluate(() => {
        window.originalCloudMasterDesc = JSON.parse(JSON.stringify(window.editorMasterDescData));
        window.originalCloudMasterFrame = JSON.parse(JSON.stringify(window.editorMasterFrameData));
        window.applyEditorModeView();
    });
    await expect(clips(page).first()).toBeVisible();
    return errors;
}

const clips = (page) => page.locator('#tab-overview .wiki-clip-open');
const modal = (page) => page.locator('#wiki-video-modal');
const button = (page, name) => modal(page).getByRole('button', { name, exact: true });
const bars = (page) => modal(page).locator('.clip-bar');
const hint = (page) => modal(page).locator('.clip-hint');
const inputs = (page, clip = CLIP) => page.evaluate(c => (window.editorMasterDescData.clipInputs || {})[c] || null, clip);
const deltas = (page) => page.evaluate(async () => JSON.parse(JSON.stringify(await window.collectEditorDeltas())));
const frameNow = (page) => modal(page).locator('video').evaluate(v => window.clipFrame(v));
const atFrame = (page, frame) => page.waitForFunction(f => window.clipFrame(document.querySelector('#wiki-video-modal video')) >= f, frame);

async function edit(page, clip = clips(page).first()) {
    await clip.click();
    await button(page, 'Edit inputs').click();
    await expect(button(page, 'Done')).toBeVisible();
    await expect(button(page, 'Edit inputs')).toBeHidden();
    await page.waitForFunction(() => window.clipLength(document.querySelector('#wiki-video-modal video')) > 0);
}
// A clip already on that frame does not seek, so no seeked comes: showClipFrame says which.
async function toFrame(page, frame) {
    await modal(page).locator('video').evaluate((v, f) => new Promise((resolve) => {
        v.addEventListener('seeked', resolve, { once: true });
        if (!window.showClipFrame(v, f)) resolve();
    }), frame);
}
// Press Record and wait the countdown out.
async function record(page, name = 'Record') {
    await button(page, name).click();
    await expect(modal(page).locator('.clip-countdown')).toHaveText('3');
    await expect(modal(page).locator('.clip-countdown')).toHaveCount(0, { timeout: 6000 });
}
const near = (value, frame, by = 8) => expect(Math.abs(value - frame), `${value} is about ${frame}`).toBeLessThanOrEqual(by);

for (const [name, notebook] of [['the new editor', true], ['the legacy editor', false]]) {
    test(`${name}: keys pressed along with the clip are saved where they were pressed, for every place that shows it`, async ({ page }) => {
        const errors = await open(page, { notebook });
        await expect(clips(page).first()).toHaveAccessibleName('Open in player');
        await edit(page);
        await expect(modal(page).getByRole('combobox', { name: 'Speed' })).toHaveText('0.5x');
        await expect(hint(page)).toContainText('press the keys as they happen');
        await expect.poll(() => frameNow(page), 'the pop-up was playing it').toBe(0);

        await record(page);
        await atFrame(page, 10);
        const from = await frameNow(page);
        await page.keyboard.down('1');
        await atFrame(page, 40);
        await page.keyboard.press('r');
        await atFrame(page, 60);
        const to = await frameNow(page);
        await page.keyboard.up('1');
        // M1 is a click on the video.
        const { x, y, width, height } = await modal(page).locator('video').boundingBox();
        await page.mouse.move(x + width / 2, y + height / 2);
        await page.mouse.down();
        await page.mouse.up();
        await button(page, 'Stop').click();

        const made = await inputs(page);
        expect(made.map(i => i[0])).toEqual(['1', 'R', 'M1']);
        near(made[0][1], from);
        near(made[0][2], to);
        near(made[1][1], 40, 12);
        expect(made[1][2] - made[1][1], 'a tap is long enough to see').toBeGreaterThanOrEqual(3);
        expect(made[2][1]).toBeGreaterThan(made[1][1]);
        await expect(bars(page)).toHaveCount(3);
        // The draft in this browser has them already: the tab could close now.
        expect(await page.evaluate(c => JSON.parse(localStorage.getItem('dsl_playground')).desc_data.clipInputs[c], CLIP)).toEqual(made);

        await button(page, 'Done').click();
        await expect(modal(page).locator('.clip-step')).toHaveCount(3);
        await expect(modal(page).getByRole('combobox', { name: 'Speed' })).toHaveText('1x');
        await modal(page).locator('.wiki-video-modal-close').click();

        // The loop and the card show the same clip; the other clip has none.
        await expect(clips(page).first()).toHaveAccessibleName('Open in player, with inputs');
        await expect(page.locator('#tab-overview .wiki-video-btn')).toHaveAccessibleName('Watch, with inputs');
        await expect(clips(page).last()).toHaveAccessibleName('Open in player');
        expect(await deltas(page)).toEqual([{ scope: 'clipInputs', key: CLIP, payload: made }]);
        expect(errors).toEqual([]);
    });
}

test('the same steps send the same change to an approved page, and taking them all out puts the page back', async ({ page }) => {
    await open(page, { notebook: true, inputs: RECORDED });
    const apply = () => page.evaluate(async () => {
        const all = await window.collectEditorDeltas();
        const { newDesc } = window.applyDeltaToData(window.originalCloudMasterDesc, window.originalCloudMasterFrame, 'multi', 'batch', all);
        return JSON.parse(JSON.stringify({ all, newDesc, mine: window.editorMasterDescData }));
    });
    await edit(page);
    await bars(page).nth(2).click();
    await button(page, 'Delete').click();
    let out = await apply();
    expect(out.all).toEqual([{ scope: 'clipInputs', key: CLIP, payload: [['M1', 10, 16], ['1', 40, 80]] }]);
    expect(out.newDesc.clipInputs).toEqual(out.mine.clipInputs);

    await button(page, 'Delete all').click();
    out = await apply();
    expect(out.all).toEqual([{ scope: 'clipInputs', key: CLIP, payload: null }]);
    expect(out.newDesc, 'no empty list is left behind').not.toHaveProperty('clipInputs');
    expect(out.mine).not.toHaveProperty('clipInputs');
});

test('inputs edited from an awakening are the page\'s, not that awakening\'s', async ({ page }) => {
    await open(page, { notebook: false, inputs: RECORDED });
    await page.locator('#editor-mode-bar .character-mode-chip', { hasText: 'Shrine' }).click();
    await expect.poll(() => page.evaluate(() => window.editorActiveMode)).toBe('shrine');
    await expect(clips(page)).toHaveCount(1);
    await expect(clips(page)).toHaveAccessibleName('Open in player, with inputs');
    await edit(page);
    await bars(page).nth(2).click();
    await button(page, 'Delete').click();
    expect(await deltas(page)).toEqual([{ scope: 'clipInputs', key: CLIP, payload: [['M1', 10, 16], ['1', 40, 80]] }]);
    expect(await page.evaluate(() => 'clipInputs' in window.editorMasterDescData.modeData.shrine)).toBe(false);
});

test('a countdown comes first, presses in it are not recorded, and a key held through it starts with the clip', async ({ page }) => {
    await open(page, { notebook: true });
    await edit(page);
    await button(page, 'Record').click();
    const count = modal(page).locator('.clip-countdown');
    await expect(count).toHaveText('3');
    expect(await modal(page).locator('video').evaluate(v => v.paused)).toBe(true);
    await page.keyboard.press('2');
    await page.keyboard.down('w');
    await expect(count).toHaveText('2');
    await expect(count).toHaveText('1');
    expect(await frameNow(page), 'the clip waits').toBe(0);
    await expect(count).toHaveCount(0);
    expect(await modal(page).locator('video').evaluate(v => v.playbackRate)).toBe(0.5);
    await atFrame(page, 15);
    await page.keyboard.up('w');
    await page.keyboard.press('Escape');
    await expect(modal(page), 'Escape ends the take, not the pop-up').toBeVisible();
    const made = await inputs(page);
    expect(made.map(i => i.slice(0, 2))).toEqual([['W', 0]]);
    near(made[0][2], 15, 10);
});

test('Record starts at the line and replaces only what comes after it; a key held over the line is one press', async ({ page }) => {
    await open(page, { notebook: true, inputs: [['M1', 10, 16], ['1', 40, 80], ['R', 90, 96], ['F', 110, 120]] });
    await edit(page);
    await toFrame(page, 70);
    await expect(button(page, 'Record from here')).toBeVisible();
    await button(page, 'Record from here').click();
    await page.keyboard.down('1');
    await expect(modal(page).locator('.clip-countdown')).toHaveCount(0, { timeout: 6000 });
    await atFrame(page, 95);
    await page.keyboard.up('1');
    await button(page, 'Stop').click();
    const made = await inputs(page);
    expect(made.map(i => i.slice(0, 2))).toEqual([['M1', 10], ['1', 40]]);
    near(made[1][2], 95, 10);
});

test('a take in which nothing is pressed changes nothing, and ends by itself with the clip', async ({ page }) => {
    await open(page, { notebook: true, inputs: RECORDED });
    await edit(page);
    await toFrame(page, 110);
    await record(page, 'Record from here');
    await expect(hint(page)).toHaveText('Nothing was pressed, so nothing changed.', { timeout: 8000 });
    expect(await inputs(page)).toEqual(RECORDED);
    expect(await deltas(page)).toEqual([]);
    // At its end, the next take is of the whole clip.
    await expect(button(page, 'Record')).toBeVisible();
    expect(await modal(page).locator('video').evaluate(v => v.loop), 'Repeat is as it was').toBe(true);
});

test('a bar is dragged, stretched by its ends and deleted, and Undo takes each back', async ({ page }) => {
    const errors = await open(page, { notebook: true, inputs: RECORDED });
    await edit(page);
    const one = modal(page).locator('[data-key="1"] .clip-bar');
    const row = await modal(page).locator('[data-key="1"] .clip-lane-row').boundingBox();
    const frames = (n) => n / 143 * row.width;
    const drag = async (target, by) => {
        const b = await target.boundingBox();
        await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
        await page.mouse.down();
        await page.mouse.move(b.x + b.width / 2 + frames(by) / 2, b.y + b.height / 2);
        await page.mouse.move(b.x + b.width / 2 + frames(by), b.y + b.height / 2);
        await page.mouse.up();
    };
    await drag(one, 20);
    expect(await inputs(page)).toEqual([['M1', 10, 16], ['1', 60, 100], ['R', 60, 66]]);
    await expect(hint(page)).toContainText('1: frame 60, held 40 frames');
    await drag(one.locator('[data-grip="end"]'), 10);
    expect((await inputs(page))[1]).toEqual(['1', 60, 110]);
    await drag(one.locator('[data-grip="start"]'), -15);
    expect((await inputs(page))[1]).toEqual(['1', 45, 110]);
    await drag(one, 500);
    expect((await inputs(page)).find(i => i[0] === '1'), 'never past the end of the clip').toEqual(['1', 78, 143]);

    await page.keyboard.press('Delete');
    expect((await inputs(page)).map(i => i[0])).toEqual(['M1', 'R']);
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Control+z');
    expect((await inputs(page)).find(i => i[0] === '1')).toEqual(['1', 45, 110]);
    for (let i = 0; i < 3; i++) await button(page, 'Undo').click();
    expect(await inputs(page)).toEqual(RECORDED);
    await expect(button(page, 'Undo')).toBeDisabled();
    expect(errors).toEqual([]);
});

test('a bar is moved and stretched from the keyboard, a held arrow being one Undo', async ({ page }) => {
    await open(page, { notebook: true, inputs: RECORDED });
    await edit(page);
    // A bar picked puts the counter and the line on it at once, however long the picture takes.
    const at = await modal(page).evaluate((box) => {
        box.querySelectorAll('.clip-bar')[1].dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
        document.dispatchEvent(new PointerEvent('pointerup'));
        return [box.querySelector('[data-player-count]').textContent, Number(box.querySelector('.clip-line').style.getPropertyValue('--at'))];
    });
    expect(at[0]).toBe('frame 40 / 143');
    expect(at[1]).toBeCloseTo(40 / 143, 3);
    await bars(page).first().focus();
    for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
    expect((await inputs(page))[0]).toEqual(['M1', 13, 19]);
    await expect.poll(() => frameNow(page), 'the clip shows the moment').toBe(13);
    await page.keyboard.press('Shift+ArrowLeft');
    expect((await inputs(page))[0]).toEqual(['M1', 13, 18]);
    await button(page, 'Undo').click();
    await button(page, 'Undo').click();
    expect(await inputs(page)).toEqual(RECORDED);
});

test('in the new editor a visit to Edit inputs is one Undo, and Redo puts it back', async ({ page }) => {
    await open(page, { notebook: true, inputs: RECORDED });
    await edit(page);
    await bars(page).nth(2).click();
    await button(page, 'Delete').click();
    await bars(page).first().click();
    await button(page, 'Delete').click();
    // Closed without Done: nothing is lost.
    await modal(page).locator('.wiki-video-modal-close').click();
    expect(await inputs(page)).toEqual([['1', 40, 80]]);
    await page.locator('#btn-undo').click();
    await expect.poll(() => inputs(page)).toEqual(RECORDED);
    await page.locator('#btn-redo').click();
    await expect.poll(() => inputs(page)).toEqual([['1', 40, 80]]);
});

test('what is typed in an open Block stays in it while the inputs of a clip are edited', async ({ page }) => {
    await open(page, { notebook: true, inputs: RECORDED });
    await page.locator('#tab-overview .nb-cell', { hasText: 'The overview.' }).click();
    const field = page.locator('.nb-cell.nb-open textarea[data-field="content-array"]');
    await field.fill('Typed before.');
    await edit(page);
    await button(page, 'Delete all').click();
    await button(page, 'Done').click();
    await modal(page).locator('.wiki-video-modal-close').click();
    await expect(field).toHaveValue('Typed before.');
    expect(await page.evaluate(() => window.editorMasterDescData.overview[0].content)).toEqual(['Typed before.']);
    expect(await inputs(page)).toBe(null);
});

test('a key with another meaning on the page only records while a take runs', async ({ page }) => {
    await open(page, { notebook: true, inputs: RECORDED });
    const before = await page.evaluate(() => JSON.stringify(window.editorMasterDescData.overview));
    await edit(page);
    await record(page);
    // Space would press the focused button, Shift + 1 types "!", and a click beside the
    // pop-up would close it.
    await page.keyboard.press('Space');
    await page.keyboard.down('Shift');
    await page.keyboard.press('1');
    await page.keyboard.up('Shift');
    await page.mouse.click(5, 5);
    await expect(modal(page)).toBeVisible();
    await button(page, 'Stop').click();
    expect((await inputs(page)).map(i => i[0]).sort()).toEqual(['1', 'Shift', 'Space']);
    expect(await page.evaluate(() => JSON.stringify(window.editorMasterDescData.overview))).toBe(before);
});

test('a clip taken off the page takes its inputs with it, and one that was never there is left alone', async ({ page }) => {
    await open(page, { notebook: true, inputs: RECORDED });
    const gone = 'https://clips.test/__clip__/gone-before.webm';
    const out = await page.evaluate(async ([clip, gone]) => {
        const d = window.editorMasterDescData;
        // Left behind by an edit made before this one.
        d.clipInputs[gone] = [['M1', 1, 5]];
        window.originalCloudMasterDesc.clipInputs[gone] = [['M1', 1, 5]];
        const kinds = async () => (await window.collectEditorDeltas()).filter(x => x.scope === 'clipInputs').map(x => [x.key, x.payload]);
        const untouched = await kinds();
        d.overview = d.overview.filter(b => b.src !== clip && b.video !== clip);
        const stillInShrine = await kinds();
        d.modeData.shrine.overview = [];
        return { untouched, stillInShrine, off: await kinds() };
    }, [CLIP, gone]);
    expect(out.untouched).toEqual([]);
    expect(out.stillInShrine, 'another state still shows it').toEqual([]);
    expect(out.off).toEqual([[CLIP, null]]);
});

test('on a phone the keys are pressed on the pad, two at once, and everything can be reached', async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    const page = await context.newPage();
    await open(page, { notebook: true, phone: true });
    await edit(page);
    expect(await modal(page).evaluate(d => d.scrollWidth - d.clientWidth), 'nothing runs out of its side').toBeLessThanOrEqual(0);
    await record(page);
    const pad = (key) => modal(page).locator(`.clip-pad [data-key="${key}"]`);
    const touch = await context.newCDPSession(page);
    const spot = async (key, id) => { const b = await pad(key).boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2, id }; };
    const [space, one] = [await spot('Space', 1), await spot('1', 2)];
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [space] });
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [space, one] });
    await expect(pad('Space')).toHaveClass(/is-down/);
    await expect(pad('1')).toHaveClass(/is-down/);
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [space] });
    await expect(pad('1')).not.toHaveClass(/is-down/);
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    // The take ends with the clip.
    await expect(bars(page)).toHaveCount(2, { timeout: 10000 });
    expect((await inputs(page)).map(i => i[0]).sort()).toEqual(['1', 'Space']);
    await context.close();
});

test('VIEW DIFF opens a clip without Edit inputs', async ({ page }) => {
    await open(page, { notebook: false, inputs: RECORDED });
    await page.evaluate(() => window.toggleDiffMode());
    const clip = page.locator('#diff-view-container .wiki-clip-open').first();
    await expect(clip).toBeVisible();
    await clip.click();
    await expect(modal(page).locator('video')).toBeVisible();
    await expect(button(page, 'Edit inputs')).toHaveCount(0);
});
