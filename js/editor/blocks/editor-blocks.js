/**
 * The Block editor's Workspace: the builder's markup and its click, input and
 * change handlers, the Block list (each card around its form), Undo and Redo,
 * going into a container's Blocks, textarea sizing and the table's picked cell.
 * Its other jobs have their own files in this folder: the types (block-types.js),
 * the forms (block-forms.js), colours, the Combo Card, the format toolbar,
 * dragging, and selection with the clipboard. edit.html, owner.html,
 * post-editor.html and tier-editor.html load them all.
 * @since v0.4, as part of editor.js
 * @touches currentStrategyBlocks, window.activeAccordionPath, BLOCK_TYPES and
 *   BLOCK_FORMS, updateLivePreview (editor-sync.js), customConfirm
 *   (editor-dialogs.js), escapeHtml and safeColor (site_utils.js)
 * @watch every contributor value here reaches innerHTML, most of them inside an
 *   attribute, so each one goes through escapeHtml. initStrategyBlockBuilder wires
 *   the toolbar, dragging, selection and the clipboard (their init functions)
 *   where their code always stood: listeners on one element run in the order they
 *   were added, and the Ctrl-click one stops the rest.
 * @see docs/block-editor.md
 */

let currentStrategyBlocks = [];
let blockHistory = [];
let historyIndex = -1;

/**
 * Records the state a change starts from. History holds states, and UNDO steps
 * back to the one before the latest, so a change saves its start here and its
 * end through updateLivePreview(). Only UNDO and REDO pass true there.
 * @watch a change that skips either half makes UNDO take back the edit before it
 */
window.saveBlockHistory = function() {
    const newStateStr = JSON.stringify(currentStrategyBlocks);
    
    if (historyIndex >= 0 && JSON.stringify(blockHistory[historyIndex]) === newStateStr) return; 
    
    if (historyIndex < blockHistory.length - 1) {
        blockHistory = blockHistory.slice(0, historyIndex + 1);
    }
    
    blockHistory.push(JSON.parse(newStateStr));
    
    if (blockHistory.length > 50) blockHistory.shift(); 
    else historyIndex++;
    
    if (typeof window.updateHistoryButtons === 'function') window.updateHistoryButtons();
};

/**
 * Every "delete this?" in the editors asks here, so Config's switch turns them
 * all off at once. A prompt that asks a real question (restore a draft, replace
 * all) calls customConfirm itself and is never switched off.
 * @since v1.1
 * @watch owner.html and tier-editor.html have no customConfirm: the site's own
 *   confirm box (window.siteConfirm) asks there
 */
window.confirmDelete = function (message, confirmText) {
    if (window.editorConfig && !window.editorConfig.get('confirmDeletes')) return Promise.resolve(true);
    // The modal is shared: a second question under the first would be answered by
    // its click.
    const modal = document.getElementById('editor-custom-modal');
    if (modal && modal.open) return Promise.resolve(false);
    if (typeof window.customConfirm === 'function' && modal) return window.customConfirm(message, confirmText || 'DELETE', true);
    return window.siteConfirm(message, { confirmText: confirmText || 'DELETE' });
};

