// The report queue (v0.14 item 6).
//
// Reporting is what turns moderation from patrolling into a queue - moderators
// removing posts they happen to see does not scale to 1.4M people. This spec
// covers the reviewer's half: what the queue shows, and that acting on a
// report does both halves of the job.
//
// As everywhere else in this project, can_moderate() and the RPCs' own caller
// checks are unreachable from a browser and are probed live instead.
const { test, expect } = require('@playwright/test');

const report = (over = {}) => ({
    id: over.id || 'r1',
    created_at: '2026-08-13T12:00:00Z',
    target_id: 'post-1',
    page_id: 'honored_one',
    reporter_name: 'frameperfect',
    reason: 'harassment',
    note: null,
    status: 'open',
    post_body: 'the reported text',
    post_status: 'visible',
    post_author: 'mango_kun',
    report_count: 1,
    ...over,
});

async function openQueue(page, { rows = [], rpcError = null, modError = null, resolveError = null, edits = [] } = {}) {
    await page.addInitScript(({ rows, rpcError, modError, resolveError, edits }) => {
        window.__rpcCalls = [];
        window.__prompts = [];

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
                    client.auth.getSession = async () => ({
                        data: { session: { user: { id: 'u-mod', email: 'mod@site.test' }, access_token: 't' } },
                    });
                    client.from = (table) => {
                        if (table === 'user_roles') {
                            return { select() { return this; }, eq: async () => ({ data: [{ role: 'admin' }], error: null }) };
                        }
                        if (table === 'page_discussion_edits') {
                            const q = { ids: null };
                            return {
                                select() { return this; },
                                in(c, v) { if (c === 'post_id') q.ids = v; return this; },
                                order() { return this; },
                                then(resolve) {
                                    window.__editsAsked = q.ids;
                                    return resolve({ data: edits.filter(e => (q.ids || []).includes(e.post_id)), error: null });
                                },
                            };
                        }
                        const inert = new Proxy({}, {
                            get(_t, prop) {
                                if (prop === 'then') return (resolve) => resolve({ data: [], error: null });
                                if (prop === 'single' || prop === 'maybeSingle') return async () => ({ data: null, error: null });
                                return () => inert;
                            },
                        });
                        return inert;
                    };
                    client.rpc = async (name, params) => {
                        window.__rpcCalls.push({ name, params });
                        if (name === 'list_content_reports') {
                            return rpcError ? { data: null, error: rpcError } : { data: rows, error: null };
                        }
                        if (name === 'moderate_discussion_post') {
                            return modError ? { data: null, error: modError } : { data: 'ok', error: null };
                        }
                        if (name === 'resolve_content_report') {
                            return resolveError ? { data: null, error: resolveError } : { data: 'ok', error: null };
                        }
                        return { data: null, error: null };
                    };
                    return client;
                };
            },
        });
    }, { rows, rpcError, modError, resolveError, edits });

    await page.goto('/overseer.html', { waitUntil: 'networkidle' });
    // adminPrompt is the shared modal helper; stubbed so the reason step is
    // driven rather than waiting on a dialog this spec is not testing.
    await page.evaluate(() => {
        // Cancel is its own flag rather than __promptReply = null: `null ??
        // 'a reason'` falls through to the default, so a null reply silently
        // became a real one and the cancel test was proving nothing.
        window.adminPrompt = async (msg) => {
            window.__prompts.push(msg);
            if (window.__promptCancel) return null;
            return window.__promptReply ?? 'a reason';
        };
    });
    // Reports is a tab since v1.2, and opening it is what loads it.
    await page.locator('[data-queue-tab="reports"]').click();
}

