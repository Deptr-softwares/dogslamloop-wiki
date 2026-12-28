/**
 * MERGE TICKETS: a page's open submissions made into one ticket. Each part any of them
 * changes is one choice, between the live page and each submission's version of that part,
 * the newest picked; the picked parts, as their submissions sent them, are the ticket.
 * Approval's stop for a part somebody else changed meanwhile is the same box.
 * @since v0.4, as part of admin.js, changed v1.5
 * @touches pending_revisions, page_data, submissionEdits and isWholePageSubmission (revision_place.js),
 *   editChangesPage and applyDeltaToData (submission_delta.js), partOfPage and changeWords
 *   (change_words.js, loaded on use), loadQueue (admin-queue.js)
 * @watch a merge ships parts, never a snapshot: a snapshot taken now and applied at approval
 *   would overwrite everything approved meanwhile. It names no scope of its own, so any part
 *   applyDeltaToData writes can be merged.
 * @see docs/overseer.md
 */

const mergeEl = (tag, className, text) => {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text) el.textContent = text;
    return el;
};

// What names the parts and tells their changes, loaded on use.
const loadMergeWords = () => Promise.all(['js/utility/change_words.js', 'js/editor/blocks/block-types.js'].map(window.loadSiteFile));

function setCompilerTitle(pageId) {
    const title = mergeEl('span', 'compiler-title-highlight', String(pageId).toUpperCase());
    const old = document.getElementById('compiler-char-name');
    title.id = 'compiler-char-name';
    old.parentElement.replaceChildren('MERGE COMPILER: ', title);
}

