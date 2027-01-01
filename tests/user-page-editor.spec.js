// Someone's own User page in the editor: edit.html?type=user&page=user:<account id>.
//
// It opens in the new editor alone, as one page of sections with no tab strip, and PUBLISH
// puts it live through save_my_user_page, never the review queue. Without the upload
// permission the Media Library puts a picture into the person's own folder of
// discussion-media and lists their pictures there. Supabase is mocked: what the database
// refuses (someone else's page, a Viewer, the size, outside addresses, held pictures)
// is probed on a database, not here.
const { test, expect } = require('@playwright/test');

const ME = 'u-mango';
const PAGE = `user:${ME}`;
const para = (content) => ({ type: 'paragraph', content, align: 'left' });
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

const userPage = (blocks) => ({ tabs: [{ tabId: 'user-page', tabLabel: 'User page', sections: [{ sectionTitle: 'About me', layout: 'full', blocks }] }] });

async function openUserPage(page, { address = PAGE, signedIn = true, live = userPage([para('Hello from Mango')]), canUpload = false, saveError = null, legacy = false, ownFiles = [], answers = {} } = {}) {
    await page.addInitScript(({ me, signedIn, live, canUpload, saveError, legacy, ownFiles, answers }) => {
        if (legacy) localStorage.setItem('dsl_legacy_editor', '1');
        else localStorage.removeItem('dsl_legacy_editor');
        window.__rpc = [];
        window.__inserted = [];
        window.__uploads = [];
        window.__from = [];
        window.__ownFiles = ownFiles.slice();
        const nothing = new Proxy({}, {
            get(_t, prop) {
                if (prop === 'then') return (resolve) => resolve({ data: [], error: null });
                if (prop === 'single' || prop === 'maybeSingle') return async () => ({ data: null, error: null });
                return () => nothing;
            },
        });
        Object.defineProperty(window, 'supabase', {
            configurable: true,
            get() { return window.__lib; },
            set(lib) {
                window.__lib = lib;
                if (!lib || !lib.createClient || lib.__patched) return;
                const orig = lib.createClient.bind(lib);
                lib.createClient = (...args) => {
                    const client = orig(...args);
                    const base = args[0];
                    client.auth.getSession = async () => ({ data: { session: signedIn ? { user: { id: me, email: 'mango@example.com', user_metadata: { display_name: 'Mango' } }, access_token: 't' } : null } });
                    client.auth.onAuthStateChange = () => ({ data: { subscription: { unsubscribe() {} } } });
                    client.rpc = async (name, params) => {
                        window.__rpc.push({ name, params: JSON.parse(JSON.stringify(params || {})) });
                        await new Promise(resolve => setTimeout(resolve, 5));
                        if (name === 'can_upload_media') return { data: canUpload, error: null };
                        if (name === 'save_my_user_page') return saveError ? { data: null, error: saveError } : { data: '2026-12-31T01:00:00+00:00', error: null };
                        if (Object.prototype.hasOwnProperty.call(answers, name)) return { data: answers[name], error: null };
                        return { data: null, error: null };
                    };
                    client.from = (table) => {
                        window.__from.push(table);
                        if (table === 'page_data') {
                            const one = async () => (live ? { data: { page_id: `user:${me}`, page_type: 'user', desc_data: JSON.parse(JSON.stringify(live)), frame_data: null, updated_at: '2026-12-30T00:00:00+00:00' }, error: null } : { data: null, error: { code: 'PGRST116', message: 'no rows' } });
                            const chain = { select: () => chain, eq: () => chain, single: one, maybeSingle: one };
                            return chain;
                        }
                        if (table === 'pending_revisions') {
                            return new Proxy(nothing, { get(t, prop) { return prop === 'insert' ? (rows) => { window.__inserted.push(rows); return nothing; } : t[prop]; } });
                        }
                        return nothing;
                    };
                    client.storage.from = (bucket) => ({
                        list: async (folder) => ({ data: bucket === 'discussion-media' && folder === me ? window.__ownFiles.map(name => ({ name, created_at: '2026-12-30T00:00:00Z' })) : [], error: null }),
                        upload: async (name, blob, options) => {
                            window.__uploads.push({ bucket, name, type: blob.type, contentType: options && options.contentType });
                            if (bucket === 'discussion-media') window.__ownFiles.unshift(name.split('/').pop());
                            return { data: { path: name }, error: null };
                        },
                        getPublicUrl: (name) => ({ data: { publicUrl: `${base}/storage/v1/object/public/${bucket}/${name}` } }),
                        remove: async () => ({ data: [], error: null }),
                    });
                    return client;
                };
                lib.__patched = true;
            },
        });
    }, { me: ME, signedIn, live, canUpload, saveError, legacy, ownFiles, answers });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(`/edit.html?type=user&page=${encodeURIComponent(address)}`, { waitUntil: 'domcontentloaded' });
    return errors;
}