document.addEventListener('keydown', (e) => {
    if (['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) return;

    if (e.ctrlKey && e.key === 'z') {
        e.preventDefault();
        const btnUndo = document.getElementById('btn-undo');
        if (btnUndo && !btnUndo.disabled) btnUndo.click();
    }
    if (e.ctrlKey && (e.key === 'y' || (e.shiftKey && e.key === 'Z'))) {
        e.preventDefault();
        const btnRedo = document.getElementById('btn-redo');
        if (btnRedo && !btnRedo.disabled) btnRedo.click();
    }
});

/**
 * A fresh Block of `type`, with no author credit: credit is the contributor's
 * choice. Opened, since it was made to be written in.
 * @watch the name stays though it no longer adds an author: four callers, and a
 *   rename risks a clash in the shared global scope
 */
window.spawnBlockWithAuthor = function(type) {
    const block = JSON.parse(JSON.stringify({ type, ...window.BLOCK_TYPES[type].template }));
    // Here rather than at each caller, so a new caller cannot forget it.
    if (typeof window.markEditorBlockNew === 'function') window.markEditorBlockNew(block);
    return block;
};

// One link per line, "Label | address"; a line with no bar is its own label.
function parseLinkLines(text) {
    return String(text || '').split('\n').map(line => {
        const bar = line.indexOf('|');
        const name = (bar === -1 ? '' : line.slice(0, bar)).trim();
        const url = (bar === -1 ? line : line.slice(bar + 1)).trim();
        return { name: name || url, url };
    }).filter(link => link.url);
}
const linkLinesText = (links) => (Array.isArray(links) ? links : []).map(l => `${l.name || ''} | ${l.url || ''}`).join('\n');

// The lines the page will not link, named under the field while typing.
function collaboratorLinkNote(links) {
    const isLink = window.isCollaboratorLink || (() => true);
    const bad = (Array.isArray(links) ? links : []).filter(l => !isLink(l.url)).map(l => l.url);
    return bad.length ? `Not shown, as only an http or https address links: ${bad.join(', ')}` : '';
}
// Offered on its own page only, when it has one. The type dropdown asks the same question.
window.blockOfferedHere = function (type) {
    const only = (window.BLOCK_TYPES[type] || {}).onlyOn;
    return !only || only === window.currentEditorCharId;
};

/**
 * A Block type's name on screen, or its key when the list has none.
 * @since v0.16
 */
window.blockTypeLabel = function (type) {
    return (window.BLOCK_TYPES[type] || {}).label || String(type || '').toUpperCase();
};

// The Add Block menu's groups, in the registry's order.
const ADD_BLOCK_GROUPS = Object.entries(window.BLOCK_TYPES).reduce((groups, [type, { group }]) => {
    const last = groups[groups.length - 1];
    if (last && last.title === group) last.types.push(type);
    else groups.push({ title: group, types: [type] });
    return groups;
}, []);

/**
 * A text prompt in the site's own modal, for the toolbar's link button. It lives
 * here because post-editor.html loads this file without editor-core.js.
 * @since v0.16
 * @watch the input is made and removed per call: the modal is shared with every
 *   delete confirmation
 */
window.customPrompt = function (message, opts = {}) {
    const modal = document.getElementById('editor-custom-modal');
    const textEl = document.getElementById('editor-modal-text');
    const btnCancel = document.getElementById('editor-modal-cancel');
    const btnConfirm = document.getElementById('editor-modal-confirm');

    // No editor box on this page (owner.html, tier-editor.html): the site's own.
    if (!modal || !textEl || !btnCancel || !btnConfirm) {
        return window.sitePrompt(message, { ...opts, confirmText: opts.confirmText || 'INSERT' });
    }
    if (modal.open) return Promise.resolve(null);

    const prevConfirmText = btnConfirm.textContent;
    const prevConfirmClass = btnConfirm.className;

    textEl.textContent = message;
    btnConfirm.textContent = opts.confirmText || 'INSERT';
    btnConfirm.className = 'btn-sys btn-sys-blue';

    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'editor-input dialog-input';
    input.value = opts.value || '';
    if (opts.placeholder) input.placeholder = opts.placeholder;
    textEl.insertAdjacentElement('afterend', input);

    const typed = () => input.value.trim() || null;
    // Enter accepts, Escape backs out, as window.prompt did. No click outside: it
    // holds what was typed.
    const answer = window.runDialog(modal, {
        buttons: [[btnCancel, null], [btnConfirm, typed]],
        cancel: null, enter: typed, keyTarget: input, focus: input,
        onClose: () => {
            input.remove();
            btnConfirm.textContent = prevConfirmText;
            btnConfirm.className = prevConfirmClass;
        },
    });
    input.select();
    return answer;
};

window.activeAccordionPath = [];

/**
 * The Blocks array a path step means. A step is an index into `.content`, or
 * `{ index, field }` for a container with several arrays (a Section Box's intro
 * and sections).
 * @since v0.19
 * @watch `field` is matched against a fixed set, never resolved as a path into
 *   contributor data
 */
window.resolveNestedBlocks = function (host, field) {
    if (!host || typeof host !== 'object') return null;

    if (!field) {
        if (!Array.isArray(host.content)) host.content = [];
        return host.content;
    }
    if (field === 'intro') {
        if (!Array.isArray(host.intro)) host.intro = [];
        return host.intro;
    }

    const m = /^sections\.(\d+)\.content$/.exec(field);
    if (m) {
        const section = Array.isArray(host.sections) ? host.sections[Number(m[1])] : null;
        if (!section || typeof section !== 'object') return null;
        if (!Array.isArray(section.content)) section.content = [];
        return section.content;
    }
    return null;
};

/**
 * The Blocks array on screen, following window.activeAccordionPath.
 */
window.getActiveBlocks = function() {
    let blocks = currentStrategyBlocks;
    for (let i = 0; i < window.activeAccordionPath.length; i++) {
        const step = window.activeAccordionPath[i];
        const idx = (step && typeof step === 'object') ? step.index : step;

        if (!blocks[idx]) {
            window.activeAccordionPath = window.activeAccordionPath.slice(0, i);
            break;
        }

        // A section deleted while the author was inside it: cut the path short.
        const nested = window.resolveNestedBlocks(
            blocks[idx], (step && typeof step === 'object') ? step.field : null);
        if (!nested) {
            window.activeAccordionPath = window.activeAccordionPath.slice(0, i);
            break;
        }
        blocks = nested;
    }
    return blocks;
};

// A function, since a Section Box's step carries a field as well as an index.
window.enterBlockContainer = function (index, field) {
    window.activeAccordionPath.push(field ? { index, field } : index);
    renderBlockList();
};

// Which Blocks are shut. The Workspace opens every Block, and folders shut.
// Keyed by the Block, not its index (which moves on reorder) and not a flag on
// it (which would be saved into the page). Survives renderBlockList; UNDO
// replaces the Blocks and drops it.
const collapsedBlocks = new WeakSet();

window.isEditorBlockExpanded = function (block) {
    return !!block && !collapsedBlocks.has(block);
};

window.setEditorBlockExpanded = function (block, on) {
    if (!block || typeof block !== 'object') return;
    if (on) collapsedBlocks.delete(block);
    else collapsedBlocks.add(block);
};

// A new Block opens. Redundant while open is the default; kept for the intent.
window.markEditorBlockNew = function (block) {
    window.setEditorBlockExpanded(block, true);
    return block;
};

/**
 * The Block editor in the element with that id, over a copy of initialData.
 * opts.mode: 'blocks' (the Workspace), 'gallery' (a bin's footer) or 'cell' (the
 * notebook's open Block, with no history row).
 * @since v0.4, as part of editor.js
 * @watch a cell's edits reach the page through updateLivePreview (editor-sync.js)
 */
function initStrategyBlockBuilder(containerId, initialData, opts) {
    const container = document.getElementById(containerId);
    const mode = (opts && opts.mode) || 'blocks';
    const isCell = mode === 'cell';
    window.editorBuilderMode = mode;
    currentStrategyBlocks = initialData ? JSON.parse(JSON.stringify(initialData)) : [];

    // Config > Open sections minimized. These are fresh copies, so nothing else shuts.
    if (!isCell && window.editorConfig && window.editorConfig.get('openMinimized')) {
        currentStrategyBlocks.forEach(block => window.setEditorBlockExpanded(block, false));
    }

    window.activeAccordionPath = [];

    // Folders open per section: a new section starts with every folder shut, which
    // is also what makes a bare folder name a safe key.
    if (typeof window.resetBlockFolderState === 'function') window.resetBlockFolderState();

    blockHistory = [JSON.parse(JSON.stringify(currentStrategyBlocks))];
    historyIndex = 0;

    container.innerHTML = `${isCell ? '' : `
        <!-- MEDIA LIBRARY has moved to the footer beside ADD BLOCK (v0.16
             fine-tuning 7). The modifier class is what keeps undo/redo/clear
             on the right now that nothing balances them on the left - the
             shared .strategy-toolbar-row is space-between, and it still serves
             the structured-form toolbar in js/editor/tabs/editor-tabs.js, which keeps its
             own MEDIA LIBRARY because it has no footer to move it to. -->
        <div class="strategy-toolbar-row strategy-toolbar-row-end">
            <div class="strategy-toolbar-actions">
                <button class="btn-sys btn-sys-regular" id="btn-undo" data-tip="Undo (Ctrl+Z)" disabled>⮌ UNDO</button>
                <button class="btn-sys btn-sys-regular" id="btn-redo" data-tip="Redo (Ctrl+Y)" disabled>⮎ REDO</button>
                <button class="btn-sys btn-sys-red" id="btn-clear-all" data-tip="Clear All Blocks">✖ CLEAR ALL</button>
                <!-- v1.1: the only way to make a first folder used to be a
                     block's folder dropdown, which the Config panel can hide. -->
                <button class="btn-sys btn-sys-regular" id="btn-create-folder" data-tip="Create an empty folder at the end of the list">&#65291; CREATE FOLDER</button>
            </div>
        </div>`}

        <div id="block-list" class="block-editor-container block-editor-container-blocklist"></div>

        <div class="add-block-toolbar">
            <div class="format-toolbar" data-tip="Highlight text in a block, then click to apply styling">
                <button class="format-btn" data-tag="b" data-tip="Bold">B</button>
                <button class="format-btn format-btn-italic" data-tag="i" data-tip="Italic">I</button>
                <button class="format-btn format-btn-underline" data-tag="u" data-tip="Underline">U</button>
                <button class="format-btn format-btn-strikethrough" data-tag="s" data-tip="Strikethrough">S</button>
                <button class="format-btn format-btn-code" data-tag="code" data-tip="Inline Code" aria-label="Inline Code">&lt;&gt;</button>
                <button class="format-btn" data-tag="url" data-tip="Turn text into a link" aria-label="Turn text into a link">🔗</button>
                <!-- A link to another section of THIS page. Separate from the
                     link button because the thing being chosen is different: a
                     URL is typed, a section is picked from what exists. Typing
                     the anchor by hand means knowing the slug rule, which no
                     contributor should have to. -->
                <div class="format-jump-wrapper">
                    <button class="format-btn format-btn-jump" id="btn-format-jump"
                            data-tip="Link to a section on this page" aria-label="Link to a section on this page">⚓</button>
                    <div id="format-jump-popup" class="format-jump-popup hidden">
                        <div class="format-jump-label">Link to a section</div>
                        <input type="text" id="format-jump-search" class="format-jump-search"
                               placeholder="Search sections…" autocomplete="off">
                        <div id="format-jump-list" class="format-jump-list"></div>
                    </div>
                </div>
                <!-- Mini icons in text (v1.2): the owner's accolade icons and
                     the characters' roster icons, picked here rather than
                     typed as [icon=...]. -->
                <div class="format-jump-wrapper">
                    <button class="format-btn format-btn-icon" id="btn-format-icon"
                            data-tip="Put an icon in the text" aria-label="Put an icon in the text">🖼</button>
                    <div id="format-icon-popup" class="format-jump-popup format-icon-popup hidden">
                        <div class="format-jump-label">Put an icon in the text</div>
                        <input type="text" id="format-icon-search" class="format-jump-search"
                               placeholder="Search icons…" autocomplete="off">
                        <div id="format-icon-list" class="format-jump-list"></div>
                    </div>
                </div>
                <!-- The two shortcodes v0.14 added to js/pages/core/format_tags.js.
                     They rendered on the page from the day they shipped and
                     had no way to be typed except by hand, which is the same
                     as not existing for most contributors. -->
                <button class="format-btn format-btn-kbd" data-tag="kbd" data-tip="Key or input, e.g. M1" aria-label="Key or input, e.g. M1">⌨</button>
                <button class="format-btn format-btn-noauto" data-tag="noauto" data-tip="Stop automatic colouring here, for when a character name is just a word" aria-label="Stop automatic colouring here, for when a character name is just a word">🚫</button>
                <button class="format-btn format-btn-outline" data-tag="outline" data-tip="White outline around the text"><span class="sc-outline">A</span></button>

                <div class="format-color-wrapper">
                    <button class="format-btn format-btn-color-trigger" id="btn-format-color" data-tip="Apply Color to Highlighted Text" aria-label="Apply Color to Highlighted Text">
                        <div class="format-color-swatch-icon"></div> 🎨
                    </button>
                    <div id="format-color-popup" class="format-color-popup hidden">
                        <!-- Only the swatches scroll. The custom picker below
                             is pinned, because it used to be inside the
                             scrolling region: the popup caps at 320px, the
                             ~45 preset swatches already fill that, and the
                             surface and the USE button sat under the fold.
                             Opening the picker showed nothing but swatches. -->
                        <!-- Gradients sit SECOND: Basic is what contributors
                             reach for constantly and keeps the top, and a
                             specialty tool one row down is still the first
                             thing anybody scanning this popup sees.
                             Not a workaround - the clipping that made the top
                             row unclickable is fixed in keepColorPopupOnScreen
                             below, so any position would work. -->
                        <div class="format-color-presets-scroll">
                        <div data-recent-slot></div>
                        ${colorPresetsHTML(gradientPresetsHTML())}
                        </div>
                        <!-- A saturation/brightness surface and a hue slider,
                             replacing <input type="color">. That input opens
                             the OPERATING SYSTEM's colour dialog on top of the
                             wiki - a different palette, a different set of
                             conventions, and on some platforms a modal that
                             steals the selection the toolbar is about to wrap.
                             Owner's call, 2026-08-13. -->
                        <!-- Its own class, not .format-color-popup-label: that
                             one labels a SWATCH GROUP, and there are exactly
                             three of those. Reusing it made the picker read as
                             a fourth palette. -->
                        <div class="cp-label">Custom</div>
                        <div class="cp-surface" id="cp-surface">
                            <div class="cp-thumb" id="cp-surface-thumb"></div>
                        </div>
                        <div class="cp-hue" id="cp-hue" role="slider" tabindex="0"
                             aria-label="Hue" aria-valuemin="0" aria-valuemax="359" aria-valuenow="0">
                            <div class="cp-thumb cp-hue-thumb" id="cp-hue-thumb"></div>
                        </div>
                        <div class="format-color-custom-row">
                            <span class="cp-preview" id="cp-preview"></span>
                            <input type="text" id="cp-hex" class="cp-hex" value="#ffffff"
                                   maxlength="7" spellcheck="false" autocomplete="off" aria-label="Hex colour">
                            <button type="button" class="btn-sys btn-sys-green cp-apply" id="cp-apply">USE</button>
                        </div>
                        ${gradientBuilderHTML()}
                    </div>
                </div>
            </div>

            <!-- Stacked, ADD BLOCK on top (owner, 2026-10-19). -->
            <div class="add-block-footer-actions">
            <div class="add-block-menu-wrapper">
                <div class="add-block-popup" id="add-block-popup">
                    ${ADD_BLOCK_GROUPS.map((group, gi) => `
                    <div class="add-block-popup-title${gi ? ' add-block-popup-title-spaced' : ''}">${window.escapeHtml(group.title)}</div>
                    ${group.types.filter(window.blockOfferedHere).map(t =>
                        `<button class="btn-sys btn-sys-regular add-block-btn" data-type="${window.escapeHtml(t)}">+ ${window.escapeHtml(window.blockTypeLabel(t))}</button>`
                    ).join('')}`).join('')}
                </div>
                <button class="btn-sys btn-sys-green btn-add-block-toggle" id="btn-toggle-add-menu">
                    <span class="add-block-icon">⨁</span> ADD BLOCK
                </button>
            </div>
            <button class="btn-sys btn-sys-blue" id="btn-media-library" data-tip="Open Media Manager">📁 MEDIA LIBRARY</button>
            </div>
        </div>
    `;

    // Gallery mode: UNDO, REDO and CLEAR ALL are Block history, which a bin does not
    // write, so they go. ADD BLOCK is greyed, not removed: a missing button reads as
    // a broken one.
    if (mode === 'gallery') {
        // style.display, not `hidden`: .strategy-toolbar-row sets display, which beats
        // the browser's own [hidden] rule.
        const blockOnlyRow = container.querySelector('.strategy-toolbar-row');
        if (blockOnlyRow) blockOnlyRow.style.display = 'none';

        const addBlockBtn = container.querySelector('#btn-toggle-add-menu');
        if (addBlockBtn) {
            addBlockBtn.disabled = true;
            addBlockBtn.dataset.tip = 'A gallery holds media items, not blocks.';
        }
    }

    const btnUndo = container.querySelector('#btn-undo');
    const btnRedo = container.querySelector('#btn-redo');
    
    window.updateHistoryButtons = function() {
        if(btnUndo) btnUndo.disabled = historyIndex <= 0;
        if(btnRedo) btnRedo.disabled = historyIndex >= blockHistory.length - 1;
    };
    window.updateHistoryButtons();

    // A cell has no history row: the notebook's Undo is the page's.
    btnUndo?.addEventListener('click', () => {
        if (historyIndex > 0) {
            historyIndex--;
            currentStrategyBlocks = JSON.parse(JSON.stringify(blockHistory[historyIndex]));
            renderBlockList();
            updateLivePreview(true); 
            window.updateHistoryButtons();
        }
    });

    btnRedo?.addEventListener('click', () => {
        if (historyIndex < blockHistory.length - 1) {
            historyIndex++;
            currentStrategyBlocks = JSON.parse(JSON.stringify(blockHistory[historyIndex]));
            renderBlockList();
            updateLivePreview(true); 
            window.updateHistoryButtons();
        }
    });

    container.querySelector('#btn-clear-all')?.addEventListener('click', async () => {
        const activeBlocks = window.getActiveBlocks();
        if (activeBlocks.length > 0 && await window.confirmDelete("Delete all blocks in this section?")) {
            activeBlocks.length = 0;
            renderBlockList();
            updateLivePreview(); 
        }
    });

    // An empty folder is session state until a Block joins it, so the preview stays.
    const btnCreateFolder = container.querySelector('#btn-create-folder');
    if (btnCreateFolder) {
        btnCreateFolder.addEventListener('click', () => {
            if (typeof window.addPendingBlockFolder !== 'function') return;
            window.addPendingBlockFolder(window.getActiveBlocks(), null);
            renderBlockList();
        });
    }

    const btnMediaLib = container.querySelector('#btn-media-library');
    if (btnMediaLib) {
        btnMediaLib.addEventListener('click', () => {
            if (typeof window.openMediaLibrary === 'function') window.openMediaLibrary();
        });
    }

    const blockList = document.getElementById('block-list');

    window.initBlockSelection(blockList);

    // Section Box controls, ahead of the general handler, which would fire for
    // these too.
    blockList.addEventListener('click', async (e) => {
        const btn = e.target.closest('[data-sbox-intro], [data-sbox-edit], [data-sbox-remove], [data-sbox-add]');
        if (!btn) return;

        const card = btn.closest('.block-card');
        if (!card) return;
        const index = parseInt(card.getAttribute('data-index'), 10);
        const block = window.getActiveBlocks()[index];
        if (!block || block.type !== 'sectionedbox') return;

        e.preventDefault();
        e.stopImmediatePropagation(); // the general handler is on this element too

        // Going in changes no data, so no history snapshot.
        if (btn.hasAttribute('data-sbox-intro')) {
            window.enterBlockContainer(index, 'intro');
            return;
        }
        if (btn.hasAttribute('data-sbox-edit')) {
            const at = parseInt(btn.getAttribute('data-sbox-edit'), 10);
            window.enterBlockContainer(index, `sections.${at}.content`);
            return;
        }

        if (btn.hasAttribute('data-sbox-remove')
            && !(await window.confirmDelete('Delete this section and every block in it?'))) return;

        window.saveBlockHistory();
        if (btn.hasAttribute('data-sbox-add')) {
            if (!Array.isArray(block.sections)) block.sections = [];
            block.sections.push({ title: `Section ${block.sections.length + 1}`, content: [] });
        } else {
            const at = parseInt(btn.getAttribute('data-sbox-remove'), 10);
            if (Array.isArray(block.sections)) block.sections.splice(at, 1);
        }
        renderBlockList();
        updateLivePreview();
    });

    // Combo Card sections, the same way. The one on screen is never stored.
    blockList.addEventListener('click', async (e) => {
        const btn = e.target.closest('[data-cardsec], [data-cardsec-add], [data-cardsec-remove], [data-cardsec-edit]');
        if (!btn) return;

        const card = btn.closest('.block-card');
        if (!card) return;
        const index = parseInt(card.getAttribute('data-index'), 10);
        const block = window.getActiveBlocks()[index];
        if (!block || block.type !== 'theorybox') return;

        e.preventDefault();
        e.stopImmediatePropagation(); // the general handler is on this element too

        // Descending and switching tab change no data, so neither snapshots.
        if (btn.hasAttribute('data-cardsec-edit')) {
            const at = parseInt(btn.getAttribute('data-cardsec-edit'), 10);
            window.enterBlockContainer(index, at >= 0 ? `sections.${at}.content` : null);
            return;
        }
        if (btn.hasAttribute('data-cardsec')) {
            window.setEditorCardSection(block, parseInt(btn.getAttribute('data-cardsec'), 10));
            renderBlockList();
            return;
        }

        if (btn.hasAttribute('data-cardsec-remove')
            && !(await window.confirmDelete('Delete this section of the card and everything in it?'))) return;

        window.saveBlockHistory();
        if (btn.hasAttribute('data-cardsec-add')) {
            if (!Array.isArray(block.sections)) block.sections = [];
            block.sections.push({ label: `Section ${block.sections.length + 1}`, title: '', sequence: [], content: [] });
            // Open on the new one: it was added to be written in.
            window.setEditorCardSection(block, block.sections.length - 1);
        } else {
            const at = parseInt(btn.getAttribute('data-cardsec-remove'), 10);
            if (Array.isArray(block.sections) && block.sections.length > 1) {
                block.sections.splice(at, 1);
                window.setEditorCardSection(block, Math.max(0, at - 1));
            }
        }
        renderBlockList();
        updateLivePreview();
    });

    // A section's tab label. No re-render while typing: it would take the focus.
    blockList.addEventListener('input', (e) => {
        const field = e.target.closest('[data-cardsec-label]');
        if (!field) return;

        const card = field.closest('.block-card');
        if (!card) return;
        const block = window.getActiveBlocks()[parseInt(card.getAttribute('data-index'), 10)];
        if (!block || block.type !== 'theorybox' || !Array.isArray(block.sections)) return;

        const at = parseInt(field.getAttribute('data-cardsec-label'), 10);
        if (!block.sections[at]) return;
        block.sections[at].label = field.value;
        updateLivePreview();
    });

    // Notation styles on the Combo Block and Combo Card forms. Ahead of the general
    // input handler, which writes `target[data-field]`, and these fields have none.
    const notationTarget = (el) => {
        const card = el.closest('.block-card');
        if (!card) return null;
        const block = window.getActiveBlocks()[parseInt(card.getAttribute('data-index'), 10)];
        if (!block || (block.type !== 'combo' && block.type !== 'theorybox')) return null;
        // A Combo Card in Multiple Sections edits the section on screen.
        return window.editorCardFieldTarget(block);
    };

    blockList.addEventListener('click', async (e) => {
        const btn = e.target.closest('[data-nstyle-add], [data-nstyle-remove]');
        if (!btn) return;
        const item = notationTarget(btn);
        if (!item) return;
        e.preventDefault();
        e.stopImmediatePropagation();

        if (btn.hasAttribute('data-nstyle-remove')
            && !(await window.confirmDelete('Delete this notation style?'))) return;

        window.saveBlockHistory();
        const index = btn.closest('.block-card').getAttribute('data-index');
        const focusAt = window.applyComboNotationClick(item, btn);
        renderBlockList();
        updateLivePreview();
        window.focusComboNotationField(blockList.querySelector(`.block-card[data-index="${index}"]`), focusAt);
    });

    let notationTypingTimer;
    blockList.addEventListener('input', (e) => {
        const item = (e.target.matches && e.target.matches('[data-nstyle-label], [data-nstyle-route]'))
            ? notationTarget(e.target) : null;
        if (!item) return;
        e.stopImmediatePropagation();
        if (e.target.classList.contains('editor-textarea')) window.autoSizeEditorTextarea(e.target);
        window.applyComboNotationInput(item, e.target);
        clearTimeout(notationTypingTimer);
        notationTypingTimer = setTimeout(() => { notationTypingTimer = null; updateLivePreview(); }, 400);
    });

    // The names under a style field are counted from the page's data, which only
    // gets a just-typed name once the wait above runs out. Runs before the
    // document's focusin listener draws them.
    blockList.addEventListener('focusin', (e) => {
        if (!notationTypingTimer || !e.target.matches('[data-nstyle-label]')) return;
        clearTimeout(notationTypingTimer);
        notationTypingTimer = null;
        updateLivePreview();
    });

    // A section's title. No renderBlockList: it would take the focus and the caret.
    blockList.addEventListener('input', (e) => {
        const field = e.target.closest('[data-sbox-title]');
        if (!field) return;

        const card = field.closest('.block-card');
        if (!card) return;
        const block = window.getActiveBlocks()[parseInt(card.getAttribute('data-index'), 10)];
        if (!block || !Array.isArray(block.sections)) return;

        const at = parseInt(field.getAttribute('data-sbox-title'), 10);
        if (!block.sections[at]) return;
        block.sections[at].title = field.value;
        updateLivePreview();
    });

    if (window.editorBlockObserver) window.editorBlockObserver.disconnect();
    // A cell sits in the page, outside the Workspace this observer watches.
    window.editorBlockObserver = isCell ? null : new IntersectionObserver((entries) => {
        entries.forEach(entry => {
            const card = entry.target;
            if (entry.isIntersecting) {
                card.classList.remove('virtual-unloaded');
                card.style.height = ''; 
            } else {
                const rect = card.getBoundingClientRect();
                if (rect.height > 50) { 
                    card.style.height = rect.height + 'px';
                    card.classList.add('virtual-unloaded');
                }
            }
        });
    }, { 
        // Whatever scrolls the Workspace: Config's sticky settings move the scroll, and
        // a root that does not scroll counts every card as on screen.
        root: (typeof window.editorScrollBox === 'function' && window.editorScrollBox())
            || document.getElementById('interactive-builder'), 
        rootMargin: '800px 0px' 
    });

    window.initFormatToolbar(container);

    window.initBlockClipboard(blockList);

    const btnToggleMenu = container.querySelector('#btn-toggle-add-menu');
    const popupMenu = container.querySelector('#add-block-popup');
    
    btnToggleMenu.addEventListener('click', () => {
        popupMenu.classList.toggle('active');
    });

    document.addEventListener('click', (e) => {
        if (!e.target.closest('.add-block-menu-wrapper')) {
            popupMenu.classList.remove('active');
        }
    });

    // Escape puts away whichever picker is open and hands the focus back to its
    // button: the keyboard's way out, as a click elsewhere is the pointer's.
    container.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        const find = (selector) => container.querySelector(selector);
        const open = [
            [find('#format-color-popup'), find('#btn-format-color'), p => !p.classList.contains('hidden'), p => p.classList.add('hidden')],
            [find('#format-jump-popup'), find('#btn-format-jump'), p => !p.classList.contains('hidden'), p => p.classList.add('hidden')],
            [find('#format-icon-popup'), find('#btn-format-icon'), p => !p.classList.contains('hidden'), p => p.classList.add('hidden')],
            [popupMenu, btnToggleMenu, p => p.classList.contains('active'), p => p.classList.remove('active')],
        ].find(([popup, btn, isOpen]) => popup && btn && isOpen(popup));
        if (!open) return;
        e.preventDefault();
        e.stopPropagation();
        const [popup, btn, , close] = open;
        close(popup);
        btn.focus();
    });

    blockList.addEventListener('change', (e) => {
        if (e.target.classList.contains('block-folder-name-input')
            && typeof window.renameBlockFolder === 'function') {
            // On change, not input: per keystroke it would rewrite every Block in the run
            // and redraw the list under the caret.
            const activeBlocks = window.getActiveBlocks();
            const from = e.target.getAttribute('data-folder');
            const to = window.normalizeFolderName(e.target.value);

            if (!to || to === from) { e.target.value = from; return; }

            window.saveBlockHistory();
            if (!window.renameBlockFolder(activeBlocks, from, to)) {
                // owner.html and tier-editor.html have no editorAlert; the field snapping back
                // is the feedback everywhere.
                if (typeof window.editorAlert === 'function') {
                    window.editorAlert(`This section already has a folder called "${to}". Pick a different name.`);
                }
                e.target.value = from;
                return;
            }

            // Read the open state, then set it, so a renamed folder stays as it was.
            const wasOpen = !window.isBlockFolderCollapsed(from);
            window.setBlockFolderCollapsed(from, true);
            window.setBlockFolderCollapsed(to, !wasOpen);
            renderBlockList();
            updateLivePreview();
            return;
        }

        if (e.target.classList.contains('block-type-selector')) {
            const activeBlocks = window.getActiveBlocks(); 
            const index = parseInt(e.target.closest('.block-card').getAttribute('data-index'));
            const newType = e.target.value;
            const oldBlock = activeBlocks[index]; 

            let newBlock = window.spawnBlockWithAuthor(newType);
            if (oldBlock.author !== undefined && newBlock.author !== undefined) {
                newBlock.author = oldBlock.author; 
            }
            
            let oldText = "";
            if (oldBlock.content !== undefined && !Array.isArray(oldBlock.content[0])) {
                oldText = Array.isArray(oldBlock.content) ? oldBlock.content.join('\n') : oldBlock.content;
            } else if (oldBlock.items !== undefined) {
                oldText = Array.isArray(oldBlock.items) ? oldBlock.items.join('\n') : oldBlock.items;
            }

            if (oldText) {
                if (newType === 'paragraph' || newType === 'callout') newBlock.content = oldText.split('\n');
                else if (newType === 'heading') newBlock.content = oldText.replace(/\n/g, ' '); 
                else if (newType === 'list') newBlock.items = oldText.split('\n').filter(i => i.trim() !== '');
                else if (newType === 'accordion') newBlock.content[0].content = oldText.split('\n');
            }

            activeBlocks[index] = newBlock; 
            renderBlockList();
            updateLivePreview();
            return; 
        }

        if (e.target.classList.contains('editor-select') && e.target.hasAttribute('data-field')) {
            const card = e.target.closest('.block-card');
            if (!card) return;
            const index = parseInt(card.getAttribute('data-index'));
            const field = e.target.getAttribute('data-field');
            const block = window.getActiveBlocks()[index];

            // A Collaborator's kind decides its form's fields, so it redraws.
            if (field === 'kind' && block.type === 'collaborator') {
                block.kind = e.target.value === 'line' ? 'line' : 'card';
                renderBlockList();
                updateLivePreview();
                return;
            }

            block[field] = e.target.value;

            clearTimeout(typingTimer);
            typingTimer = setTimeout(() => { updateLivePreview(); }, 400);
        }
    });

    popupMenu.addEventListener('click', (e) => {
        if (e.target.classList.contains('add-block-btn')) {
            const type = e.target.getAttribute('data-type');
            const newBlock = window.spawnBlockWithAuthor(type);

            window.getActiveBlocks().push(newBlock); 
            
            renderBlockList();
            updateLivePreview();
            popupMenu.classList.remove('active'); 
        }
    });

    window.initBlockDrag(blockList, popupMenu);

    // The folder picker. Its own listener: the big click handler below reads
    // .block-card by data-index, which this needs neither of.
    blockList.addEventListener('click', (e) => {
        const trigger = e.target.closest('.block-folder-trigger');
        if (trigger) {
            const wrapper = trigger.closest('.block-folder-picker');
            window.setDropdownOpen(wrapper, !wrapper.classList.contains('open'));
            return;
        }

        const option = e.target.closest('.folder-option');
        if (!option || typeof window.assignBlockToFolder !== 'function') return;

        const card = option.closest('.block-card');
        if (!card) return;

        const activeBlocks = window.getActiveBlocks();
        const index = parseInt(card.getAttribute('data-index'));
        const action = option.getAttribute('data-folder-action');

        // From a data attribute: the row's text is escaped for display.
        let name = '';
        if (action === 'pick') name = option.getAttribute('data-folder-name');
        else if (action === 'new') name = window.nextFolderName(activeBlocks, 'New Folder');

        window.saveBlockHistory();
        const landedAt = window.assignBlockToFolder(activeBlocks, index, name);
        renderBlockList();
        updateLivePreview();
        if (landedAt >= 0) flashMovedBlock(landedAt);
    });

    document.addEventListener('click', (e) => {
        if (!e.target.closest('.block-folder-picker')) {
            document.querySelectorAll('.block-folder-picker.open')
                .forEach(w => window.setDropdownOpen(w, false));
        }
    });

    // The picked table cell: focusing a cell picks it, and any other field lets it
    // go. Buttons do neither, or -Row would drop the pick it acts on.
    blockList.addEventListener('focusin', (e) => {
        const cell = e.target.closest('.table-cell-input, .table-header-input');
        if (!cell && !e.target.closest('input, textarea, select')) return;

        const had = editorTablePick && editorTablePick.block;
        if (cell) {
            const card = cell.closest('.block-card');
            const block = window.getActiveBlocks()[parseInt(card.getAttribute('data-index'), 10)];
            const row = cell.classList.contains('table-header-input') ? null : parseInt(cell.getAttribute('data-row'), 10);
            editorTablePick = { block, row, col: parseInt(cell.getAttribute('data-col'), 10) };
            paintTablePick(card, block);
        } else {
            editorTablePick = null;
        }
        if (had && had !== (editorTablePick && editorTablePick.block)) {
            const oldCard = cardForEditorBlock(had);
            if (oldCard) paintTablePick(oldCard, had);
        }
    });

    let typingTimer;

    // A table cell holds one line, also where it is a field that wraps (the new
    // editor's): Enter adds no break, and a pasted one becomes a space. An IME's
    // Enter ends its word and is left alone.
    const wrappingCell = (el) => el.matches('textarea:is(.table-cell-input, .table-header-input)');
    blockList.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.isComposing && wrappingCell(e.target)) e.preventDefault();
    });

    blockList.addEventListener('input', (e) => {
        if (wrappingCell(e.target) && e.target.value.includes('\n')) {
            // A textarea's value has \n for every break, so the caret's place holds.
            const at = e.target.selectionStart;
            e.target.value = e.target.value.replace(/\n/g, ' ');
            e.target.setSelectionRange(at, at);
        }
        if (e.target.classList.contains('editor-textarea')) {
            window.autoSizeEditorTextarea(e.target);
        }

        if (e.target.classList.contains('editor-input') || e.target.classList.contains('editor-textarea') || e.target.classList.contains('editor-select') || e.target.type === 'checkbox' || e.target.classList.contains('table-header-input') || e.target.classList.contains('table-cell-input')) {
            const index = parseInt(e.target.closest('.block-card').getAttribute('data-index'));
            const field = e.target.getAttribute('data-field');

            const activeBlocks = window.getActiveBlocks();

            if (e.target.classList.contains('table-header-input')) {
                const col = parseInt(e.target.getAttribute('data-col'));
                activeBlocks[index].headers[col] = e.target.value;
                updateLivePreview(); return;
            } 
            if (e.target.classList.contains('table-cell-input')) {
                const row = parseInt(e.target.getAttribute('data-row'));
                const col = parseInt(e.target.getAttribute('data-col'));
                activeBlocks[index].rows[row][col] = e.target.value;
                updateLivePreview(); return;
            }

            // The Multiple Sections switch belongs to the card, never to the section on
            // screen, and it redraws the form.
            if (field === 'multiSections') {
                const card = activeBlocks[index];
                card.multiSections = e.target.checked;
                seedCardSections(card, e.target.checked);
                renderBlockList();
                updateLivePreview();
                return;
            }

            // A Combo Card in Multiple Sections edits the section on screen.
            const target = window.editorCardFieldTarget(activeBlocks[index]);

            if (field === 'content-array') target.content = e.target.value.split('\n');
            else if (field === 'links-lines') {
                target.links = parseLinkLines(e.target.value);
                const note = e.target.closest('.block-card').querySelector('[data-links-note]');
                if (note) { note.textContent = collaboratorLinkNote(target.links); note.hidden = !note.textContent; }
            }
            // A route is an array of steps, one a line. Blank lines are dropped.
            else if (field === 'sequence-lines') target.sequence = e.target.value.split('\n').map(v => v.trim()).filter(Boolean);
            else if (field === 'list-items') target.items = e.target.value.split('\n').filter(i => i.trim() !== '');
            else if (field === 'combo-sequence') target.sequence = e.target.value.split(',').map(s => s.trim());
            else if (e.target.type === 'checkbox') target[field] = e.target.checked;
            else target[field] = e.target.value;

            clearTimeout(typingTimer);
            typingTimer = setTimeout(() => {
                updateLivePreview(); 
            }, 400); 
        }
    });

    // Async for the delete confirmations only; the rest ends before the first await.
    blockList.addEventListener('click', async (e) => {
        const btn = e.target.closest('button');
        if (!btn) return;

        // The swatch popup handles its own buttons (above).
        if (btn.closest('.swatch-popup')) return;
        if (btn.matches('[data-heading-bar]')) { openHeadingBarPopup(btn); return; }

        const activeBlocks = window.getActiveBlocks();
        window.saveBlockHistory();

        // Folder controls are in the shell's header, outside every card, so they go
        // before the data-index lookup, which would throw. A card's own button is inside
        // .block-folder too, hence the second half of the test.
        const folderShell = btn.closest('.block-folder');
        if (folderShell && !btn.closest('.block-card')) {
            const folderName = folderShell.getAttribute('data-folder');

            if (btn.matches('[data-folder-color]')) {
                openFolderColorPopup(btn, folderName);
                return;
            }

            if (btn.classList.contains('block-folder-toggle')) {
                if (typeof window.toggleBlockFolderCollapsed === 'function') {
                    window.toggleBlockFolderCollapsed(folderName);
                    renderBlockList();
                }
                return;
            }

            if (btn.classList.contains('block-folder-ungroup')
                && typeof window.ungroupBlockFolder === 'function') {
                window.ungroupBlockFolder(activeBlocks, folderName);
                renderBlockList();
                updateLivePreview();
                return;
            }

            // An empty folder touches no Block, so the preview stays.
            if (btn.classList.contains('block-folder-add')
                && typeof window.addPendingBlockFolder === 'function') {
                window.addPendingBlockFolder(activeBlocks, folderName);
                renderBlockList();
                return;
            }

            if (btn.classList.contains('block-folder-discard')
                && typeof window.dropPendingBlockFolder === 'function') {
                window.dropPendingBlockFolder(folderName);
                renderBlockList();
                return;
            }
            return;
        }

        // The table buttons act at the picked cell, or at the end with none picked.
        const tableAction = ['add-row', 'add-col', 'del-row', 'del-col']
            .find(kind => btn.classList.contains(`btn-table-${kind}`));
        if (tableAction) {
            const index = parseInt(btn.closest('.block-card').getAttribute('data-index'), 10);
            const table = activeBlocks[index];
            const pick = tablePickFor(table);
            const pickedRow = pick ? pick.row : null;
            const pickedCol = pick ? pick.col : null;

            if (tableAction === 'add-row') {
                // Below the picked cell; a header cell's "below" is the first row.
                const at = pick ? (pickedRow === null ? 0 : pickedRow + 1) : table.rows.length;
                table.rows.splice(at, 0, new Array(table.headers.length).fill(''));
                if (pick) editorTablePick = { block: table, row: at, col: pickedCol };
            } else if (tableAction === 'add-col') {
                const at = pickedCol !== null ? pickedCol + 1 : table.headers.length;
                table.headers.splice(at, 0, 'New');
                table.rows.forEach(r => r.splice(at, 0, ''));
                if (pick) editorTablePick = { block: table, row: pickedRow, col: at };
            } else if (tableAction === 'del-row') {
                const at = pickedRow !== null ? pickedRow : table.rows.length - 1;
                const message = pickedRow !== null ? `Delete row ${at + 1} of this table?` : 'Delete the bottom row of this table?';
                if (table.rows.length > 1 && await window.confirmDelete(message)) {
                    table.rows.splice(at, 1);
                    // The pick stays on the same place, now the next row.
                    if (pickedRow !== null) editorTablePick = { block: table, row: Math.min(at, table.rows.length - 1), col: pickedCol };
                }
            } else {
                const at = pickedCol !== null ? pickedCol : table.headers.length - 1;
                const message = pickedCol !== null ? `Delete column ${at + 1} of this table?` : 'Delete the right-hand column of this table?';
                if (table.headers.length > 1 && await window.confirmDelete(message)) {
                    table.headers.splice(at, 1);
                    table.rows.forEach(r => r.splice(at, 1));
                    if (pickedCol !== null) editorTablePick = { block: table, row: pickedRow, col: Math.min(at, table.headers.length - 1) };
                }
            }

            const before = tableButtonsTop(index);
            renderBlockList();
            keepTableButtonsInPlace(index, before);
            updateLivePreview();
            return;
        }

        if (btn.classList.contains('btn-collapse')) {
            const card = btn.closest('.block-card');
            const body = card.querySelector('.block-body');
            body.classList.toggle('minimized');
            card.classList.toggle('collapsed');
            btn.textContent = body.classList.contains('minimized') ? '□' : '-';

            // Recorded, or the next renderBlockList reopens it.
            const collapsedIdx = parseInt(card.getAttribute('data-index'), 10);
            const collapsedBlock = window.getActiveBlocks()[collapsedIdx];
            const nowOpen = !body.classList.contains('minimized');
            window.setEditorBlockExpanded(collapsedBlock, nowOpen);

            // Sized now: a textarea inside display:none reports a scrollHeight of 0.
            if (nowOpen) window.autoSizeEditorTextareasIn(card);
            return;
        }
        
        const index = parseInt(btn.closest('.block-card').getAttribute('data-index'));

        if (btn.classList.contains('align-btn')) {
            activeBlocks[index].align = btn.getAttribute('data-val'); 
            renderBlockList();
            updateLivePreview();
            return;
        }
        
        if (btn.classList.contains('btn-insert-below')) {
            const newBlock = window.spawnBlockWithAuthor('paragraph');
            activeBlocks.splice(index + 1, 0, newBlock);
            renderBlockList();
            updateLivePreview();
            return;
        }

        // A card in the selection hands its up, down and delete to the whole selection,
        // as a file manager does. A card outside it acts on itself.
        const wantsUp = btn.classList.contains('btn-up');
        const wantsDown = btn.classList.contains('btn-down');
        const wantsDelete = btn.classList.contains('btn-delete');

        if ((wantsUp || wantsDown || wantsDelete)
            && window.isEditorBlockSelected(activeBlocks[index])) {
            if (wantsDelete && !(await window.confirmDelete(selectionDeleteMessage()))) return;
            const changed = wantsDelete
                ? !!window.deleteSelectedBlocks()
                : window.moveSelectedBlocks(wantsUp ? -1 : 1);
            if (changed) {
                renderBlockList();
                updateLivePreview();
            }
            // Either way: a selection against the end must not move this card out of its run.
            return;
        }

        let movedTo = -1;
        if (btn.classList.contains('btn-up') && index > 0) {
            [activeBlocks[index - 1], activeBlocks[index]] = [activeBlocks[index], activeBlocks[index - 1]];
            movedTo = index - 1;
        } else if (btn.classList.contains('btn-down') && index < activeBlocks.length - 1) {
            [activeBlocks[index], activeBlocks[index + 1]] = [activeBlocks[index + 1], activeBlocks[index]];
            movedTo = index + 1;
        } else if (btn.classList.contains('btn-delete')) {
            const label = window.blockTypeLabel(activeBlocks[index].type);
            if (!(await window.confirmDelete(`Delete this ${label} block?`))) return;
            activeBlocks.splice(index, 1);
        } else {
            return;
        }

        // A swap moves both Blocks, and either can have crossed a folder's edge.
        if (movedTo >= 0) {
            settleFolderAt(activeBlocks, movedTo);
            settleFolderAt(activeBlocks, index);
        }

        renderBlockList();
        updateLivePreview();
    });

    renderBlockList();
}

