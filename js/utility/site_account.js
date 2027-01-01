/**
 * Accounts: signing in and registering, the site's alert box, public profile
 * lookups, role badges, and the openers for the profile, a public profile and the
 * inbox, whose boxes are js/utility/account_boxes.js, loaded the first time one opens. Loads last of the four parts, so its session check runs
 * after site_utils.js's.
 * @since v0.3, as part of site_utils.js
 * @touches Supabase Auth (sign-in, registering, the session's display name),
 *   get_public_profiles, check_my_badges (once a day, localStorage
 *   dsl_badges_checked_<account id>), js/utility/account_boxes.js and
 *   js/utility/user_badges.js (loaded by loadSiteFile)
 * @see docs/shared-code.md
 */

// What Supabase Auth says, in the site's words, for the cases a person can fix. Anything
// else keeps the server's own words, so nothing is hidden.
const AUTH_ERRORS = [
    [/invalid login credentials/i, () => "That email and password don't match an account."],
    [/email not confirmed/i, () => 'Confirm your email first: the link is in your inbox.'],
    [/already (been )?registered/i, () => 'An account with that email already exists. Sign in instead.'],
    [/password should be at least (\d+)/i, m => `The password needs at least ${m[1]} characters.`],
    [/unable to validate email|invalid format|email address .*invalid/i, () => "That email address doesn't look right."],
    [/rate limit|too many requests|for security purposes/i, () => 'Too many tries. Wait a minute, then try again.'],
];

/**
 * A sign-in or sign-up error as the reader is told it.
 * @since v1.3
 * @watch matched on Supabase Auth's English messages: a new wording there falls
 *   through to "Something went wrong" with the server's words
 */
window.authErrorText = function (error) {
    const message = (error && error.message) || '';
    for (const [pattern, words] of AUTH_ERRORS) {
        const m = message.match(pattern);
        if (m) return words(m);
    }
    return `Something went wrong: ${message || 'no reason given'}.`;
};

