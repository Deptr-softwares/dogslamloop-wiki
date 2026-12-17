/**
 * The notebook editor, which edit.html and the Editor Playground open unless Config's
 * Use Legacy Editor is ticked: the page drawn full width
 * by the reader's own renderer, each Block and each move's Skill Card a cell, a
 * Block inside a box (an Accordion, a Section Box, a Combo Card) among them.
 * Clicking a Block opens its form in its place (the Block editor's own, over that
 * one Block), or a box on itself, with its tools on its top edge, and closing it
 * draws the Block again.
 * Edits go straight into the page's data, so nothing waits for a Sync. This file
 * draws the page and runs the Blocks, Undo, the tabs, the bar and every click and
 * key; the moves (notebook-moves.js) and the open move's card (notebook-move-card.js),
 * the boxes opened on themselves (notebook-boxes.js),
 * the entries (notebook-entries.js), the
 * profile card and Playstyle (notebook-forms.js), the open profile card
 * (notebook-profile.js), the Combo List and Tech List rows (notebook-tables.js), a
 * character's states (notebook-states.js), a system page's tabs (notebook-pages.js),
 * the bar's tools (notebook-tools.js) and selecting, cutting, copying and pasting
 * Blocks (notebook-select.js) are parts of their own, loaded after it.
 * @since v1.3
 * @touches window.currentEditorDescData and currentEditorFrameData (written
 *   directly), loadPageDescriptions, populateTextSection, drawBlockInto,
 *   drawBlockListInto, blockGroupOf, bindDrawnBlocks, consolidateTabContributors
 *   and window.previewBlockAnchor (page_render.js); loadMoveSection
 *   (skill_card.js); renderToolPage and drawToolPageBlocks (tool_page.js);
 *   renderGalleryPage (gallery.js); initStrategyBlockBuilder, currentStrategyBlocks,
 *   ADD_BLOCK_GROUPS and blockSummary (editor-blocks.js); the folder helpers
 *   (editor-folders.js); saveLocalDraft (editor-drafts.js); window.editorPlayground;
 *   the Workspace header's page buttons (edit.html), window.currentEditorPageName
 *   and interceptedTicketData (editor-core.js);
 *   window.notebookParts, which it makes and the parts add to
 * @watch one Block, move, heading, form or row is open at a time, and its form is the only one
 *   on the page: the Workspace's is emptied when the notebook starts, since both
 *   would own #block-list. A cell's place in its list is its data-nb-index, and the
 *   cells of a list are always in the list's order: every change that moves a Block
 *   moves its cell and calls bindSection, every change that moves a move calls
 *   bindMoves, and every change that moves an entry draws its tab again. The parts
 *   read this file's helpers when they load, so it loads first.
 * @see docs/notebook-editor.md
 */