// Textarea sizing, in one place for typing and for rendering: grow to fit, then
// stop at the field's own max-height and scroll. A field inside a shut Block
// (display:none) cannot be measured, so it is skipped and the expand handler
// sizes it.

// The nearest ancestor that scrolls, to put its position back after measuring.
function scrollableAncestorOf(el) {
    for (let n = el && el.parentElement; n && n !== document.body; n = n.parentElement) {
        if (n.scrollHeight <= n.clientHeight) continue;
        const oy = getComputedStyle(n).overflowY;
        if (oy === 'auto' || oy === 'scroll') return n;
    }
    return null;
}

// Measuring collapses the field first (height:auto is its `rows` height, not its
// content's). Scrolled to the bottom, that shrinks the scroll range for a layout
// pass, the browser clamps scrollTop, and every keystroke would push the page up.
// So the scroll position is put back in the same task, before any frame paints.
function measureAndSize(ta) {
    const scroller = scrollableAncestorOf(ta);
    const keepTop = scroller ? scroller.scrollTop : 0;

    ta.style.height = 'auto';
    // scrollHeight leaves out the border the height counts.
    const wanted = ta.scrollHeight + ta.offsetHeight - ta.clientHeight;
    const cap = parseFloat(getComputedStyle(ta).maxHeight) || Infinity;
    ta.style.height = Math.min(wanted, cap) + 'px';
    ta.style.overflowY = wanted > cap ? 'auto' : 'hidden';

    if (scroller && scroller.scrollTop !== keepTop) scroller.scrollTop = keepTop;
}

