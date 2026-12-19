# The home page and the hubs

The three hand-written hub pages, the Main Dashboard (`index.html`), the Characters hub and the Systems hub: their CMS-written prose, headings and step lists, the Game Info panel, the computed widgets, the Update Log, the FAQ and the Credits. Readers see them first; the owner edits their words in the owner tools and the editor.

## Files

- `js/dashboards/hub_content.js`: the hubs' prose slots (from `page_data`), section headings, the Game Info panel and the step lists (from `site_meta`).
- `js/dashboards/dashboards.js`: the computed widgets: what needs work, recent character edits, the tier snapshot, wiki stats, the terminology peek and the matchup grid.
- `js/dashboards/home_widgets.js`: Recent Changes and the full Update Log, the FAQ, and the Credits list.
- `js/dashboards/home_emotes.js`: the home page's Emotes column and the box an emote opens in. Only the home page loads it.
- `js/dashboards/hub_roster.js`: the character roster with its filters, its Awakening toggle, icons and hover banners, the home page's category columns, and the Systems directory. Only the three hubs load it.
- `style/dashboards.css`: the three hubs' widgets, grids, columns and matchup grid, loaded by the pages that load `hub_roster.js`.
- `style/posts.css`: Update Log entries and their tables, the blog and hotfix notes, loaded by the pages that load `posts.js` or `home_widgets.js`.

## Data

- `page_data` for each hub (its slots), the `site_meta` table (headings, step lists, Game Info), falling back to `data/site_meta.json`.
- `data/updates.json` (the Update Log), `data/faq.json`, `systems/collaborators/collaborators_data.json` (the Credits), all generated.
- `page_data.frame_data.modes`: every character's awakening states, read when the Awakening toggle is first pressed. `data/banners.json` (the hover banners) holds a state's own banner and line under its character's `modes`; `scripts/fetch-banners.js` writes it.
- `page_completeness` (which sections a page has), `approved_revisions`, and every page's `desc_data.matchups` for the grid.

## Watch for

- The hubs are hand-written (`NEVER_TOUCH` in `scripts/generate-pages.js`) and are not tabbed pages: `hub_content.js` never calls `loadPageDescriptions`.
- The CMS is the only copy of the hubs' words: each container ships "Loading..." and is always replaced.
- Every widget that reads `page_data` or the revision feed filters archived pages itself (`isEntryPointHidden`).
- The terminology peek carries `wiki-text` and must stay inside `<main>`, or its format tags show as typed.
- The Emotes column reads the Emotes page's `page_data` at runtime, named once in `index.html` (`EMOTES`), which the Others column leaves out (`buildCategoryColumn`'s `leaveOut`). Test: `tests/home-emotes.spec.js`.
- `index.html` is the one page with a Content-Security-Policy meta tag. A picture, clip, script or send address from a host the policy does not name is refused before it is asked for, so new media on the home page needs its host in the right line (`img-src`, `media-src`). Supabase is named for pictures and clips. Test: `tests/home-emotes.spec.js` lets a Storage clip through.
- The Emotes column's heading has no `site_meta` value, so the page's own "Emotes" is its only copy, as Others' and Tools' are; every other heading ships blank (`tests/hub-content.spec.js`).

## Decisions

Newest first. One entry per decision.

- **2026-12-19, v1.4, #356.** The roster on the home page and the Characters hub has an Awakening toggle: a card for each state in place of the character's one, opening the page in that state. The owner's list: "It will remove all the base-only characters, and all the character selection will quickly route that character awakening mode instead", a character with several states appears as many times, the hover banner is the state's, `(Character Name)Icon(State Number).webp` is a state's icon, and "Everything fallback to the base version". Their picks: every full character stays, so one with no state (Boomcat) keeps its base card, and one flagged base-only leaves even with a state (Sky Bender); a card's strip shows the state's name alone; the popup's line is the state's own Overview. Claude's calls: the states are read from the pages, not a generated file, so a new one shows once it is approved, while its banner waits for the nightly copy; the state's number is its place among the states; Base Only is off while Awakening is on; the toggle is not remembered, as no filter is; the popup and the card's label name the character too. A Discord preview of a `?mode=` link is still the character's.
- **2026-12-18, v1.4, #352.** From The Blog is now Emotes: a search box over the Emotes page's names, descriptions and tags, its names A-Z in a list that scrolls, and a box with an emote's clip, description and tags when one is picked, with a link to the page; View All goes to the Emotes page, and the Emotes button leaves the Others column. The owner's list: "Replace the \"From The Blog\" column section with a \"Emote\" column with a simple search emote field and a scrollable list of emotes ... simply the remove the Emote page navigation button in the Others column section"; no link to the blog for now (the owner's pick). The home page no longer loads `posts.js`. The `blog` heading in `site_meta` is no longer drawn; the owner tools still list it. Claude's calls: the box draws the Emotes page's own card, and its heading is "Emotes" with the key `emotes`. With the Emotes page's sort and tags and the editors' tag boxes, seven pages' budgets rose by 1 or 2 KB (the owner: weight is fine until Stages C and D are done).
- **2026-12-04, v1.3, #328.** A list that cannot load its file says so in the site's words for a failed load, in the error red: "Could not load the site updates. Try refreshing.", and the same for the FAQ and the credits. They said "Error rendering site update metrics.", "Error rendering FAQ records." and "Could not load credits." (grey). Claude's call, in the write-back.
- **2026-12-03, v1.3, #326.** The roster's hover card meets WCAG 1.4.13: the pointer can move onto it and it stays, a card that is showing waits 300ms after the pointer leaves it or its roster card (enough to cross the 8px gap; one still to come is cancelled at once), and Escape puts it away until the pointer leaves that roster card, without the pointer or the focus moving. At 320px wide the filter buttons wrap: the bar pushed the home page and the character hub to 343px. Claude's calls.
- **2026-11-17, v1.2, #278.** The home page's scripts are deferred. It is the one page with a Content-Security-Policy meta tag, and Chrome stops fetching ahead when it meets one, so its blocking scripts were fetched one at a time and the page was ready for its data at about 1.6 s instead of 0.35 s. Deferred, they are all asked for at once and still run in order once the page is read.
- **2026-10-08, v1.0, #227.** The hubs' words have one copy, in the CMS: the hand-written fallback text had gone stale, and the owner asked to "clear the old hardcoded texts in place of the CMS generated texts".
- **2026-09-24, v0.20, #204.** The matchup grid marks a Clash where a pair's two pages do not mirror each other, any mismatch, one step included (the owner's pick of three). A Clash is marked, never resolved, and hidden characters are left out (owner, 2026-09-24).
- **2026-09-20, v0.19, #194.** The Systems hub has a matchup grid under Terminology, every character against every other, at full size rather than a sample, since its value is seeing the roster's shape at once (the owner's request).
- **2026-09-03, v0.17, #154.** Every release's changes are grouped under Features, Fine-tuning and Bug fixes (owner, 2026-09-03). A heading is an object beside the plain lines, so older entries draw as they were.
- **2026-08-09, v0.11, #36, #37.** The hubs' prose, headings, step lists and Game Info come from the CMS, and the `site_meta` table is read directly, with the committed JSON as the fallback: reading only the JSON made an owner's save change nothing on the site. The computed widgets are plain code over the data; "needs work" follows the `is_wip` flag, an editorial call, not a measure.
- **2026-08-08, v0.10, #31.** The home page's Credits and the Collaborators page read the same file, so editing one updates both.
