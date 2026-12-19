// Players to watch in a character's Profile card. The owner: "we will link notable players
// of that character here along with their social links", and their pick, typed: "In the
// Profile card, players' notes can be viewed by hovering over their name (like trivia)".
// Their links are addresses alone: the page names each by where it goes.
const { test, expect } = require('@playwright/test');
const { openReader, openEditor, deltas } = require('./helpers/frozen-page');
const { openOverseer, review } = require('./helpers/overseer');

const words = (text) => ({ type: 'paragraph', content: [text], align: 'left' });
const fighter = (profile = {}, more = {}) => ({ profile: { stats: [{ label: 'HP', value: '100' }], image: '', ...profile }, overview: [words('Fights.')], strategy: [], extras: [], matchups: [], counterplay: [], ...more });
const CROW = { url: '/characters/Crow_charmer/index.html', pageId: 'crow_charmer' };
const FACE = '/medias/images/BoomcatIcon.webp';
const ONE = { name: 'Player One', note: 'Plays [b]safe[/b].', urls: ['https://www.youtube.com/@one', 'https://www.tiktok.com/@one'] };
const TWO = { name: 'two', avatar: FACE };

test('each player has a face, a name and links named by where they go, and the note is in a tooltip like Trivia\'s', async ({ page }) => {
    const errors = await openReader(page, { ...CROW, desc: fighter({ players: [ONE, TWO], trivia: ['A fact'] }) });
    const players = page.locator('.profile-card .profile-player');
    await expect(players).toHaveCount(2);
    await expect(page.locator('.profile-card .profile-trivia-title, .profile-card .profile-pager-title')).toHaveText(['Trivia', 'Players to watch', 'Character Navigation']);
    await expect(players.nth(0).locator('.profile-player-face')).toHaveText('P');
    await expect(players.nth(0).locator('a')).toHaveText(['YouTube', 'TikTok']);
    await expect(players.nth(0).getByRole('link', { name: 'Player One on TikTok' })).toHaveAttribute('href', 'https://www.tiktok.com/@one');
    await expect(players.nth(0).locator('a').first()).toHaveAttribute('rel', 'noopener noreferrer');
    await expect(players.nth(1).locator('img')).toHaveAttribute('src', FACE);
    await expect(players.nth(1).locator('a, [data-tip]')).toHaveCount(0);

    const tip = page.locator('#wiki-frame-tooltip');
    await expect(players.nth(0)).not.toContainText('[b]');
    await expect(players.nth(0).locator('.profile-trivia-tip'), 'the note is not in the card').toBeHidden();
    await players.nth(0).locator('.profile-player-name').hover();
    await expect(tip).toBeVisible();
    await expect(tip).toHaveText('Plays safe.');
    await expect(tip.locator('b, strong, .sc-b, [style*="bold"]').first()).toHaveText('safe');
    await page.keyboard.press('Escape');
    await expect(tip).toBeHidden();
    await players.nth(0).locator('.profile-player-name').focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expect(tip, 'and for the keyboard').toHaveText('Plays safe.');
    expect(errors).toEqual([]);
});

test.describe('on a phone', () => {
    test.use({ hasTouch: true, viewport: { width: 360, height: 780 } });
    test('a tap on the name opens the note, and the links can be tapped apart', async ({ page }) => {
        const many = { ...ONE, name: 'A player with a very long name indeed', urls: [...ONE.urls, 'https://www.twitch.tv/one', 'https://discord.gg/one'] };
        await openReader(page, { ...CROW, desc: fighter({ players: [many] }) });
        const player = page.locator('.profile-player');
        await player.locator('.profile-player-name').tap();
        await expect(page.locator('#wiki-frame-tooltip')).toHaveText('Plays safe.');
        const boxes = await player.locator('a').evaluateAll(els => els.map(el => { const r = el.getBoundingClientRect(); return { right: r.right, height: r.height }; }));
        expect(boxes).toHaveLength(4);
        boxes.forEach(b => { expect(b.height).toBeGreaterThanOrEqual(24); expect(b.right).toBeLessThanOrEqual(360); });
    });
});

