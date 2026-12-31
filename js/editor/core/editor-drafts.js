/**
 * Drafts: the auto-save, Save's own slot, what was already submitted, and the
 * Draft Manager. Kept in this browser, and with the account when signed in.
 * @since v0.4, as part of editor.js
 * @touches localStorage wiki_draft_*, wiki_save_* and wiki_submitted_*,
 *   editor_drafts, pending_revisions (the account's newest submission a page),
 *   window.editorMasterDescData (editor-modes.js), editorDeltasBetween
 * @watch a draft holds the masters, never the slice on screen: on a character
 *   with states, saving the slice would restore only that state. One kept with
 *   the account holds only what was changed, against the version it began from.
 * @see docs/editor.md
 */

// What a draft holds, for the auto-save and for Save alike.
function editorDraftPayload() {
    const tabId = window.currentEditorTabId || 'overview';
    let moveId = '';

    const activeBtn = document.querySelector('[id^="move-nav-"].is-active');
    if (activeBtn && activeBtn.id.startsWith('move-nav-')) {
        moveId = activeBtn.id.replace('move-nav-', '');
    } else if (new URLSearchParams(window.location.search).get('move')) {
        moveId = new URLSearchParams(window.location.search).get('move');
    }

    // One key per page, not per tab or move: the editor always holds the whole
    // page. tabId and moveId are kept so RESUME opens the last tab.
    return {
        timestamp: Date.now(),
        charId: window.currentEditorCharId,
        // The page's type, so RESUME opens a system or tool page as one.
        pageType: window.currentEditorPageType || 'character',
        tabId: tabId,
        moveId: moveId,
        // The master, not the slice: identical objects for a character with no states.
        desc_data: window.editorMasterDescData || window.currentEditorDescData,
        frame_data: window.editorMasterFrameData || window.currentEditorFrameData,
        mode: window.editorActiveMode || null,
        // The version of the page this began from: a draft restored later is laid on the
        // page as it is then, keeping what was approved meanwhile.
        basedOn: window.editorBasedOn || null,
        bothChanged: window.editorBothChanged || [],
        // An undo stays one through a refresh.
        ...(window.editorUndoOf ? { undoOf: window.editorUndoOf } : {}),
    };
}

// "Boomcat" from boomcat, "Black Death" from black_death.
function draftPageName(charId) {
    if (window.editorConfig && window.editorConfig.isUserPageId(charId)) return 'Your User page';
    return String(charId).split('_').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
}

// What this browser already submitted: Submit keeps every draft, and a draft
// saved before the page was sent from here warns that sending it again would
// duplicate the submission.
const SUBMITTED_PREFIX = 'wiki_submitted_';

/**
 * Records that this browser sent the page just now.
 * @since v1.1
 */
window.markPageSubmitted = function (pageId) {
    try {
        localStorage.setItem(`${SUBMITTED_PREFIX}${pageId}`, String(Date.now()));
    } catch (e) {
        console.warn('[Drafts] Could not record the submission time, so its drafts will not warn:', e);
    }
};

/**
 * When this browser submitted the page, if a draft saved at `timestamp` came
 * before that; 0 if not.
 * @since v1.1
 */
window.draftSubmittedAt = function (pageId, timestamp) {
    let at = 0;
    try { at = Number(localStorage.getItem(`${SUBMITTED_PREFIX}${pageId}`)) || 0; } catch (e) { at = 0; }
    at = Math.max(at, accountSubmittedAt[pageId] || 0);
    return at && (Number(timestamp) || 0) <= at ? at : 0;
};

// The newest submission the account made on each page, read with its drafts: this
// browser's own record knows only what was sent from here.
const accountSubmittedAt = {};

function rememberSubmitted(rows) {
    (Array.isArray(rows) ? rows : []).forEach(row => {
        const at = Date.parse(row && row.created_at) || 0;
        if (row && row.page_id && at > (accountSubmittedAt[row.page_id] || 0)) accountSubmittedAt[row.page_id] = at;
    });
}

