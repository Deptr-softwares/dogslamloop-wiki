/**
 * Selecting Blocks in the Workspace (Ctrl-click on a card's header), the selection
 * bar, and cutting, copying, pasting, moving and deleting a selection or the hovered
 * Block with the keyboard, in the notebook editor's own lists too (notebook-select.js).
 * initStrategyBlockBuilder (editor-blocks.js) calls initBlockSelection and
 * initBlockClipboard on each draw, where their listeners have always been registered.
 * @since v0.19, as part of editor-blocks.js
 * @touches the Block list (getActiveBlocks, renderBlockList, confirmDelete),
 *   folders (reconcileFolderAt, editor-folders.js), updateLivePreview
 *   (editor-sync.js), window.copiedWikiBlocks
 * @watch a selection is kept by the Block (a WeakSet), never by index: moving,
 *   deleting and pasting change the indices. The Ctrl-click listener stops
 *   immediate propagation, so it is registered before every other click listener
 *   on #block-list. Delete only, never Backspace. A list handed in is the notebook's,
 *   which keeps its own Undo.
 * @see docs/block-editor.md
 */

// Which Blocks are selected, keyed by the Block like the shut ones (editor-blocks.js): moving,
// deleting and pasting change the indices around them. No order is stored;
// it is read from the live array each time, so "these five" stays the same five.
const selectedBlocks = new WeakSet();

window.isEditorBlockSelected = function (block) {
    return !!block && selectedBlocks.has(block);
};

window.setEditorBlockSelected = function (block, on) {
    if (!block || typeof block !== 'object') return;
    if (on) selectedBlocks.add(block);
    else selectedBlocks.delete(block);
};

window.toggleEditorBlockSelected = function (block) {
    if (!block || typeof block !== 'object') return false;
    const next = !selectedBlocks.has(block);
    window.setEditorBlockSelected(block, next);
    return next;
};

/**
 * The selected Blocks of `blocks`, as indices in document order. Left out, it is the
 * level on screen, so nothing acts on a Block inside an accordion that is not open.
 */
window.getSelectedBlockIndices = function (blocks = window.getActiveBlocks()) {
    const out = [];
    for (let i = 0; i < blocks.length; i++) {
        if (selectedBlocks.has(blocks[i])) out.push(i);
    }
    return out;
};

window.clearEditorBlockSelection = function (blocks = window.getActiveBlocks()) {
    // Only this level: an outer selection is there again on the way back out.
    blocks.forEach(b => selectedBlocks.delete(b));
};

// Module scope: the selection bar, the keyboard and a card's own buttons share
// these, so the three cannot mean different things.

// Folder membership is decided by the neighbours, so every position an
// operation touched is settled, once each.
function reconcileAround(blocks, indices) {
    if (typeof window.reconcileFolderAt !== 'function') return;
    [...new Set(indices)]
        .filter(i => i >= 0 && i < blocks.length)
        .sort((a, b) => a - b)
        .forEach(i => window.reconcileFolderAt(blocks, i));
}

// A folder pasted where another of its name already is, and not into it, gets a name of
// its own: two folders with one name could not be told apart. After reconcileAround,
// which has already put a Block pasted into a folder into it.
function nameOwnFolders(blocks, at, n) {
    if (typeof window.blockFolderRunContaining !== 'function') return;
    for (let i = at; i < at + n; i++) {
        const run = window.blockFolderRunContaining(blocks, i);
        if (!run) continue;
        const own = run.start >= at && run.end < at + n;
        if (own && blocks.some((b, j) => (j < run.start || j > run.end) && window.blockFolderName(b) === run.name)) {
            const name = window.nextFolderName(blocks, run.name);
            for (let k = run.start; k <= run.end; k++) blocks[k].folder = name;
        }
        i = Math.max(i, run.end);
    }
}

// Always an array, even for one Block, so the clipboard has one shape.
window.copiedWikiBlocks = window.copiedWikiBlocks || [];

/**
 * The Blocks at `picked` (indices in document order) into the clipboard. Returns how
 * many; with none, the clipboard keeps what it holds.
 * @since v1.4
 */
