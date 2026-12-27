/**
 * Folding in the notebook editor: an arrow beside each Block, move and entry folds it
 * to one line (a Block or a move to its type and name, an entry to its heading), and
 * Fold all and Unfold all in the bar's Tools. A part of the notebook (notebook.js),
 * which loads first and calls these.
 * @since v1.4
 * @touches window.notebookParts: the lists of every other part (blockSections, movesOf,
 *   entryKinds), read to keep the folds through an Undo
 * @watch a fold is only this editor's view: it is kept by the Block, move or entry
 *   itself, never in the page's data, so it is gone on a reload. What is drawn again
 *   gets its arrow from dressFold, which puts the fold back. The arrow is out of the
 *   flow with no place of its own (notebook.css), so a page with nothing folded keeps
 *   a reader's layout
 * @see docs/notebook-editor.md
 */
(function () {
    'use strict';

    const nb = window.notebookParts;
    const { make, blockSections, movesOf } = nb;

    // Whether each was folded or shown by hand. One never touched has no entry.
    const folds = new WeakMap();
    // What each arrow folds: { thing, holder, noun, startsShut }.
    const arrows = new WeakMap();

    function isFolded({ thing, startsShut }) {
        return folds.has(thing) ? folds.get(thing) : startsShut;
    }

    function paint(arrow) {
        const it = arrows.get(arrow);
        const shut = isFolded(it);
        it.holder.classList.toggle('nb-shut', shut);
        // notebook.css draws ▾ or ▸ from this, so a cell's text stays the Block's own.
        arrow.setAttribute('aria-expanded', String(!shut));
        arrow.setAttribute('aria-label', `${shut ? 'Show' : 'Fold'} this ${it.noun}`);
    }

    /**
     * Puts the arrow of `thing` (a Block, a move or an entry) at the start of `host`,
     * once, and folds `holder` if it is folded. `startsShut`, what it is until it is
     * folded or shown by hand.
     */
    function dressFold(holder, thing, noun, { host = holder, startsShut = false } = {}) {
        let arrow = host.querySelector(':scope > .nb-fold');
        if (!arrow) {
            // Not a Tab stop of its own: the arrow keys fold what is focused.
            arrow = make('button', { type: 'button', class: 'nb-fold', tabindex: '-1' });
            host.prepend(arrow);
        }
        arrows.set(arrow, { thing, holder, noun, startsShut });
        paint(arrow);
    }

    function setFold(arrow, shut) {
        folds.set(arrows.get(arrow).thing, shut);
        paint(arrow);
    }

    const toggleFold = (arrow) => setFold(arrow, !isFolded(arrows.get(arrow)));

    // Shows every folded Block, move or entry that holds `el`, so it can be jumped to.
    function showAround(el) {
        document.querySelectorAll('.live-preview-pane .nb-fold').forEach(arrow => {
            const it = arrows.get(arrow);
            if (it && it.holder.contains(el) && isFolded(it)) setFold(arrow, false);
        });
    }

    // For what is about to open, whose arrow may not be drawn.
    const unfold = (thing) => folds.set(thing, false);

    // What holds arrows of its own: a Block with Blocks in it, a move, an entry, and the
    // Blocks after a heading that stands alone (a Combos group's).
    const HOLDERS = '.nb-cell, [data-nb-unit], [data-nb-shape="heading"] + *';

    // On the tab shown. Folding takes the outermost only, so what opens again is as it
    // was inside; showing takes everything.
    function foldAll(shut) {
        document.querySelectorAll('.live-preview-pane .nb-fold').forEach(arrow => {
            if (arrow.closest('#standard-preview-container > .hidden')) return;
            const { holder } = arrows.get(arrow);
            if (shut && holder.parentElement.closest(HOLDERS)) return;
            setFold(arrow, shut);
        });
    }

    // ← and → on a focused Block, move or heading fold and show it. Returns whether one
    // did.
    function foldKey(e) {
        if (!['ArrowLeft', 'ArrowRight'].includes(e.key) || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return false;
        const arrow = e.target.matches('.nb-cell, .nb-head') && e.target.querySelector(':scope > .nb-fold');
        if (!arrow) return false;
        e.preventDefault();
        setFold(arrow, e.key === 'ArrowLeft');
        return true;
    }

    const lists = () => [
        ...blockSections().map(s => [s.key, s.list() || []]),
        ...(window.FRAME_MOVE_CATEGORIES || []).map(tab => [`moves-${tab}`, movesOf(tab)]),
        ...nb.entryKinds().map(kind => [kind.field, kind.list() || []]),
    ];

    // Before an Undo puts new objects in place: each keeps its fold by what it holds, or
    // by its place where that is what changed. Returns what folds the new ones.
    function keepFolds() {
        const kept = new Map();
        const names = (key, list, i) => [`${key}|${JSON.stringify(list[i])}`, `${key}|${i} of ${list.length}`];
        lists().forEach(([key, list]) => list.forEach((thing, i) => {
            if (thing && folds.has(thing)) names(key, list, i).forEach(name => kept.set(name, folds.get(thing)));
        }));
        return () => lists().forEach(([key, list]) => list.forEach((thing, i) => {
            const name = names(key, list, i).find(n => kept.has(n));
            if (thing && name) folds.set(thing, kept.get(name));
        }));
    }

    nb.share({ dressFold, toggleFold, unfold, showAround, foldAll, foldKey, keepFolds });
})();
