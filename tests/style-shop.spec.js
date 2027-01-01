// The style shop: a look somebody shared is tried on over the whole site, kept or put
// back, and nothing a stranger wrote gets past the checks on the way in. The database's
// half (who may read a waiting style, who may approve one) is out of reach here: it is
// probed on a real database, as the supabase-migration skill says.
const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');

const ME = '11111111-1111-4111-8111-111111111111';
const SESSION = { user: { id: ME, email: 'me@site.test' }, access_token: 't' };
const ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const COLORS = '#101820 #1c2733 #f2f2f2 #ff7a59';
const DUSTY = fs.readFileSync(path.join(__dirname, '..', 'style', 'own', 'dusty.css'), 'utf8').replace(/\r\n/g, '\n').trim();
const FAN_FOLKS = fs.readFileSync(path.join(__dirname, '..', 'style', 'own', 'fan-folks.css'), 'utf8').replace(/\r\n/g, '\n').trim();

const style = (over = {}) => ({
    thread_id: ID, title: 'Night Shift', author_name: 'Kai', is_mine: false, settings: { look: 'classic', theme: 'custom', colors: COLORS },
    css_size: null, css: null, status: 'live', review_note: '', picture: null, replies: 2, updated_at: '2026-12-20T10:00:00.123456+00:00', ...over,
});

async function open(page, url, { styles = [], thread = null, session = null, role = null, answers = {}, uploadError = null, pictures = [] } = {}) {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(({ styles, thread, session, role, answers, uploadError, pictures }) => {
        window.__calls = [];
        window.__from = [];
        window.__uploads = [];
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
                    client.auth.getSession = async () => ({ data: { session } });
                    client.auth.onAuthStateChange = () => ({ data: { subscription: { unsubscribe() {} } } });
                    client.rpc = async (name, params) => {
                        window.__calls.push({ name, params });
                        if (answers[name]) return answers[name];
                        if (name === 'list_styles') return { data: styles.filter(s => params.p_status === 'live' || s.status === 'waiting' || (s.held || []).length), error: null };
                        return { data: [], error: null };
                    };
                    const rowsOf = { shared_styles: styles, style_pictures_held: styles.filter(s => s.held).map(s => ({ thread_id: s.thread_id, images: s.held })), forum_threads: thread ? [thread] : [], user_page_pictures: pictures, user_roles: role ? [{ user_id: session && session.user.id, role, can_moderate: false }] : [] };
                    // Uploads are recorded, not sent; the address shape is Supabase's own.
                    const realStorage = client.storage;
                    client.storage = { from(bucket) {
                        const real = realStorage.from(bucket);
                        return { getPublicUrl: real.getPublicUrl.bind(real), async upload(p, blob) { if (uploadError) return { data: null, error: { message: uploadError } }; window.__uploads.push({ bucket, path: p, type: blob.type }); return { data: { path: p }, error: null }; }, async remove() { return { data: [], error: null }; } };
                    } };
                    client.from = name => {
                        window.__from.push(name);
                        let rows = rowsOf[name] || [];
                        const q = new Proxy({}, { get(_t, prop) {
                            if (prop === 'then') return resolve => resolve({ data: rows, error: null });
                            if (prop === 'single' || prop === 'maybeSingle') return async () => ({ data: rows[0] || null, error: null });
                            // A row asked for by its post is that post's, and a User page's picture by its status.
                            if (prop === 'eq') return (column, value) => { if (column === 'thread_id' || (name === 'user_page_pictures' && column === 'status')) rows = rows.filter(r => r[column] === value); return q; };
                            return () => q;
                        } });
                        return q;
                    };
                    return client;
                };
            },
        });
    }, { styles, thread, session, role, answers, uploadError, pictures });
    await page.goto(url, { waitUntil: 'networkidle' });
    return errors;
}

const cardOf = (page, name) => page.locator('.style-card', { has: page.getByRole('heading', { name, exact: true }) });
const bar = page => page.locator('#style-bar');
const press = (page, name) => bar(page).getByRole('button', { name }).click();
const drawn = page => page.evaluate(() => ({
    classic: document.documentElement.classList.contains('look-classic'),
    still: document.documentElement.classList.contains('reduce-motion'),
    page: getComputedStyle(document.documentElement).getPropertyValue('--bg-main').trim(),
}));
const kept = page => page.evaluate(() => ({ ...JSON.parse(localStorage.getItem('dsl_site_settings') || '{}'), css: localStorage.getItem('dsl_own_css') }));

test('a style is tried on, stays over the next pages with its bar, and PUT MINE BACK brings the old look back', async ({ page }) => {
    const errors = await open(page, '/style-shop.html', { styles: [style()] });
    await page.evaluate(() => {
        window.siteSettings.set('theme', 'shadow');
        window.siteSettings.set('fontBody', 'serif');
        window.siteSettings.set('countVisits', false);
        localStorage.setItem('dsl_own_css', '.mine { color: red; }');
        window.siteSettings.set('ownCss', true);
        window.siteSettings.set('ownCssName', 'mine.css');
    });
    const before = await drawn(page);
    const mine = await kept(page);

    await expect(cardOf(page, 'Night Shift').locator('.style-card-holds')).toHaveText('Classic look · Own colors');
    await cardOf(page, 'Night Shift').getByRole('button', { name: 'Try Night Shift' }).click();
    await expect(bar(page)).toBeVisible();
    await expect(bar(page)).toContainText('You are trying Night Shift.');
    expect(await drawn(page)).toMatchObject({ classic: true, page: '#101820' });
    // Only the look changes hands: the old stylesheet is off, and what is not a look stays.
    expect(await kept(page)).toMatchObject({ css: null, ownCss: false, fontBody: '', countVisits: false });

    await page.goto('/privacy-policy.html', { waitUntil: 'networkidle' });
    await expect(bar(page)).toContainText('You are trying Night Shift.');
    expect((await drawn(page)).page).toBe('#101820');

    await press(page, 'PUT MINE BACK');
    await expect(bar(page)).toHaveCount(0);
    expect(await drawn(page)).toEqual(before);
    const back = await kept(page);
    Object.keys(mine).forEach(key => expect(back[key], key).toEqual(mine[key]));
    await page.reload({ waitUntil: 'networkidle' });
    await expect(bar(page)).toHaveCount(0);
    expect(errors).toEqual([]);
});

