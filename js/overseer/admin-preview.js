/**
 * The Overseer's preview pane: opening a revision, the QA report, and the four
 * views of it (PENDING SUBMISSION, LIVE VERSION, DIFF VIEW side by side, and the
 * CHANGE LIST of every changed part).
 * @since v0.4, as part of admin.js
 * @touches page_data, pending_revisions, window.currentLive* and currentPending*,
 *   applyDeltaToData (submission_delta.js), loadPageDescriptions (page_render.js),
 *   drawOnePanePage (page_render.js) for a gallery or tool page,
 *   changeListWriter and drawDeltaChanges (change_list.js), setActiveRevisionTab (admin-diff.js),
 *   initPreviewStates (admin-modes.js), SideBySide.mount (side-by-side.js), live_strikes()
 * @watch the change list of a submission's parts is change_list.js, shared with History;
 *   a whole-page submission's is drawn here, from the tabs it changed
 * @watch every page is drawn on one stage, #preview-content-area, and a system page's
 *   draw changes its panes: each submission starts from the stage as overseer.html ships it
 * @see docs/overseer.md
 */

// The author's live strikes after their name, for the review team, who decide whether a
// decline counts as one. Not waited for: the preview draws meanwhile, and an answer for a
// submission the reviewer has left is dropped. A failed read leaves the line without it on
// purpose, since the author's card in Users says the count or the error.
async function showAuthorStrikes(rev) {
    if (!rev.author_id || !window.rolesMeet(window.currentUserRoles, 'reviewer')) return;
    const { data, error } = await window.supabaseClient.rpc('live_strikes', { p_user_ids: [rev.author_id] });
    if (error || !Array.isArray(data) || !data.length || window.activePreviewRevId !== rev.id) return;
    const count = document.createElement('span');
    count.className = 'admin-preview-strikes';
    count.textContent = `Strikes: ${data.length} of 3`;
    const line = document.getElementById('preview-status-text');
    // The same submission opened twice: the later answer replaces the earlier.
    const earlier = line.querySelector('.admin-preview-strikes');
    if (earlier) earlier.replaceWith(count);
    else line.append(' ', count);
}

