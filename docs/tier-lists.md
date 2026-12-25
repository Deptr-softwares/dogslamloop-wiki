# Tier lists

The Tier List page, where the tier list team keeps the Dogslamloop Tier List and each assigned person keeps a tier list under their own name, and the older tier list engine the editor, the Overseer's preview and History still use. The page opens on the team's list, and every personal list is a click away. A person edits their own list in the tier editor and saves it straight away; the team changes its list through submissions it votes on, in its own queue on the page, apart from the site's review queue. Two tool pages sit beside them: the Free Submit Tier List, the community's own ranking, and Create Tier List, where any visitor ranks the roster and copies it as an image.

## Files

- `js/pages/tier-lists/certified-tier-lists.js`: the Tier List page: the picker, one list, its changelog and the portrait tooltips, and loading the team's tools for a member.
- `js/pages/tier-lists/tier-team.js` and `style/tier-team.css`: the team's tools under its list: Open Submissions, Recently Closed and The Team. Loaded on use, for a signed-in member only, with `change_list.js`, `diff-markers.js` and `change-list.css`.
- `js/pages/tier-lists/tierlist.js`: the original engine for a page's `desc_data.tabs` (an Overall tab and "vs" tabs), and its drag-and-drop builder. The editor, the Overseer's preview and History load it; the Tier List page does not.
- `style/tierlist.css`: that engine's rows and builder, and the tier portraits every list shares, loaded by the pages that load `tierlist.js` or `tier-editor.js`, and by every tool page.
- `tier-editor.html`, `js/pages/tier-lists/tier-editor.js` and `style/tier-editor.css`: the editor for a certified list, which SAVEs a person's list and SUBMITs to the team's.
- `js/pages/tools/free_submit_tier_list.js` and `style/tools/free_submit_tier_list.css`: the Free Submit Tier List.
- `js/pages/tools/create_tier_list.js` and `style/tools/create_tier_list.css`: Create Tier List.
- `js/utility/site_data.js`: the roster loader and `tierListEntry`, shared by every list and the editor (`docs/page-data.md`).
- `js/pages/tier-lists/tier-submission.js`: `tierEntryMoves` and `tierPartWords`, which the tier editor and the team's tools both read in a submission.
- `js/dashboards/dashboards.js`: the Characters hub's tier snapshot, which draws the team's list (`docs/home.md`).
- `js/owner/owner-tier-lists.js`: who has a list, the page's introduction and the Free Submit settings (`docs/owner-tools.md`).

## Data

- `tier_lists`: one row per list: its tiers, introduction, reasoning, art style and game version. A person's is written through `save_tier_list()`. The team's has `kept_by_team`, no owner and the slug `dogslamloop`, and is written only when one of its submissions applies.
- `tier_list_team`: who is on the team, and `is_maintainer` for a Trusted Tier List Maintainer. The site owner is always a maintainer, listed or not; a banned account has no part, listed or not. Read through `list_tier_team()` and `my_tier_team_role()`, written through `set_tier_team_member()`; `find_tier_team_candidates()` finds accounts by display name.
- `tier_list_submissions`: one per SUBMIT, read by the team. `base` is what each part it changes held when the editor opened it, `proposed` what each becomes, and `entries` every character it moved or re-badged (`{ key, from, to, before, after, note }`, `from` and `to` indexing the tiers before and after). Votes in `supporters` and `opposers`. Written by `submit_tier_list_change()`, `vote_tier_list_submission()`, `decide_tier_list_submission()` and `withdraw_tier_list_submission()`; written onto the list by `apply_tier_list_submission()`, which nobody may call.
- `tier_list_changes`: every move, newest first, with its note. A NULL `from_tier` is newly placed, a NULL `to_tier` removed.
- `tier_page_settings`: the page's own introduction, and the Free Submit settings.
- `page_data.desc_data.tabs`: the older tier list shape, kept in place rather than migrated.
- `free_submit_tiers` (the scale), `free_submit_votes`, `get_free_submit_rankings()`, `free_submit_eligibility()` and `submit_tier_votes()`.
- Create Tier List keeps its list in this browser only (`localStorage` `dsl_create_tier_list`).

## Watch for

- The page opens on the team's list, or the one `?list=` names, and lands on nobody only when there is no team list. There is no combined or averaged list, on purpose.
- A submission's parts: tiers (their names, colours and order, and each touched character's place and badge), intro, reasoning, game_version and art_style. It applies onto the list as it is then, moving only its own characters, so two about different characters both land. It closes as outdated when anything it touches changed since it began, and every open one an apply makes outdated closes at once. Order within a row is not submitted: an applied move joins the end of its row, and on the team's list the editor keeps a character's place when it is dropped on its own row.
- Three rules are written in SQL and in JavaScript, and each pair must agree: an entry's key (`tier_list_entry_key` and `tierListEntry`), whether an entry moves its character (`tier_list_entry_moves` and `tierEntryMoves`), and the parts a submission can be outdated by (`tier_submission_clash` and `tierPartWords`).
- `save_tier_list()` refuses the team's list, so every change to it went through the team. The site owner can still write the row directly; a submission touching a part that write changed closes as outdated when it would apply.
- The team's tools decide only what to show: the database checks every vote, decision and change to the team again.
- The two renderers stay apart: two data models and two permission stories. The Characters hub's tier snapshot draws the team's list, not the old engine's tabs.
- Tier label fitting is written twice on purpose, in `certified-tier-lists.js` and in `tier-editor.js`, which share no dependency.
- Tier names, notes and author names are contributor text; a tier's colour lands in a style attribute and is allowlisted.
- Every character moved in the tier editor needs a note before SAVE, and `tier_list_changes.note` is NOT NULL with a length floor: the editor's gate mirrors the schema.
- The tier editor's board and preview use the reader page's own classes, so the two must stay alike.
- The Free Submit limits and their reasons live in its migration (`20260814000001_free_submit_tier_list.sql`). The ballot asks `free_submit_eligibility()` before it is drawn, and the RPC checks everything again.
- Create Tier List draws its image on a canvas, so every portrait must come from this site (`medias/portraits/`): a cross-origin one taints the canvas.
- The three features keep their own class prefixes, `ctl-`, `fs-` and `mk-`, so a fix to one cannot reach the others. `.tier-portrait` is shared on purpose, its size scoped by each.