window.openMergeCompiler = async function(pageId) {
    const modal = document.getElementById('compiler-modal-overlay');
    const body = document.getElementById('compiler-modal-body');
    const confirmBtn = document.getElementById('btn-compiler-confirm');

    setCompilerTitle(pageId);
    body.replaceChildren(mergeEl('p', 'compiler-status-text', 'Analyzing revisions and fetching live database...'));
    // No click outside: it holds the choices being made.
    window.openDialog(modal);
    confirmBtn.disabled = true;

    try {
        await loadMergeWords();
    } catch (e) {
        window.adminAlert(`${e.message || e}\nCould not load what is needed to compare the versions.`);
        return;
    }

    const { data: liveData, error: liveErr } = await window.supabaseClient.from('page_data').select('desc_data, frame_data, updated_at').eq('page_id', pageId).single();

    if (liveErr && liveErr.code !== 'PGRST116') {
        window.adminAlert("System Error fetching baseline data: " + liveErr.message);
        return;
    }

    const live = { desc: (liveData && liveData.desc_data) || {}, frame: (liveData && liveData.frame_data) || {} };
    const tickets = window.currentQueueData.filter(r => r.page_id === pageId).sort((a,b) => new Date(a.created_at) - new Date(b.created_at));

    // The same scope and key in two submissions is one choice. A part the live page already
    // says is no choice at all.
    const parts = new Map();
    const whole = [];
    tickets.forEach((ticket, t) => {
        if (window.isWholePageSubmission(ticket)) { whole.push(ticket); return; }
        window.submissionEdits(ticket).forEach((sent, n) => {
            // A singular part's key is 'full', as the editor sends it: a null key broke the diff view.
            const edit = { scope: sent.scope, key: sent.key === null || sent.key === undefined ? 'full' : sent.key, payload: sent.payload };
            if (!window.editChangesPage(edit, live)) return;
            const id = JSON.stringify([edit.scope, edit.key]);
            if (!parts.has(id)) parts.set(id, []);
            parts.get(id).push({ ticket, edit, at: [t, n] });
        });
    });

    const byWho = (ticket) => `By ${ticket.author_name || 'Contributor'} (${new Date(ticket.created_at).toLocaleDateString()})`;
    const wholeNotes = whole.map(ticket => mergeEl('p', 'compiler-clash-words', `${byWho(ticket)}: This is a whole-page submission, so it can't be merged.`));

    if (parts.size === 0) {
        body.replaceChildren(mergeEl('p', 'compiler-empty-text', 'No mergeable changes detected in these tickets. They may be functionally identical to the live database.'), ...wholeNotes);
        return;
    }

    const choices = [...parts.values()].map(versions => {
        const newest = versions[versions.length - 1].edit;
        const words = window.partOfPage(newest.scope, newest.key, live, newest.payload).words;
        const select = mergeEl('select', 'editor-select compiler-select');
        select.setAttribute('aria-label', words);
        const discard = new Option('[DISCARD] Keep current live data', 'live');
        discard.className = 'compiler-discard-option';
        select.append(discard, ...versions.map((v, i) => new Option(`[MERGE] ${byWho(v.ticket)}`, String(i))));
        select.value = String(versions.length - 1);

        const card = mergeEl('div', 'compiler-conflict-card');
        card.append(
            mergeEl('div', 'compiler-conflict-title', words),
            ...versions.map(v => mergeEl('p', 'compiler-clash-words', `${byWho(v.ticket)}: ${window.changeWords(v.edit, live)}`)),
            select);
        return { versions, select, card };
    });

    body.replaceChildren(
        mergeEl('p', 'compiler-instructions', 'Select the version to keep for each modified section. The compiler will merge your selections into a single unified ticket.'),
        ...wholeNotes,
        ...choices.map(c => c.card));
    confirmBtn.disabled = false;
    confirmBtn.textContent = "CREATE MERGED TICKET";

    confirmBtn.onclick = async () => {
        if (!(await window.adminConfirm(`Compile these selections into a single unified ticket for review?`))) return;

        const picked = choices.filter(c => c.select.value !== 'live').map(c => c.versions[Number(c.select.value)]);
        if (picked.length === 0) {
            modal.close();
            window.adminAlert("No tickets were selected. All conflicts were set to keep Live Data.");
            return;
        }

        confirmBtn.disabled = true;
        confirmBtn.textContent = "COMPILING...";

        // Oldest submission first, each in the order it sent its parts: what approving them
        // one after another would write.
        picked.sort((a, b) => a.at[0] - b.at[0] || a.at[1] - b.at[1]);
        const batch = picked.map(v => v.edit);
        const chosenTickets = tickets.filter(t => picked.some(v => v.ticket === t));
        const masterTicket = chosenTickets[chosenTickets.length - 1];
        const otherTicketIds = chosenTickets.filter(t => t.id !== masterTicket.id).map(t => t.id);

        // One person's parts stay theirs: the credit and the approval's notice.
        const oneAuthor = new Set(chosenTickets.map(t => t.author_id || t.author_name)).size === 1;
        const contributors = [...new Set(chosenTickets.map(t => t.author_name))];

        // Every contributor's changelog and evidence carry through, attributed.
        const CONFIDENCE_RANK = { low: 0, medium: 1, high: 2 };
        const qaSources = chosenTickets.map(t => ({
            name: t.author_name || 'Contributor',
            qa: t.qa_metadata || {}
        }));

        // The parts its author was told about at Submit have been picked against the live
        // page now, so approval does not ask about them again.
        const ownQa = { ...(masterTicket.qa_metadata || {}) };
        delete ownQa.both_changed;

        const mergedQa = () => ({
            changelog: [
                `System Merge: unified edits from ${contributors.length} contributor${contributors.length === 1 ? '' : 's'}.`,
                ...qaSources.map(s => `--- ${s.name} ---\n${s.qa.changelog || '(no changelog provided)'}`)
            ].join('\n\n'),
            // The lowest confidence of its sources: a merge is only as sure as its least sure part.
            confidence: qaSources.reduce((lowest, s) => {
                const rank = CONFIDENCE_RANK[s.qa.confidence];
                if (rank === undefined) return lowest;
                return (lowest === null || rank < CONFIDENCE_RANK[lowest]) ? s.qa.confidence : lowest;
            }, null) || 'medium',
            evidence: qaSources
                .filter(s => s.qa.evidence)
                .map(s => `--- ${s.name} ---\n${s.qa.evidence}`)
                .join('\n\n'),
        });

        const { newDesc, newFrame } = window.applyDeltaToData(live.desc, live.frame, 'multi', 'batch', batch);
        const payload = {
            // The editor's fallback shape; delta_payload is what applies.
            desc_data: newDesc,
            frame_data: newFrame,
            is_delta: true,
            target_scope: 'multi',
            target_key: 'batch',
            delta_payload: batch,
            // Every pick was made against the live page as it is now, so the ticket starts here.
            based_on: (liveData && liveData.updated_at) || null,
            status: 'ticket_open',
            qa_metadata: chosenTickets.length === 1 ? ownQa : mergedQa(),
            ...(oneAuthor ? {} : { author_id: window.currentUserId, author_name: `Staff Merge (Credits: ${contributors.join(', ')})` }),
        };

        const { error: updateError } = await window.supabaseClient.from('pending_revisions').update(payload).eq('id', masterTicket.id);

        if (updateError) {
            window.adminAlert("Merge Failed: " + updateError.message);
            confirmBtn.disabled = false;
            confirmBtn.textContent = "CREATE MERGED TICKET";
            return;
        }

        if (otherTicketIds.length > 0) {
            const { error: deleteError } = await window.supabaseClient.from('pending_revisions').delete().in('id', otherTicketIds);
            if (deleteError) window.adminAlert(`The merged ticket was saved, but the tickets merged into it are still in the queue: ${deleteError.message}`);
        }

        modal.close();
        window.showToast(`Successfully merged ${chosenTickets.length} ticket${chosenTickets.length === 1 ? '' : 's'}!`);

        resetPreviewState();
        loadQueue();
    };
};

