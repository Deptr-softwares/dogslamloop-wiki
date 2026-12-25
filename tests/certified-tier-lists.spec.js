// The Tier List page: the Dogslamloop Tier List, kept by the tier list team, and
// beside it one list per assigned person, credited by name (v0.14 item 3).
//
// The page held 22 tabs - one Overall plus 21 "vs <character>" - and then one list
// per assigned individual, landing on nobody. Since v1.4 it lands on the team's
// list (the owner reversed "a reader lands on nobody", 2026-12-25), and every
// personal list is still one click or one ?list= away. With no team list, it lands
// on nobody as before. No combined or averaged ranking is offered either way.
//
// Not reachable from a browser, and probed live instead: per-row ownership
// (the assignee edits their own list and nobody else's), and the note-per-move
// rule, which is a NOT NULL plus a length floor in the schema.
const { test, expect } = require('@playwright/test');

const PAGE = '/systems/tierlist/index.html';

const list = (over = {}) => ({
    id: over.slug ? `id-${over.slug}` : 'id-owner',
    slug: 'owner',
    author_name: 'Air Putrifier',
    blurb: 'The original certified ranking.',
    status: 'published',
    updated_at: new Date(Date.now() - 2 * 86400000).toISOString(),
    tiers: [
        { name: 'S', color: 'hsl(0, 80%, 60%)', characters: ['ten_shadows', 'puppet_master'] },
        { name: 'A', color: 'hsl(30, 80%, 60%)', characters: ['true_cannon'] },
        { name: 'F', color: 'hsl(300, 80%, 60%)', characters: [] },
    ],
    reasoning: [],
    ...over,
});

async function mockLists(page, { lists = [], changes = [], listError = null, intro = null, introError = null, introDelay = 0 } = {}) {
    await page.addInitScript(({ lists, changes, listError, intro, introError, introDelay }) => {
        Object.defineProperty(window, 'supabase', {
            configurable: true,
            get() { return window.__lib; },
            set(lib) {
                window.__lib = lib;
                if (!lib || !lib.createClient || lib.__patched) return;
                lib.__patched = true;
                const orig = lib.createClient.bind(lib);
                lib.createClient = (...args) => {
                    const client = orig(...args);
                    client.auth.getSession = async () => ({ data: { session: null } });

                    client.from = (table) => {
                        if (table === 'tier_lists') {
                            const q = {};
                            const chain = {
                                select() { return chain; },
                                eq(col, val) { q[col] = val; return chain; },
                                order() { return chain; },
                                maybeSingle: async () => {
                                    window.__listReads = (window.__listReads || 0) + 1;
                                    if (listError) return { data: null, error: listError };
                                    return { data: lists.find(l => l.slug === q.slug) || null, error: null };
                                },
                                then(resolve) {
                                    if (listError) return resolve({ data: null, error: listError });
                                    return resolve({ data: lists, error: null });
                                },
                            };
                            return chain;
                        }
                        // The page's own introduction (v1.0 Part 3 tests).
                        if (table === 'tier_page_settings') {
                            const chain = {
                                select() { return chain; },
                                maybeSingle: async () => {
                                    if (introDelay) await new Promise(r => setTimeout(r, introDelay));
                                    return introError
                                        ? { data: null, error: introError }
                                        : { data: intro ? { intro } : null, error: null };
                                },
                            };
                            return chain;
                        }
                        // Pages since v1.0 Part 3: a range and a count for the
                        // changelog, a limit for the portraits' tooltips.
                        // `changes` is given newest first, as the query orders.
                        if (table === 'tier_list_changes') {
                            const q = { range: null, limit: null, count: false, cols: null };
                            window.__changeQueries = window.__changeQueries || [];
                            window.__changeQueries.push(q);
                            const chain = {
                                select(cols, o) { q.cols = cols; if (o && o.count) q.count = true; return chain; },
                                eq() { return chain; },
                                order() { return chain; },
                                limit(n) { q.limit = n; return chain; },
                                range(a, b) { q.range = [a, b]; return chain; },
                                then(resolve) {
                                    let out = changes;
                                    if (q.range) out = changes.slice(q.range[0], q.range[1] + 1);
                                    else if (q.limit) out = changes.slice(0, q.limit);
                                    return resolve({ data: out, count: q.count ? changes.length : null, error: null });
                                },
                            };
                            return chain;
                        }
                        const inert = new Proxy({}, {
                            get(_t, prop) {
                                if (prop === 'then') return (r) => r({ data: [], error: null });
                                if (prop === 'single' || prop === 'maybeSingle') return async () => ({ data: null, error: null });
                                return () => inert;
                            },
                        });
                        return inert;
                    };
                    client.rpc = async () => ({ data: null, error: null });
                    return client;
                };
            },
        });
    }, { lists, changes, listError, intro, introError, introDelay });
}

// The Dogslamloop Tier List, which belongs to nobody.
const teamList = (over = {}) => list({
    id: 'id-team', slug: 'dogslamloop', author_name: 'Dogslamloop Tier List', blurb: null,
    kept_by_team: true, owner_id: null, ...over,
});

async function open(page, url = PAGE) {
    await page.goto(url, { waitUntil: 'networkidle' });
    await page.waitForSelector('#tier-list-ui');
}

test('with no team list, a reader lands on nobody', async ({ page }) => {
    // Not a loading state: with no list of the site's own, no person's list is
    // passed off as one.
    await mockLists(page, { lists: [list(), list({ slug: 'guest', author_name: 'frameperfect' })] });
    await open(page);

    await expect(page.locator('.ctl-nobody')).toBeVisible();
    await expect(page.locator('.ctl-nobody-title')).toContainText('Pick someone');
    await expect(page.locator('.ctl-row'), 'no placements rendered until a name is clicked').toHaveCount(0);
    await expect(page.locator('.ctl-author-btn.active')).toHaveCount(0);
});

