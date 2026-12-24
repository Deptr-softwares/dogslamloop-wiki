/**
 * Report issue: the box a reader tells the review team what is wrong with a page from,
 * signed in or not. Loaded the first time its button is pressed (discussionPageRow,
 * page_banners.js).
 * @since v1.4
 * @touches report_page_issue(), supabaseClient.auth, openAuthModal, openDialog, showToast
 * @watch the database refuses what this box would: a reason that is not on the list, an
 *   empty or long note, a second open report from one person, and too many signed-out
 *   ones. Its message is shown as it comes.
 * @see docs/discussions.md
 */
(function () {
    'use strict';

    const REASONS = [['outdated', 'Outdated'], ['wrong', 'Wrong'], ['broken', 'Broken media or link'], ['missing', 'Missing content'], ['other', 'Other']];
    const NOTE_LIMIT = 500;

    const make = (tag, attrs = {}, text = '') => {
        const el = document.createElement(tag);
        Object.entries(attrs).forEach(([name, value]) => el.setAttribute(name, value));
        if (text) el.textContent = text;
        return el;
    };

    let box = null;
    function reportBox() {
        if (box) return box;
        box = make('dialog', { class: 'site-dialog page-report', 'aria-labelledby': 'page-report-title' });
        const reason = make('select', { class: 'editor-select', id: 'page-report-reason' });
        REASONS.forEach(([value, label]) => reason.append(new Option(label, value)));
        const note = make('textarea', { class: 'editor-input', id: 'page-report-note', maxlength: String(NOTE_LIMIT), rows: '4' });
        const signIn = make('div', { class: 'page-report-signin', hidden: '' });
        const signInButton = make('button', { type: 'button', class: 'btn-sys btn-sys-regular' }, 'SIGN IN');
        signIn.append(make('p', {}, 'There is a limit on anonymous reports. I would like you to sign in to report instead, if possible.'), signInButton);
        const status = make('p', { class: 'page-report-status', role: 'status' });
        const send = make('button', { type: 'button', class: 'btn-sys btn-sys-blue', id: 'page-report-send' }, 'SEND');
        box.append(
            make('div', { class: 'dialog-header' }),
            make('div', { class: 'dialog-body' }),
            make('div', { class: 'dialog-footer' }),
        );
        box.querySelector('.dialog-header').append(make('h3', { id: 'page-report-title' }, 'REPORT AN ISSUE'));
        box.querySelector('.dialog-body').append(
            make('label', { class: 'page-report-label', for: 'page-report-reason' }, 'What is wrong?'), reason,
            make('label', { class: 'page-report-label', for: 'page-report-note' }, 'Details'), note,
            signIn, status);
        box.querySelector('.dialog-footer').append(make('button', { type: 'button', class: 'btn-sys btn-sys-regular', 'data-dialog-close': '' }, 'CANCEL'), send);
        document.body.appendChild(box);

        signInButton.addEventListener('click', () => {
            box.close();
            if (typeof window.openAuthModal === 'function') window.openAuthModal();
        });
        send.addEventListener('click', async () => {
            const words = note.value.trim();
            if (!words) { status.textContent = 'Say what is wrong first.'; note.focus(); return; }
            send.disabled = true;
            status.textContent = 'Sending...';
            const { data, error } = await window.supabaseClient.rpc('report_page_issue', {
                p_page_id: box.dataset.pageId, p_reason: reason.value, p_note: words,
            });
            send.disabled = false;
            if (error) { status.textContent = error.message || 'Could not send that report.'; return; }
            box.close();
            note.value = '';
            window.showToast(data || 'Sent.');
        });
        return box;
    }

    /**
     * Opens the box for a page.
     * @since v1.4
     */
    window.openPageReport = async function (pageId) {
        if (!window.supabaseClient || !pageId) return;
        const dialog = reportBox();
        if (dialog.open) return;
        dialog.dataset.pageId = pageId;
        dialog.querySelector('.page-report-status').textContent = '';
        const { data } = await window.supabaseClient.auth.getSession();
        dialog.querySelector('.page-report-signin').hidden = !!(data && data.session);
        window.openDialog(dialog);
        dialog.querySelector('#page-report-reason').focus();
    };
})();
