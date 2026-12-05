/**
 * The notebook editor, tried in the Editor Playground: the page drawn full width
 * by the reader's own renderer, each Block and each move's Skill Card a cell.
 * Clicking a Block opens its form in its place (the Block editor's own, over that
 * one Block), with its tools on its top edge, and closing it draws the Block again.
 * Clicking a Skill Card keeps the card, drawn again after every change, with the
 * Frame Data form under it. Edits go straight into the page's data, so nothing
 * waits for a Sync.
 * @since v1.3
 * @touches window.currentEditorDescData and currentEditorFrameData (written
 *   directly), loadPageDescriptions, populateTextSection, drawBlockInto,
 *   drawBlockListInto, blockGroupOf, bindDrawnBlocks, consolidateTabContributors and
 *   window.previewBlockAnchor (page_render.js); loadMoveSection, drawSkillCard and
 *   movesShowLegend (skill_card.js); initDawEditor (editor-framedata.js);
 *   newMoveData and promptForMoveId (editor-tabs.js); initStrategyBlockBuilder,
 *   currentStrategyBlocks, ADD_BLOCK_GROUPS and blockSummary (editor-blocks.js);
 *   the folder helpers (editor-folders.js); saveLocalDraft (editor-drafts.js);
 *   window.editorPlayground
 * @watch one Block or move is open at a time, and its form is the only one on the
 *   page: the Workspace's is emptied when the notebook starts, since both would own
 *   #block-list. A cell's place in its list is its data-nb-index, and the cells of
 *   a list are always in the list's order: every change that moves a Block moves
 *   its cell and calls bindSection, and every change that moves a move calls
 *   bindMoves.
 * @see docs/notebook-editor.md
 */
