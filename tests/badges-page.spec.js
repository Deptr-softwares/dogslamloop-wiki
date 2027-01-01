// The badges page (badges.html): every badge in the catalog (window.SITE_BADGES), by
// group, with how many people hold it, and for a signed-in reader which are theirs and
// how far the counted ones are. The counts come from badge_holders(), read as anyone
// reads (no preflight); the reader's own from their profile row and my_badge_progress().
//
// Postgres is out of reach here: the two functions are probed on a local and a preview
// database. Every request is answered at the network, so these see what the page sends.
const { test, expect } = require('@playwright/test');

const BROWSER_OWN = /^(user-agent|referer|origin|accept-language|accept-encoding|host|connection|sec-.*)$/;
const unsafeHeaders = (headers) => Object.keys(headers)
    .filter(name => !BROWSER_OWN.test(name))
    .filter(name => !(name === 'accept' && headers.accept.length <= 128 && !/["():<>?@[\\\]{}\x7f]/.test(headers.accept)))
    .sort();

function signIn(page) {
    return page.addInitScript(() => {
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
                    const session = { access_token: 'signed-in-token', user: { id: 'u-me', email: 'me@example.test', user_metadata: {}, app_metadata: {}, identities: [] } };
                    client.auth.getSession = async () => ({ data: { session } });
                    client.auth.getUser = async () => ({ data: { user: session.user }, error: null });
                    client.auth.onAuthStateChange = () => ({ data: { subscription: { unsubscribe() {} } } });
                    return client;
                };
            },
        });
    });
}

const json = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

// holders: badge_holders()'s rows, or an error status. held/progress: the reader's.
async function serve(page, { holders = [], held = null, progress = null, failProgress = false } = {}) {
    const asked = { holders: [], progress: [], profile: [] };
    await page.route('**/rest/v1/**', route => json(route, []));
    await page.route('**/rest/v1/rpc/badge_holders*', async (route) => {
        asked.holders.push({ method: route.request().method(), headers: await route.request().allHeaders() });
        if (typeof holders === 'number') return json(route, { code: 'PGRST202', message: 'Could not find the function' }, holders);
        return json(route, holders);
    });
    await page.route('**/rest/v1/rpc/my_badge_progress*', async (route) => {
        asked.progress.push({ method: route.request().method(), headers: await route.request().allHeaders() });
        if (failProgress) return json(route, { code: 'PGRST202', message: 'Could not find the function' }, 404);
        return json(route, progress);
    });
    await page.route('**/rest/v1/user_profiles*', async (route) => {
        const request = route.request();
        asked.profile.push(new URL(request.url()));
        const row = held && { badges: held };
        const one = /vnd\.pgrst\.object/.test((await request.allHeaders()).accept || '');
        return json(route, one ? row : (row ? [row] : []));
    });
    return asked;
}

async function open(page) {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto('/badges.html', { waitUntil: 'networkidle' });
    await expect(page.locator('#badges-root .badges-card').first()).toBeVisible();
    return errors;
}

const catalog = page => page.evaluate(() => ({
    order: Object.keys(window.SITE_BADGES),
    badges: window.SITE_BADGES,
    groups: window.BADGE_GROUPS,
}));
const cardOf = (page, id) => page.locator(`.badges-card[data-badge="${id}"]`);

test('every badge is on the page, under its group, in the catalog order, with how many hold it', async ({ page }) => {
    const asked = await serve(page, {
        holders: [{ badge: 'rank-novice', holders: 130 }, { badge: 'rank-journeyman', holders: 20 }, { badge: 'rank-virtuoso', holders: 1 }, { badge: 'specialist', holders: 2 }],
    });
    const errors = await open(page);
    const { order, badges, groups } = await catalog(page);

    // From the catalog, never a count typed here.
    const drawn = await page.locator('.badges-card').evaluateAll(cards => cards.map(c => c.dataset.badge));
    expect(drawn).toEqual(Object.keys(groups).flatMap(g => order.filter(id => badges[id].group === g)));
    for (const [group, title] of Object.entries(groups)) {
        const section = page.locator('.badges-group', { has: page.locator(`#badges-${group}`) });
        await expect(section.locator('h2')).toHaveText(title);
        await expect(section.locator('.badges-card')).toHaveCount(order.filter(id => badges[id].group === group).length);
    }
    // Each with its picture, name and how it is earned.
    const goat = cardOf(page, 'goat');
    await expect(goat.locator('.user-badge')).toBeVisible();
    await expect(goat.locator('.badge-words strong')).toHaveText(badges.goat.name);
    await expect(goat).toContainText(badges.goat.how);

    // A rank's people are everyone at it or above: each holds only their highest.
    await expect(cardOf(page, 'rank-virtuoso').locator('.badges-card-holders')).toHaveText('1 person already has this');
    await expect(cardOf(page, 'rank-grandmaster').locator('.badges-card-holders')).toHaveText('1 person already has this');
    await expect(cardOf(page, 'rank-journeyman').locator('.badges-card-holders')).toHaveText('21 people already have this');
    await expect(cardOf(page, 'rank-apprentice').locator('.badges-card-holders')).toHaveText('21 people already have this');
    await expect(cardOf(page, 'rank-novice').locator('.badges-card-holders')).toHaveText('151 people already have this');
    await expect(cardOf(page, 'specialist').locator('.badges-card-holders')).toHaveText('2 people already have this');
    await expect(goat.locator('.badges-card-holders')).toHaveText('Nobody has it yet');

    // A past event's says so; one that can still be earned does not.
    await expect(cardOf(page, 'halloween-2026-gold')).toContainText('Cannot be earned any more');
    await expect(goat.locator('.badges-card-ended')).toHaveCount(0);

    // Signed out: nothing is the reader's, and none is dimmed.
    await expect(page.locator('.badges-mine, .badges-card-had, .badges-card-count, .badges-card .profile-badges-bar')).toHaveCount(0);
    await expect(page.locator('.badges-card.is-locked')).toHaveCount(0);
    expect(asked.progress).toEqual([]);

    // The count is read the way anyone reads: a GET with nothing the browser asks about first.
    expect(asked.holders).toHaveLength(1);
    expect(asked.holders[0].method).toBe('GET');
    expect(unsafeHeaders(asked.holders[0].headers)).toEqual([]);
    expect(errors).toEqual([]);
});