// Drafts kept with the account (editor_drafts): the same auto-save and Save, sent a
// moment after the browser's so they follow the editor to another device. Each holds
// what was changed against the version the draft began from, never the whole page.
// Signed out, in the Playground and on a submission, the browser keeps them alone.
const ACCOUNT_DRAFT_KEY = 'account:';
const ACCOUNT_SAVE_AFTER = 3000;
const ACCOUNT_DRAFT_LIMIT = 512 * 1024;
// The open page's rows as this tab last saw them: a save names that version, so one from
// a device that has not seen the last save changes nothing and asks instead.
// `sent` is what each kind last sent from here, so the same again goes nowhere.
const accountDrafts = { pageId: null, versions: { auto: null, saved: null }, sent: { auto: null, saved: null }, queue: { auto: null, saved: null }, pending: null, timer: null, asking: false, toldTooBig: false };

const draftsTable = () => window.supabaseClient.from('editor_drafts');

/**
 * The kind of the account's draft a Drafts link names, 'auto' or 'saved', or null for
 * one in this browser.
 * @since v1.4
 */
window.accountDraftKind = function (key) {
    const kind = String(key || '').startsWith(ACCOUNT_DRAFT_KEY) ? String(key).slice(ACCOUNT_DRAFT_KEY.length) : null;
    return ['auto', 'saved'].includes(kind) ? kind : null;
};

function accountDraftsOn() {
    return !!(window.currentGlobalUserId && window.supabaseClient && !window.editorPlayground
        && !window.activeEditTicketId && accountDrafts.pageId && accountDrafts.pageId === window.currentEditorCharId);
}

/**
 * The account's drafts of a page as the editor opens it, { auto, saved } with each a
 * row or null, and its newest submission there. This tab's saves name the versions
 * read here. Nothing is read signed out, in the Playground or on a submission.
 * @since v1.4
 * @returns {Promise<{ auto, saved }>} rejects when the drafts could not be read
 */
window.readAccountDrafts = async function (pageId) {
    accountDrafts.pageId = null;
    accountDrafts.versions = { auto: null, saved: null };
    accountDrafts.sent = { auto: null, saved: null };
    const rows = { auto: null, saved: null };
    // A User page is in no page registry, which the account's drafts are kept against.
    if (!window.currentGlobalUserId || !window.supabaseClient || window.editorPlayground || window.activeEditTicketId || window.editorUserPage) return rows;
    // A failed read of the newest submission only loses the "already submitted" warning,
    // as before this existed.
    const sent = Promise.resolve()
        .then(() => window.supabaseClient.from('pending_revisions').select('page_id, created_at').eq('page_id', pageId)
            .eq('author_id', window.currentGlobalUserId).order('created_at', { ascending: false }).limit(1))
        .catch(() => ({ data: null }));
    const drafts = await draftsTable().select('kind, page_type, body, version, saved_at').eq('page_id', pageId);
    if (drafts.error) throw new Error(drafts.error.message);
    // Not the table's answer: nothing is saved against versions that were never read.
    if (!Array.isArray(drafts.data)) {
        console.warn('[Drafts] The account\'s drafts gave no list, so this visit keeps drafts in the browser only.');
        return rows;
    }
    drafts.data.forEach(row => { if (row && row.kind in rows) rows[row.kind] = row; });
    rememberSubmitted((await sent).data);
    accountDrafts.pageId = pageId;
    accountDrafts.versions = { auto: rows.auto ? rows.auto.version : null, saved: rows.saved ? rows.saved.version : null };
    return rows;
};

