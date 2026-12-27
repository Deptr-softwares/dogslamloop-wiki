/**
 * Sync and the preview: the Block buffer written back into the page's data, the
 * live preview redrawn, and VIEW DIFF (side by side, or the change list).
 * @since v0.4, as part of editor.js
 * @touches currentStrategyBlocks (editor-blocks.js), window.currentEditorDescData
 *   and currentEditorFrameData, loadPageDescriptions and drawOnePanePage (page_render.js),
 *   approved_revisions, revisionPlace (submission_delta.js), diff-markers.js,
 *   side-by-side.js, window.notebookEditor (js/editor/notebook/), which takes
 *   over the buffer while it is on
 * @watch triggerManualSync and updateLivePreview branch on the page type and tab
 *   almost alike, and both decide where the buffer is written back: they stay
 *   together so they cannot drift
 * @see docs/editor.md
 */

// Writes the buffer back into what is open of a keyed section (character_tabs.js), an
// entry or the tab's introduction: the buffer reaches desc_data only on sync. Checked
// that the entry still exists, since a sync racing a delete could write into another
// topic. Not named `flush`: every file here shares one global scope.
function flushKeyedSection(id, blocks) {
    const section = window.getKeyedSectionByTab ? window.getKeyedSectionByTab(id) : null;
    const idx = (window.currentKeyedIndex || {})[id];
    if (!section || idx === undefined) return;
    const desc = window.editorTabDesc(id);
    const copy = JSON.parse(JSON.stringify(blocks));
    if (idx === 'intro') {
        desc[window.getTabIntro(id).field] = copy;
        return;
    }
    const entry = (desc[section.field] || [])[idx];
    if (entry) entry.content = copy;
}


// diffTextLCS and resolveDiffMarkers come from diff-markers.js, the file the
// review queue loads too.

// Preview only on Sync (Config): an edit still reaches the data, the UNDO history
// and the draft, and only the redraw waits. Everything through triggerManualSync
// draws (Sync and every section switch), so the preview never shows another place.
let previewSyncDepth = 0;
// A held edit leaves the preview behind for its own section only, so the next
// draw is a whole one: a single-section repaint would skip that section.
let previewMissedDraw = false;
function previewHeld() {
    return previewSyncDepth === 0 && !!window.editorConfig && window.editorConfig.get('previewOnSync') === true;
}

/**
 * Draws the preview now, also when Config holds it for Sync.
 * @since v1.1
 */
window.drawLivePreviewNow = function (skipHistory = false) {
    previewSyncDepth++;
    try {
        updateLivePreview(skipHistory);
    } finally {
        previewSyncDepth--;
    }
};

/**
 * The Sync button. A system page's triggerManualSync only flushes, so the redraw
 * is asked for here.
 * @since v1.1
 */
window.syncWorkspace = async function () {
    await window.triggerManualSync();
    if (window.currentEditorPageType === 'system') window.drawLivePreviewNow(true);
};

/**
 * Writes the Block buffer back into the section on screen, then redraws.
 */
window.triggerManualSync = async function () {
    previewSyncDepth++;
    try {
        await syncEditorBuffer();
    } finally {
        previewSyncDepth--;
    }
};

async function syncEditorBuffer() {
    // The notebook writes into the page as it goes, so its buffer is never a section.
    if (window.notebookEditor) {
        if (typeof window.saveLocalDraft === 'function') window.saveLocalDraft();
        return;
    }
    if (window.currentEditorPageType === 'system') {
        if (window.currentEditorDescData && window.currentEditorDescData.tabs) {
            let tab = window.currentEditorDescData.tabs[window.currentSystemTabIdx];
            if (tab && tab.sections && tab.sections[window.currentSystemSecIdx]) {
                tab.sections[window.currentSystemSecIdx].blocks = JSON.parse(JSON.stringify(currentStrategyBlocks));
            }
        }
        if (typeof window.saveLocalDraft === 'function') window.saveLocalDraft();
        return; // the character branch below must not run
    } else if (window.currentEditorPageType === 'tierlist' || window.currentEditorPageType === 'gallery') {
        // The tier list binds its own data on input, and the gallery bin writes through
        // to the page's items as it goes.
        if (typeof window.saveLocalDraft === 'function') window.saveLocalDraft();
        return;
    } else if (window.currentEditorPageType === 'tool') {
        // Intro and notes are two Block arrays behind one buffer, so the flush asks
        // which is on screen.
        if (typeof window.flushToolBlocks === 'function') window.flushToolBlocks();
        if (typeof window.renderToolPage === 'function' && window.currentEditorCharId) {
            window.renderToolPage(window.currentEditorCharId);
        }
        if (typeof window.saveLocalDraft === 'function') window.saveLocalDraft();
        return;
    }

    const tabId = window.currentEditorTabId;
    const frameTabs = window.FRAME_MOVE_CATEGORIES;

    if (frameTabs.includes(tabId) && typeof window.loadMoveSection === 'function') {
        let activeMoveId = new URLSearchParams(window.location.search).get('move'); 
        
        if (!activeMoveId) {
            const activeBtn = document.querySelector('[id^="move-nav-"].is-active');
            if (activeBtn) activeMoveId = activeBtn.id.replace('move-nav-', '');
        }
        
        if (activeMoveId) {
            await window.loadMoveSection(window.currentEditorCharId, tabId, activeMoveId);
        }
    }

    if (tabId === 'overview' && typeof renderFullOverviewPreview === 'function') {
        const sectionId = window.currentOverviewSection || 'overview';
        if (sectionId === 'overview') window.currentEditorDescData.overview = JSON.parse(JSON.stringify(currentStrategyBlocks));
        else if (sectionId === 'strategy') window.currentEditorDescData.strategy = JSON.parse(JSON.stringify(currentStrategyBlocks));
        else if (sectionId.startsWith('extra-')) window.currentEditorDescData.extras[parseInt(sectionId.split('-')[1])].content = JSON.parse(JSON.stringify(currentStrategyBlocks));
        
        renderFullOverviewPreview();
    } else if (tabId === 'matchups' && typeof renderMatchupsPreview === 'function') {
        if (window.currentEditorDescData && window.currentMatchupIndex !== undefined) {
            window.currentEditorDescData.matchups[window.currentMatchupIndex].content = JSON.parse(JSON.stringify(currentStrategyBlocks));
        }
        renderMatchupsPreview();
    } else if (window.getDocumentSections && window.getDocumentSections(tabId)) {
        // A document tab (Combos, Techs): the buffer belongs to whichever of its three
        // sections is open, and the tab is composed, not one Block list. The generic
        // branch would replace the tab with a bare Block dump.
        if (typeof window.flushDocumentSection === 'function') window.flushDocumentSection();
        window.renderDocumentPreview(tabId);
    } else if (window.usesSharedKeyedUI && window.usesSharedKeyedUI(tabId)) {
        // Any keyed section: the open entry's Blocks go back into it before the redraw.
        flushKeyedSection(tabId, currentStrategyBlocks);
        window.renderKeyedSectionPreview(tabId);
    } else if (typeof updateLivePreview === 'function') {
        updateLivePreview();
    }
    
    if (typeof window.saveLocalDraft === 'function') window.saveLocalDraft();
}

