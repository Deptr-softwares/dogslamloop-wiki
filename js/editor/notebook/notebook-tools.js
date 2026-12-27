/**
 * The notebook editor's tools: a Tools dropdown in its bar with today's Find &
 * Replace, View Diff, Manual of Style, House Style and Tour, and the notebook's Fold
 * all and Unfold all (notebook-folds.js), an Exit Diff button in its place while the
 * side by side is up, the Media button, and a Feedback link for testers.
 * Each tool but the folds is today's own; this part opens it. A part of the notebook
 * (notebook.js), which loads first and calls these.
 * @since v1.3
 * @touches toggleDiffMode, showEditorSideBySide and window.isDiffModeActive
 *   (editor-sync.js), openFindReplace (editor-find-replace.js), openMediaLibrary
 *   (editor-media.js), openStyleManual and
 *   replayEditorTutorial (editor-tutorial.js), openHouseStyle and
 *   PAGE_CONFIG_PAGE_TYPES (editor-config.js), window.currentSystemTabIdx,
 *   window.notebookParts
 * @watch the dropdown is a list of actions, so it reads "Tools" again after each pick.
 *   The side by side draws the tab the current editor has open, so the notebook's tab
 *   is handed to it first (currentEditorTabId, or currentSystemTabIdx on a system page)
 * @see docs/notebook-editor.md
 */
(function () {
    'use strict';

    const nb = window.notebookParts;
    const { byId, make, pageKind, isSystem, data, closeAny, shownTab } = nb;

    // Where a tester tells the owner what they found.
    const FEEDBACK_URL = 'https://tally.so/r/M1Ard8';

    // `here` leaves a tool out of the pages it has nothing for. A gallery page's items
    // are their pictures, with nothing to fold.
    const folds = () => pageKind() !== 'gallery';
    const TOOLS = [
        { id: 'find', label: 'Find & Replace', run: () => window.openFindReplace() },
        { id: 'fold', label: 'Fold all', run: () => nb.foldAll(true), here: folds },
        { id: 'unfold', label: 'Unfold all', run: () => nb.foldAll(false), here: folds },
        { id: 'diff', label: 'View Diff', run: () => toggleDiff() },
        { id: 'mos', label: 'Manual of Style', run: () => window.openStyleManual() },
        { id: 'house', label: 'House Style', run: () => window.openHouseStyle(),
            here: () => window.PAGE_CONFIG_PAGE_TYPES.includes(pageKind()) },
        { id: 'tour', label: 'Tour', run: () => window.replayEditorTutorial() },
    ];

    // The dropdown and Exit Diff, for the bar to place after Undo and Redo.
    function toolsPicker() {
        const select = make('select', { id: 'nb-tool-menu', class: 'editor-select nb-tool-menu', 'aria-label': 'Tools' });
        const title = make('option', { value: '', disabled: '' }, 'Tools');
        select.append(title, ...TOOLS.filter(t => !t.here || t.here()).map(t => make('option', { value: t.id }, t.label)));
        select.value = '';
        select.addEventListener('change', () => pick(select.value));
        const exit = make('button', {
            type: 'button', id: 'nb-exit-diff', class: 'btn-sys btn-sys-purple btn-purple-fill nb-bar-btn',
            'data-tip': 'Back to the page',
        }, 'Exit Diff');
        exit.hidden = true;
        exit.addEventListener('click', () => toggleDiff());
        return [select, exit];
    }

    async function pick(value) {
        byId('nb-tool-menu').value = '';
        const chosen = TOOLS.find(t => t.id === value);
        if (!chosen) return;
        // What is open goes into the page first, so the tool reads it.
        closeAny();
        await chosen.run();
    }

    function handTabOver() {
        if (isSystem()) window.currentSystemTabIdx = Math.max(0, (data().tabs || []).findIndex(t => t.tabId === shownTab()));
    }

    // Exit Diff stands in Tools' place, as EXIT DIFF does in VIEW DIFF's today.
    async function toggleDiff() {
        handTabOver();
        await window.toggleDiffMode();
        const on = !!window.isDiffModeActive;
        byId('nb-exit-diff').hidden = !on;
        document.querySelector('.nb-bar').classList.toggle('nb-diff-on', on);
        // The tab buttons go above the side by side, which hides the page, and back.
        nb.paintTabs();
    }

    // While the side by side is up it follows the tab shown and the page as changed.
    function diffFollows() {
        if (!window.isDiffModeActive) return;
        handTabOver();
        window.showEditorSideBySide();
    }

    // What is open stays open, so a link copied in the library can be pasted into it.
    function mediaButton() {
        const button = make('button', {
            type: 'button', id: 'nb-media', class: 'btn-sys btn-sys-blue nb-bar-btn', 'data-tip': 'Open the Media Library',
        }, 'Media');
        button.addEventListener('click', () => window.openMediaLibrary());
        return button;
    }

    function feedbackLink() {
        return make('a', {
            id: 'nb-feedback', class: 'btn-sys btn-sys-regular nb-bar-btn', href: FEEDBACK_URL,
            target: '_blank', rel: 'noopener', 'data-tip': 'Tell us what you found in the new editor',
        }, 'Feedback');
    }

    nb.share({ toolsPicker, mediaButton, feedbackLink, diffFollows });
})();
