/**
 * A page's banners, above its content: the owner's own, from the page's flags (Work In
 * Progress, Early Access, Media Missing, Subjective), then the ones its editors added in
 * Config > Page, ready-made or written by hand.
 * @since v0.4, as part of page_shell.js, changed v1.4
 * @touches data/navigation.json (isWip, isEA, isMissingMedia, isSubjective),
 *   desc_data.pageBanners through window.readerPageConfigs, window.siteBanner,
 *   #character-alerts-container
 * @watch an editor's banner reaches the page as text only, and its colour and icon come
 *   from the lists here. The editor's form (editor-page-marks.js) and the review screens
 *   (pageFieldParts, diff-markers.js) read one through pageBannersOf too, so what is
 *   reviewed is what shows.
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
     * Draws a page's banners into #character-alerts-container.
     * @param {Object} marks the page's own fields (pageBanners)
     * @param {Object} [flags] its navigation.json entry: none for a past version, whose
     *   flags nobody kept
     * @since v1.4
     */
    window.drawPageMarks = function (marks, flags = {}) {
        const container = document.getElementById('character-alerts-container');
        if (!container) return;
        const owners = OWNER_BANNERS.filter(([flag]) => flags[flag]).map(([, kind]) => ({ kind, ...BANNERS[kind] }));
        const editors = window.pageBannersOf(marks.pageBanners).filter(b => b.kind === 'custom' || !owners.some(o => o.kind === b.kind));
        container.replaceChildren(...owners.concat(editors).map(window.pageBannerEl));
    };

    /** A page's banners, drawn at once from its flags and its content. */
    window.loadPageAlerts = async function (pageId) {
        if (!document.getElementById('character-alerts-container')) return;
        const [flags, marks] = await Promise.all([pageFlags(pageId), pageMarks(pageId)]);
        window.drawPageMarks(marks, flags);
    };
})();