const ready = (page) => page.waitForSelector('body.notebook-on .nb-cell[data-nb-section]', { timeout: 30000 });
const saveButton = (page) => page.locator('#submit-payload-btn');
const rpcs = (page, name) => page.evaluate(n => window.__rpc.filter(c => c.name === n), name);

test('your User page opens in the new editor as one page, and PUBLISH puts it live without the queue', async ({ page }) => {
    // Ticked or not, the legacy editor never opens a User page, and offers no switch here.
    const errors = await openUserPage(page, { legacy: true });
    await ready(page);
    await expect(page.locator('#editor-title')).toHaveText('Your User page');
    await expect(saveButton(page)).toHaveText('PUBLISH');
    await expect(page.locator('#nb-page-nav')).toBeHidden();
    await expect(page.locator('#nb-tab-edit')).toHaveCount(0);
    await expect(page.locator('.live-preview-pane')).toContainText('Hello from Mango');
    await page.locator('.nb-bar #btn-editor-config').click();
    await expect(page.locator('#editor-config-modal')).toBeVisible();
    await expect(page.locator('#editor-config-modal [data-config-switch]')).toHaveCount(0);
    await page.keyboard.press('Escape');

    await page.locator('.nb-cell[data-nb-section]').first().click();
    await page.locator('.nb-cell.nb-open textarea').first().fill('Written on my own page.');
    await page.locator('.nb-cell.nb-open [data-nb-tool="done"]').click();
    const changed = () => page.evaluate(async () => (await window.collectEditorDeltas()).length);
    expect(await changed(), 'a change against the page as it opened').toBeGreaterThan(0);
    await saveButton(page).click();
    await expect(saveButton(page)).toHaveText('PUBLISHED!');

    const saved = await rpcs(page, 'save_my_user_page');
    expect(saved).toHaveLength(1);
    expect(saved[0].params.p_desc.tabs).toHaveLength(1);
    expect(saved[0].params.p_desc.tabs[0].sections[0].blocks[0].content).toEqual(['Written on my own page.']);
    expect(await page.evaluate(() => window.__inserted), 'nothing goes to the review queue').toEqual([]);
    expect(await page.evaluate(() => [window.editorBasedOn, localStorage.getItem('wiki_draft_user:u-mango')])).toEqual(['2026-12-31T01:00:00+00:00', null]);
    expect(await changed(), 'measured against what was saved').toBe(0);
    expect(await page.evaluate(() => window.__from.includes('editor_drafts')), 'no draft is kept with the account').toBe(false);
    await expect(saveButton(page)).toHaveText('PUBLISH', { timeout: 5000 });
    expect(errors).toEqual([]);
});

test('a save the database refuses shows its words, and the page is still there to save again', async ({ page }) => {
    const errors = await openUserPage(page, { saveError: { code: '22023', message: 'A User page holds at most 64 KB.' } });
    await ready(page);
    await saveButton(page).click();
    await expect(page.locator('#editor-alert-modal')).toBeVisible();
    await expect(page.locator('#editor-alert-msg')).toHaveText('A User page holds at most 64 KB.');
    await expect(saveButton(page)).toHaveText('PUBLISH');
    await expect(saveButton(page)).toBeEnabled();
    expect(errors.filter(e => !/User page was not saved/.test(e))).toEqual([]);
});

test('a new User page, and one staff took down, open on their one empty tab', async ({ page }) => {
    for (const live of [null, {}]) {
        const errors = await openUserPage(page, { live });
        await page.waitForFunction(() => window.currentEditorDescData && document.body.classList.contains('notebook-on'), null, { timeout: 30000 });
        expect(await page.evaluate(() => window.currentEditorDescData.tabs.map(t => [t.tabId, t.tabLabel, t.sections.length, t.sections[0].blocks.length])))
            .toEqual([['user-page', 'User page', 1, 0]]);
        await expect(page.locator('.live-preview-pane')).not.toContainText('Recovered Data');
        await expect(page.locator('.live-preview-pane')).not.toContainText('Introduction');
        expect(errors).toEqual([]);
    }
});

