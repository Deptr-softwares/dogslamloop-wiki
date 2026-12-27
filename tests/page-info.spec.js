// The line under a character's name: the game version the page was written for, the day it
// last changed, and whether it is checked against the newest version. The owner, v1.4:
// "Written for v1.80; Last updated: Dec 21, 2026; Up to date", with "Written for" moving
// only when an editor says they checked the page against a version (their pick: "A tick at
// Submit"). The date is the database's (page_data.updated_at); the newest version comes from
// latest_game_version(). Every page here is a frozen fixture.
const { test, expect } = require('@playwright/test');
const { openReader } = require('./helpers/frozen-page');
const { openOverseer, review } = require('./helpers/overseer');
const SYSTEM = require('./fixtures/notebook-system-page.json');

const words = (text) => ({ type: 'paragraph', content: [text], align: 'left' });
const FIGHTER = { profile: { stats: [], image: '' }, overview: [words('Fights.')], strategy: [], extras: [], matchups: [], counterplay: [] };
const CROW = { url: '/characters/Crow_charmer/index.html', pageId: 'crow_charmer' };
const DAY = '2026-12-21T09:00:00+00:00';
const line = (page) => page.locator('.character-header .page-info-line');

// The newest game version, or none: `latest` null answers as a database without the function.
async function gameVersion(page, latest) {
    await page.route('**/rest/v1/rpc/latest_game_version**', route => (latest
        ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([{ version: latest, released_at: '2026-12-20T00:00:00+00:00' }]) })
        : route.fulfill({ status: 404, contentType: 'application/json', body: '{"code":"PGRST202","message":"no function"}' })));
}
const colourOf = (page, variable) => page.evaluate((v) => {
    const probe = document.createElement('span');
    probe.style.color = `var(${v})`;
    document.querySelector('.character-header').appendChild(probe);
    const out = getComputedStyle(probe).color;
    probe.remove();
    return out;
}, variable);

// --- THE READER'S LINE ---

test('under the name: Written for, Last updated, and Up to date when it is the newest version', async ({ page }) => {
    await gameVersion(page, 'v1.82');
    const errors = await openReader(page, { ...CROW, desc: { ...FIGHTER, pageInfo: { writtenFor: 'v1.82' } }, updatedAt: DAY });
    await expect(line(page)).toHaveText('Written for v1.82; Last updated: Dec 21, 2026; Up to date');
    expect(await line(page).evaluate(el => el.previousElementSibling.matches('h1.character-title')), 'right under the name').toBe(true);
    const status = line(page).locator('.page-info-status');
    expect(await status.evaluate(el => getComputedStyle(el).color)).toBe(await colourOf(page, '--green-text'));
    expect(errors).toEqual([]);
});