window.injectAuthModal = function() {
    if (document.getElementById('auth-modal-overlay')) return;

    const authModalHTML = `
    <dialog id="auth-modal-overlay" class="site-dialog" aria-labelledby="auth-modal-title">
            <div class="dialog-header">
                <h3 id="auth-modal-title">SIGN IN</h3>
                <span id="auth-status-indicator" class="status-dot offline"></span>
            </div>

            <div class="sub-tabs auth-tabs" role="tablist" aria-label="Sign in or create an account" style="margin-bottom: 1.5rem; padding: 1rem 1.5rem 0;">
                <button type="button" id="auth-tab-login" class="sub-tab is-active">SIGN IN</button>
                <button type="button" id="auth-tab-register" class="sub-tab">CREATE ACCOUNT</button>
            </div>

            <div class="dialog-body" style="padding-top: 0;">
                <!-- v1.0 Part 3 (owner, 2026-10-08). Terms linked only from a
                     footer are often held to bind nobody; courts look for a
                     notice where the person signs in. Above every button, so it
                     covers both tabs and all three providers. New tab, so the
                     modal is still open when they come back. -->
                <p class="auth-terms-notice" id="auth-terms-notice">
                    By signing in or creating an account, you agree to the
                    <a href="${getRootPath()}terms.html" target="_blank" rel="noopener">Terms of Service</a>
                    and the
                    <a href="${getRootPath()}privacy-policy.html" target="_blank" rel="noopener">Privacy Policy</a>,
                    and confirm you are 13 or older.
                </p>
                <div style="display: flex; flex-direction: column; gap: 0.75rem; margin-bottom: 1.5rem; border-bottom: 2px dashed var(--border-color); padding-bottom: 1.5rem;">
                    <button class="btn-sys btn-sys-regular" style="width: 100%; display: flex; gap: 0.75rem;" onclick="window.triggerOAuth('discord')">
                        <span style="display: flex; align-items: center;"><svg width="18" height="18" viewBox="0 0 127.14 96.36" fill="currentColor"><path d="M107.7,8.07A105.15,105.15,0,0,0,81.47,0a72.06,72.06,0,0,0-3.36,6.83A97.68,97.68,0,0,0,49,6.83,72.37,72.37,0,0,0,45.64,0,105.89,105.89,0,0,0,19.39,8.09C2.79,32.65-1.71,56.6.54,80.21h0A105.73,105.73,0,0,0,32.71,96.36,77.7,77.7,0,0,0,39.6,85.25a68.42,68.42,0,0,1-10.85-5.18c.91-.66,1.8-1.34,2.66-2a75.57,75.57,0,0,0,64.32,0c.87.71,1.76,1.39,2.66,2a68.68,68.68,0,0,1-10.87,5.19,77,77,0,0,0,6.89,11.1,105.25,105.25,0,0,0,32.19-16.14c2.64-27.38-4.51-51.11-19.32-72.15ZM42.68,65.33C38,65.33,34.2,61.13,34.2,56s3.76-9.33,8.48-9.33,8.55,4.19,8.48,9.33c0,5.14-3.79,9.33-8.48,9.33Zm41.72,0c-4.73,0-8.52-4.2-8.52-9.33s3.75-9.33,8.52-9.33,8.55,4.19,8.48,9.33c0,5.14-3.79,9.33-8.48,9.33Z"/></svg></span> SIGN IN WITH DISCORD
                    </button>
                    <button class="btn-sys btn-sys-regular" style="width: 100%; display: flex; gap: 0.75rem;" onclick="window.triggerOAuth('github')">
                        <span style="display: flex; align-items: center;"><svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M12 0c-6.626 0-12 5.373-12 12 0 5.302 3.438 9.8 8.207 11.387.599.111.793-.261.793-.577v-2.234c-3.338.726-4.033-1.416-4.033-1.416-.546-1.387-1.333-1.756-1.333-1.756-1.089-.745.083-.729.083-.729 1.205.084 1.839 1.237 1.839 1.237 1.07 1.834 2.807 1.304 3.492.997.107-.775.418-1.305.762-1.604-2.665-.305-5.467-1.334-5.467-5.931 0-1.311.469-2.381 1.236-3.221-.124-.303-.535-1.524.117-3.176 0 0 1.008-.322 3.301 1.23.957-.266 1.983-.399 3.003-.404 1.02.005 2.047.138 3.006.404 2.291-1.552 3.297-1.23 3.297-1.23.653 1.653.242 2.874.118 3.176.77.84 1.235 1.911 1.235 3.221 0 4.609-2.807 5.624-5.479 5.921.43.372.823 1.102.823 2.222v3.293c0 .319.192.694.801.576 4.765-1.589 8.199-6.086 8.199-11.386 0-6.627-5.373-12-12-12z"/></svg></span> SIGN IN WITH GITHUB
                    </button>
                    <button class="btn-sys btn-sys-regular" style="width: 100%; display: flex; gap: 0.75rem;" onclick="window.triggerOAuth('google')">
                        <span style="display: flex; align-items: center;"><svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M12.48 10.92v3.28h7.84c-.24 1.84-.853 3.187-1.787 4.133-1.147 1.147-2.933 2.4-6.053 2.4-4.827 0-8.6-3.893-8.6-8.72s3.773-8.72 8.6-8.72c2.6 0 4.507 1.027 5.907 2.347l2.307-2.307C18.747 1.44 16.133 0 12.48 0 5.867 0 .307 5.387.307 12s5.56 12 12.173 12c3.573 0 6.267-1.173 8.373-3.36 2.16-2.16 2.84-5.213 2.84-7.667 0-.76-.053-1.467-.173-2.053H12.48z"/></svg></span> SIGN IN WITH GOOGLE
                    </button>
                </div>

                <!-- SIGN IN: each field with a label that stays while you type. -->
                <div id="auth-view-login" class="auth-view">
                    <p class="auth-or">Or with your email</p>
                    <div class="profile-field">
                        <label for="auth-email-login">Email</label>
                        <input type="email" id="auth-email-login" class="editor-input" autocomplete="email">
                    </div>
                    <div class="profile-field">
                        <label for="auth-password-login">Password</label>
                        <input type="password" id="auth-password-login" class="editor-input" autocomplete="current-password">
                    </div>
                    <button id="btn-auth-action-login" class="btn-sys btn-sys-blue" style="width: 100%;">SIGN IN</button>
                </div>

                <!-- CREATE ACCOUNT -->
                <div id="auth-view-register" class="auth-view hidden">
                    <p class="auth-or">Or with your email</p>
                    <div class="profile-field">
                        <label for="auth-name-register">Display name</label>
                        <input type="text" id="auth-name-register" class="editor-input" maxlength="32" autocomplete="nickname" aria-describedby="auth-name-hint">
                        <p class="profile-hint" id="auth-name-hint">Shown to everyone, beside what you post.</p>
                    </div>
                    <div class="profile-field">
                        <label for="auth-email-register">Email</label>
                        <input type="email" id="auth-email-register" class="editor-input" autocomplete="email">
                    </div>
                    <div class="profile-field">
                        <label for="auth-password-register">Password</label>
                        <input type="password" id="auth-password-register" class="editor-input" autocomplete="new-password" aria-describedby="auth-password-hint">
                        <p class="profile-hint" id="auth-password-hint">At least 6 characters.</p>
                    </div>
                    <button id="btn-auth-action-register" class="btn-sys btn-sys-green" style="width: 100%;">CREATE ACCOUNT</button>
                </div>

                <p id="auth-feedback-message" class="profile-feedback auth-feedback hidden" role="status"></p>
            </div>
            <div class="dialog-footer">
                <button type="button" class="btn-sys btn-sys-regular" style="width: 100%;" data-dialog-close>CANCEL</button>
            </div>
    </dialog>`;

    const alertModalHTML = `
    <dialog id="alert-modal-overlay" class="site-dialog tone-green" aria-labelledby="alert-modal-title">
        <div class="dialog-header">
            <h3 id="alert-modal-title">SYSTEM MESSAGE</h3>
            <span class="status-dot online"></span>
        </div>
        <div class="dialog-body dialog-question">
            <p id="alert-modal-msg" class="dialog-text"></p>
            <div class="dialog-actions">
                <button type="button" id="btn-alert-close" class="btn-sys btn-sys-green">ACKNOWLEDGE</button>
            </div>
        </div>
    </dialog>`;

    const div = document.createElement('div');
    div.innerHTML = authModalHTML + alertModalHTML;
    while(div.firstChild) document.body.appendChild(div.firstChild);

    const tabLogin = document.getElementById('auth-tab-login');
    const tabRegister = document.getElementById('auth-tab-register');
    const viewLogin = document.getElementById('auth-view-login');
    const viewRegister = document.getElementById('auth-view-register');
    const feedbackMsg = document.getElementById('auth-feedback-message');
    // One line under the form, in Edit Profile's look: red for a problem, green when done.
    const say = (message, ok = false) => {
        feedbackMsg.textContent = message;
        feedbackMsg.classList.remove('hidden');
        feedbackMsg.classList.toggle('profile-feedback-bad', !ok);
        feedbackMsg.classList.toggle('profile-feedback-ok', ok);
    };

    tabLogin.onclick = () => {
        tabLogin.classList.add('is-active');
        tabRegister.classList.remove('is-active');
        viewLogin.classList.remove('hidden'); viewRegister.classList.add('hidden');
        feedbackMsg.classList.add('hidden');
    };

    tabRegister.onclick = () => {
        tabRegister.classList.add('is-active');
        tabLogin.classList.remove('is-active');
        viewRegister.classList.remove('hidden'); viewLogin.classList.add('hidden');
        feedbackMsg.classList.add('hidden');
    };

    document.getElementById('btn-auth-action-login').addEventListener('click', async (e) => {
        const email = document.getElementById('auth-email-login').value;
        const password = document.getElementById('auth-password-login').value;
        const btn = e.target;
        
        if (!email || !password) {
            say('Enter your email and your password.'); return;
        }
        
        btn.textContent = "SIGNING IN..."; btn.disabled = true;
        const { error } = await window.supabaseClient.auth.signInWithPassword({ email, password });
        btn.disabled = false; btn.textContent = "SIGN IN";

        if (error) {
            say(window.authErrorText(error));
        } else {
            document.getElementById('auth-modal-overlay').close();
            document.getElementById('auth-password-login').value = ''; 
            window.checkActiveSession(); 
            window.showToast("You are signed in.");
        }
    });

    document.getElementById('btn-auth-action-register').addEventListener('click', async (e) => {
        const name = document.getElementById('auth-name-register').value.trim();
        const email = document.getElementById('auth-email-register').value.trim();
        const password = document.getElementById('auth-password-register').value;
        const btn = e.target;
        
        if (!name || !email || !password) {
            say('Fill in all three: a display name, your email and a password.'); return;
        }

        // maxlength stops typing past the cap; this catches a paste, and says
        // so rather than silently truncating somebody's name.
        if (name.length > window.DISPLAY_NAME_MAX) {
            say(`Display names are limited to ${window.DISPLAY_NAME_MAX} characters.`); return;
        }
        
        btn.textContent = "CREATING..."; btn.disabled = true;
        const { data, error } = await window.supabaseClient.auth.signUp({
            email, password, options: { data: { display_name: name, full_name: name } }
        });
        btn.disabled = false; btn.textContent = "CREATE ACCOUNT";

        if (error) {
            say(window.authErrorText(error));
        } else {
            say(data.session
                ? 'Your account is created, and you are signed in.'
                : 'Your account is created. Open the link in your email to confirm it, then sign in.', true);
            document.getElementById('auth-password-register').value = '';
            
            // Signed straight in when the project does not require email verification.
            if (data.session) {
                setTimeout(() => {
                    document.getElementById('auth-modal-overlay').close();
                    window.checkActiveSession();
                }, 2000);
            }
        }
    });

};

