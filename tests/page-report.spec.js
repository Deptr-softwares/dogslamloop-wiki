// Report issue: a reader tells the review team what is wrong with a page, signed in or not.
// The owner, v1.4: "a \"report issue\" button next to the discussion on every pages > a way
// for reader to report issues to reviewers, so readers who don't want to edit can still
// easily contribute", and "They don't need to sign in to report an issue, however anonymous
// report can get spammy, so reviewers can have an option to filter out anon reports and
// readers who want to actually report issues get a recommendation to sign in". Their pick for
// the box: "A reason and a note". The database's own limits are probed on the local stack.
const { test, expect } = require('@playwright/test');
const { openReader } = require('./helpers/frozen-page');
const { pickOption } = require('./helpers/site-dropdown');

const words = (text) => ({ type: 'paragraph', content: [text], align: 'left' });
const FIGHTER = { profile: { stats: [], image: '' }, overview: [words('Fights.')], strategy: [], extras: [], matchups: [], counterplay: [] };
const CROW = { url: '/characters/Crow_charmer/index.html', pageId: 'crow_charmer' };
const row = (page) => page.locator('#discussion-section .discussion-page-row');
const box = (page) => page.locator('dialog.page-report');

// A character page with an empty thread, whose report_page_issue answers `answer` (a
// message, or { status, body } for a refusal) and keeps what it was sent.
async function openPage(page, { answer = 'Sent. A reviewer will take a look.', desc = FIGHTER } = {}) {
    await page.route('**/rest/v1/page_discussions**', route => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'content-range': '*/0' }, body: '[]' }));
    page.reportsSent = [];
    await page.route('**/rest/v1/rpc/report_page_issue', (route) => {
        page.reportsSent.push(route.request().postDataJSON());
        return typeof answer === 'string'
            ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(answer) })
            : route.fulfill({ status: answer.status, contentType: 'application/json', body: JSON.stringify(answer.body) });
    });
    const errors = await openReader(page, { ...CROW, desc });
    await page.locator('#discussion-section').scrollIntoViewIfNeeded();
    await expect(row(page).getByRole('button', { name: 'REPORT ISSUE' })).toBeVisible();
    return errors;
}
async function fillAndSend(page, reason, note) {
    await pickOption(page.locator('#page-report-reason'), reason);
    await page.locator('#page-report-note').fill(note);
    await page.locator('#page-report-send').click();
}

test('Report issue sits under the discussion\'s heading, beside the completeness badge', async ({ page }) => {
    await openPage(page, { desc: { ...FIGHTER, pageBadges: { completeness: 'mostly' } } });
    const parts = await row(page).evaluate(r => [...r.children].map(c => c.className));
    expect(parts).toEqual([expect.stringContaining('page-badges'), expect.stringContaining('page-report-open')]);
    expect(await row(page).evaluate(r => r.previousElementSibling.matches('h2.discussion-title'))).toBe(true);
});

test('signed out, the box recommends signing in, and a report goes with its reason, note and page', async ({ page }) => {
    const errors = await openPage(page);
    await row(page).getByRole('button', { name: 'REPORT ISSUE' }).click();
    await expect(box(page)).toBeVisible();
    await expect(box(page).locator('.page-report-signin')).toBeVisible();
    await expect(box(page).locator('.page-report-signin p')).toHaveText('There is a limit on anonymous reports. I would like you to sign in to report instead, if possible.');
    await fillAndSend(page, 'wrong', '  The M1 numbers are from the old patch.  ');
    await expect(box(page)).toBeHidden();
    await expect(page.locator('.site-toast')).toContainText('Sent. A reviewer will take a look.');
    expect(page.reportsSent).toEqual([{ p_page_id: 'crow_charmer', p_reason: 'wrong', p_note: 'The M1 numbers are from the old patch.' }]);
    expect(errors).toEqual([]);
});

test('the box offers the five reasons, and Missing content goes as missing', async ({ page }) => {
    await openPage(page);
    await row(page).getByRole('button', { name: 'REPORT ISSUE' }).click();
    await expect(box(page)).toBeVisible();
    const offered = await page.locator('#page-report-reason option').evaluateAll(options => options.map(o => [o.value, o.textContent]));
    expect(offered).toEqual([['outdated', 'Outdated'], ['wrong', 'Wrong'], ['broken', 'Broken media or link'], ['missing', 'Missing content'], ['other', 'Other']]);
    await fillAndSend(page, 'missing', 'There is no Ultimate tab.');
    expect(page.reportsSent).toEqual([{ p_page_id: 'crow_charmer', p_reason: 'missing', p_note: 'There is no Ultimate tab.' }]);
});

test('an empty note is asked for in the box, and nothing is sent', async ({ page }) => {
    await openPage(page);
    await row(page).getByRole('button', { name: 'REPORT ISSUE' }).click();
    await page.locator('#page-report-note').fill('   ');
    await page.locator('#page-report-send').click();
    await expect(box(page).locator('.page-report-status')).toHaveText('Say what is wrong first.');
    await expect(box(page)).toBeVisible();
    expect(page.reportsSent).toEqual([]);
});

