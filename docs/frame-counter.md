# The Frame Counter

A tool page (Community, `tools/frame-counter/`) where anyone counts a move's frames from a recording on their own computer, over several passes, and copies the agreed counts as a Frame Track. The editor's PASTE TRACK puts that track into the Micro Variant on screen (`docs/frame-data-editor.md`).

## Files

- `js/pages/tools/frame_counter.js`: the whole tool. It registers with `registerWikiTool` (`docs/page-shell.md`), and the generator gives the page this script and its sheet.
- `style/tools/frame_counter.css`: its look. The player is the site's video player (`video_player.js`, `video-player.css`).
- `js/utility/site_tour.js` and `style/site-tour.css`: the tour, the editor's own (`docs/editor.md`), loaded when TUTORIAL is pressed.
- `tests/fixtures/frame-counter-60fps.webm`, `frame-counter-dropped.webm` and `frame-counter-repeats.webm`: the test recordings, made by `tests/fixtures/frame-counter-clips.make.js`.

## Data

- Nothing reaches Supabase. A recording is opened as a `blob:` address and never leaves the browser.
- The page's own notes and intro Blocks (`page_data.desc_data.notes`, `intro`): the tour's steps.
- `localStorage` `dsl_frame_counter`: the phases of each track, the passes and the bookmarks. A pass is `{ name, key, tracks, counts, marks, drops }`: the file's name, its name and size (`key`), the phases it was counted with, its counts in the table's columns, its marks and the frames that looked like the one before. A pass saved without `tracks` was counted with the phases saved beside it. `bookmarks` is `{ "<name>:<size>": [frame, ...] }`.
- `localStorage` `dsl_frame_counter_track`: what COPY left for PASTE TRACK, `{ bars: [{ headerInfo, phases: [{ duration, styleClass, label }] }], length, passes }`, in the Skill Card's own shape, a bar per track with the track's name as its header.

## Watch for