/**
 * Sizes one textarea to its content, up to its max-height.
 * @since v0.16
 */
window.autoSizeEditorTextarea = function (ta) {
    if (!ta || ta.offsetParent === null) return;
    measureAndSize(ta);
};

window.autoSizeEditorTextareasIn = function (root) {
    if (!root) return;
    const fields = root.querySelectorAll('.editor-textarea');
    if (!fields.length) return;
    // One save and restore around the whole sweep: the clamp would add up per field.
    const scroller = scrollableAncestorOf(fields[0]);
    const keepTop = scroller ? scroller.scrollTop : 0;
    fields.forEach(window.autoSizeEditorTextarea);
    if (scroller && scroller.scrollTop !== keepTop) scroller.scrollTop = keepTop;
};

// A one-line field (a move name, a table cell, a combo's damage) widens over its
// neighbours while being edited and its text overflows, so it can be read. A
// negative margin gives back the width it adds, so nothing moves, and it is the
// same element throughout, so its handlers keep working. It stays inside the box
// that clips it and goes back to its size on blur.
const GROW_FIELD = 'input.editor-input[type="text"]';

function clipBoundsOf(el) {
    let left = 0;
    let right = document.documentElement.clientWidth;
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        if (getComputedStyle(p).overflowX !== 'visible') {
            const r = p.getBoundingClientRect();
            left = Math.max(left, r.left);
            right = Math.min(right, r.right);
        }
    }
    return { left, right };
}