test('the page offers no combined or averaged ranking', async ({ page }) => {
    // Averaging opinions into an official one is exactly what this design
    // rejects, so nothing on the page should offer it.
    await mockLists(page, { lists: [list(), list({ slug: 'b', author_name: 'voidwalker' })] });
    await open(page);

    const buttons = await page.locator('.ctl-author-btn').allTextContents();
    expect(buttons).toHaveLength(2);
    const combined = buttons.filter(t => /overall|combined|average|consensus|official/i.test(t));
    expect(combined, 'every entry is a person').toEqual([]);
});

test('a reader lands on the team list, first in the picker', async ({ page }) => {
    await mockLists(page, { lists: [list(), teamList(), list({ slug: 'guest', author_name: 'frameperfect' })] });
    await open(page);

    await expect(page.locator('.ctl-author')).toHaveText('Dogslamloop Tier List');
    await expect(page.locator('.ctl-row')).toHaveCount(3);
    await expect(page.locator('.ctl-author-btn').first()).toHaveAttribute('data-list-slug', 'dogslamloop');
    await expect(page.locator('.ctl-author-btn.active')).toHaveAttribute('data-list-slug', 'dogslamloop');
    await expect(page.locator('.ctl-nobody')).toHaveCount(0);
    expect(await page.locator('.ctl-author-btn').allTextContents()).toHaveLength(3);
});

test('a shared ?list= link still opens a personal list over the team list', async ({ page }) => {
    await mockLists(page, { lists: [teamList(), list({ slug: 'guest', author_name: 'frameperfect' })] });
    await open(page, `${PAGE}?list=guest`);

    await expect(page.locator('.ctl-author')).toHaveText('frameperfect');
    await page.click('[data-list-slug="dogslamloop"]');
    await expect(page.locator('.ctl-author')).toHaveText('Dogslamloop Tier List');
});

test('the page introduction stays with the team list, and gives way to a person', async ({ page }) => {
    await mockLists(page, {
        lists: [teamList({ intro: [{ type: 'paragraph', content: 'Kept by the team.' }] }), list()],
        intro: [{ type: 'paragraph', content: 'How these lists work.' }],
    });
    await open(page);

    await expect(page.locator('#tier-page-intro'), 'the team list is the site\'s own').toBeVisible();
    await expect(page.locator('.ctl-intro')).toContainText('Kept by the team.');
    await page.click('[data-list-slug="owner"]');
    await expect(page.locator('#tier-page-intro')).toBeHidden();
    await page.click('[data-list-slug="dogslamloop"]');
    await expect(page.locator('#tier-page-intro')).toBeVisible();
});

test('an empty team list says it has not been filled in', async ({ page }) => {
    await mockLists(page, { lists: [teamList({ tiers: [] }), list()] });
    await open(page);

    await expect(page.locator('.empty-tab-msg')).toHaveText('This list has not been filled in yet.');
});

test('every list arrives with the picker, so switching asks for nothing more', async ({ page }) => {
    await mockLists(page, { lists: [teamList(), list(), list({ slug: 'guest', author_name: 'frameperfect' })] });
    await open(page);
    await page.click('[data-list-slug="guest"]');
    await expect(page.locator('.ctl-author')).toHaveText('frameperfect');
    await page.click('[data-list-slug="dogslamloop"]');
    await expect(page.locator('.ctl-author')).toHaveText('Dogslamloop Tier List');

    expect(await page.evaluate(() => window.__listReads || 0)).toBe(0);
});

test('signed out, the team tools never load', async ({ page }) => {
    const asked = [];
    page.on('request', r => { if (/tier-team\.(js|css)/.test(r.url())) asked.push(r.url()); });
    await mockLists(page, { lists: [teamList()] });
    await open(page);

    await expect(page.locator('.ctl-author')).toHaveText('Dogslamloop Tier List');
    await expect(page.locator('#tier-team-section')).toHaveCount(0);
    await expect(page.locator('#btn-edit-team-list')).toHaveCount(0);
    expect(asked).toEqual([]);
});

test('clicking a name loads that person\'s list', async ({ page }) => {
    await mockLists(page, { lists: [list()] });
    await open(page);

    await page.click('[data-list-slug="owner"]');

    await expect(page.locator('.ctl-author')).toHaveText('Air Putrifier');
    await expect(page.locator('.ctl-row')).toHaveCount(3);
    await expect(page.locator('.ctl-label').first()).toHaveText('S');
    await expect(page.locator('.ctl-author-btn.active')).toHaveCount(1);
    await expect(page.locator('.ctl-nobody')).toHaveCount(0);
});

test('portraits resolve from page_id, the key the migration rewrote them to', async ({ page }) => {
    // The old tabs stored navigation display slugs and leaned on a normalizer;
    // three of the twenty-one differed from their real page id by more than
    // punctuation and only matched by luck. This lookup is exact.
    await mockLists(page, {
        lists: [list({ tiers: [{ name: 'S', color: '#f00', characters: ['aspiring_mangaka', 'crow_charmer', 'locust_guy'] }] })],
    });
    await open(page);
    await page.click('[data-list-slug="owner"]');

    const names = await page.locator('.tier-portrait-name').allTextContents();
    // These three are the reason the keys were rewritten: their navigation
    // slugs were Mangaka / Sus-Sister / Locust, which match neither their
    // page_id nor their display name. Resolving from page_id gets the proper
    // name out, which the old normalizer also managed - but only because the
    // slug happened to agree, which is not a property anybody was maintaining.
    expect(names).toEqual(['Aspiring Mangaka', 'Crow Charmer', 'Locust Guy']);
    // Resolved, so they link to the character page rather than dead-ending.
    const hrefs = await page.locator('.tier-portrait').evaluateAll(els => els.map(e => e.getAttribute('href')));
    expect(hrefs.every(h => h && h !== '#')).toBe(true);
});

