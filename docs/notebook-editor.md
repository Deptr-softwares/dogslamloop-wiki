# The notebook editor

The new editor, tried in the Editor Playground: "Try the new editor" on the Playground's banner turns it on for that browser, and Current editor turns it off. The page is drawn full width by the reader's own renderer, each Block a cell. Clicking a Block opens its fields in its place, with its tools on its top edge, and closing it draws the result. A move's Skill Card is a cell too: clicking it keeps the card, drawn again after every change, with the Frame Data form under it. So far it edits the Blocks of a system page's sections, a character's Overview (Character Overview, General Strategy and the custom tabs) and the move tabs (each move and the Blocks under it); the other tabs show as readers see them. The other tabs, the tools and edit.html itself follow in later batches (D-3c to D-3e).

## Files

- `js/editor/notebook/notebook.js`: the notebook: drawing the page with its cells, opening and closing a Block or a move, the tools on the open Block (drag, up, down, copy, delete, folder, + Add Block here) and on the open move (drag, up, down, delete, + Add Move here), folder rows, Undo and Redo, the tab picker and the bar.
- `js/editor/tabs/editor-framedata.js`: the Frame Data form, which an open move runs in its `'cell'` mode (`docs/frame-data-editor.md`).
- `js/pages/core/skill_card.js`: `drawSkillCard`, the reader's Skill Card for one move, which the notebook draws again after each change.
- `style/notebook.css`: its look. Loaded with it, never on a page of its own.
- `js/editor/tools/editor-playground.js`: the switch, and loading the two files above when it is on.

## Data

- `page_data.desc_data` and `page_data.frame_data`, through `window.currentEditorDescData` and `window.currentEditorFrameData`: every change goes into them as it happens, and the Playground's draft (`localStorage` `dsl_playground`) saves them after each change.
- `localStorage` `dsl_notebook_editor`: the switch, per browser.

## Watch for

