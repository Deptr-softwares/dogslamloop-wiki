# The notebook editor

The new editor, tried in the Editor Playground: "Try the new editor" on the Playground's banner turns it on for that browser, and Current editor turns it off. The page is drawn full width by the reader's own renderer, each Block a cell. Clicking a Block opens its fields in its place, with its tools on its top edge, and closing it draws the result. So far it edits the Blocks of a system page's sections and of a character's Overview (Character Overview, General Strategy and the custom tabs); the other tabs show as readers see them. Frame data, the other tabs, the tools and edit.html itself follow in later batches (D-3b to D-3e).

## Files

- `js/editor/notebook/notebook.js`: the notebook: drawing the page with its cells, opening and closing a Block, the tools on the open Block (drag, up, down, copy, delete, folder, + Add Block here), folder rows, Undo and Redo, the tab picker and the bar.
- `style/notebook.css`: its look. Loaded with it, never on a page of its own.
- `js/editor/tools/editor-playground.js`: the switch, and loading the two files above when it is on.

## Data

- `page_data.desc_data`, through `window.currentEditorDescData`: every change goes into it as it happens, and the Playground's draft (`localStorage` `dsl_playground`) saves it after each change.
- `localStorage` `dsl_notebook_editor`: the switch, per browser.

## Watch for

- One Block editor at a time. An open cell runs the Workspace's own Block editor over its one Block (`initStrategyBlockBuilder` in `'cell'` mode), and both would own `#block-list`, so the notebook empties the Workspace when it starts and opens one Block at a time.
- While the notebook is on, `updateLivePreview` hands the open Block to the notebook (`window.notebookEditor.blockChanged`), and a sync of the Block buffer only saves the draft: the buffer holds one Block, never a section.
- A cell's place is its `data-nb-index`, and a list's cells are always in the list's order. Every tool that moves a Block moves its cell and calls `bindSection`, which numbers the cells and redraws the folder rows.
- Cells come from the renderer's anchor hook (`window.previewBlockAnchor`), set only while the notebook draws. `loadPageDescriptions` draws before its first wait when the editor gives it the data, so a move's write-up, drawn later, gets no cells.
- A Block whose type shares a wrapper with its neighbours (`BLOCK_GROUPS`, the Collaborator) is drawn again with its whole list, since its cell sits inside that wrapper.
- A closed cell draws no box of its own, so the page reads as a reader's; a cell holding only a floated picture has no height, and a click on the picture reaches it.
- An open cell stays in sight inside a shut folder (`.nb-cell.nb-open` comes after `.nb-folded` in `notebook.css`), and a tool that moves it into one opens that folder, so it is still there once closed.
- Tests: `tests/notebook-editor.spec.js`, on two frozen pages in `tests/fixtures/` opened as the Playground's draft.

## Decisions

Newest first. One entry per decision.

- **2026-12-05, v1.3, #332.** The notebook is tried in the Playground behind a switch, and its files load only when the switch is on (the owner's pick, "A switch in the Playground"). Reader pages and today's editor are as they were.
- **2026-12-05, v1.3, #332.** A Block opens with its fields in its place, and its result shows when it closes, not while typing (the owner's pick, "Fields in its place"; Claude had suggested the fields under the live Block). One Block is open at a time; Done, Escape or a click elsewhere closes it, and only that Block is drawn again, so a clip elsewhere on the page keeps playing.
- **2026-12-05, v1.3, #332.** A Block's tools sit on its top edge while it is open, with + Add Block here under it (the owner's pick, "On the open Block"). Turned down: one toolbar under the editor's bar, about 46px of the screen at all times.
- **2026-12-05, v1.3, #332.** Folders are folded groups, a row with the folder's name, colour and count, starting shut as the Workspace's do (the owner's pick, "Folded groups, like today", and v0.20's "keep folder collapsed"). A shut folder hides its Blocks, so the page does not always read as a reader's. Renaming a folder and its colour stay in the current editor for now.
- **2026-12-05, v1.3, #332.** On a phone a character's profile card is folded into one row ("Profile card", view only), starting shut, where the reader's page stacks it above the Overview (640px and under), so the Overview's Blocks come first (the owner's pick, "Fold the card"). Measured on 26 live characters at 390 by 844: the card was 376 to 1,258px tall, and the first Overview Block or folder sat at 579 to 1,461px, off the first screen on 24 of them. Turned down: the reader's layout as it is, which kept the page identical to a reader's on a phone.
- **2026-12-05, v1.3, #332.** The page is drawn by the reader's `loadPageDescriptions`, each top-level Block wrapped in a cell through the anchor hook, rather than by the editor's own Overview preview (`renderFullOverviewPreview`, a second copy). A list this batch does not edit loses its cells. Claude's call.
- **2026-12-05, v1.3, #332.** An open cell is the Workspace's Block editor over one Block, so every form, button and picker is the one the Workspace uses. Turned down: a second set of handlers for the forms, which would drift from the first. Claude's call.
- **2026-12-05, v1.3, #332.** Edits go into the page's data as they happen, with no buffer and no Sync, and Undo keeps up to 50 copies of the page's data, one per change. Claude's calls.
- **2026-12-05, v1.3, #332.** An open cell clears floats, so its fields never sit beside a picture; a closed one keeps the reader's layout. A link in a closed Block opens the Block rather than leaving the editor; buttons, tabs and a video's own controls keep doing what they do. Claude's calls.
