/**
 * The account boxes a reader opens: their own profile (name, bio, flair, password,
 * signing out), another reader's public profile, and the inbox. Loaded the first time
 * one opens, by openAuthModal, openPublicProfile and openNotificationModal in
 * site_account.js, which stay on every page. A person is drawn by personCard and
 * fillPerson, which the profile page (profile-page.js) draws them with too, and a
 * Profile Block on a User page by fillProfileBlock (page_render.js loads this for it).
 * @since v0.4, as part of site_utils.js, changed v1.4
 * @touches Supabase Auth (the name, the password, signing out), user_profiles (bio,
 *   flair, badges), my_handle and set_my_handle (the handle), user_roles,
 *   user_notifications, pending_revisions (how many of theirs are approved),
 *   get_public_profiles, get_user_expert_pages, user_page_edit_count, the badges
 *   (user_badges.js), role badges (site_account.js), and badges.html, which the badges
 *   link to
 * @watch a public profile shows another person's words: every field goes in as text
 * @see docs/shared-code.md
 */

/** Adds the profile and public profile boxes to the page, once. */
window.injectAccountBoxes = function () {
    if (document.getElementById('profile-modal-overlay')) return;
    window.injectAuthModal();

    const profileModalHTML = `
    <dialog id="profile-modal-overlay" class="site-dialog dialog-lg tone-purple" aria-labelledby="profile-modal-title">
            <div class="dialog-header">
                <h3 id="profile-modal-title">SYSTEM PROFILE</h3>
                <span class="status-dot online"></span>
            </div>
            <div class="dialog-body">
                <div class="profile-identity">
                    <span id="profile-standing-icon" class="profile-standing-icon"></span>
                    <div class="profile-identity-text">
                        <strong id="profile-current-name"></strong>
                        <span id="profile-standing-label" class="profile-standing-label"></span>
                    </div>
                </div>

                <div class="profile-field">
                    <label for="profile-new-name">DISPLAY NAME</label>
                    <input type="text" id="profile-new-name" class="editor-input" maxlength="32" placeholder="Enter custom display name...">
                </div>

                <div class="profile-field hidden" id="profile-handle-field">
                    <label for="profile-handle">USERNAME</label>
                    <div class="profile-handle-row">
                        <span class="profile-handle-at" aria-hidden="true">@</span>
                        <input type="text" id="profile-handle" class="editor-input" maxlength="21" autocomplete="off" autocapitalize="none" spellcheck="false" translate="no" aria-describedby="profile-handle-hint">
                        <a id="profile-own-page" class="btn-sys btn-sys-regular" style="flex: none;" href="/">PROFILE PAGE</a>
                    </div>
                    <p class="profile-hint" id="profile-handle-hint"></p>
                </div>

                <div class="profile-field">
                    <label for="profile-flair">FLAIR <span id="profile-flair-count" class="profile-count"></span></label>
                    <input type="text" id="profile-flair" class="editor-input" maxlength="32" placeholder="Vessel main, boomcat...">
                    <p class="profile-hint">Shown beside your name wherever you post.</p>
                </div>

                <div class="profile-field hidden" id="profile-badges-field" role="group" aria-labelledby="profile-badges-title">
                    <span class="profile-field-title"><span id="profile-badges-title">BADGES</span><a class="badges-page-link" href="/badges.html">ALL BADGES</a></span>
                    <div id="profile-badges-next" class="profile-hint profile-badges-next"></div>
                    <p class="profile-hint" id="profile-badges-hint">SHOW puts a badge on your profile. NAME puts it beside your name, 3 at most.</p>
                    <div id="profile-badges-list" class="profile-badges"></div>
                </div>

                <div class="profile-field">
                    <label for="profile-bio">ABOUT YOU <span id="profile-bio-count" class="profile-count"></span></label>
                    <textarea id="profile-bio" class="editor-input profile-bio" maxlength="500" rows="4" placeholder="Describe yourself here and such"></textarea>
                </div>

                <div class="profile-field">
                    <label class="profile-toggle" for="profile-private">
                        <input type="checkbox" id="profile-private">
                        <span>Keep my description private</span>
                    </label>
                </div>

                <div class="profile-field hidden" id="profile-password-field">
                    <label for="profile-new-password">CHANGE PASSWORD</label>
                    <div class="profile-inline-row">
                        <input type="password" id="profile-new-password" class="editor-input" placeholder="New password..." autocomplete="new-password">
                        <button id="btn-profile-password" class="btn-sys btn-sys-regular" type="button">UPDATE</button>
                    </div>
                </div>
                <p class="profile-hint hidden" id="profile-oauth-note"></p>

                <p class="profile-feedback hidden" id="profile-feedback"></p>
            </div>
            <div class="dialog-footer" style="justify-content: space-between;">
                <button type="button" id="btn-profile-logout" class="btn-sys btn-sys-red">LOGOUT</button>
                <div style="display: flex; gap: 0.5rem;">
                    <button type="button" class="btn-sys btn-sys-regular" data-dialog-close>CANCEL</button>
                    <button type="button" id="btn-profile-save" class="btn-sys btn-sys-purple">SAVE CHANGES</button>
                </div>
            </div>
    </dialog>`;

    // Somebody else's profile, read-only, opened by clicking a name: its own box,
    // not a mode of the profile form (which is bound to the signed-in user and has
    // LOGOUT). It borrows .profile-identity, so a person looks the same either way.
    const publicProfileHTML = `
    <dialog id="public-profile-overlay" class="site-dialog" aria-labelledby="public-profile-title">
            <div class="dialog-header">
                <h3 id="public-profile-title">PROFILE</h3>
                <span class="status-dot online"></span>
            </div>
            <div class="dialog-body"></div>
            <div class="dialog-footer">
                <a id="pubprofile-page" class="btn-sys btn-sys-blue hidden" style="flex: 1;" href="/">PROFILE PAGE</a>
                <button type="button" class="btn-sys btn-sys-regular" style="flex: 1;" data-dialog-close>CLOSE</button>
            </div>
    </dialog>`;

    const div = document.createElement('div');
    div.innerHTML = profileModalHTML + publicProfileHTML;
    while (div.firstChild) document.body.appendChild(div.firstChild);
    document.querySelector('#public-profile-overlay .dialog-body').appendChild(window.personCard('pubprofile'));

    const btnLogout = document.getElementById('btn-profile-logout');
    const btnSave = document.getElementById('btn-profile-save');

    if (btnLogout) {
        btnLogout.addEventListener('click', async () => {
            document.getElementById('profile-modal-overlay').close();
            await window.supabaseClient.auth.signOut();
            location.reload(); 
        });
    }

    if (btnSave) {
        btnSave.addEventListener('click', async () => {
            const newName = document.getElementById('profile-new-name').value.trim();
            const currentName = document.getElementById('profile-current-name').textContent;
            const bio = document.getElementById('profile-bio').value.trim();
            // The database refuses a newline in a flair; this covers any path into the field
            // that a text input does not already strip.
            const flair = document.getElementById('profile-flair').value.replace(/[\r\n]+/g, ' ').trim();
            const isPrivate = document.getElementById('profile-private').checked;

            if (newName.length > window.DISPLAY_NAME_MAX) {
                window.setProfileFeedback(
                    `Display names are limited to ${window.DISPLAY_NAME_MAX} characters.`, false);
                return;
            }

            btnSave.textContent = "SAVING..."; btnSave.disabled = true;
            const problems = [];

            // The handle is the database's to accept: set_my_handle says why when it will not.
            const handleInput = document.getElementById('profile-handle');
            const wantedHandle = handleInput.value.trim().replace(/^@/, '').toLowerCase();
            if (handleInput.dataset.current && wantedHandle !== handleInput.dataset.current) {
                const { error } = await window.supabaseClient.rpc('set_my_handle', { p_handle: wantedHandle });
                if (error) problems.push("username: " + String(error.message || '').replace(/\.$/, ''));
            }

            // The display name lives in auth metadata, not user_profiles, so there is no second
            // copy to keep in step.
            if (newName && newName !== currentName) {
                const { error } = await window.supabaseClient.auth.updateUser({ data: { display_name: newName } });
                if (error) problems.push("display name: " + error.message);
            }

            const { data: { session } } = await window.supabaseClient.auth.getSession();
            if (session) {
                const profileRow = {
                    user_id: session.user.id,
                    bio: bio || null,
                    flair: flair || null,
                    is_private: isPrivate
                };
                // Null unless the loaded row holds the columns, or the whole save fails on a
                // database without them.
                const badges = badgeTicks && badgeTicks.toSave();
                Object.assign(profileRow, badges);

                // upsert: the row is made on first save, since there is no trigger on auth.users. A
                // row with badges is UPDATEd, because an upsert cannot carry hidden_badges.
                const { error } = badges
                    ? await window.supabaseClient
                        .from('user_profiles')
                        .update(profileRow)
                        .eq('user_id', session.user.id)
                    : await window.supabaseClient
                        .from('user_profiles')
                        .upsert(profileRow, { onConflict: 'user_id' });

                if (error) {
                    // 42501 is RLS refusing the row, which for this table has one cause; saying so beats
                    // a Postgres string.
                    problems.push(error.code === '42501'
                        ? "your account cannot post content on the site at the moment"
                        : "profile: " + error.message);
                }
            }

            btnSave.disabled = false; btnSave.textContent = "SAVE CHANGES";

            if (problems.length) {
                window.setProfileFeedback("Could not save. " + problems.join("; ") + ".", false);
                return;
            }
            document.getElementById('profile-modal-overlay').close();
            window.checkActiveSession();
        });
    }

    // Changing the password has its own button and confirmation: it cannot be undone by
    // editing a field again.
    const btnPassword = document.getElementById('btn-profile-password');
    if (btnPassword) {
        btnPassword.addEventListener('click', async () => {
            const input = document.getElementById('profile-new-password');
            const next = input.value;
            if (!next) { window.setProfileFeedback("Enter a new password first.", false); return; }
            if (next.length < 6) { window.setProfileFeedback("Passwords need at least 6 characters.", false); return; }

            btnPassword.textContent = "..."; btnPassword.disabled = true;
            const { error } = await window.supabaseClient.auth.updateUser({ password: next });
            btnPassword.disabled = false; btnPassword.textContent = "UPDATE";

            if (error) { window.setProfileFeedback("Could not change password: " + error.message, false); return; }
            input.value = '';
            window.setProfileFeedback("Password updated.", true);
        });
    }

    // Live character counts. The caps are CHECK constraints too: maxlength is a
    // courtesy, PostgREST is the real door.
    const bindCount = (fieldId, countId, max) => {
        const field = document.getElementById(fieldId);
        const out = document.getElementById(countId);
        if (!field || !out) return;
        const paint = () => {
            out.textContent = `${field.value.length}/${max}`;
            out.classList.toggle('profile-count-full', field.value.length >= max);
        };
        field.addEventListener('input', paint);
        paint();
    };
    bindCount('profile-bio', 'profile-bio-count', 500);
    bindCount('profile-flair', 'profile-flair-count', 32);
};

