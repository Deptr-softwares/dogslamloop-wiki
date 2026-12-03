// The v0.11 accessibility baseline.
//
// Before this the codebase had 2 aria-* attributes total, no role or tabindex
// anywhere, and no keyboard focus indicator outside form inputs. These tests
// pin the specific things that were wrong, so they cannot quietly come back as
// pages are added:
//
//   - Every page carried TWO <h1>, because the mobile bar's brand was one.
//   - The three icon-only buttons (burger, sidebar collapse, ToC toggle) had
//     no accessible name at all - a screen reader announced "button".
//   - The collapsible sidebar groups were <div onclick>, so they were
//     unreachable by keyboard and announced no open/closed state.
//   - Reaching a character page's first paragraph meant tabbing through ~40
//     sidebar links, on every page.
//
// A note on what this file cannot do: it is not an audit. It checks the
// specific regressions above, not WCAG conformance.

const { test, expect } = require('@playwright/test');

// One of each kind of page: a hub, a generated character stub, a generated
// system stub, and a hand-authored standalone page.
const PAGES = [
    '/index.html',
    '/characters/index.html',
    '/systems/index.html',
    '/characters/Boomcat/index.html',
    '/systems/framedata/index.html',
    '/blog.html',
    '/404.html',
];

test.describe('headings', () => {
    for (const path of PAGES) {
        test(`${path} has exactly one <h1>`, async ({ page }) => {
            await page.goto(path, { waitUntil: 'networkidle' });

            const h1s = await page.locator('h1').allTextContents();
            expect(h1s, `found ${h1s.length}: ${JSON.stringify(h1s)}`).toHaveLength(1);
            // And it must be the page's subject, not the site brand.
            expect(h1s[0].toLowerCase()).not.toBe('dogslamloop wiki');
        });
    }
});

test.describe('accessible names', () => {
    for (const path of ['/index.html', '/characters/Boomcat/index.html']) {
        test(`${path}: no control is announced as an unlabelled button`, async ({ page }) => {
            await page.goto(path, { waitUntil: 'networkidle' });

            const unnamed = await page.locator('button:visible').evaluateAll(els =>
                els.filter(el => {
                    const text = (el.textContent || '').replace(/[\s☰▼✕×➔←→]/g, '').trim();
                    const label = el.getAttribute('aria-label') || el.getAttribute('title') || '';
                    return text === '' && label.trim() === '';
                }).map(el => el.className || el.id || el.outerHTML.slice(0, 60))
            );

            expect(unnamed, `unlabelled: ${JSON.stringify(unnamed)}`).toEqual([]);
        });
    }
});

