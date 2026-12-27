/**
 * The notebook editor's character states, as a reader's page shows them: a chip for
 * each state above the tabs, then + STATE, and ✎, which opens the shown state's name
 * and Delete under the bar (none on the base kit, which keeps its name). Picking a
 * state draws the page for it. The current editor's own functions do the work
 * (editor-modes.js), and the notebook draws the result. A part of the notebook
 * (notebook.js), which loads first and calls these.
 * @since v1.3
 * @touches frame_data.modes and modeData, desc_data.modeData (through
 *   setEditorMode, askAndAddEditorMode, renameEditorMode and deleteEditorMode),
 *   window.editorActiveMode, #nb-state-bar (drawn by notebook-nav.js),
 *   window.notebookParts
 * @watch opening a state makes its empty buckets in the data (editor-modes.js), which
 *   is no step of Undo: keepSwitch takes them into the step on screen
 * @see docs/notebook-editor.md
 */
(function () {
    'use strict';

    const nb = window.notebookParts;
    const { byId, make, closeAny, recordChange, keepSwitch, openBarPanel, shownState } = nb;

    // The declared states, or the base kit alone on a character with none.
    function states() {
        const declared = window.getCharacterModes(window.editorMasterFrameData || {});
        return declared.length ? declared : [{ id: window.BASE_MODE_ID, label: 'Base Kit' }];
    }

    const chip = (attrs, text) => make('button', { type: 'button', ...attrs }, text);

    // ✎, the site's pencil: one element, which the row it opens hands the focus back to.
    let editChip = null;
    function stateEditChip() {
        if (editChip) return editChip;
        editChip = chip({
            id: 'nb-state-edit', class: 'character-mode-chip editor-mode-add nb-nav-edit', 'data-nb-state-edit': '', 'data-nb-key': 'edit',
            'aria-label': 'This state', 'data-tip': 'Rename or delete this state',
        });
        editChip.appendChild(window.uiIcon('edit'));
        return editChip;
    }

    // The chips as the states are now, the shown one .active, which their role and
    // aria-selected follow (site_utils.js). The one focused keeps the focus.
    function paintStates() {
        const bar = byId('nb-state-bar');
        if (!bar) return;
        const focused = bar.contains(document.activeElement) ? document.activeElement.dataset.nbKey : null;
        const shown = shownState();
        const list = make('div', { class: 'sub-tabs-list', role: 'tablist', 'aria-label': 'Character state' });
        list.append(...states().map(s => chip({
            class: `character-mode-chip${s.id === shown ? ' active' : ''}`, 'data-nb-state': s.id, 'data-nb-key': `state:${s.id}`,
        }, s.label)));
        const parts = [list, chip({ class: 'character-mode-chip editor-mode-add', 'data-nb-state-add': '', 'data-nb-key': 'add' }, '+ STATE')];
        if (!window.isBaseMode(shown)) parts.push(stateEditChip());
        bar.replaceChildren(...parts);
        const back = focused && Array.from(bar.querySelectorAll('[data-nb-key]')).find(b => b.dataset.nbKey === focused);
        if (back) back.focus();
    }

    async function pickState(id) {
        closeAny();
        if (id === shownState()) return;
        await window.setEditorMode(id);
        keepSwitch();
        paintStates();
    }

    async function addState() {
        closeAny();
        await window.askAndAddEditorMode();
        recordChange();
        paintStates();
    }

    // The state's name under the bar, as today's State name field: each keystroke
    // renames it, and closing is one step of Undo. Delete asks today's question.
    function openStatePanel() {
        const id = shownState();
        const state = states().find(s => s.id === id);
        if (!state || window.isBaseMode(id)) return;
        openBarPanel('This state', (panel) => {
            const label = make('label', { class: 'block-field-label-sm nb-bar-field' });
            const input = make('input', { type: 'text', class: 'editor-input', maxlength: '40', 'data-nb-field': 'state-name' });
            input.value = state.label;
            input.addEventListener('input', () => {
                window.renameEditorMode(input.value);
                paintStates();
            });
            label.append(make('span', {}, 'State name'), input);
            const remove = make('button', { type: 'button', class: 'btn-sys btn-sys-red', 'data-nb-state-delete': '' }, 'DELETE STATE');
            remove.addEventListener('click', deleteState);
            panel.append(label, make('span', { class: 'nb-bar-hint' }, `?mode=${id}`), remove);
        }, () => recordChange(), byId('nb-state-edit'));
    }

    async function deleteState() {
        const doomed = shownState();
        // A name typed first is a step of its own.
        closeAny();
        await window.deleteEditorMode();
        // Undone, the step shows the state it took away.
        recordChange(doomed);
        paintStates();
    }

    nb.share({ paintStates, pickState, addState, openStatePanel });
})();
