// A phone's browser bar takes part of the screen, and 100vh does not count it (the
// owner's report, 2026-12-17: "the browser search bar will sometimes eat up the top of
// the overseer page, making you unable to approve or reject submission"). What was sized
// 100vh stood taller than the screen: a jump down the page pushed all of it up under the
// bar for good, since the editor and the staff pages do not scroll as a page, and the
// bottom of a drawer was never on screen. The Overseer's own case is in
// side-by-side-diff.spec.js.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');
const { phoneWithItsBar, pushedUp } = require('./helpers/phone-bar');

const DESC = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'notebook-boxes-page.json'), 'utf8'));
const LONG_PAGE = { ...DESC, strategy: Array.from({ length: 25 }, (_, i) => ({ type: 'paragraph', content: [`Line ${i} of a page that runs well past one screen on a phone.`] })) };

async function openPlayground(page, { notebook }) {
    await phoneWithItsBar(page);
    await page.addInitScript(([desc, notebook]) => {
        if (notebook) localStorage.setItem('dsl_notebook_editor', '1');
        localStorage.setItem('dsl_playground', JSON.stringify({
            timestamp: Date.now(), charId: 'playground', pageType: 'character', tabId: 'overview',
            desc_data: desc, frame_data: { m1s: [], skills: [], specials: [] },
        }));
    }, [LONG_PAGE, notebook]);
    await page.goto('/edit.html?playground', { waitUntil: 'domcontentloaded' });
}

// Whole on screen, and the thing a tap there lands on.
const tappable = (locator) => locator.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return r.top >= 0 && r.bottom <= window.innerHeight && !!hit && (el.contains(hit) || hit.contains(el));
});

test('the new editor keeps its bar on screen however far down a Block is opened', async ({ page }) => {
    await openPlayground(page, { notebook: true });
    for (const i of [3, 12, 24]) {
        const block = page.locator(`.nb-cell[data-nb-section="strategy"][data-nb-index="${i}"]`);
        await block.click();
        await expect(block).toHaveClass(/nb-open/);
        await page.keyboard.press('Escape');
        await expect(page.locator('.nb-cell.nb-open')).toHaveCount(0);
    }
    expect(await pushedUp(page)).toBe(0);
    expect(await tappable(page.locator('#nb-tab + .manga-select-wrapper .manga-select-trigger')), 'the tab dropdown').toBe(true);
    expect(await tappable(page.locator('#nb-feedback')), 'Feedback').toBe(true);
});

test('the Media Library fits the screen, with CLOSE on it', async ({ page }) => {
    await openPlayground(page, { notebook: true });
    await page.locator('.nb-cell[data-nb-section="strategy"][data-nb-index="0"]').click();
    await page.locator('.nb-cell.nb-open button', { hasText: /media library/i }).first().click();
    const library = page.locator('#media-modal-overlay');
    await expect(library).toBeVisible();
    await page.waitForFunction(() => document.getElementById('media-modal-overlay').getAnimations().length === 0);
    expect(await tappable(library.locator('.dialog-header')), 'its title').toBe(true);
    expect(await tappable(library.getByRole('button', { name: 'CLOSE' })), 'CLOSE').toBe(true);
});

for (const [name, url] of [['the current editor', null], ['the Post editor', '/post-editor.html'], ['the Overseer', '/overseer.html']]) {
    test(`${name} is no taller than the screen, so nothing can push it up`, async ({ page }) => {
        if (url) {
            await phoneWithItsBar(page);
            await page.goto(url, { waitUntil: 'domcontentloaded' });
        } else await openPlayground(page, { notebook: false });
        await expect(page.locator('.editor-layout')).toBeAttached();
        const past = () => page.evaluate(() => Math.max(document.documentElement.scrollHeight, document.body.scrollHeight) - window.innerHeight);
        expect(await past()).toBeLessThanOrEqual(0);
        await page.evaluate(() => document.body.classList.add('mobile-preview-active'));
        expect(await past(), 'with the preview up').toBeLessThanOrEqual(0);
    });
}

test('the navigation drawer ends on screen, with SIGN IN and SETTINGS in reach', async ({ page }) => {
    await phoneWithItsBar(page);
    await page.goto('/privacy-policy.html', { waitUntil: 'domcontentloaded' });
    await page.locator('#mobile-nav-toggle').click();
    await expect(page.locator('#master-sidebar')).toHaveClass(/mobile-open/);
    await page.waitForFunction(() => document.getElementById('master-sidebar').getAnimations().length === 0);
    for (const id of ['dock-btn-auth', 'dock-btn-settings']) {
        await page.locator(`#${id}`).scrollIntoViewIfNeeded();
        expect(await tappable(page.locator(`#${id}`)), id).toBe(true);
    }
});

test('no stylesheet sizes a height with 100vh', () => {
    const dir = path.join(__dirname, '..', 'style');
    const sheets = fs.readdirSync(dir, { recursive: true }).map(String).filter(f => f.endsWith('.css'));
    expect(sheets.length).toBeGreaterThan(5);
    const found = sheets.flatMap(f => fs.readFileSync(path.join(dir, f), 'utf8').split('\n')
        .map((line, i) => [line, `${f}:${i + 1}`])
        // At least as tall as the screen is all a page's own min-height says.
        .filter(([line]) => /(^|[^-])\b(max-)?height:[^;]*\b100vh/.test(line))
        .map(([, where]) => where));
    expect(found).toEqual([]);
});