async function previewRevision(revId) {
    const rev = window.currentQueueData.find(r => r.id === revId);
    if (!rev) return;

    const { data: authorRoleData } = await window.supabaseClient.from('user_roles').select('role').eq('user_id', rev.author_id);
    rev.author_roles = authorRoleData ? authorRoleData.map(r => r.role.toLowerCase()) : [];
    // From the page list, never the submission's page_type: that one is the
    // submitter's word, and it picks the renderer.
    const pageType = (await window.registeredPageType(rev.page_id)) || 'character';

    window.activePreviewRevId = rev.id;
    window.activePreviewCharId = rev.page_id;
    window.activePreviewPageType = pageType;
    freshPreviewStage();
    document.getElementById('preview-status-text').innerHTML = `REVIEWING: <strong class="admin-preview-status-highlight">${window.escapeHtml(rev.page_id.toUpperCase())}</strong> (By ${window.escapeHtml(rev.author_name)})`;
    showAuthorStrikes(rev);

    updateActionButtons(rev);
    renderQaReport(rev);
    if (typeof window.setQueueOpen === 'function') window.setQueueOpen(false);
    document.getElementById('preview-nav-sidebar').classList.remove('hidden');
    document.getElementById('preview-tab-nav').classList.remove('hidden');

    // A column list, so a new page_data column must be named here too.
    const { data: liveData } = await window.supabaseClient.from('page_data').select('desc_data, frame_data, tab_settings').eq('page_id', rev.page_id).single();
    window.currentLiveDescData = liveData ? liveData.desc_data : {};
    window.currentLiveFrameData = liveData ? liveData.frame_data : {};

    // Per revision: a reviewer works through different pages in one session.
    if (typeof window.applyOptionalTabsFromPageRow === 'function') {
        window.applyOptionalTabsFromPageRow(liveData);
    }

    if (rev.is_delta) {
        const { newDesc, newFrame } = window.applyDeltaToData(
            window.currentLiveDescData,
            window.currentLiveFrameData,
            rev.target_scope,
            rev.target_key,
            rev.delta_payload
        );
        window.currentPendingDescData = newDesc;
        window.currentPendingFrameData = newFrame;
    } else {
        window.currentPendingDescData = rev.desc_data || {};
        window.currentPendingFrameData = rev.frame_data || {};
    }

    // Before anything renders: picks the state the preview opens on, draws the
    // toggle, and adds the Ultimate tab when this revision has one.
    if (typeof window.initPreviewStates === 'function') window.initPreviewStates(rev);

    if (typeof window.updateAdminSidebar === 'function') window.updateAdminSidebar();

    const toggleBar = document.getElementById('version-toggle-bar');
    if (toggleBar) toggleBar.classList.remove('hidden');

    // One thing in the pane at a time.
    window.clearReviewPane();

    calculateTabDiffs(rev);

    if (window.activeChatChannel) { window.supabaseClient.removeChannel(window.activeChatChannel); }
    window.activeTypers.clear();
    if(typeof updateTypingText === 'function') updateTypingText();

    if (rev.status === 'ticket_open') {
        const ticketWorkspace = document.getElementById('ticket-workspace');
        ticketWorkspace.classList.remove('hidden');
        renderTicketWorkspace(rev, (rev.supporters || []).includes(window.currentUserId), (rev.opposers || []).includes(window.currentUserId));

        window.activeChatChannel = window.supabaseClient.channel('ticket-' + rev.id)
            .on('broadcast', { event: 'typing' }, payload => {
                if(payload.payload.user !== window.currentUsername) {
                    window.activeTypers.set(payload.payload.user, Date.now());
                    if(typeof updateTypingText === 'function') updateTypingText();
                }
            })
            .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'pending_revisions', filter: 'id=eq.' + rev.id }, payload => {
                const updatedRev = payload.new;
                const localRev = window.currentQueueData.find(r => r.id === rev.id);

                if (localRev) {
                    localRev.supporters = updatedRev.supporters || [];
                    localRev.opposers = updatedRev.opposers || [];
                    localRev.ticket_chat = updatedRev.ticket_chat || [];

                    if (window.activePreviewRevId === rev.id) {
                        renderTicketWorkspace(localRev, localRev.supporters.includes(window.currentUserId), localRev.opposers.includes(window.currentUserId));
                        updateActionButtons(localRev);
                    }
                }
            })
            .subscribe();
    } else {
        document.getElementById('ticket-workspace').classList.add('hidden');
    }

    const contentArea = document.getElementById('preview-content-area');
    contentArea.classList.add('active');

    let initMode = 'pending';
    if (rev.is_delta) {
        initMode = 'diff';

        // A ticket with several scopes opens on the first tab it touched; the strip's
        // markers show the rest.
        const unwrapped = window.unwrapModeDelta(rev.target_scope, rev.target_key);

        let activeTabId = null;
        if (rev.target_scope === 'multi' || rev.target_scope === 'clipInputs') {
            activeTabId = (window.changedTabs || [])[0] || 'overview';
        } else if (window.getKeyedSectionByScope(unwrapped.scope)) {
            // From the vocabulary: a tab name is not the scope plus an "s".
            activeTabId = window.getKeyedSectionByScope(unwrapped.scope).tab;
        } else if (unwrapped.scope === 'move') {
            activeTabId = unwrapped.key.split('::')[0];
        } else {
            activeTabId = 'overview';
        }

        window.setActiveRevisionTab(activeTabId);
    }

    switchVersionView(initMode);

    setTimeout(() => {
        const workspace = document.getElementById('ticket-workspace');
        const actionBtns = document.getElementById('preview-action-buttons');
        if (workspace && !workspace.classList.contains('hidden')) {
            workspace.scrollIntoView({ behavior: window.scrollMotion(), block: 'center' });
        } else if (actionBtns) {
            actionBtns.scrollIntoView({ behavior: window.scrollMotion(), block: 'center' });
        }
    }, 150);
}

/**
 * The contributor's QA report, in its own panel for any open submission.
 * @since v1.2
 * @watch all of it is contributor text: escaped. The evidence is a link only
 *   when it is one whole http(s) address, with the address as its text, so a
 *   reviewer sees where it goes. Anything else is shown as written.
 */
