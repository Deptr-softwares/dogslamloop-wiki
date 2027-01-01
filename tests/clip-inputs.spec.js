// The input indicator in the video pop-up (owner, v1.4: "Videos can have an optional
// input indicator in them"): Keys, History and Route together, one Inputs button that
// hides them, and a key mark on a clip that has inputs, wherever the page shows it.
//
// Every page reads the data written below, and every clip is one committed file.
const { test, expect } = require('@playwright/test');
const { CLIP, serveClips } = require('./helpers/clip');

const SPACED = 'https://clips.test/__clip__/a%20spaced%20name.webm';
const PLAIN = 'https://clips.test/__clip__/plain.webm';
// In frames, 60 a second: two taps, Space + M1, then 1 held with R pressed inside it.
const INPUTS = [['M1', 5, 11], ['M1', 30, 36], ['Space', 50, 60], ['M1', 53, 59], ['1', 70, 120], ['R', 90, 96]];
const video = (src) => ({ type: 'video', src, align: 'center', width: '50%' });
const card = (title, address) => ({ type: 'theorybox', title, sequence: ['M1'], video: address, content: [] });
const DESC = {
    // The same clip as a loop, then written with a ?query on a card; and one without inputs.
    overview: [video(CLIP), card('Bread and butter', `${CLIP}?v=2`), video(PLAIN), card('Plain', PLAIN)],
    matchups: [], counterplay: [],
    gallery: [{ name: 'Spaced', src: 'https://clips.test/__clip__/a spaced name.webm', note: '', tags: [] }],
    clipInputs: { [CLIP]: INPUTS, [SPACED]: [['G', 0, 20]] },
    modeData: { shrine: { overview: [video(CLIP)] } },
};
const FRAME = {
    modes: [{ id: 'base', label: 'Base Kit' }, { id: 'shrine', label: 'Shrine' }],
    m1s: [], skills: [{ id: 's1', name: 'Swarm', media: { src: CLIP, type: 'video' }, stats: [{ label: 'Damage', value: '10' }] }], specials: [],
    modeData: { shrine: { m1s: [], skills: [], specials: [] } },
};

async function open(page, { url = '/characters/Boomcat/index.html', desc = DESC } = {}) {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await serveClips(page);
    await page.route('**/rest/v1/page_data*', route => route.fulfill({
        status: 200, contentType: 'application/json',
        body: JSON.stringify({ page_id: 'any', desc_data: desc, frame_data: FRAME, tab_settings: null }),
    }));
    await page.goto(url, { waitUntil: 'networkidle' });
    return errors;
}

const modal = (page) => page.locator('#wiki-video-modal');
const keys = (page) => modal(page).locator('.clip-keys .clip-key');
const steps = (page) => modal(page).locator('.clip-step');
async function watch(page, button = page.locator('#tab-overview .wiki-clip-open').first()) {
    await button.click();
    await expect(modal(page).locator('video')).toBeVisible();
}
// Stopped on one frame, as a step or a click on the bar leaves it. A clip already on
// that frame does not seek, so no seeked comes: showClipFrame says which.
async function showFrame(page, frame) {
    await modal(page).locator('video').evaluate((v, f) => new Promise((resolve) => {
        const go = () => {
            v.pause();
            v.addEventListener('seeked', resolve, { once: true });
            if (!window.showClipFrame(v, f)) resolve();
        };
        if (v.readyState) go(); else v.addEventListener('loadedmetadata', go, { once: true });
    }), frame);
}
// Lit as a reader sees it: filled with its own colour.
const lit = (page) => keys(page).evaluateAll(caps => caps.filter((cap) => {
    const s = getComputedStyle(cap);
    return s.backgroundColor === s.borderTopColor && s.opacity === '1';
}).map(cap => cap.textContent));
const marked = (button) => button.evaluate(el => getComputedStyle(el, '::after').content !== 'none');