(function () {
    'use strict';

    const HOST_ID = 'nb-cell-editor';
    const MOVE_HOST_ID = 'nb-move-editor';
    const HISTORY_LIMIT = 50;
    // A click on these does what it does on the page; anywhere else in a cell opens
    // it, a clip included (its own buttons are buttons).
    const CELL_CONTROLS = 'button, summary, input, select, textarea, label, iframe, '
        + '[role="button"], [data-player-toggle], [data-sbox-tab]';

    let open = null; // a Block: { cell, section, index }
    // A move: { cell, tab, index, parts, api, original, last, changed }
    let moveOpen = null;
    // While the notebook clicks a card's own Micro Variant tabs to show the one the
    // form is on, those clicks are not the editor's.
    let painting = false;
    let currentTab = null;
    const history = { states: [], at: -1 };
    // Open folders, by section and name: every folder starts shut, as the Workspace's.
    const openFolders = new Set();
    const drawnFrameTabs = new Set();

    const byId = (id) => document.getElementById(id);
    const isSystem = () => window.currentEditorPageType === 'system';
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
    // list is `blank`: the reader draws nothing for a move that has none.
    function blockSections() {
        const d = data();
        if (isSystem()) {
            return (d.tabs || []).flatMap((tab, t) => (tab.sections || []).map((sec, s) => ({
                key: `sys-${t}-${s}`, tabEl: `tab-${tab.tabId}`, containerId: `system-${tab.tabId}-sec-${s}`,
                title: '', context: 'system-content',
                list: () => sec.blocks,
                own: () => (Array.isArray(sec.blocks) ? sec.blocks : (sec.blocks = [])),
            })));
        }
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
        const strategies = () => d.moveStrategies || (d.moveStrategies = {});
        const moves = [...drawnFrameTabs].flatMap(tab => movesOf(tab).map(move => ({
            key: `move-${move.id}`, containerId: `strategy-${move.id}`, title: 'Move Overview and Strategy',
            tabEl: `tab-${tab}`, context: 'move-strategy', blank: true,
            list: () => (d.moveStrategies || {})[move.id],
            own: () => (Array.isArray(strategies()[move.id]) ? strategies()[move.id] : (strategies()[move.id] = [])),
        })));
        return [...overview, ...moves];
    }

    const sectionByKey = (key) => blockSections().find(s => s.key === key) || null;
    const cellsOf = (section) => {
        const box = byId(section.containerId);
        return box ? Array.from(box.querySelectorAll('.nb-cell')) : [];
    };

    // A Block that draws nothing (an author credit, an empty combo) shows this.
    function cellLabel(block) {
        const summary = typeof window.blockSummary === 'function' ? window.blockSummary(block) : '';
        return window.blockTypeLabel(block.type) + (summary ? `: ${summary}` : '');
    }

    // page_render.js calls this for each Block of a top-level list while the notebook
    // draws. A grouped Block is drawn again with its section, which holds its wrapper.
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
        blockSections().filter(s => s.tabEl === tabEl).forEach(s => {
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
        await withCells(() => window.loadPageDescriptions(window.currentEditorCharId, isSystem() ? 'system' : 'character'));
        if (drawnFrameTabs.size && window.moveStrategiesDrawn) await window.moveStrategiesDrawn;
        const sections = blockSections();
        const boxes = sections.map(s => byId(s.containerId)).filter(Boolean);
        document.querySelectorAll('.live-preview-pane .nb-cell').forEach(cell => {
            if (!boxes.some(box => box.contains(cell))) cell.replaceWith(...cell.childNodes);
        });
        drawnFrameTabs.forEach(wrapMoves);
        sections.forEach(s => (s.blank ? drawList(s) : bindSection(s)));
        drawnFrameTabs.forEach(tab => refreshTabFooter(`tab-${tab}`));
        foldProfile();
        showTabNow();
    }

    // On a phone the reader's profile card comes first and pushes the Overview's
    // Blocks down a screen or more, so there it folds into a row (style/notebook.css
    // keeps the row and the fold to that width). It is view only here.
    let profileOpen = false;
    function foldProfile() {
        const card = isSystem() ? null : document.querySelector('#tab-overview .profile-card');
        if (!card) return;
        const toggle = make('button', { type: 'button', class: 'nb-folder-toggle nb-profile-toggle' });
        toggle.append(
            make('span', { class: 'nb-folder-chevron', 'aria-hidden': 'true' }),
            make('span', { class: 'nb-folder-name' }, 'Profile card'),
            make('span', { class: 'nb-folder-count' }, 'view only'));
        const row = make('div', { class: 'nb-profile-row' });
        row.appendChild(toggle);
        card.before(row);
        paintProfileFold(toggle, card);
    }

    function paintProfileFold(toggle, card) {
        toggle.setAttribute('aria-expanded', profileOpen ? 'true' : 'false');
        toggle.firstElementChild.textContent = profileOpen ? '▾' : '▸';
        card.classList.toggle('nb-profile-folded', !profileOpen);
    }

    // One list again, as the reader draws it, for a change its cells cannot carry: a
    // first Block, the last one gone, a Block whose neighbours share its wrapper.
    function drawSection(section) {
        if (drawList(section)) refreshFooter(section);
    }

    // drawSection without the tab's credits, for a tab whose lists are all drawn again.
    function drawList(section) {
        const box = byId(section.containerId);
        if (!box) return false;
        if (section.blank && !Array.isArray(section.list())) box.replaceChildren();
        else withCells(() => window.populateTextSection(section.containerId, section.title, section.list() || [], section.context));
        box.querySelectorAll('.aggregated-contributors-footer').forEach(f => f.remove());
        if (typeof window.applyInternalStyling === 'function') window.applyInternalStyling();
        if (typeof window.renderMathIfAny === 'function') window.renderMathIfAny(box);
        bindSection(section);
        return true;
    }

    // An element with attributes and text, never markup.
    function make(tag, attrs = {}, text = '') {
        const node = document.createElement(tag);
        Object.entries(attrs).forEach(([name, value]) => node.setAttribute(name, value));
        if (text) node.textContent = text;
        return node;
    }

    // The cell cellAnchor writes, as an element.
    function drawCell(cell, block, section) {
        window.drawBlockInto(cell, block, section.context);
        cell.dataset.nbLabel = cellLabel(block);
        cell.toggleAttribute('data-nb-grouped', !!window.blockGroupOf(block));
        cell.querySelectorAll('.aggregated-contributors-footer').forEach(f => f.remove());
    }

    function cellElement(block, index, section) {
        const cell = make('div', { class: 'nb-cell', tabindex: '0', 'data-nb-index': String(index) });
        drawCell(cell, block, section);
        return cell;
    }

    // Numbers the cells, draws the folder rows and the empty list's Add Block.
    function bindSection(section) {
        const box = byId(section.containerId);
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

    function openParts(section, index) {
        const tools = make('div', { class: 'nb-tools', role: 'toolbar', 'aria-label': 'This block' });
        const pick = make('select', { class: 'editor-select nb-folder-pick', 'aria-label': 'Folder' });
        fillFolderPick(pick, section.list() || [], index);
        tools.append(
            tool('drag', '⠿', 'Drag to move this block'),
            tool('up', '▲', 'Move up'),
            tool('down', '▼', 'Move down'),
            tool('copy', '⧉', 'Copy this block below it'),
            tool('delete', '✖', 'Delete this block'),
            pick,
            doneButton());
        return [tools, make('div', { id: HOST_ID, class: 'nb-cell-editor' }), addRow('nb-add-row', '+ Add Block here')];
    }

    function openCell(cell) {
        if (open && open.cell === cell) return;
        closeAny();
        const section = sectionByKey(cell.dataset.nbSection);
        const index = Number(cell.dataset.nbIndex);
        const list = section && section.list();
        if (!list || !list[index]) return;

        cell.classList.add('nb-open');
        cell.removeAttribute('tabindex');
        cell.replaceChildren(...openParts(section, index));
        window.initStrategyBlockBuilder(HOST_ID, [list[index]], { mode: 'cell' });
        open = { cell, section, index };

        const first = cell.querySelector(`#${HOST_ID} .block-body input, #${HOST_ID} .block-body textarea, #${HOST_ID} .block-body select`);
        if (first) first.focus({ preventScroll: true });
        cell.scrollIntoView({ block: 'nearest' });
    }

    // The open Block into its place in the page, if it changed. Returns whether it did.
    function commitOpen() {
        if (!open || typeof currentStrategyBlocks === 'undefined' || !currentStrategyBlocks[0]) return false;
        const list = open.section.own();
        const edited = JSON.stringify(currentStrategyBlocks[0]);
        if (edited === JSON.stringify(list[open.index])) return false;
        list[open.index] = JSON.parse(edited);
        recordChange();
        return true;
    }

    function closeAny() {
        closeCell();
        closeMove();
    }

    function closeCell() {
        if (!open) return;
        commitOpen();
        const { cell, section, index } = open;
        open = null;
        closeAddMenu();
        cell.classList.remove('nb-open');
        cell.setAttribute('tabindex', '0');
        redrawCell(section, index, cell);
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
        refreshFooter(section);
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

    // A Block moved into a shut folder would vanish while open.
    function keepOpenShown() {
        const name = open && window.blockFolderName(open.section.list()[open.index]);
        if (name) openFolders.add(`${open.section.key}|${name}`);
    }

    function afterMove(cell) {
        syncOpenFolder();
        keepOpenShown();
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
        const list = section.own();
        if (!(await window.confirmDelete(`Delete this ${window.blockTypeLabel(list[index].type)} block?`))) return;
        if (!open || open.cell !== cell) return;
        open = null;
        list.splice(index, 1);
        cell.remove();
        if (!list.length || list.some(b => window.blockGroupOf(b))) drawSection(section);
        else {
            bindSection(section);
            refreshFooter(section);
        }
        recordChange();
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
    // cells shown. land(from, to) gets list places, `to` counted without the cell.
    function dragCell(e, cell, peers, land) {
        e.preventDefault();
        const handle = e.target.closest('[data-nb-tool="drag"]');
        if (handle && handle.setPointerCapture) handle.setPointerCapture(e.pointerId);
        const line = document.createElement('div');
        line.className = 'nb-drop-line';
        let slot = null;

        const onMove = (ev) => {
            const shown = peers().filter(c => c !== cell && c.getClientRects().length);
            if (!shown.length) return;
            let target = shown.find(c => ev.clientY < c.getBoundingClientRect().top + c.getBoundingClientRect().height / 2);
            if (target) {
                target.before(line);
                slot = Number(target.dataset.nbIndex);
            } else {
                target = shown[shown.length - 1];
                target.after(line);
                slot = Number(target.dataset.nbIndex) + 1;
            }
        };
        const onUp = () => {
            document.removeEventListener('pointermove', onMove);
            line.remove();
            if (slot === null || !cell.classList.contains('nb-open')) return;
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
        // The Add Block menu's groups and order (editor-blocks.js).
        if (!addMenu) {
            addMenu = make('div', { class: 'nb-add-menu', role: 'menu' });
            ADD_BLOCK_GROUPS.forEach(group => {
                addMenu.appendChild(make('div', { class: 'add-block-popup-title' }, group.title));
                group.types.filter(window.blockOfferedHere).forEach(type => addMenu.appendChild(make('button',
                    { type: 'button', role: 'menuitem', class: 'btn-sys btn-sys-regular add-block-btn', 'data-nb-add-type': type },
                    `+ ${window.blockTypeLabel(type)}`)));
            });
        }
        btn.closest('.nb-add-row').appendChild(addMenu);
        addMenu.hidden = false;
        addFor = btn;
        btn.setAttribute('aria-expanded', 'true');
        const first = addMenu.querySelector('button');
        if (first) first.focus();
    }

    function addBlock(type) {
        const row = addFor && addFor.closest('.nb-add-row');
        if (!row) return;
        const inOpen = open && open.cell.contains(row);
        const box = row.closest('.nb-section');
        const section = inOpen ? open.section : blockSections().find(s => byId(s.containerId) === box);
        closeAddMenu();
        if (!section) return;
        if (inOpen) commitOpen();
        const list = section.own();
        const at = inOpen ? open.index + 1 : list.length;
        list.splice(at, 0, window.spawnBlockWithAuthor(type));
        window.reconcileFolderAt(list, at);
        recordChange();

        if (list.length === 1 || list.some(b => window.blockGroupOf(b))) {
            if (inOpen) closeCell();
            drawSection(section);
        } else {
            const cell = cellElement(list[at], at, section);
            (inOpen ? open.cell : cellsOf(section)[at - 1]).after(cell);
            hydrate(cell);
            bindSection(section);
            refreshFooter(section);
        }
        const cell = cellsOf(section)[at];
        if (cell) openCell(cell);
    }

    // --- Moves ---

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

    // Which part of the form a click in the card opens, and the phase it picked: the
    // Frame Track opens the Frame Track's fields, anything else the move's details.
    function cardTarget(card, e) {
        const t = e && e.target;
        const shown = Array.from(card.querySelectorAll('[data-nb-leaf]')).find(v => !v.closest('.view-section.hidden'));
        const hit = { part: 'details', path: shown ? JSON.parse(shown.dataset.nbPath) : null, bar: null, phase: null };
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
        const parts = new Set([hit.part]);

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
        cell.append(make('div', { id: MOVE_HOST_ID, class: 'nb-move-fields' }), addRow('nb-add-row', '+ Add Move here', 'move'));
        moveOpen = { cell, tab, index, parts, api: null, original: JSON.stringify(move), last: null, changed: false };
        moveOpen.api = window.initDawEditor(MOVE_HOST_ID, move, { mode: 'cell', parts, onChange: moveChanged });
        moveOpen.last = JSON.stringify(move);
        pickInForm(hit);
        markCard();

        if (hit.bar === null) {
            const first = cell.querySelector(`#${MOVE_HOST_ID} .frame-part :is(input, select, textarea)`);
            if (first) first.focus({ preventScroll: true });
        }
        cell.scrollIntoView({ block: 'nearest' });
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

    // Only this card, keeping its Blocks below it (cells of their own) and its clip,
    // which would start again from a new element.
    function redrawMoveCard(cell, move, tab) {
        const old = cell.querySelector(':scope > .skill-entry-card');
        if (!old) return;
        const slotId = `strategy-${move.id}`;
        const blocks = old.querySelector(`[id="${CSS.escape(slotId)}"]`);
        const oldMedia = old.querySelector('.skill-media-wrapper');
        let card = null;
        window.drawSkillCard(move, { pageId: window.currentEditorCharId, pageType: 'character', sectionType: tab }, (fresh) => {
            old.replaceWith(fresh);
            card = fresh;
        });
        const slot = card.querySelector(`[id="${CSS.escape(slotId)}"]`);
        if (slot && blocks) slot.replaceWith(blocks);
        markPlaces(card, move);
        if (moveOpen && moveOpen.cell === cell) showPathInCard(card, moveOpen.api.view().path);
        keepClip(oldMedia, card.querySelector('.skill-media-wrapper'), move);
        if (typeof window.initLazyMedia === 'function') window.initLazyMedia(card);
    }

    // The same file in the new card: the old element moves in, still playing.
    function keepClip(oldBox, newBox, move) {
        const srcOf = (box) => {
            const el = box && box.querySelector('.skill-media-img');
            return el ? (el.getAttribute('data-lazy-src') || el.getAttribute('src')) : null;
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
        moveOpen = null;
        cell.classList.remove('nb-open');
        cell.setAttribute('tabindex', '0');
        cell.querySelectorAll(':scope > .nb-tools, :scope > .nb-move-fields, :scope > .nb-add-row').forEach(el => el.remove());
        cell.querySelectorAll('.nb-phase-picked').forEach(el => el.classList.remove('nb-phase-picked'));
        // Opened and closed with nothing changed: the move as it was, without the
        // blanks the form fills in when it opens.
        if (!changed) ownMoves(tab)[index] = JSON.parse(original);
        else if (legendChanged(tab)) drawMoveTab(tab).catch(err => console.error('[Notebook] Drawing the tab again failed:', err));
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
        const { tab } = moveOpen;
        dragCell(e, moveOpen.cell, () => moveCells(tab), (from, to) => {
            const list = ownMoves(tab);
            list.splice(to, 0, list.splice(from, 1)[0]);
            placeMoveCell(to);
        });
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
        const tab = currentTab;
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
        if (!card || !card.contains(t)) return;
        // The card's own tab has already shown its view; the form follows.
        const variantTab = t.closest('.skill-tab-bar > [data-nb-path]');
        if (variantTab) {
            window.setDawPath(JSON.parse(variantTab.dataset.nbPath));
            return;
        }
        if (t.closest(CELL_CONTROLS)) return;
        if (t.closest('a')) e.preventDefault();
        const hit = cardTarget(card, e);
        if (!moveOpen.parts.has(hit.part)) {
            moveOpen.parts.add(hit.part);
            moveOpen.api.redraw();
        }
        if (hit.bar !== null) pickInForm(hit);
    }

    // --- Undo, Redo and the draft ---

    // The page's data and its frame data, as one state.
    const snapshot = () => JSON.stringify([data(), frame()]);

    function paintHistory() {
        const undo = byId('btn-undo');
        const redo = byId('btn-redo');
        if (undo) undo.disabled = history.at <= 0;
        if (redo) redo.disabled = history.at >= history.states.length - 1;
    }

    function recordChange() {
        const now = snapshot();
        if (now !== history.states[history.at]) {
            history.states = history.states.slice(0, history.at + 1);
            history.states.push(now);
            if (history.states.length > HISTORY_LIMIT) history.states.shift();
            history.at = history.states.length - 1;
        }
        paintHistory();
        if (typeof window.saveLocalDraft === 'function') window.saveLocalDraft();
    }

    // In place, so the page's data stays the object every other part holds.
    async function restore(state) {
        const [desc, moves] = JSON.parse(state);
        [[data(), desc], [frame(), moves]].forEach(([target, value]) => {
            Object.keys(target).forEach(k => delete target[k]);
            Object.assign(target, value);
        });
        if (typeof window.saveLocalDraft === 'function') window.saveLocalDraft();
        await drawPage();
        paintHistory();
    }

    async function stepHistory(by) {
        closeAny();
        const at = history.at + by;
        if (at < 0 || at >= history.states.length) return;
        history.at = at;
        await restore(history.states[at]);
    }

    // --- Tabs ---

    function tabChoices() {
        if (isSystem()) return (data().tabs || []).map(t => ({ id: t.tabId, label: t.tabLabel || t.tabId, editable: true }));
        return Array.from(document.querySelectorAll('#editor-tab-nav > button'))
            .filter(b => !b.classList.contains('hidden'))
            .map(b => {
                const id = b.id.replace(/^edit-nav-/, '');
                return { id, label: b.textContent.trim(), editable: id === 'overview' || isMoveTab(id) };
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

    async function showTab(id) {
        closeAny();
        currentTab = id;
        if (!isSystem()) {
            window.currentEditorTabId = id;
            // A move tab is drawn when it is first shown, as the editor's preview does.
            if (isMoveTab(id) && !drawnFrameTabs.has(id)) {
                drawnFrameTabs.add(id);
                await drawPage();
                return;
            }
        }
        showTabNow();
    }

    // --- The bar ---

    // Undo and Redo keep the Workspace's ids, so its Ctrl+Z and Ctrl+Y reach them.
    function buildBar(pane) {
        const bar = make('div', { class: 'nb-bar', role: 'toolbar', 'aria-label': 'Editor' });
        const subtitle = byId('editor-subtitle');
        const title = make('div', { class: 'nb-bar-title' });
        title.append(make('strong', {}, 'Playground'), make('span', { class: 'nb-bar-page' }, subtitle ? subtitle.textContent : ''));
        const tabs = make('select', { id: 'nb-tab', class: 'editor-select nb-tab', 'aria-label': 'Tab' });
        tabChoices().forEach(c => tabs.appendChild(make('option', { value: c.id }, c.editable ? c.label : `${c.label} (view only)`)));
        const button = (id, look, text, tip) => make('button', { type: 'button', id, class: `btn-sys ${look} nb-bar-btn`, 'data-tip': tip }, text);
        const undo = button('btn-undo', 'btn-sys-regular', '⮌', 'Undo (Ctrl+Z)');
        const redo = button('btn-redo', 'btn-sys-regular', '⮎', 'Redo (Ctrl+Y)');
        undo.setAttribute('aria-label', 'Undo');
        redo.setAttribute('aria-label', 'Redo');
        const note = make('p', { id: 'nb-view-only', class: 'nb-view-only' }, 'View only: this tab is edited in the current editor for now.');
        note.hidden = true;
        bar.append(title, tabs, undo, redo,
            button('nb-pull', 'btn-sys-blue', 'Pull', 'Copy any page into the Playground'),
            button('nb-new', 'btn-sys-red', 'New', 'Clear the Playground and start from a blank page'),
            button('nb-leave', 'btn-sys-regular', 'Current editor', 'Back to the current editor'),
            note);
        pane.prepend(bar);
        window.initializeMangaSelects();
        byId('nb-tab').addEventListener('change', (e) => showTab(e.target.value));
        byId('btn-undo').addEventListener('click', () => stepHistory(-1));
        byId('btn-redo').addEventListener('click', () => stepHistory(1));
        byId('nb-pull').addEventListener('click', () => { closeAny(); window.editorPlayground.openPullPicker(); });
        byId('nb-new').addEventListener('click', () => { closeAny(); window.editorPlayground.startNew(); });
        byId('nb-leave').addEventListener('click', () => { closeAny(); window.editorPlayground.setNotebook(false); });
    }

    // --- Pointer and keys ---

    function onPaneClick(e) {
        const t = e.target;
        // A control that drew its form again has left the page: the click was its.
        if (painting || !t.isConnected) return;
        if (t.closest('.nb-bar')) return;

        const addType = t.closest('[data-nb-add-type]');
        if (addType) { addBlock(addType.getAttribute('data-nb-add-type')); return; }
        const addBtn = t.closest('[data-nb-add]');
        if (addBtn) { openAddMenu(addBtn); return; }
        if (addMenu && !addMenu.hidden && !addMenu.contains(t)) closeAddMenu();
        const addMove = t.closest('[data-nb-add-move]');
        if (addMove) { addMoveFrom(addMove); return; }

        if (open && open.cell.contains(t)) {
            const tool = t.closest('[data-nb-tool]');
            if (!tool) return;
            const name = tool.getAttribute('data-nb-tool');
            if (name === 'done') closeCell();
            else if (name === 'up') moveOpenBy(-1);
            else if (name === 'down') moveOpenBy(1);
            else if (name === 'copy') copyOpen();
            else if (name === 'delete') deleteOpen();
            return;
        }

        const profile = t.closest('.nb-profile-toggle');
        if (profile) {
            profileOpen = !profileOpen;
            paintProfileFold(profile, profile.parentElement.nextElementSibling);
            return;
        }

        const folder = t.closest('.nb-folder');
        if (folder) { toggleFolder(folder); return; }

        const cell = t.closest('.nb-cell[data-nb-section]');
        if (moveOpen && moveOpen.cell.contains(t) && !cell) { onOpenMoveClick(e); return; }
        if (cell && !t.closest(CELL_CONTROLS)) {
            // A link in a Block is text to edit here, not a way off the page.
            if (t.closest('a')) e.preventDefault();
            openCell(cell);
            return;
        }
        const move = !cell && t.closest('.nb-move[data-nb-tab]');
        if (move && !t.closest(CELL_CONTROLS)) {
            if (t.closest('a')) e.preventDefault();
            openMove(move, e);
            return;
        }
        if (!cell && !move) closeAny();
    }

    // A phase's tooltip takes a tap for itself (bindTooltip cancels the click that
    // would follow), so a tap on a phase in a Skill Card picks it here too.
    function onPaneTouchEnd(e) {
        if (!e.defaultPrevented || !e.target.closest || !e.target.closest('.nb-move [data-nb-phase]')) return;
        const touch = e.changedTouches && e.changedTouches[0];
        onPaneClick({ target: e.target, clientX: touch ? touch.clientX : 0, preventDefault() {} });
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

    function toggleFolder(row) {
        const box = row.closest('.nb-section');
        const section = blockSections().find(s => byId(s.containerId) === box);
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
        if (e.key === 'Escape') {
            if (addMenu && !addMenu.hidden) {
                const back = addFor;
                closeAddMenu();
                if (back) back.focus();
                return;
            }
            const was = (open && open.cell.contains(e.target) && open.cell)
                || (moveOpen && moveOpen.cell.contains(e.target) && moveOpen.cell);
            if (was) {
                closeAny();
                was.focus();
            }
            return;
        }
        if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('.nb-cell[data-nb-section]:not(.nb-open)')) {
            e.preventDefault();
            openCell(e.target);
        } else if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('.nb-move[data-nb-tab]:not(.nb-open)')) {
            e.preventDefault();
            openMove(e.target, null);
        } else if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('.nb-move [data-nb-phase]')) {
            // A phase's tooltip makes it a Tab stop; Enter picks it, as a click does.
            e.preventDefault();
            onPaneClick({ target: e.target, clientX: 0, preventDefault() {} });
        }
    }

    /**
     * Starts the notebook on the page the editor has open. Called by the
     * Playground (editor-playground.js) once the editor has booted.
     * @since v1.3
     */
    window.startNotebook = async function () {
        if (!['character', 'system'].includes(window.currentEditorPageType || 'character')) {
            window.editorAlert('The new editor opens character and system pages so far, so this page stays in the current editor.');
            return;
        }
        const pane = document.querySelector('.live-preview-pane');
        const builder = byId('interactive-builder');
        if (!pane || !builder) throw new Error('The editor has no preview pane to draw in.');

        // The Workspace's Block editor goes: a cell's must be the only one on the page.
        builder.innerHTML = '';
        window.notebookEditor = { blockChanged: commitOpen };

        currentTab = isSystem()
            ? ((data().tabs || [])[0] || {}).tabId
            : (window.currentEditorTabId || 'overview');
        buildBar(pane);
        pane.addEventListener('click', onEditMoveButton, true);
        pane.addEventListener('click', onPaneClick);
        pane.addEventListener('touchend', onPaneTouchEnd);
        pane.addEventListener('keydown', onPaneKey);
        pane.addEventListener('pointerdown', (e) => {
            if (!e.target.closest('[data-nb-tool="drag"]')) return;
            if (open && open.cell.contains(e.target)) dragOpen(e);
            else if (moveOpen && moveOpen.cell.contains(e.target)) dragMove(e);
        });
        pane.addEventListener('change', (e) => {
            if (open && e.target.matches('.nb-folder-pick') && open.cell.contains(e.target)) setOpenFolder(e.target.value);
        });
        // Leaving inside the builder's typing wait keeps the last keystrokes.
        window.addEventListener('pagehide', () => {
            commitOpen();
            moveChanged();
        });

        await drawPage();
        // A move tab the editor opened on shows one move; the notebook draws them all.
        await showTab(currentTab);
        // Shown once drawn, so a failure leaves the Playground's own message on a page
        // that still looks like the editor.
        document.body.classList.add('notebook-on');
        // The page from its top: the editor's preview may have followed a Block down.
        pane.scrollTop = 0;
        history.states = [snapshot()];
        history.at = 0;
        paintHistory();
    };
})();