test('KEEP IT keeps the style and takes the bar away, and the shop can still bring the old look back', async ({ page }) => {
    await open(page, '/style-shop.html', { styles: [style()] });
    await page.evaluate(() => window.siteSettings.set('theme', 'shadow'));
    await expect(page.locator('.style-shop-back')).toBeHidden();
    await cardOf(page, 'Night Shift').getByRole('button', { name: 'Try Night Shift' }).click();
    await press(page, 'KEEP IT');
    await expect(bar(page)).toHaveCount(0);
    await page.reload({ waitUntil: 'networkidle' });
    await expect(bar(page)).toHaveCount(0);
    expect(await kept(page)).toMatchObject({ theme: 'custom', look: 'classic' });

    await page.getByRole('button', { name: 'PUT IT BACK' }).click();
    await expect(page.locator('.style-shop-back')).toBeHidden();
    expect(await kept(page)).toMatchObject({ theme: 'shadow', look: 'default' });
});

test('a second style tried before the first is settled goes back to the person\'s own look', async ({ page }) => {
    await open(page, '/style-shop.html', { styles: [style()] });
    await page.evaluate(() => window.siteSettings.set('theme', 'brown-paper'));
    await cardOf(page, 'Night Shift').getByRole('button', { name: 'Try Night Shift' }).click();
    await cardOf(page, 'Dusty').getByRole('button', { name: 'Try Dusty' }).click();
    await expect(bar(page)).toContainText('You are trying Dusty.');
    expect(await kept(page)).toMatchObject({ css: DUSTY, ownCss: true, look: 'classic', theme: '', motionOff: true });
    expect((await drawn(page)).still).toBe(true);
    await press(page, 'PUT MINE BACK');
    expect(await kept(page)).toMatchObject({ theme: 'brown-paper', ownCss: false, css: null, motionOff: false });
    expect((await drawn(page)).still).toBe(false);
});

test('a style cannot hide the bar, turn movement back on, or bring a value the site does not know', async ({ page }) => {
    const css = 'html body, #style-bar, #style-bar * { display: none !important; opacity: 0 !important; transform: scale(0) !important; }\n* { pointer-events: none !important; }';
    await open(page, '/style-shop.html', { styles: [style({ css, css_size: css.length, settings: { motionOff: false, countVisits: false, theme: '../evil', fontBody: 'x', look: 'classic', colors: COLORS, nonsense: 'y' } })] });
    await page.evaluate(() => window.siteSettings.set('motionOff', true));
    await cardOf(page, 'Night Shift').getByRole('button', { name: 'Try Night Shift' }).click();
    const button = bar(page).getByRole('button', { name: 'PUT MINE BACK' });
    await expect(button).toBeVisible();
    const now = await kept(page);
    expect(now).toMatchObject({ motionOff: true, look: 'classic', theme: '', fontBody: '', colors: '' });
    expect(now.countVisits).toBeUndefined();
    expect(now).not.toHaveProperty('nonsense');
    await button.click();
    await expect(page.locator('#style-shop-root')).toBeVisible();
    expect(await kept(page)).toMatchObject({ css: null, motionOff: true, look: 'default' });
});

test('a stylesheet that breaks a rule is refused, and one with another website\'s pictures asks first', async ({ page }) => {
    const bad = '@import "https://evil.example/a.css"; p { color: red; }';
    const pictures = 'body { background: url(https://pictures.example/a.png); }';
    const asked = [];
    await page.route(/example/, r => { asked.push(r.request().url()); return r.abort(); });
    await open(page, '/style-shop.html', { styles: [style({ css: bad, css_size: bad.length })] });
    await cardOf(page, 'Night Shift').getByRole('button', { name: 'Try Night Shift' }).click();
    await expect(cardOf(page, 'Night Shift').locator('.style-card-note')).toContainText('cannot be used');
    await expect(bar(page)).toHaveCount(0);

    await open(page, '/style-shop.html', { styles: [style({ css: pictures, css_size: pictures.length })] });
    await cardOf(page, 'Night Shift').getByRole('button', { name: 'Try Night Shift' }).click();
    const box = page.getByRole('dialog');
    await expect(box).toContainText('pictures.example');
    expect(asked).toEqual([]);
    await box.getByRole('button', { name: 'CANCEL' }).click();
    expect((await kept(page)).css).toBeNull();
    await expect(bar(page)).toHaveCount(0);
    await cardOf(page, 'Night Shift').getByRole('button', { name: 'Try Night Shift' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'TRY IT' }).click();
    await expect(bar(page)).toBeVisible();
    expect((await kept(page)).css).toBe(pictures);
});

// A picture a website refuses to every other website's page (Cross-Origin-Resource-Policy,
// as wiki.gg does) shows to nobody, and a style with some was once approved unnoticed.
// Chromium does not hold a routed answer to that header, so the refusal is the network
// error the browser reports for it (ERR_BLOCKED_BY_RESPONSE).
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
const OUTSIDE = 'body { background: url(https://fine.example/a.png); } h1 { background: url("https://refusing.example/b.png"); }';
const outsideAnswers = page => page.route(/\.example\//, r => (r.request().url().includes('refusing')
    ? r.abort('blockedbyresponse') : r.fulfill({ status: 200, contentType: 'image/png', body: PNG })));

