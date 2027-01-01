/**
 * User badges: what each id means, which ones go beside a name, and how one is drawn
 * (a skill slot from the game with its picture in it). Loaded on use: with a thread
 * (page_boot.js, forum.html), with the account boxes (site_account.js) and with the
 * Overseer's Users tab, and by the badges page (badges-page.js).
 * @since v1.1, as part of site_account.js, changed v1.5
 * @touches user_profiles.badges and .shown_badges (through get_public_profiles),
 *   data/navigation.json (a page's name), .user-badge (Modals.css), .px-icon (Common.css)
 * @watch the ids, names, `edits` and `goal` numbers here are also in SQL (badge_name(),
 *   edit_rank() and award_edit_badges()), and each `counts` is a key of
 *   my_badge_progress(): change them together. An id can name a page,
 *   'specialist:salaryman', and the catalog is keyed by the part before the colon.
 * @see docs/shared-code.md
 */
(function () {
    'use strict';

    const PENCIL = 'medias/images/badge-pencil.png';
    const rank = (key, name, edits, color, picture = { mask: PENCIL }) => ({
        name, key, edits, color, ...picture, group: 'ranks', counts: 'approved', goal: edits,
        how: `Get at least ${edits.toLocaleString('en-US')} ${edits === 1 ? 'edit' : 'edits'} to be approved.`,
    });

    /** The badges page's headings, in its order. Every badge names one as its `group`. */
    window.BADGE_GROUPS = {
        voted: 'Staff given',
        ranks: 'Editor ranks',
        editing: 'Editing',
        posting: 'Posting',
        community: 'Community',
        time: 'Time',
        visiting: 'Visiting',
        hidden: 'Hidden',
        events: 'Events',
    };

    /**
     * Every badge, in the order they show: voted ones, then the edit rank, then the rest.
     * A picture is an `image`, a one-color `mask` drawn in the badge's color, or a `mark`.
     * `vote` is the page badge an editor badge goes with, or true for one with no page.
     * `counts` names the number in my_badge_progress() that earns it at `goal`, or at
     * the number `of` names there, and `ended` marks one that can no longer be earned.
     * `secret` is one the badges page shows as ??? until it is yours. The visiting and
     * hidden ones are found in the browser and claimed (site_account.js, earnBadge).
     */
    window.SITE_BADGES = {
        goat: { name: 'GOAT', how: 'Voted in by the review team', color: '#f2c94c', mark: '🐐', vote: true, group: 'voted' },
        'boomcat-editor': { name: 'Boomcat Editor', how: 'Main editor of a Boomcat Featured page', color: '#e8b90a', image: 'medias/images/BoomcatIcon.webp', vote: 'boomcat', group: 'voted' },
        'star-editor': { name: 'Star Editor', how: 'Main editor of an Incredible Page', color: '#a78bfa', image: 'medias/images/badge-star-editor.png', vote: 'incredible', group: 'voted' },
        'certified-editor': { name: 'Certified Editor', how: 'Main editor of a Certified Page', color: '#60a5fa', image: 'medias/images/badge-certified-editor.png', vote: 'certified', group: 'voted' },

        'rank-virtuoso': rank('9', 'Virtuoso', 1000, '#f2c94c', { image: 'medias/images/badge-virtuoso.png' }),
        'rank-grandmaster': rank('8', 'Grandmaster Editor', 500, '#f87171'),
        'rank-master': rank('7', 'Master Editor', 250, '#fb923c'),
        'rank-senior': rank('6', 'Senior Editor', 100, '#a78bfa'),
        'rank-experienced': rank('5', 'Experienced Editor', 50, '#60a5fa'),
        'rank-adept': rank('4', 'Adept Editor', 25, '#2dd4bf'),
        'rank-journeyman': rank('3', 'Journeyman Editor', 10, '#4ade80'),
        'rank-apprentice': rank('2', 'Apprentice Editor', 5, '#d9f99d'),
        'rank-novice': rank('1', 'Novice Editor', 1, '#9ca3af'),

        specialist: { name: 'Specialist', how: '40 edits approved on one character', color: '#22d3ee', image: 'medias/images/badge-specialist.png', group: 'editing', counts: 'one_character', goal: 40 },
        'jack-of-all-trades': { name: 'Jack of all Trades', how: 'Edits approved on 12 characters', color: '#4ade80', image: 'medias/images/badge-jack-of-all.png', group: 'editing', counts: 'characters', goal: 12 },
        'master-of-all': { name: 'Master of all', how: 'Get at least 1 edit to be approved on every character page.', color: '#facc15', image: 'medias/images/badge-master-of-all.png', group: 'editing', counts: 'characters', of: 'all_characters' },
        'first-responder': { name: 'First Responder', how: 'An edit uploaded within 24 hours of a major game update', color: '#f87171', image: 'medias/images/badge-first-responder.png', group: 'editing' },
        'frame-data': { name: "Frame Data'er", how: 'Get at least 10 edits that edit frame data to be approved.', color: '#60a5fa', image: 'medias/images/badge-frame-data.png', group: 'editing', counts: 'frame_data_edits', goal: 10 },
        'combo-page': { name: 'Combo Page (Funny since 2026)', how: 'Get at least 10 edits that edit the Combos tab to be approved.', color: '#f472b6', image: 'medias/images/badge-combo-page.png', group: 'editing', counts: 'combo_edits', goal: 10 },
        historian: { name: 'Historian', how: 'Get at least 10 edits that edit the Changelog tab to be approved.', color: '#c084fc', image: 'medias/images/badge-historian.png', group: 'editing', counts: 'changelog_edits', goal: 10 },

        'hello-world': { name: 'Hello World!', how: 'Post your first post, comment, etc.', color: '#fde68a', image: 'medias/images/badge-hello-world.png', group: 'posting', counts: 'posts', goal: 1 },
        regular: { name: 'Regular', how: 'Post at least 10 posts, comments, etc.', color: '#facc15', image: 'medias/images/badge-regular.png', group: 'posting', counts: 'posts', goal: 10 },
        chatterbox: { name: 'Chatterbox', how: 'Post at least 100 posts, comments, etc.', color: '#f59e0b', image: 'medias/images/badge-chatterbox.png', group: 'posting', counts: 'posts', goal: 100 },
        yapper: { name: 'Yapper', how: 'Start a thread in the Forum of Dogslamloop.', color: '#fb923c', image: 'medias/images/badge-yapper.png', group: 'posting', counts: 'threads', goal: 1 },

        stylist: { name: 'Stylist', how: 'Upload a style that you created to the Style Shop.', color: '#22d3ee', image: 'medias/images/badge-stylish.png', group: 'community' },
        supplier: { name: 'Supplier', how: 'Have a file you uploaded be used on a page.', color: '#fdba74', image: 'medias/images/badge-supplier.png', group: 'community' },
        'page-expert': { name: 'Page Expert', how: 'Get the expert title of a character page.', color: '#eab308', image: 'medias/images/badge-expert.png', group: 'community' },

        'one-year-in': { name: 'One Year In', how: 'Your Dogslamloop account finally reaches 1 year, yay.', color: '#e5e7eb', mark: 'Ⅰ', group: 'time', counts: 'days_on_site', goal: 365 },
        dedicated: { name: 'Dedicated', how: 'Have a bunch of edits be approved on 7 different days.', color: '#f97316', mark: '🔥', group: 'time', counts: 'edit_days', goal: 7 },
        devoted: { name: 'Devoted', how: 'Have a bunch of edits be approved on 30 different days.', color: '#f43f5e', mark: '❤️', group: 'time', counts: 'edit_days', goal: 30 },

        'full-roster': { name: 'Full Roster', how: 'Visit every single character page.', color: '#f2c94c', image: 'medias/images/badge-full-roster.png', group: 'visiting', counts: 'visited_characters', of: 'sidebar_characters' },
        tourist: { name: 'Tourist', how: 'Visit every single page that appears in the sidebar on Dogslamloop.', color: '#d97706', image: 'medias/images/badge-tourist.png', group: 'visiting', counts: 'visited_pages', of: 'sidebar_pages' },

        boom: { name: 'Boom!', how: 'Boomcat explodes.', color: '#e8b90a', image: 'medias/images/BoomcatIcon.webp', group: 'hidden', secret: true },
        'spooky-season': { name: 'Spooky Season', how: "Wow, nostalgia already? Bro, this event wasn't even that big.", color: '#fb923c', image: 'medias/images/badge-spooky-season.png', group: 'hidden', secret: true },
        lost: { name: 'Lost', how: 'Find a page that is not there.', color: '#94a3b8', image: 'medias/images/badge-lost.png', group: 'hidden', secret: true },
        'slow-motion': { name: 'Slow Motion', how: 'Watch a clip at 0.25x.', color: '#a3e635', image: 'medias/images/badge-slow-motion.png', group: 'hidden', secret: true },
        'konami-code': { name: 'Konami Code', how: 'Are you Konami-ing it?', color: '#4ade80', image: 'medias/images/badge-konami.png', group: 'hidden', secret: true },

        // The pumpkins are Icons8's: the Terms credit them for as long as a badge draws one.
        'halloween-2026-gold': { name: 'DSL Halloween 2026 - Gold Ver', how: 'Hit the final Black Flash on the first try', key: '3', color: '#f2c94c', image: 'medias/images/GoldenPumpkin2026.png', group: 'events', ended: true },
        'halloween-2026': { name: 'DSL Halloween 2026', how: 'Hit the final Black Flash on a later try', key: '3', image: 'medias/images/Pumpkin2026.png', group: 'events', ended: true },
    };
    const ORDER = Object.keys(window.SITE_BADGES);
    const kindOf = id => String(id).split(':')[0];
    const badgeOf = id => window.SITE_BADGES[kindOf(id)];

    /** How many badges go beside a name. The database holds people to it too. */
    window.BADGES_BY_NAME = 3;

    /** Only the ids this page can draw, in the catalog's order: one from a newer badge is left out. */
    window.knownBadges = function (ids) {
        return (Array.isArray(ids) ? ids : [])
            .filter(id => Object.prototype.hasOwnProperty.call(window.SITE_BADGES, kindOf(id)))
            .sort((a, b) => ORDER.indexOf(kindOf(a)) - ORDER.indexOf(kindOf(b)));
    };

    /**
     * The badges beside somebody's name: the ones they picked, or the first three.
     * @since v1.4
     * @param held  every badge they show
     * @param picked  their own choice, null when they have not made one
     */
    window.badgesByName = function (held, picked) {
        const shown = window.knownBadges(held);
        return (Array.isArray(picked) ? shown.filter(id => picked.includes(id)) : shown).slice(0, window.BADGES_BY_NAME);
    };

    /**
     * Each live page's name by its id, from the site's page list. Empty when the list
     * cannot be read, and a badge is then named without its page.
     * @since v1.4
     */
    window.sitePageNames = async function () {
        const names = {};
        try {
            for (const entry of Object.values(await window.fetchNavigationData() || {}).flat()) {
                if (entry && entry.cms_config && entry.name) names[entry.cms_config.pageId] = entry.name;
            }
        } catch (e) {
            console.warn('[Badges] The page list could not be read:', e);
        }
        return names;
    };

    // A badge earned on a page says which one, once the page list is in.
    function addPage(id, say) {
        const page = String(id).split(':')[1];
        if (page) window.sitePageNames().then(names => { if (names[page]) say(names[page]); });
    }

    /**
     * One badge as a skill slot, with a key in its corner on the larger size.
     * `named`: the slot is all there is of it (beside a name), so it carries the name
     * itself, for hover and for screen readers.
     */
    window.badgeSlot = function (id, { size = 'small', named = false } = {}) {
        const badge = badgeOf(id);
        const slot = document.createElement('span');
        slot.className = `user-badge user-badge-${size}`;
        if (badge.color) slot.style.setProperty('--badge', badge.color);
        if (badge.key && size !== 'small') {
            const key = document.createElement('span');
            key.className = 'user-badge-key';
            key.setAttribute('aria-hidden', 'true');
            key.textContent = badge.key;
            slot.appendChild(key);
        }

        let picture;
        if (badge.image) {
            picture = document.createElement('img');
            picture.src = window.getRootPath() + badge.image;
            picture.alt = '';
        } else {
            picture = document.createElement('span');
            picture.className = badge.mask ? 'px-icon' : 'user-badge-mark';
            picture.setAttribute('aria-hidden', 'true');
            if (badge.mask) picture.style.setProperty('--px-icon', `url('/${badge.mask}')`);
            else picture.textContent = badge.mark;
        }
        slot.appendChild(picture);

        if (named) {
            const name = (text) => { slot.dataset.tip = text; slot.setAttribute('aria-label', text); };
            slot.setAttribute('role', 'img');
            name(badge.name);
            addPage(id, page => name(`${badge.name}: ${page}`));
        }
        return slot;
    };

    /** A badge's name, and how it is earned. */
    window.badgeWords = function (id) {
        const badge = badgeOf(id);
        const words = document.createElement('span');
        words.className = 'badge-words';
        const name = document.createElement('strong');
        name.textContent = badge.name;
        const how = document.createElement('span');
        how.textContent = badge.how;
        addPage(id, page => { how.textContent = `${badge.how}: ${page}`; });
        words.append(name, how);
        return words;
    };

    /**
     * The rank after a number of approved edits, { name, edits }, null past the last.
     * @since v1.4
     */
    window.nextEditRank = function (approved) {
        return Object.values(window.SITE_BADGES).filter(b => b.edits > approved)
            .sort((a, b) => a.edits - b.edits)[0] || null;
    };
})();