test('the queue sits in the same column as the other two, not on its own screen', async ({ page, request }) => {
    // Three queues in one column on purpose: they are all "things waiting for
    // a reviewer", and splitting them across screens means forgetting one.
    // Each is a tab in that column since v1.2 (the owner's Overseer card).
    const html = await (await request.get('/overseer.html')).text();
    await page.goto('about:blank');

    const layout = await page.evaluate((html) => {
        const doc = new DOMParser().parseFromString(html, 'text/html');
        const queue = doc.getElementById('queue-container');
        const media = doc.getElementById('media-queue-container');
        const reports = doc.getElementById('report-queue-container');
        return {
            allPresent: !!(queue && media && reports),
            sameColumn: !!(queue && reports && queue.closest('.admin-sidebar-content') === reports.closest('.admin-sidebar-content')),
            tabs: [...doc.querySelectorAll('#admin-queue-tabs [data-queue-tab]')].map(t => t.dataset.queueTab),
            reportsLast: !!(media && reports &&
                (media.compareDocumentPosition(reports) & Node.DOCUMENT_POSITION_FOLLOWING)),
            hasFilter: !!doc.getElementById('report-queue-status'),
        };
    }, html);

    expect(layout.allPresent).toBe(true);
    expect(layout.sameColumn).toBe(true);
    expect(layout.reportsLast).toBe(true);
    // The three queues, in this order. Page History comes after them: it is a
    // tab in the same strip, and not something waiting for a reviewer.
    expect(layout.tabs.slice(0, 3)).toEqual(['revisions', 'media', 'reports']);
    expect(layout.hasFilter).toBe(true);
});

test('an empty queue is phrased as the good outcome', async ({ page }) => {
    await openQueue(page, { rows: [] });
    await expect(page.locator('#report-queue-container')).toContainText('good outcome');
});

test('a report shows the complaint and the text it is about', async ({ page }) => {
    await openQueue(page, { rows: [report({ note: 'kept following me across pages' })] });

    const card = page.locator('.report-card');
    await expect(card).toContainText('Harassment');
    await expect(card).toContainText('HONORED_ONE');
    await expect(card).toContainText('frameperfect');
    await expect(card).toContainText('mango_kun');
    await expect(card.locator('.report-note')).toContainText('kept following me across pages');
    await expect(card.locator('.report-quote')).toHaveText('the reported text');
});

test('several reports on one post is called out, one is not', async ({ page }) => {
    // The single most useful signal in the queue: three reports on one post is
    // a different situation from one, and it should be readable without
    // counting rows.
    await openQueue(page, {
        rows: [report({ id: 'r1', report_count: 4 }), report({ id: 'r2', target_id: 'post-2', report_count: 1 })],
    });

    await expect(page.locator('#report-r1 .report-count-badge')).toContainText('4 REPORTS');
    await expect(page.locator('#report-r2 .report-count-badge')).toHaveCount(0);
});

test('acting on a report moderates the post and closes the report', async ({ page }) => {
    // Two writes that must not drift apart. Order matters: a failure has to
    // leave the report open over a post already down - visible work to finish
    // - rather than a closed report over a post still on the page.
    await openQueue(page, { rows: [report({ id: 'r1', target_id: 'post-1' })] });

    await page.evaluate(() => { window.__promptReply = 'Targeted harassment'; });
    await page.click('#report-r1 [data-report-act="remove"]');

    await expect.poll(async () =>
        (await page.evaluate(() => window.__rpcCalls.map(c => c.name)))
    ).toContain('resolve_content_report');

    // The list's own reads, and the signed-in account's daily badge check, are not the report's.
    const calls = await page.evaluate(() => window.__rpcCalls.filter(c => c.name !== 'list_content_reports' && c.name !== 'check_my_badges'));
    expect(calls[0]).toEqual({
        name: 'moderate_discussion_post',
        params: { p_post_id: 'post-1', p_action: 'remove', p_reason: 'Targeted harassment' },
    });
    expect(calls[1]).toEqual({
        name: 'resolve_content_report',
        params: { p_report_id: 'r1', p_status: 'actioned', p_note: null },
    });
});

test('dismissing closes the report without touching the post', async ({ page }) => {
    await openQueue(page, { rows: [report({ id: 'r1' })] });

    await page.click('#report-r1 [data-report-act="dismiss"]');

    await expect.poll(async () =>
        (await page.evaluate(() => window.__rpcCalls.map(c => c.name)))
    ).toContain('resolve_content_report');

    const names = await page.evaluate(() => window.__rpcCalls.map(c => c.name));
    expect(names, 'the post is fine - only the report is closed').not.toContain('moderate_discussion_post');

    const call = await page.evaluate(() => window.__rpcCalls.find(c => c.name === 'resolve_content_report'));
    expect(call.params.p_status).toBe('dismissed');
});

