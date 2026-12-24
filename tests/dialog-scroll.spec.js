// A box (window.openDialog) scrolls as one: its header and footer go with the rest, and
// no part of it keeps a scroll of its own that would pin them again. Its heading is in the
// site's title font, which each look and a reader's Title pick set.
const { test, expect } = require('@playwright/test');

const PAGE = '/privacy-policy.html';

async function open(page, settings = {}) {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(s => {
        localStorage.setItem('umami.disabled', '1');
        localStorage.setItem('dsl_site_settings', JSON.stringify({ motionOff: true, ...s }));
    }, settings);
    await page.goto(PAGE, { waitUntil: 'networkidle' });
    return errors;
}

// Where the header and footer sit against the box's own window, and what can scroll.
const read = box => box.evaluate(d => {
    const b = d.getBoundingClientRect();
    const head = d.querySelector('.dialog-header').getBoundingClientRect();
    const foot = d.querySelector('.dialog-footer').getBoundingClientRect();
    const body = d.querySelector('.dialog-body');
    return {
        overflow: d.scrollHeight - d.clientHeight,
        bodyScrolls: body.scrollHeight - body.clientHeight,
        headShown: head.top >= b.top - 1 && head.bottom <= b.bottom + 1,
        headGone: head.bottom <= b.top + 1,
        footShown: foot.top >= b.top - 1 && foot.bottom <= b.bottom + 1,
    };
});

test('a box taller than the screen scrolls with its header and footer', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 480 });
    const errors = await open(page);
    await page.locator('#dock-btn-settings').click();
    const box = page.locator('#site-settings-overlay');
    await box.getByRole('tab', { name: 'Custom' }).click();
    await expect(box).toBeVisible();

    const top = await read(box);
    expect(top.overflow, 'the box is taller than its room here, or this proves nothing').toBeGreaterThan(0);
    expect(top.bodyScrolls, 'the body has no scroll of its own').toBeLessThanOrEqual(0);
    expect(top.headShown, 'opened at the top, with its header').toBe(true);
    expect(top.footShown, 'the footer is further down').toBe(false);

    // Turn by turn, as a reader scrolls: Firefox moves a box only so far on one turn.
    await box.hover();
    await expect.poll(async () => {
        await page.mouse.wheel(0, 400);
        return (await read(box)).footShown;
    }, { message: 'the footer comes into view at the end' }).toBe(true);
    expect((await read(box)).headGone, 'the header has scrolled away with the rest').toBe(true);
    expect(errors).toEqual([]);
});

const heading = page => page.locator('#site-confirm-modal').evaluate(d => {
    const face = d.appendChild(Object.assign(document.createElement('i'), { style: 'font-family: var(--font-title), sans-serif' }));
    const titleFace = getComputedStyle(face).fontFamily;
    face.remove();
    return { font: getComputedStyle(d.querySelector('.dialog-header h3')).fontFamily, titleFace };
});

test('in the Classic look the heading is in Classic\'s title font', async ({ page }) => {
    const errors = await open(page, { look: 'classic' });
    // The box's answer never comes in this test, so its promise is left in the page.
    await page.evaluate(() => { window.siteConfirm('Delete it?'); });
    await expect(page.locator('#site-confirm-modal')).toBeVisible();
    const classic = await heading(page);
    expect(classic.font).toBe(classic.titleFace);
    expect(classic.font, 'Classic\'s title face, not Default\'s').not.toContain('Finger-Paint');
    expect(classic.font).not.toMatch(/monospace/);
    expect(errors).toEqual([]);
});

test('a reader who picked another Title font gets it in the heading', async ({ page }) => {
    const errors = await open(page, { fontTitle: 'wild-words' });
    // The box's answer never comes in this test, so its promise is left in the page.
    await page.evaluate(() => { window.siteConfirm('Delete it?'); });
    await expect(page.locator('#site-confirm-modal')).toBeVisible();
    const picked = await heading(page);
    expect(picked.font).toBe(picked.titleFace);
    expect(picked.font, 'the picked face, not Default\'s').not.toContain('Finger-Paint');
    expect(errors).toEqual([]);
});