/** One line of feedback inside the profile modal, never alert(). */
window.setProfileFeedback = function (message, ok) {
    const el = document.getElementById('profile-feedback');
    if (!el) return;
    el.textContent = message || '';
    el.classList.toggle('hidden', !message);
    el.classList.toggle('profile-feedback-bad', !!message && !ok);
    el.classList.toggle('profile-feedback-ok', !!message && !!ok);
};

// The badges in the open profile box: what its ticks say, for the save. Null until a row
// that holds them has loaded.
let badgeTicks = null;

/**
 * The badges somebody holds, each with SHOW (on their profile) and NAME (beside their
 * name). Until they touch a NAME tick the site picks the three, and the ticks say which.
 * @since v1.1, changed v1.4
 * @param row  their user_profiles row
 */
function fillBadgeTicks(row) {
    const list = document.getElementById('profile-badges-list');
    const held = window.knownBadges(row.badges);
    const hidden = new Set(Array.isArray(row.hidden_badges) ? row.hidden_badges : []);
    const canPick = 'shown_badges' in row;
    let picked = Array.isArray(row.shown_badges) ? row.shown_badges : null;
    let touched = false;

    const shown = () => held.filter(id => !hidden.has(id));
    const tick = (id, word, label) => {
        const box = document.createElement('input');
        box.type = 'checkbox';
        box.dataset.badgeId = id;
        box.dataset.tick = word.toLowerCase();
        const wrap = document.createElement('span');
        wrap.className = 'profile-badge-show';
        wrap.append(box, word);
        if (label) box.setAttribute('aria-label', label);
        return { box, wrap };
    };
    const rows = held.map(id => {
        const name = window.SITE_BADGES[id.split(':')[0]].name;
        const row = document.createElement('div');
        row.className = 'profile-badge-row';
        const main = document.createElement('label');
        main.className = 'profile-badge-main';
        const show = tick(id, 'SHOW');
        main.append(window.badgeSlot(id, { size: 'medium' }), window.badgeWords(id), show.wrap);
        row.appendChild(main);
        const beside = tick(id, 'NAME', `Show ${name} beside your name`);
        if (canPick) {
            const label = document.createElement('label');
            label.appendChild(beside.wrap);
            row.appendChild(label);
        }

        show.box.addEventListener('change', () => {
            if (show.box.checked) hidden.delete(id); else hidden.add(id);
            paint();
        });
        beside.box.addEventListener('change', () => {
            const names = window.badgesByName(shown(), picked);
            picked = beside.box.checked ? [...names, id] : names.filter(other => other !== id);
            touched = true;
            paint();
        });
        list.appendChild(row);
        return { id, show: show.box, beside: beside.box };
    });
    function paint() {
        const names = window.badgesByName(shown(), picked);
        rows.forEach(({ id, show, beside }) => {
            show.checked = !hidden.has(id);
            beside.checked = names.includes(id);
            beside.disabled = hidden.has(id) || (!beside.checked && names.length >= window.BADGES_BY_NAME);
        });
    }
    paint();

    badgeTicks = {
        // A hidden badge this page cannot draw (a newer one) stays hidden.
        toSave: () => ({ hidden_badges: [...hidden], ...(touched && { shown_badges: window.badgesByName(shown(), picked) }) }),
    };
    return held.length;
}