test('cancelling the reason prompt writes nothing at all', async ({ page }) => {
    await openQueue(page, { rows: [report({ id: 'r1' })] });

    await page.evaluate(() => { window.__promptCancel = true; });
    await page.click('#report-r1 [data-report-act="remove"]');

    const names = await page.evaluate(() => window.__rpcCalls.map(c => c.name));
    expect(names).not.toContain('moderate_discussion_post');
    expect(names).not.toContain('resolve_content_report');
    // ...and the buttons come back, rather than the row being left dead.
    await expect(page.locator('#report-r1 [data-report-act="dismiss"]')).toBeEnabled();
});

test('a post already down cannot be moderated again, but can still be dismissed', async ({ page }) => {
    await openQueue(page, { rows: [report({ id: 'r1', post_status: 'removed_by_staff', post_body: '' })] });

    await expect(page.locator('#report-r1 [data-report-act="remove"]')).toBeDisabled();
    await expect(page.locator('#report-r1 [data-report-act="hide"]')).toBeDisabled();
    await expect(page.locator('#report-r1 [data-report-act="dismiss"]')).toBeEnabled();
    await expect(page.locator('#report-r1 .report-already')).toContainText('removed by staff');
});

test('a failed close says the post was still handled', async ({ page }) => {
    // The honest message for the one interleaving that can happen: the post is
    // down, the report is not closed. Saying "failed" would imply neither
    // happened and invite the moderator to do it twice.
    await openQueue(page, {
        rows: [report({ id: 'r1' })],
        resolveError: { message: 'network died' },
    });

    await page.evaluate(() => { window.__promptReply = 'spam'; });
    await page.click('#report-r1 [data-report-act="hide"]');

    await expect(page.locator('#report-r1 .report-action-status')).toContainText('Post handled');
});

test('a missing migration says so rather than showing a raw error', async ({ page }) => {
    await openQueue(page, { rpcError: { code: 'PGRST202', message: 'Could not find the function' } });
    await expect(page.locator('#report-queue-container')).toContainText("isn't available yet");
});

test('reporter notes, post bodies and page ids are never parsed as markup', async ({ page }) => {
    // All three come from rows ordinary users wrote, and all three land in a
    // moderator's authenticated admin session, which is the worst place on
    // the site to render untrusted markup.
    await openQueue(page, {
        rows: [report({
            id: 'r1',
            page_id: '<img src=x>page',
            note: '<img src=x onerror="window.__pwned=1">',
            post_body: '<script>window.__pwned2=1</script>hostile',
            reporter_name: '<b>bold</b>reporter',
        })],
    });

    const result = await page.evaluate(() => ({
        pwned: !!window.__pwned,
        pwned2: !!window.__pwned2,
        imgs: document.querySelectorAll('#report-queue-container img').length,
        bolds: document.querySelectorAll('#report-queue-container b').length,
        scripts: document.querySelectorAll('#report-queue-container script').length,
        quote: document.querySelector('.report-quote').textContent,
        pageLabel: document.querySelector('.report-page').textContent,
    }));

    expect(result.pwned).toBe(false);
    expect(result.pwned2).toBe(false);
    expect(result.imgs).toBe(0);
    expect(result.bolds).toBe(0);
    expect(result.scripts).toBe(0);
    expect(result.quote).toContain('<script>');
    expect(result.pageLabel).toContain('<IMG SRC=X>PAGE');
});

test('a reported post shows its images, and only paths that pass the rule', async ({ page }) => {
    // v0.20: a moderator deciding about an image has to see it. Routed to a
    // local file, so the test never fetches production Storage.
    const local = require('fs').readFileSync(require('path').join(__dirname, '..', 'medias', 'images', 'DogslamloopIcon.webp'));
    await page.route(/\/storage\/v1\/object\/public\/discussion-media\//, r =>
        r.fulfill({ status: 200, contentType: 'image/webp', body: local }));
    const good = '22222222-2222-4222-8222-222222222222/c0ffee.webp';

    await openQueue(page, {
        rows: [report({ id: 'r1', post_body: '', post_images: [good, 'https://evil.test/x.webp', '../x.webp'] })],
    });

    const imgs = page.locator('.report-images img');
    await expect(imgs).toHaveCount(1);
    expect(await imgs.getAttribute('src')).toMatch(/\/storage\/v1\/object\/public\/discussion-media\/22222222-2222-4222-8222-222222222222\/c0ffee\.webp$/);
    await expect.poll(() => imgs.evaluate(el => el.complete && el.naturalWidth > 0)).toBe(true);
    // An image-only post is not "gone".
    await expect(page.locator('.report-quote')).toHaveText('[images only]');
});