test.describe('skip link', () => {
    for (const path of PAGES) {
        test(`${path} has a skip link pointing at real content`, async ({ page }) => {
            await page.goto(path, { waitUntil: 'networkidle' });

            const link = page.locator('.skip-link');
            await expect(link).toHaveCount(1);

            const href = await link.getAttribute('href');
            expect(href).toMatch(/^#.+/);
            await expect(page.locator(href)).toHaveCount(1);
        });
    }

    test('it is the first thing a keyboard user reaches, and it moves focus', async ({ page }) => {
        await page.goto('/characters/Boomcat/index.html', { waitUntil: 'networkidle' });

        const link = page.locator('.skip-link');

        // Off-screen until focused - it must not sit on the page permanently.
        // Checked before the Tab, while nothing has moved.
        await expect(link).not.toBeInViewport();

        await page.keyboard.press('Tab');
        await expect(link).toBeFocused();

        // toBeInViewport retries, which matters: .skip-link animates in over
        // 0.15s, and a one-shot getBoundingClientRect() samples mid-transition.
        // That passed on Windows and failed on the slower CI runner - the
        // "assert structure, not pixels" rule in the writing-tests skill,
        // ignored and immediately punished.
        await expect(link).toBeInViewport();

        await page.keyboard.press('Enter');
        // Focus has to actually land in main, or the next Tab resumes from the
        // top of the page and the link achieved nothing.
        const focusedInMain = await page.evaluate(() => {
            const main = document.querySelector('main');
            return !!main && (document.activeElement === main || main.contains(document.activeElement));
        });
        expect(focusedInMain).toBe(true);
    });
});

test.describe('collapsible controls report their state', () => {
    test('sidebar category groups are buttons with aria-expanded', async ({ page }) => {
        await page.goto('/index.html', { waitUntil: 'networkidle' });

        const headers = page.locator('.sidebar-group-header');
        await expect(headers.first()).toBeVisible();

        // Was a <div onclick>: unreachable by keyboard, announced as nothing.
        const tags = await headers.evaluateAll(els => [...new Set(els.map(e => e.tagName))]);
        expect(tags).toEqual(['BUTTON']);

        const first = headers.first();
        await expect(first).toHaveAttribute('aria-expanded', 'false');
        await first.click();
        await expect(first).toHaveAttribute('aria-expanded', 'true');
        await first.click();
        await expect(first).toHaveAttribute('aria-expanded', 'false');
    });

    test('a sidebar group can be opened from the keyboard alone', async ({ page }) => {
        await page.goto('/index.html', { waitUntil: 'networkidle' });
        const first = page.locator('.sidebar-group-header').first();
        await expect(first).toBeVisible();

        await first.focus();
        await page.keyboard.press('Enter');
        await expect(first).toHaveAttribute('aria-expanded', 'true');
    });

    test('the ToC toggle reports and changes its state', async ({ page }) => {
        await page.goto('/characters/Boomcat/index.html', { waitUntil: 'networkidle' });

        const toggle = page.locator('.toc-toggle-btn').first();
        await expect(toggle).toBeVisible();
        await expect(toggle).toHaveAttribute('aria-expanded', 'true');
        await expect(toggle).toHaveAttribute('aria-label', /Toggle subsections/);

        await toggle.click();
        await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    });
});

test.describe('hub section headings survive their CMS content', () => {
    // v0.11 shipped with renderHubSlot targeting #about-section on both
    // sub-hubs - the whole section, including its <h2>. So the moment the CMS
    // row existed, "Roster Overview" and "Info, Guides & Resources" were
    // deleted from the live pages. The homepage was fine only because it
    // happened to target an inner div.
    //
    // This lives in the accessibility spec because a section losing its
    // heading is a document-outline defect, not just a visual one.
    for (const path of ['/index.html', '/characters/index.html', '/systems/index.html']) {
        test(`${path} keeps a heading inside #about-section`, async ({ page }) => {
            await page.goto(path, { waitUntil: 'networkidle' });

            const section = page.locator('#about-section');
            await expect(section).toHaveCount(1);
            await expect(section.locator('h2')).toHaveCount(1);
            await expect(section.locator('h2')).not.toBeEmpty();
        });
    }
});

test.describe('landmarks', () => {
    test('the two sidebars are distinguishable', async ({ page }) => {
        await page.goto('/characters/index.html', { waitUntil: 'networkidle' });

        const labels = await page.locator('aside').evaluateAll(els =>
            els.map(el => el.getAttribute('aria-label'))
        );
        // Two <aside> landmarks with no names are announced identically.
        expect(labels.filter(Boolean).length).toBe(labels.length);
        expect(new Set(labels).size).toBe(labels.length);
    });
});

test.describe('keyboard focus is visible', () => {
    test('links and buttons get an outline on :focus-visible', async ({ page }) => {
        await page.goto('/index.html', { waitUntil: 'networkidle' });

        // Keyboard focus, not a click - :focus-visible deliberately does not
        // fire for a mouse.
        await page.keyboard.press('Tab');

        const outline = await page.evaluate(() => {
            const el = document.activeElement;
            const cs = getComputedStyle(el);
            return { width: cs.outlineWidth, style: cs.outlineStyle };
        });

        expect(outline.style).not.toBe('none');
        expect(parseFloat(outline.width)).toBeGreaterThan(0);
    });
});

// Both mobile drawer controls, since 2026-08-14. The bar used to have one
// button and a link home; it now has two buttons, because the table of
// contents was unreachable on a phone and the link was the site's second route
// to the Main Dashboard. Whichever control a reader uses, the same three
// things have to hold - the state is announced, the label says what the next
// press does, and Escape gets them out.
//
// The behaviour of the drawers themselves lives in mobile-drawers.spec.js.
// What is asserted here is only what a screen reader and a keyboard need.
// The menu button shows the site's name, so its label starts with those words (WCAG
// 2.5.3, label in name): a reader who says what they see can press it.
const MOBILE_DRAWERS = [
    { id: '#mobile-nav-toggle', panel: '#master-sidebar', label: 'navigation menu', open: 'dogslamloop wiki: open navigation menu', close: 'dogslamloop wiki: close navigation menu' },
    { id: '#mobile-menu-toggle', panel: '.local-sidebar-right', label: 'table of contents', open: 'Open table of contents', close: 'Close table of contents' },
];

for (const drawer of MOBILE_DRAWERS) {
    test(`the mobile ${drawer.label} control reports its state and closes on Escape`, async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 800 });
        await page.goto('/index.html', { waitUntil: 'networkidle' });

        const btn = page.locator(drawer.id);
        await expect(btn).toHaveAttribute('aria-expanded', 'false');
        await expect(btn).toHaveAttribute('aria-label', drawer.open);

        // aria-controls has to name something that is actually on the page -
        // pointing at a missing id is worse than omitting it, because a screen
        // reader offers a jump that goes nowhere.
        const controls = await btn.getAttribute('aria-controls');
        expect(controls).toBeTruthy();
        await expect(page.locator(`#${controls}`)).toHaveCount(1);

        await btn.click();
        await expect(btn).toHaveAttribute('aria-expanded', 'true');
        await expect(btn).toHaveAttribute('aria-label', drawer.close);

        // Previously the only way out was tapping the backdrop, which a
        // keyboard user cannot reach.
        await page.keyboard.press('Escape');
        await expect(btn).toHaveAttribute('aria-expanded', 'false');
        await expect(page.locator(drawer.panel)).not.toHaveClass(/mobile-open/);
    });
}

