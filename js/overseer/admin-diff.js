/**
 * Which tabs a revision touched (marked in the strip), and the strip itself, including a
 * system or tier list page's own tabs. The change list is change_list.js, the inline text
 * diff diff-markers.js.
 * @since v0.4, as part of admin.js
 * @touches window.currentLive* and currentPending*, window.changedTabs,
 *   unwrapModeDelta, getCharacterTabIds, getKeyedSectionByScope and
 *   FIXED_BLOCK_SECTIONS (character_tabs.js), setupTabs (page_shell.js)
 * @watch every value is contributor text, escaped before it reaches the page. A
 *   new scope needs its tab here, or its change marks the wrong tab.
 * @see docs/overseer.md
 */

function getTabData(tab, mode) {
    const isFrame = window.FRAME_MOVE_CATEGORIES.includes(tab);

    // Narrowed to the character state on screen, never the base kit.
    const activeMode = window.activePreviewMode || null;
    const scopeDesc = (full) => (typeof window.resolveModeDesc === 'function'
        ? window.resolveModeDesc(full || {}, activeMode) : (full || {}));
    const scopeFrame = (full) => (typeof window.resolveModeFrame === 'function'
        ? window.resolveModeFrame(full || {}, activeMode) : (full || {}));

    const liveDesc = scopeDesc(window.currentLiveDescData);
    const liveFrame = scopeFrame(window.currentLiveFrameData);
    const pendDesc = scopeDesc(window.currentPendingDescData);
    const pendFrame = scopeFrame(window.currentPendingFrameData);

    const dataObj = mode === 'live' ? (isFrame ? liveFrame : liveDesc) : (isFrame ? pendFrame : pendDesc);

    if (tab === 'overview') return { profile: dataObj.profile, playstyle: dataObj.playstyle, overview: dataObj.overview, strategy: dataObj.strategy, extras: dataObj.extras };
    return dataObj[tab] || null;
}

/** The addresses of the clips whose inputs a revision changes. */
window.clipInputEdits = function (rev) {
    return window.submissionEdits(rev).filter(e => e.scope === 'clipInputs').map(e => e.key);
};

/** The character tabs that show a clip in one state, on either side of the revision under review. */
window.previewTabsShowingClip = (address, modeId) => window.tabsShowingClip(address, modeId,
    { desc: window.currentLiveDescData, frame: window.currentLiveFrameData },
    { desc: window.currentPendingDescData, frame: window.currentPendingFrameData });

/**
 * Works out which tabs the revision changed in the state on screen and marks
 * them in the strip. Re-run on a character-state switch (admin-modes.js).
 * @watch a state the revision changed is marked on its toggle instead
 */
function calculateTabDiffs(rev) {
    window.changedTabs = [];
    const clips = window.clipInputEdits(rev);

    if (window.activePreviewPageType === 'system' || window.activePreviewPageType === 'tierlist') {
        const oldTabs = window.currentLiveDescData.tabs || [];
        const newTabs = window.currentPendingDescData.tabs || [];
        const allTabIds = Array.from(new Set([...oldTabs.map(t=>t.tabId || t.id), ...newTabs.map(t=>t.tabId || t.id)]));

        allTabIds.forEach(tabId => {
            const oTab = oldTabs.find(t => (t.tabId || t.id) === tabId);
            const nTab = newTabs.find(t => (t.tabId || t.id) === tabId);
            const shown = clips.length ? window.clipAddressesIn(oTab, nTab) : new Set();
            if (JSON.stringify(oTab) !== JSON.stringify(nTab) || clips.some(c => shown.has(c))) window.changedTabs.push(tabId);
        });
    } else {
        if (rev && rev.is_delta) {
            const isBase = (m) => window.isBaseMode(m);
            const active = window.activePreviewMode || null;

            const addScopeTab = (rawScope, rawKey) => {
                // A state's edit marks the tab of the scope it wraps.
                const { modeId, scope, key } = window.unwrapModeDelta(rawScope, rawKey);

                // "Changed in the state on screen": a batch can span states, and each state is
                // marked on its toggle.
                if (!((isBase(modeId) && isBase(active)) || modeId === active)) return;

                // What belongs to the whole page has no tab, and a clip's inputs have those that
                // show it (below).
                if (Object.prototype.hasOwnProperty.call(window.PAGE_FIELDS, scope) || scope === 'clipInputs') return;

                // A system page's scopes never reach here: the page-type check at the top
                // catches them.
                const targetTab = window.scopeTab(scope, key) || 'overview';

                if (!window.changedTabs.includes(targetTab)) window.changedTabs.push(targetTab);
            };

            if (rev.target_scope === 'multi') rev.delta_payload.forEach(edit => addScopeTab(edit.scope, edit.key));
            else addScopeTab(rev.target_scope, rev.target_key);
            clips.flatMap(c => window.previewTabsShowingClip(c, active)).forEach((tab) => {
                if (!window.changedTabs.includes(tab)) window.changedTabs.push(tab);
            });
        } else {
            // The added Ultimate too, so a base-only character's ultimate edits mark it.
            const tabs = window.getCharacterTabIds({ includeInjected: true, editableOnly: true });
            tabs.forEach(tab => {
                const liveStr = JSON.stringify(getTabData(tab, 'live') || {});
                const pendStr = JSON.stringify(getTabData(tab, 'pending') || {});
                if (liveStr !== pendStr) window.changedTabs.push(tab);
            });
        }
    }

    if (typeof window.markChangedRevisionTabs === 'function') window.markChangedRevisionTabs();
}