function renderQaReport(rev) {
    const panel = document.getElementById('qa-report-panel');
    const report = document.getElementById('qa-report');
    if (!panel || !report) return;

    const qa = (rev && rev.qa_metadata) || {};
    const evidence = typeof qa.evidence === 'string' ? qa.evidence.trim() : '';
    let evidenceHtml = 'No evidence linked.';
    if (/^https?:\/\/\S+$/i.test(evidence)) {
        evidenceHtml = `<a href="${window.escapeHtml(evidence)}" target="_blank" rel="noopener noreferrer" class="ticket-qa-link qa-report-evidence">${window.escapeHtml(evidence)}</a>`;
    } else if (evidence) {
        evidenceHtml = `<span class="qa-report-value qa-report-evidence">${window.escapeHtml(evidence)}</span>`;
    }

    report.innerHTML = `
        <div class="ticket-qa-field"><strong class="ticket-qa-label">Changelog:</strong><br><span class="qa-report-value">${qa.changelog ? window.escapeHtml(qa.changelog) : 'No changelog provided.'}</span></div>
        <div class="ticket-qa-field"><strong class="ticket-qa-label">Confidence:</strong><br>${qa.confidence ? window.escapeHtml(qa.confidence) : 'Unrated'}</div>
        <div><strong class="ticket-qa-label">Evidence:</strong><br>${evidenceHtml}</div>
    `;
    panel.classList.remove('hidden');
}

/**
 * Switches the pane between PENDING SUBMISSION, LIVE VERSION, DIFF VIEW (side by
 * side) and the CHANGE LIST.
 * @watch Page History is its own pane, not a mode here, so every mode hides it
 */
