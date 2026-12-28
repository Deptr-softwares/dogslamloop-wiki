/**
 * Strikes on somebody's card in the Overseer's Users tab: their live strikes, each with
 * TAKE BACK for whoever gave it and for an admin or the owner; + STRIKE by hand (1, or 3
 * for a very severe offense), MAKE VIEWER and LIFT VIEWER for an admin or the owner.
 * Loaded with the tab (admin-core.js).
 * @since v1.5
 * @touches live_strikes(), strike_standing(), give_strike(), take_back_strike(),
 *   make_viewer(), lift_viewer(), usersTabEl and its helpers (admin-users.js),
 *   adminConfirm and adminAlert (admin-core.js)
 * @watch who may do what is the database's rule: the buttons only follow it, and MAKE
 *   VIEWER and LIFT VIEWER show only when strike_standing() gives no reason against
 *   them (a Viewer set in the owner tools is lifted there). A reason is somebody
 *   else's text: textContent throughout.
 * @see docs/overseer.md
 */
(function () {
    'use strict';

    const el = (...args) => window.usersTabEl(...args);
    const button = (...args) => window.usersTabButton(...args);
    const rpc = (name, args) => window.supabaseClient.rpc(name, args);
    const isAdmin = () => window.rolesMeet(window.currentUserRoles, 'admin');
    const day = iso => new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
    // given_for is written to sit inside a sentence ("a submission to BOOMCAT").
    const capital = text => text.charAt(0).toUpperCase() + text.slice(1);

    async function act(call, redraw) {
        const { error } = await call();
        if (error) { window.adminAlert(window.usersTabError(error)); return; }
        redraw();
    }

    function strikeRow(strike, name, redraw) {
        const row = el('li', 'user-strike', '',
            el('span', 'user-strike-words', '',
                el('span', '', `${capital(strike.given_for)}: ${strike.reason}`),
                el('span', 'user-card-meta', `By ${strike.given_by_name || 'Deleted user'}. Expires ${day(strike.expires_at)}.`)));
        if (strike.given_by === window.currentUserId || isAdmin()) {
            row.append(button('TAKE BACK', 'regular', async () => {
                if (!(await window.adminConfirm(`Take this strike back from ${name}?`))) return;
                act(() => rpc('take_back_strike', { p_strike_id: strike.id }), redraw);
            }));
        }
        return row;
    }

    function strikeForm(userId, redraw) {
        const form = el('form', 'user-strike-form');
        form.hidden = true;
        const reason = document.createElement('input');
        reason.type = 'text';
        reason.className = 'editor-input';
        reason.maxLength = 300;
        reason.placeholder = 'Reason (they are told)';
        reason.setAttribute('aria-label', 'Reason');
        const count = document.createElement('select');
        count.className = 'editor-input editor-select';
        count.setAttribute('aria-label', 'How many');
        count.append(new Option('1 strike', '1'), new Option('3 strikes (a very severe offense)', '3'));
        const give = el('button', 'btn-sys btn-sys-red', 'GIVE');
        give.type = 'submit';
        form.append(reason, count, give);
        form.addEventListener('submit', async (event) => {
            event.preventDefault();
            if (!reason.value.trim()) { reason.focus(); return; }
            give.disabled = true;
            await act(() => rpc('give_strike', {
                p_kind: 'rules', p_user_id: userId, p_reason: reason.value.trim(), p_count: Number(count.value),
            }), redraw);
            give.disabled = false;
        });
        return form;
    }

    /**
     * Somebody's live strikes and standing, asked beside the rest of their card.
     * @since v1.5
     */
    window.loadStrikes = async function (userId) {
        const [live, standing] = await Promise.all([
            rpc('live_strikes', { p_user_ids: [userId] }),
            rpc('strike_standing', { p_user_id: userId }),
        ]);
        const row = (standing.data || [])[0] || {};
        return {
            error: live.error || standing.error, strikes: live.data || [], role: row.account_role,
            refusal: row.make_viewer_refusal, liftRefusal: row.lift_viewer_refusal,
        };
    };

    /**
     * The STRIKES box on somebody's card, from what loadStrikes() read.
     * @since v1.5
     */
    window.strikeSection = function ({ error, strikes, refusal, liftRefusal }, { userId, name, redraw }) {
        const box = el('section', 'user-pane-box user-strikes', '', el('h4', '', 'STRIKES'));
        if (error) {
            box.append(el('p', 'admin-error-text', window.usersTabError(error)));
            return box;
        }
        box.append(el('p', '', `Strikes: ${strikes.length} of 3`));
        if (strikes.length) box.append(el('ul', 'user-pane-list', '', ...strikes.map(strike => strikeRow(strike, name, redraw))));

        if (!isAdmin() || userId === window.currentUserId) return box;
        const form = strikeForm(userId, redraw);
        const actions = el('div', 'user-strike-actions', '', button('+ STRIKE', 'red', () => {
            form.hidden = !form.hidden;
            if (!form.hidden) form.querySelector('input').focus();
        }));
        if (refusal === null) {
            actions.append(button('MAKE VIEWER', 'red', async () => {
                if (!(await window.adminConfirm(`Make ${name} a Viewer? They can still read, but cannot submit or post until it is lifted.`))) return;
                act(() => rpc('make_viewer', { p_user_id: userId }), redraw);
            }));
        }
        if (liftRefusal === null) {
            actions.append(button('LIFT VIEWER', 'green', async () => {
                if (!(await window.adminConfirm(`Lift ${name}'s Viewer? They get back the role they had.`))) return;
                act(() => rpc('lift_viewer', { p_user_id: userId }), redraw);
            }));
        }
        box.append(actions, form);
        return box;
    };
})();