function shrinkEditorField(el) {
    if (!el.classList.contains('editor-input-grown')) return;
    el.classList.remove('editor-input-grown');
    el.style.removeProperty('width');
    el.style.removeProperty('margin-right');
    el.style.removeProperty('left');
}

window.growEditorField = function (el) {
    shrinkEditorField(el);
    if (el.scrollWidth <= el.clientWidth + 1) return;

    const rect = el.getBoundingClientRect();
    const bounds = clipBoundsOf(el);
    const room = bounds.right - bounds.left - 8;
    // Borders and padding are outside clientWidth; 16px keeps the caret off the edge.
    const width = Math.min(el.scrollWidth + (rect.width - el.clientWidth) + 16, room);
    if (width <= rect.width) return;

    const pastRight = rect.left + width - (bounds.right - 4);
    const shift = pastRight > 0 ? Math.min(pastRight, Math.max(0, rect.left - bounds.left - 4)) : 0;

    el.classList.add('editor-input-grown');
    el.style.width = `${width}px`;
    el.style.marginRight = `${rect.width - width}px`;
    el.style.left = `${-shift}px`;
};

document.addEventListener('focusin', (e) => {
    if (e.target.matches && e.target.matches(GROW_FIELD)) window.growEditorField(e.target);
});
document.addEventListener('input', (e) => {
    if (e.target === document.activeElement && e.target.matches && e.target.matches(GROW_FIELD)) {
        window.growEditorField(e.target);
    }
});
document.addEventListener('focusout', (e) => {
    if (e.target.matches && e.target.matches(GROW_FIELD)) shrinkEditorField(e.target);
});

