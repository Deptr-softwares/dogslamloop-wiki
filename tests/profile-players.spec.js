// Players to watch in a character's Profile card. The owner: "we will link notable players
// of that character here along with their social links", and their pick, typed: "In the
// Profile card, players' notes can be viewed by hovering over their name (like trivia)".
// Their links are addresses alone: the page names each by where it goes.
const { test, expect } = require('@playwright/test');
const { openReader, openEditor, deltas } = require('./helpers/frozen-page');
const { openOverseer, review } = require('./helpers/overseer');
const { answerYouTube } = require('./helpers/youtube');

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
        page_id: 'test_fighter', page_type: 'character', target_scope: 'profile', target_key: 'full', delta_payload: fighter({ players: [{ ...ONE, matches: [{ url: 'https://youtu.be/matchAAAA01', title: 'Grand final', author: 'JJS: MLG' }] }, TWO] }).profile,
    };
    await openOverseer(page, [rev], { test_fighter: fighter() }, { test_fighter: 'character' });
    await review(page);
    await expect(page.locator('.sbs-col-right .profile-player')).toHaveCount(2, { timeout: 15000 });
    await expect(page.locator('.sbs-col-right .profile-player-mlgs')).toHaveCount(1);
    await page.click('#btn-view-list');
    const added = page.locator('#admin-diff-container ins');
    await expect(added.first()).toContainText('Player One');
    await expect(added.first()).toContainText(ONE.urls[1]);
    await expect(added.first()).toContainText('Plays [b]safe[/b].');
    // A match is listed by its title; the card plays it.
    await expect(added.first()).toContainText('Matches: 1. Grand final');
});

// --- MLG MATCHES ---
// The owner: "make it a button similar to the social buttons under a player name but with
// the text "MLGs". Readers clicking on it will shift through the matches linked there".

const MATCH = (id, title, author) => ({ url: `https://www.youtube.com/watch?v=${id}`, title, author });
const [M1, M2, M3] = ['matchAAAA01', 'matchBBBB02', 'matchCCCC03'];

test('a player with MLG matches has an MLGs button that steps through them in the pop-up', async ({ page }) => {
    await answerYouTube(page);
    const matches = [MATCH(M1, 'Grand final', 'JJS: MLG'), { url: 'https://vimeo.com/123' }, MATCH(M2, 'Semi final', 'JJS: MLG'), MATCH(M3, '', '')];
    const errors = await openReader(page, { ...CROW, desc: fighter({ players: [{ ...ONE, matches }, TWO] }) });
    const [one, two] = [page.locator('.profile-player').nth(0), page.locator('.profile-player').nth(1)];
    await expect(one.locator('.profile-player-links > *')).toHaveText(['YouTube', 'TikTok', 'MLGs']);
    await expect(two.locator('.profile-player-mlgs')).toHaveCount(0);

    await one.getByRole('button', { name: 'Player One\'s MLGs' }).click();
    const modal = page.locator('#wiki-video-modal');
    const [previous, next] = [modal.getByRole('button', { name: 'PREVIOUS' }), modal.getByRole('button', { name: 'NEXT' })];
    const at = async (id, about, count) => {
        await expect(modal.locator('iframe')).toHaveAttribute('src', `https://www.youtube-nocookie.com/embed/${id}?autoplay=1`);
        await expect(modal.locator('iframe')).toHaveCount(1);
        await expect(modal.getByRole('link', { name: 'Watch on YouTube' })).toHaveAttribute('href', `https://www.youtube.com/watch?v=${id}`);
        await expect(modal.locator('.wiki-guide-count')).toHaveText(count);
        if (about) await expect(modal.locator('.wiki-guide-about')).toHaveText(about);
        else await expect(modal.locator('.wiki-guide-about')).toBeHidden();
    };
    await at(M1, 'Grand final · JJS: MLG', '1 of 3');
    await expect(previous).toBeDisabled();
    await next.click();
    await at(M2, 'Semi final · JJS: MLG', '2 of 3');
    await next.click();
    await at(M3, '', '3 of 3');
    await expect(next).toBeDisabled();
    await expect(previous, 'the keyboard keeps a place').toBeFocused();
    await previous.click();
    await at(M2, 'Semi final · JJS: MLG', '2 of 3');
    await page.keyboard.press('Escape');
    await expect(modal).toBeHidden();
    expect(errors).toEqual([]);
});