test('someone else\'s User page, or yours signed out, is not opened to edit', async ({ page }) => {
    let errors = await openUserPage(page, { address: 'user:u-kiwi' });
    await expect(page.locator('#editor-title')).toHaveText('This is not your User page.');
    await expect(page.locator('.live-preview-pane')).not.toContainText('Hello from Mango');
    await expect(saveButton(page)).toBeDisabled();
    await saveButton(page).click({ force: true });
    await page.waitForTimeout(300);
    expect(await rpcs(page, 'save_my_user_page')).toEqual([]);
    expect(errors).toEqual([]);

    errors = await openUserPage(page, { signedIn: false });
    await expect(page.locator('#editor-title')).toHaveText('Sign in to edit your User page.');
    await expect(page.locator('#auth-modal-overlay')).toBeVisible();
    await expect(saveButton(page)).toBeDisabled();
    expect(errors).toEqual([]);
});

test('without the upload permission, a picture goes into your own folder, listed with your others', async ({ page }) => {
    const errors = await openUserPage(page, { ownFiles: ['older.webp'] });
    await ready(page);
    await page.locator('#nb-media').click();
    await expect(page.locator('#media-upload-text')).toHaveText(/8 pictures per day/);
    const rows = page.locator('#media-gallery-grid .media-row');
    await expect(rows.first()).toHaveAttribute('data-media-name', `${ME}/older.webp`);

    await page.locator('#media-file-input').setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: PIXEL });
    await expect.poll(() => page.evaluate(() => window.__uploads.length)).toBe(1);
    const [sent] = await page.evaluate(() => window.__uploads);
    expect(sent.bucket).toBe('discussion-media');
    expect(sent.name).toMatch(new RegExp(`^${ME}/[A-Za-z0-9_-]{1,64}\\.(webp|jpg)$`));
    expect(sent.contentType).toMatch(/^image\/(webp|jpeg)$/);
    await expect(rows.first()).toHaveAttribute('data-media-name', sent.name);

    // Its link is the one the page will hold.
    await rows.first().click();
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.locator('#media-lib-preview [data-media-copy]').click();
    await expect(page.locator('#media-lib-preview [data-media-copy]')).toHaveText('COPIED!');
    const link = await page.evaluate(() => navigator.clipboard.readText());
    expect(link).toBe(`${await page.evaluate(() => SUPABASE_URL)}/storage/v1/object/public/discussion-media/${sent.name}`);
    expect(errors).toEqual([]);
});

test('with the upload permission, a picture goes to the wiki\'s media as on any page', async ({ page }) => {
    const errors = await openUserPage(page, { canUpload: true });
    await ready(page);
    await page.locator('#nb-media').click();
    await expect(page.locator('#media-upload-text')).not.toHaveText(/8 pictures per day/);
    await page.locator('#media-file-input').setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: PIXEL });
    await expect.poll(() => page.evaluate(() => window.__uploads.length)).toBe(1);
    expect((await page.evaluate(() => window.__uploads))[0].bucket).toBe('wiki-media');
    expect(errors).toEqual([]);
});

