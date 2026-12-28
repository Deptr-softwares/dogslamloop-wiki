/**
 * What a reviewer does to the open revision: INTERCEPT & EDIT, approve (MERGE TO
 * LIVE or FORCE APPROVE), reject or withdraw, OPEN TICKET and REQUEST CHANGES.
 * @since v0.4, as part of admin.js
 * @touches pending_revisions, page_data (archived to page_history by its trigger),
 *   user_notifications, applyDeltaToData (submission_delta.js), buildPageUrl and
 *   registeredPageType (site_utils.js), adminPrompt (admin-core.js), give_strike()
 * @watch the page kind written to a live row comes from the page list, never the
 *   submission's page_type. A notification is skipped for an anonymized author
 *   (author_id NULL). RLS decides who may write; the buttons only decide what shows.
 * @see docs/overseer.md
 */

window.editCurrentTicket = async function() {
    if(!window.activePreviewRevId) return;
    const rev = window.currentQueueData.find(r => r.id === window.activePreviewRevId);
    if(!rev) return;

    if(!(await adminConfirm("Intercept this submission? This will open the Editor so you can modify the contributor's text directly."))) return;

    // The editor needs &type=, or it opens every page as a character. The kind comes
    // from the page list, not the submission's page_type.
    const pageType = (await window.registeredPageType(rev.page_id)) || 'character';
    let url = `edit.html?char=${encodeURIComponent(rev.page_id)}`
        + `&type=${encodeURIComponent(pageType)}`
        + `&editTicket=${encodeURIComponent(rev.id)}`;

    // The tab the reviewer is reading: a merged ticket spans several scopes, so no
    // single tab can be derived.
    const activeTabBtn = document.querySelector('#preview-tab-nav .btn-manga.active');
    const activeTab = activeTabBtn ? activeTabBtn.id.replace('nav-', '') : null;
    if (activeTab) url += `&tab=${encodeURIComponent(activeTab)}`;

    // And the state they are reading, so corrections land in it. A mode-scoped
    // ticket still overrides this in editor-modes.js.
    if (window.activePreviewMode) url += `&mode=${encodeURIComponent(window.activePreviewMode)}`;

    // A single-move ticket keeps its deep link to the move.
    if (rev.is_delta && rev.target_scope === 'move' && rev.target_key) {
        const [moveTab, moveId] = rev.target_key.split('::');
        if (moveTab === activeTab && moveId) url += `&move=${encodeURIComponent(moveId)}`;
    }

    window.open(url, '_blank');
};

/**
 * The parts of a submission approval writes: every one, unless somebody else changed one of
 * them on the live page after the submission began, or its author was told so at Submit.
 * The reviewer picks for each of those in MERGE TICKETS' box. Resolves to { edits, kept,
 * liveAt }, the edits to write, those left out and the live page's time when picked; or null
 * when the reviewer closes the box or the page cannot be read.
 * @since v1.4
 * @watch a submission sent before based_on existed has none, and is written whole as before
 */
async function partsToMerge(rev) {
    const edits = window.submissionEdits(rev);
    const whole = { edits, kept: [], liveAt: null };
    if (!rev.based_on || !edits.length) return whole;

    const [now, then] = await Promise.all([
        window.supabaseClient.from('page_data').select('desc_data, frame_data, updated_at').eq('page_id', rev.page_id).maybeSingle(),
        window.supabaseClient.rpc('get_page_as_of', { p_page_id: rev.page_id, p_at: rev.based_on }),
    ]);
    const failed = now.error || then.error;
    if (failed) {
        window.adminAlert(`${failed.message}\nCould not read what changed on the page since this edit began.`);
        return null;
    }
    if (!now.data || !then.data) return whole;

    const live = { desc: now.data.desc_data || {}, frame: now.data.frame_data || {} };
    const base = { desc: then.data.desc_data || {}, frame: then.data.frame_data || {} };
    const meanwhile = window.editsChangedMeanwhile(edits, base, live);
    const told = (rev.qa_metadata || {}).both_changed;
    const named = (edit) => Array.isArray(told) && told.some(t => t && t.scope === edit.scope && t.key === edit.key);
    const clashing = edits.filter(e => meanwhile.includes(e) || (named(e) && window.editChangesPage(e, live)));
    if (!clashing.length) return whole;

    const kept = await window.pickClashingParts(rev, clashing, base, live);
    if (kept === null) return null;
    return { edits: edits.filter(e => !kept.includes(e)), kept, liveAt: now.data.updated_at };
}