## Decisions

Newest first. One entry per decision.

- **2026-11-20, v1.2, #288.** The tier editor saves a document's whole Block list, not only the Section Box or Dropdown open in it.
- **2026-11-19, v1.2, #286.** A list may hold a character more than once, each copy told apart by a badge, and each copy is moved, noted and logged on its own (owner, 2026-11-19).
- **2026-11-19, v1.2, #286.** In the tier editor, copies are made any number at a time, each with a badge (a label and a colour), and the original may wear one too (the owner's picks, 2026-11-19). A new copy waits in Unranked, and SAVE waits until every copy is placed, since only the tiers are saved.
- **2026-11-18, v1.2, #280.** The Free Submit Tier List asks for its scale, rankings and the reader's votes at once, so the page waits on the database once.
- **2026-10-22, v1.1, #246.** In icon mode, a character's name hides once its icon has loaded, and shows when there is no icon.
- **2026-10-22, v1.1, #246.** Create Tier List offers portraits or icons, and big or small branding (owner, 2026-10-22: "make it an option to use either the Icons or the Portraits", and "either the big branding at the top right corner, or the small subtle 1-box size branding at the bottom right corner"), kept on the device and through RESET.
- **2026-10-21, v1.1, #243.** Create Tier List's branding holds the top right of the first tier, on the board and in the image, and the characters flow around it (owner, 2026-10-21, after TierMaker).
- **2026-10-21, v1.1, #242.** Create Tier List: any visitor ranks the roster and copies it as an image, on the site rather than an external tool (owner, 2026-10-18). The image goes to the clipboard (owner, 2026-08-16: "delivers to the clipboard, not a download"), as a PNG download only where the browser cannot copy one, with an optional title (owner, 2026-10-20). No Edit and no History, since the page is the tool (owner, 2026-10-21). A marker shows where a character will drop ("a clear indicator inbetween the characters"), characters sit 3px apart ("somewhere 2px-3px"), and High and Max draw the image two and three times as sharp ("the export quality is kinda low"), all the owner's, 2026-10-21. Hidden characters are left out.
- **2026-10-21, v1.1, #242.** Every tier list reads one roster loader, `loadCharacterRoster`. Two of its three copies read a field `navigation.json` never carries, so the tier editor and Free Submit drew stale, guessed art (`.claude/rules/tier-rosters.md`).
- **2026-10-11, v1.0, #228.** The changelog shows 20 moves a page, newest first, so every move is reachable (owner, 2026-10-10). It used to show the latest 100 and nothing older.
- **2026-10-01, v0.20, #209.** The tier editor sets the art style before it draws the first board: every list opened as portraits, whatever it stored ("the tier list always default back to the Portraits mode").
- **2026-09-20, v0.19, #198.** Hovering a portrait shows that character's last move and its note (owner, 2026-09-20).
- **2026-09-09, v0.18, #181.** The Free Submit Tier List's characters grow into their row, up to a cap (owner, 2026-09-09: "make the free submit character boxes bigger and almost fill up the width"), and the tier editor colours an icon's border as the reader page does.
- **2026-09-09, v0.18, #180.** Each list chooses portraits or roster icons (`art_style`), its author's call: an icon is far more legible twenty to a row. The editor's board redraws at once when it changes.
- **2026-08-18, v0.15, #118.** A list shows the game version it was written against beside when it was updated, and nothing when its author has not said. A tier is renamed by typing, and long names are sized to fit on one line, one size for every tier.
- **2026-08-18, v0.15, #118.** The tier editor previews the introduction, the reasoning and the changelog in the live page's own markup, with the introduction above the board, where the reader meets it (owner, 2026-08-18). A tier's colour uses the site's own picker, opening sideways, not the operating system's.
- **2026-08-14, v0.14, #85.** The Free Submit Tier List, the community's own ranking. Each character shows its sample size, since "S tier" from nine people and from four hundred are different claims, and a character under the floor is shown as unranked, not left out. A selected character shows how its votes spread, since a split community and a unanimous one share a median. The ballot says first whether the reader may vote and why, and taking a vote back is allowed even when voting is closed.
- **2026-08-14, v0.14, #84.** Each person's list has its own introduction, written by them alone and never reviewed, since a signed tier list is opinion. The page's introduction hides while a list is open.
- **2026-08-13, v0.14, #82.** The tier editor: the list is dragged on the board, and every character moved needs a short note before SAVE. The editor compares the board with the placement it loaded, so every difference is a move to explain, written while the author still knows why. Its own drag and drop, not `tierlist.js`'s, which works on the older data model. Leaving with unsaved notes asks first.
- **2026-08-13, v0.14, #81.** The Tier List page holds one list per assigned person, credited by name, in place of 22 unattributed tabs. A ranking is opinion, and a single unattributed one passes it off as the wiki's verdict ("the wiki says this character is S tier" is an argument nobody can win); a named list is a claim somebody answers for, and harder to brigade. A reader lands on nobody.
- **2026-08-01, v0.5, #26.** The builder's drag and drop runs on Pointer Events, so it works by touch: native drag and drop never fires from a touch gesture.
