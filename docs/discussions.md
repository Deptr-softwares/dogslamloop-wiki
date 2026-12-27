# Discussions, the Forum and posts

Where readers write: a character page's discussion thread, the Tier List page's, the Forum, and the blog and hotfix notes staff post. Readers post and read; moderators hide, remove and restore; the Discord relay mirrors threads and Forum posts both ways.

## Files

- `js/pages/community/discussions.js`: threads, posts and replies, images, KLIPY GIFs and the GIF picker, YouTube links played in the Featured guide's pop-up, editing, reporting and moderation. The Forum's conversations use it too.
- `js/pages/community/discussion-loader.js`: `loadDiscussionNear`, which loads a thread's scripts (and on the Tier List page its stylesheet) as the thread nears the screen, on a character page and the Tier List page.
- `js/pages/core/page_boot.js`: on a character page, the jump-to-discussion button and its count, and the call that loads the thread.
- `js/pages/community/page-report.js`: Report issue's box, loaded the first time its button under the discussion's heading is pressed (`discussionPageRow`, `page_banners.js`).
- `js/pages/community/forum.js`: the Forum's list, one post's title and category, the new-post form and moderation of a whole post.
- `js/pages/community/style-shop.js`, `style/style-shop.css`: the style shop's cards and form, and the style a Forum post carries. `js/utility/presets.js` takes a look from this device, checks one from a stranger and tries it on, with a bar on every page until it is kept or put back.
- `js/utility/emoji.js`: emojis in posts, and the emoji picker.
- `js/pages/community/posts.js`: the blog and hotfix notes, reader side.

## Data

- `page_discussions`: every post and reply, keyed by `page_id` (a character's page id, `tierlist` for the Tier List page, or `forum:<id>` for a Forum post). `page_discussion_edits`: what a post said before, readable by moderators alone.
- `forum_threads`, `forum_thread_edits`: Forum posts and their earlier titles.
- `shared_styles`: the look a Forum post in Style carries (its settings and stylesheet, and whether it is live, waiting or refused). Written only through `share_style`, `update_my_style` and `review_style`; `list_styles` reads the shop's cards and the Overseer's queue.
- `style_pictures_held`: the pictures shared with a style by somebody without the upload permission, until a reviewer answers. Only their author and the review team read them. Written only through `share_style` and `review_style`.
- `site_posts`: blog posts and hotfix notes, as Block lists.
- The `discussion-media` and `discord-media` buckets: uploaded images, and pictures the relay copied off Discord. Without the upload permission an account may put 8 files a day in its own folder of `discussion-media` (`discussion_uploads_today`), which only a style's held pictures can use.
- `data/emoji.json`: the emoji picker's list (`scripts/build-emoji-data.js`).

## Watch for

- A post is live the moment it is sent, so its text never goes through innerHTML: text nodes and `<br>` nodes only. Every address is checked against an exact pattern and set as a property.
- The rules live in the database (triggers, RLS and the RPCs); the browser's copies of the limits are a courtesy.
- Only a reader's browser calls KLIPY, and only when a post is made or from the GIF picker (CLAUDE.md, Stack).
- Nothing is asked of YouTube until PLAY VIDEO is pressed: no picture, no title. Only the id `window.youTubeId` finds in a link reaches an address.
- A picture approved for a style goes into its opening message, which Discord's copy does not follow: the relay records no opening message of a site Forum post, so it has nothing to edit.
- The custom emojis are named exactly as on the Discord server, and the relay's `CUSTOM_EMOJI` lists the same ones.
- A thread that fails to load never blocks its page.
- On a character page and the Tier List page the thread's scripts load about a screen before the reader reaches it, at once for a `#post-` link or a press of the jump button, so anything that must run at load (the jump button's count) lives in `page_boot.js`, not `discussions.js`. The Forum loads them with the page. Tests: `tests/discussion-on-approach.spec.js`, `tests/tier-list-discussion.spec.js`.
- A reply or moderation notice links to a thread through its page's `site_pages.url`, and names it by its page id in capitals, so a page with a thread needs a registry row.
- The relay opens Discord threads only for live character pages in the Characters category (`discord_relay_missing_threads`), so any other page's thread stays on the site.

