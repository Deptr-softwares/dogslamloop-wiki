// The featured guide in a character's Profile card: the owner's "promo video section that
// link to a Youtube guide", their picks being the Profile card and a pop-up on the site.
// YouTube is answered here, never asked: what its real player and its real titles do was
// looked at by hand.
const { test, expect } = require('@playwright/test');
const { openReader, openEditor, deltas } = require('./helpers/frozen-page');
const { openOverseer, review } = require('./helpers/overseer');

const ID = 'N5Upx5g5v5M';
const GUIDE = { url: `https://youtu.be/${ID}?si=abc`, title: 'The complete guide', author: 'Some Channel' };
const words = (text) => ({ type: 'paragraph', content: [text], align: 'left' });
const fighter = (profile = {}, more = {}) => ({ profile: { stats: [{ label: 'HP', value: '100' }], image: '', ...profile }, overview: [words('Fights.')], strategy: [], extras: [], matchups: [], counterplay: [], ...more });
const CROW = { url: '/characters/Crow_charmer/index.html', pageId: 'crow_charmer' };
const DOT = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');

// Every address asked of YouTube, answered. `titles`: what its oembed says per id.
async function answerYouTube(page, titles = {}) {
    const asked = [];
    await page.route(/youtube|ytimg/, async (route) => {
        const url = route.request().url();
        if (!/^https:\/\/([\w.-]+\.)?(youtube(-nocookie)?\.com|ytimg\.com)\//.test(url)) return route.fallback();
        asked.push(url);
        if (url.includes('/oembed')) {
            const id = (url.match(/v%3D([\w-]{11})/) || [])[1];
            const said = titles[id];
            if (!said) return route.fulfill({ status: 404, body: 'Not Found' });
            await (said.wait || null);
            return route.fulfill({ json: { title: said.title, author_name: said.author }, headers: { 'access-control-allow-origin': '*' } });
        }
        return url.includes('ytimg') ? route.fulfill({ contentType: 'image/gif', body: DOT }) : route.fulfill({ contentType: 'text/html', body: '<p>player</p>' });
    });
    return asked;
}

test('the card shows the guide above Character Navigation, and only its picture is asked of YouTube until a click', async ({ page }) => {
    const asked = await answerYouTube(page);
    const errors = await openReader(page, { ...CROW, desc: fighter({ guide: GUIDE, trivia: ['A fact'] }) });
    const guide = page.locator('.profile-card .profile-guide');
    await expect(guide).toHaveAccessibleName('The complete guide Some Channel on YouTube');
    await expect(page.locator('.profile-card .profile-trivia-title, .profile-card .profile-pager-title')).toHaveText(['Trivia', 'Featured guide', 'Character Navigation']);
    await guide.scrollIntoViewIfNeeded();
    await expect.poll(() => asked).toEqual([`https://i.ytimg.com/vi/${ID}/hqdefault.jpg`]);

    await guide.click();
    const modal = page.locator('#wiki-video-modal');
    const player = modal.locator('iframe');
    await expect(player).toHaveAttribute('src', `https://www.youtube-nocookie.com/embed/${ID}?autoplay=1`);
    await expect(modal.getByRole('link', { name: 'Watch on YouTube' })).toHaveAttribute('href', `https://www.youtube.com/watch?v=${ID}`);
    const box = await player.boundingBox();
    expect(box.width).toBeGreaterThan(600);
    expect(box.width / box.height).toBeCloseTo(16 / 9, 1);

    // Closed, it stops: nothing of the player is left, and the focus is back on the guide.
    await page.keyboard.press('Escape');
    await expect(modal).toBeHidden();
    await expect(modal.locator('iframe')).toHaveCount(0);
    await expect(guide).toBeFocused();
    expect(errors).toEqual([]);
});

test('the pop-up fits a phone, the player and its link both', async ({ page }) => {
    await answerYouTube(page);
    for (const [width, height] of [[390, 844], [844, 390]]) {
        await page.setViewportSize({ width, height });
        await openReader(page, { ...CROW, desc: fighter({ guide: GUIDE }) });
        await page.locator('.profile-guide').click();
        for (const part of ['iframe', 'a', '.wiki-video-modal-close']) {
            const box = await page.locator(`#wiki-video-modal ${part}`).boundingBox();
            expect(box.x, part).toBeGreaterThanOrEqual(0);
            expect(box.x + box.width, part).toBeLessThanOrEqual(width);
            expect(box.y, part).toBeGreaterThanOrEqual(0);
            expect(box.y + box.height, part).toBeLessThanOrEqual(height);
        }
        await page.unrouteAll({ behavior: 'ignoreErrors' });
        await answerYouTube(page);
    }
});

test('an awakening with a card of its own shows the character\'s guide until it has its own', async ({ page }) => {
    await answerYouTube(page);
    const frame = { modes: [{ id: 'base', label: 'Base Kit' }, { id: 'one', label: 'First' }, { id: 'two', label: 'Second' }], m1s: [], skills: [], specials: [], modeData: {} };
    const own = { stats: [{ label: 'HP', value: '200' }], image: '' };
    const desc = fighter({ guide: GUIDE }, { modeData: { one: { profile: own, overview: [] }, two: { profile: { ...own, guide: { ...GUIDE, title: 'Second\'s guide' } }, overview: [] } } });
    await openReader(page, { ...CROW, desc, frame });
    const title = page.locator('.profile-guide-title');
    await expect(title).toHaveText('The complete guide');
    for (const [chip, text] of [['First', 'The complete guide'], ['Second', 'Second\'s guide']]) {
        await page.locator('#character-mode-bar .character-mode-chip', { hasText: chip }).click();
        await expect(page.locator('.profile-stat-val')).toHaveText('200');
        await expect(title).toHaveText(text);
    }
});

test('what people wrote is text, and a link that is not YouTube\'s draws nothing', async ({ page }) => {
    const asked = await answerYouTube(page);
    const errors = await openReader(page, { ...CROW, desc: fighter({ guide: { url: GUIDE.url, title: '<img src=x onerror=alert(1)>', author: '<b>x</b>' } }) });
    await expect(page.locator('.profile-guide-title')).toHaveText('<img src=x onerror=alert(1)>');
    await expect(page.locator('.profile-guide img, .profile-guide b')).toHaveCount(1);
    const drawn = await page.evaluate(() => ['javascript:alert(1)', 'https://evil.test/N5Upx5g5v5M', 'N5Upx5g5v5M"onload=x', '', null, { a: 1 }]
        .map(url => window.profileCard({ guide: { url } }).querySelectorAll('.profile-guide').length));
    expect(drawn).toEqual([0, 0, 0, 0, 0, 0]);
    const ids = await page.evaluate(id => [`https://www.youtube.com/watch?v=${id}`, `https://m.youtube.com/watch?app=desktop&v=${id}&t=3`, `https://youtu.be/${id}`, `https://www.youtube.com/shorts/${id}`,
        `https://www.youtube.com/live/${id}?x=1`, `https://www.youtube.com/embed/${id}`, ` ${id} `].map(window.youTubeId), ID);
    expect(new Set(ids)).toEqual(new Set([ID]));
    expect(asked.filter(u => !u.includes('ytimg'))).toEqual([]);
    expect(errors).toEqual([]);
});

// --- THE EDITORS ---

const openForm = async (page, notebook) => {
    if (notebook) await page.locator('.profile-card .profile-stat-row').first().click();
    else await page.click('#overview-nav-profile');
    await expect(page.locator('.guide-players').getByLabel('YouTube link')).toBeVisible();
    return page.locator('.guide-players');
};

for (const [name, notebook] of [['the new editor', true], ['the legacy editor', false]]) {
    test(`${name}: a pasted link fills in its title and channel, and goes out with the Profile card`, async ({ page }) => {
        const asked = await answerYouTube(page, { [ID]: { title: 'From YouTube', author: 'Their Channel' } });
        const errors = await openEditor(page, { notebook, desc: fighter({ trivia: ['A fact'] }) });
        const form = await openForm(page, notebook);
        await form.getByLabel('YouTube link').fill('https://example.com/a-guide');
        await expect(form).toContainText('Not a YouTube link, so nothing shows yet.');
        expect(await page.evaluate(() => window.editorMasterDescData.profile.guide)).toBeUndefined();

        await form.getByLabel('YouTube link').fill(GUIDE.url);
        await expect(form.getByLabel('Title')).toHaveValue('From YouTube');
        await expect(form.getByLabel('Channel')).toHaveValue('Their Channel');
        expect(asked.filter(u => u.includes('oembed'))).toHaveLength(1);
        // Saved as it came, with nothing more typed.
        expect(await page.evaluate(() => window.editorMasterDescData.profile.guide)).toEqual({ url: GUIDE.url, title: 'From YouTube', author: 'Their Channel' });
        await form.getByLabel('Title').fill('A better title');
        const guide = { url: GUIDE.url, title: 'A better title', author: 'Their Channel' };
        if (notebook) await page.locator('.nb-form.nb-open .nb-done').click();
        await expect(page.locator(notebook ? '#tab-overview .profile-guide-title' : '.live-preview-pane .profile-guide-title')).toHaveText('A better title');
        const sent = await deltas(page);
        expect(sent).toHaveLength(1);
        expect(sent[0]).toMatchObject({ scope: 'profile', key: 'full', payload: { guide, trivia: ['A fact'] } });

        // Opened again and emptied, it is as if there had never been one.
        const again = await openForm(page, notebook);
        await expect(again.getByLabel('Title')).toHaveValue('A better title');
        await again.getByLabel('YouTube link').fill('');
        expect(await deltas(page)).toEqual([]);
        expect(errors).toEqual([]);
    });
}

test('a video YouTube will not show says so, keeps the link, and drops the last one\'s title', async ({ page }) => {
    await answerYouTube(page);
    await openEditor(page, { notebook: false, desc: fighter({ guide: GUIDE }) });
    const form = await openForm(page, false);
    await form.getByLabel('YouTube link').fill('https://youtu.be/AAAAAAAAAAA');
    await expect(form).toContainText('YouTube will not show this video here.');
    await expect(form.getByLabel('Title')).toHaveValue('');
    expect(await page.evaluate(() => window.editorMasterDescData.profile.guide)).toEqual({ url: 'https://youtu.be/AAAAAAAAAAA', title: '', author: '' });
});

test('two links pasted one after the other end with the second one\'s title, whichever answers last', async ({ page }) => {
    let answerFirst;
    const wait = new Promise((resolve) => { answerFirst = resolve; });
    await answerYouTube(page, { AAAAAAAAAAA: { title: 'First', author: 'A', wait }, BBBBBBBBBBB: { title: 'Second', author: 'B' } });
    await openEditor(page, { notebook: false, desc: fighter() });
    const form = await openForm(page, false);
    await form.getByLabel('YouTube link').fill('https://youtu.be/AAAAAAAAAAA');
    await form.getByLabel('YouTube link').fill('https://youtu.be/BBBBBBBBBBB');
    await expect(form.getByLabel('Title')).toHaveValue('Second');
    const late = page.waitForResponse(/AAAAAAAAAAA/);
    answerFirst();
    await (await late).finished();
    await page.evaluate(() => new Promise(requestAnimationFrame));
    await expect(form.getByLabel('Title')).toHaveValue('Second');
});

test('a reviewer sees the link itself, not only the title it claims', async ({ page }) => {
    await answerYouTube(page);
    const rev = {
        id: '00000000-0000-4000-8000-000000000001', status: 'pending', author_id: 'u-author', author_name: 'Someone', created_at: '2026-12-18T10:00:00Z',
        is_delta: true, qa_metadata: { changelog: 'A guide.', confidence: 'high', evidence: '' }, supporters: [], opposers: [], ticket_chat: [],
        page_id: 'test_fighter', page_type: 'character', target_scope: 'profile', target_key: 'full', delta_payload: fighter({ guide: GUIDE }).profile,
    };
    await openOverseer(page, [rev], { test_fighter: fighter() }, { test_fighter: 'character' });
    await review(page);
    await expect(page.locator('.sbs-col-right .profile-guide-title')).toHaveText('The complete guide', { timeout: 15000 });
    await page.click('#btn-view-list');
    const added = page.locator('#admin-diff-container ins');
    await expect(added).toContainText(GUIDE.url);
    await expect(added).toContainText('Some Channel');
});