window.copyBlocksAt = function (blocks, picked) {
    if (!picked.length) return 0;
    window.copiedWikiBlocks = picked.map(i => JSON.parse(JSON.stringify(blocks[i])));
    return picked.length;
};

window.copySelectedBlocks = function () {
    return window.copyBlocksAt(window.getActiveBlocks(), window.getSelectedBlockIndices());
};

/**
 * Takes the Blocks at `picked` (indices in document order) out of `blocks`.
 * @since v1.4
 */
window.removeBlocksAt = function (blocks, picked) {
    if (!picked.length) return 0;
    // Descending, so removing one cannot renumber the ones still to remove.
    for (let k = picked.length - 1; k >= 0; k--) {
        window.setEditorBlockSelected(blocks[picked[k]], false);
        blocks.splice(picked[k], 1);
    }
    // Taking Blocks out can leave two halves of a folder touching.
    reconcileAround(blocks, [picked[0] - 1, picked[0]]);
    return picked.length;
};

// After `afterIndex`, or at the end. Cloned on the way out too, so two pastes
// never share one object.
window.pasteCopiedBlocks = function (afterIndex, list = null) {
    const copied = window.copiedWikiBlocks;
    if (!Array.isArray(copied) || !copied.length) return 0;

    const blocks = list || window.getActiveBlocks();
    const clones = copied.map(b => JSON.parse(JSON.stringify(b)));
    const at = (afterIndex === null || afterIndex === undefined || afterIndex < 0)
        ? blocks.length
        : afterIndex + 1;

    if (!list) window.saveBlockHistory();
    blocks.splice(at, 0, ...clones);
    reconcileAround(blocks, clones.map((_, k) => at + k).concat([at - 1, at + clones.length]));
    nameOwnFolders(blocks, at, clones.length);
    return clones.length;
};

window.deleteSelectedBlocks = function () {
    const picked = window.getSelectedBlockIndices();
    if (!picked.length) return 0;
    window.saveBlockHistory();
    return window.removeBlocksAt(window.getActiveBlocks(), picked);
};

// A cut asks nothing: the clipboard holds what it took, and Undo puts it back.
function cutBlocksAt(picked) {
    const blocks = window.getActiveBlocks();
    if (!window.copyBlocksAt(blocks, picked)) return;
    window.saveBlockHistory();
    window.removeBlocksAt(blocks, picked);
    renderBlockList();
    updateLivePreview();
}

// One wording for the bar, the Delete key and a selected card's delete button, in both
// editors.
window.selectionDeleteMessage = function (n = window.getSelectedBlockIndices().length) {
    return n === 1 ? 'Delete the selected block?' : `Delete the ${n} selected blocks?`;
};

/**
 * Moves the selection by `dir` (-1 or 1): each selected Block steps over an
 * unselected neighbour, so a run moves as one and a gapped one closes up.
 * @since v0.19
 */
window.moveSelectedBlocks = function (dir, list = null) {
    if (dir !== -1 && dir !== 1) return false;
    const blocks = list || window.getActiveBlocks();
    const picked = window.getSelectedBlockIndices(blocks);
    if (!picked.length) return false;

    // Decided first: the history snapshot must be of the state being left, and a
    // selection against the end must not push an identical state.
    const canMove = picked.some(i => (dir === -1
        ? i !== 0 && !window.isEditorBlockSelected(blocks[i - 1])
        : i !== blocks.length - 1 && !window.isEditorBlockSelected(blocks[i + 1])));
    if (!canMove) return false;
    if (!list) window.saveBlockHistory();

    const touched = [];
    const swap = (a, b) => {
        const tmp = blocks[a];
        blocks[a] = blocks[b];
        blocks[b] = tmp;
        touched.push(a, b);
    };

    if (dir === -1) {
        // The topmost decides whether the one behind it can follow.
        for (let k = 0; k < picked.length; k++) {
            const i = picked[k];
            if (i === 0 || window.isEditorBlockSelected(blocks[i - 1])) continue;
            swap(i - 1, i);
        }
    } else {
        for (let k = picked.length - 1; k >= 0; k--) {
            const i = picked[k];
            if (i === blocks.length - 1 || window.isEditorBlockSelected(blocks[i + 1])) continue;
            swap(i, i + 1);
        }
    }

    if (!touched.length) return false;
    reconcileAround(blocks, touched);
    return true;
};

