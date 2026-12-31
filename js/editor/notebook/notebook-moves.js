/**
 * The notebook editor's moves: each move's Skill Card is a cell. Clicking it keeps
 * the card, drawn again after every change, with its name, metadata, accolades,
 * stats and media edited in place (notebook-move-card.js), the Frame Track's fields
 * inside it under its media and Frame Track, above its Blocks, and the move's tools
 * on its top edge. A part of the
 * notebook (notebook.js), which loads first and calls these.
 * @since v1.3
 * @touches window.currentEditorFrameData and the moves' Blocks in moveStrategies
 *   (written directly), loadMoveSection, drawSkillCard and movesShowLegend
 *   (skill_card.js), initDawEditor, setDawPath and selectDawPhase
 *   (editor-framedata.js), newMoveData and promptForMoveId (editor-tabs.js),
 *   dressMoveCard and moveFieldFor (notebook-move-card.js),
 *   applyMediaFraming and initLazyMedia, window.notebookParts
 * @watch the open move's form edits the page's move itself and reports each change,
 *   after which only its card's header and body are drawn again: the card, the form
 *   in it (which may hold the focus), its Blocks and its clip stay the same elements.
 *   The form fills in blanks when it opens, so a move closed with nothing changed is
 *   put back as it was. Closed, its card is drawn again without its fields.
 * @see docs/notebook-editor.md
 */