/**
 * Whether the system page's preview still matches this tab's data in all but
 * Block content, which gates the single-section repaint. A whole-tab check:
 * deleting a section shifts every index after it. False on anything it cannot
 * verify, which costs one full redraw.
 * @since v0.18
 */
window.systemPreviewMatchesData = function (tab) {
    if (!tab || !Array.isArray(tab.sections) || !tab.sections.length) return false;

    const container = document.getElementById(`tab-${tab.tabId}`);
    // Hidden means a tab switch, which must also move the nav highlight.
    if (!container || container.classList.contains('hidden')) return false;

    const rendered = container.querySelectorAll('.wiki-section');
    if (rendered.length !== tab.sections.length) return false;

    return tab.sections.every((section, idx) => {
        const content = document.getElementById(`system-${tab.tabId}-sec-${idx}`);
        if (!content || !content.parentElement) return false;

        const node = content.parentElement;
        if (!node.classList.contains('wiki-section')) return false;

        // textContent, so it compares with the raw title: escaped output would differ
        // for every title with an ampersand.
        const heading = node.querySelector('h2.section-title');
        if ((heading ? heading.textContent : '') !== (section.sectionTitle || '')) return false;

        // The renderer writes geometry inline, so it reads back exactly.
        const width = section.width === undefined ? null : `0 0 ${section.width}%`;
        if (width !== null && node.style.flex !== width) return false;

        return true;
    });
};

/**
 * Writes the buffer into the page's data, records history (unless skipHistory),
 * saves the draft and redraws the preview. The Block editor calls it after
 * every change.
 */
