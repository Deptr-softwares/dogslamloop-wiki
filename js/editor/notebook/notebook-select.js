/**
 * Selecting Blocks in the notebook editor: Ctrl+click on a Block, or Select on the
 * open one and then a click on each other one, which a phone can do. While any is
 * selected a bar at the bottom of the screen cuts, copies, pastes, deletes and moves
 * them, and Ctrl+X, Ctrl+C, Ctrl+V and Delete do the same. With none selected the
 * shortcuts act on the open Block, or the one under the pointer. A part of the
 * notebook (notebook.js), which loads first and calls these.
 * @since v1.4
 * @touches getSelectedBlockIndices, copyBlocksAt, removeBlocksAt, pasteCopiedBlocks,
 *   moveSelectedBlocks and window.copiedWikiBlocks (editor-block-selection.js, the
 *   legacy editor's own, handed this editor's list), confirmDelete (editor-blocks.js),
 *   window.notebookParts
 * @watch a selection is within one list, and anything opening or closing ends it
 *   (closeAny calls stopPicking), so no Block is open while any is selected. Its
 *   clicks are read in the capture phase: a control inside a Block does nothing while
 *   the Block is being selected
 * @see docs/notebook-editor.md
 */
(function () {
    'use strict';

    const nb = window.notebookParts;
    const {
        make, sectionByKey, cellsOf, bindSection, drawSection, drawAdded, refreshTabFooter, recordChange, closeAny,
        commitOpen, openPlace, showFolderOf,
    } = nb;

    const CELL = '.nb-cell[data-nb-section]';

    // { key, last }: the list selected from, and the Block selected last, which a paste
    // goes under. A cut leaves it with nothing selected, for the paste's place.
    let picking = null;
    let pane = null;
    let bar = null;

    const pickedIn = (section) => window.getSelectedBlockIndices(section.list() || []);
    const grouped = (list) => list.some(b => window.blockGroupOf(b));
    const copiedCount = () => (window.copiedWikiBlocks || []).length;

    // --- The selection ---

    function togglePick(key, index) {
        if (!picking || picking.key !== key) {
            closeAny();
            picking = { key, last: null };
        }
        const section = sectionByKey(key);
        const block = section && (section.list() || [])[index];
        if (block) {
            const on = window.toggleEditorBlockSelected(block);
            if (on) picking.last = block;
            else if (picking.last === block) picking.last = null;
        }
        if (!section || !pickedIn(section).length) stopPicking();
        else paint();
    }

    function stopPicking() {
        if (!picking) return;
        const section = sectionByKey(picking.key);
        if (section) window.clearEditorBlockSelection(section.list() || []);
        picking = null;
        pane.querySelectorAll('.nb-picked').forEach(cell => cell.classList.remove('nb-picked'));
        pane.classList.remove('nb-picking');
        bar.hidden = true;
    }

    function paint() {
        const section = sectionByKey(picking.key);
        const list = section.list() || [];
        cellsOf(section).forEach((cell, i) => cell.classList.toggle('nb-picked', window.isEditorBlockSelected(list[i])));
        pane.classList.add('nb-picking');
        const n = pickedIn(section).length;
        bar.hidden = false;
        bar.querySelector('.block-selection-count').textContent = n
            ? `${n} SELECTED` : `${copiedCount()} CUT: PICK A BLOCK TO PASTE UNDER`;
        bar.querySelectorAll('[data-nb-pick]').forEach(button => {
            const name = button.dataset.nbPick;
            button.disabled = name !== 'clear' && (!n || (name === 'paste' && !copiedCount()));
        });
    }

    function buildBar() {
        bar = make('div', { class: 'block-selection-bar nb-pick-bar', role: 'toolbar', 'aria-label': 'Selected blocks' });
        bar.hidden = true;
        const button = (name, text, label, look = 'btn-sys-regular') => make('button',
            { type: 'button', class: `btn-sys ${look}`, 'data-nb-pick': name, 'data-tip': label, 'aria-label': label }, text);
        const actions = make('div', { class: 'block-selection-actions' });
        actions.append(
            button('cut', 'CUT', 'Cut (Ctrl+X)'),
            button('copy', 'COPY', 'Copy (Ctrl+C)'),
            button('paste', 'PASTE', 'Paste under the block selected last (Ctrl+V)'),
            button('up', '▲', 'Move the selection up'),
            button('down', '▼', 'Move the selection down'),
            button('delete', 'DELETE', 'Delete the selection', 'btn-sys-red'));
        bar.append(make('span', { class: 'block-selection-count', role: 'status' }), actions,
            button('clear', '✕', 'Clear the selection (Esc)'));
        bar.addEventListener('click', (e) => {
            const pressed = e.target.closest('[data-nb-pick]');
            if (pressed) act(pressed.dataset.nbPick);
        });
        pane.appendChild(bar);
    }

    function act(name) {
        if (!picking) return;
        const section = sectionByKey(picking.key);
        const at = pickedIn(section);
        if (name === 'clear') stopPicking();
        else if (name === 'cut') cut(section, at);
        else if (name === 'copy') copy(section, at);
        else if (name === 'paste') paste(section.key, pastePlace(section, at));
        else if (name === 'delete') removePicked();
        else move(section, name === 'up' ? -1 : 1);
    }

    // --- What the bar and the keys do ---

    function copy(section, at) {
        if (!window.copyBlocksAt(section.list() || [], at)) return;
        const cells = cellsOf(section);
        // Nothing on the page changes, so the Blocks taken flash.
        at.forEach(i => {
            cells[i].classList.add('nb-copied');
            setTimeout(() => cells[i].classList.remove('nb-copied'), 400);
        });
        if (picking) paint();
    }

    // The bar stays for the paste. It asks nothing, as in the legacy editor.
    function cut(section, at) {
        window.copyBlocksAt(section.list() || [], at);
        takeOut(section, at);
        picking = { key: section.key, last: null };
        paint();
    }

    async function removePicked() {
        const asked = picking;
        const section = sectionByKey(picking.key);
        if (!(await window.confirmDelete(window.selectionDeleteMessage(pickedIn(section).length)))) return;
        if (picking !== asked) return;
        takeOut(section, pickedIn(section));
        stopPicking();
    }

    // The Blocks at `at` out of the list, and their cells out of the page.
    function takeOut(section, at) {
        const list = section.own();
        const redraw = grouped(list);
        const cells = cellsOf(section);
        const gone = at.map(i => cells[i]);
        window.removeBlocksAt(list, at);
        if (redraw || !list.length) drawSection(section);
        else {
            gone.forEach(cell => cell.remove());
            bindSection(section);
            refreshTabFooter(section.tabEl);
        }
        recordChange();
    }

    // Under the Block selected last, so a copy can be followed by a click on its place.
    function pastePlace(section, at) {
        const last = (section.list() || []).indexOf(picking.last);
        return last >= 0 ? last : at[at.length - 1];
    }

    /**
     * Pastes under the Block at `after` of the list `key` names, or at its end (-1),
     * and selects what it pasted, so the arrows can move it on from there.
     */
    async function paste(key, after) {
        if (!copiedCount()) return;
        closeAny();
        const section = sectionByKey(key);
        if (!section) return;
        const list = section.own();
        const n = window.pasteCopiedBlocks(after, list);
        const at = after < 0 ? list.length - n : after + 1;
        const pasted = list.slice(at, at + n);
        pasted.forEach(block => {
            // A Block inside a box has no folder.
            if (section.inner) ['folder', 'folderColor'].forEach(field => delete block[field]);
            window.setEditorBlockSelected(block, true);
            showFolderOf(section, block);
        });
        recordChange();
        await drawAdded(section, at, n);
        picking = { key, last: pasted[n - 1] };
        paint();
        cellsOf(section)[at].scrollIntoView({ block: 'nearest' });
    }

    function move(section, dir) {
        const list = section.own();
        const redraw = grouped(list);
        const cells = cellsOf(section);
        const cellFor = new Map(list.map((block, i) => [block, cells[i]]));
        if (!window.moveSelectedBlocks(dir, list)) return;
        // One moved into a shut folder would vanish.
        const at = pickedIn(section);
        at.forEach(i => showFolderOf(section, list[i]));
        if (redraw) drawSection(section);
        else {
            const order = list.map(block => cellFor.get(block));
            order.forEach((cell, i) => {
                if (i && order[i - 1].nextElementSibling !== cell) order[i - 1].after(cell);
            });
            bindSection(section);
        }
        recordChange();
        paint();
        cellsOf(section)[dir < 0 ? at[0] : at[at.length - 1]].scrollIntoView({ block: 'nearest' });
    }

    // --- Pointer and keys ---

    // The Block a click selects: one of the list being selected from, so a click inside
    // a box takes the box, or else the innermost. Never the open one.
    function cellToPick(t) {
        if (t.closest('.nb-add-row, .nb-folder, .nb-fold')) return null;
        const inner = t.closest(CELL);
        for (let c = picking && inner; c; c = c.parentElement.closest(CELL)) {
            if (c.dataset.nbSection === picking.key) return c;
        }
        return inner && !inner.classList.contains('nb-open') ? inner : null;
    }

    function onClick(e) {
        if (!picking && !e.ctrlKey && !e.metaKey) return;
        const cell = cellToPick(e.target);
        if (!cell) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        togglePick(cell.dataset.nbSection, Number(cell.dataset.nbIndex));
    }

    // Enter and Space select a Block as a click does, once one is selected.
    function onPaneKey(e) {
        if (!picking || !['Enter', ' '].includes(e.key) || !e.target.matches(CELL)) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        const cell = cellToPick(e.target);
        togglePick(cell.dataset.nbSection, Number(cell.dataset.nbIndex));
    }

    // What a shortcut acts on: the selection, the open Block, or the one hovered.
    function target() {
        const section = picking && sectionByKey(picking.key);
        const at = section ? pickedIn(section) : [];
        if (at.length) return { key: section.key, at };
        const place = openPlace();
        if (place) return { key: place.key, at: [place.index] };
        const cell = Array.from(pane.querySelectorAll(`${CELL}:hover`)).pop();
        return cell ? { key: cell.dataset.nbSection, at: [Number(cell.dataset.nbIndex)] } : null;
    }

    function onKey(e) {
        if (e.defaultPrevented || document.querySelector('dialog[open]')) return;
        const el = document.activeElement;
        // A field keeps the browser's own, and a tab strip its Delete.
        if (el && (el.matches('input, textarea, select') || el.isContentEditable)) return;
        if (e.key === 'Escape' && picking) {
            e.preventDefault();
            stopPicking();
            return;
        }
        const selected = picking && pickedIn(sectionByKey(picking.key)).length;
        if (e.key === 'Delete' && selected && !e.ctrlKey && !e.metaKey && !e.altKey) {
            e.preventDefault();
            removePicked();
            return;
        }
        const key = e.key.toLowerCase();
        if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || !['x', 'c', 'v'].includes(key)) return;
        // Words marked on the page are what the browser copies, unless Blocks are selected.
        if (key !== 'v' && !selected && !window.getSelection().isCollapsed) return;
        const on = target();
        if (!on || (key === 'v' && !copiedCount())) return;
        e.preventDefault();
        if (key === 'v') {
            paste(on.key, selected ? pastePlace(sectionByKey(on.key), on.at) : on.at[0]);
            return;
        }
        // What is typed in the open Block goes with it.
        if (key === 'x') {
            if (!selected) closeAny();
            cut(sectionByKey(on.key), on.at);
        } else {
            commitOpen();
            copy(sectionByKey(on.key), on.at);
        }
    }

    // Before the page's own listeners, which a click that selects never reaches.
    function startPicking(previewPane) {
        pane = previewPane;
        buildBar();
        pane.addEventListener('click', onClick, true);
        pane.addEventListener('keydown', onPaneKey, true);
        document.addEventListener('keydown', onKey);
    }

    nb.share({ startPicking, stopPicking, togglePick, takeOut, paste, isPicking: () => !!picking });
})();