test('the Overseer says which of a waiting style\'s outside pictures do not load, and APPROVE still works', async ({ page }) => {
    await outsideAnswers(page);
    const errors = await open(page, '/overseer.html', { styles: [style({ css: OUTSIDE, css_size: OUTSIDE.length, status: 'waiting' })], session: SESSION, role: 'reviewer', answers: { review_style: { data: 'Style approved.', error: null } } });
    await page.locator('[data-queue-tab="styles"]').click();
    const card = page.locator('#style-queue-container .report-card');
    await expect(card.locator('.admin-error-text')).toHaveText('1 of its 2 pictures did not load in this browser:', { timeout: 15000 });
    await expect(card).toContainText('https://refusing.example/b.png');
    await expect(card).not.toContainText('https://fine.example/a.png');
    await card.getByRole('button', { name: 'APPROVE' }).click();
    await expect.poll(() => page.evaluate(() => window.__calls.filter(c => c.name === 'review_style').map(c => c.params.p_approve))).toEqual([true]);
    expect(errors).toEqual([]);
});

test('the Overseer says so when every outside picture of a waiting style loads', async ({ page }) => {
    await outsideAnswers(page);
    const css = 'body { background: url(https://fine.example/a.png); } h1 { background: url(https://fine.example/b.png); }';
    await open(page, '/overseer.html', { styles: [style({ css, css_size: css.length, status: 'waiting' })], session: SESSION, role: 'reviewer' });
    await page.locator('[data-queue-tab="styles"]').click();
    const card = page.locator('#style-queue-container .report-card');
    await expect(card).toContainText('All 2 pictures load.', { timeout: 15000 });
    await expect(card.locator('.admin-error-text')).toHaveCount(0);
});

test('TRY IT puts a style with a refused picture on, then says how many did not load and from where', async ({ page }) => {
    await outsideAnswers(page);
    await open(page, '/style-shop.html', { styles: [style({ css: OUTSIDE, css_size: OUTSIDE.length })] });
    await cardOf(page, 'Night Shift').getByRole('button', { name: 'Try Night Shift' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'TRY IT' }).click();
    await expect(bar(page)).toBeVisible();
    expect((await kept(page)).css).toBe(OUTSIDE);
    await expect(cardOf(page, 'Night Shift').locator('.style-card-note'))
        .toHaveText('Successfully put the stylesheet on, but 1 of 2 pictures did not load. The failed pictures are from refusing.example. You can go back with the bar below.', { timeout: 15000 });
});

test('a style with a font from Google Fonts asks first and names the service, and nothing is fetched before TRY IT', async ({ page }) => {
    const css = "@import url('https://fonts.googleapis.com/css2?family=Probe');\nbody { font-family: Probe, monospace; }";
    const asked = [];
    await page.route(/fonts\.(googleapis|gstatic)\.com/, r => { asked.push(r.request().url()); return r.abort(); });
    await open(page, '/style-shop.html', { styles: [style({ css, css_size: css.length })] });
    await cardOf(page, 'Night Shift').getByRole('button', { name: 'Try Night Shift' }).click();
    const box = page.getByRole('dialog');
    await expect(box).toContainText('This style loads fonts from Google Fonts. That website sees your IP address while you use it.');
    expect(asked).toEqual([]);
    await box.getByRole('button', { name: 'TRY IT' }).click();
    await expect(bar(page)).toBeVisible();
    await expect.poll(() => asked.some(u => u.startsWith('https://fonts.googleapis.com/css2?family=Probe'))).toBe(true);
});

test('the share box says a stylesheet loads fonts from a service, and from which', async ({ page }) => {
    await page.route(/fonts\.(googleapis|gstatic)\.com|fonts\.bunny\.net/, r => r.abort());
    await page.addInitScript(() => {
        localStorage.setItem('dsl_own_css', '@import url(https://fonts.bunny.net/css?family=a);\nbody { font-family: a; }');
        localStorage.setItem('dsl_site_settings', JSON.stringify({ ownCss: true }));
    });
    await open(page, '/style-shop.html', { session: SESSION });
    await page.getByRole('button', { name: 'SHARE MY STYLE' }).click();
    await expect(page.locator('.style-share-look')).toContainText('It loads fonts from Bunny Fonts, and people are warned before they try it.');
});