function updateLivePreview(skipHistory = false) {
    // The notebook's open Block is the buffer: it goes into its own place in the page.
    if (window.notebookEditor) {
        window.notebookEditor.blockChanged();
        return;
    }
    // Not while VIEW DIFF has another version in the editor's place
    // (drawTabApart): this would write the Workspace into that version.
    if (window.afterDrawingApart(() => updateLivePreview(skipHistory))) return;
    const draw = !previewHeld();
    if (!draw) previewMissedDraw = true;
    if (!skipHistory && typeof window.saveBlockHistory === 'function') {
        window.saveBlockHistory();
    }

    // The gallery bin writes through to the page's items and draws its own preview.
    if (window.currentEditorPageType === 'gallery') {
        if (!skipHistory && typeof window.saveLocalDraft === 'function') window.saveLocalDraft();
        return;
    }

    if (window.currentEditorPageType === 'tool') {
        if (typeof window.flushToolBlocks === 'function') window.flushToolBlocks();
        if (draw && typeof window.renderToolPage === 'function' && window.currentEditorCharId) {
            window.renderToolPage(window.currentEditorCharId);
        }
        if (!skipHistory && typeof window.saveLocalDraft === 'function') window.saveLocalDraft();
        return;
    }

    if (window.currentEditorPageType === 'system' || window.currentEditorPageType === 'tierlist') {
        if (window.currentEditorPageType === 'system') {
            let syncedTab = null;
            if (window.currentEditorDescData && window.currentEditorDescData.tabs) {
                let tab = window.currentEditorDescData.tabs[window.currentSystemTabIdx];
                if (tab && tab.sections && tab.sections[window.currentSystemSecIdx]) {
                    tab.sections[window.currentSystemSecIdx].blocks = JSON.parse(JSON.stringify(currentStrategyBlocks));
                    syncedTab = tab;
                }
            }

            if (!draw) {
                if (!skipHistory && typeof window.saveLocalDraft === 'function') window.saveLocalDraft();
                return;
            }

            // A system page repaints only the section being edited: a full rebuild per
            // keystroke re-rendered the whole document. Only while the structural check
            // above passes, so anything structural takes the full rebuild. A missed case
            // costs a redraw, never a stale preview.
            if (syncedTab && !previewMissedDraw && window.systemPreviewMatchesData(syncedTab)
                && typeof window.populateTextSection === 'function') {
                window.populateTextSection(
                    `system-${syncedTab.tabId}-sec-${window.currentSystemSecIdx}`,
                    '',
                    syncedTab.sections[window.currentSystemSecIdx].blocks,
                    'system-content');
                if (!skipHistory && typeof window.saveLocalDraft === 'function') window.saveLocalDraft();
                return;
            }

            previewMissedDraw = false;
            if (typeof window.loadPageDescriptions === 'function') window.loadPageDescriptions(window.currentEditorCharId, 'system');
            setTimeout(() => {
                if (window.currentEditorDescData && window.currentEditorDescData.tabs) {
                    const activeTabId = window.currentEditorDescData.tabs[window.currentSystemTabIdx]?.tabId;
                    if (activeTabId) {
                        const previewPane = document.querySelector('.live-preview-pane');
                        if (previewPane) {
                            previewPane.querySelectorAll('#system-dynamic-nav .btn-manga').forEach(btn => btn.classList.remove('active'));
                            const navBtn = previewPane.querySelector(`#nav-${activeTabId}`);
                            if (navBtn) navBtn.classList.add('active');
                            
                            previewPane.querySelectorAll('.main-content-area > .tab-content').forEach(tab => tab.classList.add('hidden'));
                            const contentTab = previewPane.querySelector(`#tab-${activeTabId}`);
                            if (contentTab) contentTab.classList.remove('hidden');
                        }
                    }
                }
            }, 150);
        } else if (window.currentEditorPageType === 'tierlist') {
            if (!skipHistory && typeof window.saveLocalDraft === 'function') window.saveLocalDraft();
            return; 
        }
        
        if (!skipHistory && typeof window.saveLocalDraft === 'function') window.saveLocalDraft();
        return; // the character branch below must not run
    }

    const previewPane = document.querySelector('.live-preview-pane');
    let openAccordions = [];
    if (previewPane) {
        openAccordions = Array.from(previewPane.querySelectorAll('details')).map(d => ({
            title: d.querySelector('summary')?.textContent.trim(),
            isOpen: d.open
        }));
    }

    const urlParams = new URLSearchParams(window.location.search);
    // The tab triggerManualSync reads, with editor-core.js's own default: a raw
    // ?tab= gave null when the URL had none, and built a phantom section from the
    // previous section's Blocks.
    const tabId = window.currentEditorTabId || urlParams.get('tab') || 'overview';
    const frameTabs = window.FRAME_MOVE_CATEGORIES;

    if (frameTabs.includes(tabId)) {
        let activeMoveId = urlParams.get('move'); 
        if (!activeMoveId && window.currentEditorTabId) {
            const activeBtn = document.querySelector('[id^="move-nav-"].is-active');
            if (activeBtn) activeMoveId = activeBtn.id.replace('move-nav-', '');
        }
        
        if (activeMoveId && window.currentEditorDescData) {
            if (!window.currentEditorDescData.moveStrategies) {
                window.currentEditorDescData.moveStrategies = {};
            }
            window.currentEditorDescData.moveStrategies[activeMoveId] = JSON.parse(JSON.stringify(currentStrategyBlocks));
        }

        if (draw && activeMoveId && typeof window.populateTextSection === 'function') {
            const targetId = `strategy-${activeMoveId}`;
            let previewTarget = document.getElementById(targetId);
            
            if (!previewTarget) {
                previewTarget = document.createElement('div');
                previewTarget.id = targetId;
                const fallbackContainer = document.getElementById(`tab-${tabId}`) || document.querySelector('.live-preview-pane .main-content-area');
                if (fallbackContainer) fallbackContainer.appendChild(previewTarget);
            }

            window.populateTextSection(targetId, 'Move Overview and Strategy', currentStrategyBlocks, 'move-strategy');
            if (typeof window.applyInternalStyling === 'function') setTimeout(window.applyInternalStyling, 50);
        }

    } else if (tabId === 'overview') {
        const sectionId = window.currentOverviewSection || 'overview';

        if (sectionId === 'overview') {
            if (window.currentEditorDescData) window.currentEditorDescData.overview = JSON.parse(JSON.stringify(currentStrategyBlocks));
        } else if (sectionId === 'strategy') {
            if (window.currentEditorDescData) window.currentEditorDescData.strategy = JSON.parse(JSON.stringify(currentStrategyBlocks));
        } else if (sectionId.startsWith('extra-')) {
            const idx = parseInt(sectionId.split('-')[1]);
            if (window.currentEditorDescData) window.currentEditorDescData.extras[idx].content = JSON.parse(JSON.stringify(currentStrategyBlocks));
        }

        if (draw) renderFullOverviewPreview();

    } else if (tabId === 'matchups') {
        if (window.currentEditorDescData && window.currentMatchupIndex !== undefined && window.currentEditorDescData.matchups[window.currentMatchupIndex]) {
            window.currentEditorDescData.matchups[window.currentMatchupIndex].content = JSON.parse(JSON.stringify(currentStrategyBlocks));
        }
        if (draw && typeof renderMatchupsPreview === 'function') renderMatchupsPreview();

    } else if (window.getDocumentSections && window.getDocumentSections(tabId)) {
        // As in triggerManualSync: this runs on every keystroke in a Block.
        if (typeof window.flushDocumentSection === 'function') window.flushDocumentSection();
        if (draw && typeof window.renderDocumentPreview === 'function') window.renderDocumentPreview(tabId);

    } else if (window.usesSharedKeyedUI && window.usesSharedKeyedUI(tabId)) {
        flushKeyedSection(tabId, currentStrategyBlocks);
        if (draw && typeof window.renderKeyedSectionPreview === 'function') window.renderKeyedSectionPreview(tabId);

    } else if (draw) {
        // The buffer straight into the preview, with no data to write it into.
        if (typeof window.populateTextSection === 'function') {
            const targetId = `tab-${tabId}`;
            let previewTarget = document.getElementById(targetId);
            
            if (!previewTarget) {
                previewTarget = document.createElement('div');
                previewTarget.id = targetId;
                const fallbackContainer = document.querySelector('.live-preview-pane .main-content-area');
                if (fallbackContainer) fallbackContainer.appendChild(previewTarget);
            }

            const sectionTitle = `Editing ${tabId}`;
            window.populateTextSection(targetId, sectionTitle, currentStrategyBlocks);
            if (typeof window.applyInternalStyling === 'function') setTimeout(window.applyInternalStyling, 50); 
        }
    }
    
    if (!skipHistory && typeof window.saveLocalDraft === 'function') {
        window.saveLocalDraft();
    }
    if (!draw) return;

    if (previewPane) {
        setTimeout(() => {
            previewPane.querySelectorAll('details').forEach(d => {
                const title = d.querySelector('summary')?.textContent.trim();
                const match = openAccordions.find(o => o.title === title && o.isOpen);
                if (match) d.open = true;
            });
        }, 50);
    }

    if (typeof window.refreshTOC === 'function') setTimeout(window.refreshTOC, 100);
    
    // Math in the live preview, fetched the first time there is some.
    setTimeout(() => window.renderMathIfAny(document.querySelector('.live-preview-pane')), 150);
}

