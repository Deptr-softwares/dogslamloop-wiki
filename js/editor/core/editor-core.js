/**
 * The editor's start-up and Submit: the collapsible header and the Workspace
 * splitter, loading the page (and a ticket, or a draft), routing to the tab's
 * editor, the QA modal, and the Submit pipeline that turns every change into
 * deltas for the review queue. A User page (?type=user) opens as a system page
 * and saves through editor-user-page.js instead.
 * @since v0.4, as part of editor.js
 * @touches page_data, pending_revisions, page_permissions, user_roles,
 *   site_settings, window.currentEditorDescData and currentEditorFrameData,
 *   currentEditorPageName (the new editor's bar),
 *   editorMasterDescData (editor-modes.js), listOrderToSend (submission_delta.js),
 *   localStorage dsl_editor_*, window.editorUserPage, userPageStart, openUserPage
 *   and wireUserPageSave (editor-user-page.js, loaded for a User page)
 * @watch the role and cooldown checks here only choose the message: RLS and
 *   check_revision_rate_limit() are the boundary, and the two must agree. An
 *   intercept whose ticket did not load is refused, never sent as a new
 *   submission.
 * @see docs/editor.md
 */
// The header and the splitter remember their state per browser: a preference
// about a screen, read before the editor draws.
const EDITOR_CHROME_KEY = 'dsl_editor_chrome_collapsed';
const EDITOR_TIP_KEY = 'dsl_editor_tip_dismissed';
const EDITOR_SPLIT_KEY = 'dsl_editor_split_pct';

// 30/70 is the default: the preview shows the page at a reader's proportions, and
// a wider Workspace is a trade the writer opts into.
const EDITOR_SPLIT_DEFAULT = 30;
// Floors in pixels: a percentage comfortable at 1920 is unusable at 1280.
const EDITOR_SPLIT_MIN_PX = 300;
const EDITOR_PREVIEW_MIN_PX = 360;
// A drag this close to the default snaps onto it exactly: "roughly 30%" is not a
// reader's proportions. Percent, so the pull feels the same on any width.
const EDITOR_SPLIT_SNAP_PCT = 2;

// localStorage throws in some setups (private mode, site data blocked): the
// editor still works and only forgets.
function editorPrefRead(key) {
    try { return window.localStorage.getItem(key) === '1'; } catch (e) { return false; }
}

function editorPrefWrite(key, on) {
    try {
        if (on) window.localStorage.setItem(key, '1');
        else window.localStorage.removeItem(key);
    } catch (e) { /* the control still works this session */ }
}

window.setEditorChromeCollapsed = function (collapsed) {
    const header = document.getElementById('editor-header');
    const toggle = document.getElementById('btn-collapse-chrome');
    if (!header || !toggle) return;

    header.classList.toggle('is-collapsed', collapsed);
    toggle.textContent = collapsed ? '▸' : '▾';
    toggle.setAttribute('aria-expanded', String(!collapsed));
    // Its glyph says nothing to a screen reader, so the hint is its name too.
    const tip = collapsed ? 'Expand the editor header' : 'Collapse the editor header';
    toggle.dataset.tip = tip;
    toggle.setAttribute('aria-label', tip);
    editorPrefWrite(EDITOR_CHROME_KEY, collapsed);
};

window.setEditorTipDismissed = function (dismissed) {
    const tip = document.getElementById('editor-scope-tip');
    if (!tip) return;
    tip.classList.toggle('hidden', dismissed);
    editorPrefWrite(EDITOR_TIP_KEY, dismissed);
};

function editorPrefReadNum(key, fallback) {
    try {
        const n = parseFloat(window.localStorage.getItem(key));
        return Number.isFinite(n) ? n : fallback;
    } catch (e) { return fallback; }
}

function editorPrefWriteNum(key, n) {
    try { window.localStorage.setItem(key, String(n)); } catch (e) { /* forgets, still works */ }
}

/**
 * A split percentage clamped to both panes' floors in pixels: a Workspace under
 * about 300px cannot hold the cards, and a preview under about 360px is none.
 * @since v0.16
 */
window.clampEditorSplit = function (pct, layoutWidth) {
    if (!layoutWidth) return pct;
    const minPct = (EDITOR_SPLIT_MIN_PX / layoutWidth) * 100;
    const maxPct = ((layoutWidth - EDITOR_PREVIEW_MIN_PX) / layoutWidth) * 100;
    // Too narrow for both floors: the default is the least bad answer.
    if (minPct > maxPct) return EDITOR_SPLIT_DEFAULT;
    return Math.min(Math.max(pct, minPct), maxPct);
};

window.setEditorSplit = function (pct, persist) {
    const layout = document.querySelector('.editor-layout-split');
    if (!layout) return;
    const clamped = window.clampEditorSplit(pct, layout.getBoundingClientRect().width);
    layout.style.setProperty('--editor-split', clamped.toFixed(3) + '%');
    // The separator tells a screen reader the Workspace's share, in percent.
    const splitter = document.getElementById('editor-splitter');
    if (splitter) splitter.setAttribute('aria-valuenow', String(Math.round(clamped)));
    if (persist) editorPrefWriteNum(EDITOR_SPLIT_KEY, Math.round(clamped * 1000) / 1000);
};

window.initEditorSplitter = function () {
    const splitter = document.getElementById('editor-splitter');
    const layout = document.querySelector('.editor-layout-split');
    if (!splitter || !layout) return;

    window.setEditorSplit(editorPrefReadNum(EDITOR_SPLIT_KEY, EDITOR_SPLIT_DEFAULT), false);

    let dragging = false;

    const applyFromX = (clientX) => {
        const r = layout.getBoundingClientRect();
        if (!r.width) return;
        const raw = ((clientX - r.left) / r.width) * 100;
        // Only while dragging: the keyboard's 1% steps could never leave the default.
        const snapped = Math.abs(raw - EDITOR_SPLIT_DEFAULT) <= EDITOR_SPLIT_SNAP_PCT
            ? EDITOR_SPLIT_DEFAULT : raw;
        splitter.classList.toggle('is-snapped', snapped === EDITOR_SPLIT_DEFAULT);
        window.setEditorSplit(snapped, false);
    };

    // Pointer events cover a trackpad, a mouse and a stylus, and pointer capture
    // keeps the drag once the cursor outruns the 5px bar.
    splitter.addEventListener('pointerdown', (e) => {
        dragging = true;
        splitter.setPointerCapture(e.pointerId);
        splitter.classList.add('is-dragging');
        layout.classList.add('is-resizing');
        e.preventDefault();
    });

    splitter.addEventListener('pointermove', (e) => {
        if (dragging) applyFromX(e.clientX);
    });

    const endDrag = (e) => {
        if (!dragging) return;
        dragging = false;
        try { splitter.releasePointerCapture(e.pointerId); } catch (_) { /* already gone */ }
        splitter.classList.remove('is-dragging');
        splitter.classList.remove('is-snapped');
        layout.classList.remove('is-resizing');
        // Saved once, at the end, not inside the drag loop.
        const current = parseFloat(getComputedStyle(layout).getPropertyValue('--editor-split'));
        window.setEditorSplit(Number.isFinite(current) ? current : EDITOR_SPLIT_DEFAULT, true);
    };
    splitter.addEventListener('pointerup', endDrag);
    splitter.addEventListener('pointercancel', endDrag);

    // Back to a reader's proportions in one gesture.
    splitter.addEventListener('dblclick', () => window.setEditorSplit(EDITOR_SPLIT_DEFAULT, true));

    // A focusable separator must answer the arrow keys.
    splitter.addEventListener('keydown', (e) => {
        const step = e.shiftKey ? 5 : 1;
        const current = parseFloat(getComputedStyle(layout).getPropertyValue('--editor-split')) || EDITOR_SPLIT_DEFAULT;
        if (e.key === 'ArrowLeft') { window.setEditorSplit(current - step, true); e.preventDefault(); }
        else if (e.key === 'ArrowRight') { window.setEditorSplit(current + step, true); e.preventDefault(); }
        else if (e.key === 'Home') { window.setEditorSplit(EDITOR_SPLIT_DEFAULT, true); e.preventDefault(); }
    });

    // A stored percentage can break the floors after a resize.
    window.addEventListener('resize', () => {
        const current = parseFloat(getComputedStyle(layout).getPropertyValue('--editor-split'));
        if (Number.isFinite(current)) window.setEditorSplit(current, false);
    });
};

/**
 * Wires the header's collapse button and the splitter. The Playground calls it
 * too.
 * @since v0.14
 */
window.initEditorChrome = function () {
    window.initEditorSplitter();

    const toggle = document.getElementById('btn-collapse-chrome');
    const dismiss = document.getElementById('btn-dismiss-tip');
    if (!toggle && !dismiss) return;

    // Before any listener, so the editor opens as it was left.
    window.setEditorChromeCollapsed(editorPrefRead(EDITOR_CHROME_KEY));
    window.setEditorTipDismissed(editorPrefRead(EDITOR_TIP_KEY));

    if (toggle) {
        toggle.addEventListener('click', () => {
            const header = document.getElementById('editor-header');
            window.setEditorChromeCollapsed(!header.classList.contains('is-collapsed'));
        });
    }

    if (dismiss) dismiss.addEventListener('click', () => window.setEditorTipDismissed(true));
};

document.addEventListener('DOMContentLoaded', window.initEditorChrome);