/**
 * Approval's stop when somebody else changed a part of a submission after it began: MERGE
 * TICKETS' box with each such part, what the live page changed in it since, what the
 * submission changes, and a pick between the two. Nothing is picked for the reviewer.
 * @since v1.4
 * @param {Object} rev the submission
 * @param {Array} clashing its changes to ask about, { scope, key, payload } each
 * @param {Object} base { desc, frame } where it began, whole; live the same, now
 * @returns {Promise<Array|null>} the changes to leave out, keeping the live version; null
 *   when the box is closed
 * @watch the words come from change_words.js, loaded on use with the Block names it reads
 */
window.pickClashingParts = async function (rev, clashing, base, live) {
    const modal = document.getElementById('compiler-modal-overlay');
    const body = document.getElementById('compiler-modal-body');
    const confirmBtn = document.getElementById('btn-compiler-confirm');
    try {
        await loadMergeWords();
    } catch (e) {
        window.adminAlert(`${e.message || e}\nCould not load what is needed to compare the versions.`);
        return null;
    }

    setCompilerTitle(rev.page_id);

    const when = new Date(rev.created_at).toLocaleDateString();
    const picks = clashing.map((edit) => {
        const words = window.partOfPage(edit.scope, edit.key, live, edit.payload).words;
        const theirs = { scope: edit.scope, key: edit.key, payload: window.deltaPartValue(live, edit) };
        const select = mergeEl('select', 'editor-select compiler-select');
        select.setAttribute('aria-label', words);
        const discard = new Option('[DISCARD] Keep current live data', 'live');
        discard.className = 'compiler-discard-option';
        select.append(new Option('Pick a version', ''), discard, new Option(`[MERGE] By ${rev.author_name || 'Contributor'} (${when})`, 'edit'));
        const card = mergeEl('div', 'compiler-conflict-card');
        card.append(
            mergeEl('div', 'compiler-conflict-title', words),
            mergeEl('p', 'compiler-clash-words', `On the live page since: ${window.changeWords(theirs, base)}`),
            mergeEl('p', 'compiler-clash-words', `This edit: ${window.changeWords(edit, live)}`),
            select);
        return { card, select };
    });
    body.replaceChildren(
        mergeEl('p', 'compiler-instructions', `Other editors changed ${clashing.length === 1 ? 'this part' : 'these parts'} of this page after this edit was submitted. Pick a version of each part to keep.`),
        ...picks.map(p => p.card));

    const ready = () => { confirmBtn.disabled = picks.some(p => !p.select.value); };
    picks.forEach(p => p.select.addEventListener('change', ready));
    confirmBtn.textContent = 'MERGE TO LIVE';
    ready();

    return new Promise((resolve) => {
        let left = null;
        confirmBtn.onclick = () => {
            left = clashing.filter((edit, i) => picks[i].select.value === 'live');
            modal.close();
        };
        if (!window.openDialog(modal, { onClose: () => resolve(left) })) resolve(null);
    });
};