/**
 * Selects a tab in the strip and shows its pane, without a real click.
 * @since v0.12
 * @watch setupTabs reacts only to clicks, so setting .active alone leaves the strip
 *   and the pane on different tabs
 */
window.setActiveRevisionTab = function(tabId) {
    const nav = document.getElementById('preview-tab-nav');
    if (!nav) return;

    const target = document.getElementById(`nav-${tabId}`);
    if (!target) return;

    nav.querySelectorAll('.btn-manga').forEach(btn => btn.classList.remove('active'));
    target.classList.add('active');

    document.querySelectorAll('#preview-content-area > div[id^="tab-"]').forEach(el => el.classList.add('hidden'));
    const content = document.getElementById(`tab-${tabId}`);
    if (content) content.classList.remove('hidden');
};

// Marks the tabs the revision changed: a merged ticket has no single tab to open on.
window.markChangedRevisionTabs = function() {
    const nav = document.getElementById('preview-tab-nav');
    if (!nav) return;

    nav.querySelectorAll('.btn-manga').forEach(btn => btn.classList.remove('tab-changed'));
    (window.changedTabs || []).forEach(tabId => {
        const btn = document.getElementById(`nav-${tabId}`);
        if (btn) btn.classList.add('tab-changed');
    });
};

/**
 * The strip's own tabs for a system or tier list page, in place of the character
 * tabs, and none for a page without tabs.
 */
window.updateAdminSidebar = function() {
    const navOverviewBtn = document.getElementById('nav-overview');
    const navContainer = navOverviewBtn ? navOverviewBtn.parentElement : null;
    if (!navContainer) return;

    navContainer.querySelectorAll('.system-nav-btn').forEach(btn => btn.remove());

    // A system page or a tier list shows its own tabs in place of the character's, which
    // come back for the next page. An optional tab it is off for stays out.
    const ownTabs = window.activePreviewPageType === 'system' || window.activePreviewPageType === 'tierlist';
    window.getCharacterTabIds({ editableOnly: true }).forEach(tab => {
        const btn = document.getElementById(`nav-${tab}`);
        if (btn) btn.classList.toggle('hidden', ownTabs);
    });

    // A page without tabs draws into the Overview pane. previewRevision shows the
    // strip again for the next revision.
    if (window.isOnePanePage(window.activePreviewPageType)) {
        navContainer.classList.add('hidden');
        window.setActiveRevisionTab('overview');
        return;
    }

    if (ownTabs) {
        const sysTabs = window.currentPendingDescData.tabs || window.currentLiveDescData.tabs || [];
        const tabIds = [];

        sysTabs.forEach((tab, idx) => {
            // A system page's tabs use tabId/tabLabel; a tier list's use id/label.
            const tabId = tab.tabId || tab.id;
            const tabLabel = tab.tabLabel || tab.label || tabId;
            tabIds.push(tabId);
            // The same markup as the character tabs, built as nodes since tabLabel is
            // contributor text.
            const btn = document.createElement('button');
            btn.id = `nav-${tabId}`;
            btn.className = `btn-manga btn-manga-slanted system-nav-btn ${idx === 0 ? 'active' : ''}`;

            const content = document.createElement('div');
            content.className = 'btn-manga-content';
            const text = document.createElement('span');
            text.className = 'btn-manga-text';
            text.textContent = tabLabel;
            content.appendChild(text);
            btn.appendChild(content);

            navContainer.appendChild(btn);

            btn.addEventListener('click', () => {
                setTimeout(updateAdminTOC, 150);
            });
        });

        if (typeof setupTabs === 'function') {
            setupTabs('nav', 'tab', tabIds, 'major');
        }
    }
};
