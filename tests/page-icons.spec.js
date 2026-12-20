// A page's own icons: a picture given a short name in Config > Page, written [icon=name] on
// that page only, followed from the form through its review to the page.
const { test, expect } = require('@playwright/test');
const { openReader, openEditor, deltas, openPageConfig } = require('./helpers/frozen-page');
const { openOverseer, review } = require('./helpers/overseer');

const BOOMCAT = '/medias/images/BoomcatIcon.webp';
const VESSEL = '/medias/images/VesselIcon.webp';
const words = (text) => ({ type: 'paragraph', content: [text], align: 'left' });
const fighter = (text, pageIcons) => ({ profile: { stats: [], image: '' }, overview: [words(text)], strategy: [], extras: [], matchups: [], counterplay: [], ...(pageIcons && { pageIcons }) });
const CROW = { url: '/characters/Crow_charmer/index.html', pageId: 'crow_charmer' };

// --- WHAT A READER SEES ---

test('a page draws its own icons where their tag is, and shows any other name as typed', async ({ page }) => {
    const errors = await openReader(page, { ...CROW, desc: fighter('Hold [icon=ratio], then [ICON=RATIO] or [icon=nobody] and [icon=ui/history].', [{ name: 'ratio', src: BOOMCAT }]) });
    const text = page.locator('#tab-overview .is-styled', { hasText: 'Hold' });
    const icons = text.locator('img.text-icon-custom');
    await expect(icons).toHaveCount(2);
    await expect(icons.first()).toHaveAttribute('alt', 'ratio');
    await expect(text).toContainText('[icon=nobody]');
    await expect(text.locator('.text-icon')).toHaveCount(3);
    // Drawn, at the size of the text around it, like a character's.
    const size = await icons.first().evaluate(async (img) => {
        await img.decode();
        return { drawn: img.naturalWidth > 0, height: img.getBoundingClientRect().height, font: parseFloat(getComputedStyle(img.parentElement).fontSize) };
    });
    expect(size.drawn).toBe(true);
    expect(size.height).toBeCloseTo(size.font * 1.25, 0);
    expect(errors).toEqual([]);
});

test('a picture that is gone leaves the tag as typed', async ({ page }) => {
    await openReader(page, { ...CROW, desc: fighter('Hold [icon=gone] here.', [{ name: 'gone', src: '/medias/images/NoSuchPicture.webp' }]) });
    await expect(page.locator('#tab-overview')).toContainText('Hold [icon=gone] here.');
    await expect(page.locator('img.text-icon-custom')).toHaveCount(0);
});

test('only what an icon can be is drawn: the first of two names, fifty at most, and no script', async ({ page }) => {
    const errors = await openReader(page, { ...CROW, desc: fighter('[icon=two] [icon=script] [icon=quote] [icon=n60] [icon=ui]', [
        null, 'x', { name: 'two', src: BOOMCAT }, { name: 'two', src: VESSEL }, { name: 'script', src: 'javascript:window.pwned=1' },
        { name: 'quote', src: 'x" onerror="window.pwned=1' }, { name: 'Bad Name', src: BOOMCAT }, ...Array.from({ length: 60 }, (_, i) => ({ name: `n${i + 1}`, src: BOOMCAT })),
    ]) });
    const text = page.locator('#tab-overview');
    // quote's address is no picture, so its tag comes back.
    await expect(text).toContainText('[icon=script] [icon=quote] [icon=n60] [icon=ui]');
    await expect(text.locator('img.text-icon-custom')).toHaveCount(1);
    await expect(text.locator('img.text-icon-custom')).toHaveAttribute('src', BOOMCAT);
    expect(await page.evaluate(() => [...window.pageIconsOf([{ name: 'Bad Name', src: 'a.webp' }, { name: 'script', src: ' java\nscript:alert(1)' }, { name: 'ok', src: 'a.webp' }])])).toEqual([['ok', 'a.webp']]);
    expect(await page.evaluate(() => window.pwned)).toBeUndefined();
    expect(errors).toEqual([]);
});

// --- THE EDITORS ---

for (const [name, notebook] of [['the new editor', true], ['the legacy editor', false]]) {
    test(`${name}: an icon made in Config is drawn, offered first by the icon button, and sent as one edit`, async ({ page }) => {
        const errors = await openEditor(page, { notebook, desc: fighter('Hold [icon=ratio-punch] now.') });
        const shown = page.locator(notebook ? '#tab-overview img.text-icon-custom' : '.live-preview-pane img.text-icon-custom');
        const config = await openPageConfig(page);
        const icons = config.locator('[data-page-marks="icons"]');
        await expect(icons.locator('[data-icon-count]')).toHaveText('0 of 50');
        await icons.getByRole('button', { name: '+ ADD ICON' }).click();
        await expect(icons.getByLabel('Icon name')).toBeFocused();
        // What the tag cannot write is never in the name.
        await page.keyboard.type('Ratio Punch!');
        await expect(icons.getByLabel('Icon name')).toHaveValue('ratio-punch');
        await expect(icons.locator('[data-icon-note]')).toHaveText('[icon=ratio-punch]');
        expect(await deltas(page), 'an icon with no picture is none yet').toEqual([]);

        // The Media Library hands the picture over.
        await page.evaluate(() => { window.openMediaLibrary = () => {}; });
        await icons.getByRole('button', { name: 'Pick from Media Library' }).click();
        await page.evaluate(() => window.mediaPickHandler('https://clips.test/a.webm'));
        await expect(icons.locator('[data-icon-note]')).toHaveText('That is a video. Only pictures and GIFs can be icons.');
        expect(await deltas(page), 'a video is no icon').toEqual([]);
        await icons.getByRole('button', { name: 'Pick from Media Library' }).click();
        await page.evaluate(src => window.mediaPickHandler(src), BOOMCAT);
        await expect(icons.getByLabel('Picture address')).toHaveValue(BOOMCAT);
        expect(await icons.locator('[data-icon-row] img').evaluate(async (img) => { await img.decode(); return img.naturalWidth > 0; })).toBe(true);

        const sent = [{ scope: 'pageIcons', key: 'full', payload: [{ name: 'ratio-punch', src: BOOMCAT }] }];
        expect(await deltas(page)).toEqual(sent);
        await config.locator('[data-config-close]').click();
        await expect(shown, 'the page on screen draws it').toHaveCount(1);

        // The icon button of an open text Block.
        if (notebook) await page.locator('#tab-overview .is-styled', { hasText: 'Hold' }).first().click();
        const field = page.locator(notebook ? '.nb-cell.nb-open textarea' : '#block-list .block-card textarea.editor-textarea').first();
        await field.click();
        await page.keyboard.press('Control+End');
        await page.locator('#btn-format-icon').click();
        await expect(page.locator('#format-icon-popup .format-jump-group').first()).toHaveText('This Page');
        await page.locator('#format-icon-popup .format-icon-item').first().click();
        await expect(field).toHaveValue('Hold [icon=ratio-punch] now.[icon=ratio-punch]');
        expect(errors).toEqual([]);
    });
}