// The selection bar, drawn while something is selected: Ctrl-click cannot be
// discovered, so the bar is what says a selection exists and what it can do.
// Rebuilt in place, so toggling one card leaves the others alone.
function renderBlockSelectionBar() {
    const list = document.getElementById('block-list');
    if (!list) return;

    const existing = document.getElementById('block-selection-bar');
    const picked = typeof window.getSelectedBlockIndices === 'function'
        ? window.getSelectedBlockIndices()
        : [];

    if (!picked.length) {
        if (existing) existing.remove();
        return;
    }

    const bar = existing || document.createElement('div');
    if (!existing) {
        bar.id = 'block-selection-bar';
        bar.className = 'block-selection-bar';
    }
    // A count, not names: numbers need no escaping.
    bar.innerHTML = `
        <span class="block-selection-count">${picked.length} SELECTED</span>
        <div class="block-selection-actions">
            <button type="button" class="btn-sys btn-sys-regular" data-selection-action="up" data-tip="Move the selection up" aria-label="Move the selection up">▲</button>
            <button type="button" class="btn-sys btn-sys-regular" data-selection-action="down" data-tip="Move the selection down" aria-label="Move the selection down">▼</button>
            <button type="button" class="btn-sys btn-sys-regular" data-selection-action="cut" data-tip="Cut the selection">CUT</button>
            <button type="button" class="btn-sys btn-sys-regular" data-selection-action="copy" data-tip="Copy the selection">COPY</button>
            <button type="button" class="btn-sys btn-sys-red" data-selection-action="delete" data-tip="Delete the selection">DELETE</button>
            <button type="button" class="btn-sys btn-sys-regular" data-selection-action="clear" data-tip="Clear the selection">CLEAR</button>
        </div>
    `;
    // Always the first row, also after a re-render.
    if (list.firstChild !== bar) list.insertBefore(bar, list.firstChild);
}

/**
 * Copy changes nothing on screen, so the cards it took flash.
 */
function flashSelectedCards(blockList) {
    blockList.querySelectorAll('.block-card-selected').forEach(card => {
        card.classList.add('block-card-copied');
        setTimeout(() => card.classList.remove('block-card-copied'), 400);
    });
}

/**
 * Ctrl-click selection and the selection bar's buttons, on the Block list just drawn.
 */
window.initBlockSelection = function (blockList) {
    // An open Block in the notebook is selected from its own tools.
    if (window.editorBuilderMode === 'cell') return;
    // Ctrl-click on a card's header selects it. Registered first and stopping
    // immediate propagation: every click listener here is on #block-list, and one
    // gesture must not also open a folder picker. Controls in the header are left
    // out by name, and the body's Ctrl-click belongs to the textarea.
    blockList.addEventListener('click', (e) => {
        if (!e.ctrlKey && !e.metaKey) return;
        const header = e.target.closest('.block-header');
        if (!header) return;
        if (e.target.closest('button, select, input, textarea, .drag-handle')) return;

        const card = header.closest('.block-card');
        if (!card || !card.hasAttribute('data-index')) return;

        const index = parseInt(card.getAttribute('data-index'), 10);
        const block = window.getActiveBlocks()[index];
        if (!block) return;

        e.preventDefault();
        e.stopImmediatePropagation();
        const on = window.toggleEditorBlockSelected(block);
        card.classList.toggle('block-card-selected', on);
        renderBlockSelectionBar();
    });

    // The selection bar's buttons. stopImmediatePropagation: the general handler
    // below is on this same element and reads closest('.block-card'), which is null
    // for the bar, so it would throw once per button.
    blockList.addEventListener('click', async (e) => {
        const btn = e.target.closest('[data-selection-action]');
        if (!btn) return;
        e.preventDefault();
        e.stopImmediatePropagation();

        switch (btn.getAttribute('data-selection-action')) {
            case 'clear':
                window.clearEditorBlockSelection();
                renderBlockList();
                break;
            case 'cut':
                cutBlocksAt(window.getSelectedBlockIndices());
                break;
            case 'copy':
                if (window.copySelectedBlocks()) flashSelectedCards(blockList);
                break;
            case 'delete':
                if (!(await window.confirmDelete(window.selectionDeleteMessage()))) break;
                if (window.deleteSelectedBlocks()) {
                    renderBlockList();
                    updateLivePreview();
                }
                break;
            case 'up':
            case 'down':
                if (window.moveSelectedBlocks(btn.getAttribute('data-selection-action') === 'up' ? -1 : 1)) {
                    renderBlockList();
                    updateLivePreview();
                }
                break;
        }
    });
};