test('words on a card are text, its picture is only ever the wiki\'s, and one\'s own waiting style says so', async ({ page }) => {
    const errors = await open(page, '/style-shop.html', { styles: [
        style({ title: '<img src=x onerror="window.__xss=1">', picture: 'https://evil.example/x.png', thumb: 'https://evil.example/t.png' }),
        style({ title: 'Mine', status: 'waiting', is_mine: true, css_size: 2048, picture: `${ME}/card.webp` }),
    ] });
    await expect(page.locator('.style-card')).toHaveCount(4);
    await expect(page.locator('.style-card-name').nth(2)).toHaveText('<img src=x onerror="window.__xss=1">');
    // Dusty's, Fan Folks's and Mine: never the other website's.
    await expect(page.locator('.style-card-picture')).toHaveCount(3);
    await expect(cardOf(page, 'Mine').locator('.style-card-picture')).toHaveAttribute('src', /\/discussion-media\//);
    await expect(cardOf(page, 'Mine')).toContainText('Stylesheet, 2.0 KB');
    await expect(cardOf(page, 'Mine').locator('.style-card-note')).toContainText('Waiting for a reviewer');
    expect(await page.evaluate(() => window.__xss)).toBeUndefined();
    expect(errors).toEqual([]);
});

test('on a phone the bar leaves the bottom row in reach, also when the style makes that row tall', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const css = '#mobile-bottom-bar { height: 3000px !important; }';
    await open(page, '/style-shop.html', { styles: [style(), style({ title: 'Tall', thread_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', css, css_size: css.length })] });
    await cardOf(page, 'Night Shift').getByRole('button', { name: 'Try Night Shift' }).click();
    await expect(bar(page)).toBeVisible();
    await page.locator('#mobile-bottom-bar [data-bottom="settings"]').click({ timeout: 5000 });
    await page.locator('#site-settings-overlay').getByRole('button', { name: 'CLOSE' }).click();
    await cardOf(page, 'Tall').getByRole('button', { name: 'Try Tall' }).click();
    await expect(bar(page)).toContainText('Tall');
    expect(await page.locator('#mobile-bottom-bar').evaluate(row => row.offsetHeight)).toBeGreaterThan(2000);
    await press(page, 'PUT MINE BACK');
    await expect(bar(page)).toHaveCount(0);
});

test('a card without a picture shows the colors its style brings, never the reader\'s own', async ({ page }) => {
    await open(page, '/style-shop.html', { styles: [style(), style({ title: 'Paper', settings: { theme: 'brown-paper' } }), style({ title: 'Letters', settings: { fontBody: 'serif' } }), style({ title: 'Shade', settings: { theme: 'shadow' } })] });
    const stripes = name => cardOf(page, name).locator('.style-card-stripes > span').evaluateAll(all => all.map(s => getComputedStyle(s).backgroundColor));
    expect(await stripes('Night Shift')).toEqual(['rgb(16, 24, 32)', 'rgb(28, 39, 51)', 'rgb(242, 242, 242)', 'rgb(255, 122, 89)']);
    // Also while another theme is on.
    await page.evaluate(() => window.siteSettings.set('theme', 'light'));
    expect((await stripes('Shade'))[0]).toBe('rgb(0, 0, 0)');
    // Worn, the page takes the color its card showed first.
    const [paper] = await stripes('Paper');
    await cardOf(page, 'Paper').getByRole('button', { name: 'Try Paper' }).click();
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe(paper);
    expect(await stripes('Night Shift')).toHaveLength(4);
    await expect(cardOf(page, 'Letters').locator('.style-card-stripes')).toHaveText('No picture yet');
    await expect(cardOf(page, 'Dusty').locator('.style-card-holds')).toHaveText('Classic look · Stylesheet · No animations');
});

test('SHARE MY STYLE sends the look that is on, and nothing that is not a look', async ({ page }) => {
    await open(page, '/style-shop.html', { session: SESSION, answers: { share_style: { data: null, error: { message: 'Stopped here.' } } } });
    await page.getByRole('button', { name: 'SHARE MY STYLE' }).click();
    const look = page.locator('.style-share-look');
    await expect(look).toContainText('There is nothing to share yet');
    await page.evaluate(() => window.openSiteSettings());
    const settings = page.locator('#site-settings-overlay');
    await settings.getByLabel('Light', { exact: true }).check();
    await settings.locator('[data-settings-tab="other"]').click();
    await settings.getByLabel('Count my visits').uncheck();
    await settings.locator('[data-settings-tab="custom"]').click();
    await settings.getByLabel('Your CSS').fill('p { color: teal; }');
    await settings.getByRole('button', { name: 'SAVE', exact: true }).click();
    await settings.getByRole('button', { name: 'CLOSE' }).click();
    await page.locator('.forum-title-input').fill('Teal Deal');
    await expect(look).toContainText('Light theme · Stylesheet, 0.1 KB');
    await expect(look).toContainText('waits for a reviewer');
    await page.locator('#style-shop-root textarea').fill('Hello');
    await page.getByRole('button', { name: 'SHARE IT' }).click();
    await expect(page.locator('#style-shop-root')).toContainText('Stopped here.');
    const sent = await page.evaluate(() => window.__calls.find(c => c.name === 'share_style').params);
    expect(sent).toEqual({ p_title: 'Teal Deal', p_body: 'Hello', p_images: [], p_settings: { theme: 'light' }, p_css: 'p { color: teal; }' });
});

// Pictures from somebody without the upload permission wait for a reviewer (the database
// holds them; probed on a real one). Here: the form offers them, and says so.
const HELD = 'The pictures wait for a reviewer before others see them.';
const OTHER = '22222222-2222-4222-8222-222222222222';

// Built in the page, so the picture is real without a fixture file.
const picture = page => page.evaluateHandle(async () => {
    const c = document.createElement('canvas');
    c.width = 320; c.height = 200;
    c.getContext('2d').fillRect(0, 0, 320, 200);
    const blob = await new Promise(r => c.toBlob(r, 'image/png'));
    const dt = new DataTransfer();
    dt.items.add(new File([blob], 'look.png', { type: 'image/png' }));
    return dt;
});

test('anyone signed in can add pictures to a style they share, picked or pasted, and is told they wait', async ({ page }) => {
    const errors = await open(page, '/style-shop.html', { session: SESSION, answers: { share_style: { data: null, error: { message: 'Stopped here.' } } } });
    await page.evaluate(() => window.siteSettings.set('theme', 'light'));
    await page.getByRole('button', { name: 'SHARE MY STYLE' }).click();
    const form = page.locator('#style-shop-root .discussion-composer');
    await expect(form.getByRole('button', { name: 'IMAGE' })).toBeVisible();
    await expect(form.locator('.style-share-hint').last()).toHaveText(HELD);
    const files = await picture(page);
    await form.locator('.discussion-image-input').evaluate((input, dt) => { input.files = dt.files; input.dispatchEvent(new Event('change', { bubbles: true })); }, files);
    await expect(form.locator('.discussion-attachment')).toHaveCount(1);
    // A second picture of its own: the input empties the list it was given.
    await form.locator('.discussion-textarea').evaluate((area, dt) => area.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })), await picture(page));
    await expect(form.locator('.discussion-attachment')).toHaveCount(2);
    await page.locator('.forum-title-input').fill('Paper');
    await form.locator('.discussion-textarea').fill('Warm and flat');
    await form.getByRole('button', { name: 'SHARE IT' }).click();
    await expect(page.locator('#style-shop-root')).toContainText('Stopped here.');
    const uploads = await page.evaluate(() => window.__uploads);
    expect(uploads.map(u => [u.bucket, u.type])).toEqual([['discussion-media', 'image/webp'], ['discussion-media', 'image/webp']]);
    const sent = await page.evaluate(() => window.__calls.find(c => c.name === 'share_style').params);
    expect(sent.p_images).toEqual(uploads.map(u => u.path));
    sent.p_images.forEach(p => expect(p).toMatch(new RegExp(`^${ME}/[A-Za-z0-9_-]{1,64}\\.webp$`)));
    expect(errors).toEqual([]);
});

test('a day\'s last picture gone, Storage\'s refusal reads as that, not as a missing permission', async ({ page }) => {
    await open(page, '/style-shop.html', { session: SESSION, uploadError: 'new row violates row-level security policy' });
    await page.evaluate(() => window.siteSettings.set('theme', 'light'));
    await page.getByRole('button', { name: 'SHARE MY STYLE' }).click();
    const form = page.locator('#style-shop-root .discussion-composer');
    await form.locator('.discussion-image-input').evaluate((input, dt) => { input.files = dt.files; input.dispatchEvent(new Event('change', { bubbles: true })); }, await picture(page));
    await page.locator('.forum-title-input').fill('Paper');
    await form.locator('.discussion-textarea').fill('Warm and flat');
    await form.getByRole('button', { name: 'SHARE IT' }).click();
    await expect(form.locator('.discussion-composer-status')).toHaveText('That is all the pictures you can upload today.');
    expect(await page.evaluate(() => window.__calls.some(c => c.name === 'share_style'))).toBe(false);
});

test('with the upload permission the form offers pictures and does not say they wait', async ({ page }) => {
    await open(page, '/style-shop.html', { session: SESSION, role: 'trusted_editor' });
    await page.evaluate(() => window.siteSettings.set('theme', 'light'));
    await page.getByRole('button', { name: 'SHARE MY STYLE' }).click();
    const form = page.locator('#style-shop-root .discussion-composer');
    await expect(form.getByRole('button', { name: 'IMAGE' })).toBeVisible();
    await expect(form.locator('.style-share-hint')).toHaveText(['Others can try it as soon as you post it.']);
});

test('one\'s own card says its pictures wait, and nobody else\'s does', async ({ page }) => {
    await open(page, '/style-shop.html', { session: SESSION, styles: [
        style({ title: 'Mine', is_mine: true, held: [`${ME}/a.webp`] }),
        style({ thread_id: OTHER, title: 'Theirs' }),
    ] });
    await expect(cardOf(page, 'Mine').locator('.style-card-note')).toHaveText(HELD);
    await expect(cardOf(page, 'Theirs').locator('.style-card-note')).toHaveText('');
});

for (const mine of [true, false]) {
    test(`a post in Style ${mine ? 'tells its author the pictures wait' : 'asks a stranger for no picture that waits'}`, async ({ page }) => {
        const thread = { id: ID, title: 'Night Shift', tag: 'Style', source: 'site', author_id: mine ? ME : OTHER, author_name: 'Kai', discord_author_handle: null, status: 'visible', created_at: '2026-12-20T10:00:00Z' };
        const errors = await open(page, `/forum.html?post=${ID}`, { styles: [style({ held: [`${ME}/a.webp`] })], thread, session: SESSION });
        const panel = page.locator('.style-panel');
        await expect(panel.locator('.style-card-holds')).toHaveText('Classic look · Own colors');
        await expect(panel.locator('.style-card-note')).toHaveText(mine ? HELD : '');
        expect((await page.evaluate(() => window.__from)).includes('style_pictures_held')).toBe(mine);
        expect(errors).toEqual([]);
    });
}

test('Dusty comes with the site: it draws its own page and asks nothing of another website', async ({ page }) => {
    const outside = [];
    page.on('request', r => { const { host, protocol } = new URL(r.url()); if (/^http/.test(protocol) && !/^localhost|supabase\.co$|jsdelivr\.net$|umami\.is$/.test(host)) outside.push(r.url()); });
    await open(page, '/style-shop.html');
    await page.route('**/style/own/dusty.css', r => r.fulfill({ status: 503, contentType: 'text/css', body: 'p { color: red; }' }));
    await cardOf(page, 'Dusty').getByRole('button', { name: 'Try Dusty' }).click();
    await expect(cardOf(page, 'Dusty').locator('.style-card-note')).toContainText('Could not load');
    await expect(bar(page)).toHaveCount(0);
    await page.unroute('**/style/own/dusty.css');
    await cardOf(page, 'Dusty').getByRole('button', { name: 'Try Dusty' }).click();
    await expect(bar(page)).toBeVisible();

    await page.goto('/characters/Template/index.html', { waitUntil: 'networkidle' });
    const look = await page.evaluate(() => {
        const banner = getComputedStyle(document.querySelector('.site-layout'), '::before');
        return { tabs: getComputedStyle(document.querySelector('.btn-manga-slanted')).transform, rows: getComputedStyle(document.querySelector('.character-nav')).flexWrap, tall: parseFloat(banner.height), torn: banner.maskImage };
    });
    expect(look).toMatchObject({ tabs: 'none', rows: 'wrap' });
    expect(look.tall).toBeGreaterThan(100);
    expect(look.torn).toContain('data:image/svg+xml');
    expect(outside).toEqual([]);
});

test('a Forum post in Style offers its style, and its author can put the look on now in its place', async ({ page }) => {
    const thread = { id: ID, title: 'Night Shift', tag: 'Style', source: 'site', author_id: ME, author_name: 'Me', discord_author_handle: null, status: 'visible', created_at: '2026-12-20T10:00:00Z' };
    await open(page, `/forum.html?post=${ID}`, { styles: [style()], thread, session: SESSION, answers: { update_my_style: { data: 'live', error: null } } });
    const panel = page.locator('.style-panel');
    await expect(panel.locator('.style-card-holds')).toHaveText('Classic look · Own colors');
    await page.evaluate(() => window.siteSettings.set('theme', 'shadow'));
    await panel.getByRole('button', { name: 'UPDATE IT' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'UPDATE IT' }).click();
    await expect.poll(() => page.evaluate(() => window.__calls.filter(c => c.name === 'update_my_style').map(c => c.params))).toEqual([{ p_thread_id: ID, p_settings: { theme: 'shadow' }, p_css: '' }]);
    await panel.getByRole('button', { name: 'Try Night Shift' }).click();
    await expect(bar(page)).toContainText('You are trying Night Shift.');
    // The post keeps its category: the database refuses any other for it.
    await page.getByRole('button', { name: 'EDIT', exact: true }).click();
    await expect(page.locator('.forum-edit-form select option')).toHaveText(['Style']);
});

test('the Overseer reads a waiting stylesheet as text, and approves the version it read', async ({ page }) => {
    const css = 'p { color: teal; }</textarea><img src=x onerror="window.__xss=1">';
    const errors = await open(page, '/overseer.html', { styles: [style({ css, css_size: css.length, status: 'waiting' })], session: SESSION, role: 'reviewer', answers: { review_style: { data: 'Style approved.', error: null } } });
    await page.locator('[data-queue-tab="styles"]').click();
    const card = page.locator('#style-queue-container .report-card');
    await expect(card.locator('textarea')).toHaveValue(css);
    await expect(card.locator('a')).toHaveAttribute('href', `forum.html?post=${ID}`);
    await expect(page.locator('[data-queue-count="styles"]')).toHaveText('1');
    await card.getByRole('button', { name: 'APPROVE' }).click();
    await expect.poll(() => page.evaluate(() => window.__calls.filter(c => c.name === 'review_style').map(c => c.params)))
        .toEqual([{ p_thread_id: ID, p_approve: true, p_note: '', p_updated_at: '2026-12-20T10:00:00.123456+00:00' }]);
    expect(await page.evaluate(() => window.__xss)).toBeUndefined();
    expect(errors).toEqual([]);
});

test('the Overseer shows the pictures that wait, only the wiki\'s, and a live stylesheet is not read again', async ({ page }) => {
    await page.route(/\/storage\/v1\/object\/public\/discussion-media\//, r => r.fulfill({ status: 200, contentType: 'image/webp', body: Buffer.alloc(0) }));
    const held = [`${ME}/a.webp`, 'https://evil.example/x.png', `${ME}/b.jpg`];
    const errors = await open(page, '/overseer.html', { styles: [style({ held, css: 'p { color: teal; }', css_size: 18 })], session: SESSION, role: 'reviewer', answers: { review_style: { data: 'Style approved.', error: null } } });
    await page.locator('[data-queue-tab="styles"]').click();
    const card = page.locator('#style-queue-container .report-card');
    const shown = card.locator('.report-images img');
    await expect(shown).toHaveCount(2);
    await expect(shown.first()).toHaveAttribute('src', new RegExp(`/storage/v1/object/public/discussion-media/${ME}/a\\.webp$`));
    await expect(shown.nth(1)).toHaveAttribute('alt', 'Picture 2 of Night Shift');
    await expect(card.locator('textarea')).toHaveCount(0);
    await expect(card.locator('.report-time')).toHaveText('by Kai');
    await expect(page.locator('[data-queue-count="styles"]')).toHaveText('1');
    await card.getByRole('button', { name: 'APPROVE' }).click();
    await expect.poll(() => page.evaluate(() => window.__calls.filter(c => c.name === 'review_style').map(c => c.params.p_approve))).toEqual([true]);
    expect(errors).toEqual([]);
});

test('the Overseer shows the pictures that wait on User pages, each answered on its own', async ({ page }) => {
    await page.route(/\/storage\/v1\/object\/public\/discussion-media\//, r => r.fulfill({ status: 200, contentType: 'image/webp', body: Buffer.alloc(0) }));
    const KIWI = 'b46c0000-0000-4000-8000-000000000001';
    const pictures = [
        { user_id: KIWI, path: `${KIWI}/one.webp`, status: 'held', created_at: '2026-12-30T10:00:00Z' },
        { user_id: KIWI, path: `${KIWI}/two.jpg`, status: 'held', created_at: '2026-12-30T11:00:00Z' },
        { user_id: KIWI, path: `${KIWI}/passed.webp`, status: 'live', created_at: '2026-12-30T09:00:00Z' },
    ];
    const errors = await open(page, '/overseer.html', { pictures, session: SESSION, role: 'reviewer', answers: {
        get_public_profiles: { data: [{ user_id: KIWI, display_name: 'Kiwi', handle: 'kiwi' }], error: null },
        review_user_picture: { data: 'Refused.', error: null },
    } });
    await page.locator('[data-queue-tab="styles"]').click();
    const cards = page.locator('#style-queue-container .report-card');
    await expect(cards).toHaveCount(2);
    await expect(page.locator('#style-queue-container h4')).toHaveText('User page pictures');
    await expect(page.locator('[data-queue-count="styles"]')).toHaveText('2');
    const name = cards.first().locator('.report-page');
    await expect(name).toHaveText('Kiwi\'s User page');
    await expect(name).toHaveAttribute('href', '/u/kiwi');
    await expect(name).toHaveAttribute('translate', 'no');
    await expect(cards.first().locator('.report-images img')).toHaveAttribute('src', new RegExp(`/storage/v1/object/public/discussion-media/${KIWI}/one\\.webp$`));
    await expect(cards.nth(1).locator('.report-images img')).toHaveAttribute('src', new RegExp(`${KIWI}/two\\.jpg$`));

    await cards.nth(1).getByRole('button', { name: 'REFUSE' }).click();
    await page.locator('#admin-prompt-input').fill('Too blurry');
    await page.locator('#btn-admin-prompt-ok').click();
    await expect(page.locator('#admin-alert-msg')).toHaveText('Refused.');
    expect(await page.evaluate(() => window.__calls.filter(c => c.name === 'review_user_picture').map(c => c.params)))
        .toEqual([{ p_user_id: KIWI, p_path: `${KIWI}/two.jpg`, p_approve: false, p_note: 'Too blurry' }]);
    await page.locator('#btn-admin-alert-ok').click();
    await cards.first().getByRole('button', { name: 'APPROVE' }).click();
    await expect.poll(() => page.evaluate(() => window.__calls.filter(c => c.name === 'review_user_picture').map(c => [c.params.p_path.split('/')[1], c.params.p_approve])))
        .toEqual([['two.jpg', false], ['one.webp', true]]);
    expect(errors).toEqual([]);
});

// --- A look by link and by file ---

const pack = settings => Buffer.from(JSON.stringify({ settings })).toString('base64url');
const unpack = link => JSON.parse(Buffer.from(new URL(link).searchParams.get('style'), 'base64url').toString());
const note = page => page.locator('.style-shop-note');
async function choose(page, name, body) {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'OPEN A FILE' }).click()]);
    await chooser.setFiles({ name, mimeType: 'application/json', buffer: Buffer.from(typeof body === 'string' ? body : JSON.stringify(body)) });
}

