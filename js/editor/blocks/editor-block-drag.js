/**
 * Dragging in the Block list, with pointer events so mouse and touch share one
 * path: a Block by its handle (or its left edge when handles are hidden), a whole
 * folder by its header, a new Block from the Add Block menu, and dropping into a
 * container. initStrategyBlockBuilder (editor-blocks.js) calls initBlockDrag on
 * each draw.
 * @since v0.4, as part of editor.js
 * @touches the Block list (getActiveBlocks, renderBlockList, saveBlockHistory),
 *   the folders (editor-folders.js), updateLivePreview (editor-sync.js), Config's
 *   hideDragHandle
 * @watch every landing is settled (settleFolderAt), or a folder splits into two
 *   with one name. A drag ends in a click on the element it began on, which is
 *   swallowed.
 * @see docs/block-editor.md
 */

/**
 * Marks where a Block landed, a frame later so it lands on the new card. With
 * wholeFolder, the folder flashes, since a shut one shows no cards.
 */
function flashMovedBlock(index, wholeFolder = false) {
    requestAnimationFrame(() => {
        const found = document.querySelector(`#block-list .block-card[data-index="${index}"]`);
        const card = wholeFolder && found ? found.closest('.block-folder') : found;
        if (!card) return;
        card.classList.remove('block-just-moved');
        void card.offsetWidth; // restarts the animation if the same card moves twice
        card.classList.add('block-just-moved');
        setTimeout(() => card.classList.remove('block-just-moved'), 1400);
    });
}

/**
 * A drag moves an array element and says nothing of folders, so every landing
 * is settled: dropped between two members it joins, dragged clear it leaves.
 * Otherwise the run splits into two folders with one name.
 */
function settleFolderAt(blocks, index) {
    if (index < 0) return;
    if (typeof window.reconcileFolderAt === 'function') {
        window.reconcileFolderAt(blocks, index);
    }
}

/**
 * Wires dragging for the Block list just drawn and its Add Block menu.
 */