test('on a phone the status stays in one piece', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await gameVersion(page, 'v1.82');
    await openReader(page, { ...CROW, desc: { ...FIGHTER, pageInfo: { writtenFor: 'v1.80' } }, updatedAt: DAY });
    await expect(line(page).locator('.page-info-status')).toBeVisible();
    expect(await line(page).locator('.page-info-status').evaluate(el => el.getClientRects().length)).toBe(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test('a page written for an older version says it is not checked against the newest', async ({ page }) => {
    await gameVersion(page, 'v1.82');
    await openReader(page, { ...CROW, desc: { ...FIGHTER, pageInfo: { writtenFor: 'v1.80' } }, updatedAt: DAY });
    await expect(line(page)).toHaveText('Written for v1.80; Last updated: Dec 21, 2026; Not checked for v1.82 yet');
    const status = line(page).locator('.page-info-status');
    expect(await status.evaluate(el => getComputedStyle(el).color)).toBe(await colourOf(page, '--accent-yellow-text'));
    expect(await colourOf(page, '--accent-yellow-text'), 'the two read apart').not.toBe(await colourOf(page, '--green-text'));
});

test('nobody has checked it yet: only the day it last changed', async ({ page }) => {
    await gameVersion(page, 'v1.82');
    await openReader(page, { ...CROW, desc: FIGHTER, updatedAt: DAY });
    await expect(line(page)).toHaveText('Last updated: Dec 21, 2026');
    await expect(line(page).locator('.page-info-status')).toHaveCount(0);
});

test('with no game version to compare to, no status', async ({ page }) => {
    await gameVersion(page, null);
    await openReader(page, { ...CROW, desc: { ...FIGHTER, pageInfo: { writtenFor: 'v1.80' } }, updatedAt: DAY });
    await expect(line(page)).toHaveText('Written for v1.80; Last updated: Dec 21, 2026');
});

test('with nothing to say, no line, and the header is as it was', async ({ page }) => {
    await gameVersion(page, 'v1.82');
    await openReader(page, { ...CROW, desc: FIGHTER });
    await expect(page.locator('.character-toolbar')).toBeVisible();
    await expect(page.locator('#character-mode-bar')).toBeAttached();
    // The line is drawn with the banners, which are in by the time the badges' place is settled.
    await page.waitForFunction(() => window.readerPageConfigs && window.readerPageConfigs.crow_charmer);
    await page.waitForTimeout(300);
    await expect(page.locator('.page-info-line')).toHaveCount(0);
});

test('a version is shown as text and cut short, never as markup', async ({ page }) => {
    await gameVersion(page, 'v1.82');
    await openReader(page, { ...CROW, desc: { ...FIGHTER, pageInfo: { writtenFor: '<img src=x onerror="window.__PWN=1">v9' } }, updatedAt: DAY });
    await expect(line(page)).toContainText('Written for <img src=x onerror="; Last updated');
    await expect(line(page).locator('img')).toHaveCount(0);
    expect(await page.evaluate(() => window.__PWN)).toBeUndefined();
});

// --- THE TICKS AT SUBMIT ---

const CHAR_DESC = { ...FIGHTER, overview: [words('Opening line.')], pageInfo: { writtenFor: 'v1.80', frameDataChecked: '2026-11-02' } };

// A signed-in editor on a page served from `desc`, with what Submit sends kept on
// window.__inserted. `latest` as gameVersion's.
async function openEditPage(page, { desc = CHAR_DESC, type = 'character', notebook = false, latest = 'v1.82' } = {}) {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(({ desc, notebook, latest }) => {
        if (!sessionStorage.getItem('pi-seeded')) {
            sessionStorage.setItem('pi-seeded', '1');
            if (notebook) localStorage.removeItem('dsl_legacy_editor');
            else localStorage.setItem('dsl_legacy_editor', '1');
        }
        window.__inserted = [];
        Object.defineProperty(window, 'supabase', {
            configurable: true,
            get() { return window.__lib; },
            set(lib) {
                window.__lib = lib;
                if (!lib || !lib.createClient || lib.__patched) return;
                const orig = lib.createClient.bind(lib);
                lib.createClient = (...args) => {
                    const client = orig(...args);
                    client.rpc = async (name) => {
                        if (name === 'latest_game_version') return latest ? { data: [{ version: latest, released_at: '2026-12-20T00:00:00Z' }], error: null } : { data: null, error: { code: 'PGRST202', message: 'no function' } };
                        return { data: name === 'get_open_submission_scopes' ? [] : null, error: null };
                    };
                    client.auth.getSession = async () => ({ data: { session: { user: { id: 'u-1', email: 'c@b.c' }, access_token: 't' } } });
                    client.from = (table) => {
                        if (table === 'page_data') {
                            const row = () => JSON.parse(JSON.stringify({ desc_data: desc, frame_data: { m1s: [], skills: [], specials: [] } }));
                            const c = { select() { return c; }, eq() { return c; }, single: async () => ({ data: row(), error: null }), maybeSingle: async () => ({ data: row(), error: null }) };
                            return c;
                        }
                        if (table === 'pending_revisions') {
                            const c = {
                                select() { return c; }, eq() { return c; }, in() { return c; }, order() { return c; }, limit() { return c; },
                                single: async () => ({ data: null, error: { message: 'not found' } }),
                                then: (resolve) => resolve({ data: [], error: null }),
                                insert: (rows) => {
                                    window.__inserted.push(...[].concat(rows));
                                    return { select: async () => ({ data: [].concat(rows).map(r => ({ id: 'rev-new', status: 'pending', qa_metadata: {}, ...r })), error: null }) };
                                },
                            };
                            return c;
                        }
                        const chain = new Proxy({}, {
                            get(_t, prop) {
                                if (prop === 'then') return (resolve) => resolve({ data: null, error: null });
                                if (prop === 'single' || prop === 'maybeSingle') return async () => ({ data: null, error: null });
                                return () => chain;
                            },
                        });
                        return chain;
                    };
                    return client;
                };
                lib.__patched = true;
            },
        });
    }, { desc, notebook, latest });
    await page.goto(`/edit.html?page=testchar&type=${type}&tab=overview`, { waitUntil: 'domcontentloaded' });
    if (notebook) await page.waitForSelector('body.notebook-on .nb-cell[data-nb-section]', { timeout: 45000 });
    else await page.waitForFunction(() => window.currentEditorDescData && document.querySelector('#block-list textarea') && !document.body.classList.contains('notebook-on'), null, { timeout: 45000 });
    return errors;
}

async function typeAnEdit(page, notebook) {
    if (notebook) {
        await page.locator('.nb-cell[data-nb-section="overview"][data-nb-index="0"]').click();
        await page.locator('.nb-cell.nb-open textarea').first().fill('A new opening line.');
    } else {
        await page.locator('#block-list textarea').first().fill('A new opening line.');
    }
}

// The deltas one Submit sends, the box answered on `form` with `ticks` ticked.
async function submit(page, ticks = [], form = 'short') {
    await page.locator('#submit-payload-btn').click();
    if (form !== 'short') await page.locator(`#qa-tab-${form}`).click();
    await page.locator('#qa-changelog').fill('Checked the page.');
    for (const tick of ticks) await page.locator(`#qa-check-${tick}`).check();
    await page.locator('#btn-qa-confirm').click();
    await page.waitForFunction(() => window.__inserted.length > 0, null, { timeout: 15000 });
    return page.evaluate(() => window.__inserted.flatMap(r => (r.target_scope === 'multi' ? r.delta_payload : [{ scope: r.target_scope, key: r.target_key, payload: r.delta_payload }])));
}
const today = () => { const d = new Date(); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-'); };
const infoOf = (deltas) => deltas.filter(d => d.scope === 'pageInfo');

for (const [name, notebook] of [['the legacy editor', false], ['the new editor', true]]) {
    test(`${name}: the page tick sends the newest version as Written for, and keeps the rest of the page's info`, async ({ page }) => {
        test.setTimeout(90000);
        const errors = await openEditPage(page, { notebook });
        await typeAnEdit(page, notebook);
        await page.locator('#submit-payload-btn').click();
        // The owner: "the frame data checkbox should only be visible in the Technical form".
        await expect(page.locator('label.qa-check')).toHaveText(['This page is up to date with v1.82']);
        await expect(page.locator('#qa-check-page')).not.toBeChecked();
        await page.locator('#qa-tab-technical').click();
        await expect(page.locator('label.qa-check')).toHaveText(['This page is up to date with v1.82', 'The frame data is up to date']);
        await page.locator('#btn-qa-cancel').click();
        const deltas = await submit(page, ['page']);
        expect(infoOf(deltas)).toEqual([{ scope: 'pageInfo', key: 'full', payload: { writtenFor: 'v1.82', frameDataChecked: '2026-11-02' } }]);
        expect(deltas.length, 'with the edit itself').toBeGreaterThan(1);
        expect(errors).toEqual([]);
    });

    test(`${name}: the frame data tick, on the Technical form, sends today`, async ({ page }) => {
        test.setTimeout(90000);
        await openEditPage(page, { notebook });
        await typeAnEdit(page, notebook);
        expect(infoOf(await submit(page, ['frame'], 'technical'))).toEqual([{ scope: 'pageInfo', key: 'full', payload: { writtenFor: 'v1.80', frameDataChecked: today() } }]);
    });
}

test('no tick, no change to the page\'s info', async ({ page }) => {
    test.setTimeout(90000);
    await openEditPage(page);
    await typeAnEdit(page, false);
    const deltas = await submit(page);
    expect(deltas.length).toBeGreaterThan(0);
    expect(infoOf(deltas)).toEqual([]);
});

test('a tick alone is something to submit', async ({ page }) => {
    test.setTimeout(90000);
    await openEditPage(page);
    expect(await submit(page, ['page', 'frame'], 'technical')).toEqual([{ scope: 'pageInfo', key: 'full', payload: { writtenFor: 'v1.82', frameDataChecked: today() } }]);
});

test('the ticks stay through a change of form, and a frame data tick goes only from the Technical form', async ({ page }) => {
    test.setTimeout(90000);
    await openEditPage(page);
    await typeAnEdit(page, false);
    await page.locator('#submit-payload-btn').click();
    await page.locator('#qa-check-page').check();
    await page.locator('#qa-tab-long').click();
    await expect(page.locator('#qa-check-page')).toBeChecked();
    await expect(page.locator('#qa-check-frame')).toHaveCount(0);
    await page.locator('#qa-tab-technical').click();
    await page.locator('#qa-check-frame').check();
    await page.locator('#qa-tab-short').click();
    await expect(page.locator('#qa-check-frame')).toHaveCount(0);
    await page.locator('#qa-tab-technical').click();
    await expect(page.locator('#qa-check-frame'), 'kept for when the editor comes back').toBeChecked();
    // Confirmed on Short, where the frame data tick is not shown: only the page's goes.
    await page.locator('#qa-tab-short').click();
    await page.locator('#qa-changelog').fill('Checked the page.');
    await page.locator('#btn-qa-confirm').click();
    await page.waitForFunction(() => window.__inserted.length > 0, null, { timeout: 15000 });
    const deltas = await page.evaluate(() => window.__inserted.flatMap(r => (r.target_scope === 'multi' ? r.delta_payload : [{ scope: r.target_scope, key: r.target_key, payload: r.delta_payload }])));
    expect(infoOf(deltas)).toEqual([{ scope: 'pageInfo', key: 'full', payload: { writtenFor: 'v1.82', frameDataChecked: '2026-11-02' } }]);
});

test('with no game version there is no page tick', async ({ page }) => {
    test.setTimeout(90000);
    await openEditPage(page, { latest: null });
    await typeAnEdit(page, false);
    await page.locator('#submit-payload-btn').click();
    await expect(page.locator('#qa-changelog')).toBeVisible();
    await expect(page.locator('.qa-checks'), 'nothing to tick on Short').toHaveCount(0);
    await page.locator('#qa-tab-technical').click();
    await expect(page.locator('label.qa-check')).toHaveText(['The frame data is up to date']);
});

// A browser of its own: opened after the character page, under the same page id, its editor
// never drew its fields.
test('a system page has neither tick', async ({ page: system }) => {
    test.setTimeout(90000);
    await openEditPage(system, { desc: SYSTEM, type: 'system' });
    await system.locator('#block-list textarea').first().fill('More text.');
    await system.locator('#submit-payload-btn').click();
    await expect(system.locator('#qa-changelog')).toBeVisible();
    await system.locator('#qa-tab-technical').click();
    await expect(system.locator('#qa-changelog')).toBeVisible();
    await expect(system.locator('.qa-checks')).toHaveCount(0);
});

// --- REVIEW AND APPROVAL ---

const rev = (over) => ({
    id: '00000000-0000-4000-8000-000000000002', status: 'pending', author_id: 'u-author', author_name: 'Someone',
    created_at: '2026-12-24T10:00:00Z', is_delta: true, qa_metadata: { changelog: 'Checked it.', confidence: 'high', evidence: '' },
    supporters: [], opposers: [], ticket_chat: [], page_id: 'test_fighter', page_type: 'character',
    target_scope: 'pageInfo', target_key: 'full', delta_payload: { writtenFor: 'v1.82', frameDataChecked: '2026-12-24' }, ...over,
});

test('a reviewer reads what the editor says they checked, and what the page said before', async ({ page }) => {
    await openOverseer(page, [rev()], { test_fighter: { ...FIGHTER, pageInfo: { writtenFor: 'v1.80' } } }, { test_fighter: 'character' });
    await expect(page.locator('#queue-container .badge-patch-delta')).toHaveText('[PATCH: PAGE INFO]');
    await review(page);
    await page.click('#btn-view-list');
    const list = page.locator('#admin-diff-container');
    await expect(list.locator('.diff-section-title')).toHaveText(['PAGE INFO']);
    const lines = list.locator('li');
    await expect(lines.nth(0).locator('ins')).toHaveText(/v1\.82/);
    await expect(lines.nth(0).locator('del')).toHaveText(/v1\.80/);
    await expect(lines.nth(1).locator('ins')).toHaveText(/2026-12-24/);
});

test('approving it writes the page\'s info and leaves the rest of the page as it was', async ({ page }) => {
    await page.goto('/overseer.html', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof window.applyDeltaToData === 'function');
    const live = { ...FIGHTER, pageBadges: { quality: 'certified' }, pageInfo: { writtenFor: 'v1.80' } };
    const after = await page.evaluate(([live, r]) => window.applyDeltaToData(live, {}, r.target_scope, r.target_key, r.delta_payload).newDesc, [live, rev()]);
    expect(after).toEqual({ ...live, pageInfo: { writtenFor: 'v1.82', frameDataChecked: '2026-12-24' } });
});

// --- FRAME DATA'S OWN LINE ---
// The owner, 2026-12-21, on frame data getting its own line: "Yeah sure, the text can be
// something like 'Last checked in: MMM DD, YYYY'". The frame data is on the move tabs.

// With a variant, so the tab draws the frame data legend too, which the line goes above.
const ONE_MOVE = (id) => ({ id, name: `Move ${id}`, stats: [], variants: [{ label: 'Hit', bars: [] }] });
const checkedLine = (page, tab) => page.locator(`#tab-${tab} > .frame-checked-line`);

test('each frame data tab starts with the day it was last checked, through a change of state', async ({ page }) => {
    await gameVersion(page, 'v1.82');
    const modes = [{ id: 'base', label: 'Base' }, { id: 'awake', label: 'Awakened' }];
    const errors = await openReader(page, { ...CROW, desc: { ...FIGHTER, pageInfo: { frameDataChecked: '2026-12-24' } },
        frame: { m1s: [ONE_MOVE('m1')], skills: [ONE_MOVE('s1')], specials: [], modes, modeData: { awake: { m1s: [ONE_MOVE('m1a')], skills: [] } } } });
    for (const tab of ['m1s', 'skills']) {
        await page.locator(`#nav-${tab}`).click();
        await expect(checkedLine(page, tab)).toHaveText('Last checked in: Dec 24, 2026');
        await expect(page.locator(`#tab-${tab} > .legend-section`), 'the legend is there to be above').toHaveCount(1);
        expect(await checkedLine(page, tab).evaluate(el => el === el.parentElement.firstElementChild), 'at the top').toBe(true);
    }
    await expect(page.locator('#tab-overview .frame-checked-line'), 'not on a tab with no frame data').toHaveCount(0);
    await page.locator('#character-mode-bar button', { hasText: 'Awakened' }).click();
    await expect(page.locator('#tab-skills')).toContainText('Nothing has been recorded here yet.');
    await expect(checkedLine(page, 'skills')).toHaveText('Last checked in: Dec 24, 2026');
    await expect(page.locator('#tab-skills .frame-checked-line')).toHaveCount(1);
    expect(errors).toEqual([]);
});

test('nobody has said they checked the frame data: no line', async ({ page }) => {
    await gameVersion(page, 'v1.82');
    await openReader(page, { ...CROW, desc: { ...FIGHTER, pageInfo: { writtenFor: 'v1.82' } }, frame: { m1s: [ONE_MOVE('m1')], skills: [], specials: [] } });
    await page.locator('#nav-m1s').click();
    await expect(page.locator('#tab-m1s .skill-entry-header, #tab-m1s .skill-entry-card').first()).toBeVisible();
    await expect(page.locator('#tab-m1s .frame-checked-line')).toHaveCount(0);
});

test.describe('west of Greenwich', () => {
    test.use({ timezoneId: 'America/Los_Angeles' });
    test('the day checked is the day written, not the day before', async ({ page }) => {
        await gameVersion(page, 'v1.82');
        await openReader(page, { ...CROW, desc: { ...FIGHTER, pageInfo: { frameDataChecked: '2026-12-24' } }, frame: { m1s: [], skills: [], specials: [] } });
        await page.locator('#nav-m1s').click();
        await expect(checkedLine(page, 'm1s')).toHaveText('Last checked in: Dec 24, 2026');
    });
});