test('COPY LINK copies the look that is on, and the link tries it on once, with the bar', async ({ page, context, browser }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const errors = await open(page, '/style-shop.html');
    await page.evaluate(() => {
        window.siteSettings.set('look', 'classic');
        window.siteSettings.set('theme', 'shadow');
        window.siteSettings.set('fontBody', 'serif');
        window.siteSettings.set('countVisits', false);
    });
    await page.getByRole('button', { name: 'COPY LINK' }).click();
    await expect(page.getByRole('button', { name: 'COPIED!' })).toBeVisible();
    const link = await page.evaluate(() => navigator.clipboard.readText());
    expect(new URL(link).pathname).toBe('/style-shop.html');
    expect(unpack(link), 'the look, and nothing that is not one').toEqual({ settings: { look: 'classic', theme: 'shadow', fontBody: 'serif' } });
    expect(errors).toEqual([]);

    // Somebody else opens it.
    const other = await browser.newContext();
    const them = await other.newPage();
    const theirs = await open(them, link);
    await expect(bar(them)).toContainText('You are trying a style.');
    expect((await drawn(them)).classic).toBe(true);
    expect(await kept(them)).toMatchObject({ look: 'classic', theme: 'shadow', fontBody: 'serif' });
    expect(new URL(them.url()).search, 'the address forgets the look').toBe('');
    await press(them, 'PUT MINE BACK');
    await expect(bar(them)).toHaveCount(0);
    expect((await drawn(them)).classic).toBe(false);
    await them.reload({ waitUntil: 'networkidle' });
    await expect(bar(them), 'a reload does not try it again').toHaveCount(0);
    expect(theirs).toEqual([]);
    await other.close();
});