test('a clip with inputs carries the key mark everywhere the page shows it, and one without carries none', async ({ page }) => {
    const errors = await open(page);
    const loops = page.locator('#tab-overview .wiki-clip-open');
    const watches = page.locator('#tab-overview .wiki-video-btn');
    await expect(loops).toHaveCount(2);
    await expect(watches).toHaveCount(2);
    for (const [button, has, name] of [
        [loops.nth(0), true, 'Open in player, with inputs'], [loops.nth(1), false, 'Open in player'],
        [watches.nth(0), true, 'Watch, with inputs'], [watches.nth(1), false, 'Watch'],
    ]) {
        await expect(button).toHaveAccessibleName(name);
        expect(await marked(button), name).toBe(has);
    }
    await expect(loops.nth(1), 'the corner button keeps its tooltip').toHaveAttribute('data-tip', 'Open in player');

    await page.locator('#nav-skills').click();
    await expect(page.locator('#tab-skills .wiki-clip-open')).toHaveAccessibleName('Open in player, with inputs');
    await page.locator('#nav-gallery').click();
    await expect(page.locator('#tab-gallery .wiki-clip-open'), 'a space in the address is the same clip as %20')
        .toHaveAccessibleName('Open in player, with inputs');
    expect(errors).toEqual([]);
});

test('Keys lights what is held on the frame shown, and nothing else', async ({ page }) => {
    const errors = await open(page);
    await watch(page);
    await expect(keys(page)).toHaveText(['M1', '1', 'R', 'Space']);
    // Frame 5 twice: a clip already on the frame asked for does not seek.
    for (const [frame, down] of [[0, []], [5, ['M1']], [5, ['M1']], [10, ['M1']], [11, []], [54, ['M1', 'Space']], [92, ['1', 'R']], [96, ['1']], [120, []]]) {
        await showFrame(page, frame);
        await expect.poll(() => lit(page), `frame ${frame}`).toEqual(down);
    }
    expect(errors).toEqual([]);
});

test('History lists the presses so far, the last six, with how long one has been held', async ({ page }) => {
    await open(page);
    await watch(page);
    const rows = modal(page).locator('.clip-history > div');
    await showFrame(page, 31);
    await expect(rows).toHaveText(['M1', 'M1']);
    await showFrame(page, 92);
    await expect(rows).toHaveText(['M1', 'M1', 'Space', 'M1', '122f', 'R']);
    await showFrame(page, 130);
    await expect(rows.nth(4)).toHaveText('150f');
    await showFrame(page, 0);
    await expect(rows, 'the clip started over').toHaveCount(0);
});

test('History keeps the last six however many there were', async ({ page }) => {
    const ten = ['M1', '1', '2', '3', '4', 'R', 'Q', 'F', 'Space', 'G'].map((key, i) => [key, i * 10, i * 10 + 5]);
    await open(page, { desc: { ...DESC, clipInputs: { [CLIP]: ten } } });
    await watch(page);
    await showFrame(page, 97);
    await expect(modal(page).locator('.clip-history > div')).toHaveText(['4', 'R', 'Q', 'F', 'Space', 'G']);
});

test('Route has every input in order, outlines the one on screen, and goes to the one clicked', async ({ page }) => {
    await open(page);
    await watch(page);
    await expect(steps(page)).toHaveText(['M1', 'M1', 'Space+M1', '1held 50f', 'R']);
    await showFrame(page, 92);
    const now = modal(page).locator('.clip-step[aria-current="step"]');
    await expect(now).toHaveText('R');
    await steps(page).nth(3).click();
    await expect.poll(() => modal(page).locator('video').evaluate(v => window.clipFrame(v))).toBe(70);
    await expect(now).toHaveText('1held 50f');
});

// A step stayed filled from its first frame until the next step, so a tap looked held
// through the gap after it, while Keys and History had let go.
test('a key on Route fills only on the frames it is down, and the outline stays on the step until the next starts', async ({ page }) => {
    const errors = await open(page);
    await watch(page);
    const routeNow = () => steps(page).evaluateAll(buttons => buttons.map((b) => {
        const caps = [...b.querySelectorAll('.clip-key')].map((cap) => {
            const s = getComputedStyle(cap);
            const filled = s.backgroundColor === s.borderTopColor && s.opacity === '1';
            return `${cap.textContent}${filled ? ' down' : ''}${s.outlineStyle === 'solid' && s.outlineColor === getComputedStyle(b).color ? ' outlined' : ''}`;
        });
        return caps.join('+');
    }));
    // M1 5-11, M1 30-36, Space 50-60 with M1 53-59, 1 70-120 with R 90-96.
    for (const [frame, route] of [
        [8, ['M1 down outlined', 'M1', 'Space+M1', '1', 'R']],
        [20, ['M1 outlined', 'M1', 'Space+M1', '1', 'R']],
        [55, ['M1', 'M1', 'Space down outlined+M1 down outlined', '1', 'R']],
        [59, ['M1', 'M1', 'Space down outlined+M1 outlined', '1', 'R']],
        [92, ['M1', 'M1', 'Space+M1', '1 down', 'R down outlined']],
        [100, ['M1', 'M1', 'Space+M1', '1 down', 'R outlined']],
    ]) {
        await showFrame(page, frame);
        await expect.poll(routeNow, `frame ${frame}`).toEqual(route);
    }
    expect(errors).toEqual([]);
});

