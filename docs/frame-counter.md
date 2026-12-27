# The Frame Counter

A tool page (Community, `tools/frame-counter/`) where anyone counts a move's frames from a recording on their own computer, over several passes, and copies the agreed counts as a Frame Track. The editor's PASTE TRACK puts that track into the Micro Variant on screen (`docs/frame-data-editor.md`).

## Files

- `js/pages/tools/frame_counter.js`: the whole tool. It registers with `registerWikiTool` (`docs/page-shell.md`), and the generator gives the page this script and its sheet.
- `style/tools/frame_counter.css`: its look. The player is the site's video player (`video_player.js`, `video-player.css`).
- `js/utility/site_tour.js` and `style/site-tour.css`: the tour, the editor's own (`docs/editor.md`), loaded when TUTORIAL is pressed.
- `tests/fixtures/frame-counter-60fps.webm` and `frame-counter-dropped.webm`: the test recordings, made by `tests/fixtures/frame-counter-clips.make.js`.

## Data

- Nothing reaches Supabase. A recording is opened as a `blob:` address and never leaves the browser.
- The page's own notes and intro Blocks (`page_data.desc_data.notes`, `intro`): the tour's steps.
- `localStorage` `dsl_frame_counter`: the phases of each track and the passes.
- `localStorage` `dsl_frame_counter_track`: what COPY left for PASTE TRACK, `{ bars: [{ phases: [{ duration, styleClass, label }] }], length, passes }`, in the Skill Card's own phase shape.

## Watch for

- Frames are the game's, 60 a second, as `video_player.js` counts them: a frame is shown by seeking to its middle (`showClipFrame`).
- A pass is a mark at the first frame of each phase and one at the frame after the last, so a phase is the gap between two marks. The opponent's track starts at the move's first mark, and its gap before the first phase is counted like a phase.
- Every comparison of two frames (the frame drop check, the difference view) reads both from a second, unseen copy of the recording, one seek at a time. The one on screen can be mid-seek when a check runs.
- A finished check changes its pass's own cell, never the whole table: a table redrawn between the press and the release of a click loses the click.
- The table is not the Table Block's `.update-table`: the format tags style every cell of one, and a file's name would be read as page text.
- A failed `blob:` is not a dead link, so `page_render.js` leaves it out of the missing-media notice; the tool says the file will not play.
- Firefox showed the next frame on the last frame of each Cluster of a WebM that starts a Cluster at every keyframe. The fixtures are one Cluster, as ffmpeg writes a short clip. A longer real WebM has a Cluster every few seconds, and was not tried.
- The frame drop check calls a frame the same as the one before when fewer than 8 of its 14,400 pixels at 160x90 changed by more than 24 of 255. On the fixtures a doubled frame changes none and a moving one 405; real recordings were not tried.
- The tour's steps are the h3 headings under an h2 heading "How to use the Frame Counter?" in the page's intro or notes, up to the next h2, so they are written on the page itself and not in the Writing Guide. With no such heading there is no TUTORIAL button. A step spotlights a part of the tool when its heading is one of: Open a recording, The player, Difference view, Zoom, Phases, Marks, Passes, Copy; any other heading is drawn in the middle.
- `tests/frame-counter.spec.js` drives every part on the fixtures, `frame-counter-paste.spec.js` PASTE TRACK, and `frame-counter-tour.spec.js` the tour.

## Decisions

Newest first. One entry per decision.