/**
 * VIEW DIFF: a "Compare with" picker over the side by side the Overseer uses
 * (side-by-side.js). The left side is the live page, or a past version from the
 * approved edits the site knows the whole page after; the right side is the page
 * in this editor. CHANGE LIST is the list (renderDiffView).
 */
window.toggleDiffMode = async function() {
    window.isDiffModeActive = !window.isDiffModeActive;
    const btn = document.getElementById('btn-toggle-diff');

    if (window.isDiffModeActive) {
        btn.className = "btn-sys btn-sys-purple btn-purple-fill";
        btn.textContent = "EXIT DIFF";
        await window.showEditorSideBySide();
    } else {
        btn.className = "btn-sys btn-sys-purple";
        btn.textContent = "VIEW DIFF";

        editorSideBySideRun++;
        if (editorSideBySide) { editorSideBySide.destroy(); editorSideBySide = null; }
        workspaceKeptOpen = false;
        foldWorkspace(false);
        const diffCont = document.getElementById('diff-view-container');
        if (diffCont) diffCont.remove();

        const standardCont = document.getElementById('standard-preview-container');
        if (standardCont) standardCont.classList.remove('hidden');
    }
};

let editorSideBySide = null;
let editorSideBySideRun = 0;

// While the side by side is up, the Workspace folds away, so each half gets half
// the window. The bar's WORKSPACE button brings it back for this VIEW DIFF; a
// view without that button unfolds it, since EXIT DIFF is in it.
let workspaceKeptOpen = false;
function foldWorkspace(fold) {
    const layout = document.querySelector('.editor-layout-split');
    if (layout) layout.classList.toggle('sbs-workspace-folded', fold);
}

// Set while drawTabApart has the preview's ids parked and another version in the
// editor's place. A typing pause that runs out then (the forms wait 400ms) would
// write the Workspace into that version, so what those timers call waits and
// runs in order afterwards. afterDrawingApart returns true when it waited.
let drawingApart = false;
const waitingForEditorData = [];
window.afterDrawingApart = function (fn) {
    if (!drawingApart) return false;
    waitingForEditorData.push(fn);
    return true;
};
let compareWith = 'live';
let pastVersions = null;
const pastVersionPages = new Map();

// Only the editor's own data from here: a state's slice, as editor-modes.js cuts it.
function editorModeSlice(master) {
    const mode = window.editorActiveMode;
    if (!master || !mode || window.isBaseMode(mode)) return master || {};
    return (master.modeData && master.modeData[mode]) || {};
}

