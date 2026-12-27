/**
 * The notebook editor's boxes, the Combo, the Combo Card, the Section Box and the
 * Accordion, opened on themselves: the page's own drawing of the Block, with a field
 * in place of each piece of its text, in that text's look. A route's steps are typed
 * over one by one (routeFields), for a Combo, a card and their notation styles, and
 * a tabbed box's sections are named in its tabs (dressTabs). The box's type and
 * alignment sit with its tools, and its author credit in a row at its foot. The
 * Blocks inside a box stay cells of their own (notebook.js). A part of the notebook,
 * which loads first and opens a box with it.
 * @since v1.3
 * @touches the Block it is handed (desc_data, written in place), BLOCK_TYPES,
 *   blockOfferedHere and blockTypeLabel, uiIcon (site_lookups.js),
 *   COMBO_DIFFICULTIES and stripStyleShortcodes, applyComboNotationInput,
 *   applyComboNotationClick, seedCardSections and setEditorCardSection
 *   (editor-combo-card.js), openMediaLibraryPicker, autoSizeEditorTextarea,
 *   confirmDelete, window.notebookParts and its oneLine, fitWidth and popUp
 * @watch a field typed in writes the Block in place and draws nothing again, so it
 *   keeps the focus; a change the drawing must show (alignment, a section or a style
 *   added or taken out, Multiple Sections) draws the box again (hooks.redraw) and
 *   names the control to focus. It writes what today's forms write (block-forms.js):
 *   a route's steps trimmed, with empty ones left out. A card in sections writes each
 *   section's text into that section, and its author credit into the card.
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
        combo: { dress: dressCombo, align: 'left', first: (cell) => cell.querySelector('.combo-block > .combo-container > .nb-step') },
        // A card in sections opens on the section it shows.
        theorybox: { dress: dressCard, first: (cell) => cell.querySelector('.sbox-panel.is-active .nb-card-title') || cell.querySelector('.nb-card-title') },
        sectionedbox: { dress: dressSectionBox, align: 'left', first: (cell) => cell.querySelector('.nb-sbox-title') },
        accordion: { dress: dressAccordion, align: 'center', first: (cell) => cell.querySelector('.nb-accordion-title') },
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
        // Measured once in the page, where they have their font: a field in a line as
        // wide as its text, one that wraps as tall.
        cell.querySelectorAll('.nb-step, input.nb-box-field').forEach(nb.fitWidth);
        cell.querySelectorAll('textarea.nb-box-field').forEach(window.autoSizeEditorTextarea);

        const el = hooks.focus ? cell.querySelector(hooks.focus) : BOXES[block.type].first(cell);
        if (!el) return;
        el.focus({ preventScroll: true });
        if (el.matches('textarea, input[type="text"]')) el.setSelectionRange(el.value.length, el.value.length);
    }

    // The route a box draws, the Combo's or a card's, from inside its drawing.
    const ROUTE = '.combo-block > .combo-container, .theorybox > .theorybox-route';
    // Each piece of a box's text, and the field the dressed box puts in its place. A
    // box's title is the field it opens on anyway.
    const TEXT_FIELDS = [
        ['.combo-note', '.combo-note'],
        ['.theorybox-oneliner', '.nb-card-oneliner'],
        ['.theorybox-practicality', '.nb-card-practicality'],
    ];

    /**
     * The field to open a box on, for the text a click on its drawing landed on, read
     * before the fields go in: a step of the route by its place, the damage, the note,
     * a card's one-liner or practicality, on the section of a card the click was in.
     * Null for the box's first field.
     * @returns {string|null} a selector for the field in the dressed box
     * @since v1.3
     */
    function boxFieldFor(cell, e) {
        const t = e && e.target && e.target.closest ? e.target : null;
        if (!t || !cell.contains(t)) return null;
        const panel = t.closest('.theorybox-sections > [data-sbox-panel]');
        const scope = panel ? `[data-sbox-panel="${panel.dataset.sboxPanel}"] ` : '';
        const route = t.closest(ROUTE);
        if (route) {
            const where = `${scope}${route.matches('.theorybox-route') ? '.theorybox-route' : '.combo-block > .combo-container'}`;
            const node = t.closest('.combo-node');
            if (!node) return t.closest('.combo-damage') ? `${where} > .combo-damage` : null;
            const steps = Array.from(route.querySelectorAll('.combo-node')).filter(n => n.checkVisibility());
            return `${where} > .nb-step[data-nb-step="${Math.max(0, steps.indexOf(node))}"]`;
        }
        const text = TEXT_FIELDS.find(([drawn]) => t.closest(drawn));
        return text ? `${scope}${text[1]}` : null;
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
        add.setAttribute('data-tip', `Add a step. ${window.COMBO_PLAIN_HINT}`);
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
    // rules are the Block editor's (editor-combo-card.js). `scope` leads the selectors
    // that name a control to focus, for a card whose every section has its own.
    function notationStyles(item, hooks, scope = '') {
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
                hooks.redraw(left > i ? `${scope}[data-nstyle-remove="${i}"]` : `${scope}[data-nstyle-add]`);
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
            hooks.redraw(`${scope}[data-nstyle-label="${at}"]`);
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

    // --- Sections ---

    /**
     * A box's tab row with a field in each tab for its name, written as typed, and
     * after the tabs "-" for the section shown and +, which draw the box again. A tab
     * keeps the page's attributes, so a click on it shows its section as on the page,
     * and so does the focus in its field.
     * @param {Element} tabbed the box's .sbox-tabbed element
     * @param {{name: Function, placeholder: Function, setName: Function, add: Function,
     *   remove: Function, keep: number, question: string}} tabs name(i), placeholder(i),
     *   setName(i, value); add() adds a section and returns its place; remove(i); keep,
     *   the sections "-" leaves; question, what "-" asks first
     * @since v1.3
     */
    function dressTabs(tabbed, tabs, hooks) {
        let row = tabbed.querySelector(':scope > .sbox-tabs');
        // A box with no section yet draws no tabs: its + goes where they would be.
        if (!row) {
            row = make('div', { class: 'sub-tabs sbox-tabs' });
            tabbed.append(row);
        }
        const show = (at) => {
            row.querySelectorAll(':scope > [data-sbox-tab]').forEach(t => t.classList.toggle('is-active', t.dataset.sboxTab === String(at)));
            tabbed.querySelectorAll(':scope > [data-sbox-panel]').forEach(p => p.classList.toggle('is-active', p.dataset.sboxPanel === String(at)));
        };
        const shown = () => {
            const tab = row.querySelector(':scope > [data-sbox-tab].is-active');
            return tab ? Number(tab.dataset.sboxTab) : 0;
        };
        Array.from(row.querySelectorAll(':scope > [data-sbox-tab]')).forEach((drawn, i) => {
            const tab = make('span', { class: drawn.className, 'data-sbox-tab': String(i) });
            const field = make('input', { type: 'text', class: 'nb-box-field nb-tab-field', 'data-nb-tab': String(i), 'aria-label': `Section ${i + 1}'s name`, placeholder: tabs.placeholder(i) });
            field.value = tabs.name(i);
            field.addEventListener('input', () => {
                nb.fitWidth(field);
                tabs.setName(i, field.value);
            });
            field.addEventListener('focus', () => show(i));
            tab.append(field);
            drawn.replaceWith(tab);
        });
        const count = row.querySelectorAll(':scope > [data-sbox-tab]').length;
        if (count > tabs.keep) {
            const del = button('btn-sys-red nb-tab-del', '-', 'Remove the section shown');
            del.addEventListener('click', async () => {
                const at = shown();
                if (!(await window.confirmDelete(tabs.question))) return;
                tabs.remove(at);
                hooks.redraw(count - 1 ? `[data-nb-tab="${Math.max(0, at - 1)}"]` : '.nb-tab-add');
            });
            row.append(del);
        }
        const add = button('btn-sys-green nb-tab-add', '+', 'Add a section');
        add.addEventListener('click', () => hooks.redraw(`[data-nb-tab="${tabs.add()}"]`));
        row.append(add);
        return shown;
    }

    // A field that wraps and grows, for text that holds one line.
    function textField(cls, value, label, placeholder, onInput) {
        const f = make('textarea', { class: `nb-box-field ${cls}`, rows: '1', 'aria-label': label, placeholder });
        f.value = value || '';
        nb.oneLine(f, () => {
            window.autoSizeEditorTextarea(f);
            onInput(f.value);
        });
        return f;
    }

    // --- The Combo Card ---

    // The card, or each of its sections, and at its foot the Multiple Sections switch.
    function dressCard(cell, block, hooks, foot) {
        const tabbed = cell.querySelector(':scope > .theorybox-sections');
        let shown = () => -1;
        if (tabbed) {
            const sections = block.sections;
            shown = dressTabs(tabbed, {
                name: (i) => sections[i].label || '',
                // The page's own name for a tab with none (page_render.js).
                placeholder: (i) => window.stripStyleShortcodes(sections[i].title || '').trim() || `Section ${i + 1}`,
                setName: (i, value) => { sections[i].label = value; },
                add: () => sections.push({ label: `Section ${sections.length + 1}`, title: '', sequence: [], content: [] }) - 1,
                remove: (i) => sections.splice(i, 1),
                keep: 1,
                question: 'Delete this section of the card and everything in it?',
            }, hooks);
            tabbed.querySelectorAll(':scope > [data-sbox-panel]').forEach((panel, i) => {
                const card = panel.querySelector(':scope > .theorybox');
                if (card && sections[i]) dressCardText(card, sections[i], hooks, `[data-sbox-panel="${i}"] `);
            });
        } else {
            dressCardText(cell.querySelector(':scope > .theorybox'), block, hooks, '');
        }

        // As today's switch: on, the card's fields seed its first section; off, the
        // section shown goes back up to the card.
        const label = make('label', { class: 'nb-box-switch' });
        const multi = make('input', { type: 'checkbox', class: 'nb-card-multi' });
        multi.checked = !!block.multiSections;
        multi.addEventListener('change', () => {
            if (!multi.checked) window.setEditorCardSection(block, Math.max(0, shown()));
            block.multiSections = multi.checked;
            window.seedCardSections(block, multi.checked);
            hooks.redraw('.nb-card-multi');
        });
        label.append(multi, 'Multiple Sections');
        foot.append(label);
    }

    // One card's text, the card's own or a section's (`item`): its name, difficulty,
    // practicality and video in its head, its one-liner, its route and damage, its
    // notation styles, and a place for its write-up when it has none.
    function dressCardText(card, item, hooks, scope) {
        if (!card) return;
        const head = card.querySelector(':scope > .theorybox-head');
        const title = head.querySelector(':scope > .theorybox-title');
        title.classList.remove('is-untitled');
        title.replaceChildren(textField('nb-card-title', item.title, 'Combo name', 'Combo name', (v) => { item.title = v; }));

        const pick = make('select', { class: 'editor-select nb-card-difficulty', 'aria-label': 'Difficulty' });
        ['', ...(window.COMBO_DIFFICULTIES || [])].forEach(d => pick.appendChild(make('option', { value: d }, d || '- none -')));
        pick.value = item.difficulty || '';
        pick.addEventListener('change', () => { item.difficulty = pick.value; });
        const chip = head.querySelector(':scope > .theorybox-difficulty');
        if (chip) chip.replaceWith(pick);
        else title.after(pick);

        let practicality = head.querySelector(':scope > .theorybox-practicality');
        if (!practicality) {
            practicality = make('span', { class: 'theorybox-practicality' });
            pick.after(practicality);
        }
        practicality.replaceChildren('Practicality: ',
            lineField('nb-card-practicality', item.practicality, 'Practicality', 'anything', (v) => { item.practicality = v; }));
        head.querySelectorAll(':scope > .wiki-video-btn').forEach(b => b.remove());
        head.append(cardVideo(item));

        let oneLiner = card.querySelector(':scope > .theorybox-oneliner');
        if (!oneLiner) {
            oneLiner = make('p', { class: 'theorybox-oneliner' });
            head.after(oneLiner);
        }
        oneLiner.replaceChildren(textField('nb-card-oneliner', item.oneliner, 'One line', 'One line: what this combo is for', (v) => { item.oneliner = v; }));

        let route = card.querySelector(':scope > .theorybox-route');
        if (!route) {
            route = make('div', { class: 'combo-container theorybox-route' });
            oneLiner.after(route);
        }
        routeFields(route, item, 'Route');
        route.append(lineField('combo-damage', item.damage, 'Damage', 'Damage', (v) => { item.damage = v; }));
        const styles = make('div', { class: 'nb-card-styles' });
        styles.append(...notationStyles(item, hooks, scope));
        route.after(styles);
        // Its write-up's Add goes here when it has no Block yet.
        if (!card.querySelector(':scope > .theorybox-body')) card.append(make('div', { class: 'theorybox-body' }));
    }

    // The card's clip: a button where the page draws Watch, opening its address and
    // the Media Library.
    function cardVideo(item) {
        const wrap = make('span', { class: 'nb-card-video' });
        const open = button('btn-sys-blue nb-card-video-open', item.video ? 'Video' : '+ Video', 'Video: its address');
        const panel = make('div', { class: 'nb-card-video-panel', role: 'group', 'aria-label': 'Video' });
        const address = make('input', { type: 'text', class: 'editor-input nb-card-video-address', 'aria-label': 'Video address', placeholder: 'Video URL (optional)' });
        address.value = item.video || '';
        address.addEventListener('input', () => { item.video = address.value; });
        const pick = button('btn-sys-blue nb-card-video-pick', 'Pick from Media Library', 'Pick from the Media Library');
        pick.addEventListener('click', () => window.openMediaLibraryPicker((url) => {
            address.value = url;
            item.video = url;
        }));
        panel.append(address, pick);
        wrap.append(open, panel);
        const show = nb.popUp(wrap, open, panel);
        open.addEventListener('click', () => {
            show(panel.hidden);
            if (!panel.hidden) address.focus();
        });
        return wrap;
    }

    // --- The Section Box and the Accordion ---

    // Its title, a place for its introduction while it has none, and its sections'
    // names in its tabs.
    function dressSectionBox(cell, block, hooks) {
        const box = cell.querySelector(':scope > .sbox');
        if (!box) return;
        const sections = () => (Array.isArray(block.sections) ? block.sections : (block.sections = []));
        const title = box.querySelector(':scope > .sbox-title');
        title.replaceChildren(textField('nb-sbox-title', block.title, 'Section Box title', 'Section Box Title', (v) => { block.title = v; }));
        if (!box.querySelector(':scope > .sbox-intro')) title.after(make('div', { class: 'sbox-intro' }));
        dressTabs(box, {
            name: (i) => sections()[i].title || '',
            placeholder: (i) => `Section ${i + 1}`,
            setName: (i, value) => { sections()[i].title = value; },
            add: () => sections().push({ title: `Section ${sections().length + 1}`, content: [] }) - 1,
            remove: (i) => sections().splice(i, 1),
            keep: 0,
            question: 'Delete this section and every block in it?',
        }, hooks);
    }

    // Its title typed over, and its Blocks shown while it is open; it folds again
    // when it closes, as the page draws it (notebook.js).
    function dressAccordion(cell, block) {
        const details = cell.querySelector(':scope > .wiki-accordion-wrapper > details');
        if (!details) return;
        details.open = true;
        details.addEventListener('toggle', () => { if (cell.classList.contains('nb-open')) details.open = true; });
        const words = details.querySelector(':scope > .wiki-accordion-summary > span:first-child');
        if (words) words.replaceChildren(textField('nb-accordion-title', block.title, 'Accordion title', 'Accordion Title', (v) => { block.title = v; }));
    }

    /**
     * A box just closed and drawn again: an accordion folds, as the page draws it.
     * @since v1.3
     */
    function boxClosed(cell) {
        const own = cell.querySelector(':scope > .wiki-accordion-wrapper > details');
        if (own) own.open = false;
    }

    nb.share({ isBox, boxTools, dressBox, boxFieldFor, boxClosed, routeFields });
})();
