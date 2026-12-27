/**
 * The notebook editor's tabs of a system page (a tool or gallery page has none): a ✎
 * after the tab buttons opens the shown tab's name, its place among the tabs, its
 * delete and + Add Tab in a row under the bar, and a page with no tabs gets + Add Tab
 * where its tabs would be. Its sections are entries (notebook-entries.js). A part of
 * the notebook (notebook.js), which loads first and calls these.
 * @since v1.3
 * @touches desc_data.tabs (written directly), newSystemTab and renameSystemTab
 *   (editor-system.js), confirmDelete, window.notebookParts
 * @watch a tab's id is its box's id on the page and in every section's, so a name
 *   that changes it (renameSystemTab: only a tab not in the cloud) draws the page
 *   again, once, when the name closes
 * @see docs/notebook-editor.md
 */
(function () {
    'use strict';

    const nb = window.notebookParts;
    const { byId, make, tool, isSystem, data, closeAny, recordChange, openBarPanel, shownTab, tabsChanged } = nb;

    const tabs = () => data().tabs || [];
    const shownIndex = () => tabs().findIndex(t => t.tabId === shownTab());

    // The ✎ (the site's pencil), made once, for the tab buttons to end with
    // (notebook-nav.js).
    function tabEditButton() {
        const made = byId('nb-tab-edit');
        if (made) return made;
        const button = make('button', {
            type: 'button', id: 'nb-tab-edit', class: 'btn-sys btn-sys-regular nb-nav-edit', 'data-nb-tab-edit': '',
            'aria-label': 'This tab', 'data-tip': 'Rename, move or delete this tab, or add one',
        });
        button.appendChild(window.uiIcon('edit'));
        return button;
    }

    // The shown tab's row under the bar. Typing renames its button at once; closing
    // makes the name one step of Undo.
    function openTabPanel(fresh = false) {
        const tab = tabs()[shownIndex()];
        if (!tab) return;
        let renamed = false;
        openBarPanel('This tab', (panel) => {
            const label = make('label', { class: 'block-field-label-sm nb-bar-field' });
            const input = make('input', { type: 'text', class: 'editor-input', 'data-nb-field': 'tab-name' });
            input.value = tab.tabLabel || '';
            input.addEventListener('input', () => {
                tab.tabLabel = input.value;
                renamed = true;
                nb.paintTabs();
            });
            label.append(make('span', {}, 'Tab Name (Navigation)'), input);
            const left = tool('left', '◀', 'Move this tab left');
            const right = tool('right', '▶', 'Move this tab right');
            const at = tabs().indexOf(tab);
            left.disabled = at <= 0;
            right.disabled = at >= tabs().length - 1;
            left.addEventListener('click', () => moveTab(tab, -1));
            right.addEventListener('click', () => moveTab(tab, 1));
            const remove = tool('delete', '✖', 'Delete this tab');
            remove.addEventListener('click', () => deleteTab(tab));
            const add = make('button', { type: 'button', class: 'btn-sys btn-sys-green nb-add-btn', 'data-nb-add-tab': '' }, '+ Add Tab');
            add.addEventListener('click', () => addTab());
            panel.append(label, left, right, remove, add);
        }, () => closeName(tab, renamed), byId('nb-tab-edit'));
        // A new tab's name is typed over.
        if (fresh) {
            const input = document.querySelector('.nb-bar-panel [data-nb-field="tab-name"]');
            if (input) input.select();
        }
    }

    function closeName(tab, renamed) {
        if (!renamed || !tabs().includes(tab)) return;
        const id = tab.tabId;
        window.renameSystemTab(tab, tab.tabLabel);
        recordChange();
        if (tab.tabId !== id) tabsChanged(tab.tabId);
    }

    // Moved, the tabs' places in every section's key change: the page is drawn again,
    // and the row stays open with the focus on the button pressed.
    async function moveTab(tab, by) {
        const list = tabs();
        const from = list.indexOf(tab);
        const to = from + by;
        if (from < 0 || to < 0 || to >= list.length) return;
        [list[from], list[to]] = [list[to], list[from]];
        recordChange();
        await tabsChanged(tab.tabId);
        const left = document.querySelector('.nb-bar-panel [data-nb-tool="left"]');
        const right = document.querySelector('.nb-bar-panel [data-nb-tool="right"]');
        if (left) left.disabled = to <= 0;
        if (right) right.disabled = to >= list.length - 1;
        const pressed = by < 0 ? left : right;
        if (pressed && !pressed.disabled) pressed.focus();
        else if (pressed) byId('nb-tab-edit').focus();
    }

    // Today's question. The tab after it is shown, or the one before if it was last.
    async function deleteTab(tab) {
        if (!(await window.confirmDelete('Delete this ENTIRE tab and all its sections?'))) return;
        const list = tabs();
        const at = list.indexOf(tab);
        if (at < 0) return;
        // A name typed first is a step of its own.
        closeAny();
        list.splice(at, 1);
        recordChange();
        await tabsChanged((list[at] || list[at - 1] || {}).tabId);
        const back = byId('nb-tab-edit');
        if (back) back.focus();
    }

    // After the shown tab, with today's new tab in it, shown and its name open.
    async function addTab() {
        closeAny();
        const d = data();
        if (!Array.isArray(d.tabs)) d.tabs = [];
        const tab = window.newSystemTab();
        d.tabs.splice(shownIndex() + 1, 0, tab);
        recordChange();
        await tabsChanged(tab.tabId);
        openTabPanel(true);
    }

    // A page with no tabs draws none, so + Add Tab goes where they would be.
    function markNoTabs() {
        document.querySelectorAll('.live-preview-pane .nb-add-tab-row').forEach(row => row.remove());
        if (!isSystem() || tabs().length) return;
        const row = make('div', { class: 'nb-add-row nb-add-tab-row' });
        row.appendChild(make('button', { type: 'button', class: 'btn-sys btn-sys-green nb-add-btn', 'data-nb-add-tab': '' }, '+ Add Tab'));
        const page = byId('standard-preview-container');
        if (page) page.prepend(row);
    }

    nb.share({ tabEditButton, openTabPanel, addTab, markNoTabs });
})();
