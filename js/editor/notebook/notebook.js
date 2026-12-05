/**
 * The notebook editor, tried in the Editor Playground: the page drawn full width
 * by the reader's own renderer, each Block a cell. Clicking a cell opens its form
 * in its place (the Block editor's own, over that one Block), with its tools on
 * its top edge, and closing it draws the Block again. Edits go straight into the
 * page's data, so nothing waits for a Sync.
 * @since v1.3
 * @touches window.currentEditorDescData (written directly), loadPageDescriptions,
 *   populateTextSection, drawBlockInto, drawBlockListInto, blockGroupOf, bindDrawnBlocks,
 *   consolidateTabContributors and window.previewBlockAnchor (page_render.js);
 *   initStrategyBlockBuilder, currentStrategyBlocks, ADD_BLOCK_GROUPS and
 *   blockSummary (editor-blocks.js); the folder helpers (editor-folders.js);
 *   saveLocalDraft (editor-drafts.js); window.editorPlayground
 * @watch one Block is open at a time, and its form is the only Block editor on the
 *   page: the Workspace's is emptied when the notebook starts, since both would own
 *   #block-list. A cell's place in its list is its data-nb-index, and the cells of
 *   a list are always in the list's order: every change that moves a Block moves
 *   its cell and calls bindSection.
 * @see docs/notebook-editor.md
 */
