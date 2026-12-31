# dogslamloop-wiki

A technical wiki for **Jujutsu Shenanigans**, a competitive Roblox fighting game. Modelled on dustloop.com but for a 3D fighter whose mechanics differ substantially from 2D ones: don't assume dustloop conventions map across.

Frame data, i-frames, matchup tiers and M1 trading are domain terms with real gameplay meaning to the community that maintains them. When touching frame-data rendering, tier logic, matchup content or colour coding, sanity-check against fighting-game conventions (startup/active/recovery, block/hit advantage) rather than treating it as generic data.

## Stack

- Static HTML/CSS/JS. **No bundler, no build step.** Classic `<script src>` tags sharing one `window` global scope.
- **`js/` is in folders by purpose** (owner, 2026-11-21): `utility/` (what pages share), `pages/` (`core/`, `types/`, `tier-lists/`, `community/`, `records/`, and `tools/` for a tool page's own script and its parts, `<id>--<part>.js`), `dashboards/`, `editor/` (`core/`, `blocks/`, `tabs/`, `tools/`, and `notebook/` for the notebook editor), `overseer/` (`overseer.html`), `owner/` (`owner.html`), `others/` and `vendor/`. File names are unique across folders. A new file goes in the folder for its purpose: `tests/js-folders.spec.js` fails one left at the top of `js/`, or a page tag that names a file that is not there.
- **Supabase** (Postgres + PostgREST + Auth + Storage), fetched client-side with the public anon key. That key ships in `js/utility/site_utils.js` and is in every page's source: it is not a secret. **The service-role key must never appear in this repo or in CI.**
- **The Supabase client library is a file in the repo**, `js/vendor/supabase-js-2.118.0.js`: npm's published file byte for byte, with its MIT licence beside it, loaded before `site_utils.js` on every page (owner, 2026-11-17: one CDN, not two). A new version is a new file with the version in its name, its one line in `scripts/page-scripts.js` changed and `npm run generate` run, and the hash in `tests/page-head-hints.spec.js` updated.
- **Visitors are counted by Umami Cloud** (owner, 2026-11-17: KLIPY asks for monthly active users; "the least intrusive and minimal things"), through `js/others/analytics.js` on reader pages only, never staff or editor pages. Page views only, on `dogslamloop.com` only, without the `?query` or `#hash`, Do Not Track respected, no speed or error data, and Umami never loaded for a reader who unticked "Count my visits" in Site Settings. Cloudflare's Web Analytics is off. The privacy policy says what is collected; a change to what is collected changes the policy too.
- **KLIPY's API key ships in `js/pages/community/discussions.js`**, visible like the anon key (the owner's choice, 2026-10-02; a test key, 100 lookups an hour, until the owner's production key). A KLIPY link is looked up once, when the post is made, and the post stores the GIF's own address. Never move the lookup to render time. **Only a reader's browser calls KLIPY** (the post box's lookup and its GIF picker): KLIPY's production rules forbid requests from a partner's server without their written approval, so the relay never calls it and waits for Discord's own preview instead (batch 8.5).
- **The Discord relay** (`supabase/functions/discord-relay`) is one of two Edge Functions, live on production since 2026-10-07, so a merge to `main` that changes it changes the real Discord server. **Its bot token and webhook URLs live in Supabase secrets, set by the owner, and never appear in this repo, in CI or in a chat message.** The rest is in `.claude/rules/discord-relay.md`.
- **Cloudflare R2 holds copies of the videos the pages show**, served at `media.dogslamloop.com` (v1.5). The regeneration job copies them each night (`scripts/copy-videos.js`) and marks each in `data/video-stills.json`; a page plays a copy and falls back to Supabase; the `media-copy-delete` Edge Function removes a deleted file's copy and clears it from Cloudflare's cache. **The R2 and Cloudflare secrets are set by the owner, in GitHub (the copy step alone) and in Supabase, and never appear in this repo, in CI or in a chat message.** Without them nothing is copied and every clip plays from Supabase.
- **GitHub Pages** from `main`, custom domain `dogslamloop.com`.

## Deploy model