(function () {
    'use strict';

    const nb = window.notebookParts;
    const {
        CELL_CONTROLS, byId, data, isMoveTab, movesOf, ownMoves, moveCells, make, tool, doneButton, addRow,
        blockSections, drawList, refreshTabFooter, closeAny, recordChange, shownTab,
    } = nb;

    const MOVE_HOST_ID = 'nb-move-editor';
    // A move: { cell, tab, index, parts, api, original, last, changed }
    let moveOpen = null;
    // While the notebook clicks a card's own Micro Variant tabs to show the one the
    // form is on, those clicks are not the editor's.
    let painting = false;

    // Each Skill Card of a drawn move tab into a cell of its own.
    function wrapMoves(tab) {
        const box = byId(`tab-${tab}`);
        if (!box) return;
        box.querySelectorAll(':scope > .skill-entry-card').forEach(card => {
            const cell = make('div', { class: 'nb-cell nb-move', tabindex: '0' });
            card.before(cell);
            cell.appendChild(card);
        });
        bindMoves(tab);
    }

    // A folded move's line, as a Block's is its type and name.
    const moveLabel = (move) => `Move: ${move.name || 'no name'}`;

    // Numbers a tab's move cells, marks each card's tabs and phases, and gives an
    // empty tab its Add Move.
    function bindMoves(tab) {
        const box = byId(`tab-${tab}`);
        if (!box) return;
        box.querySelectorAll(':scope > .nb-add-row').forEach(row => row.remove());
        const moves = movesOf(tab);
        const cells = moveCells(tab);
        if (cells.length !== moves.length) {
            console.warn(`[Notebook] ${tab}: ${cells.length} cards for ${moves.length} moves; left as drawn.`);
            cells.forEach(cell => cell.removeAttribute('data-nb-tab'));
            return;
        }
        cells.forEach((cell, i) => {
            cell.dataset.nbTab = tab;
            cell.dataset.nbIndex = String(i);
            cell.dataset.nbLabel = moveLabel(moves[i]);
            if (!cell.classList.contains('nb-open')) nb.dressFold(cell, moves[i], 'move');
            markPlaces(cell.querySelector(':scope > .skill-entry-card'), moves[i]);
        });
        if (!moves.length) box.appendChild(addRow('nb-add-row nb-add-first', '+ Add Move', 'move'));
    }

    // The card's own Micro Variant tabs, timelines and phases, marked with their place
    // in the move, so a tap on one picks the same thing in the form.
    function markPlaces(card, move) {
        const right = card && card.querySelector('.skill-right-col');
        if (!right || move.noFrameData === true || !move.variants) return;
        const walk = (node, path, wrapper) => {
            if (node.bars) {
                wrapper.dataset.nbLeaf = '';
                const scroll = wrapper.querySelector(':scope > .frame-scroll-wrapper');
                const groups = scroll ? Array.from(scroll.children).filter(el => !el.classList.contains('frame-ruler')) : [];
                node.bars.forEach((bar, b) => {
                    const track = groups[b] && groups[b].querySelector('.frame-bar-container');
                    if (!track) return;
                    track.dataset.nbBar = String(b);
                    Array.from(track.children).forEach((el, p) => { el.dataset.nbPhase = String(p); });
                });
                return;
            }
            const keys = Object.keys(node.variants || {});
            const tabs = wrapper.querySelector(':scope > .skill-tab-bar');
            const views = wrapper.querySelector(':scope > .views-wrapper');
            if (!tabs || !views) return;
            keys.forEach((key, i) => {
                const at = [...path, key];
                if (tabs.children[i]) tabs.children[i].dataset.nbPath = JSON.stringify(at);
                if (!views.children[i]) return;
                views.children[i].dataset.nbPath = JSON.stringify(at);
                walk(node.variants[key], at, views.children[i]);
            });
        };
        walk({ variants: move.variants }, [], right);
    }

    // Whether a click in the card opens the Frame Track's fields, and the phase it
    // picked: the rest of the card is edited where it is (notebook-move-card.js).
    function cardTarget(card, e) {
        const t = e && e.target;
        const shown = Array.from(card.querySelectorAll('[data-nb-leaf]')).find(v => !v.closest('.view-section.hidden'));
        const hit = { part: 'card', path: shown ? JSON.parse(shown.dataset.nbPath) : null, bar: null, phase: null };
        if (!t || !t.closest || !t.closest('.skill-right-col')) return hit;
        hit.part = 'frames';
        const track = t.closest('.frame-bar-container[data-nb-bar]');
        if (!track) return hit;
        const direct = t.closest('[data-nb-phase]');
        const near = direct && track.contains(direct) ? direct : nearestPhase(track, e.clientX);
        if (!near) return hit;
        hit.path = JSON.parse(track.closest('[data-nb-leaf]').dataset.nbPath);
        hit.bar = Number(track.dataset.nbBar);
        hit.phase = Number(near.dataset.nbPhase);
        return hit;
    }

    // A one-frame phase is drawn 5px wide, so a tap beside it counts.
    function nearestPhase(track, x) {
        let best = null;
        let gap = Infinity;
        track.querySelectorAll(':scope > [data-nb-phase]').forEach(el => {
            const r = el.getBoundingClientRect();
            const d = x < r.left ? r.left - x : Math.max(0, x - r.right);
            if (d < gap) { gap = d; best = el; }
        });
        return best;
    }

    function openMove(cell, e) {
        if (moveOpen && moveOpen.cell === cell) return;
        closeAny();
        const tab = cell.dataset.nbTab;
        const index = Number(cell.dataset.nbIndex);
        const move = movesOf(tab)[index];
        const card = cell.querySelector(':scope > .skill-entry-card');
        if (!move || !card) return;
        const hit = cardTarget(card, e);
        const parts = new Set(hit.part === 'frames' ? ['frames'] : []);
        const typedAt = nb.moveFieldFor(card, e);

        nb.unfold(move);
        cell.classList.remove('nb-shut');
        cell.classList.add('nb-open');
        cell.removeAttribute('tabindex');
        const tools = make('div', { class: 'nb-tools', role: 'toolbar', 'aria-label': 'This move' });
        tools.append(
            tool('drag', '⠿', 'Drag this move to another place'),
            tool('up', '▲', 'Move up'),
            tool('down', '▼', 'Move down'),
            tool('delete', '✖', 'Delete this move'),
            doneButton());
        cell.prepend(tools);
        // Under the media and Frame Track, so a long Strategy is not between them.
        card.querySelector(':scope > .skill-entry-body').after(make('div', { id: MOVE_HOST_ID, class: 'nb-move-fields' }));
        cell.append(addRow('nb-add-row', '+ Add Move here', 'move'));
        moveOpen = { cell, tab, index, parts, api: null, original: JSON.stringify(move), last: null, changed: false };
        moveOpen.api = window.initDawEditor(MOVE_HOST_ID, move, { mode: 'cell', parts, onChange: moveChanged });
        moveOpen.last = JSON.stringify(move);
        pickInForm(hit);
        markCard();
        dressOpenCard(typedAt);

        if (!typedAt && hit.bar === null) {
            const first = cell.querySelector(`#${MOVE_HOST_ID} .frame-part :is(input:not([type="checkbox"]), select, textarea)`);
            if (first) first.focus({ preventScroll: true });
        }
        cell.scrollIntoView({ block: 'nearest' });
    }

    // The open card's own fields, put in each time it is drawn.
    function dressOpenCard(focus = null) {
        const card = moveOpen.cell.querySelector(':scope > .skill-entry-card');
        if (card) nb.dressMoveCard(card, movesOf(moveOpen.tab)[moveOpen.index], { changed: moveChangedInPlace, redraw: moveChanged, focus });
    }

    // The form on the Micro Variant and phase picked in the card.
    function pickInForm(hit) {
        if (hit.path && JSON.stringify(hit.path) !== JSON.stringify(moveOpen.api.view().path)) window.setDawPath(hit.path);
        if (hit.bar !== null) {
            moveOpen.parts.add('frames');
            window.selectDawPhase(hit.bar, hit.phase);
            // On the steps, so the arrow keys and Escape work from here: on the group
            // itself when the phase is its track's only one.
            const step = moveOpen.cell.querySelector('[data-frame-step]:not(:disabled)')
                || moveOpen.cell.querySelector('.frame-step');
            if (step) step.focus({ preventScroll: true });
        }
    }

    // The card changed the move where it is (a field typed in, the media): nothing is
    // drawn again, so the field keeps the focus.
    function moveChangedInPlace() {
        if (!moveOpen) return;
        const now = JSON.stringify(movesOf(moveOpen.tab)[moveOpen.index]);
        if (now === moveOpen.last) return;
        moveOpen.last = now;
        moveOpen.changed = true;
        recordChange();
    }

    // The form changed the open move in place: its card is drawn again from it.
    function moveChanged() {
        if (!moveOpen || !moveOpen.api) return;
        const move = movesOf(moveOpen.tab)[moveOpen.index];
        const now = JSON.stringify(move);
        if (now !== moveOpen.last) {
            moveOpen.last = now;
            moveOpen.changed = true;
            redrawMoveCard(moveOpen.cell, move, moveOpen.tab);
            recordChange();
        }
        markCard();
    }

    // Only this card's header and body. The card keeps its element and the form in it,
    // which a typed key may still be in; its Blocks (cells of their own) and its clip,
    // which would start again from a new element, move into the new drawing.
    function redrawMoveCard(cell, move, tab) {
        const card = cell.querySelector(':scope > .skill-entry-card');
        if (!card) return;
        const slotId = `strategy-${move.id}`;
        const blocks = card.querySelector(`[id="${CSS.escape(slotId)}"]`);
        const oldMedia = card.querySelector('.skill-media-wrapper');
        let fresh = null;
        window.drawSkillCard(move, { pageId: window.currentEditorCharId, pageType: 'character', sectionType: tab }, (drawn) => {
            card.after(drawn);
            fresh = drawn;
        });
        const slot = fresh.querySelector(`[id="${CSS.escape(slotId)}"]`);
        if (slot && blocks) slot.replaceWith(blocks);
        const strategy = blocks || slot;
        card.className = fresh.className;
        ['.skill-entry-header', '.skill-entry-body'].forEach(part => {
            card.querySelector(`:scope > ${part}`).replaceWith(fresh.querySelector(`:scope > ${part}`));
        });
        // Without frame data the Blocks are in the body; with it they close the card.
        if (strategy && fresh.contains(strategy)) card.appendChild(strategy);
        fresh.remove();
        markPlaces(card, move);
        if (moveOpen && moveOpen.cell === cell) {
            showPathInCard(card, moveOpen.api.view().path);
            dressOpenCard();
        }
        keepClip(oldMedia, card.querySelector('.skill-media-wrapper'), move);
        if (typeof window.initLazyMedia === 'function') window.initLazyMedia(card);
    }

    // The same file in the new card: the old element moves in, still playing.
    function keepClip(oldBox, newBox, move) {
        // By its file: one playing its copy has the copy's address (page_render.js).
        const srcOf = (box) => {
            const el = box && box.querySelector('.skill-media-img');
            const src = el ? (el.getAttribute('data-lazy-src') || el.getAttribute('src')) : null;
            return (src && window.wikiMediaFileOf(src)) || src;
        };
        const src = srcOf(newBox);
        if (!src || src !== srcOf(oldBox)) return;
        newBox.replaceChildren(...oldBox.childNodes);
        // A box shaped by the file itself is measured again from the element kept.
        const framing = move.media && move.media.framing;
        if (!framing || framing === 'auto') window.applyMediaFraming(newBox.querySelector('.skill-media-img'), newBox, {});
    }

    // The card's own Micro Variant tabs pressed down to the path, as a reader would.
    function showPathInCard(card, path) {
        painting = true;
        try {
            for (let depth = 1; depth <= path.length; depth++) {
                const want = JSON.stringify(path.slice(0, depth));
                const btn = Array.from(card.querySelectorAll('.skill-tab-bar > [data-nb-path]')).find(b => b.dataset.nbPath === want);
                if (btn && !btn.classList.contains('active')) btn.click();
            }
        } finally {
            painting = false;
        }
    }

    // The card shows the Micro Variant the form is on, with its picked phase outlined.
    function markCard() {
        if (!moveOpen || !moveOpen.api) return;
        const card = moveOpen.cell.querySelector(':scope > .skill-entry-card');
        if (!card) return;
        const view = moveOpen.api.view();
        showPathInCard(card, view.path);
        card.querySelectorAll('.nb-phase-picked').forEach(el => el.classList.remove('nb-phase-picked'));
        if (view.bar === null || view.phase === null) return;
        const leaf = Array.from(card.querySelectorAll('[data-nb-leaf]')).find(v => v.dataset.nbPath === JSON.stringify(view.path));
        const track = leaf && leaf.querySelector(`.frame-bar-container[data-nb-bar="${view.bar}"]`);
        const picked = track && track.querySelector(`:scope > [data-nb-phase="${view.phase}"]`);
        if (!picked) return;
        picked.classList.add('nb-phase-picked');
        // In sight inside the track's own sideways scroll, without moving the page.
        const scroller = picked.closest('.frame-scroll-wrapper');
        if (!scroller) return;
        const r = picked.getBoundingClientRect();
        const box = scroller.getBoundingClientRect();
        if (r.left < box.left || r.right > box.right) scroller.scrollLeft += (r.left + r.width / 2) - (box.left + box.width / 2);
    }

    function closeMove() {
        if (!moveOpen) return;
        moveChanged();
        const { cell, tab, index, changed, original } = moveOpen;
        const path = moveOpen.api ? moveOpen.api.view().path : [];
        moveOpen = null;
        cell.classList.remove('nb-open');
        cell.setAttribute('tabindex', '0');
        cell.querySelectorAll(':scope > .nb-tools, :scope > .skill-entry-card > .nb-move-fields, :scope > .nb-add-row').forEach(el => el.remove());
        cell.querySelectorAll('.nb-phase-picked').forEach(el => el.classList.remove('nb-phase-picked'));
        // Opened and closed with nothing changed: the move as it was, without the
        // blanks the form fills in when it opens. Either way its card is drawn again,
        // without its fields.
        if (!changed) ownMoves(tab)[index] = JSON.parse(original);
        if (changed && legendChanged(tab)) drawMoveTab(tab).catch(err => console.error('[Notebook] Drawing the tab again failed:', err));
        else {
            // On the Micro Variant it was showing, as a reader would have left it.
            redrawMoveCard(cell, movesOf(tab)[index], tab);
            showPathInCard(cell.querySelector(':scope > .skill-entry-card'), path);
            bindMoves(tab);
        }
    }

    const legendChanged = (tab) => {
        const box = byId(`tab-${tab}`);
        return !!box && !!box.querySelector(':scope > .legend-section') !== window.movesShowLegend(movesOf(tab));
    };

    // One move tab again, as the reader draws it, for a change its cells cannot carry.
    async function drawMoveTab(tab) {
        await window.loadMoveSection(window.currentEditorCharId, tab, null, 'character');
        wrapMoves(tab);
        blockSections().filter(s => s.tabEl === `tab-${tab}`).forEach(drawList);
        refreshTabFooter(`tab-${tab}`);
    }

    // --- The tools on the open move ---

    function moveMoveBy(step) {
        const { tab, index } = moveOpen;
        const list = ownMoves(tab);
        const to = index + step;
        if (to < 0 || to >= list.length) return;
        [list[index], list[to]] = [list[to], list[index]];
        placeMoveCell(to);
    }

    // The open move's cell at place `to` (already true of the data), then settled.
    function placeMoveCell(to) {
        const { cell, tab } = moveOpen;
        const others = moveCells(tab).filter(c => c !== cell);
        if (to < others.length) others[to].before(cell);
        else others[others.length - 1].after(cell);
        moveOpen.index = to;
        bindMoves(tab);
        recordChange();
        cell.scrollIntoView({ block: 'nearest' });
    }

    function dragMove(e) {
        const { tab, index } = moveOpen;
        nb.dragCell(e, moveOpen.cell, () => moveCells(tab), (from, to) => {
            const list = ownMoves(tab);
            list.splice(to, 0, list.splice(from, 1)[0]);
            placeMoveCell(to);
        }, { label: () => moveLabel(movesOf(tab)[index]) });
    }

    async function deleteMove() {
        const { cell, tab, index } = moveOpen;
        if (!(await window.confirmDelete('Delete this entire move (stats, frame data, and strategy)?'))) return;
        if (!moveOpen || moveOpen.cell !== cell) return;
        moveOpen = null;
        const [gone] = ownMoves(tab).splice(index, 1);
        if (gone && data().moveStrategies) delete data().moveStrategies[gone.id];
        cell.remove();
        if (!movesOf(tab).length || legendChanged(tab)) await drawMoveTab(tab);
        else {
            bindMoves(tab);
            refreshTabFooter(`tab-${tab}`);
        }
        recordChange();
    }

    // Asks for the name and id as the current editor does, then adds the move after
    // the open one, or at the end of an empty tab, and opens it.
    async function addMoveFrom(btn) {
        const tab = shownTab();
        if (!isMoveTab(tab)) return;
        const at = moveOpen && moveOpen.cell.contains(btn) ? moveOpen.index + 1 : movesOf(tab).length;
        const meta = await window.promptForMoveId();
        if (!meta) return;
        closeAny();
        ownMoves(tab).splice(at, 0, window.newMoveData(meta));
        (data().moveStrategies || (data().moveStrategies = {}))[meta.id] = [];
        recordChange();
        await drawMoveTab(tab);
        const cell = moveCells(tab)[at];
        if (cell) openMove(cell, null);
    }

    function onOpenMoveClick(e) {
        const t = e.target;
        const { cell } = moveOpen;
        const tools = cell.querySelector(':scope > .nb-tools');
        const toolBtn = t.closest('[data-nb-tool]');
        if (toolBtn && tools && tools.contains(toolBtn)) {
            const name = toolBtn.getAttribute('data-nb-tool');
            if (name === 'done') closeMove();
            else if (name === 'up') moveMoveBy(-1);
            else if (name === 'down') moveMoveBy(1);
            else if (name === 'delete') deleteMove();
            return;
        }
        const card = cell.querySelector(':scope > .skill-entry-card');
        if (!card || !card.contains(t) || t.closest('.nb-move-fields')) return;
        // The card's own tab has already shown its view; the form follows.
        const variantTab = t.closest('.skill-tab-bar > [data-nb-path]');
        if (variantTab) {
            window.setDawPath(JSON.parse(variantTab.dataset.nbPath));
            return;
        }
        if (t.closest(CELL_CONTROLS)) return;
        if (t.closest('a')) e.preventDefault();
        const hit = cardTarget(card, e);
        if (hit.part === 'frames' && !moveOpen.parts.has('frames')) {
            moveOpen.parts.add('frames');
            moveOpen.api.redraw();
        }
        if (hit.bar !== null) pickInForm(hit);
    }

    // The card's Edit Move button would leave for the current editor: here it opens
    // the move. Caught on the way down, before the button's own listener.
    function onEditMoveButton(e) {
        const btn = e.target.closest && e.target.closest('.skill-edit-move-btn');
        const cell = btn && btn.closest('.nb-move[data-nb-tab]');
        if (!cell) return;
        e.stopPropagation();
        e.preventDefault();
        openMove(cell, null);
    }

    nb.share({
        wrapMoves, openMove, closeMove, moveChanged, addMoveFrom, onOpenMoveClick, dragMove, onEditMoveButton,
        openMoveCell: () => (moveOpen ? moveOpen.cell : null),
        isPainting: () => painting,
    });
})();