test('a link brings only what a look may hold, and keeps the rest of the address', async ({ page }) => {
    await page.addInitScript(() => { if (!localStorage.getItem('dsl_site_settings')) localStorage.setItem('dsl_site_settings', JSON.stringify({ motionOff: true })); });
    const hostile = pack({ look: 'classic', motionOff: false, countVisits: false, ownCss: true, theme: '../evil', fontTitle: '<img src=x onerror="window.__xss=1">', nonsense: 'y' });
    const errors = await open(page, `/style-shop.html?style=${hostile}&from=discord`);
    await expect(bar(page)).toBeVisible();
    const now = await kept(page);
    expect(now).toMatchObject({ look: 'classic', motionOff: true, theme: '', fontTitle: '', css: null });
    expect(now.ownCss).toBeFalsy();
    expect(now.countVisits).toBeUndefined();
    expect(now).not.toHaveProperty('nonsense');
    expect(new URL(page.url()).search).toBe('?from=discord');
    expect(await page.evaluate(() => window.__xss)).toBeUndefined();
    expect(errors).toEqual([]);
});

test('a link that holds no look says so and changes nothing', async ({ page }) => {
    const errors = await open(page, '/style-shop.html?style=not*a*look');
    await expect(note(page)).toHaveText('This link holds no style the site can use.');
    await expect(bar(page)).toHaveCount(0);
    expect(await kept(page)).toEqual({ css: null });
    expect(new URL(page.url()).search).toBe('');
    expect(errors).toEqual([]);
});