// What the account keeps of a draft: Submit's changes against where the editor began.
function accountDraftBody(page) {
    const cloud = {
        desc: window.originalCloudMasterDesc || window.originalCloudDescData || {},
        frame: window.originalCloudMasterFrame || window.originalCloudFrameData || {},
    };
    const deltas = window.editorDeltasBetween({ desc: page.desc_data || {}, frame: page.frame_data || {} }, cloud, page.pageType);
    const { timestamp, tabId, moveId, mode, basedOn, bothChanged, undoOf } = page;
    return { timestamp, tabId, moveId, mode, basedOn, bothChanged, ...(undoOf ? { undoOf } : {}), deltas };
}

/**
 * Sends one kind of the open page's draft to the account. Resolves to what happened:
 * { saved }, { skipped } (off here, or a question is open), { tooBig } or { error }.
 */
async function sendAccountDraft(kind, page, again = false) {
    if (!accountDraftsOn() || accountDrafts.asking) return { skipped: true };
    const pageId = accountDrafts.pageId;
    const body = accountDraftBody(page);
    // Nothing new since this device last sent it: a version would go up for nothing, and
    // another device be asked about a change that is not there.
    const same = JSON.stringify({ ...body, timestamp: 0 });
    if (accountDrafts.sent[kind] === same) return { skipped: true };
    if (new TextEncoder().encode(JSON.stringify(body)).length > ACCOUNT_DRAFT_LIMIT) return tooBigForAccount();
    const version = accountDrafts.versions[kind];
    let data, error;
    try {
        ({ data, error } = version
            ? await draftsTable().update({ page_type: page.pageType, body }).eq('page_id', pageId).eq('kind', kind).eq('version', version).select('version').maybeSingle()
            : await draftsTable().insert({ page_id: pageId, kind, page_type: page.pageType, body }).select('version').single());
    } catch (e) {
        // The browser has the draft either way: a failure here never stops it.
        return { error: { message: e.message || String(e) } };
    }
    if (data) {
        accountDrafts.versions[kind] = data.version;
        accountDrafts.sent[kind] = same;
        return { saved: true };
    }
    // A new row always comes back, or an error does.
    if (!version && !error) return { error: { message: 'the draft was not kept' } };
    // The table's own limit, which counts its JSON a little longer than the browser does.
    if (error && error.code === '23514' && /editor_drafts_body_size/.test(error.message || '')) return tooBigForAccount();
    // No row named that version, or one was made meanwhile: another device saved.
    if (error && error.code !== '23505') return { error };
    return changedOnAnotherDevice(kind, page, again);
}

// One send at a time a kind: two at once would name the same version, and the second be
// taken for another device's save.
function queueAccountDraft(kind, page) {
    const run = (accountDrafts.queue[kind] || Promise.resolve()).then(() => sendAccountDraft(kind, page));
    accountDrafts.queue[kind] = run.catch(() => {});
    return run;
}

function tooBigForAccount() {
    if (!accountDrafts.toldTooBig) {
        accountDrafts.toldTooBig = true;
        window.editorAlert('The limit for a cloud draft is 512 KB, so this draft will be saved in the browser instead.');
    }
    return { tooBig: true };
}

// The account's draft was saved from another device since this one last saved: the
// editor picks, and nothing is written over until they do.
async function changedOnAnotherDevice(kind, page, again) {
    const pageId = accountDrafts.pageId;
    let row, error;
    try {
        ({ data: row, error } = await draftsTable().select('version, saved_at, page_type, body').eq('page_id', pageId).eq('kind', kind).maybeSingle());
    } catch (e) {
        return { error: { message: e.message || String(e) } };
    }
    if (error) return { error };
    // Discarded there while this device kept writing: it is kept again, once.
    if (!row) {
        if (again) return { error: { message: 'the draft was not kept' } };
        accountDrafts.versions[kind] = null;
        return sendAccountDraft(kind, page, true);
    }
    accountDrafts.asking = true;
    const pick = await window.customConfirm(
        `Your draft of this page was changed on another device at ${new Date(row.saved_at).toLocaleString()} while it was open here.\n\nDo you want to open that version, or keep the one here?`,
        'OPEN THAT VERSION', false, null, 'KEEP THIS ONE');
    accountDrafts.asking = false;
    if (pick === 'alt') {
        accountDrafts.versions[kind] = row.version;
        accountDrafts.sent[kind] = null;
        return sendAccountDraft(kind, page);
    }
    if (pick === true) {
        const body = row.body || {};
        openDraftFrom({ charId: pageId, tabId: body.tabId, moveId: body.moveId, pageType: row.page_type, key: `${ACCOUNT_DRAFT_KEY}${kind}` });
    }
    // Closed without a pick: asked again with the next save.
    return { skipped: true };
}

