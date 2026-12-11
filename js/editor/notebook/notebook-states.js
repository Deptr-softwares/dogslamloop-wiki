/**
 * The notebook editor's character states: a dropdown in its bar beside the tab
 * dropdown, listing the states and then + New state, Rename this state and Delete
 * this state. Picking a state draws the page for it; renaming opens the state's name
 * under the bar. The current editor's own functions do the work (editor-modes.js),
 * and the notebook draws the result. A part of the notebook (notebook.js), which
 * loads first and calls these.
 * @since v1.3
 * @touches frame_data.modes and modeData, desc_data.modeData (through
 *   setEditorMode, askAndAddEditorMode, renameEditorMode and deleteEditorMode),
 *   window.editorActiveMode, window.notebookParts
 * @watch opening a state makes its empty buckets in the data (editor-modes.js), which
 *   is no step of Undo: keepSwitch takes them into the step on screen
 * @see docs/notebook-editor.md
 */
(function () {
    'use strict';

    const nb = window.notebookParts;
    const { byId, make, isCharacter, closeAny, recordChange, keepSwitch, openBarPanel, shownState } = nb;

    // No state id starts with "+": the editor makes them from a word (editor-modes.js).
    const NEW = '+new';
    const RENAME = '+rename';
    const DELETE = '+delete';

    // The declared states, or the base kit alone on a character with none.
    function states() {
        const declared = window.getCharacterModes(window.editorMasterFrameData || {});
        return declared.length ? declared : [{ id: window.BASE_MODE_ID, label: 'Base Kit' }];
    }

    function fill(select) {
        const options = states().map(s => make('option', { value: s.id }, s.label));
        options.push(make('option', { value: NEW }, '+ New state'));
        if (!window.isBaseMode(shownState())) {
            options.push(make('option', { value: RENAME }, 'Rename this state'), make('option', { value: DELETE }, 'Delete this state'));
        }
        select.replaceChildren(...options);
        select.value = shownState();
    }

    // The dropdown, for the bar to place; none on a page that is not a character's.
    function statePicker() {
        if (!isCharacter()) return [];
        const select = make('select', { id: 'nb-state', class: 'editor-select nb-state', 'aria-label': 'Character state' });
        fill(select);
        select.addEventListener('change', () => pick(select.value));
        return [select];
    }

    function paintStates() {
        const select = byId('nb-state');
        if (select) fill(select);
    }

    const trigger = () => {
        const select = byId('nb-state');
        return select && select.nextElementSibling ? select.nextElementSibling.querySelector('.manga-select-trigger') : null;
    };

    async function pick(value) {
        // The dropdown shows the state on screen while an action runs.
        paintStates();
        closeAny();
        if (value === NEW) {
            await window.askAndAddEditorMode();
            recordChange();
        } else if (value === RENAME) {
            openName();
            return;
        } else if (value === DELETE) {
            const doomed = shownState();
            await window.deleteEditorMode();
            // Undone, the step shows the state it took away.
            recordChange(doomed);
        } else if (value !== shownState()) {
            await window.setEditorMode(value);
            keepSwitch();
        }
        paintStates();
    }

    // The state's name under the bar, as today's State name field: each keystroke
    // renames it, and closing is one step of Undo.
    function openName() {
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
            panel.append(label, make('span', { class: 'nb-bar-hint' }, `?mode=${id}`));
        }, () => recordChange(), trigger());
    }

    nb.share({ statePicker, paintStates });
})();