test('a look with a stylesheet links the rest and says so, and a refused clipboard shows the link', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const errors = await open(page, '/style-shop.html');
    await page.evaluate(() => { localStorage.setItem('dsl_own_css', '.mine { color: red; }'); window.siteSettings.set('ownCss', true); });
    await page.getByRole('button', { name: 'COPY LINK' }).click();
    await expect(note(page)).toHaveText('A link cannot carry a stylesheet. Save a file instead.');

    await page.evaluate(() => window.siteSettings.set('theme', 'shadow'));
    await page.getByRole('button', { name: 'COPY LINK' }).click();
    await expect(note(page)).toHaveText('Your stylesheet is not in the link: save a file, or share your style here, for that.');
    expect(unpack(await page.evaluate(() => navigator.clipboard.readText()))).toEqual({ settings: { theme: 'shadow' } });

    await page.evaluate(() => { navigator.clipboard.writeText = () => Promise.reject(new Error('not allowed')); });
    await page.getByRole('button', { name: 'COPY LINK' }).click();
    const box = page.getByRole('dialog');
    await expect(box).toContainText('Copy this link:');
    expect(unpack(await box.locator('input').inputValue())).toEqual({ settings: { theme: 'shadow' } });
    expect(errors).toEqual([]);
});

test('SAVE A FILE saves the whole look, and OPEN A FILE tries it on', async ({ page, browser }) => {
    const errors = await open(page, '/style-shop.html');
    await page.evaluate(() => {
        window.siteSettings.set('look', 'classic');
        window.siteSettings.set('theme', 'shadow');
        localStorage.setItem('dsl_own_css', '.mine { color: teal; }');
        window.siteSettings.set('ownCss', true);
    });
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'SAVE A FILE' }).click()]);
    expect(download.suggestedFilename()).toBe('my-style.json');
    const saved = JSON.parse(fs.readFileSync(await download.path(), 'utf8'));
    expect(saved).toEqual({ dogslamloop: 'style', settings: { look: 'classic', theme: 'shadow' }, css: '.mine { color: teal; }' });
    expect(errors).toEqual([]);

    const other = await browser.newContext();
    const them = await other.newPage();
    const theirs = await open(them, '/style-shop.html');
    await choose(them, 'my-style.json', saved);
    await expect(bar(them)).toContainText('You are trying my-style.');
    expect((await drawn(them)).classic).toBe(true);
    expect(await kept(them)).toMatchObject({ look: 'classic', theme: 'shadow', css: '.mine { color: teal; }', ownCss: true });
    expect(theirs).toEqual([]);
    await other.close();
});