// A shut Block's one-line label, from the field its type keeps its meaning in (a
// table's headers, an image's caption, a container's title): "PARAGRAPH" five
// times in a row identifies nothing.
function blockSummary(block) {
    if (!block || typeof block !== 'object') return '';

    const own = Object.prototype.hasOwnProperty.call(window.BLOCK_FORMS, block.type) ? window.BLOCK_FORMS[block.type] : null;
    let text = own && own.summary ? own.summary(block) : (block.title || block.content || '');

    // Tags are stripped: in a dense list they are noise.
    text = window.stripStyleShortcodes(text)
        .replace(/\s+/g, ' ')
        .trim();

    return text.length > 60 ? text.slice(0, 60) + '…' : text;
}

// A Table Block's picked cell: -Row and -Col remove its row and column, +Row and
// +Col insert below and right of it, and with nothing picked all four act at the
// end. One pick in the Workspace, kept beside the data: it names the Block, so a
// re-render keeps it and an UNDO lets it go.
let editorTablePick = null; // { block, row, col }; row is null for a header cell

function tablePickFor(block) {
    if (!editorTablePick || editorTablePick.block !== block) return null;
    const { row, col } = editorTablePick;
    // A row or column can be gone from under the pick.
    const r = row !== null && row < block.rows.length ? row : null;
    const c = col !== null && col < block.headers.length ? col : null;
    return r === null && c === null ? null : { row: r, col: c };
}