test('Keys, History and Route follow the clip as it plays', async ({ page }) => {
    await open(page);
    await watch(page);
    await expect(keys(page).first()).toBeVisible();
    await expect.poll(() => lit(page), { intervals: [30], timeout: 10000 }).toContain('1');
    await expect.poll(() => lit(page), { intervals: [30], timeout: 10000 }).toEqual([]);
});

test('the Inputs button hides all three, and the next clip and the next visit remember it', async ({ page }) => {
    await open(page);
    await watch(page);
    const toggle = () => modal(page).getByRole('button', { name: 'Inputs', exact: true });
    const parts = [keys(page).first(), modal(page).locator('.clip-history'), steps(page).first()];
    await showFrame(page, 92);
    for (const part of parts) await expect(part).toBeVisible();
    await toggle().click();
    await expect(toggle()).toHaveAttribute('aria-pressed', 'false');
    for (const part of parts) await expect(part).toBeHidden();

    await page.reload({ waitUntil: 'networkidle' });
    await watch(page);
    await expect(toggle()).toHaveAttribute('aria-pressed', 'false');
    await expect(steps(page).first()).toBeHidden();
    await toggle().click();
    await expect(steps(page).first()).toBeVisible();
    await modal(page).locator('.wiki-video-modal-close').click();
    await watch(page);
    await expect(steps(page).first()).toBeVisible();
});

test('a clip without inputs opens as before and loads none of the indicator', async ({ page }) => {
    const asked = [];
    page.on('request', r => { if (/clip[-_]inputs/.test(r.url())) asked.push(r.url()); });
    await open(page);
    await watch(page, page.locator('#tab-overview .wiki-clip-open').nth(1));
    await showFrame(page, 92);
    await expect(modal(page).getByRole('button', { name: 'Inputs', exact: true })).toHaveCount(0);
    await expect(modal(page).locator('.clip-key')).toHaveCount(0);
    expect(asked).toEqual([]);
});

test('the indicator draws whichever of its files arrives first', async ({ page }) => {
    await page.route('**/js/pages/core/video_player.js*', async (route) => {
        await page.waitForFunction(() => typeof window.showClipInputs === 'function' && typeof window.dressPlayer !== 'function');
        await route.fallback();
    });
    await open(page);
    await watch(page);
    await expect(keys(page)).toHaveText(['M1', '1', 'R', 'Space']);
});

test('a player that cannot load says so and leaves the browser\'s own, and the clip still plays', async ({ page }) => {
    await page.route('**/js/pages/core/clip_inputs.js*', r => r.abort());
    await open(page);
    await watch(page);
    await expect(modal(page).getByText('The player could not be loaded, so this is your browser\'s own.')).toBeVisible();
    expect(await modal(page).locator('video').evaluate(v => v.controls)).toBe(true);
    await expect.poll(() => modal(page).locator('video').evaluate(v => v.currentTime)).toBeGreaterThan(0);
});

test('an input that is not a key, a frame or a press is never drawn', async ({ page }) => {
    const bad = [['<img src=x onerror=alert(1)>', 1, 5], ['M1', 5, 5], ['M1', -3, 5], ['1', '2', 9], ['2', 1.5, 9], 'M1', null, ['R', 8, 14]];
    const errors = await open(page, { desc: { ...DESC, clipInputs: { [CLIP]: bad } } });
    await watch(page);
    await expect(keys(page)).toHaveText(['R']);
    await expect(steps(page)).toHaveText(['R']);
    expect(await modal(page).locator('img').count()).toBe(0);
    expect(errors).toEqual([]);
});