// Leaving the editor. A reviewer intercepting a ticket arrives in a new tab with
// no history, so each step in cancelEditor is a real exit, and none covers every
// way in alone. This picks where a deep link with no history goes.
window.editorExitDestination = function(search = window.location.search) {
    const params = new URLSearchParams(search);
    const pageId = params.get('page') || params.get('char');
    const pageType = params.get('type') || 'character';

    // The Playground goes back to its own page.
    if (params.has('playground')) return 'tools/editor-playground/';
    // A User page's profile page is named by a username, which the address does not hold.
    if (window.editorConfig && window.editorConfig.isUserPageId(pageId)) return 'index.html';

    // Staff go back to the queue, an author editing their own submission to My
    // Submissions (the Overseer turns a contributor away), everyone else to the page.
    if (params.get('editTicket')) {
        const own = window.interceptedTicketData && window.currentGlobalUserId
            && window.interceptedTicketData.author_id === window.currentGlobalUserId;
        return own ? 'submissions.html' : 'overseer.html';
    }
    if (pageId) return `${pageType === 'character' ? 'characters' : 'systems'}/${encodeURIComponent(pageId)}/`;
    return 'index.html';
};

/**
 * After a new submission, the editor carries on as an edit of it: the ticket id
 * in the URL (so a reload continues it), the row, and the purple UPDATE button.
 * Pressing Submit again would otherwise send a second submission.
 * @since v1.1
 */
window.adoptOwnSubmission = function(row) {
    window.activeEditTicketId = row.id;
    window.interceptedTicketData = row;

    const url = new URL(window.location.href);
    url.searchParams.set('editTicket', row.id);
    window.history.replaceState({}, '', url);

    const btn = document.getElementById('submit-payload-btn');
    if (btn) {
        btn.classList.remove('btn-sys-blue');
        btn.classList.add('btn-sys-purple');
    }
    const subtitle = document.getElementById('editor-subtitle');
    if (subtitle) subtitle.textContent = 'Editing your submission. Sending again updates it instead of making a new one.';
};

/**
 * The delta for an intercepted ticket, rebuilt from the editor. null when the
 * ticket has no single scope: a 'multi' batch (the editor's own, or the merge
 * compiler's) or a legacy whole-page upload, or when a move ticket's card and
 * strategies both match the page. The caller then scans as Submit does.
 * @since v0.17
 * @watch never return undefined: JSON.stringify drops it from the update, which
 *   then succeeds and changes nothing
 */
window.buildInterceptDelta = function (ticket) {
    if (!ticket) return null;

    // A legacy whole-page upload: nothing scoped to rebuild.
    if (!ticket.is_delta) return null;

    let scope = ticket.target_scope;
    let key = ticket.target_key;

    // A batch has no single target.
    if (scope === 'multi') return null;

    // A character state's ticket unwraps to the plain scope. initEditorModes has
    // already opened that state, and buildPayload wraps it again.
    if (scope === 'mode' && typeof key === 'string') {
        const parts = key.split('::');
        parts.shift();
        scope = parts.shift();
        key = parts.join('::') || 'full';
    }

    if (!scope) return null;

    let delta;
    if (scope === 'move') {
        const [cat, mId] = String(key).split('::');
        const bucket = (window.currentEditorFrameData || {})[cat];
        if (!Array.isArray(bucket)) return null;
        const cloudCard = ((window.originalCloudFrameData || {})[cat] || []).find(m => m.id === mId);
        const cloudStrategies = ((window.originalCloudDescData || {}).moveStrategies || {})[mId];
        delta = window.moveDeltaPayload(bucket.find(m => m.id === mId), cloudCard,
            (window.currentEditorDescData.moveStrategies || {})[mId], cloudStrategies);
        // Neither half differs from the page: nothing of this ticket is left to send.
        if (!delta) return null;
    } else if (scope === 'extra' || window.getKeyedSectionByScope(scope)) {
        // 'extra' is not a tab; every other array scope resolves through the vocabulary.
        const section = window.getKeyedSectionByScope(scope);
        const field = section ? section.field : 'extras';
        const list = window.currentEditorDescData[field];
        if (!Array.isArray(list)) return null;
        delta = list[parseInt(key, 10)];
    } else if (Object.prototype.hasOwnProperty.call(window.PAGE_FIELDS, scope)) {
        // The page's, not the state's on screen: null when the reviewer took it out.
        delta = (window.editorMasterDescData || {})[scope] || null;
    } else if (scope === 'clipInputs') {
        // One clip's of the page's: null when the reviewer took them all out.
        delta = ((window.editorMasterDescData || {}).clipInputs || {})[key] || null;
    } else {
        delta = window.currentEditorDescData[scope];
    }

    // An undefined delta is a write that does nothing, so it never reaches the update.
    if (delta === undefined) return null;

    return { scope, key, delta };
};

/**
 * Leaves the editor: closes a tab the queue opened, goes back where there is
 * history, or goes to editorExitDestination.
 * @since v0.12
 */
window.cancelEditor = function() {
    // Opened from the review queue: closing shows the Overseer underneath.
    if (window.opener && !window.opener.closed) {
        window.close();
        return;
    }

    // Length 1: this tab has been nowhere else.
    if (window.history.length > 1) {
        window.history.back();
        return;
    }

    window.location.href = window.editorExitDestination();
};

// A character state's edit is wrapped once here and unwrapped once in
// applyDeltaToData. 'multi' holds deltas already wrapped, and the others belong to the
// character, not to one state.
const PAGE_LEVEL_SCOPES = ['multi', 'modes', 'clipInputs', ...Object.keys(window.PAGE_FIELDS)];
function scopeSubmissionDelta(scope, key) {
    return (PAGE_LEVEL_SCOPES.includes(scope) || typeof window.scopeEditorDelta !== 'function')
        ? { scope, key }
        : window.scopeEditorDelta(scope, key);
}

// One state's slice of one version of the page, read only: it never makes a bucket.
const stateSlice = (master, modeId) => (window.isBaseMode(modeId) ? master : ((master || {}).modeData || {})[modeId]) || {};

/**
 * Every change between two versions of a page as Submit sends it, [{ scope, key, payload }]:
 * what `page` has that `cloud` has not, each wrapped for its character state.
 * @since v1.4
 * @param {Object} page { desc, frame }, whole: the masters, never one state's slice
 * @param {Object} cloud { desc, frame }, whole: the version it is measured against
 * @watch it reads only what it is given, so a draft can be measured against an older
 *   version of the page before the editor holds either
 */
