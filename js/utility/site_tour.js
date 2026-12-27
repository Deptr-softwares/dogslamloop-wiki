/**
 * A guided tour: each step spotlights one part of the page, or none, with a box of
 * text, and the steps are a run of Blocks cut at its h3 headings. The editor's tour
 * (editor-tutorial.js) and the Frame Counter's (frame_counter.js) draw through it.
 * @since v0.19 as part of editor-tutorial.js, its own file v1.4
 * @touches stripStyleShortcodes (character_tabs.js), applyInternalStyling
 *   (format_tags.js), scrollMotion (site_utils.js); its look is
 *   style/site-tour.css
 * @watch one tour at a time. A step's heading picks its spotlight from the map it is
 *   given, by its words (tags stripped, lowercased), so reordering the Blocks cannot
 *   re-point one; a step with no target on the page is drawn centred. Images, videos
 *   and dividers are left out of a step. Every word goes in as text, then is styled.
 * @see docs/editor.md
 */

(function () {
    'use strict';

    // Tags are styled after this is in the page: escaped text in, styled markup out.
    // A tour about writing must never show a raw [b].
    const stripCodes = (v) => window.stripStyleShortcodes(v).trim();
    const blockText = (b) => (Array.isArray(b.content) ? b.content.join(' ') : String(b.content || ''));

    /**
     * Blocks cut into steps at their h3 headings: { title, selector, body }, the
     * selector from `spotlights` by the heading's words, and the body a list of
     * { kind: 'h4' | 'p', text } and { kind: 'list', items }. A step with no text is
     * left out.
     */
    window.tourSteps = function (blocks, spotlights = {}) {
        const out = [];
        let current = null;

        for (const block of (blocks || [])) {
            if (!block || typeof block !== 'object') continue;

            if (block.type === 'heading' && (block.size === 'h3' || !block.size)) {
                const title = stripCodes(blockText(block));
                if (!title) continue;
                current = { title, selector: spotlights[title.toLowerCase()] || null, body: [] };
                out.push(current);
                continue;
            }
            if (!current) continue;

            // An h4 stays inside its step.
            if (block.type === 'heading') {
                current.body.push({ kind: 'h4', text: stripCodes(blockText(block)) });
            } else if (block.type === 'paragraph') {
                const text = blockText(block);
                if (text.trim()) current.body.push({ kind: 'p', text });
            } else if (block.type === 'list') {
                const items = (block.items || []).map(i => String(i || '')).filter(i => i.trim());
                if (items.length) current.body.push({ kind: 'list', items });
            }
            // Images, videos and dividers: the screenshots are of the page the tour
            // stands in front of.
        }

        return out.filter(s => s.body.length);
    };

    let tour = null;    // { steps, at, overlay }

    /** Moves the cut-out over the step's target, or hides it when there is none. */
    function positionSpotlight() {
        if (!tour) return;
        const step = tour.steps[tour.at];
        const hole = tour.overlay.querySelector('.tutorial-hole');
        // The first one drawn: offsetParent is null for display:none.
        const target = step.selector
            ? Array.from(document.querySelectorAll(step.selector)).find(el => el.offsetParent !== null) || null
            : null;

        if (!target) {
            hole.classList.add('hidden');
            tour.overlay.classList.add('is-centred');
            return;
        }

        const r = target.getBoundingClientRect();
        const pad = 6;
        hole.classList.remove('hidden');
        tour.overlay.classList.remove('is-centred');
        hole.style.top = `${r.top - pad}px`;
        hole.style.left = `${r.left - pad}px`;
        hole.style.width = `${r.width + pad * 2}px`;
        hole.style.height = `${r.height + pad * 2}px`;

        target.scrollIntoView({ block: 'nearest', behavior: window.scrollMotion() });
    }

    const el = (tag, cls, text) => {
        const node = document.createElement(tag);
        if (cls) node.className = cls;
        if (text !== undefined) node.textContent = text;
        return node;
    };
    const action = (cls, what, text) => {
        const b = el('button', `btn-sys ${cls}`, text);
        b.type = 'button';
        b.dataset.tutorial = what;
        return b;
    };
    const partOf = (part) => {
        if (part.kind === 'h4') return el('h4', 'tutorial-subheading', part.text);
        if (part.kind === 'p') return el('p', 'strategy-paragraph', part.text);
        const list = el('ul', 'wiki-block-list');
        part.items.forEach(item => list.appendChild(el('li', '', item)));
        return list;
    };

    function render() {
        const { steps, at, overlay } = tour;
        const step = steps[at];
        const box = overlay.querySelector('.tutorial-box');

        const body = el('div', 'tutorial-body');
        body.append(...step.body.map(partOf));
        const back = action('btn-sys-regular', 'back', 'BACK');
        back.disabled = at === 0;
        const right = el('div', 'tutorial-actions-right');
        right.append(back, action('btn-sys-green', 'next', at === steps.length - 1 ? 'DONE' : 'NEXT'));
        const actions = el('div', 'tutorial-actions');
        actions.append(action('btn-sys-regular', 'skip', 'SKIP'), right);
        box.replaceChildren(el('div', 'tutorial-progress', `Step ${at + 1} of ${steps.length}`), el('h3', 'tutorial-title', step.title), body, actions);

        // The Blocks' text carries tags, and this surface must not show them raw.
        if (typeof window.applyInternalStyling === 'function') window.applyInternalStyling();

        positionSpotlight();
        const next = box.querySelector('[data-tutorial="next"]');
        if (next && typeof next.focus === 'function') next.focus();
    }

    function close() {
        if (!tour) return;
        tour.overlay.remove();
        tour = null;
        window.removeEventListener('resize', positionSpotlight);
        window.removeEventListener('scroll', positionSpotlight, true);
        document.removeEventListener('keydown', onKeydown);
    }

    function onKeydown(e) {
        if (!tour) return;
        // A box over the tour has the keys: its Escape closes the box alone.
        if (document.querySelector('dialog[open]')) return;
        if (e.key === 'Escape') { close(); return; }
        if (e.key === 'ArrowRight') { e.preventDefault(); step(1); }
        if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
    }

    function step(delta) {
        const nextAt = tour.at + delta;
        if (nextAt < 0) return;
        if (nextAt >= tour.steps.length) { close(); return; }
        tour.at = nextAt;
        render();
    }

    /**
     * Opens a tour of `steps` (window.tourSteps); false when one is open already or
     * there is nothing to show.
     * @param {{id: string, label: string}} opts the overlay's id and its name for a
     *   screen reader
     */
    window.startTour = function (steps, { id, label }) {
        if (tour || !steps || !steps.length) return false;

        const overlay = document.createElement('div');
        overlay.className = 'tutorial-overlay';
        overlay.id = id;
        overlay.setAttribute('role', 'dialog');
        overlay.setAttribute('aria-modal', 'true');
        overlay.setAttribute('aria-label', label);
        overlay.append(el('div', 'tutorial-hole hidden'), el('div', 'tutorial-box'));

        // Opens paused if a box is up: a tour that waited on a fetch can arrive on top
        // of one opened meanwhile.
        if (document.querySelector('dialog.site-dialog[open]')) overlay.classList.add('is-paused');

        document.body.appendChild(overlay);
        tour = { steps, at: 0, overlay };

        // Delegated: the box is redrawn per step.
        overlay.addEventListener('click', (e) => {
            const action = e.target.closest('[data-tutorial]');
            if (!action) return;
            const what = action.getAttribute('data-tutorial');
            if (what === 'skip') close();
            if (what === 'back') step(-1);
            if (what === 'next') step(1);
        });

        window.addEventListener('resize', positionSpotlight);
        // Capture: a scrolling pane, not the window, would leave the cut-out behind.
        window.addEventListener('scroll', positionSpotlight, true);
        document.addEventListener('keydown', onKeydown);

        render();
        return true;
    };

    /** Whether a tour is open. */
    window.tourOpen = () => !!tour;

    /**
     * Steps out of the way for a box and back afterwards. True if it paused
     * something, so the caller owes a resume.
     */
    window.pauseTour = function () {
        if (!tour || tour.overlay.classList.contains('is-paused')) return false;
        tour.overlay.classList.add('is-paused');
        return true;
    };

    window.resumeTour = function () {
        if (!tour) return false;
        tour.overlay.classList.remove('is-paused');
        // The page may have moved behind the box.
        positionSpotlight();
        return true;
    };
})();
