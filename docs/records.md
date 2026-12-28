# Records

The pages that look back over the wiki rather than at one page: My Submissions, where a contributor follows their own submissions and answers the discussion on them; Recent Changes, every approved edit across the wiki; and the Search page, where the wiki says something about a word. A page's own History is in `docs/page-data.md`, and the search box in `docs/page-shell.md`.

## Files

- `submissions.html`, `js/pages/community/submissions.js` and `style/Submissions.css`: My Submissions. `js/utility/change_words.js` says what a submission changes in words, and loads with the first WHAT CHANGED.
- `recent-changes.html`, `js/pages/records/recent-changes.js` and `style/RecentChanges.css`: Recent Changes.
- `search.html`, `js/pages/records/search-page.js` and `style/search-page.css`: the Search page. The sidebar's search box is `js/utility/search.js`, whose matcher this page shares, styled in `style/Layout.css`.

## Data

- `pending_revisions`: a contributor's own submissions, read under RLS, with their `status` and `ticket_chat`. A reply goes through `post_ticket_message()`.
- `live_strikes()`: the contributor's own live strikes, for the line under My Submissions' heading (`docs/overseer.md`).
- `approved_revisions`: what Recent Changes lists.
- `data/search-index.json` (pages and sections) and `data/search-fulltext.json` (their prose), both generated from `page_data`. The full-text file is fetched only by the Search page.

## Watch for

- A contributor's reply goes through the RPC, never a table write: `pending_revisions` grants all to authenticated, and RLS cannot limit which columns an update touches.
- My Submissions' editor link opens the tab the first edit is on (`scopeTab`, `revision_place.js`) and must carry `&type=`, or every page opens in the character editor. An edit of a clip's inputs names no tab: the editor finds the one that shows the clip (`placeOfSubmittedClip`, `editor-core.js`). Test: `tests/submission-intercept.spec.js`. The page kind comes from the page list, never the submission's `page_type`.
- A link from Recent Changes is the page's real path from the page list, so a page under others/ or tools/ resolves.
- The Search page and the search box share one ranker (`window.__siteSearch`), so a query means the same in both. Every snippet is contributor prose, escaped.

- WHAT CHANGED compares a waiting submission with the live page. What the page held before an old submission is in `page_history`, which only staff can read, so a closed one only names its parts (`partOfPage`, which the Edit Conflict Check uses too).
- `change_words.js` tells a field it has no name for by its stored name, so a new field is never left out. Its output is contributor text: `textContent` only. Test: `tests/submission-changes.spec.js`.

## Decisions

Newest first. One entry per decision.

- **2026-12-28, v1.5, #384.** My Submissions says a contributor's live strikes and the day the next one expires ("Strikes: 1 of 3. The next one expires on <date>."), under its heading, when they have any, with no submissions too, since a strike can come from a post. Claude's call: a read that fails leaves the line out, since each strike's notification said the same.

- **2026-12-24, v1.4, #370.** WHAT CHANGED tells a Skill Card edit that sends one half by that half alone: the half it leaves out is the page's own. Since a Skill Card edit began sending only the half it changed (#365), a notes-only edit read as every field of the card removed ("Name removed. Input removed. ... Notes changed.") and a card-only edit ended "Notes removed." Not on the live site: WHAT CHANGED is v1.4's. Found while building approval's pick, which says the same words. Claude's fix, droppable.
- **2026-12-20, v1.4, #362.** WHAT CHANGED on every card of My Submissions: each part a submission changes under its tab, in words ("Startup 8 to 10 frames. On Block -4 to -2. Notes changed."), in the card itself. A batched submission said "MULTI: BATCH" and nothing more, and 414 of the 625 submissions since October 1 were batched, 10 parts on average and 71 at most. The owner's pick, "A: In the card", over a pop-up. It is words and not the colored diff the review screens draw, which needs the page renderer. An approved or declined submission only names its parts, as the page it was compared with is kept for staff alone.
- **2026-12-19, v1.4, #360.** EDIT on My Submissions opens the editor on the tab the submission changes, whatever it is. Only a matchup, a Counterplay topic and a move had theirs; a Starter Guide, Combos, Techs, Gallery or Changelog edit, and a clip's inputs, opened on the Overview. `scopeTab` answers for the Overseer's tab marks, Recent Changes' and History's words and this link, in place of a copy each. Found by Claude while building batch 7.
- **2026-12-05, v1.3, #330.** The Search page finds what the editor's Find and Replace finds in a page's Blocks: Practicality, damage, a Combo Card tab's label, the people on Collaborators, the Blocks inside Section Boxes, and each character state's text. It found 95% of those words, and finds 99.6% (the rest is text the page never draws, a tool page's intro and one Color Codes paragraph). A result for a state's text opens the page as it opens, not the state (owner's pick, "Fields + boxes + states"). How it reads them is in `docs/character-page.md`.
- **2026-12-04, v1.3, #329.** A Recent Changes card says where the edit was, as History's card does and from the same function: "Changed: Skills", "Changed: Skills and Innate", "Changed: 5 places", "Changed: the whole page". It printed the stored scope: "BATCHED MULTI-EDIT (3 targets)", "MATCHUP: Vessel", "FULL PAGE REWRITE". The owner's pick, "Yes, in D-1a". How the words are made is in `docs/page-data.md`.
- **2026-12-03, v1.3, #327.** The full-text index holds each Block's text as a reader sees it, without format tags: it held 758 `[b]`, 178 `[icon=]`, 274 `[color=]` and 130 `[url=]`, so results quoted the tags and a search for "color" matched them. `blockText` in `character_tabs.js` strips them with the stripper anchors use.
- **2026-11-21, silent release, #298.** My Submissions and Recent Changes take a page's kind from the page list, never the submission's `page_type`, which is only the submitter's word.
- **2026-09-16, v0.19, #193.** Full-text search has a page of its own, the split the owner asked for: the sidebar box takes a reader to a page or a section, and this page answers where the wiki says something about a word. It shows the box's matches first, since a page or section is the better answer whenever one matches, then the prose. The full-text index is a second file fetched only here, so no other page pays for it. Matches are ordered by position and whole words, an order a reader can predict.
- **2026-09-06, v0.18, #171.** A Recent Changes card links to the page's real path: a change to a tool, a gallery or a page under others/ linked to a 404.
- **2026-09-03, v0.17, #152.** A contributor can answer the discussion on their own submission. The owner: "There should be no reason why they get a notification of 'Staff are discussing your submission'" without being able to reply. The thread shows when there is a conversation to join, the reply box goes once the submission is closed, and the message shown is the one the server stored.
- **2026-08-25, v0.16, #133.** EDIT on a submission passes the page's kind to the editor (v0.16 bug 5): a system, tool or tier list page opened in the character editor. The deep link to a tab or move is made only for a character page.
- **2026-08-03, v0.6, #27.** My Submissions, the first page open to anyone signed in whatever their role: a contributor sees, edits and withdraws their own submissions, where submitting had been a one-way trip. A request for changes gets its own badge, so the contributor sees what a reviewer is waiting on without opening the ticket. Recent Changes, the whole wiki's approved edits on one public page, as a page's own history already was.