window.editorDeltasBetween = function (page, cloud, pageType) {
    const isDiff = window.editorDataDiffers;
    const deltas = [];
    const [pageDesc, pageFrame] = [page.desc || {}, page.frame || {}];
    const [cloudDesc, cloudFrame] = [cloud.desc || {}, cloud.frame || {}];
    // Each state's slices, as the scans below read them.
    let view = { modeId: window.BASE_MODE_ID, desc: pageDesc, frame: pageFrame, cloudDesc, cloudFrame };
    // Wrapped as found, for the state being scanned.
    const add = (scope, key, payload) => {
        const wrapped = PAGE_LEVEL_SCOPES.includes(scope) || window.isBaseMode(view.modeId)
            ? { scope, key } : { scope: 'mode', key: `${view.modeId}::${scope}::${key}` };
        deltas.push({ scope: wrapped.scope, key: wrapped.key, payload });
    };

    // Which states exist, scanned at page level: otherwise a new state's content
    // could ship without the declaration, out of reach of any toggle.
    if (!['system', 'tierlist', 'gallery', 'tool'].includes(pageType) && isDiff(pageFrame.modes, cloudFrame.modes)) {
        add('modes', 'full', pageFrame.modes || null);
    }

    window.editorPageFieldChanges(pageDesc, cloudDesc).forEach(({ field, after }) => add(field, 'full', after));

    // A gallery: one delta per item, keyed by name, so two people adding different
    // items never collide, and approving one never carries the other.
    if (pageType === 'gallery') {
        const localItems = pageDesc.items || [];
        const cloudItems = cloudDesc.items || [];
        window.buildGalleryDeltas(localItems, cloudItems).forEach(d => add(d.scope, d.key, d.payload));
        // Last, so an order that names a new item is applied once it is there.
        const order = window.listOrderToSend(localItems.map(i => i.name), cloudItems.map(i => i.name));
        if (order) add('order', 'desc.items', order);
    }
    // A tool page: config and prose are separate scopes, since the config is the
    // owner's and the prose everyone's.
    else if (pageType === 'tool') {
        window.buildToolDeltas(pageDesc, cloudDesc).forEach(d => add(d.scope, d.key, d.payload));
    }
    // A system or tier list page: one delta per section, tab metadata and tier
    // table, never the whole document (see buildSystemDeltas).
    else if (pageType === 'system' || pageType === 'tierlist') {
        window.buildSystemDeltas(pageDesc, cloudDesc, pageType).forEach(d => add(d.scope, d.key, d.payload));
    }
    // A character: every tab of every state. One delta per section, so several become a
    // 'multi' ticket.
    else {
        const scanMoveTab = (moveTab) => {
            const localMoves = (view.frame || {})[moveTab] || [];
            const cloudMoves = (view.cloudFrame || {})[moveTab] || [];

            localMoves.forEach(m => {
                const oldFrame = cloudMoves.find(old => old.id === m.id);
                const oldDesc = view.cloudDesc.moveStrategies?.[m.id];
                const newDesc = view.desc.moveStrategies?.[m.id];

                const payload = window.moveDeltaPayload(m, oldFrame, newDesc, oldDesc);
                if (payload) add('move', `${moveTab}::${m.id}`, payload);
            });

            cloudMoves.forEach(oldM => {
                if (!localMoves.find(m => m.id === oldM.id)) {
                    add('move', `${moveTab}::${oldM.id}`, null);
                }
            });
        };

        const scanOverview = () => {
            ['profile', 'playstyle', 'overview', 'strategy'].forEach(sec => {
                if (isDiff(view.desc[sec], view.cloudDesc[sec])) {
                    add(sec, 'full', view.desc[sec]);
                }
            });

            const localExtras = view.desc.extras || [];
            const cloudExtras = view.cloudDesc.extras || [];

            localExtras.forEach(ext => {
                const oldExt = cloudExtras.find(o => o.title === ext.title);
                if (isDiff(ext, oldExt)) add('extra', ext.title, ext);
            });

            cloudExtras.forEach(oldExt => {
                if (!localExtras.find(e => e.title === oldExt.title)) {
                    add('extra', oldExt.title, null);
                }
            });
        };

        // Every keyed section has one shape, keyed by a different field
        // (character_tabs.js).
        const scanKeyedList = (field, keyField, scope) => {
            const local = view.desc[field] || [];
            const cloud = view.cloudDesc[field] || [];

            local.forEach(entry => {
                const old = cloud.find(o => o[keyField] === entry[keyField]);
                if (isDiff(entry, old)) add(scope, entry[keyField], entry);
            });

            cloud.forEach(old => {
                if (!local.find(e => e[keyField] === old[keyField])) {
                    add(scope, old[keyField], null);
                }
            });
        };

        // Order. The scans pair entries by identity, so a list whose entries only moved
        // would report "no changes", and an added entry lands at the end of its list.
        // One payload per list names the sequence whenever approval would leave it
        // otherwise, keyed by the path editor-reorder.js names the strip by.
        const scanOrder = (spec, localList, cloudList, identity) => {
            const order = window.listOrderToSend((localList || []).map(identity), (cloudList || []).map(identity));
            if (order) add('order', spec, order);
        };

        const scanEveryOrder = () => {
            const desc = view.desc || {};
            const cloudDesc = view.cloudDesc || {};
            const frame = view.frame || {};
            const cloudFrame = view.cloudFrame || {};

            (window.FRAME_MOVE_CATEGORIES || []).forEach(cat => {
                scanOrder(`frame.${cat}`, frame[cat], cloudFrame[cat], m => (m ? m.id : null));
            });

            // From the vocabulary, so a new keyed section is reorderable with no change here.
            (window.getKeyedSections ? window.getKeyedSections() : []).forEach(s => {
                scanOrder(`desc.${s.field}`, desc[s.field], cloudDesc[s.field],
                    e => (e ? e[s.keyField] : null));
            });

            // The Overview tab's custom tabs, author-ordered and not a keyed section.
            scanOrder('desc.extras', desc.extras, cloudDesc.extras, e => (e ? e.title : null));
        };

        const scanEveryTab = () => {
            (window.FRAME_MOVE_CATEGORIES || []).forEach(scanMoveTab);
            scanOverview();
            // From the vocabulary: a section missed here would never become a delta.
            (window.getKeyedSections ? window.getKeyedSections() : []).forEach(
                s => scanKeyedList(s.field, s.keyField, s.scope));

            // Fixed Block sections (comboIntro): a plain Blocks array under its own scope.
            (window.FIXED_BLOCK_SECTIONS || []).forEach(f => {
                const local = view.desc[f.field];
                const cloud = view.cloudDesc[f.field];
                if (isDiff(local, cloud)) {
                    add(f.scope, 'full', local || []);
                }
            });
            // Last, so an order that names a new entry is applied once it is there.
            scanEveryOrder();
        };

        // The states come from the data (modeData), so a state with content but no
        // declaration is still scanned.
        const states = [window.BASE_MODE_ID];
        [pageDesc, pageFrame].forEach((master) => {
            Object.keys(master.modeData || {}).forEach((id) => { if (!states.includes(id)) states.push(id); });
        });
        states.forEach((modeId) => {
            view = { modeId, desc: stateSlice(pageDesc, modeId), frame: stateSlice(pageFrame, modeId), cloudDesc: stateSlice(cloudDesc, modeId), cloudFrame: stateSlice(cloudFrame, modeId) };
            scanEveryTab();
        });
        view = { modeId: window.BASE_MODE_ID };
    }

    // The clips' inputs, on every page type: a clip taken out takes its inputs with it.
    window.clipInputChanges({ desc: pageDesc, frame: pageFrame }, { desc: cloudDesc, frame: cloudFrame })
        .forEach(({ address, after }) => add('clipInputs', address, after));

    return deltas;
};

/**
 * Every change on screen as Submit sends it, against the page as loaded. Config's Edit
 * Conflict Check reads this same list.
 * @since v1.1, changed v1.4
 * @watch async: a system, tier list or tool page flushes its Block buffer first. A
 *   character's tabs need none: switchEditorTab flushes the buffer before moving.
 */
window.collectEditorDeltas = async function () {
    const pageType = window.currentEditorPageType || 'character';
    if (['tool', 'system', 'tierlist'].includes(pageType)) await window.triggerManualSync();
    return window.editorDeltasBetween(
        { desc: window.editorMasterDescData || window.currentEditorDescData, frame: window.editorMasterFrameData || window.currentEditorFrameData },
        { desc: window.originalCloudMasterDesc || window.originalCloudDescData, frame: window.originalCloudMasterFrame || window.originalCloudFrameData },
        pageType);
};

/**
 * The whole-page fields (PAGE_FIELDS) this edit changes, { field, before, after } of each,
 * for Submit and VIEW DIFF's change list. Read from the masters: on a character with
 * states, currentEditorDescData is one state's slice.
 * @since v1.4
 */
window.editorPageFieldChanges = function (own = window.editorMasterDescData || {}, live = window.originalCloudMasterDesc || {}) {
    return Object.keys(window.PAGE_FIELDS)
        .filter(field => window.editorDataDiffers(own[field], live[field]))
        .map(field => ({ field, before: live[field] || null, after: own[field] || null }));
};

/**
 * A draft laid on the page as it is now: what its author changed since it began, and the live
 * page everywhere else, so a draft never undoes what was approved after it began. A part both
 * changed keeps the draft's version and is remembered, for Submit to name. Never rejects: a
 * draft that cannot be laid on the page opens as it was saved, and the editor is told.
 * @since v1.4
 * @param {Object} draft one of this browser's (the whole page) or the account's (its
 *   changes, `deltas`)
 * @param {Object|null} live { desc, frame } as loaded; null for a page with no row yet
 * @param {Object} blank { desc, frame } the editor opens a page with no row on
 * @returns {Promise<{ desc, frame, bothChanged }>}
 * @watch a draft from before this has no basedOn, so it is measured from the time it was
 *   saved: what was approved after that is kept, and what came before is not known
 */
async function draftOnLivePage(draft, pageId, pageType, live, blank) {
    const known = Array.isArray(draft.bothChanged) ? draft.bothChanged : [];
    const changes = Array.isArray(draft.deltas) ? draft.deltas : null;
    // The account keeps only the changes, so "as saved" is those changes on the page.
    const asSaved = () => {
        if (!changes) return { desc: draft.desc_data || null, frame: draft.frame_data || null, bothChanged: known };
        const page = live || blank;
        const { newDesc, newFrame } = window.applyDeltaToData(page.desc, page.frame, 'multi', 'batch', changes);
        return { desc: newDesc, frame: newFrame, bothChanged: known };
    };
    const since = draft.basedOn || (Number(draft.timestamp) ? new Date(Number(draft.timestamp)).toISOString() : null);
    if (!live || !(changes || draft.desc_data) || !since || since === window.editorBasedOn) return asSaved();
    try {
        const { data, error } = await window.supabaseClient.rpc('get_page_as_of', { p_page_id: pageId, p_at: since });
        if (error) throw new Error(error.message || 'the request failed');
        // Nothing has changed since: the draft is already measured against the live page.
        if (!data || data.source === 'live') return asSaved();
        const base = { desc: data.desc_data || {}, frame: data.frame_data || {} };
        const mine = changes || window.editorDeltasBetween({ desc: draft.desc_data, frame: draft.frame_data || {} }, base, pageType);
        const { newDesc, newFrame } = window.applyDeltaToData(live.desc, live.frame, 'multi', 'batch', mine);
        const both = window.editsChangedMeanwhile(mine, base, live).map(({ scope, key }) => ({ scope, key }));
        const kept = known.filter(k => !both.some(b => b.scope === k.scope && b.key === k.key));
        return { desc: newDesc, frame: newFrame, bothChanged: kept.concat(both) };
    } catch (e) {
        console.error('[Editor] The draft could not be laid on the page as it is now:', e);
        window.editorAlert(`(${e.message || e})\nThere has been an error preventing the check system from reading the page as it was when this draft began. There could be potential issues if you upload this edit.`);
        return asSaved();
    }
}

/**
 * Undo one approved edit: the page as it is now, with the parts that edit changed put back as
 * they were right before it. A part a later edit changed again is asked about first, one at a
 * time; a part already as it was is left out.
 * @since v1.4
 * @param {Object} live { desc, frame }: the page now, whole
 * @returns {Promise<{ desc, frame }|{ nothing: string }|null>} null when the page before the
 *   edit is not known; nothing 'same' when every part is as it was, 'kept' when every one
 *   asked about was kept
 * @watch the parts are what turns the page right after the edit back into the page right
 *   before it (editorDeltasBetween), so an approval that merged parts undoes what it merged
 */