test('an unresolved character key is visible rather than silently dropped', async ({ page }) => {
    // The migration keeps an unmatched key rather than discarding the
    // placement: losing one silently would be worse than showing one that
    // needs fixing.
    await mockLists(page, {
        lists: [list({ tiers: [{ name: 'S', color: '#f00', characters: ['ten_shadows', 'not_a_character'] }] })],
    });
    await open(page);
    await page.click('[data-list-slug="owner"]');

    await expect(page.locator('.tier-portrait')).toHaveCount(2);
    await expect(page.locator('.tier-portrait-name').nth(1)).toHaveText('not a character');
});

test('an empty tier says so instead of collapsing', async ({ page }) => {
    await mockLists(page, { lists: [list()] });
    await open(page);
    await page.click('[data-list-slug="owner"]');

    const lastRow = page.locator('.ctl-row').last();
    await expect(lastRow.locator('.ctl-label')).toHaveText('F');
    await expect(lastRow.locator('.ctl-empty-note')).toHaveText('nobody');
});

test('every move in the changelog carries its note', async ({ page }) => {
    // The owner's rule, enforced by NOT NULL plus a length floor in the
    // schema. A changelog saying "moved Vessel from D to B" and nothing else
    // is the artefact this was meant to prevent.
    await mockLists(page, {
        lists: [list()],
        changes: [
            { id: 'c1', list_id: 'id-owner', character_id: 'vessel', from_tier: 'F', to_tier: 'D', note: 'Buffed dash cancel makes the neutral survivable.', created_at: '2026-08-12T00:00:00Z' },
            { id: 'c2', list_id: 'id-owner', character_id: 'boomcat', from_tier: null, to_tier: 'B', note: 'New character, provisional placement.', created_at: '2026-08-11T00:00:00Z' },
        ],
    });
    await open(page);
    await page.click('[data-list-slug="owner"]');

    const entries = page.locator('.ctl-change');
    await expect(entries).toHaveCount(2);
    await expect(entries.nth(0).locator('.ctl-change-move')).toHaveText('F → D');
    await expect(entries.nth(0).locator('.ctl-change-note')).toContainText('dash cancel');
    // A first placement is a real event with its own wording.
    await expect(entries.nth(1).locator('.ctl-change-move')).toHaveText('added to B');

    const notes = await entries.locator('.ctl-change-note').allTextContents();
    expect(notes.every(n => n.trim().length > 0), 'no move without a note').toBe(true);
});

// v1.0 Part 3 (owner, 2026-10-10): "20 changelogs per page". It used to load
// the latest 100 and show nothing older.
test('the changelog shows 20 moves a page, newest first, and every page is reachable', async ({ page }) => {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    // 45 moves, newest first; Ten Shadows moves only in the oldest one.
    const changes = Array.from({ length: 45 }, (_, i) => ({
        id: `c${i}`, list_id: 'id-owner',
        character_id: i === 44 ? 'ten_shadows' : 'vessel',
        from_tier: 'B', to_tier: 'A', note: `move ${i}`,
        created_at: new Date(Date.parse('2026-09-30T00:00:00Z') - i * 3600000).toISOString(),
    }));
    await mockLists(page, { lists: [list()], changes });
    await open(page);
    await page.click('[data-list-slug="owner"]');

    const notes = page.locator('.ctl-change .ctl-change-note');
    await expect(notes).toHaveCount(20);
    await expect(notes.first()).toHaveText('move 0');
    await expect(notes.last()).toHaveText('move 19');
    await expect(page.locator('.ctl-pager .ctl-page-label')).toHaveText('Page 1 of 3');
    await expect(page.locator('.ctl-pager button', { hasText: 'NEWER' })).toHaveCount(0);

    await page.locator('.ctl-pager button', { hasText: 'OLDER' }).click();
    await expect(notes.first()).toHaveText('move 20');
    await page.locator('.ctl-pager button', { hasText: 'OLDER' }).click();
    await expect(notes).toHaveCount(5);
    await expect(notes.last()).toHaveText('move 44');
    await expect(page.locator('.ctl-pager button', { hasText: 'OLDER' })).toHaveCount(0);
    await page.locator('.ctl-pager button', { hasText: 'NEWER' }).click();
    await expect(notes.first()).toHaveText('move 20');

    // Each page asked for its own 20.
    const ranges = await page.evaluate(() => window.__changeQueries.filter(q => q.range).map(q => q.range));
    expect(ranges).toEqual([[0, 19], [20, 39], [40, 59], [20, 39]]);

    // The portrait tooltips do not shrink to one page: Ten Shadows's only
    // move is on page 3 and its portrait still has it.
    await page.hover('[data-ctl-char="ten_shadows"]');
    await expect(page.locator(`${TIP} .ctl-tip-note`)).toHaveText('move 44');
    expect(errors).toEqual([]);
});