test('an awakening shows the same inputs, and so does a system page', async ({ page }) => {
    await open(page);
    await page.locator('.character-mode-chip', { hasText: 'Shrine' }).click();
    const loop = page.locator('#tab-overview .wiki-clip-open');
    await expect(loop).toHaveCount(1);
    await expect(loop).toHaveAccessibleName('Open in player, with inputs');

    await open(page, {
        url: '/systems/framedata/index.html',
        desc: { tabs: [{ tabId: 'one', tabLabel: 'One', sections: [{ sectionTitle: 'Clips', blocks: [video(CLIP)] }] }], clipInputs: DESC.clipInputs },
    });
    await watch(page, page.locator('main .wiki-clip-open').first());
    await expect(steps(page)).toHaveCount(5);
});

// The editor's page re-points the palette's own black and white on a light theme.
for (const url of ['/characters/Boomcat/index.html', '/edit.html?playground']) {
    test(`every key reads on its own ground in every theme, up and down: ${url}`, async ({ page }) => {
        const ids = ['M1', '1', '2', '3', '4', 'R', 'Q', 'F', 'Space', 'Shift', 'G', 'W', 'A', 'S', 'D'];
        await open(page, { url });
        await page.evaluate(([clip, list]) => window.openWikiVideoModal(clip, list), [CLIP, ids.map((id, i) => [id, i, i + 40])]);
        await expect(keys(page)).toHaveText(ids);
        await showFrame(page, 39);
        const { faint, themes } = await page.evaluate(() => {
            // A colour as the canvas paints it, over white when it lets some through.
            const g = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
            const light = (color) => {
                g.fillStyle = '#fff'; g.fillRect(0, 0, 1, 1); g.fillStyle = color; g.fillRect(0, 0, 1, 1);
                const [r, gr, b] = Array.from(g.getImageData(0, 0, 1, 1).data).map((v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
                return 0.2126 * r + 0.7152 * gr + 0.0722 * b;
            };
            const ratio = (a, b) => { const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
            const faint = [];
            const check = (el, what) => {
                const s = getComputedStyle(el);
                const is = ratio(s.color, s.backgroundColor);
                if (is < 4.5) faint.push(`${what} ${is.toFixed(1)}`);
            };
            const themes = Object.keys(window.siteSettings.THEMES);
            themes.forEach((theme) => {
                window.siteSettings.set('theme', theme);
                document.querySelectorAll('.clip-keys .clip-key').forEach(cap => [false, true].forEach((down) => {
                    cap.classList.toggle('is-down', down);
                    check(cap, `${theme} ${cap.textContent} ${down ? 'down' : 'up'}`);
                }));
                check(document.querySelector('.clip-history small'), `${theme} how long`);
                check(document.querySelector('.clip-step[aria-current] > .clip-key'), `${theme} the step on screen`);
            });
            return { faint, themes };
        });
        expect(themes).toContain('light');
        expect(faint).toEqual([]);
    });
}

test('on a phone the indicator stays inside the video and its parts never overlap', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const many = Array.from({ length: 30 }, (_, i) => [['M1', '1', '2', '3', '4', 'R', 'Q', 'F', 'Space', 'Shift'][i % 10], i * 4, i * 4 + 3]);
    await open(page, { desc: { ...DESC, clipInputs: { [CLIP]: many } } });
    await watch(page);
    await showFrame(page, 130);
    const box = async (sel) => modal(page).locator(sel).boundingBox();
    const [stage, history, caps, route, bar] = [await box('.wiki-player-stage'), await box('.clip-history'), await box('.clip-keys'), await box('.clip-route'), await box('.wiki-player-controls')];
    expect(caps.x + caps.width).toBeLessThanOrEqual(stage.x + stage.width);
    expect(history.y).toBeGreaterThanOrEqual(stage.y);
    expect(history.y + history.height, 'History ends above Keys').toBeLessThanOrEqual(caps.y);
    expect(route.y).toBeGreaterThanOrEqual(stage.y + stage.height);
    expect(route.y + route.height).toBeLessThanOrEqual(bar.y);
    expect(bar.y + bar.height).toBeLessThanOrEqual(844);
    // Three lines of it, and it scrolls to the step on screen.
    expect(route.height).toBeLessThanOrEqual(112);
    const now = await box('.clip-step[aria-current="step"]');
    expect(now.y).toBeGreaterThanOrEqual(route.y - 1);
    expect(now.y + now.height).toBeLessThanOrEqual(route.y + route.height + 1);
});
