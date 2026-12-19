/**
 * A page's banners and badges. The banners, above its content: the owner's own, from the
 * page's flags (Work In Progress, Early Access, Media Missing, Subjective), then the ones
 * its editors added in Config > Page, ready-made or written by hand. The badges, beside
 * its name: one for quality, one for how complete it is.
 * @since v0.4, as part of page_shell.js, changed v1.4
 * @touches data/navigation.json (isWip, isEA, isMissingMedia, isSubjective),
 *   desc_data.pageBanners and .pageBadges through window.readerPageConfigs,
 *   window.siteBanner, #character-alerts-container
 * @watch an editor's banner reaches the page as text only, and its colour and icon come
 *   from the lists here, as a badge does. The editor's form (editor-page-marks.js) and the
 *   review screens (pageFieldParts, diff-markers.js) read them through pageBannersOf and
 *   pageBadgesOf too, so what is reviewed is what shows. A completeness badge takes the
 *   Work In Progress banner's place; the flag itself is the owner's and stays.
 * @see docs/page-shell.md
 */
(function () {
    'use strict';

    const BANNERS = Object.freeze({
        wip: { icon: '🚧', tone: 'yellow', title: 'Work In Progress', text: 'This page is actively being drafted. Data may be incomplete or subject to change.' },
        ea: { icon: '⭐', tone: 'orange', title: 'Early Access Content', text: 'This character is currently in Early Access. Strategies and frame data will likely change constantly.' },
        medialess: { icon: '🎥', tone: 'red', title: 'Media Missing', text: 'Some videos or images are missing from this page. We are working on recording them!' },
        subjective: { icon: '👁️', tone: 'cyan', title: 'Subjective Strategy', text: 'This page reflects the opinions of the people who wrote it. Other players may disagree.' },
        unverified: { icon: '⚠️', tone: 'magenta', title: 'Unverified Data', text: 'Some information on this page has not been tested yet. Double-check it before relying on it.' },
        outdated: { icon: '🕒', tone: 'grey', title: 'Outdated Patch', text: 'This page was written for an older version of the game. Some information may no longer be correct.' },
    });

    // The owner's ticks in Page Details, in the order their banners show.
    const OWNER_BANNERS = [['isWip', 'wip'], ['isEA', 'ea'], ['isMissingMedia', 'medialess'], ['isSubjective', 'subjective']];

    /** What an editor's banner can be: a ready-made one, or their own words in one of these colours, with one of these icons or none. */
    window.PAGE_BANNER_OPTIONS = Object.freeze({
        ready: ['subjective', 'unverified', 'outdated'].map(kind => ({ kind, ...BANNERS[kind] })),
        tones: ['yellow', 'orange', 'red', 'magenta', 'cyan', 'green', 'grey'],
        icons: ['📢', '📝', '🧪', '🔧', '⚠️', '❗', '❓', '💡', '🎯', '🔥', '🏆', '⭐', '🕒', '🎥', '🚫', '🎉'],
        limit: 2, titleLength: 60, textLength: 200,
    });

    /**
     * The banners an editor added, as they are drawn. Anything this page cannot draw (an
     * unknown kind, an empty one, one past the limit) is left out.
     * @since v1.4
     * @param {Array} [list] desc_data.pageBanners
     * @returns {Array} { kind, tone, icon, title, text } of each
     */
    window.pageBannersOf = function (list) {
        const { ready, tones, icons, limit, titleLength, textLength } = window.PAGE_BANNER_OPTIONS;
        const words = (value, most) => (typeof value === 'string' ? value.trim().slice(0, most) : '');
        return (Array.isArray(list) ? list : []).map((banner) => {
            if (!banner || typeof banner !== 'object') return null;
            const made = ready.find(r => r.kind === banner.kind);
            if (made) return made;
            const title = words(banner.title, titleLength);
            const text = words(banner.text, textLength);
            if (!title && !text) return null;
            return {
                kind: 'custom', title, text,
                tone: tones.includes(banner.tone) ? banner.tone : tones[0],
                icon: icons.includes(banner.icon) ? banner.icon : '',
            };
        }).filter(Boolean).slice(0, limit);
    };

    /** One of pageBannersOf's as the site's banner. */
    window.pageBannerEl = ({ kind, tone, icon, title, text }) =>
        window.siteBanner({ tone, icon, title, text, className: `wiki-alert alert-${kind}` });

    /**
     * The badges a page can have, one of each kind, best first. `icon` is a picture from
     * the site's root; a badge without one shows its `mark`.
     * @since v1.4
     */
    window.PAGE_BADGES = Object.freeze({
        quality: Object.freeze({
            boomcat: { name: 'Boomcat Featured', hint: 'One of the best pages on the wiki.', icon: 'medias/images/BoomcatIcon.webp' },
            incredible: { name: 'Incredible Page', hint: 'Goes well beyond the Writing Guide.', mark: '★' },
            certified: { name: 'Certified Page', hint: 'Checked, and meets the Writing Guide.', mark: '✓' },
        }),
        completeness: Object.freeze({
            full: { name: 'Fully Complete', hint: 'Every section is written and up to date.', steps: 5 },
            mostly: { name: 'Mostly Complete', hint: 'Every main section is written, with small gaps.', steps: 4 },
            substantial: { name: 'Substantially Complete', hint: 'Most main sections are written, some are missing.', steps: 3 },
            developing: { name: 'Developing', hint: 'Still being written, many sections are missing.', steps: 2 },
            stub: { name: 'Stub', hint: 'Only the basics are here.', steps: 1 },
        }),
    });

    /**
     * A page's badges as PAGE_BADGES describes them, each null when the page has none or
     * names one that is not there.
     * @since v1.4
     * @param {Object} [badges] desc_data.pageBadges: { quality, completeness }, an id each
     */
    window.pageBadgesOf = function (badges) {
        const one = (kind) => {
            const id = badges && badges[kind];
            const known = window.PAGE_BADGES[kind];
            return Object.prototype.hasOwnProperty.call(known, id) ? { id, ...known[id] } : null;
        };
        return { quality: one('quality'), completeness: one('completeness') };
    };

    /** A page's badges as they are drawn, or null for a page with none. */
    window.pageBadgesEl = function (badges) {
        const { quality, completeness } = window.pageBadgesOf(badges);
        if (!quality && !completeness) return null;
        const make = (cls, parts = [], attrs = {}) => {
            const el = document.createElement('span');
            el.className = cls;
            Object.entries(attrs).forEach(([name, value]) => el.setAttribute(name, value));
            el.append(...parts);
            return el;
        };
        // What it means, on hover, a tap or the keyboard's focus.
        const explained = (cls, parts, { hint }) => make(cls, parts, { 'data-tip': hint, 'data-tip-now': '', tabindex: '0' });

        const words = make('page-badge-words');
        if (quality) words.append(explained('page-badge-name', [quality.name], quality));
        if (completeness) {
            const steps = [1, 2, 3, 4, 5].map(n => make(n <= completeness.steps ? 'page-badge-step is-on' : 'page-badge-step'));
            words.append(explained('page-badge-completeness', [make('page-badge-steps', steps, { 'aria-hidden': 'true' }), completeness.name], completeness));
        }
        const box = document.createElement('div');
        box.className = `page-badges${quality ? ` page-badges-${quality.id}` : ''}`;
        if (quality) {
            const slot = make('page-badge-slot', [quality.mark || ''], { 'aria-hidden': 'true' });
            if (quality.icon) {
                const picture = document.createElement('img');
                picture.src = window.getRootPath() + quality.icon;
                picture.alt = '';
                slot.replaceChildren(picture);
            }
            box.append(slot);
        }
        box.append(words);
        return box;
    };

    // Beside the page's name, in a row of its own made for them: a page with no badges
    // keeps its name as it was.
    function placeBadges(badges) {
        const drawn = window.pageBadgesEl(badges);
        const title = document.querySelector('.character-header .character-title, #system-main-title');
        if (!drawn || !title) return;
        const row = document.createElement('div');
        row.className = 'page-title-row';
        title.replaceWith(row);
        row.append(title, drawn);
    }

    async function pageFlags(pageId) {
        try {
            const nav = await window.fetchNavigationData();
            const entry = Object.values(nav).flat().find(e => e.cms_config && e.cms_config.pageId === pageId);
            return entry || {};
        } catch (e) {
            console.error('Failed to load page alerts:', e);
            return {};
        }
    }

    // A hand-written page (the hubs, the Tier List) has no Edit button, so only the
    // owner's banners. Any other page's content is on its way or here already.
    async function pageMarks(pageId) {
        if (!window.PAGE_ROUTE || window.PAGE_ROUTE.pageId !== pageId) return {};
        if (!window.readerPageConfigs[pageId]) await window.fetchCloudCharacterData(pageId);
        return window.readerPageConfigs[pageId] || {};
    }

    /**
     * Draws a page's banners into #character-alerts-container and its badges beside its name.
     * @param {Object} marks the page's own fields (pageBanners, pageBadges)
     * @param {Object} [flags] its navigation.json entry: none for a past version, whose
     *   flags nobody kept
     * @since v1.4
     */
    window.drawPageMarks = function (marks, flags = {}) {
        const container = document.getElementById('character-alerts-container');
        if (!container) return;
        const says = window.pageBadgesOf(marks.pageBadges).completeness;
        const owners = OWNER_BANNERS.filter(([flag, kind]) => flags[flag] && !(kind === 'wip' && says)).map(([, kind]) => ({ kind, ...BANNERS[kind] }));
        const editors = window.pageBannersOf(marks.pageBanners).filter(b => b.kind === 'custom' || !owners.some(o => o.kind === b.kind));
        container.replaceChildren(...owners.concat(editors).map(window.pageBannerEl));
        placeBadges(marks.pageBadges);
    };

    /** A page's banners and badges, drawn at once from its flags and its content. */
    window.loadPageAlerts = async function (pageId) {
        if (!document.getElementById('character-alerts-container')) return;
        const [flags, marks] = await Promise.all([pageFlags(pageId), pageMarks(pageId)]);
        window.drawPageMarks(marks, flags);
    };
})();