test('the picker says when each list was last updated', async ({ page }) => {
    // What gives a returning reader a reason to pick one out of several.
    await mockLists(page, {
        lists: [
            list({ slug: 'a', author_name: 'alpha', updated_at: new Date().toISOString() }),
            list({ slug: 'b', author_name: 'beta', updated_at: new Date(Date.now() - 5 * 86400000).toISOString() }),
        ],
    });
    await open(page);

    await expect(page.locator('[data-list-slug="a"] .ctl-author-updated')).toHaveText('updated today');
    await expect(page.locator('[data-list-slug="b"] .ctl-author-updated')).toHaveText('updated 5 days ago');
});

test('a shared ?list= link opens on that person', async ({ page }) => {
    await mockLists(page, { lists: [list(), list({ slug: 'guest', author_name: 'frameperfect' })] });
    await open(page, `${PAGE}?list=guest`);

    await expect(page.locator('.ctl-author')).toHaveText('frameperfect');
    await expect(page.locator('[data-list-slug="guest"]')).toHaveClass(/active/);
});

test('an unknown ?list= still lands on nobody rather than erroring', async ({ page }) => {
    await mockLists(page, { lists: [list()] });
    await open(page, `${PAGE}?list=does-not-exist`);

    await expect(page.locator('.ctl-nobody')).toBeVisible();
});

test('author names and notes are never parsed as markup', async ({ page }) => {
    await mockLists(page, {
        lists: [list({ author_name: '<img src=x onerror="window.__pwned=1">evil', blurb: '<b>bold</b>' })],
        changes: [{ id: 'c1', list_id: 'id-owner', character_id: 'vessel', from_tier: 'F', to_tier: 'D', note: '<script>window.__pwned2=1</script>', created_at: '2026-08-12T00:00:00Z' }],
    });
    await open(page);
    await page.click('[data-list-slug="owner"]');

    const result = await page.evaluate(() => ({
        pwned: !!window.__pwned,
        pwned2: !!window.__pwned2,
        imgs: document.querySelectorAll('#tier-list-ui img:not(.tier-portrait-img)').length,
        bolds: document.querySelectorAll('#tier-list-ui b, #changelog-container b').length,
        scripts: document.querySelectorAll('#changelog-container script').length,
    }));

    expect(result.pwned).toBe(false);
    expect(result.pwned2).toBe(false);
    expect(result.imgs).toBe(0);
    expect(result.bolds).toBe(0);
    expect(result.scripts).toBe(0);
});

test('a missing migration says so rather than rendering a broken page', async ({ page }) => {
    // The normal state between writing the migration and the release.
    const pageErrors = [];
    page.on('pageerror', e => pageErrors.push(e.message));

    await mockLists(page, { listError: { code: 'PGRST205', message: 'Could not find the table' } });
    await open(page);

    await expect(page.locator('#tier-list-ui')).toContainText('next release');
    expect(pageErrors).toEqual([]);
});

test('the served page carries no hand-written introduction', async ({ request }) => {
    // This test used to hold the page TO its hand-written introduction. The
    // owner rewrote the stored one and had the old copy removed (v1.0 Part 3,
    // 2026-10-08), so the served markup holds only a loading line.
    const html = await (await request.get(PAGE)).text();
    const body = /<div id="tier-page-intro-body">([\s\S]*?)<\/div>/.exec(html);
    expect(body, 'the introduction container').not.toBeNull();
    expect(body[1].replace(/<[^>]+>/g, '').trim()).toBe('Loading...');
});

// --- INTRODUCTIONS (v0.14 owner tools) -----------------------------------
//
// Two introductions exist and only one is ever on screen: the page's own,
// shown before anybody is picked, and the author's, shown in its place once
// somebody is. That swap is the feature - two stacked would make every list
// read as a subsection of the owner's page, which is the opposite of what
// attributing them was for.

test('the page introduction shows while nobody is picked', async ({ page }) => {
    await mockLists(page, { lists: [list()] });
    await open(page);

    await expect(page.locator('#tier-page-intro')).toBeVisible();
    await expect(page.locator('.ctl-intro')).toHaveCount(0);
});

test('picking a person swaps the page introduction for theirs', async ({ page }) => {
    await mockLists(page, {
        lists: [list({ intro: [{ type: 'paragraph', content: 'I play zoners and rate them kindly.' }] })],
    });
    await open(page);

    await page.click('[data-list-slug="owner"]');

    await expect(page.locator('#tier-page-intro'), 'the page speaks until somebody else does').toBeHidden();
    const intro = page.locator('.ctl-intro');
    await expect(intro).toBeVisible();
    await expect(intro).toContainText('Tier List Introduction');
    await expect(intro).toContainText('zoners');
});

test('the introduction sits above the tiers, not below them', async ({ page }) => {
    // A reader should meet the author before the ranking, and the reasoning
    // only after it - otherwise the argument arrives before the thing it is
    // about.
    await mockLists(page, {
        lists: [list({ intro: [{ type: 'paragraph', content: 'who I am' }] })],
    });
    await open(page);
    await page.click('[data-list-slug="owner"]');

    const order = await page.evaluate(() => {
        const intro = document.querySelector('.ctl-intro');
        const firstRow = document.querySelector('.ctl-row');
        return !!(intro && firstRow
            && (intro.compareDocumentPosition(firstRow) & Node.DOCUMENT_POSITION_FOLLOWING));
    });
    expect(order).toBe(true);
});

test('going back to nobody brings the page introduction back', async ({ page }) => {
    await mockLists(page, {
        lists: [list({ intro: [{ type: 'paragraph', content: 'mine' }] })],
    });
    await open(page, `${PAGE}?list=owner`);

    await expect(page.locator('#tier-page-intro')).toBeHidden();

    // Reloading without the parameter is how a reader gets back to the picker.
    await page.goto(PAGE, { waitUntil: 'networkidle' });
    await expect(page.locator('#tier-page-intro')).toBeVisible();
});

