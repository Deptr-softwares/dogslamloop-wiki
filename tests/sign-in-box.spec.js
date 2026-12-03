// The sign-in box (C-5b, the owner's pick "A. Above, plain words"): every field has a
// label that stays while you type (WCAG 3.3.2; the placeholder that stood in for one
// went as soon as a letter was typed), the box says Sign in and Create account rather
// than SYSTEM ACCESS, LOGIN and AUTHENTICATE, and an error says what to do in the
// site's words rather than the server's ("Error: Invalid login credentials").
const { test, expect } = require('@playwright/test');

async function openSignIn(page) {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    // The real dock button, signed out.
    const dock = page.locator('#dock-btn-auth');
    await expect(dock).toContainText('Sign in');
    await dock.click();
    await expect(page.locator('#auth-modal-overlay')).toBeVisible();
    return errors;
}

// A label is above its field, and still there once something is typed.
async function labelledAbove(view, label, value) {
    const field = view.getByLabel(label, { exact: true });
    await expect(field).toBeVisible();
    await field.fill(value);
    const tag = view.locator('label', { hasText: new RegExp(`^${label}$`, 'i') });
    await expect(tag).toBeVisible();
    const [l, f] = [await tag.boundingBox(), await field.boundingBox()];
    expect(l.y + l.height, `${label}: its label sits above it`).toBeLessThanOrEqual(f.y + 1);
}

test('each field in both tabs has a label above it that stays while you type', async ({ page }) => {
    const errors = await openSignIn(page);
    const signIn = page.locator('#auth-view-login');
    await labelledAbove(signIn, 'Email', 'reader@site.test');
    await labelledAbove(signIn, 'Password', 'hunter22');

    await page.locator('#auth-tab-register').click();
    const create = page.locator('#auth-view-register');
    await labelledAbove(create, 'Display name', 'A Reader');
    await labelledAbove(create, 'Email', 'reader@site.test');
    await labelledAbove(create, 'Password', 'hunter22');
    await expect(create.getByLabel('Display name', { exact: true })).toHaveAccessibleDescription(/Shown to everyone/);
    await expect(create.getByLabel('Password', { exact: true })).toHaveAccessibleDescription('At least 6 characters.');
    expect(errors).toEqual([]);
});

test('the box says Sign in and Create account, not the old code words', async ({ page }) => {
    await openSignIn(page);
    const box = page.locator('#auth-modal-overlay');
    await expect(box.locator('#auth-modal-title')).toHaveText('SIGN IN');
    await expect(page.locator('#auth-tab-login')).toHaveText('SIGN IN');
    await expect(page.locator('#auth-tab-register')).toHaveText('CREATE ACCOUNT');
    await expect(page.locator('#btn-auth-action-login')).toHaveText('SIGN IN');
    await expect(page.locator('#btn-auth-action-register')).toHaveText('CREATE ACCOUNT');
    await expect(box.getByRole('button', { name: /^SIGN IN WITH DISCORD$/ })).toBeVisible();
    await expect(box).not.toContainText(/SYSTEM ACCESS|AUTHENTICATE|MANUAL LOGIN|\bLOGIN\b|REGISTER/);
});

// The server's message for each case, and what the reader reads instead.
const SERVER_SAYS = [
    ['Invalid login credentials', "That email and password don't match an account."],
    ['Email not confirmed', 'Confirm your email first: the link is in your inbox.'],
    ['For security purposes, you can only request this after 42 seconds.', 'Too many tries. Wait a minute, then try again.'],
    ['Database error saving new user', 'Something went wrong: Database error saving new user.'],
];

for (const [server, reader] of SERVER_SAYS) {
    test(`signing in, the server's "${server}" reads "${reader}"`, async ({ page }) => {
        const errors = await openSignIn(page);
        await page.evaluate(message => {
            window.supabaseClient.auth.signInWithPassword = async () => ({ data: null, error: { message } });
        }, server);
        await page.locator('#auth-view-login').getByLabel('Email', { exact: true }).fill('reader@site.test');
        await page.locator('#auth-view-login').getByLabel('Password', { exact: true }).fill('wrong');
        await page.locator('#btn-auth-action-login').click();

        const said = page.locator('#auth-feedback-message');
        await expect(said).toHaveText(reader);
        await expect(said).toHaveClass(/profile-feedback-bad/);
        // In the red text shade, which a light theme darkens: not a colour of its own.
        const [drawn, red] = await said.evaluate(el => {
            const probe = document.createElement('span');
            probe.style.color = 'var(--red-text)';
            el.after(probe);
            const out = [getComputedStyle(el).color, getComputedStyle(probe).color];
            probe.remove();
            return out;
        });
        expect(drawn).toBe(red);
        await expect(page.locator('#btn-auth-action-login')).toHaveText('SIGN IN');
        expect(errors).toEqual([]);
    });
}

test('creating an account: a short password and a taken email read in the site\'s words, and done says so in green', async ({ page }) => {
    const errors = await openSignIn(page);
    await page.locator('#auth-tab-register').click();
    const view = page.locator('#auth-view-register');
    await view.getByLabel('Display name', { exact: true }).fill('A Reader');
    await view.getByLabel('Email', { exact: true }).fill('reader@site.test');
    await view.getByLabel('Password', { exact: true }).fill('abc');
    const said = page.locator('#auth-feedback-message');

    for (const [message, reader] of [
        ['Password should be at least 8 characters.', 'The password needs at least 8 characters.'],
        ['User already registered', 'An account with that email already exists. Sign in instead.'],
    ]) {
        await page.evaluate(m => { window.supabaseClient.auth.signUp = async () => ({ data: {}, error: { message: m } }); }, message);
        await page.locator('#btn-auth-action-register').click();
        await expect(said).toHaveText(reader);
        await expect(said).toHaveClass(/profile-feedback-bad/);
    }

    await page.evaluate(() => { window.supabaseClient.auth.signUp = async () => ({ data: { session: null }, error: null }); });
    await page.locator('#btn-auth-action-register').click();
    await expect(said).toHaveText('Your account is created. Open the link in your email to confirm it, then sign in.');
    await expect(said).toHaveClass(/profile-feedback-ok/);
    await expect(said).not.toHaveClass(/profile-feedback-bad/);
    await expect(page.locator('#btn-auth-action-register')).toHaveText('CREATE ACCOUNT');
    expect(errors).toEqual([]);
});

test('an empty form says what to fill in', async ({ page }) => {
    await openSignIn(page);
    await page.locator('#btn-auth-action-login').click();
    await expect(page.locator('#auth-feedback-message')).toHaveText('Enter your email and your password.');
    await page.locator('#auth-tab-register').click();
    await page.locator('#btn-auth-action-register').click();
    await expect(page.locator('#auth-feedback-message')).toHaveText('Fill in all three: a display name, your email and a password.');
});