- **`next-update` is the integration branch; `main` is production.** Pages serves `main`, so every merge there is a live deploy, with no staging. Item PRs target `next-update`; a release is one PR from `next-update` to `main` carrying the changelog and version bump.
- **CI triggers on `main` and `next-update` only.** A PR targeting anything else runs no tests and reports green because nothing ran.
- **Both branches require `test` and `Supabase Preview` and reject direct pushes**, so everything lands through a PR. `Supabase Preview` reports `SKIPPED` on a PR that touches no SQL. The one bypass is the regeneration job's deploy key (`.claude/rules/regeneration.md`).
- **Content reaches readers through the regeneration job, not a release.** The nightly run regenerates `next-update`; `workflow_dispatch` with `publish_to_main` ticked (default off) also regenerates `main`. The job moves data; the release PR moves code.
- **The content gate decides whether content publishes** (owner, 2026-11-17). The regeneration job commits only after `npm run validate` and `npm run test:content` pass: the specs listed in `playwright.content.config.js`, which are the ones whose Node side reads a generated file. One red test there stops navigation, colours, portraits, FAQ, collaborators and stubs reaching the site, every day, until it is fixed (the Roulette page 2026-08-09 to 08-12; the Hidden flag 2026-09-05). The full suite was the gate until v1.2, and one flaky editor test stopped three nights of content in ten. It still runs on every PR and on the commit the job pushes, where a red run is reported and stops nothing. A new spec that reads a generated file from Node goes in the gate's list (`tests/content-gate.spec.js` fails the PR otherwise). **A test an owner edit can turn red is a production outage** inside the gate, and a red `next-update` outside it. Never assert a count of pages, characters, categories or colours. Never compare a frozen artifact (an applied migration, a committed fixture) against anything regenerated from `site_pages`. A failed regeneration run reads as "the site is stale" first.
- **Migrations apply on merge to `main`**, so a release applies the whole accumulated batch at once. Until then a missing table or a `PGRST202 / schema cache` error is expected, not a bug.
- **A PR touching `supabase/` gets a preview database, decided once on the branch's FIRST push.** A migration added in a later push gets no preview and reports `SKIPPED` (PR #165). Put a migration in its branch's first push, or branch fresh for it. A green preview still does not prove a migration correct: the `supabase-migration` skill says why and how to probe.
- **`supabase/seed.sql` runs on branch creation and local `db reset`, never on `db push`.** It gives a preview five accounts with known passwords for probing RLS, grants and RPC guards.

## Commands

```
npm test                  # Playwright suite
npm run test:content      # the content gate: what the regeneration job runs before it publishes
npm run validate          # migration lock + navigation + generated-stub check (runs in CI)
npm run lock-migrations   # re-record migration checksums (only when re-locking is intended)
npm run generate          # rewrite page stubs from navigation.json
npm run refresh-previews  # pull portrait URLs from Supabase
npm run refresh-portraits # mirror those portraits into medias/portraits/
npm run refresh-banners   # mirror character banners into medias/banners/ + their words into data/banners.json
npm run refresh-stills    # first frame + size of every video the pages show, into medias/stills/
npm run refresh-registry  # rewrite navigation.json from site_pages
npm run refresh-content   # rewrite faq.json + collaborators_data.json + site_meta.json
npm run snapshot          # computed-style snapshot against a commit (local only; --base=<commit>, pages)
```

`visual.spec.js` is excluded from CI (`testIgnore` in `playwright.config.js`): screenshot baselines are OS-specific. It stays a local-only tool for CSS work.

## Generated files: never hand-edit

Edit the source and regenerate; `regenerate.yml` overwrites hand-edits.