test('a report the database turns down says why, and the box stays open with the words in it', async ({ page }) => {
    await openPage(page, { answer: { status: 400, body: { code: '53400', message: 'This page has received too many anonymous reports already. Please sign in to send yours.' } } });
    await row(page).getByRole('button', { name: 'REPORT ISSUE' }).click();
    await fillAndSend(page, 'outdated', 'Old numbers.');
    await expect(box(page).locator('.page-report-status')).toHaveText('This page has received too many anonymous reports already. Please sign in to send yours.');
    await expect(box(page)).toBeVisible();
    await expect(page.locator('#page-report-note')).toHaveValue('Old numbers.');
});

test('signed in, there is no sign-in line; and its SIGN IN opens the sign-in box', async ({ page }) => {
    await openPage(page);
    await page.evaluate(() => {
        window.__signIn = 0;
        window.openAuthModal = () => { window.__signIn++; };
    });
    await row(page).getByRole('button', { name: 'REPORT ISSUE' }).click();
    await box(page).locator('.page-report-signin button').click();
    await expect(box(page)).toBeHidden();
    expect(await page.evaluate(() => window.__signIn)).toBe(1);

    await page.evaluate(() => {
        window.supabaseClient.auth.getSession = async () => ({ data: { session: { user: { id: 'u-1' }, access_token: 't' } } });
    });
    await row(page).getByRole('button', { name: 'REPORT ISSUE' }).click();
    await expect(box(page)).toBeVisible();
    await expect(box(page).locator('.page-report-signin')).toBeHidden();
});

// --- THE REVIEW TEAM'S QUEUE ---

const pageReport = (over = {}) => ({
    id: over.id || 'p1', created_at: '2026-12-24T09:00:00Z', page_id: 'boomcat', page_name: 'Boomcat',
    page_url: 'characters/Boomcat/index.html', reporter_name: 'frameperfect', signed_in: true,
    reason: 'outdated', note: 'The M1 numbers are old.', status: 'open', ...over,
});
const postReport = { id: 'r1', created_at: '2026-12-24T09:00:00Z', target_id: 'post-1', page_id: 'boomcat', reporter_name: 'a', reason: 'spam', note: null, status: 'open', post_body: 'buy now', post_status: 'visible', post_author: 'b', report_count: 1 };

// The Overseer as `role`, `moderates` for the moderation tick.
async function openQueue(page, { role = 'reviewer', moderates = false, pages = [pageReport()] } = {}) {
    await page.addInitScript(({ role, moderates, pages, posts }) => {
        window.__rpcCalls = [];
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
                    client.auth.getSession = async () => ({ data: { session: { user: { id: 'u-staff', email: 'staff@site.test' }, access_token: 't' } } });
                    const inert = new Proxy({}, {
                        get(_t, prop) {
                            if (prop === 'then') return (resolve) => resolve({ data: [], error: null });
                            if (prop === 'single' || prop === 'maybeSingle') return async () => ({ data: null, error: null });
                            return () => inert;
                        },
                    });
                    client.from = (table) => (table === 'user_roles'
                        ? { select() { return this; }, eq: async () => ({ data: [{ role, can_moderate: moderates }], error: null }) }
                        : inert);
                    client.rpc = async (name, params) => {
                        window.__rpcCalls.push({ name, params });
                        if (name === 'list_page_reports') return { data: pages.filter(p => params.p_status === 'all' || p.status === params.p_status), error: null };
                        if (name === 'list_content_reports') return { data: posts, error: null };
                        if (name === 'resolve_page_report') return { data: 'Report done.', error: null };
                        return { data: [], error: null };
                    };
                    const channel = { on() { return channel; }, subscribe() { return channel; } };
                    client.channel = () => channel;
                    client.removeChannel = () => {};
                    return client;
                };
            },
        });
    }, { role, moderates, pages, posts: [postReport] });
    await page.goto('/overseer.html', { waitUntil: 'networkidle' });
    await page.locator('[data-queue-tab="reports"]').click();
}
const kinds = (page) => page.locator('#report-queue-kind option').evaluateAll(options => options.map(o => o.value));
const cards = (page) => page.locator('#report-queue-container .report-card');