function editorDiffHost() {
    const standard = document.getElementById('standard-preview-container');
    if (standard) standard.classList.add('hidden');
    let host = document.getElementById('diff-view-container');
    if (!host) {
        host = document.createElement('div');
        host.id = 'diff-view-container';
        host.className = 'main-content-area';
        document.querySelector('main.main-content').appendChild(host);
    }
    host.innerHTML = '';
    return host;
}

function editorDiffTabId() {
    if (window.currentEditorPageType === 'system') {
        const tab = ((window.currentEditorDescData || {}).tabs || [])[window.currentSystemTabIdx];
        return tab ? tab.tabId : null;
    }
    return window.currentEditorTabId || 'overview';
}

const pastVersionDate = (iso) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

// The approved edits the site knows the whole page after (approved_at set, from
// migration 20261029000001 on). Older ones only know what they changed, and stay
// on the History page.
async function loadPastVersions() {
    if (pastVersions) return pastVersions;
    const { data, error } = await window.supabaseClient
        .from('approved_revisions')
        .select('id, author_name, approved_at, is_delta, target_scope, target_key')
        .eq('page_id', window.currentEditorCharId)
        .not('approved_at', 'is', null)
        .order('approved_at', { ascending: false })
        .limit(50);
    if (error) {
        // Not kept, so the next VIEW DIFF asks again.
        console.warn('[Editor] Past versions could not be listed:', error.message);
        return [];
    }
    pastVersions = (data || []).map(rev => ({
        id: rev.id,
        date: pastVersionDate(rev.approved_at),
        label: `${pastVersionDate(rev.approved_at)}, ${rev.author_name || 'someone'} (${window.revisionPlace(rev)})`,
    }));
    return pastVersions;
}

// The left side: the live page as loaded, or a past version. The open state's data, or
// the character's whole data for a tab that is the same on every state.
async function comparedVersion(id, tabId) {
    const inputsOf = (whole) => (whole && whole.clipInputs) || {};
    if (id === 'live') {
        return {
            desc: window.editorTabCloudDesc(tabId), frame: window.originalCloudMasterFrame || window.originalCloudFrameData || {},
            clipInputs: inputsOf(window.originalCloudMasterDesc || window.originalCloudDescData),
        };
    }
    if (!pastVersionPages.has(id)) {
        const { data, error } = await window.supabaseClient.rpc('get_page_after_revision', { target_revision_id: id });
        if (error || !data) return { error: error ? error.message : 'the site does not have the whole page after that edit' };
        pastVersionPages.set(id, data);
    }
    const page = pastVersionPages.get(id);
    const whole = window.currentEditorPageType === 'system' || window.isCharacterWideTab(tabId);
    const desc = whole ? (page.desc_data || {}) : editorModeSlice(page.desc_data || {});
    return { desc, frame: page.frame_data || {}, clipInputs: inputsOf(page.desc_data) };
}

// One version of a tab in a box of its own, so the preview stays as it was. While
// it draws, every id in the preview is parked and this box is first in the pane,
// so a renderer looking an id up finds this copy. `version` null is the editor's.
async function drawTabApart(tabId, version) {
    const charId = window.currentEditorCharId;
    const pageType = window.currentEditorPageType || 'character';
    const main = document.querySelector('.live-preview-pane main.main-content');
    const standard = document.getElementById('standard-preview-container');
    const holder = document.createElement('div');
    if (!main || !standard) return holder;

    drawingApart = true;
    const parked = Array.from(standard.querySelectorAll('[id]'));
    parked.forEach(el => { el.dataset.sbsParked = el.id; el.removeAttribute('id'); });

    const host = document.createElement('div');
    host.className = 'main-content-area sbs-render-host';
    if (pageType !== 'system') {
        const box = document.createElement('div');
        box.id = `tab-${tabId}`;
        const twin = parked.find(el => el.dataset.sbsParked === `tab-${tabId}`);
        box.className = twin ? twin.className : 'tab-content';
        box.classList.remove('hidden');
        host.appendChild(box);
    }
    main.insertBefore(host, main.firstChild);

    const saved = {
        desc: window.currentEditorDescData,
        frameView: window.currentEditorFrameData,
        frame: (window.cachedMasterFrameData || {})[charId],
    };
    window.cachedMasterFrameData = window.cachedMasterFrameData || {};
    if (version) {
        window.currentEditorDescData = version.desc;
        window.currentEditorFrameData = editorModeSlice(version.frame);
        window.cachedMasterFrameData[charId] = version.frame;
        // Its clips with that version's inputs, not the editor's.
        window.comparedClipInputs = version.clipInputs;
    }
    try {
        if (window.isOnePanePage(pageType)) {
            await window.drawOnePanePage(pageType, charId, document.getElementById(`tab-${tabId}`));
        } else {
            const movesOnScreen = (window.FRAME_MOVE_CATEGORIES || []).includes(tabId);
            if (movesOnScreen && typeof window.loadMoveSection === 'function') await window.loadMoveSection(charId, tabId);
            if (typeof window.loadPageDescriptions === 'function') await window.loadPageDescriptions(charId, pageType);
            // Move strategies and the profile card's Previous and Next tiles come in after
            // the rest (page_render.js).
            if (movesOnScreen && window.moveStrategiesDrawn) await window.moveStrategiesDrawn;
            if (window.profilePagerFilled) await Promise.resolve(window.profilePagerFilled).catch(() => {});
        }
        if (typeof window.applyInternalStyling === 'function') window.applyInternalStyling();

        const drawn = document.getElementById(`tab-${tabId}`);
        if (drawn) {
            holder.className = drawn.className;
            holder.classList.remove('hidden', 'active', 'tab-content');
            holder.classList.add('sbs-version');
            while (drawn.firstChild) holder.appendChild(drawn.firstChild);
        }
        return holder;
    } finally {
        window.currentEditorDescData = saved.desc;
        window.currentEditorFrameData = saved.frameView;
        window.cachedMasterFrameData[charId] = saved.frame;
        delete window.comparedClipInputs;
        host.remove();
        parked.forEach(el => { el.id = el.dataset.sbsParked; delete el.dataset.sbsParked; });
        drawingApart = false;
        waitingForEditorData.splice(0).forEach(fn => fn());
    }
}