function scheduleAccountSave(page) {
    if (!accountDraftsOn()) return;
    accountDrafts.pending = page;
    clearTimeout(accountDrafts.timer);
    accountDrafts.timer = setTimeout(flushAccountSave, ACCOUNT_SAVE_AFTER);
}

function flushAccountSave() {
    clearTimeout(accountDrafts.timer);
    accountDrafts.timer = null;
    const page = accountDrafts.pending;
    if (!page) return;
    accountDrafts.pending = null;
    // Quiet on purpose: this browser has the draft, and the next change sends it again.
    queueAccountDraft('auto', page).then(r => { if (r.error) console.warn('[Drafts] Could not keep the auto-save with the account:', r.error.message); });
}

// Leaving the page, or only its tab: a save still waiting goes now.
document.addEventListener('visibilitychange', () => {
    if (document.hidden && accountDrafts.timer) flushAccountSave();
});

window.duplicateDraftWarning = function (at) {
    return `This draft was saved before you submitted this page on ${new Date(at).toLocaleString()}. Submitting it again sends the same changes to the review queue a second time.`;
};

// Five auto-save slots across pages. Room is made when a page gets its first
// auto-save: one already submitted goes first, then the oldest, and the editor is
// told which. SAVED versions are never dropped: the editor chose to keep them.
const AUTO_DRAFT_PREFIX = 'wiki_draft_';
const AUTO_SAVE_LIMIT = 5;

function makeRoomForAutoSave(draftKey) {
    if (localStorage.getItem(draftKey) !== null) return;
    const others = [];
    for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key || !key.startsWith(AUTO_DRAFT_PREFIX) || key === draftKey) continue;
        let data = null;
        try { data = JSON.parse(localStorage.getItem(key)); } catch (e) { data = null; }
        const pageId = String((data && data.charId) || key.slice(AUTO_DRAFT_PREFIX.length));
        const timestamp = Number(data && data.timestamp) || 0;
        others.push({ key, pageId, timestamp, submitted: !!window.draftSubmittedAt(pageId, timestamp) });
    }
    if (others.length < AUTO_SAVE_LIMIT) return;

    others.sort((a, b) => (Number(b.submitted) - Number(a.submitted)) || (a.timestamp - b.timestamp));
    const dropped = others.slice(0, others.length - (AUTO_SAVE_LIMIT - 1));
    dropped.forEach(d => localStorage.removeItem(d.key));

    const unsent = dropped.filter(d => !d.submitted);
    if (unsent.length && typeof window.editorAlert === 'function') {
        const which = unsent.map(d => `${draftPageName(d.pageId)} (auto-saved ${new Date(d.timestamp).toLocaleString()})`).join(', ');
        window.editorAlert(`This browser keeps ${AUTO_SAVE_LIMIT} auto-saves, so the oldest unsent one was removed to make room: ${which}. Save keeps a version until you discard it.`);
    }
}