window.currentGlobalUsername = "Anonymous";
/** The name to show for a session: display name, OAuth name, Discord name, then the email's prefix. */

window.getDisplayName = function(session) {
    if (!session || !session.user) return "Anonymous";
    
    const meta = session.user.user_metadata || {};
    
    return meta.display_name || meta.full_name || meta.custom_claims?.global_name || meta.user_name || session.user.email.split('@')[0];
};


/**
 * The address of the profile page of the person with this username.
 * @since v1.5
 */
window.profilePageUrl = handle => `/u/${encodeURIComponent(handle)}`;

// Somebody else's profile, cached for the page load: a thread asks for the same
// authors twice, and nobody's standing changes while a thread is read.
window.__publicProfileCache = window.__publicProfileCache || new Map();

/**
 * Public profiles for many people in one request, one per thread rather than one
 * per post.
 * @since v0.17
 */
window.fetchPublicProfiles = async function (userIds) {
    const wanted = [...new Set((userIds || []).filter(Boolean))];
    const missing = wanted.filter(id => !window.__publicProfileCache.has(id));

    if (missing.length && window.supabaseClient) {
        try {
            const { data, error } = await window.supabaseClient
                .rpc('get_public_profiles', { target_user_ids: missing });
            if (!error && Array.isArray(data)) {
                data.forEach(row => window.__publicProfileCache.set(row.user_id, row));
            }
            // Misses are cached too: a deleted account would otherwise be asked for again on
            // every render.
            missing.forEach(id => {
                if (!window.__publicProfileCache.has(id)) window.__publicProfileCache.set(id, null);
            });
        } catch (e) {
            // The thread draws without flairs rather than not at all, on a database without
            // this RPC.
        }
    }

    const out = new Map();
    wanted.forEach(id => out.set(id, window.__publicProfileCache.get(id) || null));
    return out;
};