async function approveCurrentPreview() {
    if(!window.activePreviewRevId) return;

    const revData = window.currentQueueData.find(r => r.id === window.activePreviewRevId);

    // Before the staff note, so a reviewer who has to pick a part first is asked nothing twice.
    const parts = await partsToMerge(revData);
    if (!parts) return;
    if (!parts.edits.length && parts.kept.length) {
        window.adminAlert('Wait, what? Why did you keep all the live versions? There\'s nothing for this submission then!!');
        return;
    }

    const msg = window.rolesMeet(window.currentUserRoles, 'admin')
        ? "Provide an optional staff note (or leave blank to force merge immediately):"
        : "Provide an optional staff note for the author (or leave blank):";

    const approvalNote = await window.adminPrompt(msg, "APPROVE REVISION", "MERGE TICKET", false, "Optional note for the author, e.g. what you verified...");
    if (approvalNote === null) return;

    const finalNote = approvalNote.trim() !== '' ? approvalNote.trim() : "Approved and merged.";

    let finalDesc = {};
    let finalFrame = {};

    const { data: freshLive, error: freshErr } = await window.supabaseClient
        .from('page_data').select('*').eq('page_id', revData.page_id).single();

    if (freshErr && freshErr.code !== 'PGRST116') {
        window.adminAlert("Fetch Failed: " + freshErr.message);
        return;
    }
    // Picked against the page as it was then: a change since is picked for again.
    if (parts.liveAt && freshLive && freshLive.updated_at !== parts.liveAt) {
        window.adminAlert('This page was changed while you were picking this and that. Approve again to see what was changed.');
        return;
    }

    // Written onto the live row, so from the page list, then the live row, never the
    // submission's page_type.
    const pageType = (await window.registeredPageType(revData.page_id))
        || (freshLive && freshLive.page_type) || 'character';

    // trigger_archive_page_before_update keeps the old version in page_history.

    const liveDesc = freshLive ? freshLive.desc_data : {};
    const liveFrame = freshLive ? freshLive.frame_data : {};

    if (revData.is_delta) {
        const { newDesc, newFrame } = parts.kept.length
            ? window.applyDeltaToData(liveDesc, liveFrame, 'multi', 'batch', parts.edits)
            : window.applyDeltaToData(liveDesc, liveFrame, revData.target_scope, revData.target_key, revData.delta_payload);
        finalDesc = newDesc;
        finalFrame = newFrame;
    } else {
        finalDesc = revData.desc_data || {};
        finalFrame = revData.frame_data || {};
    }

    const livePayload = {
        page_id: revData.page_id,
        page_type: pageType,
        desc_data: finalDesc,
        frame_data: finalFrame,
        last_editor_name: window.currentUsername
    };

    const { error: liveError } = await window.supabaseClient.from('page_data').upsert([livePayload], { onConflict: 'page_id' });
    if (liveError) { window.adminAlert("Merge Failed: " + liveError.message); return; }

    const updatedQA = revData.qa_metadata || {};
    updatedQA.reviewed_by = window.currentUsername;

    if (approvalNote.trim() !== '') {
        updatedQA.changelog = (updatedQA.changelog || '') + `\n\n[Staff Note: ${finalNote}]`;
    }

    // A part left out is left out of the record too, so History and My Submissions say what
    // was merged.
    await window.supabaseClient.from('pending_revisions').update({
        status: 'approved',
        qa_metadata: updatedQA,
        ...(parts.kept.length ? { target_scope: 'multi', target_key: 'batch', delta_payload: parts.edits } : {}),
    }).eq('id', window.activePreviewRevId);

    // The notification's link is clicked days later, so it is the page's real path.
    await window.primePageUrlIndex();
    const pageUrl = window.buildPageUrl(revData.page_id, pageType);

    // No author left to notify once an account is anonymized (author_id NULL).
    if (revData.author_id) await window.supabaseClient.from('user_notifications').insert([{
        user_id: revData.author_id,
        message: `Your revision for "${revData.page_id.toUpperCase()}" has been approved! Staff Note: "${finalNote}"`,
        link: pageUrl
    }]);

    window.showToast("Revision approved and merged to live database!");
    resetPreviewState(); loadQueue();
}

