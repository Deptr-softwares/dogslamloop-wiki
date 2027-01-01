// The video and Audio Block players' marks (play, pause, step, the speaker, a button's
// edge, the duration bar) stand out from the ground on any character's page. They were
// drawn in the accent, which is the character's own colour, so on a dark one (Crow
// Charmer's navy) they measured 1.0:1 in the Dogslamloop look's dark themes and could
// not be seen. WCAG 1.4.11 asks 3:1 of what identifies a control and its state.
//
// The character colours are the test's own, set on the page, so an owner recolouring
// a character changes nothing here.
const { test, expect } = require('@playwright/test');
const { openReader } = require('./helpers/frozen-page');
const { wav } = require('./helpers/wav');

const CLIP = '/medias/videos/example-video5.webm';
const DESC = {
    profile: { stats: [], image: '' },
    overview: [
        { type: 'audio', src: '/medias/test/boom.mp3', caption: '', align: 'center', width: '75%', peaks: [20, 60, 90], duration: 2 },
        { type: 'video', src: CLIP, controls: true, align: 'center', width: '75%' },
    ],
    strategy: [], extras: [], matchups: [], counterplay: [],
};
const COLOURS = { 'a dark colour': '#1c2050', 'a pale colour': '#f4ecb0' };

// Each mark's contrast with what is behind it, as the page draws them, in every theme.
async function measure(page) {
    return page.evaluate(() => {
        const g = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
        const rgba = (c) => { g.clearRect(0, 0, 1, 1); g.fillStyle = '#000'; g.fillStyle = c; g.fillRect(0, 0, 1, 1); return Array.from(g.getImageData(0, 0, 1, 1).data); };
        // The backgrounds under an element, laid over each other from the first solid one.
        const ground = (el) => {
            const layers = [];
            for (let n = el; n; n = n.parentElement) {
                const c = rgba(getComputedStyle(n).backgroundColor);
                if (c[3]) layers.push(c);
                if (c[3] === 255) break;
            }
            return layers.reverse().reduce((under, [r, gr, b, a]) => [r, gr, b].map((v, i) => v * (a / 255) + under[i] * (1 - a / 255)), [0, 0, 0]);
        };
        const lum = (c) => c.map(v => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; })
            .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
        const ratio = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
        const audio = document.querySelector('.wiki-audio');
        const video = document.querySelector('.wiki-player');
        const marks = {
            'audio play': [audio.querySelector('.wiki-player-glyph'), 'backgroundColor'],
            'audio button edge': [audio.querySelector('.wiki-audio-toggle'), 'borderTopColor'],
            'audio speaker': [audio.querySelector('.wiki-player-sound'), 'backgroundColor'],
            'video play': [video.querySelector('.wiki-player-glyph'), 'backgroundColor'],
            'video button edge': [video.querySelector('.wiki-player-btn'), 'borderTopColor'],
            'video bar edge': [video.querySelector('.wiki-player-track'), 'borderTopColor'],
            'video step': [video.querySelector('.wiki-player-step-glyph'), 'backgroundColor'],
        };
        const faint = [];
        const themes = Object.keys(window.siteSettings.THEMES);
        for (const theme of themes) {
            window.siteSettings.set('theme', theme);
            for (const [name, [el, prop]] of Object.entries(marks)) {
                if (!el) { faint.push(`${name}: not drawn`); continue; }
                const is = ratio(rgba(getComputedStyle(el)[prop]).slice(0, 3), ground(el.closest('.wiki-player-btn, .wiki-player-track') || el));
                if (is < 3) faint.push(`${theme || 'dark'} ${name} ${is.toFixed(1)}`);
            }
        }
        return { faint, themes };
    });
}

for (const look of ['default', 'classic']) {
    for (const [which, colour] of Object.entries(COLOURS)) {
        test(`${look}, ${which}: every mark of both players stands out from its ground in every theme`, async ({ page }) => {
            const file = wav(2);
            await page.route(/\/medias\/test\//, route => route.fulfill({ status: 200, contentType: 'audio/wav', body: file }));
            const errors = await openReader(page, {
                url: '/characters/Crow_charmer/index.html', pageId: 'crow_charmer', desc: DESC,
                settings: look === 'classic' ? { look: 'classic' } : {},
            });
            await expect(page.locator('.wiki-audio .wiki-audio-toggle')).toBeVisible();
            await expect(page.locator('.wiki-player .wiki-player-glyph').first()).toBeAttached({ timeout: 15000 });
            await page.evaluate((c) => {
                window.CHARACTER_COLORS[document.querySelector('.character-title').textContent.trim()] = c;
                window.applyCharacterTheme();
            }, colour);
            const { faint, themes } = await measure(page);
            expect(themes).toContain('light');
            expect(faint).toEqual([]);
            expect(errors).toEqual([]);
        });
    }
}