test('a report on a forum post says FORUM, and a picture copied from Discord is shown from its bucket', async ({ page }) => {
    // v1.0: forum posts live under page_id 'forum:<uuid>', and the Discord
    // relay keeps its copies in discord-media.
    const local = require('fs').readFileSync(require('path').join(__dirname, '..', 'medias', 'images', 'DogslamloopIcon.webp'));
    await page.route(/\/storage\/v1\/object\/public\/(discussion|discord)-media\//, r =>
        r.fulfill({ status: 200, contentType: 'image/webp', body: local }));

    await openQueue(page, {
        rows: [report({
            id: 'r1', page_id: 'forum:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', post_body: 'look',
            post_images: ['discord/123456789012345678-0.png', 'discord/123456789012345678-9.png'],
        })],
    });

    await expect(page.locator('.report-page')).toHaveText('FORUM');
    const imgs = page.locator('.report-images img');
    await expect(imgs).toHaveCount(1);
    expect(await imgs.getAttribute('src')).toMatch(/\/storage\/v1\/object\/public\/discord-media\/discord\/123456789012345678-0\.png$/);
});

// v1.0 batch 3: posts can be edited, so a report could be dodged by editing
// the words away. The queue shows what an edited post said before.
test('an edited post shows what it said before, flagged when the edit came after the report', async ({ page }) => {
    await openQueue(page, {
        rows: [
            report({ id: 'r1', target_id: 'post-1', post_body: 'hello' }),
            report({ id: 'r2', target_id: 'post-2', post_body: 'never edited' }),
            report({ id: 'r3', target_id: 'post-3', post_body: 'edited before' }),
        ],
        edits: [
            { post_id: 'post-1', body: 'the words reported', edited_at: '2026-08-13T12:30:00Z', edited_by: 'u1' },
            { post_id: 'post-1', body: '<b>first</b>', edited_at: '2026-08-13T11:00:00Z', edited_by: null },
            { post_id: 'post-3', body: 'older', edited_at: '2026-08-13T11:00:00Z', edited_by: 'u3' },
        ],
    });

    // One read for every card.
    expect((await page.evaluate(() => window.__editsAsked)).sort()).toEqual(['post-1', 'post-2', 'post-3']);

    const edited = page.locator('#report-r1 .report-edits');
    await expect(edited.locator('.report-edits-summary')).toHaveText('EDITED AFTER THE REPORT: 2 earlier versions');
    // Closed until opened, under the post as it reads now.
    await expect(edited.locator('.report-quote').first()).toBeHidden();
    await edited.locator('.report-edits-summary').click();
    await expect(edited.locator('.report-quote')).toHaveText(['the words reported', '<b>first</b>']);
    await expect(edited.locator('b')).toHaveCount(0);
    await expect(edited.locator('.report-edit-when').nth(1)).toContainText('changed on Discord');
    await expect(page.locator('#report-r1 > .report-quote')).toHaveText('hello');

    await expect(page.locator('#report-r2 .report-edits')).toHaveCount(0);
    await expect(page.locator('#report-r3 .report-edits-summary')).toHaveText('EDITED: 1 earlier version');
});

test('the Reports tab counts the open reports, and a list of handled ones does not change it', async ({ page }) => {
    // The tabs are v1.2 (the owner's Overseer card). Only an open report is
    // waiting: the Actioned and Dismissed lists are a record.
    await openQueue(page, { rows: [report({ id: 'r1' }), report({ id: 'r2', target_id: 'post-2' })] });
    const count = page.locator('[data-queue-count="reports"]');
    await expect(count).toHaveText('2');

    await page.evaluate(() => {
        const rpc = window.supabaseClient.rpc;
        window.supabaseClient.rpc = async (name, params) => (name === 'list_content_reports' && params.p_status !== 'open')
            ? { data: [], error: null }
            : rpc(name, params);
        const filter = document.getElementById('report-queue-status');
        filter.value = 'actioned';
        filter.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await expect(page.locator('#report-queue-container')).toContainText('Nothing reported');
    await expect(count).toHaveText('2');
});

test('an empty Reports queue leaves its tab without a number', async ({ page }) => {
    // A "0" on a tab is noise: no number means nothing is waiting.
    await openQueue(page, { rows: [] });
    await expect(page.locator('#report-queue-container')).toContainText('Nothing reported');
    await expect(page.locator('[data-queue-count="reports"]')).toHaveText('');
});
