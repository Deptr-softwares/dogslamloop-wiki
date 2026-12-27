/**
 * The Edit Conflict Check: Submit's own list of edits against the queue's, from
 * get_open_submission_scopes, since an editor cannot read others' submissions (it says
 * where, who and when, never what). Two edits clash when they name the same scope and key,
 * a character state's wrapping included. A whole-page upload clashes with everything.
 * @since v1.1, as part of editor-config.js
 * @touches get_open_submission_scopes, collectEditorDeltas (editor-core.js), partOfPage
 *   (change_words.js)
 * @watch loaded with change_words.js when Config's CHECK FOR CONFLICTS is pressed
 * @see docs/editor.md
 */
window.runConflictCheck = async function (out, btn) {
    const hint = (text) => {
        const p = document.createElement('p');
        p.className = 'config-option-hint';
        p.textContent = text;
        return p;
    };
    const say = (text) => out.replaceChildren(hint(text));
    const pageId = window.currentEditorCharId;
    if (!pageId || !window.supabaseClient || typeof window.collectEditorDeltas !== 'function') {
        say('The check is not available on this page.');
        return;
    }
    if (!window.currentGlobalUserId) {
        say('Sign in to check.');
        return;
    }

    btn.disabled = true;
    say('Checking...');
    try {
        // What is being typed counts, as Submit flushes first.
        if (typeof window.triggerManualSync === 'function') await window.triggerManualSync();
        const mine = await window.collectEditorDeltas();
        if (!mine.length) {
            say('You have no unsent edits on this page, so nothing can clash with them.');
            return;
        }

        const { data, error } = await window.supabaseClient.rpc('get_open_submission_scopes', { p_page_id: pageId });
        if (error) {
            say(`Could not check: ${error.message || 'the request failed'}.`);
            return;
        }

        const page = { desc: window.editorMasterDescData, frame: window.editorMasterFrameData };
        // Never the submission being edited, against itself.
        const rows = (Array.isArray(data) ? data : []).filter(r => r && r.revision_id !== window.activeEditTicketId);
        const subs = new Map();
        rows.forEach(r => {
            if (!subs.has(r.revision_id)) subs.set(r.revision_id, { who: r.author_name || 'Anonymous', when: r.created_at, mine: !!r.is_mine, parts: [] });
            const clashes = r.scope == null || mine.some(d => d.scope === r.scope && d.key === r.key);
            const part = window.partOfPage(r.scope, r.key, page).words;
            if (clashes && !subs.get(r.revision_id).parts.includes(part)) subs.get(r.revision_id).parts.push(part);
        });

        const clashing = [...subs.values()].filter(s => s.parts.length);
        if (!subs.size) {
            say('No submissions are waiting for review on this page.');
            return;
        }
        if (!clashing.length) {
            say(`${subs.size} submission${subs.size === 1 ? ' is' : 's are'} waiting for review on this page, and none of them changes what you changed.`);
            return;
        }

        const when = (t) => { const d = new Date(t); return isNaN(d) ? '' : d.toLocaleString(); };
        const list = document.createElement('ul');
        list.className = 'config-conflict-list';
        list.append(...clashing.map((s) => {
            const item = document.createElement('li');
            item.setAttribute('data-conflict-item', '');
            const who = document.createElement('strong');
            who.textContent = s.who;
            item.append(who, `${s.mine ? ' (you)' : ''}, sent ${when(s.when)}: ${s.parts.join(', ')}`);
            return item;
        }));
        out.replaceChildren(hint(`${clashing.length === 1 ? 'This submission changes' : `These ${clashing.length} submissions change`} the same part as your edits:`), list);
    } catch (e) {
        say(`Could not check: ${e.message || e}.`);
    } finally {
        btn.disabled = false;
    }
};
