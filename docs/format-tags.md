# Format tags and automatic colours

The tags editors type in any text field (`[b]`, `[color=]`, `[url=]`, `[multicolor=]`, `[icon=]`, `[noauto]` and the rest), and the colours the site adds by itself: character names, frame-data terms, frame timings, a page's own words, and move names by input slot. Readers see the result on every page with text; editors see it in the preview.

## Files

- `js/utility/character_tabs.js`: the list of tags (`window.FORMAT_TAGS`) and the stripper behind anchors, search and tab labels (`stripStyleShortcodes`). It loads first on every page and runs in Node.
- `js/pages/core/format_tags.js`: how each tag draws (`FORMAT_TAG_HTML`), the one tag pass the page and the tooltips share, and the automatic colours.
- `js/utility/input_slots.js`: which input slot each move name belongs to.
- `js/pages/core/page_terms.js`: terms on hover on a character page, a pass after this file's.
- `js/pages/core/page_render.js`: the keybind badges in a Paragraph and a Table cell (`keybindBadgesHTML`).
- `js/editor/tools/editor-writing-checks.js`: the editor's writing checks, which flag a tag that is not one.
- `style/Common.css`: the `.sc-*` classes the tags become.

## Data

- `desc_data.pageConfig.words`: a page's own words, each with one colour or a gradient (the editor's Config > Page).
- `desc_data.pageIcons`: a page's own icons, `[{ name, src }]`, drawn by `[icon=name]` (Config > Page). `pageIconsOf` says which of them count: the first of two of a name, 50 at most.
- `desc_data.characterSettings`: aliases and slots that override what `input_slots.js` derives from frame data.
- `data/terms.json`: the Terminologies page's terms, with their tab, anchor and first text (`scripts/fetch-search-index.js`, nightly).
- `CHARACTER_COLORS`, `CHARACTER_ALIASES`, `FRAME_COLORS`, `WINDOW_COLORS` and `ACCOLADES`, from `js/utility/site_lookups.js`.

## Watch for