/**
 * How far they are from the next edit rank: "Next: Senior Editor, 87 of 100".
 * @since v1.4
 * @returns whether there is one to show
 */
async function showNextRank(userId) {
    const { count } = await window.supabaseClient.from('pending_revisions')
        .select('id', { count: 'exact', head: true }).eq('author_id', userId).eq('status', 'approved');
    const next = typeof count === 'number' ? window.nextEditRank(count) : null;
    if (!next) return false;

    const words = document.createElement('span');
    words.textContent = `Next: ${next.name}`;
    const number = document.createElement('span');
    number.textContent = `${count.toLocaleString('en-US')} of ${next.edits.toLocaleString('en-US')} edits approved`;
    const bar = document.createElement('span');
    bar.className = 'profile-badges-bar';
    const done = document.createElement('span');
    done.style.width = `${100 * count / next.edits}%`;
    done.style.background = next.color;
    bar.appendChild(done);
    document.getElementById('profile-badges-next').replaceChildren(words, number, bar);
    return true;
}

/**
 * Fills the profile modal with what is stored, every time it opens: the role can
 * change under the reader (the owner assigns them from another tab).
 */
window.hydrateProfileModal = async function (session) {
    if (!session || !window.supabaseClient) return;

    // Beside the reads below, not after them: the box does not wait on the handle.
    fillHandleField().catch(e => console.error('[Profile] Could not read the handle:', e));

    let role = 'member';
    try {
        const { data } = await window.supabaseClient
            .from('user_roles').select('*').eq('user_id', session.user.id).single();
        if (data && data.role) role = data.role;
    } catch (e) {
        // Having no role row is the normal state for most accounts, not an error.
    }

    const badge = window.roleBadge(role);
    const iconEl = document.getElementById('profile-standing-icon');
    const labelEl = document.getElementById('profile-standing-label');
    if (iconEl) {
        // Built from the fixed ROLE_BADGES table; nothing here is user text.
        iconEl.innerHTML = window.roleIconHTML(role, 'profile-role-icon');
        iconEl.className = `profile-standing-icon profile-standing-${badge.color}`;
    }
    if (labelEl) labelEl.textContent = badge.label;

    const bioEl = document.getElementById('profile-bio');
    const flairEl = document.getElementById('profile-flair');
    const privEl = document.getElementById('profile-private');
    let row = null;
    try {
        const { data } = await window.supabaseClient
            .from('user_profiles').select('*').eq('user_id', session.user.id).single();
        row = data;
    } catch (e) {
        // No row yet is the normal state: user_profiles has no signup trigger,
        // so a profile exists only once it has been saved once. Empty fields,
        // not an error message.
    }
    if (bioEl) bioEl.value = (row && row.bio) || '';
    if (flairEl) flairEl.value = (row && row.flair) || '';
    if (privEl) privEl.checked = !!(row && row.is_private);
    // Repaint the counters against what was just loaded.
    [bioEl, flairEl].forEach(el => el && el.dispatchEvent(new Event('input')));

    const badgesField = document.getElementById('profile-badges-field');
    document.getElementById('profile-badges-list').textContent = '';
    document.getElementById('profile-badges-next').textContent = '';
    badgeTicks = null;
    const held = row && Array.isArray(row.badges) ? fillBadgeTicks(row) : 0;
    document.getElementById('profile-badges-hint').classList.toggle('hidden', !held);
    badgesField.classList.toggle('hidden', !held);
    // Not awaited: the rest of the box does not wait on a count. A banned account earns none.
    if (role !== 'viewer') {
        showNextRank(session.user.id).then(any => { if (any) badgesField.classList.remove('hidden'); });
    }

    // A password only for accounts that have one: Discord and Google accounts have
    // none here. identities[] is the reliable source; app_metadata.provider names only
    // the latest sign-in.
    const identities = session.user.identities || [];
    const hasPassword = identities.length
        ? identities.some(i => i.provider === 'email')
        : (session.user.app_metadata || {}).provider === 'email';

    const pwField = document.getElementById('profile-password-field');
    const oauthNote = document.getElementById('profile-oauth-note');
    if (pwField) pwField.classList.toggle('hidden', !hasPassword);
    if (oauthNote) {
        oauthNote.classList.toggle('hidden', hasPassword);
        if (!hasPassword) {
            // "You sign in with discord" reads as a typo. These are brand names.
            const names = identities.map(i => i.provider).filter(Boolean)
                .map(p => p.charAt(0).toUpperCase() + p.slice(1));
            oauthNote.textContent = `You sign in with ${names.length ? names.join(' and ') : 'an external provider'}, so your password is managed there.`;
        }
    }
};

