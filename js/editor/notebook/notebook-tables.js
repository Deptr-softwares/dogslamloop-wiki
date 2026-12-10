/**
 * The notebook editor's Combo List and Tech List rows. A table's name is an entry's
 * heading (notebook-entries.js); each row is a cell of its own, which opens with
 * today's row fields right under it, inside the table, and is drawn again from the
 * data as it is typed. A part of the notebook (notebook.js), which loads first and
 * calls these.
 * @since v1.3
 * @touches window.currentEditorDescData's comboList and techList (written directly),
 *   renderComboTableBody and comboVisibleColumns (page_render.js), drawComboRowFields
 *   and newComboRowData (editor-tabs.js), window.notebookParts
 * @watch a row is found by its place in the saved list (the reader's data-row), and a
 *   table a reader sorted is drawn again in the saved order before a row opens, so
 *   the place shown is the place saved. A column only some rows fill shows on every
 *   table of the tab once one does, so a change to one draws the whole tab again.
 * @see docs/notebook-editor.md
 */
(function () {
    'use strict';

    const nb = window.notebookParts;
    const { data, make, tool, doneButton, hydrate, closeAny, recordChange } = nb;

    const HOST_ID = 'nb-row-editor';

    // The open row: { kind, table, index, tr, formRow, columns, original }.
    let rowOpen = null;

    const rowsOf = (kind, table) => {
        const entry = (kind.list() || [])[table];
        return entry && Array.isArray(entry[kind.rows.rowsField]) ? entry[kind.rows.rowsField] : [];
    };
    const ownRows = (kind, table) => {
        const entry = kind.own()[table];
        const field = kind.rows.rowsField;
        return Array.isArray(entry[field]) ? entry[field] : (entry[field] = []);
    };
    // The columns every table of a tab shows, as the reader works them out.
    const tableColumns = (list) => window.comboVisibleColumns(
        (data()[list.field] || []).flatMap(t => (t && t[list.rowsField]) || []));
    const columnKey = (columns) => columns.map(c => c.field).join('|');

    // Marks a table's rows as cells, and gives an empty table its Add.
    function markRows(kind, unit, table) {
        unit.querySelectorAll(':scope > .nb-add-row').forEach(row => row.remove());
        unit.querySelectorAll('tr.combo-row:not(.nb-open)').forEach(tr => {
            tr.setAttribute('tabindex', '0');
            tr.dataset.nbRows = kind.field;
            tr.dataset.nbTable = String(table);
        });
        if (rowsOf(kind, table).length) return;
        unit.appendChild(addRowButton(kind, table, null, '+ Add Row'));
    }

    function addRowButton(kind, table, after, label) {
        const row = make('div', { class: 'nb-add-row' });
        const attrs = { type: 'button', class: 'btn-sys btn-sys-green nb-add-btn', 'data-nb-add-row': kind.field, 'data-nb-table': String(table) };
        if (after !== null) attrs['data-nb-after'] = String(after);
        row.appendChild(make('button', attrs, label));
        return row;
    }

    const findRow = (kind, table, index) => {
        const unit = kind.units()[table];
        return unit ? unit.querySelector(`tr.combo-row[data-row="${Number(index)}"]`) : null;
    };

    function openRow(tr, focusTool = null) {
        const kind = nb.kindByField(tr.dataset.nbRows);
        const table = Number(tr.dataset.nbTable);
        const index = Number(tr.dataset.row);
        if (!kind || (rowOpen && rowOpen.tr === tr)) return;
        closeAny();
        // In the saved order, so the place it shows is the place it is saved.
        const unit = kind.units()[table];
        if (unit && unit.querySelector('.combo-th-sortable.is-sorted')) nb.redrawEntry(kind, table);
        const row = rowsOf(kind, table)[index];
        const shown = findRow(kind, table, index);
        if (!row || !shown) return;

        const columns = tableColumns(kind.rows);
        shown.classList.add('nb-open');
        shown.removeAttribute('tabindex');
        const tools = make('div', { class: 'nb-tools', role: 'toolbar', 'aria-label': 'This row' });
        tools.append(
            tool('up', '▲', 'Move up'),
            tool('down', '▼', 'Move down'),
            tool('delete', '✖', 'Delete this row'),
            doneButton());
        const host = make('div', { id: HOST_ID, class: 'combo-field-grid' });
        const fields = make('div', { class: 'nb-row-fields' });
        fields.append(tools, host, addRowButton(kind, table, index, '+ Add Row here'));
        const cell = make('td', { colspan: String(columns.length) });
        cell.appendChild(fields);
        const formRow = make('tr', { class: 'nb-row-form' });
        formRow.appendChild(cell);
        shown.after(formRow);
        // The table scrolls sideways inside its box; the fields keep to what shows, less
        // the table's own border, or they would widen a table that fits.
        const scroller = formRow.closest('.combo-table-scroll');
        const tableEl = formRow.closest('table');
        if (scroller && tableEl) {
            // The cell spans every column, so what the table has beyond the inside of it is
            // its edges: with collapsed borders, half on the table and half on the cell.
            const edges = tableEl.getBoundingClientRect().width - cell.clientWidth;
            fields.style.width = `${scroller.clientWidth - edges}px`;
        }

        rowOpen = { kind, table, index, tr: shown, formRow, columns, original: JSON.stringify(row) };
        const draw = () => window.drawComboRowFields(host, row, { onChange: rowChanged, onRedraw: draw });
        draw();

        const target = focusTool ? tools.querySelector(`[data-nb-tool="${focusTool}"]`) : host.querySelector('[data-combo-field]');
        if (target) target.focus({ preventScroll: true });
        formRow.scrollIntoView({ block: 'nearest' });
    }

    // The open row drawn again from its data, as it is typed.
    function rowChanged() {
        if (!rowOpen) return;
        const { kind, table, index, columns } = rowOpen;
        const scratch = document.createElement('tbody');
        window.renderComboTableBody(scratch, [rowsOf(kind, table)[index]], columns, null);
        const fresh = scratch.firstElementChild;
        fresh.dataset.row = String(index);
        fresh.dataset.nbRows = kind.field;
        fresh.dataset.nbTable = String(table);
        fresh.classList.add('nb-open');
        rowOpen.tr.replaceWith(fresh);
        rowOpen.tr = fresh;
        hydrate(fresh);
    }

    // Returns the row as shown once closed.
    function closeRow() {
        if (!rowOpen) return null;
        const { kind, table, index, tr, formRow, columns, original } = rowOpen;
        rowOpen = null;
        formRow.remove();
        tr.classList.remove('nb-open');
        tr.setAttribute('tabindex', '0');
        const row = rowsOf(kind, table)[index];
        if (!row || JSON.stringify(row) === original) return tr;
        if (columnKey(tableColumns(kind.rows)) !== columnKey(columns)) nb.drawEntryTab(kind);
        recordChange();
        return findRow(kind, table, index);
    }

    // The table drawn again, or its whole tab when the columns it shares changed, with
    // the row at `index` open.
    function redrawAndOpen(kind, table, index, columns, focusTool) {
        recordChange();
        if (columnKey(tableColumns(kind.rows)) !== columnKey(columns)) nb.drawEntryTab(kind);
        else nb.redrawEntry(kind, table);
        const shown = index === null ? null : findRow(kind, table, index);
        if (shown) openRow(shown, focusTool);
    }

    function moveRowBy(step) {
        const { kind, table, index, columns } = rowOpen;
        const rows = ownRows(kind, table);
        const to = index + step;
        if (to < 0 || to >= rows.length) return;
        rowOpen = null;
        [rows[index], rows[to]] = [rows[to], rows[index]];
        redrawAndOpen(kind, table, to, columns, step < 0 ? 'up' : 'down');
    }

    async function deleteRow() {
        const { kind, table, index, columns, formRow } = rowOpen;
        if (!(await window.confirmDelete('Delete this row?'))) return;
        if (!rowOpen || rowOpen.formRow !== formRow) return;
        rowOpen = null;
        ownRows(kind, table).splice(index, 1);
        redrawAndOpen(kind, table, null, columns);
    }

    // After the open row, or into an empty table, as the current editor adds it, and
    // opened.
    function addTableRow(btn) {
        const kind = nb.kindByField(btn.getAttribute('data-nb-add-row'));
        const table = Number(btn.getAttribute('data-nb-table'));
        if (!kind || !(kind.list() || [])[table]) return;
        const after = btn.hasAttribute('data-nb-after') ? Number(btn.getAttribute('data-nb-after')) : null;
        closeAny();
        const rows = ownRows(kind, table);
        const at = after === null ? rows.length : after + 1;
        rows.splice(at, 0, window.newComboRowData());
        redrawAndOpen(kind, table, at, tableColumns(kind.rows));
    }

    function onOpenRowClick(e) {
        const toolBtn = e.target.closest('[data-nb-tool]');
        if (!toolBtn || !rowOpen.formRow.querySelector('.nb-tools').contains(toolBtn)) return;
        const name = toolBtn.getAttribute('data-nb-tool');
        if (name === 'done') closeRow();
        else if (name === 'up') moveRowBy(-1);
        else if (name === 'down') moveRowBy(1);
        else if (name === 'delete') deleteRow();
    }

    // A click on a column a reader sorts by: the reader draws the table's rows again,
    // so what is open closes first (caught on the way down, before the reader's own
    // listener), and the rows are marked again after.
    function beforeSort(e) {
        const th = e.target.closest && e.target.closest('.combo-th-sortable');
        if (th && th.closest('[data-nb-unit]')) closeAny();
    }

    function afterSort(th) {
        const unit = th.closest('[data-nb-unit]');
        const kind = unit && nb.kindByField(unit.dataset.nbUnit);
        if (kind && kind.rows) markRows(kind, unit, Number(unit.dataset.nbIndex));
    }

    // Escape in the open row's fields closes it and puts the focus on the row. Returns
    // whether it did.
    function escapeRow(target) {
        if (!rowOpen || !(rowOpen.formRow.contains(target) || rowOpen.tr.contains(target))) return false;
        const shown = closeRow();
        if (shown) shown.focus();
        return true;
    }

    nb.share({
        markRows, tableColumns, openRow, closeRow, addTableRow, onOpenRowClick, escapeRow, beforeSort, afterSort,
        // What the open row covers: the row itself and its fields under it.
        inOpenRow: (target) => !!rowOpen && (rowOpen.tr.contains(target) || rowOpen.formRow.contains(target)),
        rowIsOpen: () => !!rowOpen,
    });
})();