async function switchVersionView(mode) {
    // Remembered, so switching character state redraws the same view.
    window.activePreviewViewMode = mode;

    const historyContainer = document.getElementById('page-history-container');
    if (historyContainer) historyContainer.classList.add('hidden');
    const historyBtn = document.getElementById('btn-view-history');
    if (historyBtn) historyBtn.className = 'btn-sys btn-sys-regular version-toggle-btn';

    const btns = { 'pending': document.getElementById('btn-view-pending'), 'live': document.getElementById('btn-view-live'), 'diff': document.getElementById('btn-view-diff') };
    Object.values(btns).forEach(b => {
        if(!b) return;
        b.className = 'btn-sys btn-sys-regular version-toggle-btn';
    });

    if (mode === 'pending' && btns.pending) btns.pending.classList.add('btn-sys-blue');
    if (mode === 'live' && btns.live) btns.live.classList.add('btn-sys-green');
    // The change list is the side by side's other half, so DIFF VIEW stays lit.
    if ((mode === 'diff' || mode === 'list') && btns.diff) btns.diff.classList.add('btn-sys-purple');

    // A side by side still lining up lets go.
    sideBySideRun++;
    if (sideBySide) { sideBySide.destroy(); sideBySide = null; }
    // Two pages wide while it is up (admin.css).
    document.body.classList.toggle('sbs-active', mode === 'diff');

    if (mode === 'diff') {
        await renderSideBySideDiff();
        return;
    }

    // For what a page does not draw (an editor folder, a setting).
    if (mode === 'list') {
        document.querySelectorAll('.tab-content, .wiki-tab-content').forEach(el => {
            el.classList.add('hidden');
        });
        // A character revision uses overseer.html's own #tab-* panes, which carry neither
        // class above, so they are hidden by id.
        document.querySelectorAll('#preview-content-area > div[id^="tab-"]').forEach(el => {
            el.classList.add('hidden');
        });

        let diffContainer = document.getElementById('admin-diff-container');
        if (!diffContainer) {
            diffContainer = document.createElement('div');
            diffContainer.id = 'admin-diff-container';
            // Not .wiki-tab-content as well: that one lays its children out in a wrapping row.
            diffContainer.className = 'tab-content';
            const mainArea = document.querySelector('.main-content-area');
            if (mainArea) mainArea.appendChild(diffContainer);
        }

        diffContainer.innerHTML = `<h2 class="section-title diff-view-title">CHANGE LIST</h2>`;
        diffContainer.classList.remove('hidden');

        const rev = window.currentQueueData.find(r => r.id === window.activePreviewRevId);
        if (!rev) return;

        const changes = window.changeListWriter(diffContainer);
        const renderDiffBlock = changes.block;
        const renderEntryParts = changes.entryParts;

        if (rev.is_delta) {
            window.drawDeltaChanges(changes, rev, { desc: window.currentLiveDescData, frame: window.currentLiveFrameData }, window.activePreviewPageType);
        } else {
            if (window.changedTabs.length === 0) {
                diffContainer.innerHTML += `<p class="diff-no-changes">No changes detected.</p>`;
                return;
            }
            window.changedTabs.forEach(tab => {
                const oldTab = getTabData(tab, 'live') || {};
                const newTab = getTabData(tab, 'pending') || {};

                if (tab === 'overview') {
                    renderDiffBlock('Profile Metadata', oldTab.profile, newTab.profile);
                    renderDiffBlock('Playstyle Details', oldTab.playstyle, newTab.playstyle);
                    renderDiffBlock('Character Overview', oldTab.overview, newTab.overview);
                    renderDiffBlock('General Strategy', oldTab.strategy, newTab.strategy);

                    const oldExt = oldTab.extras || [];
                    const newExt = newTab.extras || [];
                    const extMax = Math.max(oldExt.length, newExt.length);
                    for (let i = 0; i < extMax; i++) {
                        const oT = oldExt[i]?.title; const nT = newExt[i]?.title;
                        if (oT !== nT) renderDiffBlock(`Custom Tab Title (${i + 1})`, { title: oT }, { title: nT });
                        renderDiffBlock(`Custom Tab Strategy: ${nT || oT || i}`, oldExt[i]?.content || [], newExt[i]?.content || []);
                    }
                } else if (tab === 'matchups') {
                    const oldMu = Array.isArray(oldTab) ? oldTab : [];
                    const newMu = Array.isArray(newTab) ? newTab : [];
                    const muMax = Math.max(oldMu.length, newMu.length);
                    for (let i = 0; i < muMax; i++) {
                        const oM = oldMu[i]?.opponent; const nM = newMu[i]?.opponent;
                        if (oM !== nM || oldMu[i]?.tier !== newMu[i]?.tier) {
                            renderDiffBlock(`Matchup Metadata (${i + 1})`, { opponent: oM, tier: oldMu[i]?.tier }, { opponent: nM, tier: newMu[i]?.tier });
                        }
                        renderDiffBlock(`Matchup Strategy: ${nM || oM || 'Unknown'}`, oldMu[i]?.content || [], newMu[i]?.content || []);
                    }
                } else if (window.getKeyedSectionByTab(tab)) {
                    // Counterplay, Starter Guide and any keyed section added later.
                    const section = window.getKeyedSectionByTab(tab);
                    const oldList = Array.isArray(oldTab) ? oldTab : [];
                    const newList = Array.isArray(newTab) ? newTab : [];
                    const max = Math.max(oldList.length, newList.length);
                    for (let i = 0; i < max; i++) {
                        const named = newList[i] || oldList[i];
                        renderEntryParts(section, oldList[i], newList[i], `: ${(named && named[section.keyField]) || 'Unknown'}`);
                    }
                }
                else if (window.FRAME_MOVE_CATEGORIES.includes(tab)) {
                    const oldMoves = Array.isArray(oldTab) ? oldTab : [];
                    const newMoves = Array.isArray(newTab) ? newTab : [];
                    const allMoveIds = Array.from(new Set([...oldMoves.map(m=>m.id), ...newMoves.map(m=>m.id)]));

                    // Narrowed to the state on screen, like getTabData.
                    const scopedDesc = (full) => (typeof window.resolveModeDesc === 'function'
                        ? window.resolveModeDesc(full || {}, window.activePreviewMode || null)
                        : (full || {}));

                    allMoveIds.forEach(mId => {
                        const oM = oldMoves.find(m => m.id === mId) || {};
                        const nM = newMoves.find(m => m.id === mId) || {};
                        if (JSON.stringify(oM) !== JSON.stringify(nM)) {
                            renderDiffBlock(`Move Stats & Frames (${mId})`, oM, nM);
                        }

                        const oStrat = scopedDesc(window.currentLiveDescData).moveStrategies?.[mId] || [];
                        const nStrat = scopedDesc(window.currentPendingDescData).moveStrategies?.[mId] || [];
                        if (JSON.stringify(oStrat) !== JSON.stringify(nStrat)) {
                            renderDiffBlock(`Move Strategy Text (${mId})`, oStrat, nStrat);
                        }
                    });
                }
            });
        }

        changes.finish();

        setTimeout(updateAdminTOC, 200);
        return;
    }

    await renderPreviewVersion(mode);

    setTimeout(updateAdminTOC, 300);
}

/**
 * Draws one version (live or pending) as the page draws it, for the two plain
 * views and each half of the side by side. Resolves once the move strategies
 * are in.
 * @since v1.2
 * @watch onlyTab (the side by side) leaves out the move tabs it was not asked for
 */