test('a link is named by its real address, and what is no link is left out', async ({ page }) => {
    const errors = await openReader(page, { ...CROW, desc: fighter({ players: [
        null, { name: '  ' }, { name: '<img src=x onerror=alert(1)>', note: '<b>x</b>', avatar: 'javascript:alert(1)', urls: ['javascript:alert(1)', 'javascript://youtube.com/%0Aalert(1)', 'https://youtube.com@evil.test/x', 'https://notyoutube.com/x', '"><img src=x>', 'https://m.youtube.com/@a"onclick="x'] },
    ] }) });
    const player = page.locator('.profile-player');
    await expect(player).toHaveCount(1);
    await expect(player.locator('a')).toHaveText(['evil.test', 'notyoutube.com', 'YouTube']);
    await expect(player.locator('a[onclick], img, b')).toHaveCount(0);
    await expect(player.locator('.profile-player-face')).toHaveText('<');
    expect(errors).toEqual([]);
});

test('a name that is also a character\'s stays a name, and its links stay whole', async ({ page }) => {
    await openReader(page, { ...CROW, desc: fighter({ players: [{ name: 'Vessel', note: 'Beats Vessel.', urls: ['https://www.youtube.com/@Vessel-5f'] }] }) });
    const player = page.locator('.profile-player');
    await expect(player.locator('.profile-player-links a')).toHaveAttribute('href', 'https://www.youtube.com/@Vessel-5f');
    await expect(player.locator('.profile-trivia-tip .sc-char'), 'the note is page text').toHaveCount(1);
    await expect(player.locator('.profile-player-name > .sc-char, .profile-player-links .sc-auto')).toHaveCount(0);
});

test('five at most, four links each, and an awakening without its own shows the character\'s', async ({ page }) => {
    const frame = { modes: [{ id: 'base', label: 'Base Kit' }, { id: 'one', label: 'First' }], m1s: [], skills: [], specials: [], modeData: {} };
    const players = [1, 2, 3, 4, 5, 6].map(n => ({ name: `P${n}`, urls: [1, 2, 3, 4, 5].map(i => `https://x.com/p${n}/${i}`) }));
    await openReader(page, { ...CROW, frame, desc: fighter({ players }, { modeData: { one: { profile: { stats: [{ label: 'HP', value: '200' }], image: '' }, overview: [] } } }) });
    await expect(page.locator('.profile-player')).toHaveCount(5);
    await expect(page.locator('.profile-player').first().locator('a')).toHaveCount(4);
    await page.locator('#character-mode-bar .character-mode-chip', { hasText: 'First' }).click();
    await expect(page.locator('.profile-stat-val')).toHaveText('200');
    await expect(page.locator('.profile-player')).toHaveCount(5);
});

// --- THE EDITORS ---

for (const [name, notebook] of [['the new editor', true], ['the legacy editor', false]]) {
    test(`${name}: a player is added, shown and taken away, with the Profile card`, async ({ page }) => {
        const errors = await openEditor(page, { notebook, desc: fighter() });
        const open = async () => {
            if (notebook) await page.locator('.profile-card .profile-stat-row').first().click();
            else await page.click('#overview-nav-profile');
            await expect(page.locator('.guide-players-add')).toBeVisible();
        };
        await open();
        const form = page.locator('[data-profile-part="players"]');
        await form.locator('.guide-players-add').click();
        await expect(form.getByLabel('Name')).toBeFocused();
        await form.getByLabel('Note').fill(ONE.note);
        expect(await deltas(page), 'a player with no name is nobody yet').toEqual([]);
        await form.getByLabel('Name').fill('Player One');
        await form.getByLabel('Links').fill('youtube.com/@one\n');
        await expect(form).toContainText('Not shown, as only an http or https address links: youtube.com/@one');
        await form.getByLabel('Links').fill(`${ONE.urls.join('\n')}\n`);
        await expect(form).toContainText('Shown as: YouTube, TikTok');
        // The Media Library hands the picture over.
        await page.evaluate(() => { window.openMediaLibrary = () => {}; });
        await form.getByRole('button', { name: 'Pick from Media Library' }).click();
        await page.evaluate(src => window.mediaPickHandler(src), FACE);
        await expect(form.getByLabel('Picture')).toHaveValue(FACE);

        const sent = await deltas(page);
        expect(sent).toHaveLength(1);
        expect(sent[0]).toMatchObject({ scope: 'profile', key: 'full', payload: { players: [{ ...ONE, avatar: FACE }] } });
        if (notebook) await page.locator('.nb-form.nb-open .nb-done').click();
        await expect(page.locator(notebook ? '#tab-overview .profile-player-name' : '.live-preview-pane .profile-player-name')).toContainText('Player One');

        await open();
        await form.getByRole('button', { name: 'Remove' }).click();
        await page.click('#editor-modal-cancel');
        await expect(form.getByLabel('Name')).toHaveValue('Player One');
        await form.getByRole('button', { name: 'Remove' }).click();
        await page.click('#editor-modal-confirm');
        await expect(form.getByLabel('Name')).toHaveCount(0);
        expect(await deltas(page)).toEqual([]);
        expect(errors).toEqual([]);
    });
}