// The profile, a public profile and the inbox are js/utility/account_boxes.js,
// loaded the first time one opens. A failure says so rather than doing nothing.
function withAccountBoxes(open) {
    const files = ['js/utility/account_boxes.js', 'js/utility/user_badges.js'];
    return Promise.all(files.map(window.loadSiteFile)).then(open, error => {
        console.error('[Account] Could not load the account boxes:', error);
        window.showSystemAlert('Could not open that. Try refreshing.');
    });
}

/** Opens another reader's public profile. */
window.openPublicProfile = function (userId) {
    return withAccountBoxes(() => window.showPublicProfile(userId));
};

window.openAuthModal = async function() {
    if (!window.supabaseClient) return;
    
    window.injectAuthModal(); 

    const { data: { session } } = await window.supabaseClient.auth.getSession();
    
    if (session) return withAccountBoxes(() => window.showProfileBox(session));

    window.openDialog(document.getElementById('auth-modal-overlay'));
};

window.triggerOAuth = async function(providerName) {
    if (!window.supabaseClient) return;
    const { error } = await window.supabaseClient.auth.signInWithOAuth({
        provider: providerName,
        options: { redirectTo: window.location.origin + window.location.pathname + window.location.search }
    });
    if (error) { console.error("OAuth Error:", error.message); window.showSystemAlert("Failed to connect to " + providerName); }
};