window.saveLocalDraft = function() {
    if (!window.currentEditorCharId) return;
    // The Playground's one draft, under its own key and outside the five slots:
    // practising on a page never touches its real draft.
    if (window.editorPlayground) {
        try {
            localStorage.setItem(window.editorPlayground.draftKey, JSON.stringify(editorDraftPayload()));
        } catch (e) {
            console.warn('[Playground] Could not keep the Playground in this browser:', e);
        }
        return;
    }
    // Not while editing a submission: it is saved in the queue, and a draft of it
    // under the page's key came back as "restore your local progress?", where
    // Submit sent it a second time.
    if (window.activeEditTicketId) return;

    const draftKey = `${AUTO_DRAFT_PREFIX}${window.currentEditorCharId}`;
    const page = editorDraftPayload();
    try {
        makeRoomForAutoSave(draftKey);
        localStorage.setItem(draftKey, JSON.stringify(page));
    } catch (e) {
        console.warn("Auto-Save Failed: LocalStorage is full. Please discard old drafts in the Draft Manager.");
    }
    scheduleAccountSave(page);
};

// Save: one slot per page beside the auto-save, which keeps running. AUTO-SAVED
// is the latest edit, SAVED the version the editor chose to keep. Its own prefix,
// so the restore prompt never takes it for an auto-save.
const SAVED_DRAFT_PREFIX = 'wiki_save_';

window.saveWorkspace = async function () {
    // Its button is hidden there; the Playground keeps itself.
    if (!window.currentEditorCharId || window.editorPlayground) return false;
    // The same rule as the auto-save.
    if (window.activeEditTicketId) {
        window.editorAlert('This is a submission, and the review queue keeps it already. UPDATE SUBMISSION sends your changes to it.');
        return false;
    }
    if (typeof window.triggerManualSync === 'function') await window.triggerManualSync();
    const page = editorDraftPayload();
    try {
        localStorage.setItem(`${SAVED_DRAFT_PREFIX}${window.currentEditorCharId}`, JSON.stringify(page));
    } catch (e) {
        window.editorAlert('Could not save: this browser\'s storage is full. Discard old drafts in Drafts first.');
        return false;
    }
    const sent = await queueAccountDraft('saved', page);
    if (sent.error) window.editorAlert(`(${sent.error.message})\nThis draft was saved locally in this browser instead of in the cloud with your account, due to the error above.`);
    window.editorSound?.('saved');
    const btn = document.getElementById('btn-save');
    if (btn) {
        btn.textContent = 'Saved!';
        clearTimeout(btn.savedTimer);
        btn.savedTimer = setTimeout(() => { btn.textContent = 'Save'; }, 1500);
    }
    return true;
};

const DRAFT_KINDS = [
    { prefix: AUTO_DRAFT_PREFIX, kind: 'auto', label: 'AUTO-SAVED', stamp: 'Last Auto-Saved' },
    { prefix: SAVED_DRAFT_PREFIX, kind: 'saved', label: 'SAVED', stamp: 'Saved' },
];
// The rows on screen, for the RESUME and DISCARD listener.
let draftManagerRows = [];

// This browser's drafts, one row each.
function browserDraftRows() {
    const drafts = [];
    for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        const kind = DRAFT_KINDS.find(k => key.startsWith(k.prefix));
        if (!kind) continue;
        try {
            const data = JSON.parse(localStorage.getItem(key));
            const charId = String(data.charId || key.slice(kind.prefix.length).split('_')[0]);
            const tabId = String(data.tabId || 'overview');
            const moveId = String(data.moveId || '');
            const pageType = typeof data.pageType === 'string' ? data.pageType : '';
            drafts.push({ id: key, key, browserKey: key, inAccount: false, kind, charId, tabId, moveId, pageType, timestamp: Number(data.timestamp) || 0 });
        } catch (e) {
            console.warn(`[Drafts] Skipped an unreadable draft: ${key}`);
        }
    }
    return drafts;
}

