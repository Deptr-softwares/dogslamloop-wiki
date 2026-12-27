/**
 * Dragging in the notebook editor: an open Block, move or entry moved by its handle to
 * another place in its list, with a line where it will land. Until the drop every row
 * of the list is one line, the dragged one under the pointer, so a list of tall cards
 * fits on the screen, and the page scrolls when the pointer nears its top or bottom. A
 * grid of pictures keeps them, since its places are found by them. A part of the
 * notebook (notebook.js), which loads first and calls it.
 * @since v1.4, from notebook.js (v1.3)
 * @touches window.notebookParts, and notebook.css's .nb-drag-row, .nb-drag-away and
 *   .nb-drag-held
 * @watch the dragged element is hidden, never taken out of the page, or a finger's
 *   drag would end with it. Every way out of a drag (the drop, Escape, the browser
 *   taking the touch) puts the page back
 * @see docs/notebook-editor.md
 */
(function () {
    'use strict';

    const nb = window.notebookParts;
    const { make } = nb;

    const START = 4;    // pixels the pointer moves before the list folds
    const EDGE = 48;    // pixels from the top or bottom where the page scrolls
    const PACE = 10;    // pixels a frame it scrolls by

    // The list as one line a row. Returns the lines' own way back.
    function foldRows(pane, cell, rows, label, y) {
        const from = pane.scrollTop;
        const held = make('div', { class: 'nb-drag-held' }, label);
        // Room above and below, so the dragged line can be scrolled under the pointer.
        const above = make('div');
        const below = make('div');
        pane.querySelector('.nb-bar').after(above);
        pane.append(below);
        below.style.height = `${pane.clientHeight}px`;
        cell.before(held);
        pane.classList.add('nb-dragging');
        cell.classList.add('nb-drag-away');
        rows.forEach(row => row.classList.add('nb-drag-row'));
        const off = () => held.getBoundingClientRect().top + held.offsetHeight / 2 - y;
        pane.scrollTop += off();
        above.style.height = `${Math.max(0, -off())}px`;
        return (back) => {
            [held, above, below].forEach(el => el.remove());
            pane.classList.remove('nb-dragging');
            cell.classList.remove('nb-drag-away');
            rows.forEach(row => row.classList.remove('nb-drag-row'));
            if (back) pane.scrollTop = from;
        };
    }

    /**
     * Drags the open `cell` by the handle `e` pressed. `peers` returns the list's cells,
     * and land(from, to) gets list places, `to` counted without the cell. `label` is the
     * dragged one's line. In a grid (`grid`) the pointer's row and then its side decide,
     * and the cell it lands by is marked instead: a line there would take a place in it.
     * `away` returns what moves with the cell and is out of sight until the drop (a
     * folder's Blocks).
     */
    function dragCell(e, cell, peers, land, { label, stillOpen = () => cell.classList.contains('nb-open'), grid = false, away = () => [] }) {
        e.preventDefault();
        const handle = e.target.closest('[data-nb-tool="drag"]');
        if (handle && handle.setPointerCapture) handle.setPointerCapture(e.pointerId);
        const pane = cell.closest('.live-preview-pane');
        const line = make('div', { class: 'nb-drop-line' });
        let unfoldRows = null;
        let moving = false;
        let slot = null;
        let marked = null;
        let frame = 0;
        let last = e;
        let carried = [];

        const before = (ev, r) => (grid
            ? ev.clientY < r.top || (ev.clientY <= r.bottom && ev.clientX < r.left + r.width / 2)
            : ev.clientY < r.top + r.height / 2);
        const mark = (target, after) => {
            if (!grid) {
                // A heading that stands alone is followed by what is under it.
                if (after) (target.matches('[data-nb-shape="heading"]') ? target.nextElementSibling : target).after(line);
                else target.before(line);
                return;
            }
            if (marked) marked.classList.remove('nb-drop-before', 'nb-drop-after');
            marked = target;
            target.classList.add(after ? 'nb-drop-after' : 'nb-drop-before');
        };
        const shownPeers = () => peers().filter(c => c !== cell && c.getClientRects().length);

        const aim = () => {
            const shown = shownPeers();
            if (!shown.length) return;
            let target = shown.find(c => before(last, c.getBoundingClientRect()));
            if (target) {
                mark(target, false);
                slot = Number(target.dataset.nbIndex);
            } else {
                target = shown[shown.length - 1];
                mark(target, true);
                slot = Number(target.dataset.nbIndex) + 1;
            }
        };

        // Toward rows still out of sight, for as long as the pointer is at that edge.
        const scroll = () => {
            frame = 0;
            const shown = shownPeers();
            if (!shown.length) return;
            const top = pane.querySelector('.nb-bar').getBoundingClientRect().bottom;
            const bottom = pane.getBoundingClientRect().bottom;
            const up = last.clientY < top + EDGE && shown[0].getBoundingClientRect().top < top;
            const down = last.clientY > bottom - EDGE && shown[shown.length - 1].getBoundingClientRect().bottom > bottom;
            if (up === down) return;
            pane.scrollTop += up ? -PACE : PACE;
            aim();
            frame = requestAnimationFrame(scroll);
        };

        const onMove = (ev) => {
            last = ev;
            if (!moving) {
                if (Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < START) return;
                moving = true;
                window.editorSound?.('lift');
                // The handle's hint, shown or still waiting, would be drawn where the
                // hidden handle was.
                window.hideTooltip();
                carried = away();
                carried.forEach(el => el.classList.add('nb-drag-away'));
                if (!grid) unfoldRows = foldRows(pane, cell, peers().filter(c => c !== cell), label(), ev.clientY);
            }
            aim();
            if (!frame) frame = requestAnimationFrame(scroll);
        };
        const stop = (dropped) => {
            document.removeEventListener('pointermove', onMove);
            document.removeEventListener('pointerup', onUp);
            document.removeEventListener('pointercancel', onCancel);
            document.removeEventListener('keydown', onKey, true);
            cancelAnimationFrame(frame);
            line.remove();
            carried.forEach(el => el.classList.remove('nb-drag-away'));
            if (marked) marked.classList.remove('nb-drop-before', 'nb-drop-after');
            const from = Number(cell.dataset.nbIndex);
            const to = slot > from ? slot - 1 : slot;
            const lands = dropped && slot !== null && to !== from && stillOpen();
            if (moving && dropped) window.editorSound?.('drop');
            if (unfoldRows) unfoldRows(!lands);
            if (lands) land(from, to);
        };
        const onUp = () => stop(true);
        const onCancel = () => stop(false);
        // Before the page's own Escape, which would close the Block being dragged.
        const onKey = (ev) => {
            if (ev.key !== 'Escape') return;
            ev.preventDefault();
            ev.stopPropagation();
            stop(false);
        };
        document.addEventListener('pointermove', onMove);
        document.addEventListener('pointerup', onUp);
        document.addEventListener('pointercancel', onCancel);
        document.addEventListener('keydown', onKey, true);
    }

    nb.share({ dragCell });
})();
