/**
 * The notebook editor's open move, on its own Skill Card: the card the reader draws,
 * with a field in place of each piece of its text, in that text's type. Its name and
 * metadata are typed over; each accolade has a "-" and "+ Accolade" lists the ones
 * the move does not have; each stat's name and value are typed over, with a toggle
 * for Highlight, a "-" and "+ Stat"; and the media opens a panel for its address, alt
 * text, the Media Library and the box's shape. A part of the notebook (notebook.js),
 * which loads first; the moves part (notebook-moves.js) dresses the open card with it
 * each time the card is drawn. Its one-line field, a field's width fitted to its
 * text and its pop-up panel are shared with the boxes (notebook-boxes.js).
 * @since v1.3
 * @touches the move it is handed (frame data, written in place), window.ACCOLADES
 *   and accoladeIcon (site_lookups.js), drawSkillMedia (skill_card.js),
 *   toggleAccolade and captureMediaDimensions (editor-framedata.js),
 *   openMediaLibraryPicker (editor-media.js), keepFieldOneLine,
 *   autoSizeEditorTextarea and autoSizeTogether (editor-blocks.js), confirmDelete,
 *   bindTooltip, window.notebookParts
 * @watch a field typed in, the media and its box shape change the move in place
 *   (hooks.changed): the card is not drawn again, so the field keeps the focus. Any
 *   other change draws the card again (hooks.redraw), the moves part dresses the new
 *   card, and the focus goes to the control the change named. It writes what today's
 *   form writes (initDawEditor, editor-framedata.js): a field emptied is stored
 *   empty, a new stat is "New Stat" and "Value", and Highlight is true or false.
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
    // The media box's own controls, which keep their own job on the open card.
    const MEDIA_OWN = 'button, a, [data-player-toggle]';
    // The media box's shapes, as today's form offers them.
    const SHAPES = [['auto', 'Auto'], ['wide', 'Wide'], ['square', 'Square'], ['tall', 'Tall']];
    // The shape picked is blue, as a pressed button is in either look.
    const pressShape = (b, on) => {
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
        b.classList.toggle('btn-sys-blue', on);
        b.classList.toggle('btn-sys-regular', !on);
    };

    // The control the next dressing focuses, and whether its text is selected: a
    // change that draws the card again takes its own control with it.
    let focusNext = null;
    let selectNext = false;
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
    // A field inside a line of text is as wide as what it holds, or its placeholder, as
    // drawn: in capitals where its look draws capitals, and with its padding and border,
    // which its width includes.
    const fitWidth = (input) => {
        const cs = getComputedStyle(input);
        measure.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
        const typed = input.value || input.placeholder;
        const text = cs.textTransform === 'uppercase' ? typed.toUpperCase() : typed;
        const spacing = (parseFloat(cs.letterSpacing) || 0) * text.length;
        const edges = ['paddingLeft', 'paddingRight', 'borderLeftWidth', 'borderRightWidth'].reduce((sum, side) => sum + (parseFloat(cs[side]) || 0), 0);
        input.style.width = `${Math.ceil(measure.measureText(text).width + spacing + edges) + 2}px`;
    };
    // A list or panel opened by a button: Escape puts it away and leaves the move
    // open, and so does leaving it.
    const popUp = (wrap, opener, panel) => {
        panel.hidden = true;
        opener.setAttribute('aria-expanded', 'false');
        const show = (open) => {
            panel.hidden = !open;
            opener.setAttribute('aria-expanded', open ? 'true' : 'false');
        };
        wrap.addEventListener('keydown', (e) => {
            if (e.key !== 'Escape' || panel.hidden) return;
            e.stopPropagation();
            show(false);
            opener.focus();
        });
        wrap.addEventListener('focusout', (e) => {
            if (!wrap.contains(e.relatedTarget)) show(false);
        });
        return show;
    };

    /**
     * Puts the fields into a drawn Skill Card of the open move.
     * @param {Element} card the move's .skill-entry-card, drawn from move
     * @param {Object} move the move, changed in place
     * @param {{changed: Function, redraw: Function, focus?: string}} hooks changed: the
     *   move changed in place; redraw: the move changed, draw the card again; focus:
     *   the field to focus once dressed (moveFieldFor)
     * @since v1.3
     */
    function dressMoveCard(card, move, hooks) {
        const header = card.querySelector(':scope > .skill-entry-header');
        const words = header && header.firstElementChild;
        const left = card.querySelector(':scope > .skill-entry-body > .skill-left-col');
        if (!words || !left) return;
        dressName(words, move, hooks);
        dressMeta(words, move, hooks);
        dressAccolades(words, move, hooks);
        const showMedia = dressMedia(left, move, hooks);
        dressStats(left, move, hooks);
        if (hooks.focus) focusNext = hooks.focus;
        if (!focusNext) return;
        const el = card.querySelector(focusNext);
        const select = selectNext;
        focusNext = null;
        selectNext = false;
        if (!el) return;
        if (showMedia && el.closest('.nb-move-media-panel')) showMedia(true);
        el.focus({ preventScroll: true });
        if (select && el.select) el.select();
    }

    /**
     * The field for the text a click on the drawn card landed on, read before the
     * fields go in (they move the card's lines): the name, the piece of the metadata
     * line nearest the click, a stat's name or value, or the media's address.
     * @returns {string|null} a selector for the field in the dressed card
     * @since v1.3
     */
    function moveFieldFor(card, e) {
        if (!e || !e.target || !e.target.closest || !card.contains(e.target)) return null;
        const t = e.target;
        if (t.closest('.skill-title')) return '.nb-move-name';
        const row = t.closest('.skill-stats-box .stat-row:not(.stat-row-empty)');
        if (row) {
            const at = Array.from(row.parentElement.querySelectorAll('.stat-row')).indexOf(row);
            return `[data-nb-stat="${at}"][data-nb-part="${t.closest('.stat-label') ? 'label' : 'value'}"]`;
        }
        if (t.closest('.skill-media-wrapper') && !t.closest(MEDIA_OWN)) return '.nb-move-media-address';
        const line = t.closest('.skill-subtitle');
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

    // --- The header ---

    function dressName(words, move, hooks) {
        const title = words.querySelector('.skill-title');
        if (!title) return;
        const name = make('textarea', { class: 'nb-move-field nb-move-name', rows: '1', 'aria-label': 'Move name', placeholder: 'Move Name' });
        name.value = move.name || '';
        title.replaceChildren(name);
        oneLine(name, () => {
            window.autoSizeEditorTextarea(name);
            move.name = name.value;
            hooks.changed();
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
                hooks.changed();
            });
            fitWidth(input);
        });
    }

    function dressAccolades(words, move, hooks) {
        const drawAgain = () => {
            focusNext = '.nb-accolade-add';
            hooks.redraw();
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
        const menu = make('div', { class: 'nb-accolade-menu', role: 'group', 'aria-label': 'Accolades to add' });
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
        const show = popUp(wrap, add, menu);
        // Opened from the keyboard, the list takes the focus; a click leaves it on +,
        // so no description pops up over the badges.
        add.addEventListener('click', (e) => {
            show(menu.hidden);
            const first = menu.querySelector('.nb-accolade-pick');
            if (!menu.hidden && first && e.detail === 0) first.focus();
        });
        wrap.append(add, menu);
        words.appendChild(wrap);
    }

    // --- The body ---

    // The media box shows the media as it is typed, without the card being drawn
    // again, so the panel keeps the focus.
    function dressMedia(left, move, hooks) {
        const box = left.querySelector('.skill-media-wrapper');
        if (!box) return null;
        if (!move.media) move.media = { src: '', alt: '' };
        const media = move.media;
        const wrap = make('div', { class: 'nb-move-media' });
        box.before(wrap);
        const open = button('btn-sys-blue nb-move-media-open', 'Media', 'Media: its file, alt text and box shape');
        const panel = make('div', { class: 'nb-move-media-panel', role: 'group', 'aria-label': 'Media' });
        const address = make('input', { type: 'text', class: 'editor-input nb-move-media-address', 'aria-label': 'Media address', placeholder: 'Media address' });
        address.value = media.src || '';
        const alt = make('input', { type: 'text', class: 'editor-input nb-move-media-alt', 'aria-label': 'Alt text', placeholder: 'Alt text' });
        alt.value = media.alt || '';
        const pick = button('btn-sys-blue nb-move-media-pick', 'Pick from Media Library', 'Pick from the Media Library');
        const shapes = make('div', { class: 'nb-move-media-shapes', role: 'group', 'aria-label': 'Box shape' });
        wrap.append(box, open, panel);
        panel.append(address, alt, pick, shapes);

        const drawBox = () => window.drawSkillMedia(box, media);
        const setSrc = (src) => {
            media.src = src;
            window.captureMediaDimensions(media, src, () => {
                drawBox();
                hooks.changed();
            });
            drawBox();
            hooks.changed();
        };
        address.addEventListener('input', () => setSrc(address.value));
        alt.addEventListener('input', () => {
            media.alt = alt.value;
            drawBox();
            hooks.changed();
        });
        pick.addEventListener('click', () => window.openMediaLibraryPicker((url) => {
            address.value = url;
            setSrc(url);
        }));
        SHAPES.forEach(([value, label]) => {
            const shape = make('button', { type: 'button', class: 'btn-sys nb-move-media-shape', 'data-nb-shape': value }, label);
            shape.addEventListener('click', () => {
                media.framing = value;
                shapes.querySelectorAll('[data-nb-shape]').forEach(b => pressShape(b, b === shape));
                drawBox();
                hooks.changed();
            });
            pressShape(shape, (media.framing || 'auto') === value);
            shapes.appendChild(shape);
        });

        const show = popUp(wrap, open, panel);
        const toggle = () => {
            show(panel.hidden);
            if (!panel.hidden) address.focus();
        };
        open.addEventListener('click', toggle);
        // A click on the media itself opens it too, but not one on the clip's own
        // button, which opens the clip in the player.
        box.addEventListener('click', (e) => {
            if (!e.target.closest(MEDIA_OWN)) toggle();
        });
        return show;
    }

    function dressStats(left, move, hooks) {
        const box = left.querySelector('.skill-stats-box');
        if (!box || !Array.isArray(move.stats)) return;
        const drawAgain = (focus, select = false) => {
            focusNext = focus;
            selectNext = select;
            hooks.redraw();
        };
        Array.from(box.querySelectorAll('.stat-row:not(.stat-row-empty)')).forEach((row, idx) => {
            const stat = move.stats[idx];
            if (!stat) return;
            // Each field takes the classes and look of the text it stands for, a
            // highlighted value's colour among them.
            const fields = [['label', '.stat-label', 'Stat name'], ['value', '.stat-value', 'Stat value']].map(([part, shownAs, label]) => {
                const shown = row.querySelector(shownAs);
                const el = make('textarea', { class: `nb-move-field ${shown.className}`, rows: '1', 'aria-label': label, 'data-nb-stat': String(idx), 'data-nb-part': part });
                const look = shown.getAttribute('style');
                if (look) el.setAttribute('style', look);
                el.value = stat[part] == null ? '' : String(stat[part]);
                shown.replaceWith(el);
                return el;
            });
            fields.forEach(el => oneLine(el, () => {
                window.autoSizeTogether(fields);
                stat[el.dataset.nbPart] = el.value;
                hooks.changed();
            }));

            const mark = button(`${stat.isHighlighted ? 'btn-sys-red' : 'btn-sys-regular'} nb-move-stat-mark`, '!', 'Highlight this stat');
            mark.setAttribute('aria-pressed', stat.isHighlighted ? 'true' : 'false');
            mark.dataset.nbStat = String(idx);
            window.bindTooltip(mark, 'Highlight: its value in red');
            mark.addEventListener('click', () => {
                stat.isHighlighted = !stat.isHighlighted;
                drawAgain(`.nb-move-stat-mark[data-nb-stat="${idx}"]`);
            });
            const del = button('btn-sys-red nb-move-stat-del', '-', 'Remove this stat');
            del.addEventListener('click', async () => {
                if (!(await window.confirmDelete('Delete this stat?'))) return;
                move.stats.splice(idx, 1);
                drawAgain(move.stats.length > idx ? `.nb-move-stat-del[data-nb-stat="${idx}"]` : '.nb-move-stat-add');
            });
            del.dataset.nbStat = String(idx);
            row.append(mark, del);
            window.autoSizeTogether(fields);
        });
        const add = button('btn-sys-green nb-move-stat-add', '+ Stat', 'Add a stat');
        add.addEventListener('click', () => {
            move.stats.push({ label: 'New Stat', value: 'Value' });
            drawAgain(`[data-nb-stat="${move.stats.length - 1}"][data-nb-part="label"]`, true);
        });
        box.appendChild(add);
    }

    nb.share({ dressMoveCard, moveFieldFor, oneLine, fitWidth, popUp });
})();