test('ten matches at most, and a match\'s words stay text', async ({ page }) => {
    await answerYouTube(page);
    // One that is not YouTube first: the ten are counted among those that play.
    const matches = [{ url: 'https://vimeo.com/1' }, ...Array.from({ length: 12 }, (_, i) => MATCH(`match${String(i).padStart(6, '0')}`, i ? `Match ${i}` : '<img src=x onerror="window.__xss=1">', 'JJS: MLG'))];
    const errors = await openReader(page, { ...CROW, desc: fighter({ players: [{ name: 'Many', matches }] }) });
    await page.getByRole('button', { name: 'Many\'s MLGs' }).click();
    const modal = page.locator('#wiki-video-modal');
    await expect(modal.locator('.wiki-guide-count')).toHaveText('1 of 10');
    await expect(modal.locator('.wiki-guide-about')).toHaveText('<img src=x onerror="window.__xss=1"> · JJS: MLG');
    expect(await page.evaluate(() => window.__xss)).toBeUndefined();
    expect(errors).toEqual([]);
});

for (const [name, notebook] of [['the new editor', true], ['the legacy editor', false]]) {
    test(`${name}: MLG matches are pasted as links, each titled by YouTube once`, async ({ page }) => {
        const asked = await answerYouTube(page, { [M1]: { title: 'Grand final', author: 'JJS: MLG' }, [M2]: { title: 'Semi final', author: 'JJS: MLG' } });
        const errors = await openEditor(page, { notebook, desc: fighter({ players: [{ name: 'Player One' }] }) });
        if (notebook) await page.locator('.profile-card .profile-stat-row').first().click();
        else await page.click('#overview-nav-profile');
        const form = page.locator('[data-profile-part="players"]');
        const field = form.getByLabel('MLG matches');
        await field.fill(`https://www.youtube.com/watch?v=${M1}\nhttps://vimeo.com/123\n`);
        await expect(form).toContainText('Not shown, as only a YouTube link plays here: https://vimeo.com/123');
        await field.fill(`https://www.youtube.com/watch?v=${M1}\nhttps://youtu.be/${M2}\n`);
        await expect(form).toContainText('Shown as: Grand final, Semi final');
        await field.fill(`https://www.youtube.com/watch?v=${M1}&t=10\nhttps://youtu.be/${M2}\n`);
        await expect(form).toContainText('Shown as: Grand final, Semi final');
        expect(asked.filter(url => url.includes('/oembed')), 'each video is asked about once').toHaveLength(2);
        const sent = await deltas(page);
        expect(sent).toHaveLength(1);
        expect(sent[0].payload.players).toEqual([{ name: 'Player One', matches: [
            { url: `https://www.youtube.com/watch?v=${M1}&t=10`, title: 'Grand final', author: 'JJS: MLG' },
            { url: `https://youtu.be/${M2}`, title: 'Semi final', author: 'JJS: MLG' },
        ] }]);
        expect(errors).toEqual([]);
    });
}

test('a match YouTube will not title is kept, and the form says why', async ({ page }) => {
    await answerYouTube(page);
    const errors = await openEditor(page, { notebook: false, desc: fighter({ players: [{ name: 'Player One' }] }) });
    await page.click('#overview-nav-profile');
    const form = page.locator('[data-profile-part="players"]');
    await form.getByLabel('MLG matches').fill(`https://youtu.be/${M3}`);
    await expect(form).toContainText('YouTube will not show this video here.');
    expect((await deltas(page))[0].payload.players).toEqual([{ name: 'Player One', matches: [{ url: `https://youtu.be/${M3}` }] }]);
    expect(errors).toEqual([]);
});
