/**
 * The notebook editor's open move, on its own Skill Card: the card the reader draws,
 * with a field in place of its name and of each piece of its metadata, in that
 * text's type, a "-" on each accolade and "+ Accolade" after them, which opens a list
 * of the ones the move does not have. A part of the notebook (notebook.js), which
 * loads first; the moves part (notebook-moves.js) dresses the open card with it each
 * time the card is drawn.
 * @since v1.3
 * @touches the move it is handed (frame data, written in place), window.ACCOLADES
 *   and accoladeIcon (site_lookups.js),
 *   toggleAccolade (editor-framedata.js), keepFieldOneLine and
 *   autoSizeEditorTextarea (editor-blocks.js), bindTooltip, window.notebookParts
 * @watch a typed field changes the move without the card being drawn again
 *   (hooks.typed), so the field keeps the focus; any other change draws the card
 *   again (hooks.drawn), the moves part dresses the new card, and the focus goes to
 *   the control the change named. It writes what today's form writes (initDawEditor,
 *   editor-framedata.js): a field emptied is stored empty.
 * @see docs/notebook-editor.md
 */
(function () {
    'use strict';

    const nb = window.notebookParts;
    const { make } = nb;

    // The metadata line as the card writes it: each value after its label, the
    // variant last with none.
    const META = [
        { key: 'input', label: 'Input', before: 'Input: ', empty: 'N/A' },
        { key: 'type', label: 'Skill Type', before: ' | Skill Type: ', empty: 'N/A' },
        { key: 'damageType', label: 'Damage Type', before: ' | Damage Type: ', empty: 'N/A' },
        { key: 'variant', label: 'Variant', before: ' | ', empty: 'Variant' },
    ];

    // The control the next dressing focuses: a change that draws the card again
    // takes its own control with it.
    let focusNext = null;
    const measure = document.createElement('canvas').getContext('2d');

    const button = (cls, text, label) => make('button', { type: 'button', class: `btn-sys ${cls}`, 'aria-label': label }, text);
    // One line, as today's one-line fields: Enter adds no break, a pasted one is a space.
    const oneLine = (el, onInput) => {
        el.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && !e.isComposing) e.preventDefault();
        });
        el.addEventListener('input', () => {
            window.keepFieldOneLine(el);
            onInput();
        });
    };
    // A field inside a line of text is as wide as what it holds, or its placeholder.
    const fitWidth = (input) => {
        const cs = getComputedStyle(input);
        measure.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
        const text = input.value || input.placeholder;
        const spacing = (parseFloat(cs.letterSpacing) || 0) * text.length;
        input.style.width = `${Math.ceil(measure.measureText(text).width + spacing) + 2}px`;
    };

    /**
     * Puts the fields into a drawn Skill Card of the open move.
     * @param {Element} card the move's .skill-entry-card, drawn from move
     * @param {Object} move the move, changed in place
     * @param {{typed: Function, drawn: Function, focus?: string}} hooks typed: a field
     *   changed the move; drawn: the move changed, draw the card again; focus: the
     *   field to focus once dressed (moveFieldFor)
     * @since v1.3
     */
    function dressMoveCard(card, move, hooks) {
        const header = card.querySelector(':scope > .skill-entry-header');
        const words = header && header.firstElementChild;
        if (!words) return;
        dressName(words, move, hooks);
        dressMeta(words, move, hooks);
        dressAccolades(words, move, hooks);
        if (hooks.focus) focusNext = hooks.focus;
        if (focusNext) {
            const el = card.querySelector(focusNext);
            focusNext = null;
            if (el) el.focus({ preventScroll: true });
        }
    }

    /**
     * The field for the text a click on the drawn card landed on, read before the
     * fields go in (they move the card's lines): the name, or the piece of the
     * metadata line nearest the click.
     * @returns {string|null} a selector for the field in the dressed card
     * @since v1.3
     */
    function moveFieldFor(card, e) {
        const header = card.querySelector(':scope > .skill-entry-header');
        if (!e || !e.target || !header || !header.contains(e.target)) return null;
        if (e.target.closest('.skill-title')) return '.nb-move-name';
        const line = e.target.closest('.skill-subtitle');
        const text = line && line.firstChild;
        if (!text || text.nodeType !== Node.TEXT_NODE || !Number.isFinite(e.clientX)) return null;
        // Each value runs from the end of its label to the start of the next one.
        const words = text.data;
        const starts = [];
        let from = 0;
        META.forEach(({ before }) => {
            const at = words.indexOf(before, from);
            starts.push(at < 0 ? -1 : at + before.length);
            if (at >= 0) from = at + before.length;
        });
        let best = null;
        let gap = Infinity;
        META.forEach(({ key }, i) => {
            if (starts[i] < 0) return;
            const next = META.slice(i + 1).map((m, j) => starts[i + 1 + j] - m.before.length).find(n => n >= starts[i]);
            const range = document.createRange();
            range.setStart(text, starts[i]);
            range.setEnd(text, next === undefined ? words.length : next);
            const boxes = Array.from(range.getClientRects());
            (boxes.length ? boxes : [range.getBoundingClientRect()]).forEach(r => {
                const dx = e.clientX < r.left ? r.left - e.clientX : Math.max(0, e.clientX - r.right);
                const dy = e.clientY < r.top ? r.top - e.clientY : Math.max(0, e.clientY - r.bottom);
                const d = Math.hypot(dx, dy);
                if (d < gap) { gap = d; best = key; }
            });
        });
        return best ? `[data-nb-meta="${best}"]` : null;
    }

    function dressName(words, move, hooks) {
        const title = words.querySelector('.skill-title');
        if (!title) return;
        const name = make('textarea', { class: 'nb-move-field nb-move-name', rows: '1', 'aria-label': 'Move name', placeholder: 'Move Name' });
        name.value = move.name || '';
        title.replaceChildren(name);
        oneLine(name, () => {
            window.autoSizeEditorTextarea(name);
            move.name = name.value;
            hooks.typed();
        });
        window.autoSizeEditorTextarea(name);
    }

    function dressMeta(words, move, hooks) {
        const line = words.querySelector('.skill-subtitle');
        if (!line) return;
        line.replaceChildren();
        META.forEach(({ key, label, before, empty }) => {
            const input = make('input', { type: 'text', class: 'nb-move-field nb-move-meta', 'data-nb-meta': key, 'aria-label': label, placeholder: empty });
            input.value = move[key] || '';
            line.append(before, input);
            oneLine(input, () => {
                fitWidth(input);
                move[key] = input.value;
                hooks.typed();
            });
            fitWidth(input);
        });
    }

    function dressAccolades(words, move, hooks) {
        const drawAgain = () => {
            focusNext = '.nb-accolade-add';
            hooks.drawn();
        };
        words.querySelectorAll('.skill-accolade').forEach(badge => {
            const accolade = window.ACCOLADES.find(a => a.id === badge.dataset.accolade);
            if (!accolade) return;
            const del = button('btn-sys-red nb-accolade-del', '-', `Remove ${accolade.name}`);
            del.addEventListener('click', () => {
                window.toggleAccolade(move, accolade.id);
                drawAgain();
            });
            badge.append(del);
        });

        const wrap = make('div', { class: 'nb-accolade-adder' });
        const add = button('btn-sys-green nb-accolade-add', '+ Accolade', 'Add an accolade');
        add.setAttribute('aria-expanded', 'false');
        const menu = make('div', { class: 'nb-accolade-menu', role: 'group', 'aria-label': 'Accolades to add' });
        menu.hidden = true;
        const has = new Set(Array.isArray(move.accolades) ? move.accolades : []);
        window.ACCOLADES.filter(a => !has.has(a.id)).forEach(accolade => {
            const pick = make('button', { type: 'button', class: 'accolade-chip nb-accolade-pick', 'data-accolade': accolade.id });
            pick.style.setProperty('--accolade-color', accolade.color);
            pick.append(window.accoladeIcon(accolade) || '', accolade.name);
            window.bindTooltip(pick, `<strong>${window.escapeHtml(accolade.name)}</strong><br><span class="tooltip-desc">${window.escapeHtml(accolade.description)}</span>`);
            pick.addEventListener('click', () => {
                window.toggleAccolade(move, accolade.id);
                drawAgain();
            });
            menu.appendChild(pick);
        });
        const show = (open) => {
            menu.hidden = !open;
            add.setAttribute('aria-expanded', open ? 'true' : 'false');
        };
        // Opened from the keyboard, the list takes the focus; a click leaves it on +,
        // so no description pops up over the badges.
        add.addEventListener('click', (e) => {
            show(menu.hidden);
            const first = menu.querySelector('.nb-accolade-pick');
            if (!menu.hidden && first && e.detail === 0) first.focus();
        });
        // Escape puts the list away and leaves the move open; so does leaving it.
        wrap.addEventListener('keydown', (e) => {
            if (e.key !== 'Escape' || menu.hidden) return;
            e.stopPropagation();
            show(false);
            add.focus();
        });
        wrap.addEventListener('focusout', (e) => {
            if (!wrap.contains(e.relatedTarget)) show(false);
        });
        wrap.append(add, menu);
        words.appendChild(wrap);
    }

    nb.share({ dressMoveCard, moveFieldFor });
})();
