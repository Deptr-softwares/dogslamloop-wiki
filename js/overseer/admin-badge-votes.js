/**
 * Badge votes in the Overseer's Users tab: the open ones, proposing a badge for
 * somebody, and a vote's score, buttons and discussion under their card, drawn as a
 * submission's ticket is.
 * @since v1.4
 * @touches badge_votes, propose_badge(), vote_on_badge(), close_badge_vote(),
 *   post_badge_vote_message(), page_data (which pages hold a quality badge),
 *   user_badges.js, usersTabEl and its helpers (admin-users.js)
 * @watch the score a vote needs, and that nobody votes on their own badge, are the
 *   database's rules: the buttons only follow them. What people wrote goes in as text.
 * @see docs/overseer.md
 */
(function () {
    'use strict';

    const NEEDED = 2;
    const $ = id => document.getElementById(id);
    const el = (...args) => window.usersTabEl(...args);
    const button = (...args) => window.usersTabButton(...args);
    const score = vote => vote.supporters.length - vote.opposers.length;
    const signed = n => (n > 0 ? `+${n}` : String(n));
    const badgeName = id => window.SITE_BADGES[id.split(':')[0]].name;
    const nameIn = profiles => id => (id && profiles.get(id) ? profiles.get(id).display_name : 'Deleted user');

    async function openVotes(userId) {
        let query = window.supabaseClient.from('badge_votes').select('*').eq('status', 'open');
        if (userId) query = query.eq('user_id', userId);
        const { data, error } = await query.order('created_at', { ascending: true });
        // A badge from a newer site than this page is left out rather than drawn broken.
        return { votes: (data || []).filter(vote => window.knownBadges([vote.badge]).length), error };
    }

    async function act(name, args, done) {
        const { error } = await window.supabaseClient.rpc(name, args);
        window.loadBadgeVotes();
        // What was typed stays when the database refuses it.
        if (error) window.adminAlert(window.usersTabError(error));
        else done();
    }

    /** The open votes, and how many on the tab. */
    window.loadBadgeVotes = async function () {
        const list = $('badge-vote-list');
        const { votes, error } = await openVotes();
        window.setQueueCount('users', votes.length);
        if (error) { list.replaceChildren(el('p', 'admin-error-text', window.usersTabError(error))); return; }
        if (!votes.length) { list.replaceChildren(el('p', 'admin-queue-empty-msg', 'No open votes.')); return; }

        const name = nameIn(await window.fetchPublicProfiles(votes.flatMap(vote => [vote.user_id, vote.opened_by])));
        list.replaceChildren(...votes.map(vote => {
            const card = el('button', 'user-card user-card-vote', '', window.badgeSlot(vote.badge, { size: 'medium' }),
                el('span', 'user-card-words', '',
                    el('strong', '', `${badgeName(vote.badge)} for ${name(vote.user_id)}`),
                    el('span', 'user-card-meta', `Opened by ${name(vote.opened_by)}, ${timeSince(vote.created_at)}`),
                    el('span', 'user-card-meta', `Score ${signed(score(vote))}, needs +${NEEDED}`)));
            card.type = 'button';
            card.addEventListener('click', () => window.showUser(vote.user_id));
            return card;
        }));
    };

    // The vote buttons, then an admin's way to skip the vote.
    function voteActions(vote, redraw) {
        const me = window.currentUserId;
        if (vote.user_id === me) return [el('span', 'ticket-own-submission-note', 'Cannot vote on your own badge.')];

        const cast = choice => () => act('vote_on_badge', { vote_id: vote.id, choice }, redraw);
        const supports = vote.supporters.includes(me);
        const opposes = vote.opposers.includes(me);
        const rows = [el('div', 'ticket-vote-actions-row', '',
            supports ? button('UN-SUPPORT', 'regular', cast('none')) : button('SUPPORT', 'green', cast('support')),
            opposes ? button('REMOVE OPPOSE', 'regular', cast('none')) : button('OPPOSE', 'yellow', cast('oppose')))];

        if (window.rolesMeet(window.currentUserRoles, 'admin')) {
            const close = (give, question) => async () => {
                if (await window.adminConfirm(question)) act('close_badge_vote', { vote_id: vote.id, give }, redraw);
            };
            rows.push(el('div', 'ticket-vote-actions-row', '',
                button('GIVE NOW', 'green', close(true, `Give ${badgeName(vote.badge)} now, without waiting for the vote?`)),
                button('DECLINE', 'red', close(false, 'Close this vote without giving the badge?'))));
        }
        rows.forEach(row => row.querySelectorAll('button').forEach(b => b.classList.add('ticket-vote-btn')));
        return rows;
    }

    function voteSection(vote, name, pageNames, redraw) {
        const net = score(vote);
        const page = vote.badge.split(':')[1];
        const log = el('div', 'ticket-chat-log');
        if (vote.chat.length) {
            log.append(...vote.chat.map(message => el('div', '', '',
                el('strong', 'ticket-chat-author', `[${new Date(message.at).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}] ${name(message.author_id)}:`),
                ` ${message.text}`)));
        } else {
            log.append(el('span', 'ticket-chat-empty', 'No messages yet.'));
        }

        const input = el('input', 'editor-input ticket-chat-input');
        Object.assign(input, { type: 'text', maxLength: 2000, placeholder: 'Add to discussion...', autocomplete: 'off' });
        input.setAttribute('aria-label', 'Add to discussion');
        const send = () => {
            const text = input.value.trim();
            if (text) act('post_badge_vote_message', { vote_id: vote.id, message_text: text }, redraw);
        };
        input.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); send(); } });

        return el('section', 'ticket-workspace badge-vote', '',
            el('div', 'ticket-left-col', '',
                el('h4', 'ticket-header-title status', `BADGE VOTE: ${badgeName(vote.badge)}`),
                page ? el('p', 'user-card-meta', `For ${pageNames[page] || page}`) : '',
                el('p', `ticket-status-text ${net < 0 ? 'oppose' : 'support'}`, `Net Approval Score: ${signed(net)}`),
                el('p', 'ticket-requirement-text', `Requires +${NEEDED} to give, or -${NEEDED} to close`),
                el('div', 'badge-vote-actions', '', ...voteActions(vote, redraw))),
            el('div', 'ticket-right-col', '',
                el('h4', 'ticket-header-title log', 'DISCUSSION LOG'), log,
                el('div', 'ticket-chat-input-row', '', input, button('SEND', 'blue', send))));
    }

    /** The open votes about one person, each as a ticket, for their card. */
    window.badgeVoteSections = async function (userId) {
        const { votes } = await openVotes(userId);
        if (!votes.length) return [];
        const [profiles, pageNames] = await Promise.all([
            window.fetchPublicProfiles(votes.flatMap(vote => vote.chat.map(message => message.author_id))),
            window.sitePageNames(),
        ]);
        return votes.map(vote => voteSection(vote, nameIn(profiles), pageNames, () => window.showUser(userId)));
    };

    /**
     * The form under PROPOSE A BADGE: which badge, which page for one that goes with a
     * page's badge (with their edits on it), and why.
     * @param form  the empty box on their card it draws in
     */
    window.openBadgeProposal = async function (form, { userId, name, held, edits, names, done }) {
        if (form.childElementCount) { form.replaceChildren(); return; }
        const { data, error } = await window.supabaseClient.from('page_data')
            .select('page_id, quality:desc_data->pageBadges->>quality').not('desc_data->pageBadges->>quality', 'is', null);
        if (error) { window.adminAlert(window.usersTabError(error)); return; }

        const reason = el('input', 'editor-input');
        Object.assign(reason, { type: 'text', maxLength: 2000, placeholder: 'Why do they deserve it?', autocomplete: 'off' });
        reason.setAttribute('aria-label', 'Reason');
        const pageRow = el('div', 'badge-proposal-page');
        const open = button('OPEN VOTE', 'purple', async () => {
            const page = pageRow.querySelector('select');
            open.disabled = true;
            await act('propose_badge', {
                target_user_id: userId,
                badge_id: page ? `${chosen}:${page.value}` : chosen,
                reason: reason.value.trim(),
            }, done);
            open.disabled = false;
        });
        open.disabled = true;

        let chosen = null;
        const pick = (kind) => {
            chosen = kind;
            const needs = window.SITE_BADGES[kind].vote;
            pageRow.replaceChildren();
            open.disabled = false;
            if (needs === true) return;

            const pages = (data || []).filter(row => row.quality === needs && !held.includes(`${kind}:${row.page_id}`))
                .map(row => ({ id: row.page_id, edits: edits.get(row.page_id) || 0 }))
                .sort((a, b) => b.edits - a.edits);
            if (!pages.length) {
                const quality = window.PAGE_BADGES.quality[needs].name;
                pageRow.append(el('p', 'admin-queue-empty-msg', `No page has the ${quality} badge for this one to go with.`));
                open.disabled = true;
                return;
            }
            const select = el('select', 'editor-select');
            select.setAttribute('aria-label', 'Page');
            pages.forEach(({ id, edits: n }) => {
                const option = el('option', '', `${names[id] || id} (${n === 1 ? '1 edit' : `${n} edits`} by ${name})`);
                option.value = id;
                select.append(option);
            });
            pageRow.append(select);
            window.initializeMangaSelects();
        };

        const kinds = Object.keys(window.SITE_BADGES).filter(kind => window.SITE_BADGES[kind].vote);
        const choices = el('div', 'badge-proposal-kinds', '', ...kinds.map(kind => {
            const radio = el('input');
            Object.assign(radio, { type: 'radio', name: 'badge-proposal', value: kind });
            radio.disabled = held.includes(kind);
            radio.addEventListener('change', () => pick(kind));
            return el('label', 'badge-proposal-kind', '', radio, window.badgeSlot(kind, { size: 'medium' }), window.badgeWords(kind));
        }));
        choices.setAttribute('role', 'radiogroup');
        choices.setAttribute('aria-label', 'Badge');

        form.replaceChildren(el('h4', '', `PROPOSE A BADGE FOR ${name}`), choices, pageRow, reason,
            el('div', 'ticket-vote-actions-row', '', open, button('CANCEL', 'regular', () => form.replaceChildren())));
    };
})();
