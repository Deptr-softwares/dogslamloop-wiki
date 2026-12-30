/**
 * The Overseer's Users tab: finding somebody by their display name, their card in the
 * review pane (role, when they joined, edits, most edited pages, strikes, badges, their
 * User page), and the Game Updates list. The votes beside them are admin-badge-votes.js
 * and the strikes admin-strikes.js. All three load the first time the tab opens
 * (admin-core.js).
 * @since v1.4
 * @touches find_users(), get_public_profiles(), get_user_expert_pages(),
 *   pending_revisions (one person's edits), game_updates with add_game_update() and
 *   remove_game_update(), take_back_badge(), user_badges.js, loadStrikes and strikeSection
 *   (admin-strikes.js), which also give the card's role tag, user_page() and
 *   clear_user_page(), profilePageUrl
 * @watch no email is asked for or shown here, and typing one finds nobody: find_users()
 *   matches the display name only. Names are other people's text: textContent throughout.
 * @see docs/overseer.md
 */
(function () {
    'use strict';

    const MOST_EDITED = 5;
    const $ = id => document.getElementById(id);

    /** An element with a class and text, then its children. */
    window.usersTabEl = function (tag, className, text, ...children) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text) node.textContent = text;
        node.append(...children);
        return node;
    };
    const el = window.usersTabEl;

    /** A button of the Users tab. */
    window.usersTabButton = function (label, tone, onClick) {
        const button = el('button', `btn-sys btn-sys-${tone}`, label);
        button.type = 'button';
        button.addEventListener('click', onClick);
        return button;
    };
    const button = window.usersTabButton;

    /** What went wrong, for a person: a database behind the site says so. */
    window.usersTabError = function (error) {
        return ['PGRST202', 'PGRST205'].includes(error.code) || /schema cache/i.test(error.message || '')
            ? "This isn't available yet. It arrives with the next release."
            : error.message;
    };

    const isAdmin = () => window.rolesMeet(window.currentUserRoles, 'admin');
    const month = iso => new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'long' });
    const roleTag = role => el('span', `update-badge badge-role-${role || 'none'}`, role ? role.replace('_', ' ').toUpperCase() : 'MEMBER');

    function editCounts({ approved, declined, waiting }) {
        const parts = [[approved, 'approved'], [declined, 'declined'], [waiting, 'waiting']]
            .filter(([n]) => n > 0).map(([n, word]) => `${n.toLocaleString('en-US')} ${word}`);
        return parts.length ? parts.join(', ') : 'No edits yet';
    }

    // --- FINDING SOMEBODY ---

    let searches = 0;
    async function search() {
        const query = $('user-search').value.trim();
        const results = $('user-results');
        const mine = ++searches;
        if (query.length < 2) {
            results.replaceChildren(el('p', 'admin-queue-empty-msg', 'Type at least 2 letters of a display name.'));
            return;
        }
        const { data, error } = await window.supabaseClient.rpc('find_users', { search_query: query });
        // A slower answer to an older search never replaces a newer one's.
        if (mine !== searches) return;
        if (error) {
            results.replaceChildren(el('p', 'admin-error-text', window.usersTabError(error)));
            return;
        }
        if (!data || !data.length) {
            results.replaceChildren(el('p', 'admin-queue-empty-msg', 'Nobody has that display name.'));
            return;
        }
        results.replaceChildren(...data.map(person => {
            const card = el('button', 'user-card', '',
                el('span', 'user-card-head', '', el('strong', '', person.display_name), roleTag(person.role)),
                el('span', 'user-card-meta', `Joined ${month(person.joined_at)}`),
                el('span', 'user-card-meta', editCounts(person)));
            card.type = 'button';
            card.addEventListener('click', () => window.showUser(person.user_id));
            return card;
        }));
        if (data.length === 25) results.append(el('p', 'admin-queue-empty-msg', 'Only the first 25 are listed. Type more of the name.'));
    }

    // --- THEIR CARD ---

    // Their own edits, as review staff may read them: an exact count of each kind, and
    // the pages of the approved ones.
    async function editsOf(userId) {
        const theirs = () => window.supabaseClient.from('pending_revisions');
        const count = async statuses => (await theirs().select('id', { count: 'exact', head: true })
            .eq('author_id', userId).in('status', statuses)).count || 0;
        const [approved, declined, waiting, { data, error }] = await Promise.all([
            count(['approved']), count(['rejected']), count(['pending', 'ticket_open']),
            theirs().select('page_id').eq('author_id', userId).eq('status', 'approved'),
        ]);
        const pages = new Map();
        (data || []).forEach(row => pages.set(row.page_id, (pages.get(row.page_id) || 0) + 1));
        return { approved, declined, waiting, error, pages: [...pages].sort((a, b) => b[1] - a[1]) };
    }

    const box = (title, ...children) => el('section', 'user-pane-box', '', el('h4', '', title), ...children);

    // A voted badge can be taken back by an admin or the owner; one earned by editing
    // comes from the edits.
    function badgeRow(userId, name, id, redraw) {
        const badge = window.SITE_BADGES[id.split(':')[0]];
        const row = el('li', 'pubprofile-badge', '', window.badgeSlot(id, { size: 'medium' }), window.badgeWords(id));
        if (badge.vote && isAdmin()) {
            row.append(button('TAKE BACK', 'regular', async () => {
                if (!(await window.adminConfirm(`Take ${badge.name} back from ${name}?`))) return;
                const { error } = await window.supabaseClient.rpc('take_back_badge', { target_user_id: userId, badge_id: id });
                if (error) { window.adminAlert(window.usersTabError(error)); return; }
                redraw();
            }));
        }
        return row;
    }

    let opened = 0;
    /**
     * Opens somebody's card in the review pane, with any badge vote about them under it.
     * @since v1.4
     */
    window.showUser = async function (userId) {
        const mine = ++opened;
        const pane = $('user-pane');
        window.clearReviewPane();
        resetPreviewState();
        document.body.classList.add('user-pane-open');
        pane.classList.remove('hidden');
        pane.replaceChildren(el('p', 'loading-msg loading-msg-busy', 'Loading...'));
        window.showMobilePreview();

        // Asked again every time: a vote changes what they hold.
        window.__publicProfileCache.delete(userId);
        const [profiles, edits, experts, names, votes, strikes, userPage] = await Promise.all([
            window.fetchPublicProfiles([userId]),
            editsOf(userId),
            window.supabaseClient.rpc('get_user_expert_pages', { target_user_id: userId }),
            window.sitePageNames(),
            window.badgeVoteSections(userId),
            window.loadStrikes(userId),
            window.supabaseClient.rpc('user_page', { p_user_id: userId }),
        ]);
        if (mine !== opened) return;

        const person = profiles.get(userId);
        if (!person) {
            pane.replaceChildren(el('p', 'admin-error-text', 'This account could not be read, or it no longer exists.'));
            return;
        }
        const name = person.display_name;
        $('preview-status-text').textContent = `USER: ${name}`;
        const redraw = () => window.showUser(userId);

        const about = [`Joined ${month(person.joined_at)}.`];
        const expertPages = (experts && experts.data) || [];
        if (expertPages.length) about.push(`Expert of ${expertPages.map(page => page.page_name).join(', ')}.`);
        // A Viewer's public standing is none; review staff read the role itself.
        const head = el('div', 'user-pane-head', '',
            el('h3', '', name), roleTag(strikes.error ? person.standing : strikes.role), el('span', 'user-pane-about', about.join(' ')));

        const pages = edits.error
            ? el('p', 'admin-error-text', window.usersTabError(edits.error))
            : el('ol', 'user-pane-list', '', ...edits.pages.slice(0, MOST_EDITED)
                .map(([id, n]) => el('li', '', '', el('span', '', names[id] || id), el('span', '', String(n)))));
        const held = window.knownBadges(person.badges);
        const badges = held.length
            ? el('ul', 'user-pane-badges', '', ...held.map(id => badgeRow(userId, name, id, redraw)))
            : el('p', '', 'None yet.');

        const form = el('div', 'badge-proposal');
        if (userId !== window.currentUserId) {
            head.append(button('PROPOSE A BADGE', 'purple', () => {
                window.openBadgeProposal(form, { userId, name, held, edits: new Map(edits.pages), names, done: redraw });
            }));
        }
        pane.replaceChildren(head, form,
            el('div', 'user-pane-grid', '',
                box('EDITS', el('p', '', editCounts(edits))),
                box('MOST EDITED', edits.pages.length || edits.error ? pages : el('p', '', 'Nothing yet.'))),
            window.strikeSection(strikes, { userId, name, redraw }),
            box('BADGES', badges),
            box('USER PAGE', ...userPageRow(userPage, { userId, name, handle: person.handle, redraw })),
            ...votes);
    };

    // Whether they have one, a link to it and taking it down, which clear_user_page logs.
    // An empty page is one staff took down, or nobody wrote.
    function userPageRow({ data, error }, { userId, name, handle, redraw }) {
        if (error) return [el('p', 'admin-error-text', window.usersTabError(error))];
        if (!data || !data.desc || !Object.keys(data.desc).length) return [el('p', '', 'None.')];
        const saved = el('p', '', `Saved ${new Date(data.updated_at).toLocaleString()}.`);
        const row = el('div', 'report-card-actions');
        if (handle) {
            const open = el('a', 'btn-sys btn-sys-blue', 'OPEN');
            Object.assign(open, { href: window.profilePageUrl(handle), target: '_blank', rel: 'noopener' });
            row.append(open);
        }
        row.append(button('TAKE DOWN', 'red', async () => {
            const reason = await window.adminPrompt(`Take down ${name}'s User page? Say why, for the log.`, 'TAKE DOWN USER PAGE', 'TAKE DOWN', true);
            if (reason === null || reason === undefined) return;
            const { error: failed } = await window.supabaseClient.rpc('clear_user_page', { target_user_id: userId, reason: reason.trim() || null });
            if (failed) { window.adminAlert(window.usersTabError(failed)); return; }
            redraw();
        }));
        return [saved, row];
    }

    // --- GAME UPDATES: an admin or the owner ---

    async function loadGameUpdates() {
        const list = $('game-update-list');
        const { data, error } = await window.supabaseClient.from('game_updates')
            .select('*').order('released_at', { ascending: false });
        if (error) { list.replaceChildren(el('p', 'admin-error-text', window.usersTabError(error))); return; }
        if (!data.length) { list.replaceChildren(el('p', 'admin-queue-empty-msg', 'None yet, so nobody can earn First Responder.')); return; }
        list.replaceChildren(...data.map(update => el('div', 'game-update', '',
            el('div', '', '', el('strong', '', update.version),
                el('span', 'user-card-meta', new Date(update.released_at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }))),
            button('REMOVE', 'regular', async () => {
                if (!(await window.adminConfirm(`Remove ${update.version}? Anyone who earned First Responder from it alone loses the badge.`))) return;
                const { error: failed } = await window.supabaseClient.rpc('remove_game_update', { update_id: update.id });
                if (failed) window.adminAlert(window.usersTabError(failed));
                loadGameUpdates();
            }))));
    }

    async function addGameUpdate(event) {
        event.preventDefault();
        const version = $('game-update-version');
        const when = $('game-update-time');
        const add = $('game-update-add');
        add.disabled = true;
        const { error } = await window.supabaseClient.rpc('add_game_update', {
            update_version: version.value.trim(),
            // The field holds the reader's own time.
            update_released_at: new Date(when.value).toISOString(),
        });
        add.disabled = false;
        if (error) { window.adminAlert(window.usersTabError(error)); return; }
        version.value = '';
        when.value = '';
        loadGameUpdates();
    }

    /** Fills the Users tab the first time it opens. */
    window.openUsersTab = function () {
        let typing;
        $('user-search').addEventListener('input', () => { clearTimeout(typing); typing = setTimeout(search, 300); });
        $('badge-vote-refresh').addEventListener('click', window.loadBadgeVotes);
        window.loadBadgeVotes();
        if (isAdmin()) {
            $('game-updates').classList.remove('hidden');
            $('game-update-form').addEventListener('submit', addGameUpdate);
            loadGameUpdates();
        }
    };
})();