- Frames are the game's, 60 a second, as `video_player.js` counts them: a frame is shown by seeking to its middle (`showClipFrame`).
- A move has as many tracks as it needs, each with a name, the first the move's own: + TRACK adds one, and any but the first can be taken out. A track saved switched off (an older save) is read as not there.
- A pass is a mark at the first frame of each phase and one at the frame after the last, so a phase is the gap between two marks. Every other track starts at the move's first mark, and its gap before its first phase is counted like a phase. Two passes count the same thing when they have the same tracks with the same phases; a name is not part of that.
- MARK sets the next mark not set, the move's track first, then each other track's in order, and refuses one that would leave a phase with no frames or put another track's first phase before the press (`markLimits`). [ and ] put the picked phase's first or last frame on the frame on screen, and a dragged edge goes to the frame boundary nearest the pointer, both kept inside the same limits.
- A pass keeps the phases it was counted with, and only the passes counted with the phases set now (the same tracks on, the same phases in order) go into the Mode and the count COPY waits for. A change of phases keeps the marks: a new phase starts where the last one ended, and a phase taken out gives its frames to the one before it, or to the one after when it was the first.
- The strip is drawn again every frame while the recording plays (from the player's `paintProgress`, which the tool wraps), so a press on it acts on `pointerdown`: a click whose press and release land on two drawings of it is lost. While an edge is dragged the strip holds still, so the edge stays under the pointer.
- `showClipFrame` does not seek when the copy is on that frame already (`docs/character-page.md`), so `seek()` waits for `seeked` only when it says it seeked.
- FIND NEXT REPEAT looks for the last pass's first Active frame (its first mark when it has no Active), from the frame on screen plus that pass's Startup, up to 60 seconds ahead: every third frame, past any like it where it starts (the repeat on screen, still in its Active frames), until one is half as different from it as the pass's press and its end are, on while they get closer, then frame by frame around the closest. It lands that pass's Startup before it. A press often looks like standing still, which is why it looks for the Active frame. It is a guess, and says so; on the fixture (one move pressed on frames 40, 160, 290 and 400) it lands on each press. Real recordings were not tried.
- Every comparison of two frames (the frame drop check, the difference view) reads both from a second, unseen copy of the recording, one seek at a time. The one on screen can be mid-seek when a check runs.
- A finished check changes its pass's own cell, never the whole table: a table redrawn between the press and the release of a click loses the click.
- The table is not the Table Block's `.update-table`: the format tags style every cell of one, and a file's name would be read as page text.
- A failed `blob:` is not a dead link, so `page_render.js` leaves it out of the missing-media notice; the tool says the file will not play.
- Firefox showed the next frame on the last frame of each Cluster of a WebM that starts a Cluster at every keyframe. The fixtures are one Cluster, as ffmpeg writes a short clip. A longer real WebM has a Cluster every few seconds, and was not tried.
- The frame drop check calls a frame the same as the one before when fewer than 8 of its 14,400 pixels at 160x90 changed by more than 24 of 255. On the fixtures a doubled frame changes none and a moving one 405; real recordings were not tried.
- The tour's steps are the h3 headings under an h2 heading "How to use the Frame Counter?" in the page's intro or notes, up to the next h2, so they are written on the page itself and not in the Writing Guide. With no such heading there is no TUTORIAL button. A step spotlights a part of the tool when its heading is one of: Phases, Open a recording, Difference view, Zoom, The player, Steps, The strip, Marks, Repeats, Bookmarks, Passes, Copy; any other heading is drawn in the middle.
- `tests/frame-counter.spec.js` drives every part on the fixtures, `frame-counter-repeats.spec.js` what helps on a long recording, `frame-counter-paste.spec.js` PASTE TRACK, and `frame-counter-tour.spec.js` the tour.

## Decisions

Newest first. One entry per decision.

- **2026-12-27, v1.4, #378.** The tutorial's steps come from the Frame Counter page itself, the h3 headings under an h2 "How to use the Frame Counter?" in its intro or notes, not from the Writing Guide (the owner: "I will try to put together an interactive frame counting tutorial from scratch without taking it from the Writing Guide like the editor guide ... for now we will ship v1.4 for the site with no tutorial yet"). It is the editor's tour, moved into its own file for both. No section, no TUTORIAL button; it never starts by itself. Claude's calls: the section rule, the spotlight words, and no first-visit start.
- **2026-12-27, v1.4, #378.** Every comparison of two frames reads both from a second, unseen copy of the recording, one seek at a time. Claude's call, after one test run flagged a frame drop on a clean recording: the first draft compared the frame on screen, which can be mid-seek, with the copy.
- **2026-12-27, v1.4, #378.** The extras are a frame drop check, a difference view and a zoom (the owner's picks). Not "count the wiki's own clip", which was offered. Claude's calls: the drop check is a warning only, and a frame counts as the same as the one before when fewer than 8 of its 14,400 pixels at 160x90 changed by more than 24 of 255 (on the fixtures a doubled frame changes none and a moving one 405); the difference view lights in the palette's yellow; the zoom is three times what is on screen.
- **2026-12-27, v1.4, #378.** A count reaches the Skill Card by COPY in the tool and PASTE TRACK in the editor (the owner's pick, "Copy, then paste"). Turned down: opening the new editor on the move with the track filled in (Claude's recommendation), and submitting from the tool, a second way of building a submission. The track goes from the tool to the editor through the device, not the clipboard, so the editor never asks to read the clipboard; the clipboard gets the counts and the passes as text for a submission note or Discord.
- **2026-12-27, v1.4, #378.** Each phase takes the count seen most often over the passes, COPY waits for 3 passes, and a tie or passes more than 1 frame apart are marked (the owner's pick). Turned down: the lowest count seen, and typing each number by hand. A tie takes no count, so COPY waits for another pass (Claude's call).
- **2026-12-27, v1.4, #378.** The Frame Counter is a tool page whose logic lives in the page (Community, added by the owner as `frame_counter`), and a recording is opened from the computer as a `blob:` address and never uploaded (Claude's call). Its player is the site's video player. Phases are the Skill Card's own types, on a move's track and an opponent's track that can be off, starting as most counted moves on the wiki are drawn (Startup, Active, Recovery; Target Stun after a gap). A pass is a mark at the first frame of each phase and at the frame after the last (Claude's call).
