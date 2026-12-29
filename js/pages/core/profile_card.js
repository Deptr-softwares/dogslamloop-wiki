/**
 * A character's Profile card: portrait, stats, quote, Trivia, the featured guide, Players
 * to watch and Character Navigation. The reader's page, both editors and the Overseer draw
 * it here, so they cannot drift. Loaded after page_render.js, by the pages that draw a
 * character.
 * @since v1.1, as part of page_render.js, changed v1.4
 * @touches desc_data.profile, data/navigation.json, CHARACTER_COLORS, rosterIconPath,
 *   PORTRAIT_FOCUS_VALUES; safeBlockUrl, youTubeId, isCollaboratorLink and wikiVideoModal
 *   (page_render.js)
 * @watch built from elements, never an HTML string: every value is contributor text
 * @see docs/character-page.md
 */
(function () {
    'use strict';

    const make = (tag, cls, parts = [], attrs = {}) => {
        const el = document.createElement(tag);
        if (cls) el.className = cls;
        Object.entries(attrs).forEach(([name, value]) => el.setAttribute(name, value));
        el.append(...[].concat(parts));
        return el;
    };
    // A typed "<br>" is a line break, as in every other field (escapeHtmlKeepBreaks).
    const lines = (text) => String(text == null ? '' : text).split(/<\s*\/?\s*br\s*\/?\s*>/i)
        .flatMap((line, i) => (i ? [make('br'), line] : [line]));
    const heading = (text) => make('div', 'profile-trivia-title', text);
    const words = (value) => String(value == null ? '' : value).trim();

    // A label whose text is in the site's tooltip, on hover, a tap or focus. The text sits
    // hidden in it, so the format tags reach it.
    const explained = (cls, label, tip) => make('span', `${cls} profile-trivia-term`.trim(),
        [...label, make('span', 'profile-trivia-tip', tip, { 'data-tip-body': '', hidden: '' })],
        { tabindex: '0', 'data-tip': '', 'data-tip-now': '' });

    // "Label | text". Only the first "|" splits; a line empty on one side of it shows as
    // written.
    function triviaItem(line) {
        const [, label, tip] = (line.match(/^([^|]*)\|([\s\S]*)$/) || []).map(words);
        return make('li', '', label && tip ? explained('', lines(label), lines(tip)) : lines(line));
    }

    // Trivia past its first two waits under its heading, which is then the button that
    // opens it and says how many more there are.
    const TRIVIA_SHOWN = 2;
    function foldTrivia(button, open) {
        const facts = Array.from(button.closest('.profile-trivia-title').nextElementSibling.children);
        facts.slice(TRIVIA_SHOWN).forEach(li => { li.hidden = !open; });
        button.setAttribute('aria-expanded', String(open));
        button.querySelector('.profile-trivia-more').textContent = open ? '' : `${facts.length - TRIVIA_SHOWN} more`;
        button.querySelector('.profile-trivia-caret').textContent = open ? '▲' : '▼';
    }

    // The sites a player's links are named by. Any other shows its own address.
    const LINK_SITES = {
        'youtube.com': 'YouTube', 'youtu.be': 'YouTube', 'tiktok.com': 'TikTok', 'twitch.tv': 'Twitch', 'discord.gg': 'Discord', 'discord.com': 'Discord',
        'x.com': 'X', 'twitter.com': 'X', 'instagram.com': 'Instagram', 'roblox.com': 'Roblox', 'bsky.app': 'Bluesky', 'medal.tv': 'Medal',
    };

    /**
     * What a link is called: the site it goes to, read from its address, so a link never
     * says one site and opens another. '' for what is not an http or https address.
     * @since v1.4
     */
    window.linkSiteName = function (address) {
        if (!window.isCollaboratorLink(address)) return '';
        let host;
        try { host = new URL(words(address)).hostname; } catch (e) { return ''; }
        const site = Object.keys(LINK_SITES).find(name => host === name || host.endsWith(`.${name}`));
        return site ? LINK_SITES[site] : host.replace(/^www\./, '');
    };

    /** The most players a card shows, and the most links and MLG matches each. */
    window.PLAYER_LIMITS = { players: 5, links: 4, matches: 10 };

    // A player's matches as the pop-up takes them: YouTube's id, the title and the channel.
    const matchesOf = player => (Array.isArray(player.matches) ? player.matches : [])
        .map(match => ({ id: window.youTubeId(match && match.url), title: words(match && match.title), author: words(match && match.author) }))
        .filter(match => match.id).slice(0, window.PLAYER_LIMITS.matches);

    function playerItem(player) {
        const name = words(player.name);
        const note = words(player.note);
        const picture = safeBlockUrl(player.avatar);
        const links = (Array.isArray(player.urls) ? player.urls : []).filter(window.linkSiteName).slice(0, window.PLAYER_LIMITS.links)
            .map(url => make('a', '', window.linkSiteName(url), {
                href: words(url), target: '_blank', rel: 'noopener noreferrer', 'aria-label': `${name} on ${window.linkSiteName(url)}`,
            }));
        const matches = matchesOf(player);
        if (matches.length) links.push(make('button', 'profile-player-mlgs', 'MLGs', { type: 'button', 'aria-label': `${name}'s MLGs`, 'data-player-matches': JSON.stringify(matches) }));
        // Marked styled: the format-tag pass would write the item's links again from its
        // HTML. The note is the text it is for, so it carries a class of its own.
        return make('li', 'profile-player is-styled', [
            picture ? make('img', 'profile-player-face', [], { src: picture, alt: '', loading: 'lazy' })
                : make('span', 'profile-player-face', Array.from(name)[0].toUpperCase(), { 'aria-hidden': 'true' }),
            make('div', 'profile-player-words', [
                note ? explained('profile-player-name', [name], make('span', 'wiki-text', lines(note))) : make('span', 'profile-player-name', name),
                ...(links.length ? [make('span', 'profile-player-links', links)] : []),
            ]),
        ]);
    }

    // The video's picture, title and channel, one button that opens it in the pop-up. Only
    // the picture comes from YouTube until then.
    function guideButton(id, guide) {
        const author = words(guide.author);
        return make('button', 'profile-guide', [
            make('span', 'profile-guide-picture', make('img', '', [], { src: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`, alt: '', loading: 'lazy' })),
            make('span', 'profile-guide-title', words(guide.title) || 'Watch the guide'),
            make('span', 'profile-guide-author', author ? `${author} on YouTube` : 'YouTube'),
        ], { type: 'button', 'data-guide-video': id });
    }

    /**
     * What is in the card under the stats, as an element: the quote, Trivia, the featured
     * guide, Players to watch, and Character Navigation's place.
     * @since v1.1
     * @watch with nothing written it is only that place, and hidden until fillProfilePager
     *   has something to put in it. Trivia past its first two starts folded, and the
     *   file's one click listener opens it, so a card drawn anywhere folds the same way
     */
    window.profileDescription = function (profile) {
        const p = profile || {};
        const box = make('div', 'profile-desc');
        const speaker = words(p.quoteSpeaker);
        if (words(p.quote)) {
            box.append(make('figure', 'profile-quote', [
                make('blockquote', '', make('p', '', lines(words(p.quote)))),
                ...(speaker ? [make('figcaption', '', make('p', '', lines(speaker)))] : []),
            ]));
        }
        const trivia = (Array.isArray(p.trivia) ? p.trivia : []).map(words).filter(Boolean);
        if (trivia.length > TRIVIA_SHOWN) {
            const fold = make('button', 'profile-trivia-fold', ['Trivia', make('span', 'profile-trivia-more-side', [
                make('span', 'profile-trivia-more'), make('span', 'profile-trivia-caret', [], { 'aria-hidden': 'true' }),
            ])], { type: 'button', 'data-trivia-fold': '' });
            box.append(make('div', 'profile-trivia-title', fold), make('ul', 'wiki-block-list profile-trivia', trivia.map(triviaItem)));
            foldTrivia(fold, false);
        } else if (trivia.length) box.append(heading('Trivia'), make('ul', 'wiki-block-list profile-trivia', trivia.map(triviaItem)));
        const video = window.youTubeId(p.guide && p.guide.url);
        if (video) box.append(heading('Featured guide'), guideButton(video, p.guide));
        const players = (Array.isArray(p.players) ? p.players : []).filter(player => player && words(player.name));
        if (players.length) box.append(heading('Players to watch'), make('ul', 'profile-players', players.slice(0, window.PLAYER_LIMITS.players).map(playerItem)));

        box.hidden = !box.children.length;
        box.append(make('nav', 'profile-pager', [], { 'aria-label': 'Character navigation', 'data-profile-pager': '', hidden: '' }));
        return box;
    };

    /**
     * A character's profile card. Null for a page with no profile.
     * @since v1.3
     * @watch whoever draws it fills its Previous and Next after (fillProfilePager)
     */
    window.profileCard = function (profile) {
        if (!profile) return null;
        const portrait = profile.image ? make('img', 'profile-portrait', [], { src: profile.image, alt: 'Character Portrait' })
            : make('div', 'profile-portrait-missing', '[No Portrait]');
        // Allowlisted: it lands in a style.
        if (profile.image && window.PORTRAIT_FOCUS_VALUES.includes(profile.imageFocus)) portrait.style.setProperty('--portrait-focus', profile.imageFocus);
        const stats = (profile.stats || []).map(stat => make('div', 'profile-stat-row', [
            make('span', 'profile-stat-label', lines(stat.label)), make('span', 'profile-stat-val', lines(stat.value)),
        ]));
        return make('aside', 'wiki-section profile-card', [portrait, make('div', 'profile-stats-container', stats), window.profileDescription(profile)]);
    };

    // The Characters page's order, without the characters it does not show, base-only
    // characters last. A hidden character's own page gets no Previous or Next.
    function pagerOrder(characters) {
        const shown = (Array.isArray(characters) ? characters : []).filter(c => c && c.published !== false && !c.isHidden);
        return shown.filter(c => !c.isBaseOnly).concat(shown.filter(c => c.isBaseOnly));
    }

    /**
     * Fills Character Navigation (Previous and Next) in a profile card.
     * @since v1.1
     * @watch fails quietly (the console only): the rest of the profile has drawn
     */
    window.fillProfilePager = async function (root, pageId) {
        const box = root && root.querySelector('.profile-desc');
        const nav = box && box.querySelector('[data-profile-pager]');
        if (!nav) return;

        const rootPath = window.getRootPath();
        let navData;
        try {
            navData = await window.fetchJson(`${rootPath}data/navigation.json`, { cache: true });
        } catch (e) {
            // Deliberately quiet on the page: Previous and Next are a convenience.
            console.warn('[Profile] Could not load the character list for Previous and Next:', e);
            return;
        }

        const order = pagerOrder(navData && navData.Characters);
        const idOf = (c) => String((c.cms_config || {}).pageId || '').toLowerCase();
        const at = order.findIndex(c => idOf(c) === String(pageId || '').toLowerCase());
        if (at < 0) return;

        // Two tiles, each the character's icon framed in their colour, with their name. A
        // dark colour gets the [outline] tag's white outline, since the card behind it is
        // dark. No tile for a side with nobody.
        const tile = (c, dir, label) => {
            if (!c) return [];
            const color = (window.CHARACTER_COLORS || {})[c.name];
            const who = make('span', 'profile-pager-who', make('span', `profile-pager-name${color && window.isDarkCharacterColor(color) ? ' sc-outline' : ''}`, c.name, { translate: 'no' }));
            const iconPath = window.rosterIconPath((c.cms_config || {}).pageId);
            if (iconPath) {
                // A character with no icon yet keeps just the name.
                const icon = make('img', 'profile-pager-icon', [], { alt: '' });
                icon.addEventListener('error', () => icon.remove(), { once: true });
                icon.src = rootPath + iconPath;
                who.prepend(icon);
            }
            const link = make('a', `profile-pager-link profile-pager-${dir}`, [make('span', 'profile-pager-dir', label), who], { href: rootPath + c.url });
            if (color) link.style.setProperty('--pager-color', color);
            return [link];
        };
        const tiles = [...tile(order[at - 1], 'prev', '‹ Previous'), ...tile(order[at + 1], 'next', 'Next ›')];
        if (!tiles.length) return;

        nav.replaceChildren(make('div', 'profile-pager-title', 'Character Navigation'), make('div', 'profile-pager-tiles', tiles));
        nav.hidden = false;
        box.hidden = false;
    };

    /**
     * Opens YouTube videos in the pop-up, playing in YouTube's own player, with a link to the
     * one playing on YouTube. Several are stepped through with PREVIOUS and NEXT, under the
     * title and channel of the one playing.
     * @since v1.4
     * @param {string|Array<{ id: string, title?: string, author?: string }>} videos an address,
     *   or a list
     * @param {number} [at] the one to start with
     * @watch the privacy-enhanced address, as a YouTube Block's. YouTube plays nothing for a
     *   page that does not say which site it is, so the frame sends the site's address
     */
    window.openGuideModal = function (videos, at = 0) {
        const list = (Array.isArray(videos) ? videos : [{ id: videos }])
            .map(video => ({ ...video, id: window.youTubeId(video && video.id) })).filter(video => video.id);
        if (!list.length) return null;
        const modal = wikiVideoModal();
        const link = make('a', 'btn-sys btn-sys-regular wiki-guide-link', 'Watch on YouTube', { target: '_blank', rel: 'noopener noreferrer' });
        const about = make('p', 'wiki-guide-about');
        const count = make('span', 'wiki-guide-count');
        const step = (text) => make('button', 'btn-sys btn-sys-regular', text, { type: 'button' });
        const [previous, next] = [step('PREVIOUS'), step('NEXT')];
        let shown = 0;
        const show = (i) => {
            shown = Math.min(Math.max(0, i), list.length - 1);
            const { id, title, author } = list[shown];
            const player = make('iframe', 'wiki-guide-player', [], {
                title: 'YouTube video', allowfullscreen: '', referrerpolicy: 'strict-origin-when-cross-origin',
                allow: 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture',
                src: `https://www.youtube-nocookie.com/embed/${id}?autoplay=1`,
            });
            link.href = `https://www.youtube.com/watch?v=${id}`;
            about.textContent = [words(title), words(author)].filter(Boolean).join(' · ');
            about.hidden = !about.textContent;
            count.textContent = `${shown + 1} of ${list.length}`;
            // A step that runs out hands the focus to the other, so the keyboard keeps a place.
            const leaving = document.activeElement;
            previous.disabled = shown === 0;
            next.disabled = shown === list.length - 1;
            if (leaving && leaving.disabled) (leaving === next ? previous : next).focus();
            modal.querySelector('.wiki-guide-player').replaceWith(player);
        };
        previous.addEventListener('click', () => show(shown - 1));
        next.addEventListener('click', () => show(shown + 1));
        const parts = list.length > 1 ? [about, make('div', 'wiki-guide-steps', [previous, count, next, link])] : [link];
        modal.querySelector('.wiki-video-modal-body').replaceChildren(make('div', 'wiki-guide-player'), ...parts);
        show(at);
        window.openDialog(modal, { light: true });
        return modal;
    };

    document.addEventListener('click', (e) => {
        if (!e.target.closest) return;
        const guide = e.target.closest('[data-guide-video]');
        if (guide) window.openGuideModal(guide.dataset.guideVideo);
        const mlgs = e.target.closest('[data-player-matches]');
        if (mlgs) window.openGuideModal(JSON.parse(mlgs.dataset.playerMatches));
        const fold = e.target.closest('[data-trivia-fold]');
        if (fold) foldTrivia(fold, fold.getAttribute('aria-expanded') !== 'true');
    });
})();