function comparePicker() {
    const wrap = document.createElement('label');
    wrap.className = 'sbs-compare';
    wrap.append('Compare with ');
    const select = document.createElement('select');
    select.id = 'sbs-compare-with';
    select.className = 'editor-select';
    // new Option sets text, never markup: an author's name is contributor text.
    select.append(new Option('The live page', 'live'));
    (pastVersions || []).forEach(v => select.append(new Option(v.label, v.id)));
    if (!(pastVersions || []).length) {
        const none = new Option('No past versions since Oct 29, 2026', '');
        none.disabled = true;
        select.append(none);
    }
    select.value = compareWith;
    // `change`: the site's dropdown only dispatches change.
    select.addEventListener('change', () => {
        if (!select.value) return;
        compareWith = select.value;
        window.showEditorSideBySide();
    });
    wrap.appendChild(select);
    return wrap;
}

// The list behind the side by side, and the way back from it.
function changeListButton() {
    const list = document.createElement('button');
    list.type = 'button';
    list.className = 'btn-sys btn-sys-regular';
    list.textContent = 'CHANGE LIST';
    list.addEventListener('click', () => {
        editorSideBySideRun++;
        if (editorSideBySide) { editorSideBySide.destroy(); editorSideBySide = null; }
        foldWorkspace(false);
        window.renderDiffView();
        const back = document.createElement('button');
        back.type = 'button';
        back.className = 'btn-sys btn-sys-purple';
        back.textContent = 'SIDE BY SIDE';
        back.addEventListener('click', () => window.showEditorSideBySide());
        const container = document.getElementById('diff-view-container');
        if (container) container.prepend(back);
    });
    return list;
}

/**
 * Draws the side by side. A version that will not draw says so, with the list and
 * the picker still in reach.
 * @since v1.2
 */
window.showEditorSideBySide = async function () {
    const run = ++editorSideBySideRun;
    try {
        await drawEditorSideBySide(run);
    } catch (err) {
        console.error('[Editor] The side by side could not be drawn:', err);
        if (run !== editorSideBySideRun) return;
        const workspace = document.querySelector('.editor-workspace');
        if (workspace) workspace.inert = false;
        foldWorkspace(false);
        const host = editorDiffHost();
        host.innerHTML = '';
        const note = document.createElement('p');
        note.className = 'sbs-note';
        note.textContent = `The two versions could not be drawn side by side: ${(err && err.message) || err}.`;
        host.append(comparePicker(), changeListButton(), note);
    }
};

async function drawEditorSideBySide(run) {
    if (editorSideBySide) { editorSideBySide.destroy(); editorSideBySide = null; }
    const host = editorDiffHost();

    // A tier list is not drawn whole: it keeps the list.
    const kind = window.currentEditorPageType || 'character';
    if (!['character', 'system'].includes(kind) && !window.isOnePanePage(kind)) {
        window.renderDiffView();
        return;
    }
    host.innerHTML = '<p class="sbs-note">Drawing both versions...</p>';

    // Saved first, so both sides are drawn from what was typed.
    if (typeof window.triggerManualSync === 'function') await window.triggerManualSync();
    await loadPastVersions();
    const tabId = editorDiffTabId();
    const base = await comparedVersion(compareWith, tabId);
    if (run !== editorSideBySideRun) return;
    if (base.error) {
        foldWorkspace(false);
        host.innerHTML = '';
        const note = document.createElement('p');
        note.className = 'sbs-note';
        note.textContent = `That version could not be loaded: ${base.error}.`;
        host.append(comparePicker(), note);
        return;
    }

    // Nothing typed while both are drawn can land in the wrong one.
    const workspace = document.querySelector('.editor-workspace');
    if (workspace) workspace.inert = true;
    let left;
    let right;
    try {
        left = await drawTabApart(tabId, base);
        right = await drawTabApart(tabId, null);
    } finally {
        if (workspace) workspace.inert = false;
    }
    if (run !== editorSideBySideRun) return;

    const past = (pastVersions || []).find(v => v.id === compareWith);
    const labels = past
        ? { left: past.date.toUpperCase(), leftHint: 'red: not in your editor', right: 'YOUR EDITOR', rightHint: 'green: new since then', onlyRight: 'Not in that version', onlyLeft: 'Not in your editor' }
        : { left: 'LIVE PAGE', leftHint: 'red: goes', right: 'YOUR EDITOR', rightHint: 'green: comes', onlyRight: 'Not on the live page', onlyLeft: 'Not in your editor' };

    const extra = [comparePicker()];
    // The list compares with the live page only.
    if (!past) extra.push(changeListButton());

    const workspaceBtn = document.createElement('button');
    workspaceBtn.type = 'button';
    workspaceBtn.className = 'btn-sys btn-sys-regular sbs-workspace-toggle';
    const showWorkspaceState = () => {
        workspaceBtn.textContent = workspaceKeptOpen ? 'HIDE WORKSPACE' : '◀ WORKSPACE';
        workspaceBtn.setAttribute('aria-expanded', String(workspaceKeptOpen));
    };
    workspaceBtn.addEventListener('click', () => {
        workspaceKeptOpen = !workspaceKeptOpen;
        foldWorkspace(!workspaceKeptOpen);
        showWorkspaceState();
    });
    showWorkspaceState();
    foldWorkspace(!workspaceKeptOpen);

    editorSideBySide = window.SideBySide.mount(host, left, right, { labels, leadButtons: [workspaceBtn], extraButtons: extra });
}