// Once a day for whoever is signed in, the database counts their badges again: a year
// on the site is earned at no moment, and this catches any a moment missed. Not
// awaited, and a failure only says so in the console: the page never waits on it.
function checkMyBadges(userId) {
    const key = `dsl_badges_checked_${userId}`;
    const today = new Date().toISOString().slice(0, 10);
    try {
        if (localStorage.getItem(key) === today) return;
    } catch (e) {
        return; // storage blocked: asking on every page would be a request each time
    }
    window.supabaseClient.rpc('check_my_badges').then(({ error }) => {
        if (error) {
            console.warn('[Badges] Could not count your badges:', error.message);
            return;
        }
        try { localStorage.setItem(key, today); } catch (e) { /* blocked: asked again next page */ }
    });
}

// The badges found on the site, hidden and visiting: found in the browser and claimed
// through claim_badge(). Which pages someone opened stays in the browser; only the
// badge reaches the account.
const FOUND_KEY = 'dsl_found_badges';
const VISITED_KEY = 'dsl_pages_visited';
const readList = (key) => {
    try {
        const list = JSON.parse(localStorage.getItem(key) || '[]');
        return Array.isArray(list) ? list : [];
    } catch (e) {
        return [];
    }
};
const keepList = (key, list) => {
    try { localStorage.setItem(key, JSON.stringify(list)); } catch (e) { /* storage blocked: found again the next time */ }
};

async function claimFound(userId, ids) {
    const doneKey = `dsl_badges_claimed_${userId}`;
    for (const id of ids) {
        if (readList(doneKey).includes(id)) continue;
        const { data, error } = await window.supabaseClient.rpc('claim_badge', { badge_id: id });
        // 42501 is an answer too (a Viewer earns none), so it is not asked again.
        if (error && error.code !== '42501') {
            console.warn('[Badges] Could not claim a badge:', error.message);
            continue;
        }
        keepList(doneKey, [...readList(doneKey), id]);
        if (data) window.showToast(`Badge earned: ${data}`);
    }
}

/**
 * A badge found by doing something on the site. Claimed at once when signed in;
 * signed out, it waits in the browser and is claimed at the next sign-in.
 * @since v1.5
 * @touches claim_badge, localStorage dsl_found_badges and dsl_badges_claimed_<account id>
 */
window.earnBadge = async function (id) {
    if (!window.supabaseClient) return;
    const { data: { session } } = await window.supabaseClient.auth.getSession();
    if (session) return claimFound(session.user.id, [id]);
    const waiting = readList(FOUND_KEY);
    if (!waiting.includes(id)) keepList(FOUND_KEY, [...waiting, id]);
};

function claimWaiting(userId) {
    const waiting = readList(FOUND_KEY);
    if (!waiting.length) return;
    claimFound(userId, waiting).then(() => {
        const done = readList(`dsl_badges_claimed_${userId}`);
        keepList(FOUND_KEY, readList(FOUND_KEY).filter(id => !done.includes(id)));
    });
}

/**
 * How many of the sidebar's pages, and of its characters, this browser has opened,
 * against the sidebar as it is now.
 * @since v1.5
 * @touches localStorage dsl_pages_visited, data/navigation.json
 */
window.visitCounts = async function () {
    const visited = new Set(readList(VISITED_KEY));
    const nav = await window.fetchNavigationData() || {};
    const ids = list => (list || []).map(entry => entry && entry.cms_config && entry.cms_config.pageId).filter(Boolean);
    const all = ids(Object.values(nav).flat());
    const characters = ids(nav.Characters);
    const seen = list => list.filter(id => visited.has(id)).length;
    return { visited_pages: seen(all), sidebar_pages: all.length, visited_characters: seen(characters), sidebar_characters: characters.length };
};