- The file reads a Block's `innerHTML`, rewrites it as a string and writes it back. Every value it puts in goes through `escapeHtml`, `safeUrl` or `safeColor`, and one that fails stays plain text. Test: `tests/shortcode-safety.spec.js`.
- A Block is styled once and marked `.is-styled`: the tags would eat their own output a second time.
- The passes run in an order: mini icons, the tags (inside out, until nothing changes), `[noauto]` lifted out, character names, frame terms, timings, `[noauto]` put back, page words, then input slots. A new pass needs its place in that order.
- A combo step takes no format tag but `[noauto]`, and its own `\`: `comboStepHTML` (`page_render.js`) turns both into spans, and `applyInputSlotColours` leaves what they hold plain. A step with either never takes one color as a whole. The search index drops the `\` (`blockText`, `character_tabs.js`). Test: `tests/input-slots.spec.js`.
- Character names and page words match in their exact case: "Register", "Perfection" and "Active" are ordinary words.
- The tags are listed once, in `window.FORMAT_TAGS`: each tag's name and the value it takes. The renderer, the stripper, the writing checks, the keybind badges and the editor's toolbar read it. A new tag needs its drawing in `FORMAT_TAG_HTML` and a way in from the toolbar: `tests/format-tags.spec.js` fails until both are there.
- A tag's name is a tag in any case. In a Paragraph or a Table cell, a word in capitals in brackets is a keybind badge (`[M1]`) unless it is a tag that opens without a value (`[B]`, `[NOAUTO]`).
- Terms on hover are a pass of their own after this file (`js/pages/core/page_terms.js`, character pages only), over prose the move-name pass has finished (`.is-slotted-prose`), so a term inside a character's or a move's name, which is already marked `translate="no"`, is never found. A frame data word is the one coloured span a term can be: a bare `.sc-auto`. The first use is read from the tab as drawn (`tests/terms-on-hover.spec.js`).
- A tooltip built with `bindTooltip` draws its tags (`window.formatTagsHTML`) and none of the automatic colours. Every page that calls it loads `format_tags.js` (a test checks the page lists).
- Move names in prose take their input's colour in a document tab (Combos, Techs) only. Everywhere else they are only marked `translate="no"`, from the page's own moves (`pageMoveNames`, `input_slots.js`): not the shared mechanics, which prose uses as ordinary words ("Jump"), and not a Micro Variant's name. Every span the automatic colours make carries the mark too (`docs/page-shell.md`).

## Decisions

Newest first. One entry per decision.

- **2026-12-29, v1.5, #387.** A Terminologies term in a character page's prose explains itself (the owner's list: "Terms on hover: words from Terminologies explained on hover on character pages"). Their picks: the first use in each tab, in the term's own capitals ("First per tab, as written"), and its explanation with a link to it ("Its explanation + link"). A click opens the term on Terminologies, and on a phone the first tap shows the explanation and the second opens it. The terms are the page's h3 headings (`window.TERMINOLOGIES`), listed nightly in `data/terms.json` from the search index's own walk, so every anchor is one the page mints. On the 26 live character pages it marked 119 terms (none on 5 pages, whose prose writes them in lowercase). Claude's calls: character pages only, in paragraphs and lists, not headings, Skill Cards, Combo Cards, tables or callouts; a dotted line in the text's own colour; a term listed in two tabs explains both, under each tab's name, and links to the first; the explanation is the first text under the term, cut at a word near 200 characters; a frame data word keeps its colour inside the link; `[noauto]` stops it.
- **2026-12-20, v1.4, #362.** A page can have icons of its own, up to 50: a picture or a GIF from the Media Library under a short name, written `[icon=name]`, on that page only. The owner's list: "use media as custom icons". No slash in the tag, so one can never be mistaken for a character's, an accolade's or the site's (Claude's call). A name is what the tag can write (a-z, 0-9, - and _), made so as it is typed, and a video is refused, since an icon does not play one.
- **2026-12-20, v1.4, #362.** Part of a combo step can stay plain: `\1 M1` leaves the 1 without a color, and `[noauto]` works in a step too. The owner: "[noauto] ... inside combos field, or ... \\1", and the pick, "Both \ and [noauto]". A `\` is never printed unless it is doubled or stands before a space. None of the 6,178 steps on the site held one, so no route changed. A compared route shows both as typed: the colors are what such an edit changes, and the review screen draws the rest of the step the same.
- **2026-12-05, v1.3, #331.** The format tags are one list, `window.FORMAT_TAGS`, that every part reads. Seven parts kept their own copy of the tag grammar: the renderer, the stripper, the writing checks, three looser strippers (the Block card's summary line, the tour, the media report) and the keybind pass. The list is in `character_tabs.js` because the stripper and the search index script need it outside the browser. Claude's call.
- **2026-12-05, v1.3, #331.** A tag's name is a tag in any case: `[B]bold[/B]` is bold in a Paragraph and a Table cell too, where the keybind pass used to take `[B]` as a key. A key named B is written `[kbd]B[/kbd]` (owner's pick, "Always a tag"). `[COLOR]`, `[URL]`, `[MULTICOLOR]` and `[ICON]` open nothing without a value, so they stay keys (Claude's call).
- **2026-12-05, v1.3, #331.** Typed tags draw in tooltips: a callout's title and text, a Frame Track phase's label, an accolade and a tier list's change note. The automatic colours stay on the page (owner's pick, "Tags only"). The pass is in `bindTooltip`, which every tooltip built from code goes through; a Trivia hint is drawn on the page already, so it is not drawn twice.
- **2026-12-05, v1.3, #331.** The Block card's summary line, the tour and the media report take out only the format tags, so text in brackets that readers see (`[x3]`, `[SSK]`) stays. An empty value (`[color=]`) still counts as a tag for the stripper, so no heading's anchor moved.
- **2026-11-22, silent release, #302.** A `[url=]` address with `&` in it goes where it says: the address is read back out of `innerHTML`, so its entities are decoded before the one escape.
- **2026-11-20, v1.2, #288.** A hyphenated move name colours whole inside a longer step ("Flowing Red Scale - Air"), reported by an editor.
- **2026-11-19, v1.2, #284, #285.** Editors can put mini icons in text, typed or picked from the editor's icon button, like Dustloop (the owner's Kanban card): `[icon=accolade/...]`, `[icon=character/...]`, and the site's own icons as `[icon=ui/...]`. A name the site does not know stays as the typed tag, so the mistake shows in the preview.
- **2026-11-12, v1.2, #270.** Block Endlag is the stun of the player who blocked, and the attacker's endlag on block (Extended Recovery) is Recovery (Terminologies, Round 2). The aliases follow.
- **2026-10-20, v1.1, #237.** A page can list words of its own to colour, up to fifty, each with a colour or a gradient, on that page only. The owner (2026-10-18): "auto-coloring custom words in a page ... JUST FOR THAT PAGE". Whole words in their exact case, so "Domain" colours and "domain" stays plain. Built-in colours win where the two meet, and in Combos and Techs a page word that is a move name takes the move's colour.
- **2026-10-20, v1.1, #237.** Plain `[noauto]` stops the built-in colours only, and `[noauto=all]` stops a page's own words too: a page word is one the page's editor chose on purpose (owner, 2026-10-19).
- **2026-10-18, v1.1, #234.** `[outline]` gives text a white outline, drawn the way the site outlines a dark character name.
- **2026-09-20, v0.19, #194.** `[multicolor=a,b,...]` sweeps the text through its colours, any number of stops; the owner chose the gradient reading. The stops take every colour `[color=]` takes, resolved by the browser. A bad stop refuses the whole gradient and keeps the words: ignoring one of three would draw a gradient nobody asked for.
- **2026-09-09, v0.18, #179.** A character name whose own colour is dark gets a white outline, only on a dark character page, where the site already outlines its dark text.
- **2026-09-09, v0.18, #179.** All ten input slots share one black outline.
- **2026-08-20, v0.15, #121.** Block, Blocking and Guard are not coloured by themselves (owner): combo prose uses "block" as an ordinary verb. A kit with a move named Block still colours it.
- **2026-08-20, v0.15, #120.** Techs prose gets move-name colours like Combos: it is the same kind of prose, routes and cancels written as notation.
- **2026-08-17, v0.15, #109.** A fragment link (`[url=#...]`) is an in-page jump with no new tab, and `page_shell.js` resolves it, across tabs too.
- **2026-08-17, v0.15, #108.** Combo notation is coloured by input slot, from a map derived from each move's `input` in frame data, with `desc_data.characterSettings` as a thin override. Nothing is listed by hand, so fixing a move's input fixes its colour too. Measured on the live roster that day: 519 moves, 396 (76%) resolved from `input` alone. Mechanics every character shares (Dash, Jump and their variants) colour on every page, since no character's frame data holds them (owner, 2026-08-17). Move names in prose are coloured only in the Combos tab (owner, 2026-08-17): site-wide they would turn the frame-data pages into a rainbow. A Combo Block's route is coloured anywhere, since a route is notation.
- **2026-08-14, v0.14, #90.** Every value a tag puts in the page goes through one of three gates (`escapeHtml`, `safeUrl`, `safeColor`), and anything that fails renders as plain text: losing a colour is a rendering nit, running someone's script is not. Addresses and colours are allowlisted, not escaped.
- **2026-08-14, v0.14, #90.** The tags become classes (`.sc-b` and the rest, in `style/Common.css`), and `[kbd]` becomes a `<kbd>`, so screen readers and search engines get the meaning.
- **2026-08-14, v0.14, #90.** The automatic colours: frame-data and overlay terms are derived from `site_lookups.js`'s colour lists, so a new colour is highlighted the day it lands; each kind of term is one combined pattern in one pass, longest first, so a short term cannot claim part of a long one; character names match case-sensitively; `[noauto]` stops them for its text. A character mention links to its page, except inside a link and on the character's own page.
