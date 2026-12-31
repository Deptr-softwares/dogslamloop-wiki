/**
 * The notebook editor's page navigation, as a reader's page has it: a character's
 * state chips and the page's tab buttons at the top of its column, in the reader's
 * own header and strip, and the shown tab's contents in the right sidebar. Config's
 * Page navigation buttons keeps the chips and the tabs under the bar while the page
 * scrolls. A part of the notebook (notebook.js), which loads first and calls these.
 * @since v1.4
 * @touches .character-header, .character-nav and the contents' look (Layout.css),
 *   followTabStrip, refreshTOC and revealAnchorTarget (page_shell.js), the state chips
 *   (notebook-states.js) and a system page's ✎ (notebook-pages.js), which it places,
 *   window.notebookParts, window.editorUserPage (a User page draws neither)
 * @watch the header is a child of #standard-preview-container, which the page's
 *   drawing does not empty, but a tool or gallery page has neither tabs nor states and
 *   gets none. The contents list is the reader's (#dynamic-toc, through refreshTOC),
 *   whose links scroll the window and write the address: a click on one is taken
 *   before it reaches the link and scrolls the pane instead
 * @see docs/notebook-editor.md
 */
(function () {
    'use strict';

    const nb = window.notebookParts;
    const { byId, make, isCharacter, isSystem, pageKind } = nb;

    const pane = () => document.querySelector('.live-preview-pane');

    // The reader's header for the states and the tabs, made once.
    let head = null;
    // While the side by side is up it hides the page, so the header goes above it, in a
    // column of the page's own width.
    let diffHome = null;

    function header() {
        const page = byId('standard-preview-container');
        if (!page) return null;
        if (!head) {
            head = make('header', { id: 'nb-page-nav', class: 'character-header nb-page-nav' });
            if (isCharacter()) head.appendChild(make('div', { id: 'nb-state-bar', class: 'character-mode-bar' }));
            const strip = make('nav', { id: 'nb-tab-nav', class: 'character-nav', 'aria-label': 'Page tabs' });
            strip.appendChild(make('div', { class: 'sub-tabs-list', role: 'tablist', 'aria-label': 'Page tabs' }));
            head.appendChild(strip);
            window.followTabStrip(strip);
        }
        const diff = byId('diff-view-container');
        if (diff) {
            if (!diffHome) diffHome = make('div', { class: 'main-content-area nb-diff-nav' });
            if (diffHome.nextElementSibling !== diff) diff.before(diffHome);
            if (head.parentElement !== diffHome) diffHome.appendChild(head);
        } else {
            if (diffHome) diffHome.remove();
            if (head.parentElement !== page) page.prepend(head);
        }
        return head;
    }

    // A tab's button as the reader's page draws it. Its role, aria-selected and Tab stop
    // follow .active (the tab strips' watcher in site_utils.js).
    function tabButton(choice) {
        const button = make('button', { type: 'button', class: 'btn-manga btn-manga-slanted', 'data-nb-show-tab': choice.id });
        const inner = make('div', { class: 'btn-manga-content' });
        inner.appendChild(make('span', { class: 'btn-manga-text' }, choice.label));
        button.appendChild(inner);
        return button;
    }

    // The tab buttons as the tabs are now, with the shown one marked. Drawn again only
    // when the tabs themselves changed, so the focus stays on the button pressed.
    function paintTabs() {
        paintContents();
        // A tool or gallery page is one page.
        if (!isCharacter() && !isSystem()) return;
        if (!header()) return;
        const choices = nb.tabChoices();
        // A system page with no tabs has its + Add Tab on the page instead. A User page is
        // one page, its one tab never named or added to (editor-user-page.js).
        head.hidden = !choices.length || !!window.editorUserPage;
        const list = head.querySelector('#nb-tab-nav > [role="tablist"]');
        const drawn = Array.from(list.children).map(b => `${b.dataset.nbShowTab}|${b.textContent}`).join('\n');
        if (drawn !== choices.map(c => `${c.id}|${c.label}`).join('\n')) {
            list.replaceChildren(...choices.map(tabButton));
        }
        Array.from(list.children).forEach(b => b.classList.toggle('active', b.dataset.nbShowTab === nb.shownTab()));
        // A system page's ✎, after its tabs: the same element each time, which the row
        // it opens hands the focus back to.
        if (isSystem() && !window.editorUserPage) {
            const edit = nb.tabEditButton();
            if (edit.parentElement !== byId('nb-tab-nav')) byId('nb-tab-nav').appendChild(edit);
        }
        if (isCharacter()) nb.paintStates();
    }

    // The bar's height, which the stuck navigation and the contents sit under.
    function startNav() {
        const scroller = pane();
        const bar = scroller && scroller.querySelector('.nb-bar');
        if (!bar) return;
        const measure = () => {
            // Exact, not offsetHeight's whole pixels: Firefox draws the bar a fraction taller.
            scroller.style.setProperty('--nb-bar-height', `${bar.getBoundingClientRect().height}px`);
            scroller.style.setProperty('--nb-pane-height', `${scroller.clientHeight}px`);
        };
        const sizes = new ResizeObserver(measure);
        sizes.observe(bar);
        sizes.observe(scroller);
        measure();
    }

    // --- The contents ---

    // The reader's right sidebar with its contents list, in place of the empty one the
    // page is drawn beside. A gallery page has no headings, and none.
    function contents() {
        if (pageKind() === 'gallery') return null;
        let side = document.querySelector('.live-preview-pane .nb-toc');
        if (side) return side;
        const main = document.querySelector('.live-preview-pane > .main-content');
        if (!main) return null;
        const label = isCharacter() ? 'On this tab' : 'On this page';
        side = make('aside', { class: 'local-sidebar-right nb-toc', 'aria-label': label });
        const title = make('div', { class: 'sidebar-tab-header' });
        title.appendChild(make('div', { class: 'sidebar-master-title' }, label));
        side.append(title, make('ul', { class: 'toc-list', id: 'dynamic-toc' }));
        side.addEventListener('click', onContentsClick, true);
        main.appendChild(side);
        return side;
    }

    // Once a frame, after whatever drew the page or changed it.
    let contentsQueued = false;
    function paintContents() {
        if (contentsQueued || !contents()) return;
        contentsQueued = true;
        requestAnimationFrame(() => {
            contentsQueued = false;
            window.refreshTOC();
        });
    }

    // In the capture phase, so the link's own handler (the reader's jump) never runs.
    function onContentsClick(e) {
        const link = e.target.closest('a[href^="#"]');
        if (!link) return;
        e.preventDefault();
        e.stopPropagation();
        jumpTo(link.getAttribute('href').slice(1));
    }

    // The heading into view under the bar, and under the stuck navigation when it is,
    // with whatever folds or shuts it opened first.
    function jumpTo(id) {
        const target = byId(id);
        const scroller = pane();
        if (!target || !scroller) return;
        nb.showFoldersAround(target);
        nb.showAround(target);
        window.revealAnchorTarget(target);
        // Where the stuck navigation will sit once the pane has scrolled, not where it is.
        const stuck = head && head.isConnected && !head.hidden && getComputedStyle(head).position === 'sticky' ? head.offsetHeight : 0;
        const under = scroller.querySelector('.nb-bar').getBoundingClientRect().bottom + stuck;
        const top = scroller.scrollTop + target.getBoundingClientRect().top - under - 16;
        scroller.scrollTo({ top: Math.max(0, top), behavior: window.scrollMotion() });
    }

    nb.share({ paintTabs, startNav, paintContents });
})();