window.initBlockDrag = function (blockList, popupMenu) {
    // Dragging, with pointer events so mouse and touch share one path (native drag
    // and drop never fires from touch). An Add Block button spawns a Block, a card's
    // handle moves one, and both feed the same drop logic.
    const DRAG_THRESHOLD = 6; // px of movement before a press is a drag, not a tap
    // The left-edge grab strip when the handle is hidden. Must match the width of
    // .block-card::before in style/editor.css.
    const BLOCK_DRAG_EDGE_PX = 12;

    // The order of the tests is the design: the nesting strip is inside a card, so
    // it comes first; a folder header is outside every card, so it comes last.
    const NO_DROP = {
        card: null, dropIndex: null, isBottom: false,
        folderHead: null, headEl: null, nestInto: null, nestEl: null,
    };

    // allowNest is false for a whole folder, which cannot go inside a Block.
    function computeDropTarget(clientX, clientY, allowNest = true) {
        const under = document.elementFromPoint(clientX, clientY);
        if (!under) return NO_DROP;

        // An accordion's or a Combo Card's "EDIT INNER BLOCKS" strip: a drop there goes
        // inside that Block.
        const nest = allowNest && under.closest('.accordion-inner-block-wrapper');
        if (nest) {
            const host = nest.closest('.block-card');
            if (host) {
                return Object.assign({}, NO_DROP, {
                    nestInto: parseInt(host.getAttribute('data-index')),
                    nestEl: nest,
                });
            }
        }

        const card = under.closest('.block-card');
        if (!card) {
            // A folder header is a target: the only way into a shut folder.
            const head = under.closest('.block-folder-head');
            const shell = head ? head.closest('.block-folder') : null;
            return Object.assign({}, NO_DROP, {
                folderHead: shell ? shell.getAttribute('data-folder') : null,
                headEl: head || null,
            });
        }

        const bounding = card.getBoundingClientRect();
        const isBottom = clientY > bounding.y + bounding.height / 2;
        const cardIndex = parseInt(card.getAttribute('data-index'));
        return Object.assign({}, NO_DROP, {
            card,
            dropIndex: isBottom ? cardIndex + 1 : cardIndex,
            isBottom,
        });
    }

    // Where a dragged folder would land: the slot before which it goes, out of any
    // other folder, and what to mark there. Null over nothing, or where it already is.
    function folderDropAt(clientX, clientY, ownRun) {
        const target = computeDropTarget(clientX, clientY, false);
        let raw = null;
        if (target.card) raw = target.dropIndex;
        else if (target.headEl) {
            // A folder's header: just above that folder.
            const first = target.headEl.closest('.block-folder').querySelector('.block-card[data-index]');
            if (first) raw = parseInt(first.getAttribute('data-index'), 10);
        }
        if (raw === null) return null;

        const blocks = window.getActiveBlocks();
        const slot = window.folderDropSlot(blocks, raw);
        if (ownRun && slot >= ownRun.start && slot <= ownRun.end + 1) return null;

        const atEnd = slot >= blocks.length;
        const card = blockList.querySelector(`.block-card[data-index="${atEnd ? blocks.length - 1 : slot}"]`);
        if (!card) return null;
        return {
            slot,
            mark: card.closest('.block-folder') || card,
            edge: atEnd ? 'drag-over-bottom' : 'drag-over-top',
        };
    }

    function finishFolderDrop(payload, slot) {
        if (slot === null) return;
        const activeBlocks = window.getActiveBlocks();
        const run = window.blockFolderRunContaining(activeBlocks, payload.folderFrom);
        if (!run || (slot >= run.start && slot <= run.end + 1)) return;
        // The state before the move, so UNDO steps back over exactly this move.
        window.saveBlockHistory();
        const landedAt = window.moveBlockFolder(activeBlocks, payload.folderFrom, slot);
        renderBlockList();
        updateLivePreview();
        flashMovedBlock(landedAt, true);
    }

    // A Block a drop can go inside: one with a `content` array, so a new container
    // type works here without a change.
    function nestHost(blocks, index) {
        if (index === null || index === undefined || index < 0) return null;
        const host = blocks[index];
        if (!host) return null;
        if (!Array.isArray(host.content)) return null;
        return host;
    }

    function finishBlockDrop(payload, dropIndex, folderHead, nestInto) {
        const activeBlocks = window.getActiveBlocks();

        if (payload.blockType) {
            window.saveBlockHistory(); // before the change
            const newBlock = window.spawnBlockWithAuthor(payload.blockType);
            let landedAt;
            if (nestHost(activeBlocks, nestInto)) {
                activeBlocks[nestInto].content.push(newBlock);
                landedAt = nestInto;
            } else if (folderHead) {
                const run = typeof window.blockFolderRunNamed === 'function'
                    ? window.blockFolderRunNamed(activeBlocks, folderHead)
                    : null;
                landedAt = run ? run.start : activeBlocks.length;
                newBlock.folder = folderHead;
                const folderColor = typeof window.blockFolderColor === 'function'
                    ? window.blockFolderColor(activeBlocks, folderHead) : '';
                if (folderColor) newBlock.folderColor = folderColor;
                activeBlocks.splice(landedAt, 0, newBlock);
            } else if (dropIndex === null) {
                activeBlocks.push(newBlock);
                landedAt = activeBlocks.length - 1;
            } else {
                activeBlocks.splice(dropIndex, 0, newBlock);
                landedAt = dropIndex;
                settleFolderAt(activeBlocks, landedAt);
            }
            renderBlockList();
            updateLivePreview();
            flashMovedBlock(landedAt);
        } else if (nestHost(activeBlocks, nestInto) && payload.fromIndex !== nestInto) {
            // Into an accordion: a level of its own, unlike a folder.
            window.saveBlockHistory();
            const item = activeBlocks.splice(payload.fromIndex, 1)[0];
            // A folder belongs to the level the Block left.
            delete item.folder;
            delete item.folderColor;
            const hostIndex = payload.fromIndex < nestInto ? nestInto - 1 : nestInto;
            activeBlocks[hostIndex].content.push(item);
            renderBlockList();
            updateLivePreview();
            flashMovedBlock(hostIndex);
        } else if (folderHead && typeof window.dropBlockIntoFolderHead === 'function') {
            window.saveBlockHistory();
            const landedAt = window.dropBlockIntoFolderHead(activeBlocks, payload.fromIndex, folderHead);
            if (landedAt < 0) return;
            renderBlockList();
            updateLivePreview();
            flashMovedBlock(landedAt);
        } else if (dropIndex !== null) {
            let target = dropIndex;
            if (payload.fromIndex < target) target--;
            if (payload.fromIndex !== target) {
                window.saveBlockHistory();
                const item = activeBlocks.splice(payload.fromIndex, 1)[0];
                activeBlocks.splice(target, 0, item);
                settleFolderAt(activeBlocks, target);
                renderBlockList();
                updateLivePreview();
                flashMovedBlock(target);
            }
        }
        // Empty space under the pointer: nothing happens.
    }

    // A drag ends in a click on the element it began on (the pointer was captured),
    // and on an Add Block button that click adds a second Block. Swallowed for this
    // gesture only: it comes in the same dispatch as the pointerup.
    function swallowClickAfterDrag(el) {
        const swallow = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
        el.addEventListener('click', swallow, { capture: true, once: true });
        setTimeout(() => el.removeEventListener('click', swallow, { capture: true }), 0);
    }

    // The whole drag for one pointerdown. It takes the browser's own event, since
    // setPointerCapture throws on a synthetic one, so the Add Block buttons and the
    // delegated card handles can share it. ghostLabel is the pill by the pointer.
    function startBlockPointerDrag(e, el, payload, ghostLabel) {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        e.preventDefault();

        const startX = e.clientX, startY = e.clientY;
        let dragging = false;
        let ghost = null;
        let currentCard = null;
        let lastDropIndex = null;
        let sourceCard = null;
        let currentHead = null;
        let lastFolderHead = null;
        let currentNest = null;
        let lastNestInto = null;
        // A whole folder drops between Blocks and folders, never into either.
        const movingFolder = payload.folderFrom !== undefined;
        const ownRun = movingFolder ? window.blockFolderRunContaining(window.getActiveBlocks(), payload.folderFrom) : null;
        let currentMark = null;
        let lastSlot = null;

        el.setPointerCapture(e.pointerId);

        function positionGhost(ev) {
            ghost.style.left = `${ev.clientX}px`;
            ghost.style.top = `${ev.clientY}px`;
        }

        function updateHighlight(ev) {
            if (movingFolder) {
                const drop = folderDropAt(ev.clientX, ev.clientY, ownRun);
                if (currentMark) currentMark.classList.remove('drag-over-top', 'drag-over-bottom');
                currentMark = drop ? drop.mark : null;
                if (currentMark) currentMark.classList.add(drop.edge);
                lastSlot = drop ? drop.slot : null;
                return;
            }
            const { card, dropIndex, isBottom, folderHead, headEl, nestInto, nestEl } = computeDropTarget(ev.clientX, ev.clientY);
            if (card !== currentCard) {
                if (currentCard) currentCard.classList.remove('drag-over-top', 'drag-over-bottom');
                currentCard = card;
            }
            if (card) {
                card.classList.toggle('drag-over-bottom', isBottom);
                card.classList.toggle('drag-over-top', !isBottom);
            }
            if (headEl !== currentHead) {
                if (currentHead) currentHead.classList.remove('drag-over-folder');
                currentHead = headEl;
                if (currentHead) currentHead.classList.add('drag-over-folder');
            }
            if (nestEl !== currentNest) {
                if (currentNest) currentNest.classList.remove('drag-over-nest');
                currentNest = nestEl;
                // Never a Block's own nesting strip: that drop is refused.
                if (currentNest && payload.fromIndex !== nestInto) {
                    currentNest.classList.add('drag-over-nest');
                }
            }
            lastDropIndex = dropIndex;
            lastFolderHead = folderHead;
            lastNestInto = nestInto;
        }

        function startDrag(ev) {
            dragging = true;
            window.editorSound?.('lift');
            popupMenu.classList.remove('active');
            if (payload.fromIndex !== undefined) {
                sourceCard = blockList.querySelector(`.block-card[data-index="${payload.fromIndex}"]`);
                if (sourceCard) sourceCard.classList.add('block-card-dragging');
            } else if (movingFolder) {
                const member = blockList.querySelector(`.block-card[data-index="${payload.folderFrom}"]`);
                sourceCard = member ? member.closest('.block-folder') : null;
                if (sourceCard) sourceCard.classList.add('block-card-dragging');
            }
            ghost = document.createElement('div');
            ghost.className = 'block-drag-ghost';
            ghost.textContent = ghostLabel;
            document.body.appendChild(ghost);
            positionGhost(ev);
        }

        function cleanup() {
            el.removeEventListener('pointermove', onMove);
            el.removeEventListener('pointerup', onUp);
            el.removeEventListener('pointercancel', onCancel);
            if (sourceCard) sourceCard.classList.remove('block-card-dragging');
            if (ghost) { ghost.remove(); ghost = null; }
            if (currentCard) currentCard.classList.remove('drag-over-top', 'drag-over-bottom');
            if (currentHead) currentHead.classList.remove('drag-over-folder');
            if (currentNest) currentNest.classList.remove('drag-over-nest');
            if (currentMark) currentMark.classList.remove('drag-over-top', 'drag-over-bottom');
        }

        function onMove(ev) {
            if (!dragging) {
                if (Math.abs(ev.clientX - startX) > DRAG_THRESHOLD || Math.abs(ev.clientY - startY) > DRAG_THRESHOLD) {
                    startDrag(ev);
                } else {
                    return;
                }
            }
            positionGhost(ev);
            updateHighlight(ev);
        }

        function onUp() {
            const dropIndex = lastDropIndex;
            const folderHead = lastFolderHead;
            const nestInto = lastNestInto;
            const slot = lastSlot;
            cleanup();
            if (dragging) {
                swallowClickAfterDrag(el);
                window.editorSound?.('drop');
                if (movingFolder) finishFolderDrop(payload, slot);
                else finishBlockDrop(payload, dropIndex, folderHead, nestInto);
            }
        }

        function onCancel() {
            cleanup();
        }

        el.addEventListener('pointermove', onMove);
        el.addEventListener('pointerup', onUp);
        el.addEventListener('pointercancel', onCancel);
    }

    popupMenu.querySelectorAll('.add-block-btn').forEach(btn => {
        const blockType = btn.getAttribute('data-type');
        btn.addEventListener('pointerdown', (e) => {
            startBlockPointerDrag(e, btn, { blockType }, `+ ${blockType}`);
        });
    });

    // Delegated: a card's handle is redrawn with it. With handles hidden in Config,
    // a card's left edge is the handle: the strip is the card's border and padding.
    blockList.addEventListener('pointerdown', (e) => {
        // A whole folder: the handle on its header, or with handles hidden the
        // header's left edge.
        const folderHead = e.target.closest('.block-folder-head');
        if (folderHead) {
            const shell = folderHead.closest('.block-folder');
            const member = shell.querySelector('.block-card[data-index]');
            const handle = e.target.closest('.block-folder-handle');
            const onEdge = !handle && e.target === folderHead
                && window.editorConfig && window.editorConfig.get('hideDragHandle')
                && e.clientX - shell.getBoundingClientRect().left <= BLOCK_DRAG_EDGE_PX;
            if (!member || (!handle && !onEdge)) return;
            startBlockPointerDrag(e, handle || folderHead, { folderFrom: parseInt(member.getAttribute('data-index'), 10) }, 'Move folder');
            return;
        }

        const handle = e.target.closest('.drag-handle');
        const card = (handle || e.target).closest('.block-card');
        if (!card) return;
        const onEdge = !handle && e.target === card
            && window.editorConfig && window.editorConfig.get('hideDragHandle')
            && e.clientX - card.getBoundingClientRect().left <= BLOCK_DRAG_EDGE_PX;
        if (!handle && !onEdge) return;
        startBlockPointerDrag(e, handle || card, { fromIndex: parseInt(card.getAttribute('data-index')) }, 'Move block');
    });
};