// The account's drafts beside the browser's: one row a page and kind, opening the newer
// of the two copies, and DISCARD takes both.
function withAccountDrafts(rows, account) {
    const byPage = new Map(rows.map(row => [`${row.kind.kind}|${row.charId}`, row]));
    account.forEach(a => {
        const kind = DRAFT_KINDS.find(k => k.kind === a.kind);
        if (!kind || !a.page_id) return;
        const kept = {
            id: `${ACCOUNT_DRAFT_KEY}${a.kind}:${a.page_id}`, key: `${ACCOUNT_DRAFT_KEY}${a.kind}`, browserKey: null, inAccount: true,
            kind, charId: String(a.page_id), tabId: String(a.tabId || 'overview'), moveId: String(a.moveId || ''),
            pageType: typeof a.page_type === 'string' ? a.page_type : '',
            timestamp: Number(a.timestamp) || Date.parse(a.saved_at) || 0,
        };
        const here = byPage.get(`${a.kind}|${a.page_id}`);
        if (!here) byPage.set(`${a.kind}|${a.page_id}`, kept);
        else if (kept.timestamp > here.timestamp) Object.assign(here, { ...kept, id: here.id, browserKey: here.browserKey });
        else here.inAccount = true;
    });
    return [...byPage.values()].sort((a, b) => b.timestamp - a.timestamp);
}

function drawDraftList(drafts, note) {
    const container = document.getElementById('draft-list-container');
    if (drafts.length === 0) {
        container.innerHTML = '<div class="draft-empty-msg">No drafts found.</div>';
    } else {
        let html = '';
        drafts.forEach(draft => {
            const dateStr = new Date(draft.timestamp).toLocaleString();
            const charDisplay = draftPageName(draft.charId);
            const submittedAt = window.draftSubmittedAt(draft.charId, draft.timestamp);

            let contextDisplay = draft.tabId.toUpperCase();
            if (draft.moveId) contextDisplay += ` / ${draft.moveId.toUpperCase()}`;

            const currentTab = window.currentEditorTabId || 'overview';
            let currentMove = new URLSearchParams(window.location.search).get('move') || '';
            if (!currentMove) {
                const activeBtn = document.querySelector('[id^="move-nav-"].is-active');
                if (activeBtn && activeBtn.id.startsWith('move-nav-')) currentMove = activeBtn.id.replace('move-nav-', '');
            }

            // The auto-save is the one on screen, never a saved version.
            const isCurrent = draft.kind.kind === 'auto' && (window.currentEditorCharId === draft.charId) && (currentTab === draft.tabId) && (currentMove === draft.moveId);

            // Everything here came out of localStorage or the account, so it is escaped,
            // and the buttons carry the row's id as data for the listener, never in an onclick.
            html += `
                <div class="draft-row draft-row-${draft.kind.kind}">
                    <div>
                        <div class="draft-row-label">${draft.kind.label}</div>
                        <div class="draft-row-title">${window.escapeHtml(charDisplay)} <span class="draft-row-context">[ ${window.escapeHtml(contextDisplay)} ]</span></div>
                        <div class="draft-row-timestamp">${draft.kind.stamp}: ${window.escapeHtml(dateStr)}</div>
                        ${submittedAt ? `<div class="draft-row-submitted">Page submitted after this was saved: ${window.escapeHtml(new Date(submittedAt).toLocaleString())}</div>` : ''}
                    </div>
                    <div class="draft-row-actions">
                        ${!isCurrent ?
                            `<button class="btn-sys btn-sys-blue draft-resume-btn" data-draft-resume="${window.escapeHtml(draft.id)}">RESUME</button>` :
                            `<span class="draft-active-badge">CURRENTLY ACTIVE</span>`
                        }
                        <button class="btn-sys btn-sys-red draft-discard-btn" data-draft-discard="${window.escapeHtml(draft.id)}">DISCARD</button>
                    </div>
                </div>
            `;
        });
        container.innerHTML = html;
    }
    if (note) {
        const line = document.createElement('div');
        line.className = 'draft-empty-msg';
        // The error on its own line above what it means.
        note.split('\n').forEach((text, i) => { if (i) line.append(document.createElement('br')); line.append(text); });
        container.append(line);
    }
    draftManagerRows = drafts;
}