async function renderPreviewVersion(mode, onlyTab = null) {
    // The renderers narrow to a character state as the live page does: the desc data
    // arrives narrowed, and the frame data stays whole for loadMoveSection.
    const previewMode = window.activePreviewMode || null;
    window.activeCharacterMode = previewMode;
    // Through resolveModeDesc, so a state without its own portrait shows the
    // character's, as approving it would.
    const narrow = (full) => (typeof window.resolveModeDesc === 'function'
        ? window.resolveModeDesc(full || {}, previewMode)
        : (window.isBaseMode(previewMode) ? full : ((full && full.modeData) || {})[previewMode] || {}));

    const pending = mode === 'pending';
    window.currentEditorDescData = narrow(pending ? window.currentPendingDescData : window.currentLiveDescData);
    window.cachedMasterFrameData = window.cachedMasterFrameData || {};
    window.cachedMasterFrameData[window.activePreviewCharId] = pending ? window.currentPendingFrameData : window.currentLiveFrameData;

    // Every pane, the plain character ones too: a tab drawn only into an empty pane
    // (the Gallery) would keep the other version.
    document.querySelectorAll('.tab-content, .wiki-tab-content, #preview-content-area > div[id^="tab-"]').forEach(el => el.innerHTML = '');

    // Undoes the diff view's hiding, back to a fresh revision's default.
    const diffContainerToHide = document.getElementById('admin-diff-container');
    if (diffContainerToHide) diffContainerToHide.classList.add('hidden');

    // Back to the tab the strip names, not the default: the diff view hides every
    // pane, so the strip is the only record of where the reviewer was.
    const activeNavBtn = document.querySelector('#preview-tab-nav .btn-manga.active');
    const stripTabId = activeNavBtn ? activeNavBtn.id.replace(/^nav-/, '') : null;
    // The default when this page lacks the strip's tab.
    const restoreTabId = (stripTabId && document.getElementById(`tab-${stripTabId}`))
        ? stripTabId
        : window.getDefaultCharacterTabId();

    window.getCharacterTabIds({ includeInjected: true, editableOnly: true })
        .filter(tab => tab !== restoreTabId)
        .forEach(tab => {
            const el = document.getElementById(`tab-${tab}`);
            if (el) el.classList.add('hidden');
        });
    const tabToShow = document.getElementById(`tab-${restoreTabId}`);
    if (tabToShow) tabToShow.classList.remove('hidden');

    // setActiveRevisionTab moves the strip and the pane together. The sweep above
    // stays for when it returns early.
    if (typeof window.setActiveRevisionTab === 'function') {
        window.setActiveRevisionTab(restoreTabId);
    }

    window.currentEditorPageType = window.activePreviewPageType;

    if (window.activePreviewPageType === 'tierlist') {
        window.liveTierData = window.currentEditorDescData;

        const overviewTab = document.getElementById('tab-overview');
        if (overviewTab) {
            overviewTab.innerHTML = `
                <div id="tier-tabs-container"></div>
                <div id="tier-list-ui"></div>
                <div id="changelog-container" class="admin-changelog-container"></div>
            `;
            overviewTab.classList.remove('hidden');
        }

        if (typeof window.loadTierList === 'function') {
            await window.loadTierList();
        } else {
            console.warn("tierlist.js is not loaded in Admin.html");
        }
    } else if (window.isOnePanePage(window.activePreviewPageType)) {
        // Drawn as its readers see it, in the one pane the strip leaves it.
        const pane = document.getElementById('tab-overview');
        if (pane) await window.drawOnePanePage(window.activePreviewPageType, window.activePreviewCharId, pane);
    } else {
        if (typeof loadPageDescriptions === 'function') {
            await loadPageDescriptions(window.activePreviewCharId, window.activePreviewPageType);
        }

        if (window.activePreviewPageType !== 'system' && typeof loadMoveSection === 'function') {
            // The side by side asks for one tab, and drawing every move tab twice was most
            // of its wait.
            const moveTabs = window.FRAME_MOVE_CATEGORIES.filter(tab => !onlyTab || tab === onlyTab);
            for (const tab of moveTabs) {
                // Only when the tab exists: admin-modes.js adds Ultimate when a revision has it.
                if (tab === 'ultimateAtk' && !document.getElementById('tab-ultimateAtk')) continue;
                await loadMoveSection(window.activePreviewCharId, tab);
            }
        }
    }

    // A move's strategy text arrives 300ms later, and only a move tab has cards.
    const movesOnScreen = !onlyTab || (window.FRAME_MOVE_CATEGORIES || []).includes(onlyTab);
    if (movesOnScreen && window.moveStrategiesDrawn) await window.moveStrategiesDrawn;
    // The profile card's pager waits on navigation.json. It catches its own fetch,
    // and a failure must not stop the page drawing.
    if (window.profilePagerFilled) await Promise.resolve(window.profilePagerFilled).catch(() => {});
    // The format tags styled now, not on a timer, so each half is compared as a
    // reader sees it.
    if (typeof window.applyInternalStyling === 'function') window.applyInternalStyling();
}