async function undoOnLivePage(revId, pageId, pageType, live) {
    const client = window.supabaseClient;
    const [edit, before, after] = await Promise.all([
        client.from('approved_revisions').select('id, page_id').eq('id', revId).maybeSingle(),
        client.rpc('get_page_before_revision', { target_revision_id: revId }),
        client.rpc('get_page_after_revision', { target_revision_id: revId }),
    ]);
    const failed = [edit, before, after].find(answer => answer.error);
    if (failed) throw new Error(failed.error.message || 'the request failed');
    if (!edit.data || edit.data.page_id !== pageId || !before.data || !after.data) return null;

    const was = { desc: before.data.desc_data || {}, frame: before.data.frame_data || {} };
    const then = { desc: after.data.desc_data || {}, frame: after.data.frame_data || {} };
    const back = window.editorDeltasBetween(was, then, pageType).filter(e => window.editChangesPage(e, live));
    if (!back.length) return { nothing: 'same' };
    const again = window.editsChangedMeanwhile(back, then, live);
    const kept = [];
    for (const e of back) {
        if (again.includes(e)) {
            const words = window.partOfPage(e.scope, e.key, live, e.payload).words;
            const putBack = await window.customConfirm(
                `Someone's edits to ${words} got approved while you were editing.\n\nDo you want to put back the version from before this edit, or keep the changed one?`,
                'PUT IT BACK', false, 'KEEP THE CHANGED ONE');
            if (!putBack) continue;
        }
        kept.push(e);
    }
    if (!kept.length) return { nothing: 'kept' };
    const { newDesc, newFrame } = window.applyDeltaToData(live.desc, live.frame, 'multi', 'batch', kept);
    return { desc: newDesc, frame: newFrame };
}

/**
 * Before Submit's box: the parts this edit changes that somebody else changed too since it
 * began, and those found when its draft was restored, named in a box the editor can send
 * past. The reviewer sees both versions. A page that cannot be read lets the edit go, as
 * approval checks again.
 * @since v1.4
 * @returns {Promise<Array|null>} [{ scope, key }] of each named, [] for none, null to turn back
 */
async function confirmChangedMeanwhile(pageId) {
    const mine = await window.collectEditorDeltas();
    if (!mine.length) return [];
    let since = [];
    try {
        const { data, error } = await window.supabaseClient.from('page_data').select('desc_data, frame_data, updated_at').eq('page_id', pageId).maybeSingle();
        if (error) throw new Error(error.message);
        if (data && window.editorBasedOn && data.updated_at !== window.editorBasedOn) {
            since = window.editsChangedMeanwhile(mine,
                { desc: window.originalCloudMasterDesc || {}, frame: window.originalCloudMasterFrame || {} },
                { desc: data.desc_data || {}, frame: data.frame_data || {} });
        }
    } catch (e) {
        console.warn('[Editor] Could not check the page for changes made meanwhile:', e);
    }
    const known = window.editorBothChanged || [];
    const named = mine.filter(e => since.includes(e) || known.some(k => k.scope === e.scope && k.key === e.key));
    if (!named.length) return [];

    const page = { desc: window.editorMasterDescData, frame: window.editorMasterFrameData };
    const words = await window.loadSiteFile('js/utility/change_words.js')
        .then(() => named.map(e => window.partOfPage(e.scope, e.key, page, e.payload).words))
        .catch(() => named.map(e => `${e.scope} ${e.key}`));
    const one = named.length === 1;
    const go = await window.customConfirm(`Other editors changed ${one ? 'this part' : 'these parts'} of the page that you are editing: ${words.join(', ')}.\n\nDo you want to correct ${one ? 'it' : 'them'} or send your ${one ? 'edit' : 'edits'} anyway?`, 'SEND ANYWAY', false);
    return go ? named.map(({ scope, key }) => ({ scope, key })) : null;
}

// What the Submit box's ticks put in the page's info: the game version the page was checked
// against, and today, the editor's own day, for its frame data. Null for no tick.
function checkedPageInfo(checked, version) {
    if (!checked) return null;
    const out = {};
    if (checked.page && version) out.writtenFor = version;
    if (checked.frame) {
        const now = new Date();
        out.frameDataChecked = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(n => String(n).padStart(2, '0')).join('-');
    }
    return Object.keys(out).length ? out : null;
}

/**
 * The clips whose inputs this edit changes, for Submit and VIEW DIFF's change list.
 * @since v1.4
 */
window.editorClipInputChanges = () => window.clipInputChanges(
    { desc: window.editorMasterDescData || window.currentEditorDescData, frame: window.editorMasterFrameData || window.currentEditorFrameData },
    { desc: window.originalCloudMasterDesc || window.originalCloudDescData, frame: window.originalCloudMasterFrame || window.originalCloudFrameData });

/**
 * Starts the new editor (js/editor/notebook/) on the page the editor has open,
 * when Config's switch is on. Its files load only then: the stylesheet and
 * notebook.js first, then its parts, which read what notebook.js shares as they
 * load.
 * @since v1.3
 * @touches window.loadSiteFile, window.startNotebook (notebook.js), the switch
 *   (window.editorConfig, editor-config.js)
 */
async function startNewEditor() {
    try {
        await loadNewEditor();
        await window.startNotebook();
    } catch (e) {
        console.error('[Editor] The new editor did not start:', e);
        window.editorConfig.useLegacyEditor();
        window.editorAlert('The new editor could not start, so this browser uses the legacy editor from the next reload. To try the new one again, untick Use Legacy Editor in Config.');
    }
}

// Its files once each: notebook.js first, which the parts read as they load.
async function loadNewEditor() {
    await Promise.all(['style/notebook.css', 'js/editor/notebook/notebook.js'].map(window.loadSiteFile));
    await Promise.all(['notebook-moves.js', 'notebook-move-card.js', 'notebook-boxes.js', 'notebook-entries.js', 'notebook-forms.js', 'notebook-profile.js', 'notebook-tables.js', 'notebook-states.js', 'notebook-pages.js', 'notebook-nav.js', 'notebook-tools.js', 'notebook-select.js', 'notebook-folds.js', 'notebook-folders.js', 'notebook-drag.js']
        .map(file => window.loadSiteFile(`js/editor/notebook/${file}`)));
}

// A submission of clips' inputs opens on the first tab that shows one, in the state that
// shows it: such an edit names neither. Returns the tab to open, and puts both in the
// address, where initEditorModes reads the state and a reload finds them.
function placeOfSubmittedClip(tabId, desc, frame) {
    const ticket = window.interceptedTicketData;
    const edits = window.submissionEdits(ticket);
    if (!edits.length) return tabId;
    const states = [null, ...window.getCharacterModes(frame || {}).map(m => m.id).filter(id => !window.isBaseMode(id))];
    for (const { key } of edits.filter(e => e && e.scope === 'clipInputs')) {
        for (const modeId of states) {
            const [tab] = window.tabsShowingClip(key, modeId, { desc, frame });
            if (!tab) continue;
            const url = new URL(window.location.href);
            url.searchParams.set('tab', tab);
            if (modeId) url.searchParams.set('mode', modeId);
            window.history.replaceState({}, '', url);
            document.querySelectorAll(`#tab-${CSS.escape(tabId)}, #tab-${CSS.escape(tab)}`)
                .forEach(pane => pane.classList.toggle('hidden', pane.id !== `tab-${tab}`));
            return tab;
        }
    }
    return tabId;
}

// Every way out of the boot shows what it left on the page: the new editor, the
// legacy one, or the message in its header.
document.addEventListener('DOMContentLoaded', () => bootEditor()
    .finally(() => document.body.classList.remove('notebook-starting')));