(function () {
    'use strict';

    // What this file and its parts share: each adds what the others call, through
    // share(), which refuses a name already taken. The parts load in either order, so
    // a name shared twice would otherwise go to whichever loaded last.
    const nb = window.notebookParts = {
        share(parts) {
            Object.keys(parts).forEach(name => {
                if (name in nb) throw new Error(`[Notebook] ${name} is shared twice.`);
            });
            Object.assign(nb, parts);
        },
    };

    const HOST_ID = 'nb-cell-editor';
    const HISTORY_LIMIT = 50;
    // A click on these does what it does on the page; anywhere else in a cell opens
    // it, a clip included (its own buttons are buttons). An accordion's title is not
    // one: shut, it is all of the Block there is to click.
    const CELL_CONTROLS = 'button, summary:not(.wiki-accordion-summary), input, select, textarea, label, iframe, '
        + '[role="button"], [data-player-toggle], [data-sbox-tab]';

    let open = null; // a Block: { cell, section, index }
    let currentTab = null;
    const history = { states: [], at: -1 };
    // Open folders, by section and name: every folder starts shut, as the Workspace's.
    const openFolders = new Set();
    const drawnFrameTabs = new Set();

    const byId = (id) => document.getElementById(id);
    // 'character', 'system', 'tool' or 'gallery': the kinds the notebook opens.
    const pageKind = () => window.currentEditorPageType || 'character';
    const isSystem = () => pageKind() === 'system';
    const isCharacter = () => pageKind() === 'character';
    const data = () => window.currentEditorDescData || {};
    const frame = () => window.currentEditorFrameData || {};
    const clone = (value) => JSON.parse(JSON.stringify(value));
    const isMoveTab = (id) => (window.FRAME_MOVE_CATEGORIES || []).includes(id);
    const movesOf = (tab) => frame()[tab] || [];
    const ownMoves = (tab) => (Array.isArray(frame()[tab]) ? frame()[tab] : (frame()[tab] = []));
    const moveCells = (tab) => {
        const box = byId(`tab-${tab}`);
        return box ? Array.from(box.querySelectorAll(':scope > .nb-move')) : [];
    };

    // The Block lists the notebook edits, read from the data each time: an Undo puts
    // new arrays in place. own() makes the list when a first Block goes in. A move's
    // list is `blank`: the reader draws nothing for a move that has none. Each is
    // followed by the lists inside its Blocks, and theirs.
    function blockSections() {
        const withInner = (sections) => sections.flatMap(s => [s, ...withInner((s.list() || []).flatMap((b, i) => innerSections(s, i)))]);
        return withInner(topSections());
    }

    // The lists inside a Block (an Accordion's, a Section Box's introduction and each
    // section's, a Combo Card's write-up or each of its sections'), each with where the
    // reader draws it inside the Block's cell. One drawn empty may have no box there.
    function innerLists(block) {
        if (!block) return [];
        const sections = Array.isArray(block.sections) ? block.sections : [];
        if (block.type === 'accordion') return [{ path: ['content'], find: ':scope > .wiki-accordion-wrapper > details > .wiki-accordion-body' }];
        if (block.type === 'sectionedbox') {
            return [{ path: ['intro'], find: ':scope > .sbox > .sbox-intro' }].concat(sections.map((s, i) => (
                { path: ['sections', i, 'content'], find: `:scope > .sbox > [data-sbox-panel="${i}"]` })));
        }
        if (block.type !== 'theorybox') return [];
        if (!block.multiSections || !sections.length) return [{ path: ['content'], find: ':scope > .theorybox > .theorybox-body' }];
        return sections.map((s, i) => (
            { path: ['sections', i, 'content'], find: `:scope > .theorybox-sections > [data-sbox-panel="${i}"] > .theorybox > .theorybox-body` }));
    }

    // A list inside the Block at `index` of `parent`, as a section: its key names the
    // way to it, its list is read through the parent each time, and drawing it again
    // draws the Block holding it.
    function innerSections(parent, index) {
        return innerLists((parent.list() || [])[index]).map(({ path, find }) => {
            const field = path[path.length - 1];
            const holder = () => path.slice(0, -1).reduce((node, step) => (node ? node[step] : null), (parent.list() || [])[index]);
            return {
                key: `${parent.key}>${index}>${path.join('.')}`, inner: true, parent, index,
                tabEl: parent.tabEl, context: parent.context, title: '',
                list: () => (holder() || {})[field],
                own: () => {
                    const h = holder();
                    return Array.isArray(h[field]) ? h[field] : (h[field] = []);
                },
                box: () => {
                    const cell = cellsOf(parent)[index];
                    return cell ? cell.querySelector(find) : null;
                },
                redraw: () => redrawCellAt(parent, index),
            };
        });
    }

    function topSections() {
        const d = data();
        if (isSystem()) {
            return (d.tabs || []).flatMap((tab, t) => (tab.sections || []).map((sec, s) => ({
                key: `sys-${t}-${s}`, tabEl: `tab-${tab.tabId}`, containerId: `system-${tab.tabId}-sec-${s}`,
                title: '', context: 'system-content',
                list: () => sec.blocks,
                own: () => (Array.isArray(sec.blocks) ? sec.blocks : (sec.blocks = [])),
            })));
        }
        if (pageKind() === 'tool') {
            // A tool page's intro and notes, each drawn again as the page draws it.
            return ['intro', 'notes'].map(key => ({
                key, containerId: `tool-${key}`, tabEl: '', title: '', context: '',
                list: () => d[key],
                own: () => (Array.isArray(d[key]) ? d[key] : (d[key] = [])),
                redraw: () => {
                    const box = byId(`tool-${key}`);
                    withCells(() => window.drawToolPageBlocks(box, d[key] || []));
                    hydrate(box);
                    bindSection(sectionByKey(key));
                    return true;
                },
            }));
        }
        if (!isCharacter()) return [];
        const field = (name) => ({
            list: () => d[name],
            own: () => (Array.isArray(d[name]) ? d[name] : (d[name] = [])),
        });
        const overview = [
            { key: 'overview', containerId: 'overview-text-subnode', title: 'Character Overview', ...field('overview') },
            { key: 'strategy', containerId: 'overview-strategy-subnode', title: 'General Strategy', ...field('strategy') },
            ...(d.extras || []).map((extra, i) => ({
                key: `extra-${i}`, containerId: `overview-extra-${i}`, title: extra.title,
                list: () => extra.content,
                own: () => (Array.isArray(extra.content) ? extra.content : (extra.content = [])),
            })),
        ].map(s => ({ ...s, tabEl: 'tab-overview', context: '' }));
        // An entry's Blocks, in the box the reader drew for them. A custom tab's are the
        // Overview's above.
        const entries = nb.entryKinds().filter(kind => ['card', 'heading'].includes(kind.shape) && !kind.rows).flatMap(kind => {
            const units = kind.units();
            return (kind.list() || []).map((entry, i) => {
                const box = units[i] && kind.box(units[i]);
                return {
                    key: `${kind.field}-${i}`, containerId: box ? box.id : '', title: '',
                    tabEl: `tab-${kind.tab}`, context: kind.context, redraw: () => kind.redrawBlocks(i),
                    list: () => entry.content,
                    own: () => (Array.isArray(entry.content) ? entry.content : (entry.content = [])),
                };
            });
        });
        // A document tab's introduction (Read First), drawn only once it has a Block.
        const intros = nb.entryKinds().filter(kind => kind.intro).map(kind => ({
            key: kind.intro.field, containerId: `${kind.tab}-intro-content`, title: '',
            tabEl: `tab-${kind.tab}`, context: kind.tab,
            redraw: () => nb.drawEntryTab(kind), ...field(kind.intro.field),
        }));
        const strategies = () => d.moveStrategies || (d.moveStrategies = {});
        const moves = [...drawnFrameTabs].flatMap(tab => movesOf(tab).map(move => ({
            key: `move-${move.id}`, containerId: `strategy-${move.id}`, title: 'Move Overview and Strategy',
            tabEl: `tab-${tab}`, context: 'move-strategy', blank: true,
            list: () => (d.moveStrategies || {})[move.id],
            own: () => (Array.isArray(strategies()[move.id]) ? strategies()[move.id] : (strategies()[move.id] = [])),
        })));
        return [...overview, ...entries, ...intros, ...moves];
    }

    const sectionByKey = (key) => blockSections().find(s => s.key === key) || null;
    const boxOf = (section) => (section.box ? section.box() : byId(section.containerId));
    // The list's own cells: one inside a Block of it is a cell of the list in there.
    const cellsOf = (section) => {
        const box = boxOf(section);
        if (!box) return [];
        return Array.from(box.querySelectorAll('.nb-cell')).filter(cell => {
            const outer = cell.parentElement.closest('.nb-cell');
            return !outer || !box.contains(outer);
        });
    };

    // A Block that draws nothing (an author credit, an empty combo) shows this.
    function cellLabel(block) {
        const summary = typeof window.blockSummary === 'function' ? window.blockSummary(block) : '';
        return window.blockTypeLabel(block.type) + (summary ? `: ${summary}` : '');
    }

    // page_render.js calls this for each Block of every list while the notebook draws,
    // a list inside a Block included. A grouped Block is drawn again with its section,
    // which holds its wrapper.
    function cellAnchor(html, index, block) {
        return `<div class="nb-cell" tabindex="0" data-nb-index="${Number(index)}"`
            + ` data-nb-label="${window.escapeHtml(cellLabel(block))}"${window.blockGroupOf(block) ? ' data-nb-grouped' : ''}>`
            + `${html}</div>`;
    }

    function withCells(draw) {
        const prior = window.previewBlockAnchor;
        window.previewBlockAnchor = cellAnchor;
        try {
            return draw();
        } finally {
            if (prior) window.previewBlockAnchor = prior;
            else delete window.previewBlockAnchor;
        }
    }

    // What the reader's page does after it draws, for what the notebook drew again.
    function hydrate(root) {
        window.bindDrawnBlocks(root);
        if (typeof window.applyInternalStyling === 'function') window.applyInternalStyling();
        if (typeof window.renderMathIfAny === 'function') window.renderMathIfAny(root);
    }

    // The tab's one list of credits, as the reader builds it: every list of the tab
    // drawn in a document that loads nothing, and gathered there.
    function refreshFooter(section) {
        refreshTabFooter(section.tabEl);
    }

    function refreshTabFooter(tabEl) {
        const tab = byId(tabEl);
        if (!tab) return;
        const scratch = document.implementation.createHTMLDocument('');
        // A list's drawing holds the lists inside its Blocks.
        blockSections().filter(s => s.tabEl === tabEl && !s.inner).forEach(s => {
            const holder = scratch.createElement('div');
            scratch.body.appendChild(holder);
            window.drawBlockListInto(holder, s.list() || [], s.context);
        });
        window.consolidateTabContributors(scratch.body);
        tab.querySelectorAll(':scope > .tab-contributors-footer').forEach(f => f.remove());
        const fresh = scratch.body.querySelector('.tab-contributors-footer');
        if (fresh) tab.appendChild(document.adoptNode(fresh));
    }

    // The whole page, through the reader's own drawing, each top-level Block of an
    // editable list in a cell and each move's Skill Card in one. Lists the notebook
    // does not edit lose their cells. Given the editor's data, loadPageDescriptions
    // draws before its first wait, so the cells end there; a move's Blocks, which it
    // draws 300ms later without them, are drawn again once it has.
    async function drawPage() {
        for (const tab of drawnFrameTabs) await window.loadMoveSection(window.currentEditorCharId, tab, null, 'character');
        await withCells(() => drawContent(window.currentEditorCharId));
        if (drawnFrameTabs.size && window.moveStrategiesDrawn) await window.moveStrategiesDrawn;
        dropStrayCells(document.querySelector('.live-preview-pane'));
        drawnFrameTabs.forEach(nb.wrapMoves);
        blockSections().forEach(s => (s.blank ? drawList(s) : bindSection(s)));
        drawnFrameTabs.forEach(tab => refreshTabFooter(`tab-${tab}`));
        nb.entryKinds().filter(kind => kind.drawnOnce).forEach(kind => kind.drawTab());
        nb.entryKinds().forEach(nb.markEntries);
        nb.markMissingLists();
        nb.markForms();
        nb.markNoTabs();
        showTabNow();
        nb.diffFollows();
    }

    // The reader's own drawing of the page, by its kind.
    function drawContent(id) {
        if (pageKind() === 'tool') return window.renderToolPage(id);
        if (pageKind() === 'gallery') return window.renderGalleryPage(id);
        return window.loadPageDescriptions(id, isSystem() ? 'system' : 'character');
    }

    // A Block drawn in a list the notebook does not edit loses its cell.
    function dropStrayCells(root) {
        if (!root) return;
        const boxes = blockSections().map(boxOf).filter(Boolean);
        root.querySelectorAll('.nb-cell').forEach(cell => {
            if (!boxes.some(box => box.contains(cell))) cell.replaceWith(...cell.childNodes);
        });
    }

    // One list again, as the reader draws it, for a change its cells cannot carry: a
    // first Block, the last one gone, a Block whose neighbours share its wrapper.
    function drawSection(section) {
        if (drawList(section)) refreshFooter(section);
    }

    // drawSection without the tab's credits, for a tab whose lists are all drawn again.
    function drawList(section) {
        // A list inside a Block is drawn with that Block, which draws its box when the
        // list has a Block.
        if (section.inner) return section.redraw();
        const box = boxOf(section);
        if (!box) return false;
        // An entry's list is drawn with its entry, by the reader's own function.
        if (section.redraw) return section.redraw();
        if (section.blank && !Array.isArray(section.list())) box.replaceChildren();
        else withCells(() => window.populateTextSection(section.containerId, section.title, section.list() || [], section.context));
        box.querySelectorAll('.aggregated-contributors-footer').forEach(f => f.remove());
        if (typeof window.applyInternalStyling === 'function') window.applyInternalStyling();
        if (typeof window.renderMathIfAny === 'function') window.renderMathIfAny(box);
        bindSection(section);
        // A custom tab's title is drawn with its Blocks.
        nb.entryKinds().forEach(nb.markEntries);
        return true;
    }

    // An element with attributes and text, never markup.
    function make(tag, attrs = {}, text = '') {
        const node = document.createElement(tag);
        Object.entries(attrs).forEach(([name, value]) => node.setAttribute(name, value));
        if (text) node.textContent = text;
        return node;
    }

    // The cell cellAnchor writes, as an element, with a cell for each Block inside it,
    // and an accordion it holds left open and a Section Box on the section it showed.
    function drawCell(cell, block, section) {
        const view = window.captureNestedViewState(cell);
        withCells(() => window.drawBlockInto(cell, block, section.context));
        window.restoreNestedViewState(cell, view);
        cell.dataset.nbLabel = cellLabel(block);
        cell.toggleAttribute('data-nb-grouped', !!window.blockGroupOf(block));
        cell.querySelectorAll('.aggregated-contributors-footer').forEach(f => f.remove());
    }

    function cellElement(block, index, section) {
        const cell = make('div', { class: 'nb-cell', tabindex: '0', 'data-nb-index': String(index) });
        drawCell(cell, block, section);
        return cell;
    }

    // Numbers the cells, draws the folder rows and the empty list's Add Block, and the
    // same for the lists inside its Blocks.
    function bindSection(section) {
        const box = boxOf(section);
        if (!box) return;
        box.classList.add('nb-section');
        box.querySelectorAll('.nb-folder, .nb-add-first').forEach(el => el.remove());
        const list = section.list() || [];
        const cells = cellsOf(section);
        if (cells.length !== list.length) {
            // A list holding an empty entry draws no cell for it, so places would not match.
            console.warn(`[Notebook] ${section.key}: ${cells.length} cells for ${list.length} entries; left as drawn.`);
            cells.forEach(cell => cell.removeAttribute('data-nb-section'));
            return;
        }
        cells.forEach((cell, i) => {
            cell.dataset.nbIndex = String(i);
            cell.dataset.nbSection = section.key;
        });
        list.forEach((block, i) => innerSections(section, i).forEach(bindSection));
        if (!list.length) {
            box.appendChild(addRow('nb-add-row nb-add-first', '+ Add Block'));
            return;
        }
        window.collectBlockFolders(list).forEach(run => {
            const isOpen = openFolders.has(`${section.key}|${run.name}`);
            const row = make('div', { class: 'nb-folder' });
            row.dataset.nbFolder = run.name;
            const color = window.safeColor(list[run.start].folderColor);
            if (color) row.style.setProperty('--folder-color', color);
            const toggle = make('button', { type: 'button', class: 'nb-folder-toggle', 'aria-expanded': isOpen ? 'true' : 'false' });
            toggle.append(
                make('span', { class: 'nb-folder-chevron', 'aria-hidden': 'true' }, isOpen ? '▾' : '▸'),
                make('span', { class: 'nb-folder-name' }, run.name),
                make('span', { class: 'nb-folder-count' }, `${run.count} block${run.count === 1 ? '' : 's'}`));
            row.appendChild(toggle);
            cells[run.start].before(row);
            for (let i = run.start; i <= run.end; i++) cells[i].classList.toggle('nb-folded', !isOpen);
        });
        cells.forEach((cell, i) => { if (!window.blockFolderName(list[i])) cell.classList.remove('nb-folded'); });
    }

    // An Add Block row opens the menu of Block types; an Add Move row asks for a name.
    function addRow(className, label, kind = 'block') {
        const row = make('div', { class: className });
        const attrs = { type: 'button', class: 'btn-sys btn-sys-green nb-add-btn' };
        if (kind === 'move') attrs['data-nb-add-move'] = '';
        else Object.assign(attrs, { 'data-nb-add': '', 'aria-expanded': 'false' });
        row.appendChild(make('button', attrs, label));
        return row;
    }

    // --- Opening and closing ---

    // "No folder", the list's folders, and a new one.
    function fillFolderPick(select, list, index) {
        const own = window.blockFolderName(list[index]);
        const names = [...new Set(window.collectBlockFolders(list).map(run => run.name))];
        select.replaceChildren(
            make('option', { value: '' }, 'No folder'),
            ...names.map(name => make('option', { value: name }, name)),
            make('option', { value: '__new' }, '+ New folder'));
        select.value = own;
    }

    const tool = (name, glyph, label) => make('button',
        { type: 'button', class: 'btn-sys btn-sys-regular nb-tool', 'data-nb-tool': name, 'aria-label': label, 'data-tip': label }, glyph);
    const doneButton = () => make('button', { type: 'button', class: 'btn-sys btn-sys-green nb-done', 'data-nb-tool': 'done' }, 'Done');

    // A box opened on itself has its type and alignment here, where another Block's
    // form has them. A Block inside a box has no folder: none is kept in one there.
    function openParts(section, index) {
        const block = (section.list() || [])[index];
        const tools = make('div', { class: 'nb-tools', role: 'toolbar', 'aria-label': 'This block' });
        tools.append(
            tool('drag', '⠿', 'Drag to move this block'),
            tool('up', '▲', 'Move up'),
            tool('down', '▼', 'Move down'),
            tool('copy', '⧉', 'Duplicate this block'),
            tool('select', 'Select', 'Select this block, then others'),
            tool('delete', '✖', 'Delete this block'));
        if (nb.isBox(block)) tools.append(...nb.boxTools(block));
        if (!section.inner) {
            const pick = make('select', { class: 'editor-select nb-folder-pick', 'aria-label': 'Folder' });
            fillFolderPick(pick, section.list() || [], index);
            tools.append(pick);
        }
        tools.append(doneButton());
        return [tools, make('div', { id: HOST_ID, class: 'nb-cell-editor' }), addRow('nb-add-row', '+ Add Block here')];
    }

    // `clickedAt`, the click that opened it, picks the field a box opens on.
    function openCell(cell, clickedAt = null) {
        if (open && open.cell === cell) return;
        const section = sectionByKey(cell.dataset.nbSection);
        const index = Number(cell.dataset.nbIndex);
        closeAny();
        // Closing a heading can draw its list again (a custom tab's title is drawn
        // with its Blocks), and the cell clicked with it.
        if (!cell.isConnected && section) cell = cellsOf(section)[index];
        const list = section && section.list();
        if (!cell || !list || !list[index]) return;

        markPlace(cell, list[index]);
        // A Block inside a shut accordion is shown while it is open, and after.
        for (let d = cell.parentElement.closest('details'); d; d = d.parentElement.closest('details')) d.open = true;
        cell.classList.add('nb-open');
        cell.removeAttribute('tabindex');
        // A box opens on itself: the page's own drawing, with fields over its text, and
        // the Blocks inside it still cells of their own.
        if (nb.isBox(list[index])) {
            open = { cell, section, index, box: JSON.stringify(list[index]) };
            dressOpenBox(nb.boxFieldFor(cell, clickedAt));
            cell.scrollIntoView({ block: 'nearest' });
            return;
        }
        cell.replaceChildren(...openParts(section, index));
        window.initStrategyBlockBuilder(HOST_ID, [list[index]], { mode: 'cell' });
        open = { cell, section, index };

        // The first field a person can reach: a dropdown's own <select> is hidden behind
        // the site's trigger (initializeMangaSelects), and focus sent to it stays on the
        // page, where Escape no longer reaches the open Block.
        const first = Array.from(cell.querySelectorAll(`#${HOST_ID} .block-body :is(input, textarea, select, .manga-select-trigger)`))
            .find(el => el.checkVisibility());
        if (first) first.focus({ preventScroll: true });
        cell.scrollIntoView({ block: 'nearest' });
    }

    // The open box's tools, fields and Add, put into its drawing. `focus` names the
    // control to focus.
    function dressOpenBox(focus = null) {
        const { cell, section, index } = open;
        const [tools, , add] = openParts(section, index);
        cell.prepend(tools);
        cell.append(add);
        nb.dressBox(cell, section.list()[index], { redraw: redrawOpenBox, focus });
        // A list inside it drawn empty gets its Add once the box has drawn a place for it.
        innerSections(section, index).forEach(bindSection);
    }

    // The open box drawn again for a change its fields cannot show by themselves (a
    // section added, a style taken out), on the section it showed.
    function redrawOpenBox(focus = null) {
        const { cell, section, index } = open;
        drawCell(cell, section.list()[index], section);
        hydrate(cell);
        dressOpenBox(focus);
    }

    const openPlace = () => (open ? { key: open.section.key, index: open.index } : null);

    // The open Block into its place in the page, if it changed. Returns whether it did.
    // A box writes into the page as it is typed, so for one this records the step.
    function commitOpen() {
        if (open && open.box) {
            const now = JSON.stringify(open.section.list()[open.index]);
            if (now === open.box) return false;
            recordChange();
            return true;
        }
        if (!open || typeof currentStrategyBlocks === 'undefined' || !currentStrategyBlocks[0]) return false;
        const list = open.section.own();
        const edited = JSON.stringify(currentStrategyBlocks[0]);
        if (edited === JSON.stringify(list[open.index])) return false;
        list[open.index] = JSON.parse(edited);
        recordChange();
        return true;
    }

    function closeAny() {
        closeBarPanel();
        closeCell();
        nb.closeMove();
        nb.closeHead();
        nb.closeForm();
        nb.closeRow();
        nb.stopPicking();
    }

    function closeCell() {
        if (!open) return;
        commitOpen();
        const { cell, section, index, box } = open;
        open = null;
        closeAddMenu();
        cell.classList.remove('nb-open');
        // notebook.css reads the width only with a place, so the place is what goes.
        delete cell.dataset.nbPlace;
        cell.setAttribute('tabindex', '0');
        redrawCell(section, index, cell);
        if (box) nb.boxClosed(cell);
    }

    // Where the page drew the Block, read before it opens, so it opens there: its side
    // if it floats, or the middle or an end if its own width setting makes it narrower
    // than its list, and its width as a share of the list. notebook.css lays the open
    // cell out from these. A Block drawn only as wide as its content (a combo, a short
    // list) opens across its list.
    // A closed cell has no box of its own, so it is as wide as its list's content.
    function markPlace(cell, block) {
        const drawn = Array.from(cell.children).filter(el => el.checkVisibility()).map(el => ({ el, r: el.getBoundingClientRect() }))
            .filter(({ r }) => r.width > 0);
        if (!drawn.length) return;
        const { left: from, right: to } = cell.getBoundingClientRect();
        const left = Math.min(...drawn.map(d => d.r.left));
        const right = Math.max(...drawn.map(d => d.r.right));
        const share = (right - left) / (to - from);
        let place = drawn.map(d => getComputedStyle(d.el).float).find(f => f === 'left' || f === 'right');
        if (!place && block.width && share < 0.98) {
            const before = left - from;
            const after = to - right;
            if (Math.abs(before - after) < 4) place = 'center';
            else place = before < after ? 'start' : 'end';
        }
        if (!place) return;
        cell.dataset.nbPlace = place;
        cell.style.setProperty('--nb-open-width', `${(Math.min(share, 1) * 100).toFixed(2)}%`);
    }

    // Only this cell, unless the Block shares a wrapper with its neighbours.
    function redrawCell(section, index, cell) {
        const block = (section.list() || [])[index];
        if (!block) return;
        if (cell.hasAttribute('data-nb-grouped') || window.blockGroupOf(block)) {
            drawSection(section);
            return;
        }
        drawCell(cell, block, section);
        hydrate(cell);
        innerSections(section, index).forEach(bindSection);
        refreshFooter(section);
    }

    // The Block at `index` drawn again, for a change to a list inside it.
    function redrawCellAt(section, index) {
        const cell = cellsOf(section)[index];
        if (!cell) return false;
        redrawCell(section, index, cell);
        return true;
    }

    // The builder's copy becomes the page's Block again after a tool moved it, so a
    // later edit cannot put the old folder back. In place, since the builder holds
    // it; every tool commits first, so nothing typed is lost.
    function syncOpenFolder() {
        const block = open && open.section.list()[open.index];
        const copy = typeof currentStrategyBlocks !== 'undefined' && currentStrategyBlocks[0];
        if (!block || !copy) return;
        Object.keys(copy).forEach(k => delete copy[k]);
        Object.assign(copy, clone(block));
    }

    // A Block moved into a shut folder would vanish while open or selected.
    function showFolderOf(section, block) {
        const name = window.blockFolderName(block);
        if (name) openFolders.add(`${section.key}|${name}`);
    }

    function afterMove(cell) {
        syncOpenFolder();
        showFolderOf(open.section, open.section.list()[open.index]);
        bindSection(open.section);
        recordChange();
        cell.scrollIntoView({ block: 'nearest' });
    }

    // --- The tools on the open Block ---

    function moveOpenBy(step) {
        commitOpen();
        const list = open.section.own();
        const i = open.index;
        const j = i + step;
        if (j < 0 || j >= list.length) return;
        [list[i], list[j]] = [list[j], list[i]];
        window.reconcileFolderAt(list, j);
        window.reconcileFolderAt(list, i);
        moveOpenCell(j);
    }

    // Puts the open cell at list place `to` (already true of the data) and settles.
    function moveOpenCell(to) {
        const { cell, section } = open;
        const list = section.list();
        if (cell.hasAttribute('data-nb-grouped') || list.some(b => window.blockGroupOf(b))) {
            reopenAt(section, to);
            return;
        }
        const others = cellsOf(section).filter(c => c !== cell);
        if (to < others.length) others[to].before(cell);
        else others[others.length - 1].after(cell);
        open.index = to;
        afterMove(cell);
    }

    // For a list whose wrappers move with it: drawn again, and the Block opened anew
    // from the page, which already holds its edits.
    function reopenAt(section, index) {
        open = null;
        recordChange();
        drawSection(section);
        const cell = cellsOf(section)[index];
        if (cell) openCell(cell);
    }

    function copyOpen() {
        commitOpen();
        const { section, cell } = open;
        const list = section.own();
        const at = open.index + 1;
        list.splice(at, 0, clone(list[open.index]));
        window.reconcileFolderAt(list, at);
        if (list.some(b => window.blockGroupOf(b))) {
            reopenAt(section, open.index);
            return;
        }
        const copy = cellElement(list[at], at, section);
        cell.after(copy);
        hydrate(copy);
        bindSection(section);
        refreshFooter(section);
        recordChange();
    }

    async function deleteOpen() {
        const { section, cell, index } = open;
        if (!(await window.confirmDelete(`Delete this ${window.blockTypeLabel(section.list()[index].type)} block?`))) return;
        if (!open || open.cell !== cell) return;
        open = null;
        nb.takeOut(section, [index]);
    }

    function selectOpen() {
        const { key, index } = openPlace();
        closeCell();
        nb.togglePick(key, index);
    }

    function setOpenFolder(value) {
        commitOpen();
        const list = open.section.own();
        const name = value === '__new' ? window.nextFolderName(list, 'New Folder') : value;
        const landed = window.assignBlockToFolder(list, open.index, name);
        if (landed < 0) return;
        if (name) openFolders.add(`${open.section.key}|${name}`);
        moveOpenCell(landed);
        // The picker lists the folders as they are now.
        const pick = open && open.cell.querySelector('.nb-folder-pick');
        if (pick) fillFolderPick(pick, open.section.list(), open.index);
    }

    // An open box made another type, by the Block editor's own rule, and opened again
    // as that type: on itself if it is a box, in its form if not.
    function setOpenType(type) {
        commitOpen();
        const { section, index } = open;
        const list = section.own();
        list[index] = window.blockAsType(list[index], type);
        reopenAt(section, index);
    }

    // A Block the Block editor made a box opens again on itself.
    function blockChanged() {
        commitOpen();
        if (!open || open.box || !nb.isBox(open.section.list()[open.index])) return;
        const { section, index } = open;
        // After the Block editor's own handler, which is still drawing its form.
        queueMicrotask(() => {
            if (open && open.section === section && open.index === index) reopenAt(section, index);
        });
    }

    function dragOpen(e) {
        const { section } = open;
        dragCell(e, open.cell, () => cellsOf(section), (from, to) => {
            commitOpen();
            const list = section.own();
            list.splice(to, 0, list.splice(from, 1)[0]);
            window.reconcileFolderAt(list, to);
            moveOpenCell(to);
        });
    }

    // An open cell dragged by its handle, with a line where it will land among the
    // cells shown. land(from, to) gets list places, `to` counted without the cell. In a
    // grid (`grid`) the pointer's row and then its side decide, and the cell it lands by
    // is marked instead: a line there would take a place in the grid.
    function dragCell(e, cell, peers, land, stillOpen = () => cell.classList.contains('nb-open'), grid = false) {
        e.preventDefault();
        const handle = e.target.closest('[data-nb-tool="drag"]');
        if (handle && handle.setPointerCapture) handle.setPointerCapture(e.pointerId);
        const line = document.createElement('div');
        line.className = 'nb-drop-line';
        let slot = null;
        let marked = null;
        const before = (ev, r) => (grid
            ? ev.clientY < r.top || (ev.clientY <= r.bottom && ev.clientX < r.left + r.width / 2)
            : ev.clientY < r.top + r.height / 2);
        const mark = (target, after) => {
            if (!grid) {
                if (after) target.after(line);
                else target.before(line);
                return;
            }
            if (marked) marked.classList.remove('nb-drop-before', 'nb-drop-after');
            marked = target;
            target.classList.add(after ? 'nb-drop-after' : 'nb-drop-before');
        };

        const onMove = (ev) => {
            const shown = peers().filter(c => c !== cell && c.getClientRects().length);
            if (!shown.length) return;
            let target = shown.find(c => before(ev, c.getBoundingClientRect()));
            if (target) {
                mark(target, false);
                slot = Number(target.dataset.nbIndex);
            } else {
                target = shown[shown.length - 1];
                mark(target, true);
                slot = Number(target.dataset.nbIndex) + 1;
            }
        };
        const onUp = () => {
            document.removeEventListener('pointermove', onMove);
            line.remove();
            if (marked) marked.classList.remove('nb-drop-before', 'nb-drop-after');
            if (slot === null || !stillOpen()) return;
            const from = Number(cell.dataset.nbIndex);
            const to = slot > from ? slot - 1 : slot;
            if (to !== from) land(from, to);
        };
        document.addEventListener('pointermove', onMove);
        document.addEventListener('pointerup', onUp, { once: true });
    }

    // --- Adding a Block ---

    let addMenu = null;
    let addFor = null; // the button the menu opened under

    function closeAddMenu() {
        if (addMenu) addMenu.hidden = true;
        if (addFor) addFor.setAttribute('aria-expanded', 'false');
        addFor = null;
    }

    function openAddMenu(btn) {
        if (addFor === btn) { closeAddMenu(); return; }
        closeAddMenu();
        // The Add Block menu's groups and order (editor-blocks.js), after what is copied.
        if (!addMenu) {
            addMenu = make('div', { class: 'nb-add-menu', role: 'menu' });
            addMenu.appendChild(make('button',
                { type: 'button', role: 'menuitem', class: 'btn-sys btn-sys-blue add-block-btn', 'data-nb-paste': '' }));
            ADD_BLOCK_GROUPS.forEach(group => {
                addMenu.appendChild(make('div', { class: 'add-block-popup-title' }, group.title));
                group.types.filter(window.blockOfferedHere).forEach(type => addMenu.appendChild(make('button',
                    { type: 'button', role: 'menuitem', class: 'btn-sys btn-sys-regular add-block-btn', 'data-nb-add-type': type },
                    `+ ${window.blockTypeLabel(type)}`)));
            });
        }
        const copied = (window.copiedWikiBlocks || []).length;
        const pasteItem = addMenu.querySelector('[data-nb-paste]');
        pasteItem.hidden = !copied;
        pasteItem.textContent = `Paste ${copied} Block${copied === 1 ? '' : 's'}`;
        btn.closest('.nb-add-row').appendChild(addMenu);
        addMenu.hidden = false;
        addFor = btn;
        btn.setAttribute('aria-expanded', 'true');
        const first = addMenu.querySelector('button:not([hidden])');
        if (first) first.focus();
    }

    // The list the menu's button adds to, and whether it is the open Block's own
    // + Add Block here, or the Add of a list inside an open box.
    function addPlace() {
        const row = addFor && addFor.closest('.nb-add-row');
        if (!row) return {};
        const box = row.closest('.nb-section');
        const inOpen = !!open && open.cell.contains(row) && !(box && open.cell.contains(box));
        const to = addFor.getAttribute('data-nb-add-to');
        const section = inOpen ? open.section
            : (to ? sectionByKey(to) : blockSections().find(s => boxOf(s) === box));
        closeAddMenu();
        return { section, inOpen };
    }

    // What is copied, where the menu would add a Block.
    function pasteHere() {
        const { section, inOpen } = addPlace();
        if (section) nb.paste(section.key, inOpen ? open.index : -1);
    }

    // The cells of the `n` Blocks just put into the list at `at`, after another or as its
    // first ones, the rest left as drawn.
    async function drawAdded(section, at, n = 1) {
        const list = section.list();
        if (!section.inner && !boxOf(section)) {
            // A list the reader draws only once it has a Block: the page draws it.
            await drawPage();
        } else if (list.length === n || list.some(b => window.blockGroupOf(b))) {
            drawSection(section);
        } else {
            const added = list.slice(at, at + n).map((block, i) => cellElement(block, at + i, section));
            cellsOf(section)[at - 1].after(...added);
            added.forEach(hydrate);
            bindSection(section);
            refreshFooter(section);
        }
    }

    async function addBlock(type) {
        const { section, inOpen } = addPlace();
        if (!section) return;
        if (inOpen) commitOpen();
        const list = section.own();
        const at = inOpen ? open.index + 1 : list.length;
        list.splice(at, 0, window.spawnBlockWithAuthor(type));
        window.reconcileFolderAt(list, at);
        recordChange();

        if (!section.inner && !boxOf(section)) closeAny();
        else if (inOpen && list.some(b => window.blockGroupOf(b))) closeCell();
        await drawAdded(section, at);
        const cell = cellsOf(section)[at];
        if (cell) openCell(cell);
    }

    // --- Undo, Redo and the draft ---

    // The character's data and frame data, every state of it, as one step. On a page
    // with no states the editor's views are the masters themselves.
    const masterDesc = () => window.editorMasterDescData || data();
    const masterFrame = () => window.editorMasterFrameData || frame();
    const snapshot = () => JSON.stringify([masterDesc(), masterFrame()]);
    const shownState = () => window.editorActiveMode || window.BASE_MODE_ID;
    // The state on screen as a reader's page shows it: one with no profile card of its
    // own shows the base kit's.
    const shownData = () => (window.editorMasterDescData ? window.resolveModeDesc(masterDesc(), shownState()) : data());

    function paintHistory() {
        const undo = byId('btn-undo');
        const redo = byId('btn-redo');
        if (undo) undo.disabled = history.at <= 0;
        if (redo) redo.disabled = history.at >= history.states.length - 1;
    }

    // A step remembers the state it was made in (`state`), or the one it took away.
    function recordChange(state = shownState()) {
        const now = snapshot();
        if (now !== history.states[history.at].data) {
            history.states = history.states.slice(0, history.at + 1);
            history.states.push({ data: now, state });
            if (history.states.length > HISTORY_LIMIT) history.states.shift();
            history.at = history.states.length - 1;
        }
        paintHistory();
        if (typeof window.saveLocalDraft === 'function') window.saveLocalDraft();
    }

    // Showing another state is no step, but the editor makes the state's empty
    // buckets as it opens one: the step on screen takes them in.
    function keepSwitch() {
        history.states[history.at] = { ...history.states[history.at], data: snapshot() };
    }

    // In place, so the character's data stays the object every other part holds, and
    // on the state given, or the base kit if that state is gone.
    async function restore(step, state) {
        const [desc, moves] = JSON.parse(step.data);
        const showFolds = nb.keepFolds();
        [[masterDesc(), desc], [masterFrame(), moves]].forEach(([target, value]) => {
            Object.keys(target).forEach(k => delete target[k]);
            Object.assign(target, value);
        });
        // The editor's views onto a state are new objects now; the base kit's view is the
        // character's data itself.
        const declared = window.getCharacterModes(masterFrame()).some(m => m.id === state);
        const target = declared ? state : window.BASE_MODE_ID;
        if (!window.isBaseMode(target) || !window.isBaseMode(shownState())) {
            window.editorActiveMode = target;
            window.applyEditorModeView();
        }
        showFolds();
        if (typeof window.saveLocalDraft === 'function') window.saveLocalDraft();
        // A system page's tabs may be others now.
        await (isSystem() ? tabsChanged() : drawPage());
        nb.paintStates();
        paintHistory();
    }

    // Undo shows the state of the step it takes back, Redo the state of the step it
    // puts back.
    async function stepHistory(by) {
        closeAny();
        const at = history.at + by;
        if (at < 0 || at >= history.states.length) return;
        const state = (by < 0 ? history.states[history.at] : history.states[at]).state;
        history.at = at;
        await restore(history.states[at], state);
    }

    // --- Tabs ---

    function tabChoices() {
        if (isSystem()) return (data().tabs || []).map(t => ({ id: t.tabId, label: t.tabLabel || t.tabId, editable: true }));
        // A tool or gallery page is one page, with no tabs of its own.
        if (pageKind() === 'tool') return [{ id: 'tool-page', label: 'Tool page', editable: true }];
        if (pageKind() === 'gallery') return [{ id: 'gallery-page', label: 'Gallery page', editable: true }];
        return Array.from(document.querySelectorAll('#editor-tab-nav > button'))
            .filter(b => !b.classList.contains('hidden'))
            .map(b => {
                const id = b.id.replace(/^edit-nav-/, '');
                const entries = nb.entryKinds().some(k => k.tab === id);
                return { id, label: b.textContent.trim(), editable: entries || isMoveTab(id) };
            });
    }

    function showTabNow() {
        document.querySelectorAll('#standard-preview-container > [id^="tab-"]').forEach(el => {
            el.classList.toggle('hidden', el.id !== `tab-${currentTab}`);
        });
        const choice = tabChoices().find(c => c.id === currentTab);
        const note = byId('nb-view-only');
        if (note) note.hidden = !choice || choice.editable;
        const pick = byId('nb-tab');
        if (pick) pick.value = currentTab;
    }

    // The tab dropdown's choices, from the tabs as they are now.
    function paintTabs() {
        const pick = byId('nb-tab');
        if (!pick) return;
        pick.replaceChildren(...tabChoices().map(c => make('option', { value: c.id }, c.editable ? c.label : `${c.label} (view only)`)));
        pick.value = currentTab;
    }

    // After a system page's tabs themselves changed: the dropdown again, and the page
    // drawn with `id` shown, or the first tab when that one is gone.
    function tabsChanged(id = currentTab) {
        const ids = tabChoices().map(c => c.id);
        currentTab = ids.includes(id) ? id : (ids[0] || null);
        paintTabs();
        return drawPage();
    }

    async function showTab(id) {
        closeAny();
        currentTab = id;
        if (isCharacter()) {
            window.currentEditorTabId = id;
            // A move tab is drawn when it is first shown, as the editor's preview does.
            if (isMoveTab(id) && !drawnFrameTabs.has(id)) {
                drawnFrameTabs.add(id);
                await drawPage();
                return;
            }
        }
        showTabNow();
        nb.diffFollows();
    }

    // --- The bar ---

    // A row under the bar for what is the page's rather than a cell's (a state's name, a
    // tab's name and place), with Done. One at a time; Done, Escape, Enter in its field,
    // a click elsewhere or on `back`, the button that opened it, closes it, and the
    // focus goes back to `back`.
    let barPanel = null;

    function openBarPanel(label, fill, onClose, back) {
        closeAny();
        const bar = document.querySelector('.nb-bar');
        const panel = make('div', { class: 'nb-bar-panel', role: 'group', 'aria-label': label });
        fill(panel);
        panel.appendChild(doneButton());
        bar.appendChild(panel);
        barPanel = { panel, onClose, back };
        const first = panel.querySelector('input');
        if (first) first.focus();
        return panel;
    }

    function closeBarPanel(refocus = false) {
        if (!barPanel) return;
        const { panel, onClose, back } = barPanel;
        barPanel = null;
        panel.remove();
        if (onClose) onClose();
        if (refocus && back && back.isConnected) back.focus();
    }

    // The Workspace header's own buttons, moved into the bar with their handlers and
    // their ids: Config, then the page's Cancel, Drafts, Save and Submit on edit.html,
    // and the Playground's New and Pull (Drafts and Save stay hidden there). Sync stays
    // behind, since nothing waits for one here, and the other tools are in Tools.
    const PAGE_BUTTONS = ['btn-editor-config', 'btn-cancel', 'btn-drafts', 'btn-save', 'btn-playground-new', 'submit-payload-btn'];

    // The page's name, or the Playground's own title, and on a submission whose it is.
    function barTitle() {
        const title = make('div', { class: 'nb-bar-title' });
        const ticket = window.interceptedTicketData;
        if (window.editorPlayground) {
            const subtitle = byId('editor-subtitle');
            title.append(make('strong', {}, 'Playground'), make('span', { class: 'nb-bar-page' }, subtitle ? subtitle.textContent : ''));
        } else if (ticket) {
            title.append(make('strong', {}, 'Submission'), make('span', { class: 'nb-bar-page' }, `${window.currentEditorPageName}, by ${ticket.author_name}`));
        } else {
            title.append(make('strong', {}, 'Editing'), make('span', { class: 'nb-bar-page' }, window.currentEditorPageName));
        }
        return title;
    }

    // Undo and Redo keep the Workspace's ids, so its Ctrl+Z and Ctrl+Y reach them.
    function buildBar(pane) {
        const bar = make('div', { class: 'nb-bar', role: 'toolbar', 'aria-label': 'Editor' });
        const title = barTitle();
        const tabs = make('select', { id: 'nb-tab', class: 'editor-select nb-tab', 'aria-label': 'Tab' });
        const button = (id, look, text, tip) => make('button', { type: 'button', id, class: `btn-sys ${look} nb-bar-btn`, 'data-tip': tip }, text);
        const undo = button('btn-undo', 'btn-sys-regular', '⮌', 'Undo (Ctrl+Z)');
        const redo = button('btn-redo', 'btn-sys-regular', '⮎', 'Redo (Ctrl+Y)');
        undo.setAttribute('aria-label', 'Undo');
        redo.setAttribute('aria-label', 'Redo');
        const note = make('p', { id: 'nb-view-only', class: 'nb-view-only' }, 'View only: this tab is edited in the legacy editor for now.');
        note.hidden = true;
        const pageButtons = PAGE_BUTTONS.map(byId).filter(Boolean);
        pageButtons.forEach(b => b.classList.add('nb-bar-btn'));
        bar.append(title, tabs, ...nb.tabButton(), ...nb.statePicker(), undo, redo, ...nb.toolsPicker(),
            nb.mediaButton(), ...pageButtons, nb.feedbackLink(), note);
        pane.prepend(bar);
        // The hidden Workspace held it, and Submit sends every tab here too.
        const tip = byId('editor-scope-tip');
        if (tip) bar.after(tip);
        paintTabs();
        window.initializeMangaSelects();
        byId('nb-tab').addEventListener('change', (e) => showTab(e.target.value));
        byId('btn-undo').addEventListener('click', () => stepHistory(-1));
        byId('btn-redo').addEventListener('click', () => stepHistory(1));
        // Before the button's own handler: what is open goes into the page first, so
        // Submit, Save and Pull read it, and Config's Page tab is not written over.
        bar.addEventListener('click', (e) => {
            if (pageButtons.some(b => b.contains(e.target))) closeAny();
        }, true);
    }

    // --- Pointer and keys ---

    function onPaneClick(e) {
        const t = e.target;
        // A control that drew its form again has left the page: the click was its.
        if (nb.isPainting() || !t.isConnected) return;
        if (barPanel) {
            const inPanel = barPanel.panel.contains(t);
            // The button that opened the row shuts it.
            const opener = !!barPanel.back && barPanel.back.contains(t);
            if (!inPanel || t.closest('[data-nb-tool="done"]')) closeBarPanel(inPanel || opener);
            if (inPanel || opener) return;
        }
        if (t.closest('[data-nb-tab-edit]')) { nb.openTabPanel(); return; }
        if (t.closest('.nb-bar')) return;

        // A page with no tabs has its + Add Tab on the page.
        if (t.closest('[data-nb-add-tab]')) { nb.addTab(); return; }
        if (t.closest('[data-nb-paste]')) { pasteHere(); return; }
        const addType = t.closest('[data-nb-add-type]');
        if (addType) { addBlock(addType.getAttribute('data-nb-add-type')); return; }
        const addBtn = t.closest('[data-nb-add]');
        if (addBtn) { openAddMenu(addBtn); return; }
        if (addMenu && !addMenu.hidden && !addMenu.contains(t)) closeAddMenu();
        const addMove = t.closest('[data-nb-add-move]');
        if (addMove) { nb.addMoveFrom(addMove); return; }
        const addEntryBtn = t.closest('[data-nb-add-entry]');
        if (addEntryBtn) { nb.addEntry(addEntryBtn); return; }
        const fold = t.closest('.nb-entry-fold');
        if (fold) { nb.toggleFold(fold); return; }
        const headForm = nb.openHeadForm();
        if (headForm && headForm.contains(t)) { nb.onOpenHeadClick(e); return; }
        const head = t.closest('.nb-head:not(.nb-open)');
        if (head && !t.closest(CELL_CONTROLS)) {
            if (t.closest('a')) e.preventDefault();
            nb.openHead(head);
            return;
        }
        const formBox = nb.openFormBox();
        if (formBox && formBox.contains(t)) { nb.onOpenFormClick(e); return; }
        if (nb.onFormClick(e)) return;
        const sortBy = t.closest('.combo-th-sortable');
        if (sortBy) { nb.afterSort(sortBy); return; }
        const addRowBtn = t.closest('[data-nb-add-row]');
        if (addRowBtn) { nb.addTableRow(addRowBtn); return; }
        if (nb.inOpenRow(t)) { nb.onOpenRowClick(e); return; }
        const tableRow = t.closest('tr[data-nb-rows]:not(.nb-open)');
        if (tableRow && !t.closest(CELL_CONTROLS)) {
            if (t.closest('a')) e.preventDefault();
            nb.openRow(tableRow);
            return;
        }

        // A Block inside an open box is a cell of its own, opened below.
        const inner = open && open.box && t.closest('.nb-cell[data-nb-section]');
        if (open && open.cell.contains(t) && !(inner && inner !== open.cell)) {
            const tool = t.closest('[data-nb-tool]');
            if (!tool) return;
            const name = tool.getAttribute('data-nb-tool');
            if (name === 'done') closeCell();
            else if (name === 'up') moveOpenBy(-1);
            else if (name === 'down') moveOpenBy(1);
            else if (name === 'copy') copyOpen();
            else if (name === 'select') selectOpen();
            else if (name === 'delete') deleteOpen();
            return;
        }

        const profile = t.closest('.nb-profile-toggle');
        if (profile) { nb.toggleProfileFold(profile); return; }

        const folder = t.closest('.nb-folder');
        if (folder) { toggleFolder(folder); return; }

        const cell = t.closest('.nb-cell[data-nb-section]');
        const moveCell = nb.openMoveCell();
        if (moveCell && moveCell.contains(t) && !cell) { nb.onOpenMoveClick(e); return; }
        // A route with notation styles is a button on the page, which switches style;
        // here it opens its Block, which shows every style, and the route it is drawn
        // into is gone before the page's switch reads the click.
        const control = t.closest(CELL_CONTROLS);
        if (cell && (!control || control.matches('.combo-has-notations'))) {
            // A link in a Block is text to edit here, not a way off the page.
            if (t.closest('a')) e.preventDefault();
            openCell(cell, e);
            return;
        }
        const move = !cell && t.closest('.nb-move[data-nb-tab]');
        if (move && !t.closest(CELL_CONTROLS)) {
            if (t.closest('a')) e.preventDefault();
            nb.openMove(move, e);
            return;
        }
        // A tap that missed while Blocks are selected keeps them: the bar's ✕ and Escape
        // clear.
        if (!cell && !move && !nb.isPicking()) closeAny();
    }

    // A phase's tooltip takes a tap for itself (bindTooltip cancels the click that
    // would follow), so a tap on a phase in a Skill Card picks it here too.
    function onPaneTouchEnd(e) {
        if (!e.defaultPrevented || !e.target.closest || !e.target.closest('.nb-move [data-nb-phase]')) return;
        const touch = e.changedTouches && e.changedTouches[0];
        onPaneClick({ target: e.target, clientX: touch ? touch.clientX : 0, preventDefault() {} });
    }

    function toggleFolder(row) {
        const box = row.closest('.nb-section');
        const section = blockSections().find(s => boxOf(s) === box);
        if (!section) return;
        const key = `${section.key}|${row.dataset.nbFolder}`;
        const opening = !openFolders.has(key);
        if (!opening && open && open.section.key === section.key
            && window.blockFolderName(section.list()[open.index]) === row.dataset.nbFolder) closeCell();
        if (opening) openFolders.add(key);
        else openFolders.delete(key);
        bindSection(section);
        const fresh = Array.from(box.querySelectorAll('.nb-folder')).find(r => r.dataset.nbFolder === row.dataset.nbFolder);
        if (fresh) fresh.querySelector('.nb-folder-toggle').focus();
    }

    function onPaneKey(e) {
        if (barPanel && barPanel.panel.contains(e.target)
            && (e.key === 'Escape' || (e.key === 'Enter' && e.target.matches('input')))) {
            e.preventDefault();
            closeBarPanel(true);
            return;
        }
        if (e.key === 'Escape') {
            if (addMenu && !addMenu.hidden) {
                const back = addFor;
                closeAddMenu();
                if (back) back.focus();
                return;
            }
            if (nb.escapeHead(e.target) || nb.escapeForm(e.target) || nb.escapeRow(e.target)) return;
            const moveCell = nb.openMoveCell();
            const was = (open && open.cell.contains(e.target) && open.cell)
                || (moveCell && moveCell.contains(e.target) && moveCell);
            if (was) {
                closeAny();
                was.focus();
            }
            return;
        }
        if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('.nb-head:not(.nb-open)')) {
            e.preventDefault();
            nb.openHead(e.target);
            return;
        }
        if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('[data-nb-form]:not(.nb-open)')) {
            e.preventDefault();
            nb.openForm(e.target.dataset.nbForm);
            return;
        }
        if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('tr[data-nb-rows]:not(.nb-open)')) {
            e.preventDefault();
            nb.openRow(e.target);
            return;
        }
        if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('.nb-cell[data-nb-section]:not(.nb-open)')) {
            e.preventDefault();
            openCell(e.target);
        } else if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('.nb-move[data-nb-tab]:not(.nb-open)')) {
            e.preventDefault();
            nb.openMove(e.target, null);
        } else if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('.nb-move [data-nb-phase]')) {
            // A phase's tooltip makes it a Tab stop; Enter picks it, as a click does.
            e.preventDefault();
            onPaneClick({ target: e.target, clientX: 0, preventDefault() {} });
        }
    }

    /**
     * Starts the notebook on the page the editor has open. Called by the
     * editor's boot (startNewEditor, editor-core.js) unless the legacy one was picked.
     * @since v1.3
     */
    window.startNotebook = async function () {
        const pane = document.querySelector('.live-preview-pane');
        const builder = byId('interactive-builder');
        if (!pane || !builder) throw new Error('The editor has no preview pane to draw in.');

        // The Workspace's Block editor goes: a cell's must be the only one on the page.
        builder.innerHTML = '';
        // setEditorMode (editor-modes.js) hands a state it switched to over to be drawn.
        window.notebookEditor = {
            blockChanged,
            stateChanged: async () => {
                closeAny();
                await drawPage();
                nb.paintStates();
            },
            // A tool changed the page (Find & Replace): one step of Undo, and the page
            // drawn again. Nothing is open, since Tools closes it before a tool opens:
            // an open Block's form would write its own copy back over the change.
            dataChanged: async () => {
                if (snapshot() === history.states[history.at].data) return;
                recordChange();
                // A system page's tab names are page text too.
                await (isSystem() ? tabsChanged() : drawPage());
            },
        };

        currentTab = isCharacter()
            ? (window.currentEditorTabId || 'overview')
            : (tabChoices()[0] || {}).id;
        buildBar(pane);
        nb.startPicking(pane);
        pane.addEventListener('click', nb.onEditMoveButton, true);
        pane.addEventListener('click', nb.beforeSort, true);
        pane.addEventListener('click', onPaneClick);
        pane.addEventListener('touchend', onPaneTouchEnd);
        pane.addEventListener('keydown', onPaneKey);
        pane.addEventListener('pointerdown', (e) => {
            if (!e.target.closest('[data-nb-tool="drag"]')) return;
            const moveCell = nb.openMoveCell();
            const headForm = nb.openHeadForm();
            if (open && open.cell.contains(e.target)) dragOpen(e);
            else if (moveCell && moveCell.contains(e.target)) nb.dragMove(e);
            else if (headForm && headForm.contains(e.target)) nb.dragEntry(e);
        });
        pane.addEventListener('input', nb.onHeadInput);
        pane.addEventListener('change', (e) => {
            if (open && e.target.matches('.nb-folder-pick') && open.cell.contains(e.target)) setOpenFolder(e.target.value);
            if (open && open.box && e.target.matches('.nb-type-pick') && open.cell.contains(e.target)) setOpenType(e.target.value);
            nb.onHeadInput(e);
        });
        // Leaving inside the builder's typing wait keeps the last keystrokes. A
        // heading's fields, the profile and Playstyle forms and a table's row write as
        // they are typed.
        window.addEventListener('pagehide', () => {
            commitOpen();
            nb.moveChanged();
            if ((nb.openHeadForm() || nb.openFormBox() || nb.rowIsOpen()) && typeof window.saveLocalDraft === 'function') window.saveLocalDraft();
        });

        await drawPage();
        // A move tab the editor opened on shows one move; the notebook draws them all.
        await showTab(currentTab);
        // Shown once drawn, so a failure leaves the editor's own message on a page that
        // still looks like the editor.
        document.body.classList.add('notebook-on');
        // The page from its top, since the editor's preview may have followed a Block
        // down, or from the move a Skill Card's Edit Move opened (?move=), under the bar.
        const moveId = new URLSearchParams(window.location.search).get('move');
        const moveBox = moveId && pane.querySelector(`#strategy-${CSS.escape(moveId)}`);
        const moveCell = moveBox && moveBox.closest('.nb-move');
        pane.scrollTop = moveCell
            ? pane.scrollTop + moveCell.getBoundingClientRect().top - pane.querySelector('.nb-bar').getBoundingClientRect().bottom
            : 0;
        history.states = [{ data: snapshot(), state: shownState() }];
        history.at = 0;
        paintHistory();
    };

    nb.share({
        CELL_CONTROLS, byId, pageKind, isSystem, isCharacter, data, isMoveTab, movesOf, ownMoves, moveCells,
        make, tool, doneButton, addRow, blockSections, sectionByKey, cellsOf, withCells, dropStrayCells,
        drawList, drawSection, drawAdded, bindSection, refreshTabFooter, hydrate, closeAny, dragCell, recordChange,
        commitOpen, openPlace, showFolderOf,
        keepSwitch, openBarPanel, shownState, shownData, characterData: masterDesc,
        shownTab: () => currentTab, paintTabs, tabsChanged,
    });
})();