window.openDraftManager = function() {
    const container = document.getElementById('draft-list-container');
    drawDraftList(browserDraftRows());
    if (!container.dataset.wired) {
        container.dataset.wired = '1';
        container.addEventListener('click', onDraftListClick);
    }
    // A list to pick from: a click outside closes it.
    window.openDialog(document.getElementById('draft-manager-modal'), { light: true });
    if (window.currentGlobalUserId && window.supabaseClient) addAccountDrafts();
};

// Drawn when they arrive: this browser's are on screen already.
async function addAccountDrafts() {
    let kept;
    try {
        const { data, error } = await draftsTable().select('page_id, kind, page_type, saved_at, timestamp:body->>timestamp, tabId:body->>tabId, moveId:body->>moveId');
        if (error) throw new Error(error.message);
        kept = Array.isArray(data) ? data : [];
        const pages = [...new Set(kept.map(row => row.page_id))];
        if (pages.length) {
            const sent = await window.supabaseClient.from('pending_revisions').select('page_id, created_at')
                .eq('author_id', window.currentGlobalUserId).in('page_id', pages).order('created_at', { ascending: false }).limit(500);
            rememberSubmitted(sent.data);
        }
    } catch (e) {
        drawDraftList(browserDraftRows(), `(${e.message || e})\nCould not read your cloud drafts.`);
        return;
    }
    drawDraftList(withAccountDrafts(browserDraftRows(), kept));
}

async function onDraftListClick(e) {
    const discard = e.target.closest('[data-draft-discard]');
    if (discard) {
        const row = draftManagerRows.find(d => d.id === discard.getAttribute('data-draft-discard'));
        if (row) window.deleteDraft(row);
        return;
    }

    const resume = e.target.closest('[data-draft-resume]');
    if (!resume) return;
    const draft = draftManagerRows.find(d => d.id === resume.getAttribute('data-draft-resume'));
    if (!draft) return;

    // Changes already in the queue warn first: opening is allowed, sending again
    // duplicates.
    const submittedAt = window.draftSubmittedAt(draft.charId, draft.timestamp);
    if (submittedAt) {
        const ok = await window.customConfirm(`${window.duplicateDraftWarning(submittedAt)}\n\nOpen it anyway?`, 'OPEN ANYWAY', true);
        if (!ok) return;
    }
    // This page's own saved version replaces what is on screen; the auto-save keeps
    // it until the first edit.
    else if (draft.kind.kind === 'saved' && draft.charId === window.currentEditorCharId) {
        const ok = await window.customConfirm('Open the version you saved?\n\nWhat is on screen now stays in AUTO-SAVED until you edit the saved version.', 'OPEN SAVED', false);
        if (!ok) return;
    }
    openDraftFrom(draft);
}

// The editor again, on a draft: one of this browser's by its key, or the account's by
// its kind.
function openDraftFrom(draft) {
    const params = new URLSearchParams({ char: draft.charId, tab: draft.tabId || 'overview', loadDraft: 'true', draftKey: draft.key });
    if (draft.moveId) params.set('move', draft.moveId);
    if (draft.pageType && draft.pageType !== 'character') params.set('type', draft.pageType);
    window.location.href = `?${params.toString()}`;
}

window.deleteDraft = async function(row) {
    if (!(await window.confirmDelete("Permanently discard this draft? This cannot be undone.", "DISCARD DRAFT"))) return;
    if (row.browserKey) localStorage.removeItem(row.browserKey);
    if (row.inAccount && window.supabaseClient) {
        let error;
        try {
            ({ error } = await draftsTable().delete().eq('page_id', row.charId).eq('kind', row.kind.kind));
        } catch (e) {
            error = { message: e.message || String(e) };
        }
        if (error) {
            window.editorAlert(`(${error.message})\nCould not discard this cloud draft.`);
        } else if (row.charId === accountDrafts.pageId) {
            // This page's next save makes the row again.
            accountDrafts.versions[row.kind.kind] = null;
            accountDrafts.sent[row.kind.kind] = null;
        }
    }
    window.openDraftManager();
};