async function bootEditor() {
    // While the page's data loads. startNewEditor waits for the same files, and says so
    // when one fails.
    if (window.editorConfig && window.editorConfig.newEditor()) loadNewEditor().catch(() => {});

    const urlParams = new URLSearchParams(window.location.search);
    
    const pageIdRaw = urlParams.get('page') || urlParams.get('char');
    // A User page is a system page of one tab, saved by its person (editor-user-page.js),
    // and is known by its page id, whatever kind the address gives.
    const userPage = !!(window.editorConfig && window.editorConfig.isUserPageId(pageIdRaw));
    const pageType = userPage ? 'system' : (urlParams.get('type') || 'character');

    window.currentEditorPageType = pageType;
    window.editorUserPage = null;

    // `let`: a ?tab= this character does not have is corrected once the row lands
    // (below), or its edits would submit deltas nobody can see.
    let tabId = urlParams.get('tab') || 'overview';
    const moveId = urlParams.get('move');
    
    const editTicketId = urlParams.get('editTicket'); 
    window.activeEditTicketId = editTicketId;
    window.interceptedTicketData = null;
    // Cleared with the data it explains.
    window.interceptedTicketLoadError = null;

    window.currentGlobalUsername = "Anonymous";
    window.currentGlobalUserId = null;
    if (window.supabaseClient) {
        const { data: { session } } = await window.supabaseClient.auth.getSession();
        if (session && session.user) {
            window.currentGlobalUsername = typeof window.getDisplayName === 'function'
                ? window.getDisplayName(session)
                : session.user.email.split('@')[0];
            window.currentGlobalUserId = session.user.id;
        }
    }

    const titleEl = document.getElementById('editor-title');
    const subTitleEl = document.getElementById('editor-subtitle');

    if (!pageIdRaw || !tabId) {
        titleEl.textContent = "Error: Missing Context";
        subTitleEl.textContent = "Please initiate edits directly from a valid wiki page.";
        return;
    }

    const pageId = pageIdRaw.toLowerCase();

    if (userPage) {
        await window.loadSiteFile('js/editor/core/editor-user-page.js');
        if (!window.openUserPage(pageIdRaw, titleEl, subTitleEl)) return;
    }

    // Told on the way in as well as at Submit, so nobody below the page's role writes
    // a whole edit first. Signed out, they are asked to sign in at Submit; the
    // Playground submits nothing.
    if (window.currentGlobalUserId && !urlParams.has('playground') && !userPage) {
        if (!(await window.warnIfBelowPageRole(pageId))) {
            window.cancelEditor();
            return;
        }
    }

    if (pageType === 'system' || pageType === 'tierlist') {
        document.getElementById('tab-m1s')?.remove();
        document.getElementById('tab-skills')?.remove();
        document.getElementById('tab-specials')?.remove();
    }

    const pageDisplay = pageIdRaw.split('_').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');

    let exactCharName = userPage ? 'User page' : pageDisplay;
    if (window.CHARACTER_COLORS && !userPage) {
        const foundKey = Object.keys(window.CHARACTER_COLORS).find(k => k.toLowerCase() === pageIdRaw.replace(/_/g, ' ').toLowerCase());
        if (foundKey) exactCharName = foundKey;
    }

    const fakeTitle = document.createElement('div');
    fakeTitle.className = 'character-title';
    fakeTitle.classList.add('hidden');
    fakeTitle.textContent = exactCharName;
    document.body.appendChild(fakeTitle);

    if (typeof window.applyCharacterTheme === 'function') {
        window.applyCharacterTheme();
    }
    
    const targetPreviewTab = document.getElementById(`tab-${tabId}`);
    if (targetPreviewTab) targetPreviewTab.classList.remove('hidden');

    try {
        let descData = null;
        let frameData = null;
        
        try {
            let cloudData = null;
            
            if (window.supabaseClient) {
                // The Playground's blank page has no row to fetch.
                if (!(window.editorPlayground && window.editorPlayground.blankPage)) {
                    const { data, error } = await window.supabaseClient
                        .from('page_data')
                        .select('*')
                        .eq('page_id', pageId)
                        .single();

                    if (!error && data) cloudData = data;
                }

                // Which optional tabs this character has, before any tab strip is built, so the
                // editor never offers a tab the page does not show.
                if (typeof window.applyOptionalTabsFromPageRow === 'function') {
                    window.applyOptionalTabsFromPageRow(cloudData);

                    // A ?tab= this character lacks falls back to the default, like an undeclared
                    // ?mode= (character_modes.js).
                    const reachable = window.getCharacterTabIds({ includeInjected: true, editableOnly: true });
                    if (pageType === 'character' && !reachable.includes(tabId)) {
                        tabId = window.getDefaultCharacterTabId();
                    }
                }
                
                // Intercepting: the ticket is fetched, and a failure is recorded and enforced at
                // Submit. The URL says what the person meant, and a session that silently
                // became a new submission would put a second revision in the queue.
                if (editTicketId) {
                    const { data: tData, error: tErr } = await window.supabaseClient
                        .from('pending_revisions').select('*').eq('id', editTicketId).single();
                    if (!tErr && tData) {
                        window.interceptedTicketData = tData;
                    } else {
                        window.interceptedTicketLoadError = (tErr && tErr.message) || 'not found';
                        console.error(`[Editor] Ticket ${editTicketId} did not load:`, tErr);
                    }
                }
            }

            let baseCloudDesc = null;
            let baseCloudFrame = null;

            if (userPage && !((cloudData && cloudData.desc_data && cloudData.desc_data.tabs) || []).length) {
                baseCloudDesc = window.userPageStart();
                baseCloudFrame = { m1s: [], skills: [], specials: [] };
            } else if (cloudData && cloudData.desc_data) {
                baseCloudDesc = cloudData.desc_data;

                // Rescue: a system page with no tabs.
                if (window.currentEditorPageType === 'system' && !baseCloudDesc.tabs) {
                    let rescued = [];
                    if (baseCloudDesc.overview) rescued.push(...baseCloudDesc.overview);
                    if (baseCloudDesc.strategy) rescued.push(...baseCloudDesc.strategy);
                    baseCloudDesc = {
                        tabs: [{ tabId: 'overview', tabLabel: 'Overview', sections: [{ sectionTitle: 'Recovered Data', layout: 'full', blocks: rescued }] }]
                    };
                }
                
                baseCloudFrame = cloudData.frame_data || { m1s: [], skills: [], specials: [] };
            } else {
                if (window.currentEditorPageType === 'system') {
                    baseCloudDesc = { tabs: [{ tabId: "overview", tabLabel: "Overview", sections: [{ sectionTitle: "Introduction", layout: "full", blocks: [] }] }] };
                } else if (window.currentEditorPageType === 'tierlist') {
                    baseCloudDesc = { tabs: [{ id: "overall", label: "Overall", tiers: [], changelog: [] }] };
                } else {
                    baseCloudDesc = {
                        profile: { stats: [], image: "" }, playstyle: { likes: [], dislikes: [] },
                        overview: [], strategy: [], extras: [], matchups: [], counterplay: [], moveStrategies: {}
                    };
                }
                baseCloudFrame = { m1s: [], skills: [], specials: [] };
            }

            // What the page holds, which every delta is measured against. A system or tier
            // list page with no tabs still opens on one to write in, but that tab is the
            // editor's: measured against it, a submission would never send the tab.
            const tabbed = ['system', 'tierlist'].includes(window.currentEditorPageType);
            const cloudAsIs = tabbed ? ((cloudData && cloudData.desc_data) || {}) : baseCloudDesc;
            window.originalCloudDescData = JSON.parse(JSON.stringify(cloudAsIs));
            window.originalCloudFrameData = JSON.parse(JSON.stringify(baseCloudFrame));
            // Which version that is, sent with the edit so approval can tell what changed since.
            window.editorBasedOn = (cloudData && cloudData.updated_at) || null;
            window.editorBothChanged = [];
            // The approved edit this one undoes, from ?undo= or the draft that began as one.
            window.editorUndoOf = null;

            // The account's drafts of this page, read beside the open-submission check.
            const accountRead = typeof window.readAccountDrafts === 'function'
                ? window.readAccountDrafts(pageId).catch(e => ({ failed: e }))
                : Promise.resolve({ auto: null, saved: null });

            const forceLoadDraft = urlParams.get('loadDraft') === 'true';
            const undoId = urlParams.get('undo');
            const specificDraftKey = urlParams.get('draftKey');

            // An open submission on this page: the editor asks whether to continue it
            // (through ?editTicket=, like EDIT on My Submissions), since a new one would
            // repeat its content. Silent on failure on purpose: it is an offer, and a failed
            // query must not stand between someone and the editor.
            if (!window.editorPlayground && !editTicketId && !undoId && !forceLoadDraft && !specificDraftKey && window.currentGlobalUserId && !userPage) {
                try {
                    const { data: open } = await window.supabaseClient
                        .from('pending_revisions')
                        .select('id, author_id, created_at, status')
                        .eq('page_id', pageId)
                        .eq('author_id', window.currentGlobalUserId)
                        .in('status', ['pending', 'ticket_open'])
                        .order('created_at', { ascending: false })
                        .limit(1);
                    const mine = (Array.isArray(open) ? open : []).find(r => r
                        && r.id && r.author_id === window.currentGlobalUserId
                        && ['pending', 'ticket_open'].includes(r.status));
                    if (mine) {
                        const when = new Date(mine.created_at).toLocaleString();
                        const continueIt = await window.customConfirm(
                            `You already have a submission waiting for review on this page (sent ${when}).\n\n`
                            + 'Edit that one, so your changes stay in a single submission, or start a new one?',
                            'EDIT MY SUBMISSION', false, 'START A NEW ONE');
                        if (continueIt) {
                            const next = new URL(window.location.href);
                            next.searchParams.set('editTicket', mine.id);
                            window.location.href = next.toString();
                            return;
                        }
                    }
                } catch (e) {
                    console.warn('[Editor] Could not check for an open submission:', e);
                }
            }

            // One draft per page: the editor always holds the whole page, whatever tab is open.
            const defaultDraftKey = `wiki_draft_${pageId}`;

            const targetKey = specificDraftKey || defaultDraftKey;
            // One kept with the account is named by its kind, one in this browser by its key.
            const accountKind = typeof window.accountDraftKind === 'function' ? window.accountDraftKind(targetKey) : null;
            const rawDraft = accountKind ? null : localStorage.getItem(targetKey);
            let useDraft = false;

            const account = await accountRead;
            if (account.failed) window.editorAlert(`(${account.failed.message || account.failed})\nCould not read your cloud drafts.`);

            // The handshake. The Playground keeps one draft of its own and never asks about
            // the page's.
            if (window.editorPlayground) {
                const kept = window.editorPlayground.draft;
                if (kept) {
                    descData = kept.desc_data;
                    frameData = kept.frame_data || baseCloudFrame;
                    useDraft = true;
                }
            }
            else if (window.interceptedTicketData) {
                if (window.interceptedTicketData.is_delta) {
                    // Laid on the page as it is, so the made-up tab never joins the ticket.
                    const { newDesc, newFrame } = window.applyDeltaToData(
                        cloudAsIs, baseCloudFrame,
                        window.interceptedTicketData.target_scope,
                        window.interceptedTicketData.target_key,
                        window.interceptedTicketData.delta_payload
                    );
                    descData = newDesc;
                    frameData = newFrame;
                } else {
                    descData = window.interceptedTicketData.desc_data || baseCloudDesc;
                    frameData = window.interceptedTicketData.frame_data || baseCloudFrame;
                }
                useDraft = true; // skips the local draft logic
                console.log(`[Editor] Intercept Mode Active: Loaded Ticket ${editTicketId}`);
            }
            else if (undoId) {
                try {
                    await window.loadSiteFile('js/utility/change_words.js');
                    const undone = await undoOnLivePage(undoId, pageId, pageType, { desc: cloudAsIs, frame: baseCloudFrame });
                    if (!undone) window.editorAlert('This edit cannot be undone, because the page as it was before it is not known.');
                    else if (undone.nothing === 'same') window.editorAlert('This page is the same before and after this edit (how? I honestly don\'t know), so there is nothing to undo.');
                    else if (!undone.nothing) {
                        descData = undone.desc;
                        frameData = undone.frame;
                        useDraft = true;
                        window.editorUndoOf = undoId;
                    }
                } catch (e) {
                    console.error('[Editor] The edit could not be undone:', e);
                    window.editorAlert(`(${e.message || e})\nCould not load this edit to undo it.`);
                }
                // A refresh from here is the editor's own, offering the draft this becomes.
                const next = new URL(window.location.href);
                next.searchParams.delete('undo');
                history.replaceState(history.state, '', next.toString());
            }
            else {
                let draft = null;
                let fromAccount = false;
                if (accountKind) {
                    const row = account[accountKind];
                    draft = row && row.body && Array.isArray(row.body.deltas) ? row.body : null;
                    fromAccount = !!draft;
                    if (!draft && !account.failed) window.editorAlert('You are now editing the live page, because that draft was removed from your account.');
                } else if (rawDraft) {
                    try {
                        draft = JSON.parse(rawDraft);
                    } catch (e) {
                        console.warn("Corrupt local draft found. Discarding.");
                        localStorage.removeItem(targetKey);
                    }
                }
                // Opening the page: the newer of this browser's auto-save and the account's.
                const kept = account.auto && account.auto.body;
                if (!forceLoadDraft && !specificDraftKey && kept && Array.isArray(kept.deltas)
                    && (!draft || (Number(kept.timestamp) || 0) > (Number(draft.timestamp) || 0))) {
                    draft = kept;
                    fromAccount = true;
                }

                if (draft) {
                    if (forceLoadDraft) {
                        useDraft = true;
                    } else {
                        // A draft saved before the page was submitted holds changes already in
                        // the queue.
                        const submittedAt = typeof window.draftSubmittedAt === 'function'
                            ? window.draftSubmittedAt(pageId, draft.timestamp) : 0;
                        const found = fromAccount
                            ? 'There is a cloud draft for this character that was already submitted by you.'
                            : 'A local draft was found for this character.';
                        const restore = await window.customConfirm(submittedAt
                            ? `${found}\n\n${window.duplicateDraftWarning(submittedAt)}\n\nDo you want to restore it anyway, or load the live cloud version?`
                            : fromAccount
                                ? `There is a cloud draft for this character that was saved at ${new Date(Number(draft.timestamp) || Date.parse(account.auto.saved_at)).toLocaleString()}.\n\nDo you want to restore the draft, or load just the live page?`
                                : `An unsaved local draft was found for this character.\n\nDo you want to restore your local progress, or load the live cloud version?`, "RESTORE DRAFT", false);
                        if (restore) useDraft = true;
                    }

                    if (useDraft) {
                        try {
                            const restored = await draftOnLivePage(draft, pageId, pageType,
                                cloudData ? { desc: cloudAsIs, frame: baseCloudFrame } : null, { desc: cloudAsIs, frame: baseCloudFrame });
                            descData = restored.desc || baseCloudDesc;
                            frameData = restored.frame || baseCloudFrame;
                            window.editorBothChanged = restored.bothChanged;
                            window.editorUndoOf = typeof draft.undoOf === 'string' ? draft.undoOf : null;
                            console.log(`[Editor] Restored ${fromAccount ? 'the account\'s' : 'a local'} draft: ${targetKey}`);
                        } catch (e) {
                            console.warn('[Editor] A draft could not be opened:', e);
                            if (fromAccount) window.editorAlert(`(${e.message || e})\nCould not open your cloud draft.`);
                            else localStorage.removeItem(targetKey);
                            useDraft = false;
                        }
                    }
                }
            }

            if (!useDraft) {
                console.log(`[Editor] Loaded ${pageId} strictly from Cloud.`);
                descData = baseCloudDesc;
                frameData = baseCloudFrame;
            }
            
            window.isDiffModeActive = false;
            window.cachedMasterFrameData = window.cachedMasterFrameData || {};
            window.cachedMasterFrameData[pageId] = frameData;
            
        } catch (e) {
            console.error("Failed to initialize editor data:", e);
            window.editorAlert("Critical Error loading page data. Check console.");
            return;
        }

        if (pageType === 'character' && !urlParams.get('tab')) tabId = placeOfSubmittedClip(tabId, descData, frameData);

        // Before the preview, so a ?mode= link opens on its state. From here
        // currentEditorDescData and currentEditorFrameData are views onto the masters.
        if (typeof window.initEditorModes === 'function') {
            await window.initEditorModes(pageId, descData, frameData);
        }
        if (typeof window.refreshHouseStyleButton === 'function') window.refreshHouseStyleButton();

        if (window.interceptedTicketData) {
            titleEl.innerHTML = `<span class="editor-intercept-label">Intercepting Submission</span>`;
            subTitleEl.textContent = `Reviewing and editing submission by ${window.interceptedTicketData.author_name}`;
        } else if (window.editorUndoOf) {
            titleEl.textContent = 'Undoing an Edit';
            subTitleEl.textContent = `${pageDisplay} / Revision #${window.editorUndoOf.slice(0, 8).toUpperCase()}`;
        } else if (userPage) {
            titleEl.textContent = 'Your User page';
            subTitleEl.textContent = '';
        } else if (moveId) {
            titleEl.textContent = `Editing Move`;
            subTitleEl.textContent = `${pageDisplay} / ${tabId} / ${moveId}`;
        } else {
            titleEl.textContent = `Editing Section`;
            subTitleEl.textContent = `${pageDisplay} / ${tabId}`;
        }

        // The active state's first move is the one to open.
        const modeFrame = window.currentEditorFrameData || frameData;
        if ((window.FRAME_MOVE_CATEGORIES || []).includes(tabId) && typeof window.loadMoveSection === 'function') {
            let activeMoveId = moveId;
            if (!activeMoveId && modeFrame && modeFrame[tabId] && modeFrame[tabId].length > 0) {
                activeMoveId = modeFrame[tabId][0].id;
            }
            try { await window.loadMoveSection(pageId, tabId, activeMoveId, pageType); } catch(e) { console.warn("Move section build skipped:", e); }
        }
        
        if (typeof window.loadPageDescriptions === 'function') {
            await window.loadPageDescriptions(pageId, pageType);
        }

        window.currentEditorTabId = tabId;
        window.currentEditorCharId = pageId;
        // The new editor's bar shows it.
        window.currentEditorPageName = exactCharName;

        // applyEditorModeView points these at the active state; the masters here would
        // send every edit into the base kit.
        if (typeof window.applyEditorModeView === 'function') {
            window.applyEditorModeView();
        } else {
            window.currentEditorDescData = descData;
            window.currentEditorFrameData = frameData;
        }

        const editDesc = window.currentEditorDescData;
        const editFrame = window.currentEditorFrameData;

        if (moveId) {
            // This branch skips initFullTabEditor, which renders the tab strip.
            if (typeof window.renderEditorTabNav === 'function') window.renderEditorTabNav(tabId);

            const moveStats = editFrame ? editFrame[tabId]?.find(m => m.id === moveId) : null;
            const moveStrats = editDesc ? editDesc.moveStrategies?.[moveId] : null;
            initPerMoveEditor(moveId, moveStats, moveStrats);
            setTimeout(() => {
                // The new editor puts the move under its bar itself, and this would scroll
                // after it when it starts within the wait.
                if (window.editorConfig && window.editorConfig.newEditor()) return;
                const previewCard = document.querySelector(`.live-preview-pane #strategy-${CSS.escape(String(moveId))}`);
                if (previewCard) previewCard.scrollIntoView({ behavior: window.scrollMotion(), block: 'center' });
            }, 300);
        } else {
            initFullTabEditor(pageId, tabId, editDesc, editFrame);
        }

        if (window.editorPlayground && typeof window.playgroundBooted === 'function') await window.playgroundBooted();
        if (window.editorConfig && window.editorConfig.newEditor()) await startNewEditor();

    } catch (error) {
        console.error("Editor failed to initialize context:", error);
        titleEl.textContent = "System Error";
        subTitleEl.textContent = "Check browser console for detailed logs.";
    }

    /**
     * The Submit box. `offers` adds what the editor can say they checked: the page against
     * `version`, and on the Technical form the frame data. Resolves to the editor's words and
     * ticks, or null.
     */
    window.openQAModal = function(isIntercept, offers = {}) {
        return new Promise((resolve) => {
            let overlay = document.getElementById('dynamic-qa-modal-overlay');
            if (!overlay) {
                overlay = document.createElement('dialog');
                overlay.id = 'dynamic-qa-modal-overlay';
                overlay.className = 'site-dialog';
                overlay.setAttribute('aria-labelledby', 'qa-modal-title');
                document.body.appendChild(overlay);
            }
            if (overlay.open) { resolve(null); return; }

            // Every way out but CONFIRM is a cancel, Escape included, or the submit
            // would wait on this box for good.
            let settled = false;
            const finish = (value) => {
                if (settled) return;
                settled = true;
                overlay.close();
                resolve(value);
            };
            overlay.addEventListener('close', () => finish(null), { once: true });

            let currentForm = 'short';
            // Kept through a change of form.
            const ticked = { page: false, frame: false };

            const renderForm = () => {
                let formHtml = '';

                const tabsHtml = `
                    <div class="sub-tabs qa-tabs-row" role="tablist" aria-label="Form">
                        <button type="button" class="sub-tab qa-tab-btn${currentForm === 'short' ? ' is-active' : ''}" id="qa-tab-short">Short</button>
                        <button type="button" class="sub-tab qa-tab-btn${currentForm === 'long' ? ' is-active' : ''}" id="qa-tab-long">Long</button>
                        <button type="button" class="sub-tab qa-tab-btn${currentForm === 'technical' ? ' is-active' : ''}" id="qa-tab-technical">Technical</button>
                    </div>
                `;

                if (currentForm === 'short') {
                    formHtml = `
                        <label class="qa-field-label">CHANGELOG SUMMARY (Max 50 Words)</label>
                        <textarea id="qa-changelog" class="editor-textarea qa-textarea-short" placeholder="Briefly describe what you changed..."></textarea>
                        <label class="qa-field-label qa-field-label-spaced">SOURCE / EVIDENCE (Optional)</label>
                        <input type="text" id="qa-evidence" class="editor-input" placeholder="URL or link to proof...">
                    `;
                } else if (currentForm === 'long') {
                    formHtml = `
                        <label class="qa-field-label">DETAILED CHANGELOG (Max 500 Words)</label>
                        <textarea id="qa-changelog" class="editor-textarea qa-textarea-long" placeholder="Provide a detailed explanation of your edits, reasoning, and context..."></textarea>
                        <label class="qa-field-label qa-field-label-spaced">SOURCE / EVIDENCE (Optional)</label>
                        <input type="text" id="qa-evidence" class="editor-input" placeholder="URL or link to proof...">
                    `;
                } else if (currentForm === 'technical') {
                    formHtml = `
                        <div class="qa-field-row">
                            <div class="qa-field-col">
                                <label class="qa-field-label">CONFIDENCE LEVEL</label>
                                <select id="qa-confidence" class="editor-select">
                                    <option value="N/A">N/A</option>
                                    <option value="High">High - 100% Certain (Tested in-game/files)</option>
                                    <option value="Medium">Medium - Fairly Confident</option>
                                    <option value="Low">Low - Guessing / Needs verification</option>
                                </select>
                            </div>
                            <div class="qa-field-col">
                                <label class="qa-field-label">SOURCE / EVIDENCE (Optional)</label>
                                <input type="text" id="qa-evidence" class="editor-input" placeholder="URL or link to proof...">
                            </div>
                        </div>
                        <label class="qa-field-label">TECHNICAL CHANGELOG</label>
                        <textarea id="qa-changelog" class="editor-textarea qa-textarea-long" placeholder="Detail frame data changes, math, hitboxes, or engine mechanics..."></textarea>
                    `;
                }

                // The Long and Technical forms hold the longer changelog.
                overlay.classList.toggle('dialog-lg', currentForm !== 'short');
                overlay.innerHTML = `
                    <div class="dialog-header"><h3 id="qa-modal-title">QUALITY ASSURANCE</h3></div>
                    <div class="dialog-body">
                        ${tabsHtml}
                        <div id="qa-form-container" class="qa-form-container">
                            ${formHtml}
                        </div>
                    </div>
                    <div class="dialog-footer">
                        <button id="btn-qa-cancel" class="btn-sys btn-sys-regular">CANCEL</button>
                        <button id="btn-qa-confirm" class="btn-sys btn-sys-blue">${isIntercept ? 'UPDATE SUBMISSION' : 'CONFIRM & UPLOAD'}</button>
                    </div>
                `;
                if (window.editorUndoOf) overlay.querySelector('#qa-changelog').value = `Undo of #${window.editorUndoOf.slice(0, 8).toUpperCase()}`;

                const framesHere = offers.frameData && currentForm === 'technical';
                if (offers.version || framesHere) {
                    const box = document.createElement('div');
                    box.className = 'qa-checks';
                    const check = (key, words) => {
                        const input = Object.assign(document.createElement('input'), { type: 'checkbox', id: `qa-check-${key}`, checked: ticked[key] });
                        input.addEventListener('change', () => { ticked[key] = input.checked; });
                        const label = document.createElement('label');
                        label.className = 'qa-check';
                        label.append(input, ` ${words}`);
                        box.appendChild(label);
                    };
                    if (offers.version) check('page', `This page is up to date with ${offers.version}`);
                    if (framesHere) check('frame', 'The frame data is up to date');
                    overlay.querySelector('.dialog-body').appendChild(box);
                }

                overlay.querySelector('#qa-tab-short').onclick = () => { currentForm = 'short'; renderForm(); };
                overlay.querySelector('#qa-tab-long').onclick = () => { currentForm = 'long'; renderForm(); };
                overlay.querySelector('#qa-tab-technical').onclick = () => { currentForm = 'technical'; renderForm(); };

                overlay.querySelector('#btn-qa-cancel').onclick = () => finish(null);

                overlay.querySelector('#btn-qa-confirm').onclick = () => {
                    const changelog = overlay.querySelector('#qa-changelog').value.trim();
                    const confidence = overlay.querySelector('#qa-confidence') ? overlay.querySelector('#qa-confidence').value : 'N/A';
                    const evidence = overlay.querySelector('#qa-evidence') ? overlay.querySelector('#qa-evidence').value.trim() : '';
                    
                    const words = changelog.split(/\s+/).filter(w => w.length > 0).length;
                    if (currentForm === 'short' && words > 50) {
                        window.editorAlert(`Short form QA is limited to 50 words. You are currently at ${words} words. Please shorten it or use the Long form.`);
                        return;
                    }
                    if ((currentForm === 'long' || currentForm === 'technical') && words > 500) {
                        window.editorAlert(`This form is limited to 500 words. You are currently at ${words} words.`);
                        return;
                    }

                    if (!changelog) {
                        window.editorAlert("Please provide a changelog summary of your edits.");
                        return;
                    }

                    // Only what the box shows goes: a frame data tick left on Technical stays there.
                    finish({ changelog, confidence, evidence, checked: { page: ticked.page, frame: ticked.frame && currentForm === 'technical' } });
                };
            };

            renderForm();
            // No click outside: it holds the changelog being typed.
            window.openDialog(overlay);
        });
    };

    const submitBtn = document.getElementById('submit-payload-btn');
    // Never wired in the Playground, where the button is Pull. A User page saves instead.
    if (submitBtn && userPage) {
        window.wireUserPageSave(submitBtn);
    } else if (submitBtn && !window.editorPlayground) {
        if (window.activeEditTicketId) {
            submitBtn.textContent = "UPDATE SUBMISSION";
            submitBtn.classList.remove('btn-sys-blue');
            submitBtn.classList.add('btn-sys-purple');
        }

        submitBtn.addEventListener('click', async () => {
            if (!window.supabaseClient) { window.editorAlert("Database connection is offline!"); return; }
            const { data: { session } } = await window.supabaseClient.auth.getSession();
            if (!session) { window.openAuthModal(); return; }

            // The exclusive page guard, from page_permissions, so a restricted page is a
            // row, not code. It only chooses the message (asked before the QA modal, not an
            // RLS refusal after it): the policy is the boundary, so the two must agree. A
            // viewer is soft-banned and told here.
            const { data: ownRole } = await window.supabaseClient
                .from('user_roles').select('role').eq('user_id', session.user.id).maybeSingle();
            if ((ownRole?.role || '').trim().toLowerCase() === 'viewer') {
                window.editorAlert("Your account can't submit edits right now. If you think that's a mistake, get in touch on Discord.");
                return;
            }

            const { data: permissionRow } = await window.supabaseClient
                .from('page_permissions').select('page_id, required_role')
                .eq('page_id', pageId.toLowerCase()).maybeSingle();

            if (permissionRow) {
                const { data: roleData } = await window.supabaseClient.from('user_roles').select('role').eq('user_id', session.user.id).maybeSingle();
                const userRole = (roleData?.role || 'guest').trim().toLowerCase();
                const requiredRole = window.pageRequiredRole(permissionRow);

                // Rank, never role names: a page asking for trusted_editor admits everyone
                // above it. Without site_utils.js, only the owner passes: the safe way to be wrong.
                const allowed = typeof window.roleMeets === 'function'
                    ? window.roleMeets(userRole, requiredRole)
                    : userRole === 'owner';

                if (!allowed) {
                    // required_role is trusted_editor, admin or owner.
                    const restrictedTo = {
                        owner: "READ ONLY: This page is restricted to the site owner.",
                        admin: "READ ONLY: This page is restricted to Admins and the site owner.",
                    };
                    window.editorAlert(restrictedTo[requiredRole]
                        || "READ ONLY: This is an exclusive systemic page. You require the 'Trusted Editor', 'Reviewer' or 'Admin' role to submit revisions here.");
                    return;
                }
            }

            // The cooldown bypass, by rank, as check_revision_rate_limit() decides it. The
            // trigger is the boundary; this only picks the message.
            let skipsCooldown = false;
            if (window.roleMeets(ownRole?.role, 'trusted_editor')) {
                const { data: settings } = await window.supabaseClient
                    .from('site_settings').select('staff_bypass_submission_cooldown').maybeSingle();
                // No row or a failed read means enforce, as the trigger's COALESCE does.
                skipsCooldown = settings?.staff_bypass_submission_cooldown === true;
            }

            // An intercept whose ticket never loaded is refused before anything is scanned:
            // routed on the URL's intent, since inserting is a different action, not a
            // lesser update. Here, because an empty scan would report the wrong problem.
            if (window.activeEditTicketId && !window.interceptedTicketData) {
                window.editorAlert(
                    "This submission could not be loaded, so it cannot be updated"
                    + (window.interceptedTicketLoadError ? ` (${window.interceptedTicketLoadError})` : '')
                    + ". Nothing has been submitted. Reopen it from My Submissions and try again."
                );
                return;
            }

            const COOLDOWN_MINUTES = 3;
            const lastSubmitTime = localStorage.getItem('wiki_last_submit_time');
            if (lastSubmitTime && !window.activeEditTicketId && !skipsCooldown) {
                const timeSinceLastSubmit = Date.now() - parseInt(lastSubmitTime, 10);
                const cooldownMs = COOLDOWN_MINUTES * 60 * 1000;
                if (timeSinceLastSubmit < cooldownMs) {
                    const remainingSeconds = Math.ceil((cooldownMs - timeSinceLastSubmit) / 1000);
                    window.editorAlert(`Anti-Spam: Please wait ${Math.floor(remainingSeconds / 60)}m ${remainingSeconds % 60}s before submitting another revision.`);
                    return;
                }
            }

            if (typeof window.triggerManualSync === 'function') await window.triggerManualSync();

            submitBtn.textContent = "CHECKING...";
            // A submission being updated keeps the start it was sent with, and approval checks it.
            const bothChanged = window.activeEditTicketId ? [] : await confirmChangedMeanwhile(pageId);
            if (bothChanged === null) {
                submitBtn.textContent = "Submit";
                return;
            }

            // Character names and broken format tags in what this submission changes,
            // shown once more; the editor may still send.
            if (typeof window.confirmWritingChecks === 'function' && !(await window.confirmWritingChecks())) {
                submitBtn.textContent = window.activeEditTicketId ? "UPDATE SUBMISSION" : "Submit";
                return;
            }

            // A reviewer's intercept sends the part it was opened for, so only the author of
            // what is sent says what they checked.
            const isSelfEdit = !!(window.interceptedTicketData && window.currentGlobalUserId
                && window.currentGlobalUserId === window.interceptedTicketData.author_id);
            const offersChecks = pageType === 'character' && (!window.interceptedTicketData || isSelfEdit);
            const latest = offersChecks ? await window.newestGameVersion() : null;

            submitBtn.textContent = "WAITING ON QA...";
            
            const qaResult = await window.openQAModal(!!window.activeEditTicketId, { version: latest && latest.version, frameData: offersChecks });
            
            if (!qaResult) {
                submitBtn.textContent = window.activeEditTicketId ? "UPDATE SUBMISSION" : "Submit";
                return; // cancelled
            }

            submitBtn.textContent = "UPLOADING...";
            submitBtn.disabled = true;

            let payloadsToInsert = [];

            // A row for the queue. rowFor takes a scope already wrapped for its state.
            const rowFor = (targetScope, targetKey, deltaPayload) => ({
                page_id: pageId,
                page_type: pageType,
                // The legacy fallback is the whole page: whatever reads it expects one.
                desc_data: window.editorMasterDescData || window.currentEditorDescData,
                frame_data: pageType === 'system' ? null : (window.editorMasterFrameData || window.currentEditorFrameData),
                is_delta: true,
                target_scope: targetScope,
                target_key: targetKey,
                delta_payload: deltaPayload,
                author_id: session.user.id,
                author_name: window.currentGlobalUsername || "Contributor",
                based_on: window.editorBasedOn || null,
                qa_metadata: {
                    changelog: qaResult.changelog, confidence: qaResult.confidence, evidence: qaResult.evidence,
                    ...(bothChanged.length ? { both_changed: bothChanged } : {}),
                    ...(window.editorUndoOf ? { undo_of: window.editorUndoOf } : {}),
                }
            });
            const buildPayload = (targetScope, targetKey, deltaPayload) => {
                const scoped = scopeSubmissionDelta(targetScope, targetKey);
                return rowFor(scoped.scope, scoped.key, deltaPayload);
            };

            // An intercept with one rebuildable scope rebuilds exactly that. A 'multi' or
            // legacy ticket falls through to the scanner below. An author updating their own
            // submission is scanned like a new one, since they may have changed a section
            // the ticket did not touch.
            const interceptDelta = window.interceptedTicketData && !isSelfEdit
                ? window.buildInterceptDelta(window.interceptedTicketData)
                : null;

            if (interceptDelta) {
                payloadsToInsert.push(
                    buildPayload(interceptDelta.scope, interceptDelta.key, interceptDelta.delta));
            }
            // A normal submission, or an intercept the branch above could not scope.
            else {
                (await window.collectEditorDeltas())
                    .forEach(d => payloadsToInsert.push(rowFor(d.scope, d.key, d.payload)));

                // What the editor ticked goes into the page's info, as one more of its fields.
                const checked = checkedPageInfo(qaResult.checked, latest && latest.version);
                if (checked) {
                    const own = payloadsToInsert.find(p => p.target_scope === 'pageInfo');
                    const info = { ...((own ? own.delta_payload : (window.originalCloudMasterDesc || {}).pageInfo) || {}), ...checked };
                    if (own) own.delta_payload = info;
                    else payloadsToInsert.push(rowFor('pageInfo', 'full', info));
                }

                // A 'multi' or legacy intercept can scan empty, and "nothing to submit" is the truth.
                if (payloadsToInsert.length === 0) {
                    submitBtn.textContent = window.activeEditTicketId ? "UPDATE SUBMISSION" : "Submit";
                    submitBtn.disabled = false;
                    window.editorAlert("No changes detected against the live database! Nothing to submit.");
                    return;
                }
            }

            // Batching: several deltas become one 'multi' ticket, during an intercept too.
            let finalPayloads = [];
            if (payloadsToInsert.length > 1) {
                const batchedDeltas = payloadsToInsert.map(p => ({
                    scope: p.target_scope,
                    key: p.target_key,
                    payload: p.delta_payload
                }));
                
                const masterTicket = buildPayload('multi', 'batch', batchedDeltas);
                finalPayloads = [masterTicket];
            } else {
                finalPayloads = payloadsToInsert;
            }

            let dbError = null;
            const wasUpdate = !!window.interceptedTicketData;
            let newTicket = null;

            // The case with intent but no data was refused at the top, so these agree.
            if (window.interceptedTicketData) {
                const payload = finalPayloads[0];
                payload.author_id = window.interceptedTicketData.author_id;
                payload.author_name = window.interceptedTicketData.author_name;
                payload.status = window.interceptedTicketData.status;
                // Where the submission started stays where it started.
                delete payload.based_on;

                const oldQa = window.interceptedTicketData.qa_metadata || {};
                payload.qa_metadata = oldQa;

                // Only someone other than the author gets the "Staff Note" framing.
                if (isSelfEdit) {
                    payload.qa_metadata.changelog = qaResult.changelog;
                } else {
                    payload.qa_metadata.changelog = `${qaResult.changelog}\n\n(Staff Note: Minor edits applied by ${window.currentGlobalUsername || 'Staff'} prior to approval)\n\nOriginal Contributor Log:\n${oldQa.changelog || 'None'}`;
                }

                const { error } = await window.supabaseClient.from('pending_revisions').update(payload).eq('id', window.activeEditTicketId);
                dbError = error;
            } else {
                console.log(`Pushing ${finalPayloads.length} Master Ticket(s) to Revision Queue...`);
                // .select() returns the new row, so the editor can carry on as an edit of it.
                const { data: inserted, error } = await window.supabaseClient
                    .from('pending_revisions').insert(finalPayloads).select();
                dbError = error;
                if (!error && Array.isArray(inserted) && inserted.length === 1) newTicket = inserted[0];
            }

            submitBtn.disabled = false;

            if (dbError) {
                console.error("Supabase Error:", dbError);
                window.editorAlert("Failed to save to database: " + dbError.message);
                submitBtn.textContent = window.activeEditTicketId ? "UPDATE SUBMISSION" : "Submit";
            } else {
                // Drafts are kept. What is recorded is when this browser sent the page, and a
                // draft saved before then warns that sending it again duplicates it.
                window.markPageSubmitted(pageId);
                window.editorSound?.('sent');

                submitBtn.textContent = wasUpdate ? "UPDATED!" : "SUBMITTED!";
                submitBtn.style.backgroundColor = "var(--green)";
                submitBtn.style.color = "var(--black)";

                // From here, the button updates the submission it just made.
                if (newTicket) window.adoptOwnSubmission(newTicket);
                const fallbackText = window.activeEditTicketId ? "UPDATE SUBMISSION" : "Submit";

                localStorage.setItem('wiki_last_submit_time', Date.now().toString());

                setTimeout(() => {
                    submitBtn.textContent = fallbackText;
                    submitBtn.style.backgroundColor = "";
                    submitBtn.style.color = "";

                    if (wasUpdate) {
                        window.showToast(isSelfEdit
                            ? "Your submission is updated."
                            : "Ticket successfully updated! You can now close this tab and return to the Admin Panel.");
                    }
                }, 3000);
            }
        });
    }
}