test('signed in: their badges are marked, a rank below theirs counts as had, and each counted one shows how far', async ({ page }) => {
    await signIn(page);
    const asked = await serve(page, {
        holders: [{ badge: 'rank-journeyman', holders: 20 }],
        held: ['halloween-2026', 'rank-journeyman', 'specialist:salaryman'],
        progress: { approved: 17, one_character: 41, characters: 5, all_characters: 26, posts: 3, edit_days: 4, days_on_site: 200 },
    });
    const errors = await open(page);
    const { order, badges } = await catalog(page);

    const had = ['rank-novice', 'rank-apprentice', 'rank-journeyman', 'specialist', 'halloween-2026'];
    for (const id of order) {
        const card = cardOf(page, id);
        if (had.includes(id)) {
            await expect(card.locator('.badges-card-had'), id).toHaveText('OBTAINED');
            await expect(card.locator('.badges-card-count'), id).toHaveCount(0);
        } else {
            await expect(card.locator('.badges-card-had'), id).toHaveCount(0);
        }
    }
    await expect(page.locator('.badges-mine')).toHaveText(`You have ${had.length} of ${order.length}`);

    // The next rank, and Jack of all Trades, from my_badge_progress()'s numbers.
    await expect(cardOf(page, 'rank-adept').locator('.badges-card-count')).toHaveText('17 of 25');
    await expect(cardOf(page, 'rank-virtuoso').locator('.badges-card-count')).toHaveText('17 of 1,000');
    await expect(cardOf(page, 'jack-of-all-trades').locator('.badges-card-count')).toHaveText(`5 of ${badges['jack-of-all-trades'].goal}`);
    // Out of every character there is, which the database counts.
    await expect(cardOf(page, 'master-of-all').locator('.badges-card-count')).toHaveText('5 of 26');
    await expect(cardOf(page, 'regular').locator('.badges-card-count')).toHaveText('3 of 10');
    await expect(cardOf(page, 'dedicated').locator('.badges-card-count')).toHaveText('4 of 7');
    await expect(cardOf(page, 'one-year-in').locator('.badges-card-count')).toHaveText('200 of 365');
    // A count the database has no number for yet (an older database) shows no bar.
    await expect(cardOf(page, 'historian').locator('.badges-card-count')).toHaveCount(0);
    const filled = await cardOf(page, 'rank-adept').locator('.profile-badges-bar').evaluate(bar => bar.firstElementChild.getBoundingClientRect().width / bar.getBoundingClientRect().width);
    expect(filled).toBeCloseTo(17 / 25, 1);
    // In the badge's own color, the one its slot is framed in.
    const paint = await cardOf(page, 'rank-adept').evaluate(card => ({
        bar: getComputedStyle(card.querySelector('.profile-badges-bar span')).backgroundColor,
        frame: getComputedStyle(card.querySelector('.user-badge')).borderTopColor,
    }));
    expect(paint.bar).toBe(paint.frame);
    // Earned another way, there is no number to show.
    await expect(cardOf(page, 'first-responder').locator('.badges-card-count')).toHaveCount(0);
    await expect(cardOf(page, 'halloween-2026-gold').locator('.badges-card-count')).toHaveCount(0);

    // Theirs in color, the rest dimmed.
    const look = id => cardOf(page, id).locator('.user-badge').evaluate(s => ({ opacity: Number(getComputedStyle(s).opacity), filter: getComputedStyle(s).filter }));
    expect(await look('rank-journeyman')).toEqual({ opacity: 1, filter: 'none' });
    const locked = await look('rank-adept');
    expect(locked.opacity).toBeLessThan(1);
    expect(locked.filter).toContain('grayscale');

    // Their own row, and nobody else's.
    expect(asked.profile.map(u => u.searchParams.get('user_id'))).toEqual(['eq.u-me']);
    expect(asked.progress).toHaveLength(1);
    expect(errors).toEqual([]);
});