(function () {
    'use strict';

    const HOST_ID = 'nb-cell-editor';
    const HISTORY_LIMIT = 50;
    // A click on these does what it does on the page; anywhere else in a cell opens
    // it, a clip included (its own buttons are buttons).
    const CELL_CONTROLS = 'button, summary, input, select, textarea, label, iframe, '
        + '[role="button"], [data-player-toggle], [data-sbox-tab]';

    let open = null; // { cell, section, index }
    let currentTab = null;
    const history = { states: [], at: -1 };
    // Open folders, by section and name: every folder starts shut, as the Workspace's.
    const openFolders = new Set();
    const drawnFrameTabs = new Set();

    const byId = (id) => document.getElementById(id);
    const isSystem = () => window.currentEditorPageType === 'system';
    const data = () => window.currentEditorDescData || {};
    const clone = (value) => JSON.parse(JSON.stringify(value));

    // The Block lists this batch edits, read from the data each time: an Undo puts
    // new arrays in place. own() makes the list when a first Block goes in.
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
        return [
            { key: 'overview', containerId: 'overview-text-subnode', title: 'Character Overview', ...field('overview') },
            { key: 'strategy', containerId: 'overview-strategy-subnode', title: 'General Strategy', ...field('strategy') },
            ...(d.extras || []).map((extra, i) => ({
                key: `extra-${i}`, containerId: `overview-extra-${i}`, title: extra.title,
                list: () => extra.content,
                own: () => (Array.isArray(extra.content) ? extra.content : (extra.content = [])),
            })),
        ].map(s => ({ ...s, tabEl: 'tab-overview', context: '' }));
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
        const tab = byId(section.tabEl);
        if (!tab) return;
        const scratch = document.implementation.createHTMLDocument('');
        blockSections().filter(s => s.tabEl === section.tabEl).forEach(s => {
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
    // editable list in a cell. Lists this batch does not edit lose their cells.
    // Given the editor's data, loadPageDescriptions draws before its first wait, so
    // the cells end there and a move's write-up, drawn later, gets none.
    async function drawPage() {
        await withCells(() => window.loadPageDescriptions(window.currentEditorCharId, isSystem() ? 'system' : 'character'));
        const boxes = blockSections().map(s => byId(s.containerId)).filter(Boolean);
        document.querySelectorAll('.live-preview-pane .nb-cell').forEach(cell => {
            if (!boxes.some(box => box.contains(cell))) cell.replaceWith(...cell.childNodes);
        });
        blockSections().forEach(bindSection);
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
        const box = byId(section.containerId);
        if (!box) return;
        withCells(() => window.populateTextSection(section.containerId, section.title, section.list() || [], section.context));
        box.querySelectorAll('.aggregated-contributors-footer').forEach(f => f.remove());
        if (typeof window.applyInternalStyling === 'function') window.applyInternalStyling();
        if (typeof window.renderMathIfAny === 'function') window.renderMathIfAny(box);
        bindSection(section);
        refreshFooter(section);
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

    function addRow(className, label) {
        const row = make('div', { class: className });
        row.appendChild(make('button', { type: 'button', class: 'btn-sys btn-sys-green nb-add-btn', 'data-nb-add': '', 'aria-expanded': 'false' }, label));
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

    function openParts(section, index) {
        const tools = make('div', { class: 'nb-tools', role: 'toolbar', 'aria-label': 'This block' });
        const tool = (name, glyph, label) => make('button',
            { type: 'button', class: 'btn-sys btn-sys-regular nb-tool', 'data-nb-tool': name, 'aria-label': label, 'data-tip': label }, glyph);
        const pick = make('select', { class: 'editor-select nb-folder-pick', 'aria-label': 'Folder' });
        fillFolderPick(pick, section.list() || [], index);
        tools.append(
            tool('drag', '⠿', 'Drag to move this block'),
            tool('up', '▲', 'Move up'),
            tool('down', '▼', 'Move down'),
            tool('copy', '⧉', 'Copy this block below it'),
            tool('delete', '✖', 'Delete this block'),
            pick,
            make('button', { type: 'button', class: 'btn-sys btn-sys-green nb-done', 'data-nb-tool': 'done' }, 'Done'));
        return [tools, make('div', { id: HOST_ID, class: 'nb-cell-editor' }), addRow('nb-add-row', '+ Add Block here')];
    }

    function openCell(cell) {
        if (open && open.cell === cell) return;
        if (open) closeCell();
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

    // Dragged by its handle, with a line where it will land, among the cells shown.
    function dragOpen(e) {
        e.preventDefault();
        const { section, cell } = open;
        const handle = e.target.closest('[data-nb-tool="drag"]');
        if (handle && handle.setPointerCapture) handle.setPointerCapture(e.pointerId);
        const line = document.createElement('div');
        line.className = 'nb-drop-line';
        let slot = null;

        const onMove = (ev) => {
            const shown = cellsOf(section).filter(c => c !== cell && c.getClientRects().length);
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
            if (slot === null || !open || open.cell !== cell) return;
            const from = open.index;
            const to = slot > from ? slot - 1 : slot;
            if (to === from) return;
            commitOpen();
            const list = section.own();
            list.splice(to, 0, list.splice(from, 1)[0]);
            window.reconcileFolderAt(list, to);
            moveOpenCell(to);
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

    // --- Undo, Redo and the draft ---

    const snapshot = () => JSON.stringify(data());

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
        const target = data();
        Object.keys(target).forEach(k => delete target[k]);
        Object.assign(target, JSON.parse(state));
        if (typeof window.saveLocalDraft === 'function') window.saveLocalDraft();
        await drawPage();
        paintHistory();
    }

    async function stepHistory(by) {
        closeCell();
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
                return { id, label: b.textContent.trim(), editable: id === 'overview' };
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
        closeCell();
        currentTab = id;
        if (!isSystem()) {
            window.currentEditorTabId = id;
            // A move tab is drawn when it is first shown, as the editor's preview does.
            if ((window.FRAME_MOVE_CATEGORIES || []).includes(id) && !drawnFrameTabs.has(id)) {
                drawnFrameTabs.add(id);
                await window.loadMoveSection(window.currentEditorCharId, id, null, 'character');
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
        byId('nb-pull').addEventListener('click', () => { closeCell(); window.editorPlayground.openPullPicker(); });
        byId('nb-new').addEventListener('click', () => { closeCell(); window.editorPlayground.startNew(); });
        byId('nb-leave').addEventListener('click', () => { closeCell(); window.editorPlayground.setNotebook(false); });
    }

    // --- Pointer and keys ---

    function onPaneClick(e) {
        const t = e.target;
        // A control that drew its form again has left the page: the click was its.
        if (!t.isConnected) return;
        if (t.closest('.nb-bar')) return;

        const addType = t.closest('[data-nb-add-type]');
        if (addType) { addBlock(addType.getAttribute('data-nb-add-type')); return; }
        const addBtn = t.closest('[data-nb-add]');
        if (addBtn) { openAddMenu(addBtn); return; }
        if (addMenu && !addMenu.hidden && !addMenu.contains(t)) closeAddMenu();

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
        if (cell && !t.closest(CELL_CONTROLS)) {
            // A link in a Block is text to edit here, not a way off the page.
            if (t.closest('a')) e.preventDefault();
            openCell(cell);
            return;
        }
        if (open && !cell) closeCell();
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
            if (open && open.cell.contains(e.target)) {
                const cell = open.cell;
                closeCell();
                cell.focus();
            }
            return;
        }
        if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('.nb-cell[data-nb-section]:not(.nb-open)')) {
            e.preventDefault();
            openCell(e.target);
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
        pane.addEventListener('click', onPaneClick);
        pane.addEventListener('keydown', onPaneKey);
        pane.addEventListener('pointerdown', (e) => {
            if (open && e.target.closest('[data-nb-tool="drag"]') && open.cell.contains(e.target)) dragOpen(e);
        });
        pane.addEventListener('change', (e) => {
            if (open && e.target.matches('.nb-folder-pick') && open.cell.contains(e.target)) setOpenFolder(e.target.value);
        });
        // Leaving inside the builder's typing wait keeps the last keystrokes.
        window.addEventListener('pagehide', () => commitOpen());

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