test('two icons of one name are said, and deleting one asks first', async ({ page }) => {
    await openEditor(page, { notebook: false, desc: fighter('Text.', [{ name: 'one', src: BOOMCAT }]) });
    const icons = (await openPageConfig(page)).locator('[data-page-marks="icons"]');
    await icons.getByRole('button', { name: '+ ADD ICON' }).click();
    await page.keyboard.type('one');
    await icons.getByLabel('Picture address').nth(1).fill(VESSEL);
    await expect(icons.locator('[data-icon-note]').nth(1)).toHaveText('Listed twice. The first one is used.');
    expect(await deltas(page)).toEqual([]);
    await icons.getByRole('button', { name: 'Delete this icon' }).first().click();
    await page.click('#editor-modal-cancel');
    await expect(icons.locator('[data-icon-row]')).toHaveCount(2);
    await icons.getByRole('button', { name: 'Delete this icon' }).first().click();
    await page.click('#editor-modal-confirm');
    // The second one of the name is the page's now.
    expect(await deltas(page)).toEqual([{ scope: 'pageIcons', key: 'full', payload: [{ name: 'one', src: VESSEL }] }]);
    await icons.getByRole('button', { name: 'Delete this icon' }).click();
    await page.click('#editor-modal-confirm');
    expect(await deltas(page)).toEqual([{ scope: 'pageIcons', key: 'full', payload: null }]);
});

test('the writing checks know the page\'s icons by name', async ({ page }) => {
    await openEditor(page, { notebook: false, desc: fighter('Text.', [{ name: 'ratio', src: BOOMCAT }]) });
    const field = page.locator('#block-list .block-card textarea.editor-textarea').first();
    await field.fill('[icon=ratio] and [icon=ratoi]');
    await expect(page.locator('#block-list .block-card .writing-check span')).toHaveText(['[icon=ratoi] is not an icon of the site or of this page.']);
});

test('on a phone the name has room beside its buttons, and the address is under them', async ({ page }) => {
    await openEditor(page, { notebook: true, desc: fighter('Text.', [{ name: 'overtime', src: BOOMCAT }]), phone: true });
    const row = (await openPageConfig(page)).locator('[data-icon-row]');
    const at = await row.evaluate((el) => {
        const [name, src] = el.querySelectorAll('input');
        const buttons = [...el.querySelectorAll('button')].map(b => b.getBoundingClientRect());
        return { room: name.clientWidth > 120, oneLine: buttons.every(b => b.top < name.getBoundingClientRect().bottom), under: src.getBoundingClientRect().top >= Math.max(...buttons.map(b => b.bottom)) };
    });
    expect(at).toEqual({ room: true, oneLine: true, under: true });
});

// --- REVIEW ---

test('a reviewer sees each icon drawn, with its name and its address', async ({ page }) => {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await openOverseer(page, [{
        id: '00000000-0000-4000-8000-000000000001', status: 'pending', author_id: 'u-author', author_name: 'Someone', created_at: '2026-12-18T10:00:00Z',
        is_delta: true, qa_metadata: { changelog: 'An edit.', confidence: 'high', evidence: '' }, supporters: [], opposers: [], ticket_chat: [],
        page_id: 'test_fighter', page_type: 'character', target_scope: 'pageIcons', target_key: 'full',
        delta_payload: [{ name: 'ratio', src: VESSEL }, { name: 'new', src: BOOMCAT }],
    }], { test_fighter: fighter('Hold [icon=ratio] and [icon=new].', [{ name: 'ratio', src: BOOMCAT }]) }, { test_fighter: 'character' });
    await expect(page.locator('#queue-container .badge-patch-delta')).toHaveText('[PATCH: CUSTOM ICONS]');
    await review(page);
    // The page as it would be.
    await expect(page.locator('#overview-text-subnode').last().locator('img.text-icon-custom')).toHaveCount(2);
    await page.click('#btn-view-list');
    const list = page.locator('#admin-diff-container');
    await expect(list.locator('.diff-location-label')).toContainText('Custom Icons');
    await expect(list.locator('del')).toContainText(BOOMCAT);
    await expect(list.locator('ins').first()).toContainText(VESSEL);
    await expect(list.locator('img.text-icon-custom')).toHaveCount(2);
    expect(errors).toEqual([]);
});