test('a User page reopened from Drafts is still a User page, whatever kind the draft kept', async ({ page }) => {
    const errors = await openUserPage(page);
    await ready(page);
    await page.locator('.nb-cell[data-nb-section]').first().click();
    await page.locator('.nb-cell.nb-open textarea').first().fill('Kept as a draft.');
    await page.locator('.nb-cell.nb-open [data-nb-tool="done"]').click();
    // The yellow Save: a version kept in Drafts, in this browser.
    await page.locator('#btn-save').click();
    await page.locator('#btn-drafts').click();
    const saved = page.locator('.draft-row-saved');
    await expect(saved.locator('.draft-row-title')).toContainText('Your User page');
    await saved.locator('[data-draft-resume]').click();
    await Promise.all([page.waitForEvent('load'), page.locator('#editor-modal-confirm').click()]);
    await ready(page);
    // The draft names the kind the page is drawn as; the page id says what it is.
    expect(new URL(page.url()).searchParams.get('type')).toBe('system');
    await expect(page.locator('#editor-title')).toHaveText('Your User page');
    await expect(saveButton(page)).toHaveText('PUBLISH');
    await expect(page.locator('#nb-page-nav')).toBeHidden();
    await expect(page.locator('#nb-tab-edit')).toHaveCount(0);
    await expect(page.locator('.live-preview-pane')).toContainText('Kept as a draft.');
    await page.locator('.nb-bar #btn-editor-config').click();
    await expect(page.locator('#editor-config-modal [data-config-switch]')).toHaveCount(0);
    await page.keyboard.press('Escape');
    // Cancel with no page behind it goes home, as from the User page's own address.
    expect(await page.evaluate(() => window.editorExitDestination())).toBe('index.html');

    await saveButton(page).click();
    await expect(saveButton(page)).toHaveText('PUBLISHED!');
    expect(await rpcs(page, 'save_my_user_page')).toHaveLength(1);
    await expect(page.locator('#dynamic-qa-modal-overlay[open]'), 'no submission box').toHaveCount(0);
    expect(await page.evaluate(() => window.__inserted), 'nothing goes to the review queue').toEqual([]);
    expect(errors).toEqual([]);
});

// The Profile Block: offered on a User page alone, drawn from the account, a tick a row.
const MANGO_PROFILE = {
    get_public_profiles: [{ user_id: ME, display_name: 'Mango', handle: 'mango_kun', standing: 'reviewer', joined_at: '2026-08-01T00:00:00Z', badges: ['goat', 'rank-novice'], shown_badges: null, is_private: false, bio: null, flair: null }],
    get_user_expert_pages: [{ page_id: 'vessel', page_name: 'Vessel' }],
    user_page_edit_count: 7,
};
const drawnRows = (page) => page.locator('.live-preview-pane .nb-cell:not(.nb-open) .profile-block .profile-stat-label');

test('the Profile Block draws your own standing on your User page, and a row you untick leaves it', async ({ page }) => {
    const errors = await openUserPage(page, { answers: MANGO_PROFILE });
    await ready(page);
    await page.locator('.nb-cell[data-nb-section]').first().click();
    await page.locator('.nb-open .nb-add-row [data-nb-add]').click();
    await page.locator('.nb-add-menu [data-nb-add-type="profile"]').click();
    const cell = page.locator('.nb-cell.nb-open');
    await expect(cell.locator('input[type="checkbox"]')).toHaveCount(6);
    await cell.locator('[data-nb-tool="done"]').click();
    await expect(drawnRows(page)).toHaveText(['Role', 'Rank', 'Badges', 'Expert of', 'Joined', 'Edits']);
    await expect(page.locator('.live-preview-pane .profile-block [data-part="edits"] .profile-stat-val')).toHaveText('7 approved');

    await page.locator('.live-preview-pane .nb-cell:has(.profile-block)').click();
    await page.locator('.nb-cell.nb-open input[data-field="edits"]').uncheck();
    await page.locator('.nb-cell.nb-open [data-nb-tool="done"]').click();
    await expect(drawnRows(page)).toHaveText(['Role', 'Rank', 'Badges', 'Expert of', 'Joined']);

    await saveButton(page).click();
    await expect(saveButton(page)).toHaveText('PUBLISHED!');
    const blocks = (await rpcs(page, 'save_my_user_page'))[0].params.p_desc.tabs[0].sections[0].blocks;
    expect(blocks.find(b => b.type === 'profile')).toMatchObject({ role: true, rank: true, badges: true, expert: true, joined: true, edits: false });
    expect(errors).toEqual([]);
});

test('the Profile Block is not offered on a character page', async ({ page }) => {
    const { openEditor } = require('./helpers/frozen-page');
    const errors = await openEditor(page, { notebook: true, desc: { profile: { stats: [], image: '' }, overview: [para('Words.')], strategy: [], extras: [], matchups: [], counterplay: [] } });
    await page.locator('#tab-overview .nb-cell').first().click();
    await page.locator('.nb-open .nb-add-row [data-nb-add]').click();
    const menu = page.locator('.nb-add-menu');
    await expect(menu.locator('[data-nb-add-type="paragraph"]')).toBeVisible();
    await expect(menu.locator('[data-nb-add-type="profile"]')).toHaveCount(0);
    expect(errors).toEqual([]);
});