// C-5a: the sign-in and register fields say what they hold, so a password manager and
// the browser's autofill fill the right one (WCAG 1.3.5). Read from the browser's own
// parse of the attribute.
test('the sign-in and register fields tell the browser what they hold', async ({ page }) => {
    await page.goto('/index.html', { waitUntil: 'networkidle' });
    await page.evaluate(() => window.openAuthModal && window.openAuthModal());
    await expect(page.locator('#auth-email-login')).toBeAttached();
    const tokens = await page.evaluate(() => Object.fromEntries([
        'auth-email-login', 'auth-password-login', 'auth-name-register', 'auth-email-register', 'auth-password-register',
    ].map(id => [id, document.getElementById(id).autocomplete])));
    expect(tokens).toEqual({
        'auth-email-login': 'email', 'auth-password-login': 'current-password',
        'auth-name-register': 'nickname', 'auth-email-register': 'email', 'auth-password-register': 'new-password',
    });
});

// C-5a: at 320px wide (WCAG 1.4.10, reflow) a page fits its window. The roster's filter
// bar pushed the home page and the character hub to 343px.
for (const url of ['/index.html', '/characters/index.html', '/characters/Template/index.html', '/privacy-policy.html']) {
    test(`at 320px wide, ${url} fits the window and nothing scrolls sideways`, async ({ page }) => {
        await page.setViewportSize({ width: 320, height: 700 });
        await page.goto(url, { waitUntil: 'networkidle' });
        await expect(page.locator('#global-sidebar-nav a').first()).toBeAttached();
        const width = await page.evaluate(() => ({ page: document.documentElement.scrollWidth, window: document.documentElement.clientWidth }));
        expect(width.page, `${url} is ${width.page}px wide in a ${width.window}px window`).toBeLessThanOrEqual(width.window);
    });
}

// A list of plain names, capped at 220px, holds nothing else a keyboard can
// focus, so without a tab stop of its own it cannot be scrolled from one.
test('the home page Credits box can be scrolled from the keyboard', async ({ page }) => {
    const people = Array.from({ length: 30 }, (_, i) => ({ name: `Person${i}`, role: 'Tester', links: [] }));
    await page.route('**/collaborators_data.json*', route => route.fulfill({
        status: 200, contentType: 'application/json',
        body: JSON.stringify({ mainContributors: people, specialThanks: [] }),
    }));
    await page.goto('/index.html', { waitUntil: 'networkidle' });
    await expect(page.locator('#credits-dynamic-list .credit-name')).toHaveCount(30);

    const box = page.locator('#credits-section .faq-scroll-box');
    await expect(box).toHaveAttribute('role', 'region');
    await expect(box).toHaveAttribute('aria-labelledby', 'credits-heading');
    await box.focus();
    await expect(box).toBeFocused();
    await page.keyboard.press('PageDown');
    await expect.poll(() => box.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
});