test('a reviewer gets Reports, with pages only, and reads each report', async ({ page }) => {
    await openQueue(page, { pages: [pageReport(), pageReport({ id: 'p2', signed_in: false, reporter_name: '', reason: 'broken', note: 'Dead clip.' }), pageReport({ id: 'p3', reason: 'missing' })] });
    await expect(page.locator('[data-queue-tab="reports"]')).toBeVisible();
    expect(await kinds(page)).toEqual(['page']);
    await expect(cards(page)).toHaveCount(3);
    const first = cards(page).nth(0);
    await expect(first.locator('.report-reason-badge')).toHaveText('Outdated');
    await expect(first.locator('a.report-page')).toHaveText('Boomcat');
    await expect(first.locator('a.report-page')).toHaveAttribute('href', 'characters/Boomcat/index.html');
    await expect(first.locator('.report-meta')).toHaveText('Reported by frameperfect');
    await expect(first.locator('.report-quote')).toHaveText('The M1 numbers are old.');
    await expect(cards(page).nth(1).locator('.report-meta')).toHaveText('Reported anonymously');
    await expect(cards(page).nth(1).locator('.report-reason-badge')).toHaveText('Broken media or link');
    await expect(cards(page).nth(2).locator('.report-reason-badge')).toHaveText('Missing content');
    expect(await page.evaluate(() => window.__rpcCalls.map(c => c.name))).not.toContain('list_content_reports');
});

test('anonymous reports hide with one tick, and come back', async ({ page }) => {
    await openQueue(page, { pages: [pageReport(), pageReport({ id: 'p2', signed_in: false, reporter_name: '' })] });
    await expect(cards(page)).toHaveCount(2);
    const tick = page.locator('#report-queue-signed-in');
    await expect(tick).toBeVisible();
    await expect(page.locator('.report-queue-signed-in')).toHaveText('Hide anonymous reports');
    // The Overseer's column is narrow: the tick has a line of its own, under dropdowns that
    // keep their words, and nothing runs past the panel.
    const layout = await page.evaluate(() => {
        const box = (el) => el.getBoundingClientRect();
        const panel = box(document.querySelector('[data-queue-panel="reports"]'));
        const label = box(document.querySelector('.report-queue-signed-in'));
        const drops = [...document.querySelectorAll('[data-queue-panel="reports"] .media-queue-filters .manga-select-trigger')].map(box);
        return { below: drops.every(d => label.top >= d.bottom), widest: Math.min(...drops.map(d => d.width)), inside: label.right <= panel.right + 1, drops: drops.length };
    });
    expect(layout).toMatchObject({ below: true, inside: true, drops: 2 });
    expect(layout.widest, 'each dropdown keeps room for its words').toBeGreaterThan(80);
    await tick.check();
    await expect(cards(page)).toHaveCount(1);
    await expect(cards(page).locator('.report-meta')).toHaveText('Reported by frameperfect');
    await tick.uncheck();
    await expect(cards(page)).toHaveCount(2);
});

test('DONE and DISMISS close a page report as actioned and dismissed', async ({ page }) => {
    await openQueue(page, { pages: [pageReport(), pageReport({ id: 'p2' })] });
    await cards(page).nth(0).getByRole('button', { name: 'DONE' }).click();
    await expect.poll(() => page.evaluate(() => window.__rpcCalls.filter(c => c.name === 'resolve_page_report').map(c => c.params))).toEqual([{ p_report_id: 'p1', p_status: 'actioned' }]);
    await cards(page).nth(1).getByRole('button', { name: 'DISMISS' }).click();
    await expect.poll(() => page.evaluate(() => window.__rpcCalls.filter(c => c.name === 'resolve_page_report').map(c => c.params))).toEqual([{ p_report_id: 'p1', p_status: 'actioned' }, { p_report_id: 'p2', p_status: 'dismissed' }]);
});

test('a moderator who does not review keeps posts only, and someone who does both picks', async ({ page, browser }) => {
    await openQueue(page, { role: 'trusted_editor', moderates: true });
    expect(await kinds(page)).toEqual(['post']);
    await expect(page.locator('#report-queue-signed-in')).toBeHidden();
    await expect(cards(page).locator('.report-quote')).toHaveText('buy now');

    const admin = await browser.newPage();
    await openQueue(admin, { role: 'admin' });
    expect(await kinds(admin)).toEqual(['post', 'page']);
    await expect(cards(admin).locator('.report-quote')).toHaveText('buy now');
    await pickOption(admin.locator('#report-queue-kind'), 'page');
    await expect(cards(admin).locator('.report-reason-badge')).toHaveText('Outdated');
    await expect(admin.locator('#report-queue-signed-in')).toBeVisible();
    await admin.close();
});

test('a page report\'s note, name and address are text, and only a page\'s own address is a link', async ({ page }) => {
    await openQueue(page, { pages: [pageReport({ note: '<img src=x onerror="window.__PWN=1">', page_name: '<b>Boom</b>', reporter_name: '<i>x</i>', page_url: 'javascript:window.__PWN=1' })] });
    const card = cards(page).nth(0);
    await expect(card.locator('.report-quote')).toHaveText('<img src=x onerror="window.__PWN=1">');
    await expect(card.locator('.report-page')).toHaveText('<b>Boom</b>');
    await expect(card.locator('a.report-page')).toHaveCount(0);
    await expect(card.locator('img, b, i')).toHaveCount(0);
    expect(await page.evaluate(() => window.__PWN)).toBeUndefined();
});
