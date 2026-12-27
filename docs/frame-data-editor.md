# The Frame Data editor

The editor's Frame Data tabs (M1, Skill, Innate and the rest): a move's stats, media and accolades, its Micro Variants, and the Frame Track, where phases are built on tracks as counted frames, estimates or seconds. Editors use it; readers see the result in the Skill Card (`docs/character-page.md`). The notebook editor runs the same form under an open move (`docs/notebook-editor.md`).

## Files

- `js/editor/tabs/editor-framedata.js`: the whole editor, drawn by `initDawEditor`. The Frame Track is called the DAW in the code (`docs/glossary.md`). Its `'cell'` mode is the notebook editor's open move.
- `js/pages/core/skill_card.js`: the reader's Skill Card, whose scales and phase maths (`FRAME_ESTIMATES`, `phaseWeight`, `phaseSeconds`) the editor uses, so a phase measures the same in both.
- `js/editor/tabs/editor-tabs.js`: the move strip above it and `initPerMoveEditor`, which mounts it.

## Data

- `page_data.frame_data`: each move's stats, `media`, `accolades`, its variants and their tracks and phases. A phase stores one of `duration` (frames), `estimate` or `seconds`.
- `ACCOLADES` in `js/utility/site_lookups.js`: the accolades and their order.

## Watch for

- Edits here change the move in place and never pass through the Block preview, so this file saves the draft itself on a short timer. In `'cell'` mode it hands every change to the notebook (`onChange`) instead, which records it for Undo and saves the draft.
- In `'cell'` mode the form draws no timeline of its own: the notebook picks a Micro Variant and a phase from the Skill Card above it, through `window.setDawPath` and `window.selectDawPhase`, and the form steps along the track from there. It is the Frame Track's fields alone, with No frame data at their head, folded to a row unless `parts` holds `'frames'`: the move's name, metadata, accolades, stats and media are edited on the card (`notebook-move-card.js`). `captureMediaDimensions`, which measures a new media address, is shared with the card's media panel.
- A Frame Track lives in a Micro Variant. A timeline stored on the move itself (`bars` beside `variants`) is never offered, since the Skill Card does not draw one.
- PASTE TRACK, beside + Add Track and on an empty Micro Variant, puts in the track the Frame Counter's COPY left on the device (`dsl_frame_counter_track`, `docs/frame-counter.md`). It replaces the Micro Variant's tracks, asking first when they have phases; each track keeps its header, color and footer, a track it did not have takes the name the Frame Counter gave it (`headerInfo`, or Track N on a copy without one), and the variant keeps its scale when the track fits it, or takes the track's length rounded up to ten. Only phase types the Skill Card draws and whole frame counts are taken. `tests/frame-counter-paste.spec.js` holds it, in both editors and from a real COPY.
- A phase stores only one of its three measures: a count nothing shows is one a reviewer might trust.
- Optional data is stored only while it holds something (accolades, a Micro Variant's media, "no frame data"), so a move ticked and unticked again is the data it was, and a submission shows no change.
- `initDawEditor` is one closure on purpose: its family of `window.*Daw*` functions share its local variables.
- Frame-data edits are outside the current editor's UNDO. The notebook editor's Undo covers them.

## Decisions

Newest first. One entry per decision.

- **2026-12-28, v1.4, #379.** PASTE TRACK gives a track the Micro Variant does not have yet the name the Frame Counter gave it, in place of Track N; a track it has keeps its own words (the owner's pick "A name you type").
- **2026-12-27, v1.4, #378.** PASTE TRACK puts the Frame Counter's copied track into the Micro Variant on screen, in both editors, since they share this form (the owner's pick, "Copy, then paste", an exception to the legacy editor getting nothing new). It replaces the tracks, asking first when they have phases. Claude's calls: each track keeps its header, color and footer; the scale stays when the track fits a Micro Variant that had phases, and is otherwise the track's length rounded up to ten, as editors round theirs (40, 60, 100); only phase types the Skill Card draws and whole frame counts are taken.
- **2026-12-14, v1.3, #344.** Evasive Punishable and Frame Perfect Evasive Punishable are no longer accolades (the owner's call): they are out of `ACCOLADES`, so no card draws them and no editor offers them. The moves that store them keep the ids (35 live moves, 2026-12-14), which the card leaves out like any id not in the list, and their icons stay in `medias/icons/accolades/`. Ticking another accolade on such a move writes the list without them.
- **2026-12-05, v1.3, #333.** A new move starts with no timeline of its own, and a timeline stored on a move itself is no longer offered: the form says to add a Micro Variant, where the Skill Card draws its Frame Track. A new move used to come with one, the form showed it, and the phases an editor added there never reached the page, since the first version. 335 live moves carry that empty timeline and 5 have phases in it that readers never saw (2026-12-05); they are kept, not deleted. Claude's call.
- **2026-12-05, v1.3, #333.** The notebook editor runs this form in a `'cell'` mode (no timeline of its own, a step from phase to phase, the parts folded, changes reported to the notebook) rather than a second form for the notebook, which would drift from this one. Claude's call.
- **2026-11-22, silent release, #302.** Frame-data edits are auto-saved like Block edits, on the same short timer. UNDO for them waits for the notebook editor (owner, 2026-11-22: "Undo later").
- **2026-11-18, v1.2, #280.** A move's accolades are chips under its stats, every one in `ACCOLADES`' order, pressed in the accolade's own colour when the move has it. Ticking one of a group that cannot all be true of one move unticks the rest.
- **2026-11-16, v1.2, #273.** A move can have no frame data: the Frame Track and the Micro Variant tabs go away, and it is stored only when ticked.
- **2026-11-16, v1.2, #273.** A Micro Variant can have its own media, shown when that variant is, stored only while it holds something. Each media field measures its own file, so the two never cancel each other.
- **2026-10-29, v1.2, #258.** The Micro Variant tabs wrap (the owner's pick, 2026-10-29): as one row, a fourth new variant pushed + ADD VARIANT out of the Workspace and scrolled it sideways.
- **2026-10-18, v1.1, #234.** A move's "1. STATS & FRAME DATA" section folds, remembered on this device: on a long move it is most of the Workspace, and the strategy Blocks sit under it (owner, 2026-10-18).
- **2026-10-18, v1.1, #234.** The Frame Track keeps its scroll position when it redraws: every click rebuilt it, and on a long move that threw the editor back to frame 0. A different variant starts at its own beginning.
- **2026-09-20, v0.19, #198.** A phase can be timed in seconds, beside counted frames and estimates, and reads in its own unit ("120f" for a typed 2 would show a conversion as what the author wrote). Switching between the three keeps the bar's shape, and seconds keep two decimals.
- **2026-08-11, v0.12, #44.** Estimated phases ("~Short") for moves no one has counted, their width from the label's nominal weight. A phase switched from counted to estimated takes the nearest estimate, so the bar keeps its shape.
- **2026-08-11, v0.12, #44.** A move's media records its real size when its address is pasted, so a Skill Card picks its box shape before the file loads.
