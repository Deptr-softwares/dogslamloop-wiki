/**
 * The notebook editor's folders: the row a folder's Blocks sit under, which a click or
 * Enter opens as a Block opens, with its name and colour in place and drag, up, down,
 * Copy, Ungroup and Done on its top edge. Only its arrow folds it, and ← and → on the
 * focused row, which shows or shuts it (notebook.js keeps which are shown). The Block
 * editor's own folder helpers do the work (editor-folders.js), and the colour is the swatch a heading's
 * side bar and a legacy folder share (editor-colors.js). A part of the notebook
 * (notebook.js), which loads first and calls these.
 * @since v1.4
 * @touches a Block's folder and folderColor, through renameBlockFolder,
 *   setBlockFolderColor, moveBlockFolder, folderDropSlot, ungroupBlockFolder and
 *   blockFolderRunNamed (editor-folders.js), openSwatchPopup (editor-colors.js),
 *   copyBlocksAt (editor-block-selection.js), window.notebookParts
 * @watch a folder is the run of Blocks sharing its name, and bindSection draws its row
 *   again after every change, so the open one is known by its list and name, never by
 *   its element. A name typed is written when the row closes, or before a tool acts,
 *   one step of Undo
 * @see docs/notebook-editor.md
 */
(function () {
    'use strict';

    const nb = window.notebookParts;
    const { make, tool, doneButton, recordChange, sectionByKey } = nb;

    // The folder open for its name and tools: { key, name }, its list's key and its name.
    let editing = null;
    const isEditing = (section, name) => !!editing && editing.key === section.key && editing.name === name;

    // By the list and name it carries: a list's cells can sit in wrappers of their own.
    const rowOf = (section, name) => (section ? Array.from(document.querySelectorAll('.live-preview-pane .nb-folder'))
        .find(r => r.dataset.nbSection === section.key && r.dataset.nbFolder === name) || null : null);
    const openRow = () => (editing ? rowOf(sectionByKey(editing.key), editing.name) : null);

    /**
     * A folder's row, for bindSection to put before its first Block: shut or shown, and
     * open when it is the one being edited. `run` is collectBlockFolders' own.
     */
    function folderRow(section, list, run) {
        const open = isEditing(section, run.name);
        const isShown = nb.isFolderShown(section, run.name);
        const row = make('div', { class: `nb-folder${open ? ' nb-open' : ''}`, 'data-nb-folder': run.name, 'data-nb-section': section.key });
        if (!open) row.setAttribute('tabindex', '0');
        const color = window.safeColor(list[run.start].folderColor);
        if (color) row.style.setProperty('--folder-color', color);
        // Not a Tab stop of its own, as a Block's fold arrow: ← and → fold the focused row.
        const arrow = make('button', {
            type: 'button', class: 'nb-folder-toggle', tabindex: '-1',
            'aria-expanded': String(isShown), 'aria-label': `${isShown ? 'Fold' : 'Show'} this folder`,
        }, isShown ? '▾' : '▸');
        const count = make('span', { class: 'nb-folder-count' }, `${run.count} block${run.count === 1 ? '' : 's'}`);
        const bar = make('div', { class: 'nb-folder-bar' });
        if (!open) {
            bar.append(arrow, make('span', { class: 'nb-folder-name' }, run.name), count);
            row.appendChild(bar);
            return row;
        }
        const tools = make('div', { class: 'nb-tools', role: 'toolbar', 'aria-label': 'This folder' });
        tools.append(
            tool('drag', '⠿', 'Drag to move this folder'),
            tool('up', '▲', 'Move this folder up'),
            tool('down', '▼', 'Move this folder down'),
            tool('copy', '⧉', 'Copy this folder, to paste it elsewhere'),
            tool('ungroup', '⌫', 'Remove the folder and keep every block in it'),
            doneButton());
        const label = make('label', { class: 'block-field-label-sm nb-folder-field' });
        const input = make('input', { type: 'text', class: 'editor-input', maxlength: '60', 'data-nb-field': 'folder-name' });
        input.value = run.name;
        label.append(make('span', {}, 'Folder name'), input);
        // The swatch reads the row's colour, so no colour is written into a style here.
        const swatch = make('button', {
            type: 'button', class: `heading-bar-swatch nb-folder-swatch${color ? '' : ' is-none'}`, 'data-folder-color': '',
            'aria-label': 'Folder color', 'aria-expanded': 'false', 'data-tip': 'Folder color',
        }, color ? '' : 'None');
        bar.append(arrow, label, swatch, count);
        row.append(tools, bar);
        row.dataset.nbIndex = String(run.start);
        return row;
    }

    // --- Shown and shut ---

    // A Block open in a folder being shut is closed first: it would vanish.
    function toggleFolder(section, name) {
        const opening = !nb.isFolderShown(section, name);
        const place = nb.openPlace();
        if (!opening && place && place.key === section.key && window.blockFolderName((section.list() || [])[place.index]) === name) nb.closeAny();
        nb.setFolderShown(section, name, opening);
        nb.bindSection(section);
        const row = rowOf(section, name);
        if (row) (row.classList.contains('nb-open') ? row.querySelector('.nb-folder-toggle') : row).focus();
    }

    // --- Open ---

    function openFolder(section, name) {
        nb.closeAny();
        editing = { key: section.key, name };
        nb.bindSection(section);
        const row = rowOf(section, name);
        if (!row) return;
        row.querySelector('[data-nb-field="folder-name"]').focus({ preventScroll: true });
        row.scrollIntoView({ block: 'nearest' });
    }

    // The name typed, written into every Block of the folder. False when another folder
    // of the list has that name, which is refused as the legacy editor refuses it.
    function commitName() {
        const row = openRow();
        const input = row && row.querySelector('[data-nb-field="folder-name"]');
        if (!input) return true;
        const section = sectionByKey(editing.key);
        const to = window.normalizeFolderName(input.value);
        if (!to || to === editing.name) { input.value = editing.name; return true; }
        if (!window.renameBlockFolder(section.own(), editing.name, to)) {
            window.editorAlert(`This section already has a folder called "${to}". Pick a different name.`);
            input.value = editing.name;
            return false;
        }
        const wasShown = nb.isFolderShown(section, editing.name);
        nb.setFolderShown(section, editing.name, false);
        nb.setFolderShown(section, to, wasShown);
        editing.name = to;
        recordChange();
        return true;
    }

    /** Closes the open folder into its row, its name written. */
    function closeFolder(refocus = false) {
        if (!editing) return;
        commitName();
        const { key, name } = editing;
        editing = null;
        const section = sectionByKey(key);
        if (!section) return;
        nb.bindSection(section);
        const row = rowOf(section, name);
        if (refocus && row) row.focus();
    }

    // --- The tools ---

    // Past the Block or the folder next to it, whole.
    function moveBy(section, step) {
        const list = section.own();
        const run = window.blockFolderRunNamed(list, editing.name);
        if (!run) return;
        let slot;
        if (step < 0) {
            if (run.start === 0) return;
            const before = window.blockFolderRunContaining(list, run.start - 1);
            slot = before ? before.start : run.start - 1;
        } else {
            if (run.end >= list.length - 1) return;
            const after = window.blockFolderRunContaining(list, run.end + 1);
            slot = (after ? after.end : run.end + 1) + 1;
        }
        moveTo(section, run, slot);
        const pressed = openRow() && openRow().querySelector(`[data-nb-tool="${step < 0 ? 'up' : 'down'}"]`);
        if (pressed) pressed.focus();
    }

    // `slot` an insert-before place in the list; one inside another folder goes to its
    // nearer edge, since folders do not nest.
    function moveTo(section, run, slot) {
        const list = section.own();
        if (window.moveBlockFolder(list, run.start, window.folderDropSlot(list, slot)) < 0) return;
        recordChange();
        nb.drawSection(section);
        const row = openRow();
        if (row) row.scrollIntoView({ block: 'nearest' });
    }

    // Dragged by its handle, with its Blocks out of sight until the drop.
    function dragFolder(e) {
        const row = openRow();
        const section = sectionByKey(editing.key);
        const run = window.blockFolderRunNamed(section.list() || [], editing.name);
        if (!row || !run) return;
        const members = () => nb.cellsOf(section).slice(run.start, run.end + 1);
        const others = () => nb.cellsOf(section).filter((cell, i) => i < run.start || i > run.end);
        nb.dragCell(e, row, others, (from, to) => moveTo(section, run, to >= from ? to + 1 : to), {
            label: () => editing.name,
            away: members,
        });
    }

    // Into the clipboard the selection bar's Copy fills, so Paste is wherever Blocks are
    // pasted. The row and its Blocks flash, since nothing on the page changes.
    function copyFolder(section) {
        const list = section.list() || [];
        const run = window.blockFolderRunNamed(list, editing.name);
        if (!run) return;
        window.copyBlocksAt(list, Array.from({ length: run.count }, (_, i) => run.start + i));
        [openRow(), ...nb.cellsOf(section).slice(run.start, run.end + 1)].forEach(el => {
            if (!el) return;
            el.classList.add('nb-copied');
            setTimeout(() => el.classList.remove('nb-copied'), 400);
        });
    }

    // Its Blocks stay where they are, with no folder, as the legacy editor's ungroup.
    function ungroup(section) {
        const name = editing.name;
        const first = (window.blockFolderRunNamed(section.list() || [], name) || {}).start;
        window.ungroupBlockFolder(section.own(), name);
        nb.setFolderShown(section, name, false);
        editing = null;
        recordChange();
        nb.bindSection(section);
        const cell = nb.cellsOf(section)[first];
        if (cell) cell.focus();
    }

    function pickColor(section, swatch) {
        const name = editing.name;
        window.openSwatchPopup(swatch, 'NO COLOR', (color) => {
            const safe = color ? window.safeColor(color) : null;
            if (color && !safe) return;
            window.setBlockFolderColor(section.own(), name, safe);
            recordChange();
            nb.bindSection(section);
        });
    }

    // --- Clicks and keys ---

    /** A click on a folder's row: its arrow folds it, anything else opens it, and on the open one, its tools. */
    function onFolderClick(e, row) {
        const section = sectionByKey(row.dataset.nbSection);
        if (!section) return;
        const t = e.target;
        if (t.closest('.nb-folder-toggle')) { toggleFolder(section, row.dataset.nbFolder); return; }
        if (!row.classList.contains('nb-open')) { openFolder(section, row.dataset.nbFolder); return; }
        if (t.closest('.swatch-popup')) return;
        const swatch = t.closest('[data-folder-color]');
        if (swatch) { pickColor(section, swatch); return; }
        const button = t.closest('[data-nb-tool]');
        if (!button) return;
        const which = button.dataset.nbTool;
        // A name typed first is a step of its own, and a refused one stops the tool.
        if (which !== 'done' && !commitName()) return;
        if (which === 'done') closeFolder(true);
        else if (which === 'up') moveBy(section, -1);
        else if (which === 'down') moveBy(section, 1);
        else if (which === 'copy') copyFolder(section);
        else if (which === 'ungroup') ungroup(section);
    }

    /**
     * Enter and Space open a focused row, and ← and → fold and show it; Enter in the
     * name and Escape anywhere in the open row close it. Returns whether it acted.
     */
    function folderKey(e) {
        const t = e.target;
        if (!t.closest) return false;
        const row = t.closest('.nb-folder');
        if (!row || t.closest('.swatch-popup')) return false;
        const section = sectionByKey(row.dataset.nbSection);
        if (!section) return false;
        if (row.classList.contains('nb-open')) {
            if (e.key === 'Escape' || (e.key === 'Enter' && t.matches('[data-nb-field="folder-name"]'))) {
                e.preventDefault();
                closeFolder(true);
                return true;
            }
            return false;
        }
        if (t !== row) return false;
        if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            openFolder(section, row.dataset.nbFolder);
            return true;
        }
        if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !(e.ctrlKey || e.metaKey || e.altKey || e.shiftKey)) {
            e.preventDefault();
            if ((e.key === 'ArrowRight') !== nb.isFolderShown(section, row.dataset.nbFolder)) toggleFolder(section, row.dataset.nbFolder);
            return true;
        }
        return false;
    }

    nb.share({ folderRow, closeFolder, openFolderRow: openRow, dragFolder, onFolderClick, folderKey });
})();