## Decisions

Newest first. One entry per decision.

- **2026-12-26, v1.4, #375.** The Tier List page has a thread, the Dogslamloop Tier List's (`docs/tier-lists.md`), loaded as the reader nears it by the same code as a character page's, which moved from `page_boot.js` into `discussion-loader.js` so the two pages share one copy. Not `page_banners.js`: that file is on seven pages with no thread, and each would have carried it.
- **2026-12-24, v1.4, #370.** The Report issue box's reasons gain Missing content, and its words are the owner's. Signed out: "There is a limit on anonymous reports. I would like you to sign in to report instead, if possible." The database's refusals: "Say what is wrong. 500-character limit.", "This page has received too many anonymous reports already. Please sign in to send yours." and "A lot of reports just came in. Please wait for a few minutes, or try signing in and reporting instead." (migration 20261224000001).
- **2026-12-24, v1.4, #369.** A character page has REPORT ISSUE under its discussion's heading. The owner: "a \"report issue\" button next to the discussion on every pages > a way for reader to report issues to reviewers, so readers who don't want to edit can still easily contribute", and "They don't need to sign in to report an issue, however anonymous report can get spammy, so reviewers can have an option to filter out anon reports and readers who want to actually report issues get a recommendation to sign in". Their pick: "A reason and a note" (Outdated, Wrong, Broken media or link, Other). Claude's calls: a box rather than a form in the thread, since it is about the page; the existing reports table, with a page as its target (`report_page_issue`, migration 20261224000000); one open report a person on a page, and signed out at most 5 open on a page and 20 on the site in 10 minutes; the reporter is not told the outcome. System pages have no discussion, so no button yet.
- **2026-12-24, v1.4, #368.** A look goes by link and by file, from COPY LINK, SAVE A FILE and OPEN A FILE beside SHARE MY STYLE (the owner's pick, "On the Style Shop"). A link is `style-shop.html?style=` with the look's settings as base64url JSON, 42 to 386 characters. A stylesheet is too big for an address (1,300 to 3,200 characters for 2 to 9 KB), so a look with one gets a link of the rest and a line saying so (the owner's pick, "Link the rest, say so"); a shop style's Forum post is still its full link. The shop tries a linked look on once, with the bar, and takes it out of the address. SAVE A FILE saves the whole look as `my-style.json`, marked `{ "dogslamloop": "style" }`, and OPEN A FILE tries one on as TRY IT does, through `readPreset`, asking first about pictures from another website. Claude's calls: only the shop reads a link, so no other page got heavier; a link carries no name, so the bar names nobody; a browser that refuses the clipboard shows the link in a box to copy by hand.
- **2026-12-24, v1.4, #367.** The style shop (`style-shop.html`): cards of looks with a picture and TRY IT, each one a Forum post in a seventh category, Style, so comments, reports, moderation and the copy on Discord are the Forum's (the owner: "A shop page on top of the Forum"). Only a style with a stylesheet waits for a reviewer, and a changed stylesheet waits again (the owner: "Only styles with CSS wait"); its post is on the Forum from the start. Pictures from other websites are allowed with a warning before TRY IT (the owner). A post started on Discord with the Style tag has no style to try and is on the Forum only.
- **2026-12-24, v1.4, #367.** The Forum's categories are one list in the database, `forum_tags()`, where five functions and a constraint each had their own. A post that carries a style keeps its category.
- **2026-12-20, v1.4, #361.** Three badges at most beside a name, the ones its holder picked (`docs/shared-code.md`).
- **2026-12-17, v1.4, #348.** On the Update Log each hotfix note sits among the versions by its day, newest first (the owner's report: "Hotfix post always sit on top of the Site Update page and it not ordered chronologically with the rest of the update log"). On a version's own day the note is above it, since it fixes what that version shipped; a note with no date is last. Claude's calls.
- **2026-11-23, silent release, #310.** A character page loads its discussion (about 29 KB gzipped of scripts) as the reader nears the thread rather than with the page (the owner's pick of three, over a button and over no change). Its stylesheet stays with the page, since it also styles the jump button at the top, and the count on that button still shows at load.
- **2026-10-23, v1.1, #249.** Each Forum category has its own colour, on its filter button and on every post's tag (owner).
- **2026-10-21, v1.1, #243.** Posts can hold emojis (owner, 2026-10-21): the wiki's own, named exactly as on the Discord server so the relay can turn one into the other, and every standard emoji in Discord's look (Twemoji's art, pinned). A post stores the name or the character itself. The picker gives a picture its address only when it is seen: opening it once fetched 744 pictures (measured 2026-10-21).
- **2026-10-21, v1.1, #243.** The post box has a GIF picker, KLIPY's own search, built to KLIPY's production rules: the box says "Search KLIPY", every request and picture goes straight from the reader's browser to KLIPY, results show in KLIPY's order with nothing added or taken out, the strictest content filter (many readers are children), and no user id.
- **2026-10-11, v1.0, #228.** A thread reads like a Discord channel: posts one person sends within 7 minutes share a name line, each person has a round letter in their own colour, and a page holds 100 top-level posts with all their replies (owner, 2026-10-12, keeping that much of the channel layout).
- **2026-10-05, v1.0, #219.** The box that starts a conversation links the Rules page (`forum_rules`) once that page is live.
- **2026-10-05, v1.0, #218.** The person who started a Forum post can change its title and category, at most once every 5 minutes, and a moderator sees what it was called before, on the wiki or on Discord.
- **2026-10-05, v1.0, #217.** The Forum: posts by category, most recently active first, each with a conversation drawn by the same component as a character's thread, on the wiki and on Discord. Six categories, in the owner's order, held by the database too. Spec: `.claude/archived-devlogs/V1.0-DEVLOG.md`, "SPEC 2026-10-04: batch 2, the Forum".
- **2026-10-05, v1.0, #218.** Replies can answer replies, staying one step in and quoting which they answer, and an author can edit the words of their own post (owner, 2026-10-04). A moderator can see what a post said before.
- **2026-10-04, v1.0, #216.** The Discord relay copies messages and their pictures into the wiki's threads. A Discord message's author is shown as text with their Discord handle: there is no wiki account to open.
- **2026-10-02, v1.0, #213.** A KLIPY page link, which is what Discord's GIF picker copies (owner, 2026-10-01), is looked up through KLIPY's API once, when the post is made, and stored as the GIF's own address, so readers never call KLIPY. The API key is visible in the page, like the anon key (the owner's choice, 2026-10-02). MP4 is picked first: one GIF's HD file was 22.6 MB and its MP4 0.58 MB. A thread's GIFs load through the clip queue, never all at once (owner).
- **2026-09-28, v0.20, #206.** Posts can carry up to four images and KLIPY GIFs. An image is shrunk and re-encoded in the browser before upload; the limits mirror the database, which holds the real rules.
- **2026-09-03, v0.17, #150.** Beside a name in a thread: an EXPERT chip on a page the person covers, their flair and the badges they show, drawn after the thread is on screen.
- **2026-08-13, v0.14, #77.** Readers can report a post into a moderator queue. There is no "incorrect" reason: on a frame-data wiki it is the commonest complaint and the least actionable, and a thread is where being wrong is argued.
- **2026-08-13, v0.14, #76.** Moderators hide, remove and restore posts, giving a reason, and never restore a post its author withdrew. The jump-to-discussion button carries the post count, and nothing for an empty thread.
- **2026-08-13, v0.14, #75.** Each character page has a discussion thread, the site's first open write path: a post is live the moment it is sent. The rules live in the database (authorship, the rate limit, the reply shape, the viewer ban); post text never goes through innerHTML; a thread that fails never blocks the page.
- **2026-08-08, v0.9, #30.** Blog posts and hotfix notes are `site_posts` rows holding the same Block list a page does. Hotfix notes show on the Update Log looking like its own entries, and fail quietly: the page's changelog is still there.