- One Block editor at a time. An open cell runs the Workspace's own Block editor over its one Block (`initStrategyBlockBuilder` in `'cell'` mode), and both would own `#block-list`, so the notebook empties the Workspace when it starts and opens one Block at a time.
- While the notebook is on, `updateLivePreview` hands the open Block to the notebook (`window.notebookEditor.blockChanged`), and a sync of the Block buffer only saves the draft: the buffer holds one Block, never a section.
- A cell's place is its `data-nb-index`, and a list's cells are always in the list's order. Every tool that moves a Block moves its cell and calls `bindSection`, which numbers the cells and redraws the folder rows.
- Cells come from the renderer's anchor hook (`window.previewBlockAnchor`), set only while the notebook draws. `loadPageDescriptions` draws before its first wait when the editor gives it the data, so a move's write-up, drawn later, gets no cells.
- A Block whose type shares a wrapper with its neighbours (`BLOCK_GROUPS`, the Collaborator) is drawn again with its whole list, since its cell sits inside that wrapper.
- A closed cell draws no box of its own, so the page reads as a reader's; a cell holding only a floated picture has no height, and a click on the picture reaches it.
- An open move runs the Frame Data form in its `'cell'` mode on the page's move itself, and the form reports every change (`onChange`), after which the notebook draws that one card again. The card's Blocks (cells of their own) and its clip are moved into the new card, so they stay the same elements. The form fills in blanks when it opens (`media`, `stats`, `variants`), so a move opened and closed with nothing changed is put back as it was.
- The reader draws a move's Blocks 300ms after the page (`window.moveStrategiesDrawn`). The notebook waits for that and draws them again with cells, or they would come back without them.
- A card's Micro Variant tabs, timelines and phases are marked with their place in the move after each draw (`data-nb-path`, `data-nb-bar`, `data-nb-phase`), which is how a tap on one picks the same thing in the form. A phase's tooltip cancels the click a tap would make (`bindTooltip`), so the notebook picks a phase on `touchend` too, and on Enter, since the tooltip makes each phase a Tab stop.
- A click whose target has left the page is ignored: a form button that draws its form again (a table's +Row, a Frame Data step) removes itself before its click reaches the notebook, which would read it as a click outside the cell.
- An open cell stays in sight inside a shut folder (`.nb-cell.nb-open` comes after `.nb-folded` in `notebook.css`), and a tool that moves it into one opens that folder, so it is still there once closed.
- Tests: `tests/notebook-editor.spec.js` and `tests/notebook-moves.spec.js`, on three frozen pages in `tests/fixtures/` opened as the Playground's draft.

## Decisions

Newest first. One entry per decision.

- **2026-12-05, v1.3, #333.** An open move keeps its Skill Card as readers see it, drawn again after every change, with the Frame Data form under it, and the form draws no timeline of its own: a phase is picked by tapping it in the card (the owner's pick, "The page's own, live"). Turned down: today's form in the card's place, where the timeline edited is the form's colour blocks and the one readers see is the card's. Only the open card is drawn again, and its Blocks and its clip are kept.
- **2026-12-05, v1.3, #333.** The form under an open move shows the part that was clicked: the move's name, media or stats open Move details and stats, its Frame Track opens the Frame Track's fields, and the other part is one row, a tap away (the owner's pick, "The part you clicked"). Turned down: every field at once, as today's Workspace has it, measured at 974px on a phone for a typical move and 1,855px for the biggest live one.
- **2026-12-05, v1.3, #333.** A phase too thin to tap is reached with step buttons, previous and next along its track, 32px each and on the arrow keys, under "Phase 3 of 9" (the owner's pick, "Step buttons"). A tap on a track's empty end picks its nearest phase. Measured on live data: the Frame Track draws 5px a frame at every width, and 404 of 1,260 counted phases are under 24px wide, 369 of them a single frame, in 130 of the 149 moves with phases. Turned down: a list of each track's phases, and a zoom.
- **2026-12-05, v1.3, #333.** An open move has drag, up, down, delete and Done on its top edge and + Add Move here under it, which asks for a name and id as the current editor does; an empty tab has + Add Move. No copy, since a move's id must be unique and the current editor has none, and no folder. The card's Edit Move button opens the move in place. Claude's calls.
- **2026-12-05, v1.3, #333.** One Undo covers the frame data and the Blocks: each state is the two together, restored in place. The current editor's Frame Data form stays outside its UNDO, since it retires with the old editor. The notebook edits the character state that is open; switching states comes with the other tabs. Claude's calls.
- **2026-12-05, v1.3, #332.** The notebook is tried in the Playground behind a switch, and its files load only when the switch is on (the owner's pick, "A switch in the Playground"). Reader pages and today's editor are as they were.
- **2026-12-05, v1.3, #332.** A Block opens with its fields in its place, and its result shows when it closes, not while typing (the owner's pick, "Fields in its place"; Claude had suggested the fields under the live Block). One Block is open at a time; Done, Escape or a click elsewhere closes it, and only that Block is drawn again, so a clip elsewhere on the page keeps playing.
- **2026-12-05, v1.3, #332.** A Block's tools sit on its top edge while it is open, with + Add Block here under it (the owner's pick, "On the open Block"). Turned down: one toolbar under the editor's bar, about 46px of the screen at all times.
- **2026-12-05, v1.3, #332.** Folders are folded groups, a row with the folder's name, colour and count, starting shut as the Workspace's do (the owner's pick, "Folded groups, like today", and v0.20's "keep folder collapsed"). A shut folder hides its Blocks, so the page does not always read as a reader's. Renaming a folder and its colour stay in the current editor for now.
- **2026-12-05, v1.3, #332.** On a phone a character's profile card is folded into one row ("Profile card", view only), starting shut, where the reader's page stacks it above the Overview (640px and under), so the Overview's Blocks come first (the owner's pick, "Fold the card"). Measured on 26 live characters at 390 by 844: the card was 376 to 1,258px tall, and the first Overview Block or folder sat at 579 to 1,461px, off the first screen on 24 of them. Turned down: the reader's layout as it is, which kept the page identical to a reader's on a phone.
- **2026-12-05, v1.3, #332.** The page is drawn by the reader's `loadPageDescriptions`, each top-level Block wrapped in a cell through the anchor hook, rather than by the editor's own Overview preview (`renderFullOverviewPreview`, a second copy). A list this batch does not edit loses its cells. Claude's call.
- **2026-12-05, v1.3, #332.** An open cell is the Workspace's Block editor over one Block, so every form, button and picker is the one the Workspace uses. Turned down: a second set of handlers for the forms, which would drift from the first. Claude's call.
- **2026-12-05, v1.3, #332.** Edits go into the page's data as they happen, with no buffer and no Sync, and Undo keeps up to 50 copies of the page's data, one per change. Claude's calls.
- **2026-12-05, v1.3, #332.** An open cell clears floats, so its fields never sit beside a picture; a closed one keeps the reader's layout. A link in a closed Block opens the Block rather than leaving the editor; buttons, tabs and a video's own controls keep doing what they do. Claude's calls.