// row is null for a header cell, which shares the picked column only.
function tablePickedClass(pick, row, col) {
    if (!pick) return '';
    return (row !== null && pick.row === row) || pick.col === col ? 'table-picked' : '';
}

function tableDeleteButtons(pick) {
    const row = pick && pick.row !== null ? pick.row + 1 : null;
    const col = pick && pick.col !== null ? pick.col + 1 : null;
    return {
        row: row ? { label: `⊟ -Row ${row}`, title: `Delete row ${row}` } : { label: '⊟ -Row', title: 'Delete Bottom Row' },
        col: col ? { label: `⊟ -Col ${col}`, title: `Delete column ${col}` } : { label: '⊟ -Col', title: 'Delete Right Column' },
    };
}

function cardForEditorBlock(block) {
    const blocks = window.getActiveBlocks();
    return Array.from(document.querySelectorAll('#block-list .block-card[data-index]'))
        .find(card => blocks[parseInt(card.getAttribute('data-index'), 10)] === block) || null;
}

// Drawn onto the table on screen. No re-render: it would take the caret out of
// the cell just clicked.
function paintTablePick(card, block) {
    const pick = tablePickFor(block);
    card.querySelectorAll('.block-table td').forEach(td => {
        const input = td.querySelector('.table-cell-input, .table-header-input');
        if (!input) return;
        const row = input.classList.contains('table-header-input') ? null : parseInt(input.getAttribute('data-row'), 10);
        td.classList.toggle('table-picked', !!tablePickedClass(pick, row, parseInt(input.getAttribute('data-col'), 10)));
    });
    const del = tableDeleteButtons(pick);
    [['.btn-table-del-row', del.row], ['.btn-table-del-col', del.col]].forEach(([selector, look]) => {
        const button = card.querySelector(selector);
        if (!button) return;
        button.textContent = look.label;
        button.dataset.tip = look.title;
    });
}

// The table buttons stay under the pointer: the table grows or shrinks above
// them, so the page scrolls by however far they moved, in the same task.
// Measured on the row of buttons, since a hovered button is lifted 1px.
function tableButtonsTop(index) {
    const row = document.querySelector(`#block-list .block-card[data-index="${index}"] .block-table-actions-row`);
    return row ? row.getBoundingClientRect().top : null;
}

// Every press aims at the spot the first one did: a scroll position is whole
// pixels and a row need not be, so aiming from the last landing adds up the
// misses. A scroll of a pixel or more in between starts a new aim.
let tableButtonsAim = null;

function keepTableButtonsInPlace(index, before) {
    const after = tableButtonsTop(index);
    if (before === null || after === null) return;
    if (tableButtonsAim && tableButtonsAim.index === index && Math.abs(tableButtonsAim.top - before) < 1) before = tableButtonsAim.top;
    tableButtonsAim = { index, top: before };
    if (after === before) return;
    const scroller = scrollableAncestorOf(document.querySelector(`#block-list .block-card[data-index="${index}"]`));
    if (scroller) scroller.scrollTop += after - before;
    else window.scrollBy(0, after - before);
}

// The shell around one folder run. The name is an input: renaming is the most
// common thing done to a folder. Every value here is contributor-written and
// lands in an attribute, so it is escaped; `color` has been through safeColor.
function folderShellHTML(run, isCollapsed, isEmpty, color) {
    const count = isEmpty ? 'empty' : `${run.count} block${run.count === 1 ? '' : 's'}`;

    // An empty folder has no Blocks to carry a colour.
    const colorSwatch = isEmpty ? '' : `
            <button type="button" class="block-folder-color${color ? '' : ' is-none'}" data-folder-color
                    data-tip="Folder color" aria-label="Folder color" aria-expanded="false"${color ? ` style="background: ${color};"` : ''}></button>`;

    // An empty folder is not in the data, so removing it is a discard, not an
    // UNGROUP. Side buttons are glyphs, with title and aria-label so each has a
    // name; + FOLDER says what it makes, since a bare + was taken for the dropdown.
    const removeBtn = isEmpty
        ? `<button class="btn-sys btn-sys-regular block-folder-discard"
                   data-tip="Discard this empty folder"
                   aria-label="Discard this empty folder">&#10007;</button>`
        : `<button class="btn-sys btn-sys-regular block-folder-ungroup"
                   data-tip="Remove the folder and keep every block in it"
                   aria-label="Ungroup this folder, keeping its blocks">&#9003;</button>`;

    const body = isEmpty
        ? `<div class="block-folder-empty">Drag a block onto this header, or choose this folder on any block.</div>`
        : '';

    // Moves the whole folder. An empty one has nothing to move.
    const handle = isEmpty ? '' : `
            <span class="drag-handle block-folder-handle" data-tip="Drag to move this folder">⠿</span>`;

    return `
        <div class="block-folder-head">${handle}
            <button class="btn-sys btn-sys-regular block-folder-toggle"
                    data-tip="${isCollapsed ? 'Expand' : 'Collapse'} this folder" aria-label="${isCollapsed ? 'Expand' : 'Collapse'} this folder"
                    aria-expanded="${isCollapsed ? 'false' : 'true'}">${isCollapsed ? '&#9656;' : '&#9662;'}</button>
            <input type="text" class="block-folder-name-input" value="${window.escapeHtml(run.name)}"
                   data-folder="${window.escapeHtml(run.name)}" maxlength="60"
                   aria-label="Folder name" data-tip="Rename this folder">${colorSwatch}
            <span class="block-folder-count">${count}</span>
            <button class="btn-sys btn-sys-regular block-folder-add"
                    data-tip="Create another folder after this one"
                    aria-label="Create another folder after this one">&#65291; FOLDER</button>
            ${removeBtn}
        </div>
        <div class="block-folder-body">${body}</div>
    `;
}