async function rejectCurrentPreview() {
    if(!window.activePreviewRevId) return;
    const revData = window.currentQueueData.find(r => r.id === window.activePreviewRevId);

    const isSelfWithdraw = (revData.author_id === window.currentUserId);
    let finalReason = "Withdrawn by author.";
    const updatedQA = revData.qa_metadata || {};
    // give_strike's rules, so the tick is not offered where it would be refused: review
    // staff only, an author with an account, and never a Staff Merge, whose author is the
    // staff member who merged it (the name admin-merge-compiler.js writes).
    const strike = !isSelfWithdraw && !!revData.author_id
        && !String(revData.author_name || '').startsWith('Staff Merge (')
        && window.rolesMeet(window.currentUserRoles, 'reviewer') ? { kind: 'submission' } : null;

    if (!isSelfWithdraw) {
        const reason = await window.adminPrompt(`Please provide a reason for declining this ${revData.page_id.toUpperCase()} revision:`, "REJECT REVISION", "DECLINE TICKET", true, "Explain why this revision was declined...", { strike });
        if (reason === null) return;
        finalReason = reason === '' ? 'No specific reason provided.' : reason;
        updatedQA.reviewed_by = window.currentUsername;
    } else {
        if(!(await window.adminConfirm("Withdraw your own submission?"))) return;
    }
    updatedQA.rejection_reason = finalReason;

    // A status, not a delete, so the submission and its discussion stay.
    const { error: updateError } = await window.supabaseClient.from('pending_revisions').update({
        status: isSelfWithdraw ? 'withdrawn' : 'rejected',
        qa_metadata: updatedQA
    }).eq('id', window.activePreviewRevId);

    if (updateError) {
        window.adminAlert("Error: Failed to update the revision's status.");
        return;
    }

    // The notification's link is clicked days later, so it is the page's real path.
    await window.primePageUrlIndex();
    // No kind passed: the submission's page_type is only its word.
    const pageUrl = window.buildPageUrl(revData.page_id);

    // Skipped for an anonymized author.
    if (revData.author_id) await window.supabaseClient.from('user_notifications').insert([{
        user_id: revData.author_id,
        message: `Your revision for "${revData.page_id.toUpperCase()}" was declined. Staff Note: "${finalReason}"`,
        link: pageUrl
    }]);

    // After the decline, which stands on its own: a strike that fails is said, not undone.
    if (strike && strike.ticked) {
        const { error: strikeError } = await window.supabaseClient.rpc('give_strike', {
            p_kind: 'submission', p_target_id: revData.id, p_reason: finalReason,
        });
        if (strikeError) window.adminAlert(`The revision was declined, but the strike was not given: ${strikeError.message}`);
    }

    window.showToast("Revision declined and author notified.");
    resetPreviewState();
    loadQueue();
}

async function openTicketCurrentPreview() {
    if(!window.activePreviewRevId) return;
    if(!(await adminConfirm("Open a discussion ticket for this revision?"))) return;

    const revData = window.currentQueueData.find(r => r.id === window.activePreviewRevId);

    await window.supabaseClient.from('pending_revisions').update({ status: 'ticket_open' }).eq('id', window.activePreviewRevId);

    if (revData && revData.author_id && revData.author_id !== window.currentUserId) {
        await window.supabaseClient.from('user_notifications').insert([{
            user_id: revData.author_id,
            message: `Staff opened a discussion on your "${revData.page_id.toUpperCase()}" revision. Check My Submissions to follow along.`,
            link: 'submissions.html'
        }]);
    }

    await loadQueue();

    await previewRevision(window.activePreviewRevId);

    setTimeout(() => {
        const workspace = document.getElementById('ticket-workspace');
        if (workspace && !workspace.classList.contains('hidden')) {
            workspace.scrollIntoView({ behavior: window.scrollMotion(), block: 'center' });

            workspace.style.transition = 'box-shadow 0.3s ease';
            workspace.style.boxShadow = '0 0 20px var(--accent-blue)';
            setTimeout(() => { workspace.style.boxShadow = '0 4px 6px hsla(0, 0%, 0%, 0.3)'; }, 800);
        }
    }, 150);
}

/**
 * REQUEST CHANGES: written feedback to the author, which opens the ticket if it
 * is not open yet.
 * @watch its message carries type 'changes_requested', which renderTicketWorkspace
 *   draws apart; older messages have no type
 */
async function requestChanges() {
    if (!window.activePreviewRevId) return;
    const rev = window.currentQueueData.find(r => r.id === window.activePreviewRevId);
    if (!rev) return;

    const note = await window.adminPrompt("What changes would you like the author to make?", "REQUEST CHANGES", "SEND REQUEST", false, "Describe what needs changing before this can be approved...");
    if (note === null || note.trim() === '') return;

    if (rev.status !== 'ticket_open') {
        await window.supabaseClient.from('pending_revisions').update({ status: 'ticket_open' }).eq('id', rev.id);
        rev.status = 'ticket_open';
    }

    const { data: liveRev, error: fetchErr } = await window.supabaseClient.from('pending_revisions').select('ticket_chat').eq('id', rev.id).single();
    const currentChat = (!fetchErr && liveRev.ticket_chat) ? liveRev.ticket_chat : [];

    const newMessage = { author: window.currentUsername, text: note.trim(), timestamp: Date.now(), type: 'changes_requested' };
    const newChat = [...currentChat, newMessage];

    const { error } = await window.supabaseClient.from('pending_revisions').update({ ticket_chat: newChat }).eq('id', rev.id);
    if (error) { window.adminAlert("Failed to send request: " + error.message); return; }

    rev.ticket_chat = newChat;

    await loadQueue();
    await previewRevision(window.activePreviewRevId);

    setTimeout(() => {
        const workspace = document.getElementById('ticket-workspace');
        if (workspace && !workspace.classList.contains('hidden')) {
            workspace.scrollIntoView({ behavior: window.scrollMotion(), block: 'center' });
            workspace.style.transition = 'box-shadow 0.3s ease';
            workspace.style.boxShadow = '0 0 20px var(--accent-yellow)';
            setTimeout(() => { workspace.style.boxShadow = '0 4px 6px hsla(0, 0%, 0%, 0.3)'; }, 800);
        }
    }, 150);
}