// The sidebar's "On this page" (v1.1 batch 10). Nothing on this page asked for
// it before, so it said "Loading contents..." for good. It follows what is
// showing: a heading in a section the page has hidden is not listed.
const tocLinks = (page) => page.locator('#dynamic-toc a');

test('the contents list the page introduction while nobody is picked', async ({ page }) => {
    await mockLists(page, {
        lists: [list()],
        intro: [{ type: 'heading', content: 'How These Lists Work', size: 'h2' }],
    });
    await open(page);

    await expect(page.locator('#dynamic-toc')).not.toContainText('Loading contents');
    await expect(tocLinks(page)).toHaveText(['How These Lists Work']);
});

test('an introduction that arrives after the lists still reaches the contents', async ({ page }) => {
    await mockLists(page, {
        lists: [list()],
        intro: [{ type: 'heading', content: 'How These Lists Work', size: 'h2' }],
        introDelay: 2500,
    });
    await open(page);
    await expect(page.locator('.ctl-nobody')).toBeVisible();

    await expect(tocLinks(page)).toHaveText(['How These Lists Work'], { timeout: 10000 });
});

test('picking a person swaps the contents to their list', async ({ page }) => {
    await mockLists(page, {
        lists: [list({ reasoning: [{ type: 'heading', content: 'Why Zoners Win', size: 'h3' }] })],
        intro: [{ type: 'heading', content: 'How These Lists Work', size: 'h2' }],
    });
    await open(page);
    await expect(tocLinks(page)).toHaveText(['How These Lists Work']);

    await page.click('[data-list-slug="owner"]');

    await expect(tocLinks(page)).toHaveText(['Reasoning & Changelogs', 'Why Zoners Win']);
    await tocLinks(page).filter({ hasText: 'Why Zoners Win' }).click();
    await expect.poll(() => page.evaluate(() => location.hash)).toBe('#sec-why-zoners-win');
});

test('a list with no introduction simply has none', async ({ page }) => {
    // Nobody is obliged to write one, and an empty bordered box would read as
    // something failing to load.
    await mockLists(page, { lists: [list({ intro: [] })] });
    await open(page);
    await page.click('[data-list-slug="owner"]');

    await expect(page.locator('.ctl-intro')).toHaveCount(0);
    await expect(page.locator('.ctl-row')).toHaveCount(3);
});

test('the reasoning actually renders, which it could not before', async ({ page }) => {
    // A regression test for a bug that shipped in PR #81 and was invisible for
    // a day: js/pages/core/page_render.js was not loaded on this page, so
    // generateHTMLForBlocks did not exist and the reasoning section could
    // never have rendered at all.
    //
    // Thirteen tests missed it because every fixture had `reasoning: []`. An
    // empty array takes the same branch as a missing renderer, so the tests
    // agreed with the bug. This one supplies content, which is the only way
    // the difference is observable.
    await mockLists(page, {
        lists: [list({
            reasoning: [
                { type: 'heading', content: 'On the top tier' },
                { type: 'paragraph', content: 'Ten Shadows wins neutral for free.' },
            ],
        })],
    });
    await open(page);
    await page.click('[data-list-slug="owner"]');

    const reasoning = page.locator('.ctl-reasoning');
    await expect(reasoning).toBeVisible();
    await expect(reasoning).toContainText('On the top tier');
    await expect(reasoning).toContainText('wins neutral for free');

    // Rendered as real markup by the site's own block renderer, not dumped as
    // text - which is the whole reason for reusing it.
    const headings = await reasoning.locator('h1, h2, h3, h4').count();
    expect(headings).toBeGreaterThan(0);
});

test('the block renderer is present on this page at all', async ({ page }) => {
    // The direct form of the same check. Both introductions and the reasoning
    // depend on it, and its absence degrades silently to rendering nothing.
    await mockLists(page, { lists: [list()] });
    await open(page);

    const available = await page.evaluate(() => typeof window.generateHTMLForBlocks === 'function');
    expect(available, 'js/pages/core/page_render.js must be loaded for the block sections to render').toBe(true);
});

// --- THE STOREFRONT (v0.14) ----------------------------------------------
//
// The foundations were reworked over several PRs and the page's own chrome was
// left behind: its edit button still pointed at the contributor editor, and
// its sidebar header ran off the right edge of the window.

test('the edit button opens the tier list editor, not the page editor', async ({ page, request }) => {
    // The old button routed to edit.html, which edits the page_data row holding
    // the retired 22-tab shape - so it opened the wrong editor on data nothing
    // renders any more.
    const html = await (await request.get(PAGE)).text();
    await page.goto('about:blank');

    const wiring = await page.evaluate((html) => {
        const doc = new DOMParser().parseFromString(html, 'text/html');
        const btn = doc.getElementById('btn-edit-current-tab');
        return {
            exists: !!btn,
            href: btn ? btn.getAttribute('href') : null,
            // The id is kept - tests/routing.spec.js asserts elevated pages
            // still offer an edit affordance, and that is still true. What had
            // to change is the destination, and that nothing re-binds it.
            //
            // There is no separate mobile copy any more: the sidebar this
            // button lives in became a drawer on 2026-08-14, so a phone
            // reaches this exact element rather than a duplicate of it.
            mobileDuplicate: !!doc.getElementById('btn-edit-current-tab-mobile'),
            callsOldWiring: html.includes('initTabEditorButtons('),
        };
    }, html);

    expect(wiring.exists).toBe(true);
    expect(wiring.href).toContain('tier-editor.html');
    expect(wiring.href).not.toContain('edit.html');
    expect(wiring.mobileDuplicate, 'the drawer carries the real button now').toBe(false);
    expect(wiring.callsOldWiring, 'nothing re-points it at edit.html/history.html').toBe(false);
});