function renderBlockList() {
    const listContainer = document.getElementById('block-list');
    listContainer.innerHTML = '';

    const activeBlocks = window.getActiveBlocks();

    if (window.activeAccordionPath.length > 0) {
        // Through getActiveBlocks' own resolver, so the banner and the list agree on
        // which level is on screen.
        let blocks = currentStrategyBlocks;
        let parentTitle = 'Accordion';
        let partLabel = '';

        for (let i = 0; i < window.activeAccordionPath.length; i++) {
            const step = window.activeAccordionPath[i];
            const idx = (step && typeof step === 'object') ? step.index : step;
            const host = blocks[idx];
            if (!host) break;

            const field = (step && typeof step === 'object') ? step.field : null;
            if (i === window.activeAccordionPath.length - 1) {
                parentTitle = host.title || 'Accordion';
                // Which part of a Section Box: an index alone names only the box.
                if (field === 'intro') {
                    partLabel = 'Introduction';
                } else if (field) {
                    const m = /^sections\.(\d+)\.content$/.exec(field);
                    const sec = m && Array.isArray(host.sections) ? host.sections[Number(m[1])] : null;
                    // The tab label first: the banner says which tab you are in.
                    if (sec) partLabel = sec.label || sec.title || `Section ${Number(m[1]) + 1}`;
                }
            }

            const nested = window.resolveNestedBlocks(host, field);
            if (!nested) break;
            blocks = nested;
        }

        // Escaped: the title is contributor-written and goes into insertAdjacentHTML.
        const heading = partLabel
            ? `${window.escapeHtml(parentTitle)} <span class="accordion-back-part">${window.escapeHtml(partLabel)}</span>`
            : window.escapeHtml(parentTitle);

        const backBtnHTML = `
            <div class="accordion-back-banner">
                <div>
                    <span class="accordion-back-label">EDITING INNER BLOCKS:</span>
                    <div class="accordion-back-title">${heading}</div>
                </div>
                <button class="btn-sys btn-sys-purple btn-purple-fill" onclick="window.activeAccordionPath.pop(); renderBlockList();">⮑ BACK TO PARENT</button>
            </div>
        `;
        listContainer.insertAdjacentHTML('beforeend', backBtnHTML);
    }

    // Block folders are contiguous runs, so the shell opens at run.start and closes
    // at run.end while each card keeps its real index. A notebook cell's one Block
    // draws without its folder: the notebook draws the folders.
    const cellTop = window.editorBuilderMode === 'cell' && window.activeAccordionPath.length === 0;
    const folderRuns = typeof window.collectBlockFolders === 'function' && !cellTop
        ? window.collectBlockFolders(activeBlocks)
        : [];
    const opensAt = new Map();
    const closesAt = new Map();
    folderRuns.forEach(run => { opensAt.set(run.start, run); closesAt.set(run.end, run); });
    const folderNames = folderRuns.map(run => run.name);

    // Empty folders are session state, drawn after the folder they came from,
    // matched by name so a reorder cannot strand one. One whose anchor is gone
    // falls to the end.
    const pendingFolders = typeof window.pendingBlockFolders === 'function'
        ? window.pendingBlockFolders()
        : [];
    const realNames = new Set(folderNames);
    const pendingAfter = new Map();
    const pendingOrphans = [];
    pendingFolders.forEach(spec => {
        if (spec.after && realNames.has(spec.after)) {
            if (!pendingAfter.has(spec.after)) pendingAfter.set(spec.after, []);
            pendingAfter.get(spec.after).push(spec);
        } else {
            pendingOrphans.push(spec);
        }
    });

    const emitEmptyFolder = (spec) => {
        const isCollapsed = typeof window.isBlockFolderCollapsed === 'function'
            && window.isBlockFolderCollapsed(spec.name);
        const shell = document.createElement('div');
        shell.className = 'block-folder is-empty' + (isCollapsed ? ' is-collapsed' : '');
        shell.setAttribute('data-folder', spec.name);
        shell.innerHTML = folderShellHTML({ name: spec.name, count: 0 }, isCollapsed, true);
        listContainer.appendChild(shell);
    };

    // The list itself, or the open folder's body.
    let appendTarget = listContainer;

    // The way into a folder without dragging: a custom dropdown, so "no folder" and
    // "create new folder" do not look like two more folders, on the site's
    // .manga-select-* shell.
    const folderPickerHTML = (block) => {
        const own = typeof window.blockFolderName === 'function' ? window.blockFolderName(block) : '';
        const choices = [...new Set(folderNames.concat(pendingFolders.map(p => p.name)))];

        let rows = `<button type="button" class="manga-option folder-option folder-option-none${own ? '' : ' selected'}"
                            role="option" aria-selected="${own ? 'false' : 'true'}" tabindex="-1"
                            data-folder-action="none">No folder</button>`;
        if (choices.length) {
            rows += `<div class="folder-option-sep" aria-hidden="true">Folders</div>`;
            rows += choices.map(n =>
                `<button type="button" class="manga-option folder-option folder-option-item${n === own ? ' selected' : ''}"
                         role="option" aria-selected="${n === own ? 'true' : 'false'}" tabindex="-1"
                         data-folder-action="pick" data-folder-name="${window.escapeHtml(n)}">${window.escapeHtml(n)}</button>`
            ).join('');
        }
        rows += `<button type="button" class="manga-option folder-option folder-option-new"
                         role="option" aria-selected="false" tabindex="-1"
                         data-folder-action="new">&#65291; Create new folder</button>`;

        return `
            <div class="manga-select-wrapper block-folder-picker">
                <button type="button" class="block-folder-trigger${own ? ' has-folder' : ''}"
                        role="combobox" aria-haspopup="listbox" aria-expanded="false" aria-label="Folder"
                        data-tip="Put this block in a folder">${own ? window.escapeHtml(own) : 'No folder'}</button>
                <div class="manga-select-options" role="listbox">${rows}</div>
            </div>
        `;
    };

    activeBlocks.forEach((block, index) => {
        const isOpen = window.isEditorBlockExpanded(block);
        const card = document.createElement('div');
        card.className = 'block-card'
            + (isOpen ? '' : ' collapsed')
            + (window.isEditorBlockSelected(block) ? ' block-card-selected' : '');
        card.setAttribute('data-index', index);

            // A Block that is somehow off its page still names its own type.
            const typeOptions = Object.keys(window.BLOCK_TYPES).filter(t => window.blockOfferedHere(t) || t === block.type).map(t =>
                `<option value="${window.escapeHtml(t)}" ${block.type === t ? 'selected' : ''}>${window.escapeHtml(window.blockTypeLabel(t))}</option>`
            ).join('');

            let html = `
                <div class="block-header">
                    <div class="block-type-row">
                        <span class="drag-handle" data-tip="Drag to reorder">⠿</span>
                        <select class="editor-select block-type-selector" aria-label="Block type">
                            ${typeOptions}
                        </select>
                        <span class="block-type-badge block-type-label">${window.escapeHtml(window.blockTypeLabel(block.type))}</span>
                        ${folderPickerHTML(block)}
                    </div>
                <span class="block-card-summary" data-tip="${window.escapeHtml(blockSummary(block))}">${window.escapeHtml(blockSummary(block))}</span>
                <div class="block-actions">
                    <button class="btn-sys btn-sys-green btn-insert-below" data-tip="Insert Paragraph Below" aria-label="Insert Paragraph Below">⨁</button>
                    <button class="btn-sys btn-sys-regular btn-collapse" data-tip="Minimize/Expand" aria-label="Minimize/Expand">${isOpen ? '-' : '□'}</button>
                    <button class="btn-sys btn-sys-regular btn-up" data-tip="Move Up" aria-label="Move Up">▲</button>
                    <button class="btn-sys btn-sys-regular btn-down" data-tip="Move Down" aria-label="Move Down">▼</button>
                    <button class="btn-sys btn-sys-red btn-delete" data-tip="Delete" aria-label="Delete">✖</button>
                </div>
            </div>
            <div class="block-body${isOpen ? '' : ' minimized'}">
        `;

        // A type the list does not have (a Block from a page edited by hand) says so.
        const own = Object.prototype.hasOwnProperty.call(window.BLOCK_FORMS, block.type) ? window.BLOCK_FORMS[block.type] : null;
        html += own
            ? own.form(block, index)
            : `<p class="block-unsupported-msg">Complex block type (${window.escapeHtml(block.type)}) detected. Render raw JSON view here if needed.</p>`;

        html += `</div>`;
        card.innerHTML = html;

        const opening = opensAt.get(index);
        if (opening) {
            const isCollapsed = typeof window.isBlockFolderCollapsed === 'function'
                && window.isBlockFolderCollapsed(opening.name);
            const shell = document.createElement('div');
            shell.className = 'block-folder' + (isCollapsed ? ' is-collapsed' : '');
            // setAttribute, not innerHTML: no escaping, and every folder handler reads it.
            shell.setAttribute('data-folder', opening.name);
            // The bar down the folder's left edge, in its colour.
            const color = window.safeColor(activeBlocks[opening.start].folderColor);
            if (color) {
                shell.classList.add('has-color');
                shell.style.setProperty('--folder-color', color);
            }
            shell.innerHTML = folderShellHTML(opening, isCollapsed, false, color);
            listContainer.appendChild(shell);
            appendTarget = shell.querySelector('.block-folder-body');
        }

        appendTarget.appendChild(card);

        const closing = closesAt.get(index);
        if (closing) {
            appendTarget = listContainer;
            const waiting = pendingAfter.get(closing.name);
            if (waiting) {
                waiting.forEach(emitEmptyFolder);
                pendingAfter.delete(closing.name);
            }
        }
    });

    pendingOrphans.forEach(emitEmptyFolder);

    // Only what is on screen; a shut Block's fields are sized when it opens.
    window.autoSizeEditorTextareasIn(listContainer);

    if (window.editorBlockObserver) {
        listContainer.querySelectorAll('.block-card').forEach(card => {
            window.editorBlockObserver.observe(card);
        });
    }

    // After the cards, so it goes back on top of the rebuilt list. A selection
    // survives the re-render, so the bar does too.
    renderBlockSelectionBar();

    if (typeof window.initializeMangaSelects === 'function') {
        window.initializeMangaSelects(); 
    } else if (typeof window.applyInternalStyling === 'function') {
        window.applyInternalStyling(); 
    }
}