/**
 * The handle field: the account's handle (made now if it has none) and, inside its 30
 * days, the day it may change. Left hidden on a database without handles yet.
 * @since v1.5
 */
async function fillHandleField() {
    const field = document.getElementById('profile-handle-field');
    const input = document.getElementById('profile-handle');
    const hint = document.getElementById('profile-handle-hint');
    field.classList.add('hidden');
    input.dataset.current = '';

    const { data, error } = await window.supabaseClient.rpc('my_handle');
    if (error) {
        // PGRST202 is a database the handles have not reached yet: no field, as before them.
        if (error.code !== 'PGRST202') console.error('[Profile] Could not read the handle:', error.message);
        return;
    }
    if (!data || !data.handle) return;

    input.value = data.handle;
    input.dataset.current = data.handle;
    // Inside the field, so it shows when the field does.
    document.getElementById('profile-own-page').href = window.profilePageUrl(data.handle);
    const next = data.next_change_at ? new Date(data.next_change_at) : null;
    const locked = !!next && next.getTime() > Date.now();
    input.disabled = locked;
    hint.textContent = locked
        ? `You can change your own username again on ${next.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })}.`
        : 'Hey.';
    field.classList.remove('hidden');
}

/** The signed-in reader's own profile box, filled and opened. */
window.showProfileBox = async function (session) {
    window.injectAccountBoxes();
    const username = window.getDisplayName(session);
    document.getElementById('profile-current-name').textContent = username;

    const nameInput = document.getElementById('profile-new-name');
    nameInput.value = username;

    window.setProfileFeedback('', true);
    await window.hydrateProfileModal(session);

    window.openDialog(document.getElementById('profile-modal-overlay'));
    nameInput.focus();

    // Always opened at the top: the box keeps where it was scrolled to between openings,
    // and the identity strip (the name and standing) must never need scrolling to.
    // Unconditional, since focus, zoom and the open animation can each move it.
    document.getElementById('profile-modal-overlay').scrollTop = 0;
};

