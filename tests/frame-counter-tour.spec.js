// The Frame Counter's tour: its steps come from a section the owner writes on the
// Frame Counter page itself (an h2 heading "How to use the Frame Counter?", one step per
// h3 under it), not from the Writing Guide, and with no such section there is no
// TUTORIAL button. The tour is the editor's own (js/utility/site_tour.js).
//
// The owner's words this file holds: "An empty frame counting tutorial: I will try to
// put together an interactive frame counting tutorial from scratch without taking it
// from the Writing Guide like the editor guide ... for now we will ship v1.4 for the site
// with no tutorial yet." The page's Blocks are served by the route, never the live row,
// so the owner writing the section never turns this file red.
const { test, expect } = require('@playwright/test');

const PAGE = '/tools/frame-counter/index.html';
const heading = (size, content) => ({ type: 'heading', size, content });
const paragraph = (content) => ({ type: 'paragraph', content });

const SECTION = [
    paragraph('Some words before the tour.'),
    heading('h2', 'How to use the Frame Counter?'),
    heading('h3', 'Phases'),
    paragraph('Set the phases [b]first[/b]. <img src=x onerror="window.pwned=1">'),
    heading('h3', 'A step with no spotlight'),
    { type: 'list', items: ['One thing', 'Another'] },
    heading('h2', 'Something else'),
    heading('h3', 'Not a step'),
    paragraph('This is past the section.'),
];

// The tool page's own row, with these notes: everything else reads the real database.
async function servePage(page, notes) {
    await page.addInitScript((notes) => {
        Object.defineProperty(window, 'supabase', {
            configurable: true,
            get() { return window.__lib; },
            set(lib) {
                window.__lib = lib;
                if (!lib || !lib.createClient || lib.__patched) return;
                const orig = lib.createClient.bind(lib);
                lib.createClient = (...args) => {
                    const client = orig(...args);
                    const origFrom = client.from.bind(client);
                    client.from = (table) => {
                        if (table !== 'page_data') return origFrom(table);
                        const row = { desc_data: { notes, tool: {} } };
                        const chain = {
                            select() { return chain; },
                            eq() { return chain; },
                            maybeSingle: async () => ({ data: row, error: null }),
                            single: async () => ({ data: row, error: null }),
                            then: (done) => done({ data: [row], error: null }),
                        };
                        return chain;
                    };
                    return client;
                };
                lib.__patched = true;
            },
        });
    }, notes);
}
async function boot(page, notes) {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.setViewportSize({ width: 1400, height: 1200 });
    await servePage(page, notes);
    await page.goto(PAGE, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.fc-tool .fc-step').first()).toBeVisible({ timeout: 20000 });
    return errors;
}
const tourButton = (page) => page.locator('.fc-tour-btn');

test('with no "How to use the Frame Counter?" section on the page, there is no tutorial', async ({ page }) => {
    const errors = await boot(page, [heading('h2', 'Notes'), paragraph('Nothing about a tour.')]);
    await expect(page.locator('#tool-notes')).toContainText('Nothing about a tour.');
    await expect(tourButton(page)).toBeHidden();
    expect(errors).toEqual([]);
});

test('the section\'s h3 headings are the steps, each spotlights its part of the tool, and the tour ends at the next h2', async ({ page }) => {
    const errors = await boot(page, SECTION);
    await expect(tourButton(page)).toBeVisible();
    await tourButton(page).click();
    const tour = page.locator('#frame-counter-tour');
    await expect(tour.locator('.tutorial-progress')).toHaveText('Step 1 of 2');
    await expect(tour.locator('.tutorial-title')).toHaveText('Phases');
    // Its words are text, styled: the tag drawn, the markup shown as it was written.
    await expect(tour.locator('.tutorial-body')).toContainText('<img src=x onerror="window.pwned=1">');
    await expect(tour.locator('.tutorial-body img')).toHaveCount(0);
    await expect(tour.locator('.tutorial-body strong, .tutorial-body b')).toHaveText('first');
    // The cut-out is over the phases.
    const hole = await tour.locator('.tutorial-hole').boundingBox();
    const phases = await page.locator('.fc-phases').boundingBox();
    const middle = (b) => [b.x + b.width / 2, b.y + b.height / 2];
    const [hx, hy] = middle(hole);
    const [px, py] = middle(phases);
    expect(Math.abs(hx - px)).toBeLessThan(3);
    expect(Math.abs(hy - py)).toBeLessThan(3);
    expect(hole.width).toBeGreaterThan(phases.width);
    await expect(tour).not.toHaveClass(/is-centred/);

    await tour.getByText('NEXT').click();
    await expect(tour.locator('.tutorial-progress')).toHaveText('Step 2 of 2');
    await expect(tour.locator('.tutorial-title')).toHaveText('A step with no spotlight');
    await expect(tour.locator('.tutorial-body li')).toHaveText(['One thing', 'Another']);
    await expect(tour).toHaveClass(/is-centred/);
    await expect(tour.getByText('DONE')).toBeVisible();
    await tour.getByText('DONE').click();
    await expect(tour).toHaveCount(0);

    // Escape closes it too, and it can be opened again.
    await tourButton(page).click();
    await expect(tour.locator('.tutorial-progress')).toHaveText('Step 1 of 2');
    await page.keyboard.press('Escape');
    await expect(tour).toHaveCount(0);
    expect(await page.evaluate(() => window.pwned)).toBeUndefined();
    expect(errors).toEqual([]);
});