| File | Source |
|---|---|
| `data/navigation.json` | `site_pages` table |
| `data/page-previews.json` | `page_data.desc_data.profile.image` |
| `data/portraits.json` + `medias/portraits/*` | mirrored from the URLs in `page-previews.json`; a portrait that is not really a WebP, or is over 200 KB, is shrunk to a WebP at most 512px (the original in Storage is untouched) |
| `data/banners.json` + `medias/banners/*` | each character's banner (`page_data.desc_data.profile.banner`, the Profile tab's Banner card), mirrored like a portrait but at most 960px, the first paragraph of their Overview cut at a word under 160 characters, and the Profile card's Archetype and Difficulty, via `scripts/fetch-banners.js`. A banner that moves (GIF, WebM, animated WebP) becomes an animated WebP under 400 KB with a `.still.webp` beside it, remade only when its file's ETag changes. An awakening state's own are under its character's `modes` (`<page>--<state>.webp`). The roster's hover popup and each character's Discord preview read it. A banner it cannot mirror keeps its last good copy |
| `data/video-stills.json` + `medias/stills/*` | the first frame (a WebP at most 640px) and the size of every wiki-media video `page_data` links to, via `scripts/fetch-video-stills.js`. Only a new or changed video is fetched, and only its first 512 KB unless that cannot be decoded. Pages show the still until the video plays (`js/pages/core/page_render.js`). An entry's `copied` is the ETag `scripts/copy-videos.js` copied to R2, the step after it |
| `data/faq.json` | `site_faq` table |
| `data/site_meta.json` | `site_meta` table. **The version string lives here**, so a release bump is an owner-tools edit plus `npm run refresh-content` |
| `systems/collaborators/collaborators_data.json` | the Collaborators page's Collaborator Blocks (`page_data`), which the home page's Credits list reads; the `site_collaborators` table only while that page has no row |
| `data/search-index.json` + `data/search-fulltext.json` | `page_data`, via `scripts/fetch-search-index.js`, built by calling `collectSectionTargets` (`js/utility/character_tabs.js`) so the anchors match the ones `assignSectionAnchors` mints in the DOM. **Deliberately absent from `npm run validate`**: they are fetched from Supabase, so a `--check` would turn an owner content edit into a red required check |
| `data/terms.json` | the Terminologies page's terms (its headings of `window.TERMINOLOGIES.termSize`), each with its tab, anchor and first text, from the same walk as the search indexes, which character pages explain on hover (`js/pages/core/page_terms.js`). Absent from `npm run validate` for the same reason. A walk that finds no terms keeps the committed file |
| `js/utility/site_lookups.js`, **only** between `GENERATED REGION: CHARACTER_COLORS` and `END GENERATED REGION` | `site_pages.color`, keyed by `name`. The rest of the file (`CHARACTER_ALIASES`, the accolades in `ACCOLADES`, the site's icons in `UI_ICONS`, `rosterIconPath`, `applyCharacterTheme`) is hand-authored. `fetch-content.js` refuses to write if the markers are missing |
| `characters/*/index.html`, `systems/*/index.html` | `navigation.json` + `page-previews.json` + `banners.json` |
| The script and stylesheet tags of the 19 hand-written pages and their Site Settings script, **only** between `BEGIN GENERATED: scripts` / `styles` / `settings` and `END GENERATED: scripts` / `styles` / `settings` | `scripts/page-scripts.js`: one script list and one stylesheet list per kind of page, and the one script that applies Site Settings before a page paints, which the generated pages read too. A tag outside its block fails `npm run validate` |
| `data/emoji.json` | Unicode's `emoji-test.txt` cut to what Twemoji has art for, via `scripts/build-emoji-data.js`. **Not regenerated nightly**: both sources are pinned, so it changes only when the Twemoji version in that script and `js/utility/emoji.js` moves (a test checks the two agree) |

Generated stubs carry `<!-- GENERATED by scripts/generate-pages.js -->`, and the generator refuses to overwrite a file without it. **Hand-authored, never generated** (`NEVER_TOUCH` in `scripts/generate-pages.js`): `systems/tierlist`, `systems/updatelog`, and both hub pages (`characters/index.html`, `systems/index.html`). `characters/Template` is generated since 2026-10-24: a character page filed under Site Info, so it is not a character anywhere that asks (the sidebar, the Discord relay, the page description). `systems/color-codes` and `systems/collaborators` are generated since v1.2: edited in the editor, their swatches and people Blocks.

Page rendering lives in `js/pages/core/page_router.js` (DOM skeleton) and `js/pages/core/page_boot.js` (per-type boot). The two boot branches differ on purpose (character pages fetch concurrently with a 500ms TOC delay; system pages await in order with 150ms): don't flatten them.

## `tool` pages: editable or not

Decided by where the tool lives (owner, 2026-08-15). A page that **wraps an external tool** is content and is editable (the Skill Builder ID Reader). A page whose **logic lives in the page** has no edit button and no History (Free Submit Tier List, Create Tier List). Restricting an editable page to one person is configuration: `site_pages.edit_role` is `open | elevated | locked`. `elevated` gates at submit, with a `page_permissions` row deciding who passes; `locked` hides the button (the `editRole === 'locked'` check in `js/pages/core/page_shell.js`).

## Roles

**One role per user**, enforced by `UNIQUE(user_id)` on `user_roles` (multi-role once broke `get_my_role()` with "more than one row returned by a subquery").

| Rank | Role | Can |
|---|---|---|
| 5 | `owner` | Everything, and **the owner tools are theirs alone**: personnel, capabilities, page registry, FAQ, collaborators, site meta and settings, the blog, tier-list assignment |
| 4 | `admin` | Everything on `overseer.html`, including **media deletion**, plus **force approve/reject and self-approve** (bypassing the vote), the same for badge votes, the Game Updates list, strikes by hand, and making an account with 3 live strikes a Viewer and lifting a Viewer made that way (`make_viewer`, `lift_viewer`; one set in the owner tools stays the owner's). **No owner-tool access** |
| 3 | `reviewer` | The queue: approve once supported, reject once opposed, open tickets, request changes, intercept. Finding accounts by display name, voting on badges. Moderation, and direct writes to live page data |
| 2 | `trusted_editor` | Submit to pages restricted to `trusted_editor` |
| (none) | *(signed in, no role)* | Submit to unrestricted pages |
| 1 | `viewer` | Soft ban: signed in, can read, **cannot submit** |
| 0 | *(anonymous)* | Read only |

- **`owner` and `admin` were one role until v0.17.** Older migration comments and devlogs that say "admin" usually mean the owner.
- **Which page a tool lives on decides who owns it** (owner, 2026-08-27): `owner.html` is the owner's, `overseer.html` the review team's. Media deletion is an admin power because it sits in the media queue on `overseer.html`.
- **Never test a role by name.** The ladder is stated once, in `role_rank()` (SQL) and `window.ROLE_RANK` (JS), with `is_staff()` / `is_owner()` and `roleMeets()` / `rolesMeet()` on top. A literal like `= 'admin'` or `roles.includes('admin')` caused v0.16 bug 6 and made the v0.17 rename touch 30 sites. When sweeping, **grep for equality as well as `ARRAY[...]`** (v0.17 pass 1 missed fifteen policies that failed open).
- `viewer` is a ban, so it is tested by name: `IS DISTINCT FROM 'viewer'`.
- `get_my_role()` returns NULL for a signed-in user with no role: compare with `IS DISTINCT FROM`, never `<>`. `role_rank(NULL)` is 0.
- **A function granted to `anon` may only call functions `anon` can execute**, unless it is `SECURITY DEFINER` (this broke the tier list for logged-out readers once).

## Writing code here

Code an assistant wrote is a draft until something has checked it. Assistant code fails security checks in nearly half of tasks (Veracode, 2025), people using an assistant write less secure code while trusting it more (Perry et al., CCS 2023), and assistants copy where they should reuse (GitClear, 2025). Each of those has happened in this repo.

This section is the index. A rule that names a practice file has its incidents, its checks and an outside source there, in `.claude/rules/`, and the file loads by itself when a file it covers is read or edited. Name a practice file in backticks, never with `@`: an `@` import loads at launch.

A batch is planned with the `scoping-a-batch` skill (the goal as a check that can fail, the starting point measured, the model the change fits) and each item is built with the `building-a-change` skill (change the base rather than adding on top, remove only with proof, check the checker, prove it).

**Before writing**
- Read the code being changed and the code that calls it. Search for an existing helper by what it does, not only by its name, and reuse it (`practice-new-code.md`).
- The current devlog is the spec. If it does not settle a data shape or a behaviour, ask; never invent one.
- Names: `docs/glossary.md` says what each thing is called on screen, in the code and in the data, and which renames are planned. New code uses the name the screen shows.
- Never use a function, column, table, flag, API or package you have not seen exist, in this repo or in the library's official docs. A plausible-looking name that does not exist is the commonest assistant error. A new dependency (a CDN `<script>`, an npm package) is the owner's call.

**While writing**
- The smallest change that solves the stated problem. No abstraction, option or layer for a case that does not exist yet, and no refactor in passing.
- Every value from a user, contributor, Discord, the URL or the database is hostile. Escape at **every** `innerHTML` interpolation, or use `textContent`. Never put a user-influenced value in an inline `onclick`: use `data-` attributes and a delegated listener (`practice-escaping.md`).
- Authorization lives in Postgres: RLS, table grants and the RPC's own caller check. A page's RBAC gate only decides what to show, because anyone can call the REST endpoint directly. Roles are compared by rank, never by name (`practice-roles.md`).
- A name, notation or a frame data word on a reader page is built with `translate="no"`, so a browser's translator leaves it (`docs/page-shell.md`); `tests/helpers/translate-marks.js` finds one that is not.
- Fail visibly. No empty `catch`, no error swallowed into a half-built page: show the reader an error state and keep the message. A deliberate silent failure says so in a comment (`window.loadHotfixPosts` is one).
- Walk the edges: empty, NULL, one, many, signed out, roleless, banned, slow network, a second click. NULL made the worst hole here (`is_owner()`, closed 2026-09-28).
- State a rule once and derive the rest (`role_rank()`, `NAV_FLAGS` in `scripts/fetch-registry.js`): two copies of one rule that must agree will drift, and the rules in `.claude/rules/` name the known pairs. A new feature extends what exists. What several files share lives in `js/utility/site_utils.js` and the parts split from it by job, and a part past about 1,500 lines is split again (`practice-new-code.md`).
- CSS: restate `[hidden]` for every class that sets `display` and test with `toBeHidden`, check every page a shared class is used on, and read only variables that are defined (`practice-css.md`).
- Comments: a JSDoc block with `@since`, `@touches` and `@watch` on each file and on each function another file calls; inside a function, why in a line or two, never what. Dates, the owner's words and history go to the area's `docs/` page (`docs/area-template.md`) and git (`practice-comments.md`).

**Before saying it is done**
- Prove it with a check that can fail: a test that drives the real control and was seen failing with the fix reverted (the `writing-tests` skill). Show the command and what it printed. "Should work" is not a result.
- Read the whole diff as a reviewer would: every line understood, nothing unrelated, no debug code left, no em-dash.
- Say what was verified and against what (mocks, a preview database, production), and what was not.
- A fix that has failed twice means the cause is not understood yet. Stop patching and find it.

## Git and PRs

- **A branch carries a version only when the roadmap (in memory) has that version.** Anything else is `fix/`, `chore/` or `hotfix/`, with no version in the branch name or commit subject. Never invent a number.
- Batch 3 to 4 finished items per PR, and keep one PR open at a time. Once it is open, branch for the next batch (from `next-update`, or from the open PR's branch only when the work builds on it), commit, and don't push. When the owner says it merged: confirm `mergedAt`, delete the branch, rebase the next batch onto `next-update`, re-run its specs, push, open the next PR.
- **A merged PR's branch is closed to new work.** Before committing to a branch that has a PR, `gh pr view <N> --json state`. Before deleting a branch, confirm `mergedAt` is non-null; deleting an unmerged PR's branch closes the PR. `git branch -d` printing `not yet merged` means the branch holds commits the target lacks: recover them (`git cherry-pick <sha>`) before carrying on.
- Before saying a fix is in a PR: `git status --short` shows none of it unstaged, and `git diff <base>...<head> --stat` lists it.
- Quote a PR URL only from the output of `gh pr create`, never from the push hint.
- Stage explicit paths. Never `git add -A` when the tree holds the owner's work.
- Commit before any revert or mutation probe, so the restore comes from a commit. Never `git checkout -- <file>` or blanket-restore a dirty tree.
- Conflicts on generated files (stubs, `supabase/migrations.lock.json`): regenerate (`npm run generate`, `npm run lock-migrations`), never hand-merge. On a hand-written conflict, read both sides: two branches appending to one file usually both keep their block.
- Read CI after every push. A local pass does not make a CI failure flaky.
- On Windows, write the commit message to a file and use `git commit -F`.
- Every PR body carries the change notes (below) and what needs the owner after merge.
- A PR body is posted under the owner's GitHub account, so it is written in their voice with the `my-writing-style` skill (owner, 2026-10-19): the opening and any explanation in their register, the facts as plain lists, the attribution line kept.

## Devlogs and the Update Log

**The owner writes the devlogs and the Update Log** (2026-10-18). Do not write in either. Give them change notes instead, in the reply when a PR opens and again in the PR body. One list in the devlog's shape, not split by audience: everything is documented in the devlog anyway (owner, 2026-10-18). Per change, facts rather than drafted lines:

- what an editor or reader sees now and saw before, with exact names, numbers and the page it is on, or that nothing visible changed;
- what changed in code and data (files, tables, migrations);
- each decision, its reason and what was turned down;
- what broke along the way and how it was found;
- what was verified and what was not, and what is still open and whose it is.

**The Update Log comes last**, at the release: read the devlog, pull out what a reader can see, and hand the owner that list sorted into Features, Fine-tuning and Bug fixes. They write the entry (the `ship-a-release` skill).

On a draft the owner hands over: grammar and spelling only, keep their wording, list every edit, and flag (don't fix) a line that does not match what changed. Their rules for entries are in the `writing-site-text` skill.

**The current version's devlog is its SPEC.** Design decisions recorded there come before building: read the whole section first (v0.15's Combos tab was built to an invented shape while the real one sat in the same file). The current one is at the root (`V<x.y>-DEVLOG.md`) until its release, then moves to `devlogs/`. The devlogs Claude wrote (up to and including v1.0), the silent releases and the old transition plan are in `.claude/archived-devlogs/` (owner, 2026-10-22).

**The current devlog stays untracked until the release** (owner, 2026-10-18). Read it from disk. Never stage it in an item PR, and never run anything that deletes untracked files (`git clean`, `git stash -u`). It is committed, exactly as the owner wrote it, in the last PR into `next-update` before the release PR (the `ship-a-release` skill). If it ever cannot be read from disk, commit it in every PR instead.

## Conventions

- **NEVER use an em-dash (`—`).** The owner banned it outright, 2026-09-21: *"I strictly ban the usage of the Em-dash"*. Every file and every message: site pages, commit messages, PR bodies, code comments, replies. A colon, full stop, comma or brackets always cover it. En-dashes only in numeric ranges (`#190–#199`). Older text still has them; don't sweep it in unrelated work.
- **The legacy editor gets bug fixes only, and is never removed** (owner, 2026-12-28: *"the legacy editor will stop getting new features now, we can bug fixes it if needed but that's about it. we don't remove the legacy editor."*). New editor features go to the notebook editor.
- **In a policy, licence or reference document, state the rule and stop.** No clause explaining why (owner, 2026-09-21: *"you don't need to include reasoning next to a statement... No, just no."*). A privacy policy still says what data is **for**: that is content, not justification.
- **Text readers see is written in the owner's voice**, read off their own pages: the `writing-site-text` skill. In a changelog, "you" means the reader, never the owner.
- **Media the wiki shows lives in Supabase Storage, never on Discord's CDN.** R2 only holds copies of its videos: Supabase keeps every original, and every page data address is Supabase's. Discord attachment links expire (all four on Sky Bender were dead by 2026-09-28), and tests never fetch real media, so a dead link is invisible to them.

## Rules that load with their files

`.claude/rules/` holds rules that load when a file their `paths:` match is read or edited: `combo-card.md` (the two Combo Card editors), `tier-rosters.md` (the shared roster loader), `discord-relay.md` (`supabase/functions/`), `regeneration.md` (workflows, scripts and generated stubs), and the practice files "Writing code here" names: `practice-escaping.md`, `practice-roles.md`, `practice-new-code.md`, `practice-css.md` and `practice-comments.md`. `tests/repo-docs.spec.js` fails when a rule's paths match no file in the repo, or a rule is missing from this list.