/**
 * A person as their public profile shows them, empty until fillPerson: standing, name,
 * username, flair, badges, Expert of, description and the month they joined. The box and
 * the profile page both draw it, so a person looks the same in each.
 * @since v1.5
 * @param {string} prefix the first word of its parts' ids, one for each place it is drawn
 * @param {{ heading?: boolean }} [options] heading: the name is the page's h1
 * @returns {DocumentFragment}
 */
window.personCard = function (prefix, { heading = false } = {}) {
    const part = (tag, className, name, text) => {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (name) node.id = `${prefix}-${name}`;
        if (text) node.textContent = text;
        return node;
    };
    const name = part(heading ? 'h1' : 'strong', heading ? 'home-main-title' : '', 'name');
    const handle = part('span', 'pubprofile-handle hidden', 'handle');
    [name, handle].forEach(node => node.setAttribute('translate', 'no'));
    const words = part('div', 'profile-identity-text');
    words.append(name, handle, part('span', 'profile-standing-label', 'standing'));
    const identity = part('div', 'profile-identity', 'identity');
    identity.append(part('span', 'profile-standing-icon', 'icon'), words);

    const list = part('ul', 'pubprofile-badges-list', 'badges-list');
    list.setAttribute('aria-labelledby', `${prefix}-badges-title`);
    const badges = part('div', 'pubprofile-badges hidden', 'badges');
    const head = part('div', 'pubprofile-badges-head');
    const link = part('a', 'badges-page-link', '', 'All badges');
    link.href = '/badges.html';
    head.append(part('span', 'pubprofile-badges-label', 'badges-title', 'Badges'), link);
    badges.append(head, list);
    const expertise = part('div', 'pubprofile-expertise hidden', 'expertise');
    expertise.append(part('span', 'pubprofile-expertise-label', '', 'Expert of'), part('span', '', 'expertise-pages'));

    const card = document.createDocumentFragment();
    card.append(identity, part('p', 'pubprofile-flair hidden', 'flair'), badges, expertise, part('p', 'pubprofile-bio', 'bio'), part('p', 'profile-hint', 'joined'));
    return card;
};

/**
 * Fills a personCard with what get_public_profiles and get_user_expert_pages say about
 * someone. It empties the card first, before anything is asked, so a box can open on
 * the click.
 * @since v1.5
 * @param {string} prefix the card's
 * @param {string} userId
 * @param {() => boolean} [current] false once a newer fill of the same card has started,
 *   so a slow answer never overwrites it
 * @returns {Promise<Object|null>} the profile, or null for an account that no longer exists
 * @watch a flair and a bio are another person's words: every field goes in as text
 */