/**
 * True to carry on into the editor. It makes the submit guard's own two reads
 * and roleMeets, so the warning and the refusal agree. A failed read carries on
 * without a warning on purpose: the submit guard reads again and says why.
 * @since v1.2
 */
window.warnIfBelowPageRole = async function(pageId) {
    const [{ data: permissionRow }, { data: roleData }] = await Promise.all([
        window.supabaseClient.from('page_permissions').select('required_role').eq('page_id', pageId).maybeSingle(),
        window.supabaseClient.from('user_roles').select('role').eq('user_id', window.currentGlobalUserId).maybeSingle(),
    ]);
    if (!permissionRow) return true;

    const requiredRole = window.pageRequiredRole(permissionRow);
    if (window.roleMeets(roleData?.role, requiredRole)) return true;

    const ROLE_NAMES = { trusted_editor: 'Trusted Editor', reviewer: 'Reviewer', admin: 'Administrator' };
    const restriction = requiredRole === 'owner'
        ? 'This page is restricted to the site owner.'
        : `This page is restricted to the ${ROLE_NAMES[requiredRole] || requiredRole} role and above.`;
    return window.customConfirm(
        `You do not have high enough clearance to submit an edit for this page. ${restriction} Do you still wish to edit the page?`,
        'EDIT ANYWAY', false, 'GO BACK');
};