test('the sidebar header stays inside the window', async ({ page }) => {
    // The reported symptom: title and buttons on one non-wrapping row, running
    // past the right edge. Measured against the viewport rather than compared
    // to a pixel value, so it is not an OS-dependent assertion.
    await mockLists(page, { lists: [list()] });
    await open(page);

    const overflow = await page.evaluate(() => {
        const header = document.querySelector('.tierlist-sidebar-header');
        if (!header) return { missing: true };
        const rect = header.getBoundingClientRect();
        const widest = Array.from(header.querySelectorAll('*'))
            .reduce((max, el) => Math.max(max, el.getBoundingClientRect().right), 0);
        return {
            missing: false,
            headerRight: rect.right,
            widestChildRight: widest,
            viewportWidth: window.innerWidth,
            documentScrolls: document.documentElement.scrollWidth > document.documentElement.clientWidth,
        };
    });

    expect(overflow.missing).toBe(false);
    expect(overflow.widestChildRight).toBeLessThanOrEqual(overflow.viewportWidth);
    expect(overflow.headerRight).toBeLessThanOrEqual(overflow.viewportWidth);
    expect(overflow.documentScrolls, 'nothing pushes the page sideways').toBe(false);
});

// --- v0.18 FT4: PORTRAITS OR ICONS, THE LIST'S OWN CHOICE ---
//
// Every certified list drew the wiki PORTRAITS - a tall crop of a full-body
// render. The roster icons added in v0.16 are square and flat and read far
// better twenty-across on a tier row, so the owner asked (2026-09-08) for the
// contributor who holds a list to pick between them.
//
// Per list, not per site: two lists sit side by side in the same picker, and a
// reader following a shared ?list= link has to see what its author chose.

test('a list set to icons draws the roster icon, derived from the page id', async ({ page }) => {
    await mockLists(page, {
        lists: [list({
            art_style: 'icon',
            tiers: [{ name: 'S', color: '#f00', characters: ['ten_shadows', 'crow_charmer'] }],
        })],
    });
    await open(page);
    await page.click('[data-list-slug="owner"]');

    const srcs = await page.locator('.tier-portrait-img')
        .evaluateAll(els => els.map(e => e.getAttribute('src')));

    // DERIVED by the roster's own rosterIconPath, not looked up in a second
    // manifest - so an icon the owner drops in appears here the day it appears
    // on the roster, with nothing to regenerate.
    expect(srcs).toHaveLength(2);
    expect(srcs[0]).toContain('medias/images/TenShadowsIcon.webp');
    expect(srcs[1]).toContain('medias/images/CrowCharmerIcon.webp');
    expect(srcs.every(s => !s.includes('medias/portraits/'))).toBe(true);
});

// v1.1 batch 10: icons have see-through parts, and the name behind them
// showed through.
test('behind a loaded icon the name is hidden, and a missing icon still shows it', async ({ page }) => {
    await page.route(/\/medias\/images\/CrowCharmerIcon\.webp/, r => r.fulfill({ status: 404, body: '' }));
    await mockLists(page, {
        lists: [list({
            art_style: 'icon',
            tiers: [{ name: 'S', color: '#f00', characters: ['ten_shadows', 'crow_charmer'] }],
        })],
    });
    await open(page);
    await page.click('[data-list-slug="owner"]');

    const name = (id) => page.locator(`[data-ctl-char="${id}"] .tier-portrait-name`);
    await expect(name('ten_shadows')).toBeHidden();
    await expect(name('crow_charmer')).toBeVisible();
});

test('a list left on portraits is untouched by the feature', async ({ page }) => {
    // The default, and the state every existing list is in. A migration that
    // changed what published lists look like would be a silent edit to other
    // people's work.
    await mockLists(page, {
        lists: [list({ tiers: [{ name: 'S', color: '#f00', characters: ['ten_shadows'] }] })],
    });
    await open(page);
    await page.click('[data-list-slug="owner"]');

    const src = await page.locator('.tier-portrait-img').first().getAttribute('src');
    expect(src, 'no art_style at all must render exactly as before').toContain('medias/portraits/');
    expect(src).not.toContain('medias/images/');
    await expect(page.locator('.tier-portrait-icon')).toHaveCount(0);
});

test('an unknown art_style falls back to portraits rather than breaking', async ({ page }) => {
    // The database CHECK keeps these out; this is the second line, for a row
    // written before the column existed or by something that bypassed it.
    await mockLists(page, {
        lists: [list({ art_style: 'nonsense', tiers: [{ name: 'S', color: '#f00', characters: ['ten_shadows'] }] })],
    });
    await open(page);
    await page.click('[data-list-slug="owner"]');

    const src = await page.locator('.tier-portrait-img').first().getAttribute('src');
    expect(src).toContain('medias/portraits/');
});

test('an icon is fitted, not cropped - measured off the browser', async ({ page }) => {
    // THE RENDERED CONSEQUENCE, not the class. A portrait is a tall crop and
    // wants object-fit: cover; an icon is already square and drawn to its own
    // edges, so cover TRIMS THE ART. Asserting the class would pass while the
    // icons were quietly cropped, which is the "thickened but not orange"
    // failure this project has already shipped once.
    await mockLists(page, {
        lists: [
            list({ slug: 'icons', art_style: 'icon', tiers: [{ name: 'S', color: '#f00', characters: ['ten_shadows'] }] }),
            list({ slug: 'faces', art_style: 'portrait', tiers: [{ name: 'S', color: '#f00', characters: ['ten_shadows'] }] }),
        ],
    });
    await open(page);

    await page.click('[data-list-slug="icons"]');
    const iconFit = await page.locator('.tier-portrait-img').first()
        .evaluate(el => getComputedStyle(el).objectFit);
    expect(iconFit, 'cropping a square icon trims its art').toBe('contain');

    await page.click('[data-list-slug="faces"]');
    const portraitFit = await page.locator('.tier-portrait-img').first()
        .evaluate(el => getComputedStyle(el).objectFit);
    expect(portraitFit, 'a tall render still wants cropping to a square').toBe('cover');
});