/**
 * Cut, copy and paste over the hovered Block, and Delete for a selection: document
 * listeners, replaced on each draw.
 */
window.initBlockClipboard = function (blockList) {
    // Hover cut, copy and paste. The previous tab's listener goes first.
    if (window._blockCopyPasteHandler) {
        document.removeEventListener('keydown', window._blockCopyPasteHandler);
    }
    
    window._blockCopyPasteHandler = (e) => {
        if (!e.ctrlKey && !e.metaKey) return;

        // Blocks only: a paste here would redraw #block-list over the Gallery bin. The
        // notebook has shortcuts of its own.
        if (window.notebookEditor || window.editorBuilderMode === 'gallery') return;

        const isInput = ['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName);

        // A focused field keeps the browser's own text cut, copy and paste.
        if (!isInput) {
            // #block-list only: other tabs draw .block-card too, and would index the wrong array.
            const hovered = () => document.querySelector('#block-list .block-card:hover');

            if (e.key.toLowerCase() === 'c' && !e.shiftKey) {
                // A selection wins over the hover: once an author has said which Blocks, the
                // one under the pointer must not overrule them.
                if (window.copySelectedBlocks()) {
                    e.preventDefault();
                    flashSelectedCards(blockList);
                    return;
                }

                const card = hovered();
                if (card) {
                    const index = parseInt(card.getAttribute('data-index'));
                    const block = window.getActiveBlocks()[index];
                    if (!block) return;
                    window.copiedWikiBlocks = [JSON.parse(JSON.stringify(block))];

                    card.classList.add('block-card-copied');
                    setTimeout(() => card.classList.remove('block-card-copied'), 400);
                    e.preventDefault();
                }
            }
            else if (e.key.toLowerCase() === 'x' && !e.shiftKey) {
                const picked = window.getSelectedBlockIndices();
                const card = hovered();
                if (!picked.length && card) picked.push(parseInt(card.getAttribute('data-index'), 10));
                if (!picked.length) return;
                e.preventDefault();
                cutBlocksAt(picked);
            }
            else if (e.key.toLowerCase() === 'v' && !e.shiftKey) {
                if (Array.isArray(window.copiedWikiBlocks) && window.copiedWikiBlocks.length) {
                    e.preventDefault();

                    const card = hovered();
                    // Under the hovered card, or at the end.
                    const after = card ? parseInt(card.getAttribute('data-index')) : -1;
                    if (window.pasteCopiedBlocks(after)) {
                        renderBlockList();
                        updateLivePreview();
                    }
                }
            }
        }
    };
    
    document.addEventListener('keydown', window._blockCopyPasteHandler);

    // Delete removes the selection, after asking. Its own handler, cleared and
    // registered on each init. Never Backspace: to many people it means "go back".
    if (window._blockSelectionKeyHandler) {
        document.removeEventListener('keydown', window._blockSelectionKeyHandler);
    }

    window._blockSelectionKeyHandler = (e) => {
        if (window.notebookEditor || window.editorBuilderMode === 'gallery') return;
        // A Delete a tab strip used (removing a tab) is not the Blocks'.
        if (e.key !== 'Delete' || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;

        const el = document.activeElement;
        if (el && (['INPUT', 'TEXTAREA'].includes(el.tagName) || el.isContentEditable)) return;
        if (!window.getSelectedBlockIndices().length) return;

        e.preventDefault();
        window.confirmDelete(window.selectionDeleteMessage()).then((ok) => {
            if (ok && window.deleteSelectedBlocks()) {
                renderBlockList();
                updateLivePreview();
            }
        });
    };

    document.addEventListener('keydown', window._blockSelectionKeyHandler);
};
