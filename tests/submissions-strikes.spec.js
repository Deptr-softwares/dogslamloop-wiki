// My Submissions tells a contributor their live strikes and the day the next one
// expires, under its heading, whether or not they have submissions (a strike can come
// from a post). Which strikes are live is live_strikes(), on the database; this file
// proves what the page draws from its answer.
const { test, expect } = require('@playwright/test');

const ME = 'u-me';
const strike = (over = {}) => ({
    id: 's1', user_id: ME, kind: 'post', target_id: 't1', given_for: 'a post on BOOMCAT', reason: 'Spam',
    given_by: 'u-mod', given_by_name: 'A Moderator', created_at: '2026-12-20T10:00:00Z',
    expires_at: '2027-01-19T10:00:00Z', taken_back_at: null, taken_back_by: null, ...over,
});

async function openSubmissions(page, { strikes = [], strikeError = null, signedIn = true } = {}) {
    await page.addInitScript(({ strikes, strikeError, signedIn, ME }) => {
        window.__rpcs = [];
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
                    const session = signedIn ? { user: { id: ME, email: 'me@site.test' }, access_token: 't' } : null;
                    client.auth.getSession = async () => ({ data: { session } });
                    client.auth.onAuthStateChange = () => ({ data: { subscription: { unsubscribe() {} } } });
                    client.rpc = async (name, args) => {
                        window.__rpcs.push({ name, args });
                        if (name === 'live_strikes') return strikeError ? { data: null, error: strikeError } : { data: strikes, error: null };
                        return { data: [], error: null };
                    };
                    const inert = new Proxy({}, { get(_t, prop) {
                        if (prop === 'then') return (resolve) => resolve({ data: [], error: null });
                        if (prop === 'single' || prop === 'maybeSingle') return async () => ({ data: null, error: null });
                        return () => inert;
                    } });
                    client.from = () => inert;
                    return client;
                };
            },
        });
    }, { strikes, strikeError, signedIn, ME });
    await page.goto('/submissions.html', { waitUntil: 'networkidle' });
}

test('the line says the live strikes and the day the soonest one expires, with no submissions at all', async ({ page }) => {
    await openSubmissions(page, { strikes: [strike(), strike({ id: 's2', expires_at: '2027-01-25T10:00:00Z' })] });
    await expect(page.locator('#submissions-list')).toContainText("You haven't submitted any edits yet.");
    const next = await page.evaluate(() => new Date('2027-01-19T10:00:00Z').toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }));
    await expect(page.locator('#submissions-strikes')).toBeVisible();
    await expect(page.locator('#submissions-strikes')).toHaveText(`Strikes: 2 of 3. The next one expires on ${next}.`);
    expect(await page.evaluate(() => window.__rpcs.filter(c => c.name === 'live_strikes').map(c => c.args))).toEqual([{ p_user_ids: [ME] }]);
});

test('no live strikes, a read that fails, or nobody signed in: no line', async ({ page }) => {
    for (const opts of [{ strikes: [] }, { strikeError: { message: 'boom' } }, { signedIn: false }]) {
        const tab = await page.context().newPage();
        const errors = [];
        tab.on('pageerror', e => errors.push(e.message));
        await openSubmissions(tab, opts);
        await expect(tab.locator('#submissions-list')).not.toContainText('Loading');
        await expect(tab.locator('#submissions-strikes'), JSON.stringify(opts)).toBeHidden();
        expect(errors, JSON.stringify(opts)).toEqual([]);
        await tab.close();
    }
});