window.fillPerson = async function (prefix, userId, current = () => true) {
    const get = name => document.getElementById(`${prefix}-${name}`);
    const nameEl = get('name');
    const handleEl = get('handle');
    const standingEl = get('standing');
    const iconEl = get('icon');
    const flairEl = get('flair');
    const badgesEl = get('badges');
    const badgesList = get('badges-list');
    const bioEl = get('bio');
    const joinedEl = get('joined');

    nameEl.textContent = 'Loading...';
    handleEl.textContent = '';
    handleEl.classList.add('hidden');
    standingEl.textContent = '';
    iconEl.innerHTML = '';
    iconEl.className = 'profile-standing-icon';
    flairEl.classList.add('hidden');
    badgesEl.classList.add('hidden');
    badgesList.textContent = '';
    bioEl.textContent = '';
    joinedEl.textContent = '';
    get('expertise').classList.add('hidden');
    get('expertise-pages').textContent = '';

    const p = (await window.fetchPublicProfiles([userId])).get(userId);
    if (!current()) return null;

    if (!p) {
        nameEl.textContent = 'Unknown';
        bioEl.textContent = 'This account no longer exists.';
        return null;
    }

    nameEl.textContent = p.display_name || 'Anonymous';
    if (p.handle) {
        handleEl.textContent = `@${p.handle}`;
        handleEl.classList.remove('hidden');
    }

    const standing = p.standing || 'member';
    const badge = window.roleBadge(standing);
    iconEl.innerHTML = window.roleIconHTML(standing, 'profile-role-icon');
    iconEl.className = `profile-standing-icon profile-standing-${badge.color}`;
    standingEl.textContent = badge.label;

    // textContent throughout: a flair and a bio are contributor-written text,
    // and this modal is reachable from any thread on the site.
    if (p.flair) {
        flairEl.textContent = p.flair;
        flairEl.classList.remove('hidden');
    }

    // The badges they show, named, with how each was earned. Hidden ones never leave the
    // database.
    const shown = window.knownBadges(p.badges);
    shown.forEach(id => {
        const item = document.createElement('li');
        item.className = 'pubprofile-badge';
        item.append(window.badgeSlot(id, { size: 'medium' }), window.badgeWords(id));
        badgesList.appendChild(item);
    });
    badgesEl.classList.toggle('hidden', !shown.length);

    // A private description is said to exist rather than shown as a blank. The bio never
    // left the database: get_public_profiles nulls it.
    bioEl.textContent = p.bio || (p.is_private
        ? 'This description is private.'
        : 'No description yet.');
    bioEl.classList.toggle('pubprofile-bio-empty', !p.bio);

    if (p.joined_at) {
        const d = new Date(p.joined_at);
        joinedEl.textContent = isNaN(d.getTime()) ? ''
            : `Joined ${d.toLocaleDateString(undefined, { year: 'numeric', month: 'long' })}`;
    }

    // Not awaited: a second request, so a failure costs a line, not the person.
    fillExpertise(get, userId, current);
    return p;
};

async function fillExpertise(get, userId, current) {
    try {
        const { data, error } = await window.supabaseClient
            .rpc('get_user_expert_pages', { target_user_id: userId });
        if (!current()) return;
        if (error || !Array.isArray(data) || !data.length) return;

        // Page names, not ids: "crow_charmer" is not what the page is called anywhere a
        // reader looks.
        get('expertise-pages').textContent = data.map(r => r.page_name || r.page_id).join(' · ');
        get('expertise').classList.remove('hidden');
    } catch (e) {
        // Hidden, as for somebody who is an expert of nothing.
    }
}

// A person's standing, asked for once a visit: the editor draws a Profile Block again on
// every change. A failed profile is forgotten, so the next drawing asks again; the pages
// and the count are only rows, so either failing leaves its row out (the count's
// function is not on a database until its migration is).
const profileFacts = new Map();
function factsAbout(userId) {
    if (!profileFacts.has(userId)) {
        const row = (name, params) => window.supabaseClient.rpc(name, params).then(({ data, error }) => {
            if (error) throw new Error(error.message);
            return data;
        }).catch((err) => {
            console.error(`[Profile Block] ${name} failed, so its row is left out:`, err);
            return null;
        });
        const asked = Promise.all([
            window.fetchPublicProfiles([userId]).then(found => found.get(userId) || null),
            row('get_user_expert_pages', { target_user_id: userId }),
            row('user_page_edit_count', { p_user_id: userId }),
        ]);
        asked.catch(() => profileFacts.delete(userId));
        profileFacts.set(userId, asked);
    }
    return profileFacts.get(userId);
}

/**
 * Fills a Profile Block (page_render.js) with its person's standing, in the rows its
 * ticks keep: their role, their highest editor rank, their other badges, the pages they
 * are Page Expert of, the month they joined and their approved edits. A row with nothing
 * in it is left out, and no rank badge is among the other badges.
 * @since v1.5
 * @param {HTMLElement} box the Block's [data-profile-block]
 * @param {string} userId the User page's person
 * @watch a badge they hid never reaches the page (get_public_profiles leaves it out), and
 *   the count is NULL unless they show it (user_page_edit_count)
 */