// The side by side: the open tab drawn live then pending, each lifted out of its
// pane before the next, so no renderer finds the other's elements by id.
let sideBySide = null;
let sideBySideRun = 0;

function openRevisionTabId() {
    const btn = document.querySelector('#preview-tab-nav .btn-manga.active');
    const id = btn ? btn.id.replace(/^nav-/, '') : null;
    return id && document.getElementById(`tab-${id}`) ? id : window.getDefaultCharacterTabId();
}

// Into a holder that keeps the pane's layout classes but not its id.
function liftTabContent(tabId) {
    const holder = document.createElement('div');
    const pane = document.getElementById(`tab-${tabId}`);
    if (!pane) return holder;
    holder.className = pane.className;
    holder.classList.remove('hidden', 'active', 'tab-content');
    holder.classList.add('sbs-version');
    while (pane.firstChild) holder.appendChild(pane.firstChild);
    return holder;
}

function showDiffContainer() {
    document.querySelectorAll('.tab-content, .wiki-tab-content').forEach(el => el.classList.add('hidden'));
    document.querySelectorAll('#preview-content-area > div[id^="tab-"]').forEach(el => el.classList.add('hidden'));
    let host = document.getElementById('admin-diff-container');
    if (!host) {
        host = document.createElement('div');
        host.id = 'admin-diff-container';
        host.className = 'tab-content';
        const mainArea = document.querySelector('.main-content-area');
        if (mainArea) mainArea.appendChild(host);
    }
    host.classList.remove('hidden');
    return host;
}

async function renderSideBySideDiff() {
    // A tier list keeps the change list: its board redraws by id, which two copies
    // would confuse.
    if (window.activePreviewPageType === 'tierlist') {
        await switchVersionView('list');
        return;
    }

    const run = sideBySideRun;
    const tabId = openRevisionTabId();
    showDiffContainer().innerHTML = '<p class="sbs-note">Drawing both versions...</p>';

    // Its clips with the live page's inputs: DIFF VIEW reads as the proposed version.
    const inputs = { ...(window.currentLiveDescData || {}).clipInputs };
    window.comparedClipInputs = inputs;
    try {
        await renderPreviewVersion('live', tabId);
    } finally {
        // Another tab picked meanwhile is drawing with its own.
        if (window.comparedClipInputs === inputs) delete window.comparedClipInputs;
    }
    if (run !== sideBySideRun) return;
    const left = liftTabContent(tabId);

    await renderPreviewVersion('pending', tabId);
    if (run !== sideBySideRun) return;
    const right = liftTabContent(tabId);

    const host = showDiffContainer();
    const list = document.createElement('button');
    list.type = 'button';
    list.id = 'btn-view-list';
    list.className = 'btn-sys btn-sys-regular';
    list.textContent = 'CHANGE LIST';
    list.addEventListener('click', () => switchVersionView('list'));

    sideBySide = window.SideBySide.mount(host, left, right, {
        dataChanged: (window.changedTabs || []).includes(tabId),
        extraButtons: [list],
    });
    if (typeof window.applyInternalStyling === 'function') setTimeout(window.applyInternalStyling, 50);
    setTimeout(updateAdminTOC, 200);
}

// Every kind of page is drawn on one stage, and a system page takes the stage's panes
// for its own tabs (page_render.js), so each submission starts from the stage as
// overseer.html ships it.
let stageAsShipped = null;
function freshPreviewStage() {
    const stage = document.getElementById('preview-content-area');
    if (!stage || !stageAsShipped) return;
    stage.replaceChildren(...stageAsShipped.cloneNode(true).childNodes);
}
document.addEventListener('DOMContentLoaded', () => {
    const stage = document.getElementById('preview-content-area');
    if (stage) stageAsShipped = stage.cloneNode(true);
});

// A tab picked while DIFF VIEW is open shows that tab side by side, after
// setupTabs has switched the panes.
document.addEventListener('DOMContentLoaded', () => {
    const strip = document.getElementById('preview-tab-nav');
    if (!strip) return;
    strip.addEventListener('click', (e) => {
        if (!e.target.closest('.btn-manga') || window.activePreviewViewMode !== 'diff') return;
        setTimeout(() => switchVersionView('diff'), 0);
    });
});