test('a file that is not a style or breaks a rule changes nothing, and one with outside pictures asks first', async ({ page }) => {
    const asked = [];
    await page.route(/example/, r => { asked.push(r.request().url()); return r.abort(); });
    const errors = await open(page, '/style-shop.html');
    await choose(page, 'notes.json', { hello: 1 });
    await expect(note(page)).toHaveText('notes.json is not a dogslamloop style.');
    await choose(page, 'huge.json', 'x'.repeat(1024 * 1024 + 1));
    await expect(note(page)).toHaveText('huge.json is too big to be a style.');
    await choose(page, 'broken.json', '{ not json');
    await expect(note(page)).toHaveText('broken.json is not a dogslamloop style.');
    await choose(page, 'bad.json', { dogslamloop: 'style', settings: { look: 'classic' }, css: '@import "https://evil.example/a.css"; p { color: red; }' });
    await expect(note(page)).toContainText('bad.json cannot be used:');
    await expect(bar(page)).toHaveCount(0);
    expect(await kept(page)).toEqual({ css: null });

    await choose(page, 'pictures.json', { dogslamloop: 'style', settings: {}, css: 'body { background: url(https://pictures.example/a.png); }' });
    const box = page.getByRole('dialog');
    await expect(box).toContainText('pictures.example');
    await box.getByRole('button', { name: 'CANCEL' }).click();
    await expect(bar(page)).toHaveCount(0);
    expect(await kept(page)).toEqual({ css: null });
    expect(asked).toEqual([]);
    expect(errors).toEqual([]);
});

test('Fan Folks comes with the site beside Dusty, each with its picture, and trying it on wears its file', async ({ page }) => {
    const errors = await open(page, '/style-shop.html', { styles: [] });
    await expect(page.locator('.style-card-name')).toHaveText(['Dusty', 'Fan Folks']);
    for (const [name, file] of [['Dusty', 'StyleDusty.webp'], ['Fan Folks', 'StyleFanFolks.webp']]) {
        const picture = cardOf(page, name).locator('.style-card-picture');
        await expect(picture).toHaveAttribute('src', `/medias/images/${file}`);
        await expect.poll(() => picture.evaluate(img => img.complete && img.naturalWidth), `${name}'s picture is drawn`).toBe(640);
    }
    await expect(cardOf(page, 'Fan Folks').locator('.style-card-words')).toHaveText('Mr. Kigtus certified larp <3.');
    await expect(cardOf(page, 'Fan Folks').locator('.style-card-holds')).toHaveText('Classic look · Stylesheet');
    await cardOf(page, 'Fan Folks').getByRole('button', { name: 'Try Fan Folks' }).click();
    await expect(bar(page)).toContainText('You are trying Fan Folks.');
    expect(await kept(page)).toMatchObject({ css: FAN_FOLKS, ownCss: true, look: 'classic', theme: '' });
    expect(errors).toEqual([]);
});

test('the shop asks for every live style, with no author, a page at a time', async ({ page }) => {
    // The profile page asks the same function for one person's (profile-page.spec.js).
    const many = Array.from({ length: 24 }, (_, i) => ({
        thread_id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, title: `Style ${i}`, author_name: 'Someone',
        is_mine: false, settings: { look: 'classic' }, css_size: 0, status: 'live', review_note: '', picture: null,
        replies: 0, updated_at: '2026-12-29T00:00:00Z', held: null,
    }));
    const errors = await open(page, '/style-shop.html', { styles: many });
    await expect(page.locator('.style-card')).toHaveCount(2 + 24);
    await page.getByRole('button', { name: 'LOAD MORE' }).click();
    await expect(page.locator('.style-card')).toHaveCount(2 + 48);
    const asked = await page.evaluate(() => window.__calls.filter(c => c.name === 'list_styles').map(c => c.params));
    expect(asked).toEqual([
        { p_status: 'live', p_limit: 24, p_offset: 0 },
        { p_status: 'live', p_limit: 24, p_offset: 24 },
    ]);
    expect(errors).toEqual([]);
});