test('the form stops at five players, and the legacy editor\'s Undo brings one back', async ({ page }) => {
    await openEditor(page, { notebook: false, desc: fighter({ players: [1, 2, 3, 4, 5].map(n => ({ name: `P${n}` })) }) });
    await page.click('#overview-nav-profile');
    const form = page.locator('[data-profile-part="players"]');
    await expect(form.getByLabel('Name')).toHaveCount(5);
    await expect(form.locator('.guide-players-add')).toBeDisabled();
    await form.getByRole('button', { name: 'Remove' }).first().click();
    await page.click('#editor-modal-confirm');
    await expect(form.getByLabel('Name')).toHaveCount(4);
    const undo = page.locator('[data-form-undo]');
    await expect(undo).toBeEnabled();
    await undo.click();
    await expect(form.getByLabel('Name')).toHaveCount(5);
    expect(await deltas(page)).toEqual([]);
});

test('Find & Replace changes a player\'s note and never their address', async ({ page }) => {
    await openEditor(page, { notebook: false, desc: fighter({ players: [{ name: 'One', note: 'zoning player', urls: ['https://x.com/zoning'], avatar: '/zoning.webp' }], guide: { url: 'https://youtu.be/zoning12345', title: 'A zoning guide', author: 'zoning' } }) });
    await page.locator('#btn-find-replace').click();
    await page.locator('#find-input').fill('zoning');
    await page.locator('#replace-input').fill('X');
    await page.locator('.find-replace-row').first().waitFor();
    await page.locator('#find-replace-all').click();
    await page.locator('#editor-modal-confirm').click();
    const profile = () => page.evaluate(() => window.editorMasterDescData.profile);
    await expect.poll(async () => (await profile()).players[0].note).toBe('X player');
    const after = await profile();
    expect(after.players[0]).toEqual({ name: 'One', note: 'X player', urls: ['https://x.com/zoning'], avatar: '/zoning.webp' });
    expect(after.guide).toEqual({ url: 'https://youtu.be/zoning12345', title: 'A X guide', author: 'zoning' });
});

test('a reviewer reads a new player\'s links and note, not the name alone', async ({ page }) => {
    const rev = {
        id: '00000000-0000-4000-8000-000000000001', status: 'pending', author_id: 'u-author', author_name: 'Someone', created_at: '2026-12-18T10:00:00Z',
        is_delta: true, qa_metadata: { changelog: 'Players.', confidence: 'high', evidence: '' }, supporters: [], opposers: [], ticket_chat: [],
        page_id: 'test_fighter', page_type: 'character', target_scope: 'profile', target_key: 'full', delta_payload: fighter({ players: [ONE, TWO] }).profile,
    };
    await openOverseer(page, [rev], { test_fighter: fighter() }, { test_fighter: 'character' });
    await review(page);
    await expect(page.locator('.sbs-col-right .profile-player')).toHaveCount(2, { timeout: 15000 });
    await page.click('#btn-view-list');
    const added = page.locator('#admin-diff-container ins');
    await expect(added.first()).toContainText('Player One');
    await expect(added.first()).toContainText(ONE.urls[1]);
    await expect(added.first()).toContainText('Plays [b]safe[/b].');
});