async function noteVisit(pageId) {
    const visited = readList(VISITED_KEY);
    if (!visited.includes(pageId)) keepList(VISITED_KEY, [...visited, pageId]);
    const counts = await window.visitCounts();
    if (counts.sidebar_characters && counts.visited_characters >= counts.sidebar_characters) window.earnBadge('full-roster');
    if (counts.sidebar_pages && counts.visited_pages >= counts.sidebar_pages) window.earnBadge('tourist');
}

/** Spooky Season: the Halloween look, the Shadow theme with the orange accent. */
window.noteLook = function () {
    const settings = window.siteSettings;
    if (settings && settings.get('theme') === 'shadow' && settings.get('accent') === 'orange') window.earnBadge('spooky-season');
};

// What a page marks: a click on data-found-badge, and the Konami Code where an element
// carries data-konami (the Main Dashboard's).
document.addEventListener('click', (e) => {
    const found = e.target.closest && e.target.closest('[data-found-badge]');
    if (found) window.earnBadge(found.dataset.foundBadge);
});
const KONAMI = ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'b', 'a'];
let konamiTyped = [];
document.addEventListener('keydown', (e) => {
    if (!document.querySelector('[data-konami]')) return;
    konamiTyped = [...konamiTyped, e.key.length === 1 ? e.key.toLowerCase() : e.key].slice(-KONAMI.length);
    if (konamiTyped.join() === KONAMI.join()) window.earnBadge('konami-code');
});

window.checkActiveSession = async () => {
    if (!window.supabaseClient) return;

    const { data: { session } } = await window.supabaseClient.auth.getSession();
    
    if (session) {
        window.currentGlobalUsername = window.getDisplayName(session);
        checkMyBadges(session.user.id);
        claimWaiting(session.user.id);
    } else {
        window.currentGlobalUsername = "Anonymous";
    }

    if (typeof window.initAuthDock === 'function') {
        await window.initAuthDock();
    }
};

document.addEventListener('DOMContentLoaded', async () => {
    await window.checkActiveSession();
    window.noteLook();
    if (window.PAGE_ROUTE && window.PAGE_ROUTE.pageId) {
        noteVisit(window.PAGE_ROUTE.pageId).catch(e => console.warn('[Badges] Could not count this visit:', e));
    }
});

/**
 * Opens the inbox, fetched fresh each time, so it is never a snapshot from page load.
 * The dock's unread dot is its own count (initAuthDock).
 */
window.openNotificationModal = function () {
    return withAccountBoxes(() => window.showInbox());
};


// Display names are capped at 32 characters. Client-side only: the name lives in
// auth metadata, where a CHECK is impossible, and a trigger on auth.users that
// raises would take signup down. The bio and flair caps are database constraints.
window.DISPLAY_NAME_MAX = 32;

/**
 * The role badges, one table for the dock and the profile. Keyed by role name, not
 * rank: an icon is an identity, and roleMeets would give the owner the admin's
 * shield.
 * @since v0.17
 */
window.ROLE_BADGES = {
    owner: { label: 'Owner', color: 'purple', icon: 'role-owner' },
    admin: { label: 'Admin', color: 'red', icon: 'role-admin' },
    reviewer: { label: 'Reviewer', color: 'blue', icon: 'role-reviewer' },
    trusted_editor: { label: 'Trusted Editor', color: 'yellow', icon: 'role-trusted-editor' },
    // Signed in with no role, and also a viewer: a soft ban with a badge of its own would
    // publish a moderation decision on the person's profile. get_public_profile() nulls
    // the standing for the same reason.
    member: { label: 'Member', color: 'green', icon: 'role--member' },
    guest: { label: 'Guest', color: 'regular', icon: 'role--guest' },
};

/** The badge for a role name; anything unknown gets the signed-in badge, never a senior one. */
window.roleBadge = function (roleName) {
    const key = String(roleName || '').trim().toLowerCase();
    return window.ROLE_BADGES[key] || window.ROLE_BADGES.member;
};

/** A role's icon, for whoever draws a badge (the dock, the profile). */
window.roleIconHTML = function (roleName, className) {
    return window.uiIconHTML(window.roleBadge(roleName).icon, { className });
};