window.fillProfileBlock = async function (box, userId) {
    const keep = (box.dataset.rows || '').split(' ').filter(Boolean);
    let facts;
    try {
        facts = await factsAbout(userId);
    } catch (err) {
        console.error('[Profile Block] Could not load the profile:', err);
        box.replaceChildren(Object.assign(document.createElement('p'), { className: 'loading-msg loading-msg-error', textContent: 'Could not load this profile. Try refreshing.' }));
        box.setAttribute('data-filled', 'true');
        return;
    }
    const [p, expertOf, approved] = facts;
    if (!p) {
        box.replaceChildren(Object.assign(document.createElement('p'), { className: 'loading-msg', textContent: 'This account no longer exists.' }));
        box.setAttribute('data-filled', 'true');
        return;
    }

    const held = window.knownBadges(p.badges);
    const rankOf = id => (window.SITE_BADGES[id].group === 'ranks' ? window.SITE_BADGES[id].edits : -1);
    const rank = held.filter(id => rankOf(id) >= 0).sort((a, b) => rankOf(b) - rankOf(a))[0];
    const standing = p.standing || 'member';
    const joined = new Date(p.joined_at);

    const value = {
        role: () => {
            const badge = window.roleBadge(standing);
            const icon = document.createElement('span');
            icon.className = `profile-standing-icon profile-standing-${badge.color}`;
            const glyph = window.uiIcon(badge.icon, { className: 'profile-role-icon' });
            if (glyph) icon.appendChild(glyph);
            return [icon, badge.label];
        },
        rank: () => (rank ? [window.badgeSlot(rank, { size: 'small' }), window.SITE_BADGES[rank].name] : null),
        // Every rank but the Rank row's is a step on the way to it, so none of them here.
        badges: () => {
            const others = held.filter(id => rankOf(id) < 0);
            return others.length ? others.map(id => window.badgeSlot(id, { size: 'small', named: true })) : null;
        },
        expert: () => (Array.isArray(expertOf) && expertOf.length ? [expertOf.map(r => r.page_name || r.page_id).join(' · ')] : null),
        joined: () => (isNaN(joined.getTime()) ? null : [joined.toLocaleDateString(undefined, { year: 'numeric', month: 'long' })]),
        edits: () => (approved === null || approved === undefined ? null : [`${Number(approved).toLocaleString('en-US')} approved`]),
    };

    const rows = window.PROFILE_BLOCK_ROWS.filter(([key]) => keep.includes(key)).map(([key, label]) => {
        const parts = value[key]();
        if (!parts) return null;
        const row = document.createElement('div');
        row.className = 'profile-stat-row';
        row.dataset.part = key;
        const name = document.createElement('span');
        name.className = 'profile-stat-label';
        name.textContent = label;
        const val = document.createElement('span');
        val.className = 'profile-stat-val';
        val.append(...parts);
        row.append(name, val);
        return row;
    }).filter(Boolean);
    box.replaceChildren(...rows);
    box.setAttribute('data-filled', 'true');
};

/** Another reader's public profile, opened on the click and filled when it arrives. */
window.showPublicProfile = async function (userId) {
    if (!userId) return;
    window.injectAccountBoxes();
    const overlay = document.getElementById('public-profile-overlay');
    if (!overlay) return;

    // Clicking a second name before the first resolves must not have the first
    // response overwrite the second.
    const token = (window.__pubProfileToken = (window.__pubProfileToken || 0) + 1);
    const current = () => token === window.__pubProfileToken;
    const filled = window.fillPerson('pubprofile', userId, current);
    const page = document.getElementById('pubprofile-page');
    page.classList.add('hidden');
    // Opened on the click, not after the request: a modal that appears half a second
    // later reads as a dead button and gets clicked again. Nothing typed in it: a click
    // outside closes it.
    window.openDialog(overlay, { light: true });
    const p = await filled;
    // A profile page is found by its username, so someone without one has none.
    if (!p || !p.handle || !current()) return;
    page.href = window.profilePageUrl(p.handle);
    page.classList.remove('hidden');
};