// --- v0.18 batch 3.5: an icon box looks like a roster card ---
//
// Owner, 2026-09-09: "try making the Boxes mimic the Boxes on the Roster
// Selection instead". The whole of that treatment is that the character's
// colour moves from the FILL to the BORDER over the site's dark ground - an
// icon is drawn to sit on that ground, so filling the box with the character's
// colour fights the art rather than framing it, and on a dark-coded character
// it leaves a dark icon on a dark square.

test('an icon box borrows the character colour for its border, not its fill', async ({ page }) => {
    await mockLists(page, {
        lists: [list({ art_style: 'icon', tiers: [{ name: 'S', color: '#f00', characters: ['ten_shadows'] }] })],
    });
    await open(page);
    await page.click('[data-list-slug="owner"]');

    const box = await page.locator('.tier-portrait').first().evaluate(el => {
        const cs = getComputedStyle(el);
        return {
            border: cs.borderTopColor,
            borderWidth: cs.borderTopWidth,
            background: cs.backgroundColor,
            hatching: cs.backgroundImage,
            charColor: el.style.getPropertyValue('--char-color').trim(),
            inlineBg: el.style.backgroundColor,
        };
    });

    // The colour travels as a custom property. An inline background would beat
    // the stylesheet rule that needs to read it, which is the same reasoning
    // js/dashboards/hub_roster.js gives for the roster grid.
    expect(box.charColor, 'the colour has to reach CSS to be usable as a border').toBeTruthy();
    expect(box.inlineBg, 'and must not also be painted as a fill').toBe('');

    // Ten Shadows is hsl(0, 0%, 47%) -> rgb(120, 120, 120).
    expect(box.border).toBe('rgb(120, 120, 120)');
    expect(box.borderWidth, 'matching .roster-card.has-icon').toBe('3px');
    // Dark ground with the site's diagonal hatching, copied from Cards.css.
    expect(box.hatching).toContain('repeating-linear-gradient');
    expect(box.background).not.toBe('rgb(120, 120, 120)');
});

test('a portrait box still fills with the character colour', async ({ page }) => {
    // The other half, and the one that proves the branch above is a branch. A
    // rule that applied to both would have made every existing list change
    // appearance, which is a silent edit to other people's work.
    await mockLists(page, {
        lists: [list({ tiers: [{ name: 'S', color: '#f00', characters: ['ten_shadows'] }] })],
    });
    await open(page);
    await page.click('[data-list-slug="owner"]');

    const box = await page.locator('.tier-portrait').first().evaluate(el => ({
        background: getComputedStyle(el).backgroundColor,
        borderWidth: getComputedStyle(el).borderTopWidth,
        charColor: el.style.getPropertyValue('--char-color').trim(),
    }));

    expect(box.background, 'the fill is the character colour, as before').toBe('rgb(120, 120, 120)');
    expect(box.borderWidth, 'and the border stays the shared 2px').toBe('2px');
    expect(box.charColor, 'no custom property in portrait mode').toBe('');
});

// --- HOVER A PORTRAIT, SEE WHY IT MOVED (owner, 2026-09-20) ---
//
// A changelog under the board answers "what changed" for the list. It does not
// answer "why is THIS character here", which is the question a reader has while
// looking at one icon. The hover puts that character's most recent move on the
// icon itself.
//
// Built from the changelog rows already fetched for the list, so the two can
// never disagree about what the most recent move was - and they share one
// function for how a move reads, so they cannot disagree about the wording
// either.

const TIP = '#wiki-frame-tooltip';

test('hovering a portrait shows that character last move', async ({ page }) => {
    await mockLists(page, {
        lists: [list()],
        changes: [
            { id: 'c1', list_id: 'id-owner', character_id: 'ten_shadows', from_tier: 'A', to_tier: 'S', note: 'Nue carries the whole neutral now.', author_name: 'Air Putrifier', created_at: '2026-09-01T00:00:00Z' },
        ],
    });
    await open(page);
    await page.click('[data-list-slug="owner"]');
    await expect(page.locator('.ctl-change')).toHaveCount(1);

    await page.hover('[data-ctl-char="ten_shadows"]');

    const tip = page.locator(TIP);
    await expect(tip).toBeVisible();
    await expect(tip.locator('.ctl-tip-move')).toHaveText('A → S');
    await expect(tip.locator('.ctl-tip-note')).toContainText('Nue carries');
    await expect(tip.locator('.ctl-tip-author')).toContainText('Air Putrifier');

    // The browser's own tooltip is dropped, or it sits on top of this one.
    // The name is not lost - it renders under the portrait already.
    const native = await page.getAttribute('[data-ctl-char="ten_shadows"]', 'data-tip');
    expect(native).toBeNull();
    await expect(page.locator('[data-ctl-char="ten_shadows"] .tier-portrait-name')).toHaveText('Ten Shadows');
});

