/**
 * The notebook editor's boxes, opened on themselves: the page's own drawing of the
 * Block, with a field in place of each piece of its text, in that text's look. A
 * route's steps are typed over one by one (routeFields), for the Combo and its
 * notation styles. The box's type and alignment sit with its tools, and its author
 * credit and notation styles in a row at its foot. A part of the notebook
 * (notebook.js), which loads first and opens a box with it.
 * @since v1.3
 * @touches the Block it is handed (desc_data, written in place), BLOCK_TYPES,
 *   blockOfferedHere and blockTypeLabel, uiIcon (site_lookups.js),
 *   applyComboNotationInput and applyComboNotationClick (editor-combo-card.js),
 *   confirmDelete, window.notebookParts and its fitWidth
 * @watch a field typed in writes the Block in place and draws nothing again, so it
 *   keeps the focus; a change the drawing must show (alignment, a style added or
 *   taken out) draws the box again (hooks.redraw) and names the control to focus.
 *   It writes what today's form writes (block-forms.js): a route's steps trimmed,
 *   with empty ones left out.
 * @see docs/notebook-editor.md
 */
(function () {
    'use strict';

    const nb = window.notebookParts;
    const { make } = nb;

    // How the page lines a route up for each alignment (the Combo's renderer).
    const JUSTIFY = { left: 'flex-start', center: 'center', right: 'flex-end' };
    // The boxes opened on themselves: how each is dressed, the alignment its form
    // starts from, if it has one, and the field a box opens on when no text was clicked.
    const BOXES = {
        combo: { dress: dressCombo, align: 'left', first: '.combo-block > .combo-container > .nb-step' },
    };

    const isBox = (block) => !!block && Object.prototype.hasOwnProperty.call(BOXES, block.type);
    const button = (cls, text, label) => make('button', { type: 'button', class: `btn-sys ${cls}`, 'aria-label': label, 'data-tip': label }, text);

    /**
     * The open box's type dropdown, and its alignment if its form has one, for the
     * row of tools on its top edge.
     * @since v1.3
     */
    function boxTools(block) {
        const pick = make('select', { class: 'editor-select nb-type-pick', 'aria-label': 'Block type' });
        // A Block somehow off its page still names its own type, as in the Block editor.
        Object.keys(window.BLOCK_TYPES).filter(t => window.blockOfferedHere(t) || t === block.type).forEach(t => {
            pick.appendChild(make('option', { value: t }, window.blockTypeLabel(t)));
        });
        pick.value = block.type;
        const parts = [pick];
        const start = BOXES[block.type].align;
        if (start) {
            const group = make('div', { class: 'align-group nb-align', role: 'group', 'aria-label': 'Alignment' });
            [['left', 'Align/Float Left'], ['center', 'Align/Float Center'], ['right', 'Align/Float Right']].forEach(([value, label]) => {
                const b = make('button', { type: 'button', class: 'align-btn', 'data-nb-align': value, 'aria-label': label, 'data-tip': label,
                    'aria-pressed': (block.align || start) === value ? 'true' : 'false' });
                b.classList.toggle('active', (block.align || start) === value);
                b.append(window.uiIcon(`align-${value}`) || '');
                group.appendChild(b);
            });
            parts.push(group);
        }
        return parts;
    }

    /**
     * Puts the fields into the open box's drawing, and its foot row before its Add.
     * @param {Element} cell the open cell, holding the box as the page drew it
     * @param {Object} block the box, changed in place
     * @param {{redraw: Function, focus?: string}} hooks redraw(focus): the box
     *   changed, draw it again and focus that control; focus: the control to focus
     *   once dressed (boxFieldFor)
     * @since v1.3
     */
    function dressBox(cell, block, hooks) {
        cell.querySelectorAll('[data-nb-align]').forEach(b => b.addEventListener('click', () => {
            block.align = b.dataset.nbAlign;
            hooks.redraw(`[data-nb-align="${b.dataset.nbAlign}"]`);
        }));
        const foot = make('div', { class: 'nb-box-foot' });
        BOXES[block.type].dress(cell, block, hooks, foot);
        foot.append(authorField(block));
        cell.querySelector(':scope > .nb-add-row').before(foot);
        // Measured once in the page, where they have their font.
        cell.querySelectorAll('.nb-step, .nb-box-field').forEach(nb.fitWidth);

        const el = cell.querySelector(hooks.focus || BOXES[block.type].first);
        if (!el) return;
        el.focus({ preventScroll: true });
        if (el.setSelectionRange && typeof el.value === 'string') el.setSelectionRange(el.value.length, el.value.length);
    }

    /**
     * The field to open a box on, for the text a click on its drawing landed on, read
     * before the fields go in: a step of the route by its place, the damage or the
     * note. Null for the box's first field.
     * @returns {string|null} a selector for the field in the dressed box
     * @since v1.3
     */
    function boxFieldFor(cell, e) {
        const t = e && e.target && e.target.closest ? e.target : null;
        if (!t || !cell.contains(t)) return null;
        const node = t.closest('.combo-block > .combo-container .combo-node');
        if (node) {
            const steps = Array.from(node.closest('.combo-container').querySelectorAll('.combo-node')).filter(n => n.checkVisibility());
            return `.combo-block > .combo-container > .nb-step[data-nb-step="${Math.max(0, steps.indexOf(node))}"]`;
        }
        if (t.closest('.combo-damage')) return '.combo-block .combo-damage';
        if (t.closest('.combo-note')) return '.combo-block .combo-note';
        return null;
    }

    // --- The route ---

    /**
     * A route's steps as fields in the chips' place, written into `item.sequence` as
     * they are typed. Enter adds a step after this one, Backspace in an empty one
     * takes it out, a pasted list of lines is a step a line, and + at the end adds
     * one. The row loses the reader's switch between notation styles while open.
     * @returns {Element} the + button, after which the caller puts what follows the route
     * @since v1.3
     */
    function routeFields(row, item, name) {
        row.replaceChildren();
        ['role', 'tabindex', 'data-tip', 'aria-label', 'data-notation-active'].forEach(a => row.removeAttribute(a));
        row.classList.remove('combo-has-notations');
        const fields = () => Array.from(row.querySelectorAll(':scope > .nb-step'));
        const write = () => {
            fields().forEach((f, i) => { f.dataset.nbStep = String(i); });
            item.sequence = fields().map(f => f.value.trim()).filter(Boolean);
        };
        const sep = () => make('span', { class: 'combo-sep', 'aria-hidden': 'true' }, '>');
        const after = (f, value) => {
            const next = field(value);
            f.after(sep(), next);
            nb.fitWidth(next);
            return next;
        };
        function field(value) {
            const f = make('input', { type: 'text', class: 'combo-node nb-step', 'aria-label': `${name}, a step`, placeholder: 'Step' });
            f.value = value;
            f.addEventListener('input', () => {
                nb.fitWidth(f);
                write();
            });
            f.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' && !e.isComposing) {
                    e.preventDefault();
                    after(f, '').focus();
                    write();
                } else if (e.key === 'Backspace' && f.value === '' && fields().length > 1) {
                    e.preventDefault();
                    const all = fields();
                    const back = all[all.indexOf(f) - 1] || all[1];
                    (f.previousElementSibling && f.previousElementSibling.matches('.combo-sep') ? f.previousElementSibling : f.nextElementSibling).remove();
                    f.remove();
                    back.focus();
                    back.setSelectionRange(back.value.length, back.value.length);
                    write();
                }
            });
            f.addEventListener('paste', (e) => {
                const text = e.clipboardData ? e.clipboardData.getData('text') : '';
                if (!/[\r\n]/.test(text)) return;
                e.preventDefault();
                const lines = text.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
                if (!lines.length) return;
                f.setRangeText(lines[0], f.selectionStart, f.selectionEnd, 'end');
                nb.fitWidth(f);
                let at = f;
                lines.slice(1).forEach(line => { at = after(at, line); });
                at.focus();
                write();
            });
            return f;
        }
        const steps = Array.isArray(item.sequence) && item.sequence.length ? item.sequence : [''];
        steps.forEach((step, i) => {
            if (i) row.append(sep());
            row.append(field(String(step === null || step === undefined ? '' : step)));
        });
        fields().forEach((f, i) => { f.dataset.nbStep = String(i); });
        const add = button('btn-sys-green nb-step-add', '+', 'Add a step');
        add.addEventListener('click', () => {
            const last = fields().pop();
            (last.value ? after(last, '') : last).focus();
            write();
        });
        row.append(add);
        return add;
    }

    // A field in a line of the drawing, as wide as what it holds.
    function lineField(cls, value, label, placeholder, onInput) {
        const f = make('input', { type: 'text', class: `nb-box-field ${cls}`, 'aria-label': label, placeholder });
        f.value = value || '';
        f.addEventListener('input', () => {
            nb.fitWidth(f);
            onInput(f.value);
        });
        return f;
    }

    // --- The foot row ---

    function authorField(block) {
        const input = make('input', { type: 'text', class: 'editor-input nb-box-author', 'aria-label': 'Author Credit', placeholder: 'Author Credit (Optional)' });
        input.value = block.author || '';
        input.addEventListener('input', () => { block.author = input.value; });
        return input;
    }

    // The notation styles of `item`, each its name and its route typed over, with a
    // "-", and + Notation style after them; the list only when there are some. Their
    // rules are the Block editor's (editor-combo-card.js).
    function notationStyles(item, hooks) {
        const styles = Array.isArray(item.notations) ? item.notations : [];
        const wrap = make('div', { class: 'nstyle-editor nb-box-styles' });
        wrap.append(make('div', { class: 'nstyle-editor-label' }, 'Notation styles'));
        styles.forEach((style, i) => {
            const row = make('div', { class: 'nstyle-row', 'data-nstyle-row': String(i) });
            const head = make('div', { class: 'nstyle-row-head' });
            const name = make('input', { type: 'text', class: 'editor-input', 'data-nstyle-label': String(i), 'aria-label': 'Style name', placeholder: 'Style name (e.g. Keyboard)' });
            name.value = style.label || '';
            name.addEventListener('input', () => window.applyComboNotationInput(item, name));
            const del = button('btn-sys-red', '-', 'Remove this notation style');
            del.setAttribute('data-nstyle-remove', String(i));
            del.addEventListener('click', async () => {
                if (!(await window.confirmDelete('Delete this notation style?'))) return;
                window.applyComboNotationClick(item, del);
                const left = Array.isArray(item.notations) ? item.notations.length : 0;
                hooks.redraw(left > i ? `[data-nstyle-remove="${i}"]` : '[data-nstyle-add]');
            });
            head.append(name, del);
            const route = make('div', { class: 'combo-container nb-style-route' });
            row.append(head, route);
            routeFields(route, style, style.label || `Style ${i + 1}`);
            wrap.appendChild(row);
        });
        const add = button('btn-sys-green', '+ Notation style', 'Add a notation style');
        add.setAttribute('data-nstyle-add', '1');
        add.addEventListener('click', () => {
            const at = window.applyComboNotationClick(item, add);
            hooks.redraw(`[data-nstyle-label="${at}"]`);
        });
        return styles.length ? [wrap, add] : [add];
    }

    // --- The Combo ---

    // The route, its damage and its note, where the page draws them, drawn here when
    // the page drew none.
    function dressCombo(cell, block, hooks, foot) {
        let drawn = cell.querySelector(':scope > .combo-block');
        if (!drawn) {
            drawn = make('div', { class: 'combo-block' });
            cell.querySelector(':scope > .nb-tools').after(drawn);
        }
        const justify = JUSTIFY[block.align] || JUSTIFY.left;
        let route = drawn.querySelector(':scope > .combo-container');
        if (!route) {
            route = make('div', { class: 'combo-container' });
            drawn.prepend(route);
        }
        route.style.justifyContent = justify;
        routeFields(route, block, 'Route');
        route.append(lineField('combo-damage', block.damage, 'Damage', 'Damage', (v) => { block.damage = v; }));

        let note = drawn.querySelector(':scope > .combo-note-row');
        if (!note) {
            note = make('div', { class: 'combo-note-row' });
            drawn.append(note);
        }
        note.style.justifyContent = justify;
        note.replaceChildren(lineField('combo-note', block.note, 'Condition or note', 'Condition or note', (v) => { block.note = v; }));
        foot.append(...notationStyles(block, hooks));
    }

    nb.share({ isBox, boxTools, dressBox, boxFieldFor, routeFields });
})();