window.renderDiffView = function() {
    document.getElementById('standard-preview-container').classList.add('hidden');
    
    let diffContainer = document.getElementById('diff-view-container');
    if (!diffContainer) {
        diffContainer = document.createElement('div');
        diffContainer.id = 'diff-view-container';
        diffContainer.className = 'main-content-area';
        
        document.querySelector('main.main-content').appendChild(diffContainer);
    }
    
    diffContainer.innerHTML = '<h2 class="section-title">REVISION COMPARISON</h2>';
    let changesFound = false;
    let diffRenderQueue = []; 

    const compareAndRender = (sectionName, oldData, newData, type = 'blocks') => {
        if (window.editorDataDiffers(oldData, newData)) {
            changesFound = true;
            const safeId = sectionName.replace(/[^a-zA-Z0-9]/g, '-').toLowerCase() + '-' + Math.floor(Math.random() * 10000);

            if (type === 'blocks') {
                const oldBlocks = Array.isArray(oldData) ? oldData : [];
                const newBlocks = Array.isArray(newData) ? newData : [];

                const diffedBlocks = window.diffBlocks(oldBlocks, newBlocks);

                // A section's name and the JSON below carry contributor text: both escaped.
                diffContainer.innerHTML += `
                    <div class="diff-container">
                        <h3 class="diff-section-title">${window.escapeHtml(sectionName.toUpperCase())}</h3>
                        <div id="diff-inline-${safeId}" class="diff-inline-target"></div>
                    </div>
                `;
                diffRenderQueue.push(() => {
                    if (typeof window.populateTextSection === 'function') window.populateTextSection(`diff-inline-${safeId}`, '', diffedBlocks);
                    // As in the reviewer's view: the renderer escapes the text, then the markers
                    // become tags. No typeof guard: a missing diff-markers.js should throw where
                    // someone sees it.
                    window.resolveDiffMarkers(document.getElementById(`diff-inline-${safeId}`));
                });
            } else {
                // The diff-stacked-* classes the Overseer's raw view uses (admin-preview.js).
                diffContainer.innerHTML += `
                    <div class="diff-container diff-container-raw">
                        <h3 class="diff-section-title">${window.escapeHtml(sectionName.toUpperCase())}</h3>
                        <div class="diff-stacked-old">
                            <div class="diff-stacked-label old">[-] LIVE CLOUD DATA</div>
                            <pre class="diff-stacked-pre old">${window.escapeHtml(String(JSON.stringify(oldData, null, 2)))}</pre>
                        </div>
                        <div class="diff-stacked-new">
                            <div class="diff-stacked-label new">[+] SUGGESTED REVISION</div>
                            <pre class="diff-stacked-pre new">${window.escapeHtml(String(JSON.stringify(newData, null, 2)))}</pre>
                        </div>
                    </div>
                `;
            }
        }
    };

    const compareArrayOfObjects = (sectionPrefix, oldArr, newArr, keyProp, type) => {
        const oldMap = new Map((oldArr || []).map(item => [item[keyProp] || 'Unknown', item]));
        const newMap = new Map((newArr || []).map(item => [item[keyProp] || 'Unknown', item]));
        const allKeys = Array.from(new Set([...oldMap.keys(), ...newMap.keys()]));
        allKeys.forEach(key => {
            if (type === 'blocks') compareAndRender(`${sectionPrefix}: ${key}`, oldMap.get(key)?.content, newMap.get(key)?.content, 'blocks');
            else compareAndRender(`${sectionPrefix}: ${key}`, oldMap.get(key), newMap.get(key), 'json');
        });
    };

    compareAndRender('Profile Metadata', window.originalCloudDescData.profile, window.currentEditorDescData.profile, 'profile');
    compareAndRender('Playstyle Data', window.originalCloudDescData.playstyle, window.currentEditorDescData.playstyle, 'json');
    compareAndRender('Character Overview', window.originalCloudDescData.overview, window.currentEditorDescData.overview, 'blocks');
    compareAndRender('General Strategy', window.originalCloudDescData.strategy, window.currentEditorDescData.strategy, 'blocks');
    compareArrayOfObjects('Custom Tab', window.originalCloudDescData.extras, window.currentEditorDescData.extras, 'title', 'blocks');
    // Every keyed section and every part of its entries, and every fixed Block section
    // (Read First), so what Submit sends shows in the summary read before it: one
    // missing here would submit unseen.
    (window.getKeyedSections ? window.getKeyedSections() : []).forEach(s => {
        const byKey = (desc) => new Map((desc[s.field] || []).map(e => [e[s.keyField] || 'Unknown', e]));
        const before = byKey(window.editorTabCloudDesc(s.tab));
        const now = byKey(window.editorTabDesc(s.tab));
        new Set([...before.keys(), ...now.keys()]).forEach(key => {
            const old = window.keyedEntryParts(s, before.get(key));
            window.keyedEntryParts(s, now.get(key)).forEach((part, i) => {
                const name = [s.entryLabel, part.kind === 'blocks' && part.label === 'Notes' ? '' : part.label].filter(Boolean).join(' ');
                compareAndRender(`${name}: ${key}`, old[i].data, part.data, part.kind === 'blocks' ? 'blocks' : 'json');
            });
        });
    });
    (window.FIXED_BLOCK_SECTIONS || []).forEach(f => {
        const label = `${window.getCharacterTabLabels()[f.tab]}: ${f.label}`;
        compareAndRender(label, window.editorTabCloudDesc(f.tab)[f.field], window.editorTabDesc(f.tab)[f.field], 'blocks');
    });
    window.editorPageFieldChanges().forEach(({ field, before, after }) => {
        window.pageFieldParts(field, before, after).forEach(part => compareAndRender(part.label, part.before, part.after, 'blocks'));
    });
    window.editorClipInputChanges().forEach(({ address, before, after }) => {
        compareAndRender(`Inputs of ${window.clipFileName(address)}`, ...window.clipInputBlocks(before, after), 'blocks');
    });

    // Order: the submit scan (editor-core.js) and this summary both decide whether a
    // reorder counts, and must agree, or the editor submits a reorder while saying
    // nothing changed. A list that gained or lost an entry is reported above.
    const compareOrder = (label, oldList, newList, keyField) => {
        const o = (oldList || []).map(e => (e ? e[keyField] : null)).filter(v => v != null).map(String);
        const n = (newList || []).map(e => (e ? e[keyField] : null)).filter(v => v != null).map(String);
        if (o.length !== n.length || !o.length) return;
        if (o.join(' ') === n.join(' ')) return;
        if ([...o].sort().join(' ') !== [...n].sort().join(' ')) return;
        compareAndRender(`${label} order`, { order: o }, { order: n }, 'json');
    };

    compareOrder('Custom Tab', window.originalCloudDescData.extras, window.currentEditorDescData.extras, 'title');
    (window.getKeyedSections ? window.getKeyedSections() : []).forEach(sec => {
        compareOrder(sec.entryLabel, window.editorTabCloudDesc(sec.tab)[sec.field],
            window.editorTabDesc(sec.tab)[sec.field], sec.keyField);
    });
    (window.FRAME_MOVE_CATEGORIES || []).forEach(cat => {
        const labels = window.getCharacterTabLabels ? window.getCharacterTabLabels() : {};
        compareOrder(labels[cat] || cat, (window.originalCloudFrameData || {})[cat],
            (window.currentEditorFrameData || {})[cat], 'id');
    });

    const oldStrats = window.originalCloudDescData.moveStrategies || {};
    const newStrats = window.currentEditorDescData.moveStrategies || {};
    Array.from(new Set([...Object.keys(oldStrats), ...Object.keys(newStrats)])).forEach(k => { 
        compareAndRender(`Move Strategy: ${k}`, oldStrats[k], newStrats[k], 'blocks'); 
    });

    // A gallery or tool page's own parts. Absent on every other page, so silent there.
    compareAndRender('Introduction', window.originalCloudDescData.intro, window.currentEditorDescData.intro, 'blocks');
    compareAndRender('Notes', window.originalCloudDescData.notes, window.currentEditorDescData.notes, 'blocks');
    compareAndRender('Tool Settings', window.originalCloudDescData.tool, window.currentEditorDescData.tool, 'json');
    compareArrayOfObjects('Gallery Item', window.originalCloudDescData.items, window.currentEditorDescData.items, 'name', 'json');

    compareArrayOfObjects('Frame Data (M1)', window.originalCloudFrameData.m1s, window.currentEditorFrameData.m1s, 'id', 'json');
    compareArrayOfObjects('Frame Data (Skill)', window.originalCloudFrameData.skills, window.currentEditorFrameData.skills, 'id', 'json');
    compareArrayOfObjects('Frame Data (Special)', window.originalCloudFrameData.specials, window.currentEditorFrameData.specials, 'id', 'json');

    if (!changesFound) diffContainer.innerHTML += `<p class="editor-diff-empty-msg">No changes detected against the live database.</p>`;

    diffRenderQueue.forEach(fn => fn());
    if(typeof window.applyInternalStyling === 'function') setTimeout(window.applyInternalStyling, 50);
};