window.initNotifications = async function() {
    if (!window.supabaseClient) return;
    const { data: { session } } = await window.supabaseClient.auth.getSession();
    if (!session) return; 

    const { data: notifs, error } = await window.supabaseClient
        .from('user_notifications')
        .select('*')
        .eq('user_id', session.user.id)
        .order('created_at', { ascending: false })
        .limit(15); 

    if (error) { console.error("Inbox Error:", error); return; }

    let modal = document.getElementById('site-notification-modal');
    if (!modal) {
        modal = document.createElement('dialog');
        modal.id = 'site-notification-modal';
        modal.className = 'site-dialog dialog-md';
        modal.setAttribute('aria-labelledby', 'site-notification-title');
        document.body.appendChild(modal);
    }

    let notifHTML = notifs.length === 0 
        ? `<div style="text-align: center; padding: 2.5rem; color: var(--text-muted); font-family: var(--text-mono); font-size: 0.75rem;">Inbox is empty.</div>`
        : notifs.map(n => `
            <div class="notif-item ${n.is_read ? 'read' : 'unread'}" id="notif-row-${window.escapeHtml(n.id)}"
                 data-notif-id="${window.escapeHtml(n.id)}" data-notif-link="${window.escapeHtml(n.link || '')}"
                 style="padding: 1rem 1.5rem; border-bottom: 1px dashed var(--border-color); background: ${n.is_read ? 'transparent' : 'rgb(from var(--accent-blue) r g b / 0.05)'}; cursor: pointer; transition: all 0.2s ease; position: relative; overflow: hidden;"
                 onmouseover="this.style.background='var(--tint-5)'"
                 onmouseout="this.style.background='${n.is_read ? 'transparent' : 'rgb(from var(--accent-blue) r g b / 0.05)'}'">

                <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 0.5rem;">
                    <span style="font-size: 0.65rem; color: ${n.is_read ? 'var(--text-muted)' : 'var(--accent-text)'}; font-family: var(--text-mono);">${new Date(n.created_at).toLocaleDateString()}</span>

                    <div style="display: flex; gap: 0.75rem; align-items: center;">
                        ${!n.is_read ? `<span id="notif-dot-${window.escapeHtml(n.id)}" class="status-dot online" style="background: var(--accent-blue); color: var(--accent-blue); width: 8px; height: 8px;"></span>` : ''}
                        <button data-notif-delete="${window.escapeHtml(n.id)}" style="background:none; border:none; color:var(--text-muted); cursor:pointer; padding:0; display:flex; transition:color 0.2s;" onmouseover="this.style.color='var(--red-text)'" onmouseout="this.style.color='var(--text-muted)'" data-tip="Delete" aria-label="Delete">
                            ${window.uiIconHTML('delete')}
                        </button>
                    </div>
                </div>
                <p style="margin: 0; font-size: 0.85rem; color: ${n.is_read ? 'var(--text-primary)' : 'var(--text-white)'}; line-height: 1.5; padding-right: 1rem;">${window.escapeHtml(n.message)}</p>
            </div>
        `).join('');

    modal.innerHTML = `
            <div class="dialog-header">
                <div style="display: flex; align-items: center; gap: 1rem;">
                    <h3 id="site-notification-title">SYSTEM INBOX</h3>
                    ${notifs.length > 0 ? `<button type="button" data-notif-clear style="background: none; border: none; color: var(--red-text); font-size: 0.65rem; font-family: var(--text-mono); cursor: pointer; text-decoration: underline; opacity: 0.8;" onmouseover="this.style.opacity='1'" onmouseout="this.style.opacity='0.8'">CLEAR ALL</button>` : ''}
                </div>
            </div>
            <div class="dialog-body" style="padding: 0; overflow-x: hidden;">
                ${notifHTML}
            </div>
            <div class="dialog-footer">
                <button type="button" class="btn-sys btn-sys-regular" data-dialog-close>CLOSE</button>
            </div>
    `;

    // Delegated, not inline: the row id and link are stored values, and an onclick=""
    // built from them is an injection surface escaping does not close (the browser
    // unescapes it before the JS parser sees it).
    modal.onclick = (event) => {
        if (event.target.closest('[data-notif-clear]')) {
            window.clearAllNotifications();
            return;
        }
        const deleteBtn = event.target.closest('[data-notif-delete]');
        if (deleteBtn) {
            window.deleteNotification(deleteBtn.getAttribute('data-notif-delete'), event);
            return;
        }
        const row = event.target.closest('[data-notif-id]');
        if (row) {
            window.markNotifRead(row.getAttribute('data-notif-id'), row.getAttribute('data-notif-link'));
        }
    };
};

window.showInbox = async function() {
    if (typeof window.initNotifications === 'function') {
        await window.initNotifications();
    }
    const modal = document.getElementById('site-notification-modal');
    if (modal) window.openDialog(modal, { light: true });
};

window.markNotifRead = async function(id, link) {
    const row = document.getElementById(`notif-row-${id}`);
    const dot = document.getElementById(`notif-dot-${id}`);
    
    if (row) {
        row.style.background = 'transparent';
        row.classList.remove('unread');
        row.classList.add('read');
    }
    if (dot) dot.classList.add('hidden');

    if (window.supabaseClient) {
        window.supabaseClient.from('user_notifications').update({ is_read: true }).eq('id', id).then(() => {
            // The bell's count, again.
            window.checkActiveSession();
        });
    }
    
    // Links are stored root-relative (buildPageUrl): resolved against this page's root.
    if (link && link !== 'null' && link !== '') {
        const rootPath = typeof window.getRootPath === 'function' ? window.getRootPath() : './';
        window.location.href = rootPath + link;
    }
};

window.deleteNotification = async function(id, event) {
    // Or the row's own click marks it read.
    event.stopPropagation(); 
    
    const row = document.getElementById(`notif-row-${id}`);
    if (row) {
        row.style.height = row.offsetHeight + 'px';
        row.offsetHeight;
        row.style.padding = '0px';
        row.style.height = '0px';
        row.style.opacity = '0';
        row.style.border = 'none';
        setTimeout(() => row.remove(), 200);
    }

    if (window.supabaseClient) {
        await window.supabaseClient.from('user_notifications').delete().eq('id', id);
        
        // The bell's count, again.
        window.checkActiveSession(); 
    }
};

window.clearAllNotifications = async function() {
    const ok = await window.siteConfirm(
        'This clears your entire inbox. Notifications cannot be brought back.',
        { title: 'CLEAR ALL NOTIFICATIONS', confirmText: 'CLEAR ALL' });
    if (!ok) return;


    const body = document.querySelector('#site-notification-modal .dialog-body');
    const clearBtn = document.querySelector('#site-notification-modal [data-notif-clear]');
    
    if (body) {
        body.innerHTML = `<div style="text-align: center; padding: 2.5rem; color: var(--text-muted); font-family: var(--text-mono); font-size: 0.75rem;">Inbox is empty.</div>`;
    }
    if (clearBtn) clearBtn.remove();

    if (window.supabaseClient) {
        const { data: { session } } = await window.supabaseClient.auth.getSession();
        if (session) {
            await window.supabaseClient.from('user_notifications').delete().eq('user_id', session.user.id);
            window.checkActiveSession(); 
        }
    }
};
