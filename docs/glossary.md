# Glossary

What each thing is called on screen, in the code and in the data, where those differ. New code uses the name the screen shows.

| On screen | In the code | In the data | Files |
|---|---|---|---|
| Block | a Block type, from `window.BLOCK_TYPES` | an item with a `type` in `page_data.desc_data` | `block-types.js`, `block-forms.js` (`BLOCK_FORMS`), `editor-blocks.js`, `page_render.js` (`BLOCK_RENDERERS`), `diff-markers.js` (`BLOCK_DIFFS`) |
| Combo Card | `theorybox` | `type: "theorybox"` | `block-forms.js`, `editor-combo-card.js`, `editor-tabs.js` |
| Innate (an editor tab) | `specials` | `page_data.frame_data.specials` | `edit.html` |
| Ultimate (an editor tab) | `ultimateAtk` | `page_data.frame_data.ultimateAtk` | `edit.html` |
| Skill Card: a move's box on a character page | the Frame Data Engine | a move in `page_data.frame_data` | `skill_card.js` |
| Frame Track: a move's timeline of phases, in its Skill Card and the editor's frame data | the DAW: `initDawEditor`, `renderDaw`, `#daw-*` ids, `.daw-*` classes | a move's phases | `editor-framedata.js` |
| Nothing on screen: a video's copy, on media.dogslamloop.com (Cloudflare R2) | `MEDIA_COPY_BASE`, `copyAddressOf`, `giveSource`, `playOriginal`; `r2Bucket`, `deleteCopy` | `copied`, an entry's mark in `data/video-stills.json`; the R2 bucket, keyed by the file's path in wiki-media | `page_render.js`, `scripts/copy-videos.js`, `supabase/functions/_shared/media-copies.mjs`, `supabase/functions/media-copy-delete` |
| Micro Variant | `daw-variant-*` | a move's variants | `editor-framedata.js` |
| Frame Counter (a tool page); a pass: one count of a move, a mark per phase | `frame_counter`, `.fc-*` classes | `dsl_frame_counter` and `dsl_frame_counter_track` on the device | `frame_counter.js` |
| A phase's colour (Startup, Active, Recovery and the rest) | `bg-tick-start`, `bg-tick-active`, `bg-tick-recov` and six more | the class name itself, stored in each phase | `ColorCoding.css` |
| The page's text: Overview, Strategy, Matchups, Profile and the rest | the description, `desc_data` | `page_data.desc_data` | `page_render.js` |
| Format tags: `[b]`, `[color=]`, `[url=]`, `[icon=]` and the rest | shortcodes; the list is `window.FORMAT_TAGS` | inside any text field | `character_tabs.js` (`FORMAT_TAGS`, `stripStyleShortcodes`), `format_tags.js` (`FORMAT_TAG_HTML`), `editor-writing-checks.js` |
| Sidebar, dock, tabs, table of contents, footer | the page shell | | `page_shell.js` |
| The roster, the hub columns, the Systems directory | the roster | | `hub_roster.js` |
| Character colours, aliases, accolades and the site's icons | `CHARACTER_COLORS`, `CHARACTER_ALIASES`, `ACCOLADES`, `UI_ICONS` | `site_pages.color` (the colours) | `site_lookups.js` |
| The site's version and settings | `site_meta` | the `site_meta` table, copied to `data/site_meta.json` | `owner.html` |
| Overseer | `admin`: its scripts and its stylesheet | | `overseer.html`, `admin.css`, `admin-core.js` |
| Admin, a role | `admin` | `user_roles.role` | `site_utils.js` (`window.ROLE_RANK`) |
| A submission (the Overseer's Revision Queue) | a revision | a row of `pending_revisions`; its `scope` says which part of the page it changes (`system_tab`, `gallery_item`, `multi` and others) | `submissions.html` |
| Workspace: the editor's main panel | `workspace` | | `edit.html` |
| The new editor, the one edit.html opens unless Config's "Use Legacy Editor" is ticked; a Block or a move's Skill Card on its page is a cell | the notebook editor, `window.notebookEditor`; a cell is `.nb-cell`, a move's `.nb-move` | the switch: `dsl_legacy_editor` in `localStorage` | `js/editor/notebook/` |
| Custom Tab: a titled section the author adds to a character's Overview | extras; the notebook's `extras` entry kind | `page_data.desc_data.extras`, each `{ title, content }` | `page_render.js` (`drawOverviewExtras`), `editor-tabs.js` |
| A clip's inputs; Keys, History and Route in the video pop-up; Edit inputs | `clipInputs`; `.clip-keys`, `.clip-history` and `.clip-route` (`clip_inputs.js`); `editClipInputs` (`editor-clip-inputs.js`) | `desc_data.clipInputs`, scope `clipInputs` | `clip_inputs.js`, `editor-clip-inputs.js`, `clip-inputs.css` |
| Page Banners; the owner's Work In Progress, Early Access, Media Missing and Subjective | `pageBannersOf`, `PAGE_BANNER_OPTIONS`; `.wiki-alert` | `desc_data.pageBanners`, scope `pageBanners`; `site_pages.is_wip` and the other flags | `page_banners.js`, `editor-page-marks.js` |
| Page Badges: the quality badge and the completeness badge | `PAGE_BADGES`, `pageBadgesOf`; `.page-badges` | `desc_data.pageBadges`, scope `pageBadges` | `page_banners.js`, `editor-page-marks.js` |
| Custom icons: a page's own, `[icon=name]` | `pageIconsOf`; `.text-icon-custom` | `desc_data.pageIcons`, scope `pageIcons` | `format_tags.js`, `editor-page-marks.js` |
| Sounds (Config): Kagioto, Fawn (the owner's files) and Claudism (stored as `soft`) | `window.editorSound`; `SETS`, `ACTIONS` | `dsl_editor_config` on the device: `sounds`, `soundVolume`, `soundSet`, `soundPicks` | `editor-sounds.js` |
| Page navigation buttons (Config, the new editor's Sticky top elements): its state chips and tab buttons kept under the bar | `stickNotebookNav`; `.nb-page-nav`, `body.cfg-stick-page-nav` | `dsl_editor_config` on the device: `stickNotebookNav` | `notebook-nav.js`, `editor-config.js` |
| Notes: the editor's notepad | `toggleEditorNotes`; `.notes-window` | the `editor_notes` table | `editor-notes.js`, `editor-notes.css` |
| Drafts: AUTO-SAVED and SAVED, in this browser and as a cloud draft (one kept with the account) | `saveLocalDraft`, `saveWorkspace`, `openDraftManager`; `accountDrafts`, `readAccountDrafts` | `wiki_draft_*` and `wiki_save_*` on the device; the `editor_drafts` table, kinds `auto` and `saved` | `editor-drafts.js` |
| Dogslamloop Tier List: the tier list the team keeps, which the Tier List page opens on | the team's list | a `tier_lists` row with `kept_by_team`, `?list=dogslamloop` | `certified-tier-lists.js`, `tier-editor.js` |
| Tier List Team, a member, a Trusted Tier List Maintainer | the team, `my_tier_team_role()` (`member`, `maintainer`) | `tier_list_team` (`is_maintainer`) | `tier-team.js` |
| A submission to the team's list: SUBMIT in the tier editor, Open Submissions on the Tier List page | a team submission: `base`, `proposed`, `entries` | `tier_list_submissions` | `tier-editor.js`, `tier-team.js` |
| Personal Tier Lists: a card for each person's list, under the board | a person's list; `.ctl-person` | a `tier_lists` row with an owner, `?list=<slug>` | `certified-tier-lists.js` |
| The Tier List page's folds: Introduction, Reasoning, Changelog | `.ctl-fold`, in the Accordion Block's classes | the list's `intro`, `reasoning` and its `tier_list_changes` | `certified-tier-lists.js` |
| CHANGE LIST: what an edit changed, part by part, in the Overseer and on History | `changeListWriter`, `drawDeltaChanges` | a submission's deltas against the page it was laid on | `change_list.js`, `change-list.css` |
| Game version (History's choice): the page as it was for a version | `list_game_versions`, `get_page_as_of` | `game_updates` | `history.js` |
| UNDO THIS EDIT (History), an undo in the queue | `undoOnLivePage` (`editor-core.js`), `editorUndoOf` | `qa_metadata.undo_of` on the undo, `get_page_before_revision` | `history.js`, `editor-core.js` |
| User badges; SHOW and NAME on the profile | `SITE_BADGES`, `badgesByName`; `.user-badge` | `user_profiles.badges`, `hidden_badges`, `shown_badges` | `user_badges.js`, `account_boxes.js` |
| The badges page; OBTAINED, "You have N of M" | `initBadgesPage`, `BADGE_GROUPS`; `.badges-card`, `.is-had`, `.is-locked` | `badge_holders()`, `my_badge_progress()`, `badge_counts()`, `check_my_badges()`, `claim_badge()` | `badges.html`, `badges-page.js` |
| A badge found on the site; Badge earned | `earnBadge`, `visitCounts`, `data-found-badge`, `data-konami`; a badge's `secret` | `claim_badge()`; `localStorage` `dsl_found_badges`, `dsl_pages_visited` | `site_account.js` |
| Users, Badge Votes and Game Updates (the Overseer) | `showUser`, `loadBadgeVotes`; `.user-pane`, `.badge-vote` | `badge_votes`, `game_updates` | `admin-users.js`, `admin-badge-votes.js` |
| A strike; "Counts as a strike"; MAKE VIEWER and LIFT VIEWER | `strikeSection`, `strikeTickField`; `.user-strike`, `.strike-tick` | a row of `user_strikes`, live while `live_strikes()` lists it; a Viewer is `user_roles.role = 'viewer'` | `admin-strikes.js`, `admin-actions.js`, `discussions.js` |
| Featured guide; Players to watch | `.profile-guide`, `.profile-player` | `desc_data.profile.guide`, `.players` | `profile_card.js`, `editor-guide-players.js` |
| An entry: a matchup, a Counterplay or Starter Guide topic, a Changelog Card, a Combos or Techs group, a Custom Tab; its heading is a cell of its own in the notebook | a keyed section's entry (`getKeyedSections`); in the notebook an entry kind (`entryKinds`), its heading `.nb-head` | an item of `matchups`, `counterplay`, `starterGuide`, `comboGroups`, `techGroups`, `extras` | `character_tabs.js`, `js/editor/notebook/notebook-entries.js` |
| Title text, Sub-heading text, Regular text | `--font-title`, `--font-label`, `--font-body`; a face is `--face-<key>`; Site Current Default is `''`, the look's own face | `fontTitle`, `fontLabel`, `fontBody` in `dsl_site_settings` (a reader setting) | `style/Common.css`, `js/utility/site_utils.js` |
| Count my visits | `countVisits` | `countVisits` in `dsl_site_settings` (a reader setting) | `js/others/analytics.js` |
| Default look, Classic look | the Dogslamloop parts (`@layer dogslamloop`), the plain parts (`@layer site`); `html.look-classic` switches the Dogslamloop parts off | a reader setting | every sheet in `style/` |
| Theme: Dark, Light, Shadow, Brown Paper, Light Blue, in two trays, Dark themes and Light themes | `html[data-theme]`, its sheet `style/themes/<key>.css` in `@layer theme.sheet`; Dark is no theme; keys `light`, `shadow`, `brown-paper`, `light-blue` (`THEMES`), the light ones `html.theme-light` | `theme` in `dsl_site_settings`, and the sheet kept as `dsl_theme_css_<key>` (a reader setting) | `style/Common.css`, `js/utility/site_utils.js` |
| Character colors: a character page in its character's colour, a dark tone or a light tone | `applyCharacterTheme` gives the hue (`html.character-tone`, `--tone-h`), `Common.css` draws the tone; `html.character-colors-off` when unticked | `characterColors` in `dsl_site_settings` (a reader setting); the colour is `site_pages.color` | `js/utility/site_lookups.js`, `style/Common.css` |
| Color tone, Background, Text color: Site Settings' swatches | `html[data-accent]`, `html[data-background]`, `html[data-text-color]`; keys in `SWATCHES`; Text color is `--text-regular` | `accent`, `background`, `textColor` in `dsl_site_settings` (reader settings) | `style/Common.css`, `js/utility/site_utils.js` |
| A username: a person's @name, USERNAME in the profile box | a handle: `handle`; `my_handle`, `set_my_handle`, `find_handles` | `user_profiles.handle`, `handle_changed_at` | `account_boxes.js`, migrations `20261230000000` and `20261230000001` |
| A profile page: `dogslamloop.com/u/<username>`; PROFILE PAGE in the profile boxes; EDIT PROFILE on your own | `window.drawProfilePage`; a person is `personCard` and `fillPerson` | `user_by_handle`, `list_user_posts`, `list_styles` with `p_author` | `profile-page.js`, `account_boxes.js`, `404.html` |
| A User page: a person's own page of Blocks, first on their profile page; the tabs User page and Activity; EDIT USER PAGE, PUBLISH; TAKE DOWN in the Overseer | `window.editorUserPage`, `userPageStart`, `wireUserPageSave`; the profile page's `drawTabs` | `page_data` row `user:<account id>`, `page_type` `user`; `user_page`, `save_my_user_page`, `clear_user_page`, `user_page_pictures`, `review_user_picture` | `profile-page.js`, `editor-user-page.js`, `admin-users.js`, `admin-styles.js`, migration `20261231000000` |
| The Profile Block: a person's Role, Rank, Badges, Expert of, Joined and Edits on their User page, a tick a row | `profile` in `BLOCK_TYPES`, `PROFILE_BLOCK_ROWS`, `fillProfileBlocks`, `fillProfileBlock`, `window.userPagePerson` | `get_public_profiles`, `get_user_expert_pages`, `user_page_edit_count` | `page_render.js`, `account_boxes.js`, `block-forms.js`, migration `20270102000000` |
| The games page: `dogslamloop.com/games/`, a row for each game with OPEN THE WIKI, TIER LIST or COMING SOON, then News, Contribute and Tools | the games page kind (`scripts/page-scripts.js`), `.games-row`, `drawGamesPage` | `site_posts`, `data/updates.json`, `list_game_updates` (`game_updates`), `data/navigation.json` | `games/index.html`, `style/games.css`, `games_page.js` |
| A mention: an @username, or an @ and a character's name, in a post; the @ list in a post box | `window.DslMentions`; `.discussion-mention`, `.mention-list` | `page_discussions.mentions` | `mentions.js`, `discussions.js` |

## Renamed

Picked by the owner (2026-11-22, and the page shell's two names 2026-11-23), renamed in v1.3. The devlogs and the applied migrations keep the old names, as they were written.

- `description.js` is `page_render.js`, beside `page_router.js` and `page_boot.js`.
- `framedata.js` is `skill_card.js`.
- `internalstyling.js` is `format_tags.js`. It also colours character names, frame terms and timings on its own.
- `site_meta.js` is `site_lookups.js`. The `site_meta` table and `data/site_meta.json` keep their names.
- `admin.html` is `overseer.html`. The old address forwards to it.
- `pagebuilder.js` is `page_shell.js`, and the hubs' roster and directories moved out of it into `js/dashboards/hub_roster.js`.

## Kept

- DAW stays until the notebook editor replaces the Frame Data editor (D-3), and goes with it (owner, 2026-11-22), after v1.4 (owner, 2026-12-12). The editor's sub-tab strips, `.daw-tab-btn` until v1.3, are the site's tab strip: `.sub-tabs` and `.sub-tab`.
- A username is a handle in the code and the data (`user_profiles.handle`, `set_my_handle` and the rest): the screen's name came after the migration that made them.
- Names stored in the data (`theorybox`, `specials`, `ultimateAtk`, `desc_data`, `frame_data`, the scope names, `bg-tick-*`) stay. Changing one means a migration and an upgrade for every saved draft. This table is how to read them.