test('it is the MOST RECENT move, not the first one found', async ({ page }) => {
    await mockLists(page, {
        lists: [list()],
        // Newest first, which is the order the query asks for - so a reading
        // that took the last match, or sorted again by its own rule, would
        // show the older one here.
        changes: [
            { id: 'new', list_id: 'id-owner', character_id: 'ten_shadows', from_tier: 'B', to_tier: 'S', note: 'The recent one.', created_at: '2026-09-10T00:00:00Z' },
            { id: 'old', list_id: 'id-owner', character_id: 'ten_shadows', from_tier: 'C', to_tier: 'B', note: 'The older one.', created_at: '2026-01-01T00:00:00Z' },
        ],
    });
    await open(page);
    await page.click('[data-list-slug="owner"]');
    await page.hover('[data-ctl-char="ten_shadows"]');

    await expect(page.locator(`${TIP} .ctl-tip-note`)).toHaveText('The recent one.');
    await expect(page.locator(`${TIP} .ctl-tip-move`)).toHaveText('B → S');
});

test('a character with nothing recorded keeps its name tooltip', async ({ page }) => {
    await mockLists(page, {
        lists: [list()],
        changes: [
            { id: 'c1', list_id: 'id-owner', character_id: 'ten_shadows', from_tier: 'A', to_tier: 'S', note: 'Moved.', created_at: '2026-09-01T00:00:00Z' },
        ],
    });
    await open(page);
    await page.click('[data-list-slug="owner"]');

    // puppet_master is on the board and absent from the changelog. Inventing a
    // tooltip for it would be claiming a history it does not have.
    const native = await page.getAttribute('[data-ctl-char="puppet_master"]', 'data-tip');
    expect(native).toBe('Puppet Master');

    await page.hover('[data-ctl-char="puppet_master"]');
    await page.waitForTimeout(150);
    await expect(page.locator(TIP)).toBeHidden();
});

test('the tooltip and the changelog say a move the same way', async ({ page }) => {
    await mockLists(page, {
        lists: [list()],
        // A first placement, which has its own wording - the case most likely
        // to drift between two copies of the phrasing.
        changes: [
            { id: 'c1', list_id: 'id-owner', character_id: 'true_cannon', from_tier: null, to_tier: 'A', note: 'New character, provisional.', created_at: '2026-09-01T00:00:00Z' },
        ],
    });
    await open(page);
    await page.click('[data-list-slug="owner"]');

    const inList = await page.locator('.ctl-change-move').first().textContent();
    await page.hover('[data-ctl-char="true_cannon"]');
    const inTip = await page.locator(`${TIP} .ctl-tip-move`).textContent();

    expect(inList).toBe('added to A');
    expect(inTip, 'one function decides this, so they cannot drift').toBe(inList);
});

test('nothing in a change note becomes markup in the tooltip', async ({ page }) => {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));

    await mockLists(page, {
        lists: [list()],
        changes: [
            {
                id: 'c1', list_id: 'id-owner', character_id: 'ten_shadows',
                from_tier: '<img src=x onerror="window.__PWN=1">', to_tier: 'S',
                note: '<img src=x onerror="window.__PWN=1">',
                author_name: '<img src=x onerror="window.__PWN=1">',
                created_at: '2026-09-01T00:00:00Z',
            },
        ],
    });
    await open(page);
    await page.click('[data-list-slug="owner"]');
    await page.hover('[data-ctl-char="ten_shadows"]');
    await page.waitForTimeout(300);

    // bindTooltip assigns innerHTML, so this is a real sink - and the note and
    // author are written by whoever owns the list.
    const out = await page.evaluate(() => ({
        fired: !!window.__PWN,
        injected: document.querySelectorAll('#wiki-frame-tooltip img').length,
        note: document.querySelector('#wiki-frame-tooltip .ctl-tip-note').textContent,
    }));

    expect(errors).toEqual([]);
    expect(out.fired).toBe(false);
    expect(out.injected).toBe(0);
    expect(out.note, 'it survives escaped rather than being dropped').toContain('<img');
});

// --- THE PAGE INTRODUCTION'S ONLY COPY (v1.0 Part 3) ---
//
// The page used to ship the seeded introduction as a fallback, which showed
// until the stored one arrived, and stayed if it never did. The owner rewrote
// theirs and had the old one removed (2026-10-08). "Every list here belongs"
// is a phrase from it.
const OLD_INTRO = 'Every list here belongs';

test('the introduction is the stored one, and never the old copy', async ({ page }) => {
    await mockLists(page, { lists: [list()], intro: [{ type: 'paragraph', content: 'Stored introduction words.' }] });
    await open(page);

    const body = page.locator('#tier-page-intro-body');
    await expect(body).toContainText('Stored introduction words.');
    await expect(body).not.toContainText('Loading...');
    await expect(body).not.toContainText(OLD_INTRO);
});

test('a failed read of the introduction says so', async ({ page }) => {
    await mockLists(page, { lists: [list()], introError: { message: 'offline' } });
    await open(page);

    await expect(page.locator('#tier-page-intro-body')).toContainText('Could not load this text.');
    await expect(page.locator('#tier-page-intro-body')).not.toContainText(OLD_INTRO);
});

test('no stored introduction leaves the band empty, not loading', async ({ page }) => {
    await mockLists(page, { lists: [list()] });
    await open(page);

    await expect(page.locator('#tier-page-intro-body')).toHaveText('');
});

test('the Character Dashboard tier box has no "Community opinion" line', async ({ page }) => {
    // Owner, 2026-10-08: delete "Community opinion, not settled fact."
    await page.goto('/characters/index.html', { waitUntil: 'domcontentloaded' });
    const box = page.locator('#tierlist-section');
    await expect(box).toContainText('Community Tier List');
    await expect(box).not.toContainText('Community opinion');
});