test('a banned account sees its badges marked and no bars toward more', async ({ page }) => {
    await signIn(page);
    await serve(page, { held: ['rank-novice'], progress: null });
    const errors = await open(page);
    await expect(cardOf(page, 'rank-novice').locator('.badges-card-had')).toHaveText('OBTAINED');
    await expect(page.locator('.badges-mine')).toContainText('You have 1 of');
    await expect(page.locator('.badges-card-count')).toHaveCount(0);
    expect(errors).toEqual([]);
});

test('when the counts or their own badges cannot be read, it says so and still lists every badge', async ({ page }) => {
    await signIn(page);
    await serve(page, { holders: 404, failProgress: true, held: ['rank-novice'] });
    const errors = await open(page);
    const { order } = await catalog(page);
    await expect(page.locator('.badges-card')).toHaveCount(order.length);
    await expect(page.locator('.badges-note')).toHaveText(['Could not count who has each badge.', 'Could not read your badges. Try refreshing.']);
    await expect(page.locator('.badges-card-holders, .badges-card-had, .badges-mine')).toHaveCount(0);
    expect(errors).toEqual([]);
});

test('on a phone the count of a badge drops under its words, inside the screen', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await serve(page, { holders: [{ badge: 'goat', holders: 3 }] });
    await open(page);
    const box = await cardOf(page, 'goat').evaluate(card => {
        const words = card.querySelector('.badge-words').getBoundingClientRect();
        const side = card.querySelector('.badges-card-side').getBoundingClientRect();
        const slot = card.querySelector('.user-badge').getBoundingClientRect();
        const count = card.querySelector('.badges-card-holders').getBoundingClientRect();
        return { below: side.top >= words.bottom - 1, right: side.right, width: document.documentElement.clientWidth, offset: count.left - slot.left };
    });
    expect(box.below).toBe(true);
    expect(box.right).toBeLessThanOrEqual(box.width);
    // Under the badge, from its left edge, rather than pushed to the right.
    expect(Math.abs(box.offset)).toBeLessThanOrEqual(2);
});

test('when the badges themselves cannot be loaded, it says so and draws none', async ({ page }) => {
    await serve(page, { holders: [] });
    await page.route('**/js/utility/user_badges.js*', route => route.abort());
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto('/badges.html', { waitUntil: 'networkidle' });
    await expect(page.locator('.badges-note')).toHaveText('Could not load the badges. Try refreshing.');
    await expect(page.locator('.badges-card')).toHaveCount(0);
    expect(errors).toEqual([]);
});

// check_my_badges(), which site_account.js asks on every page for whoever is signed in.
async function countChecks(page, { fail = false } = {}) {
    const asked = [];
    await page.route('**/rest/v1/rpc/check_my_badges*', (route) => {
        asked.push(route.request().method());
        return fail ? json(route, { code: 'PGRST202', message: 'Could not find the function' }, 404) : route.fulfill({ status: 204, body: '' });
    });
    return asked;
}

test('signed in, the database counts their badges once a day, and again after a failure', async ({ page }) => {
    await signIn(page);
    await serve(page, { held: [] });
    const asked = await countChecks(page);
    await open(page);
    await expect.poll(() => asked.length).toBe(1);
    expect(asked[0]).toBe('POST');
    expect(await page.evaluate(() => localStorage.getItem('dsl_badges_checked_u-me'))).toBe(new Date().toISOString().slice(0, 10));
    await page.goto('/forum.html', { waitUntil: 'networkidle' });
    await page.reload({ waitUntil: 'networkidle' });
    expect(asked).toHaveLength(1);

    // Yesterday's check, or one that failed, is asked again.
    await page.evaluate(() => localStorage.setItem('dsl_badges_checked_u-me', '2000-01-01'));
    await page.reload({ waitUntil: 'networkidle' });
    await expect.poll(() => asked.length).toBe(2);
});

test('a check that fails is not stored, so the next page asks again; signed out, never', async ({ page, context }) => {
    await signIn(page);
    await serve(page, { held: [] });
    const asked = await countChecks(page, { fail: true });
    await open(page);
    await expect.poll(() => asked.length).toBe(1);
    expect(await page.evaluate(() => localStorage.getItem('dsl_badges_checked_u-me'))).toBeNull();
    await page.reload({ waitUntil: 'networkidle' });
    await expect.poll(() => asked.length).toBe(2);

    const signedOut = await context.newPage();
    await serve(signedOut, { holders: [] });
    const none = await countChecks(signedOut);
    await signedOut.goto('/badges.html', { waitUntil: 'networkidle' });
    await expect(signedOut.locator('.badges-card').first()).toBeVisible();
    expect(none).toEqual([]);
});
