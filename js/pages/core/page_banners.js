/**
 * A page's banners, above its content (the owner's ticks, then the ones its editors added),
 * its badges (beside its name, or on a character page by its discussion), and a character
 * page's info line.
 * @since v0.4, as part of page_shell.js, changed v1.4
 * @touches data/navigation.json's flags, desc_data.pageBanners, .pageBadges and .pageInfo and
 *   page_data.updated_at (window.readerPageConfigs), newestGameVersion, window.siteBanner,
 *   #character-alerts-container
 * @watch what editors wrote is text only, and everything else comes from the lists here.
 *   The editor's form and the review screens read both fields through pageBannersOf and
 *   pageBadgesOf too, so what is reviewed is what shows.
 * @see docs/page-shell.md
 */
(function () {
    'use strict';

    const BANNERS = {
        wip: { icon: '🚧', tone: 'yellow', title: 'Work In Progress', text: 'This page is actively being drafted. Data may be incomplete or subject to change.' },
        ea: { icon: '⭐', tone: 'orange', title: 'Early Access Content', text: 'This character is currently in Early Access. Strategies and frame data will likely change constantly.' },
        medialess: { icon: '🎥', tone: 'red', title: 'Media Missing', text: 'Some videos or images are missing from this page. We are working on recording them!' },
        subjective: { icon: '👁️', tone: 'cyan', title: 'Subjective Strategy', text: 'This page reflects the opinions of the people who wrote it. Other players may disagree.' },
        unverified: { icon: '⚠️', tone: 'magenta', title: 'Unverified Data', text: 'Some information on this page has not been tested yet. Double-check it before relying on it.' },
        outdated: { icon: '🕒', tone: 'grey', title: 'Outdated Patch', text: 'This page was written for an older version of the game. Some information may no longer be correct.' },
    };
    // The owner's ticks in Page Details, in the order their banners show.
    const OWNER_BANNERS = [['isWip', 'wip'], ['isEA', 'ea'], ['isMissingMedia', 'medialess'], ['isSubjective', 'subjective']];

    /** What an editor's banner can be: ready-made, or their words with one of these colours and icons. */
    window.PAGE_BANNER_OPTIONS = {
        ready: ['subjective', 'unverified', 'outdated'].map(kind => ({ kind, ...BANNERS[kind] })),
        tones: ['yellow', 'orange', 'red', 'magenta', 'cyan', 'green', 'grey'],
        icons: ['📢', '📝', '🧪', '🔧', '⚠️', '❗', '❓', '💡', '🎯', '🔥', '🏆', '⭐', '🕒', '🎥', '🚫', '🎉'],
        limit: 2, titleLength: 60, textLength: 200,
    };

    /**
     * desc_data.pageBanners as it is drawn, { kind, tone, icon, title, text } of each: what
     * cannot be drawn, or is past the limit, is left out.
     * @since v1.4
     */
    window.pageBannersOf = function (list) {
        const { ready, tones, icons, limit, titleLength, textLength } = window.PAGE_BANNER_OPTIONS;
        const words = (value, most) => (typeof value === 'string' ? value.trim().slice(0, most) : '');
        return (Array.isArray(list) ? list : []).map((banner) => {
            if (!banner) return null;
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
    window.pageBannerEl = ({ kind, ...banner }) => window.siteBanner({ ...banner, className: `wiki-alert alert-${kind}` });

    /** The badges a page can have, one of each kind, best first. One with no `icon` shows its `mark`. */
    window.PAGE_BADGES = {
        quality: {
            boomcat: { name: 'Boomcat Featured', hint: 'One of the best pages on the wiki.', icon: 'medias/images/BoomcatIcon.webp' },
            incredible: { name: 'Incredible Page', hint: 'Goes well beyond the Writing Guide.', mark: '★' },
            certified: { name: 'Certified Page', hint: 'Checked, and meets the Writing Guide.', mark: '✓' },
        },
        completeness: {
            full: { name: 'Fully Complete', hint: 'Every section is written and up to date.', steps: 5 },
            mostly: { name: 'Mostly Complete', hint: 'Every main section is written, with small gaps.', steps: 4 },
            substantial: { name: 'Substantially Complete', hint: 'Most main sections are written, some are missing.', steps: 3 },
            developing: { name: 'Developing', hint: 'Still being written, many sections are missing.', steps: 2 },
            stub: { name: 'Stub', hint: 'Only the basics are here.', steps: 1 },
        },
    };

    /**
     * desc_data.pageBadges ({ quality, completeness }, an id each) as PAGE_BADGES describes
     * them, null for one the page has not got or that is not there.
     * @since v1.4
     */
    window.pageBadgesOf = function (badges) {
        const [quality, completeness] = ['quality', 'completeness'].map((kind) => {
            const id = badges && badges[kind];
            const known = window.PAGE_BADGES[kind];
            return Object.prototype.hasOwnProperty.call(known, id) ? { id, ...known[id] } : null;
        });
        return { quality, completeness };
    };

    /**
     * A page's badges as they are drawn, or null for none.
     * @param {string} [only] 'quality' or 'completeness', to draw that one alone
     */
    window.pageBadgesEl = function (badges, only) {
        const both = window.pageBadgesOf(badges);
        const quality = only === 'completeness' ? null : both.quality;
        const completeness = only === 'quality' ? null : both.completeness;
        if (!quality && !completeness) return null;
        const make = (cls, parts, attrs = {}) => {
            const el = document.createElement('span');
            el.className = cls;
            Object.entries(attrs).forEach(([name, value]) => el.setAttribute(name, value));
            el.append(...parts);
            return el;
        };
        // What it means, on hover, a tap or the keyboard's focus.
        const hint = badge => ({ 'data-tip': badge.hint, 'data-tip-now': '', tabindex: '0' });

        const box = make(`page-badges page-badges-${quality ? quality.id : 'none'}`, []);
        const words = make('page-badge-words', []);
        if (quality) {
            let picture = quality.mark;
            if (quality.icon) {
                picture = document.createElement('img');
                picture.src = window.getRootPath() + quality.icon;
                picture.alt = '';
            }
            box.append(make('page-badge-slot', [picture], { 'aria-hidden': 'true' }));
            words.append(make('page-badge-name', [quality.name], hint(quality)));
        }
        if (completeness) {
            const steps = [1, 2, 3, 4, 5].map(n => make(n <= completeness.steps ? 'page-badge-step is-on' : 'page-badge-step', []));
            words.append(make('page-badge-completeness', [make('page-badge-steps', steps, { 'aria-hidden': 'true' }), completeness.name], hint(completeness)));
        }
        box.append(words);
        return box;
    };

    let discussionRow = null;
    /**
     * The row under a character page's discussion heading: its completeness badge, and
     * Report issue. One a page, which the thread puts back under its heading each time it
     * draws.
     * @since v1.4
     * @touches initPageDiscussions' heading (discussions.js), openPageReport (page-report.js,
     *   loaded on the first press)
     */
    window.discussionPageRow = function () {
        if (!discussionRow) {
            discussionRow = document.createElement('div');
            discussionRow.className = 'discussion-page-row';
            const report = document.createElement('button');
            report.type = 'button';
            report.className = 'btn-sys btn-sys-regular page-report-open';
            report.textContent = 'REPORT ISSUE';
            report.addEventListener('click', () => {
                window.loadSiteFile('js/pages/community/page-report.js')
                    .then(() => window.openPageReport(window.PAGE_ROUTE && window.PAGE_ROUTE.pageId))
                    .catch((error) => {
                        console.error('[Report issue] Could not open the box:', error);
                        window.showSystemAlert('Could not open the report box. Try refreshing.');
                    });
            });
            discussionRow.appendChild(report);
        }
        return discussionRow;
    };

    /**
     * Draws a page's banners, and its badges: on a page with a discussion, the quality badge
     * small beside the discussion button and the completeness badge in the discussion, as a
     * wiki's talk page has it; on any other, both in a row with its name.
     * @since v1.4
     * @param {Object} marks the page's own pageBanners and pageBadges
     * @param {Object} [flags] its navigation.json entry: none for a past version, whose
     *   flags nobody kept
     */
    window.drawPageMarks = function (marks, flags = {}) {
        // A completeness badge takes the Work In Progress banner's place.
        const { completeness } = window.pageBadgesOf(marks.pageBadges);
        const owners = OWNER_BANNERS.filter(([flag, kind]) => flags[flag] && !(kind === 'wip' && completeness))
            .map(([, kind]) => ({ kind, ...BANNERS[kind] }));
        const editors = window.pageBannersOf(marks.pageBanners).filter(b => !owners.some(o => o.kind === b.kind));
        document.getElementById('character-alerts-container').replaceChildren(...owners.concat(editors).map(window.pageBannerEl));

        const jump = document.getElementById('btn-jump-discussion');
        if (jump && document.getElementById('discussion-section')) {
            const quality = window.pageBadgesEl(marks.pageBadges, 'quality');
            if (quality) jump.after(quality);
            const words = window.pageBadgesEl(marks.pageBadges, 'completeness');
            if (words) window.discussionPageRow().prepend(words);
            return;
        }
        const badges = window.pageBadgesEl(marks.pageBadges);
        const title = document.querySelector('.character-header .character-title, #system-main-title');
        if (!badges || !title) return;
        const row = document.createElement('div');
        row.className = 'page-title-row';
        title.replaceWith(row);
        row.append(title, badges);
    };

    async function pageFlags(pageId) {
        try {
            const nav = await window.fetchNavigationData();
            return Object.values(nav).flat().find(e => e.cms_config && e.cms_config.pageId === pageId) || {};
        } catch (e) {
            console.error('Failed to load page alerts:', e);
            return {};
        }
    }

    // A hand-written page (the hubs, the Tier List) has no Edit button, so only the
    // owner's banners. Any other page's content is here already, or on its way.
    async function pageMarks(pageId) {
        if (!window.PAGE_ROUTE || window.PAGE_ROUTE.pageId !== pageId) return {};
        if (!window.readerPageConfigs[pageId]) await window.fetchCloudCharacterData(pageId);
        return window.readerPageConfigs[pageId] || {};
    }

    /**
     * The line under a character's name: the game version the page was written for, the day
     * it last changed, and whether it is checked against the newest version. Null when there
     * is nothing to say.
     * @since v1.4
     * @param {Object} info desc_data.pageInfo
     * @param {string} updatedAt page_data.updated_at
     * @param {Object} latest newestGameVersion's (site_data.js)
     */
    window.pageInfoLine = function (info, updatedAt, latest) {
        const writtenFor = info && typeof info.writtenFor === 'string' ? info.writtenFor.trim().slice(0, 20) : '';
        const day = window.pageDay(updatedAt);
        const parts = [...(writtenFor ? [`Written for ${writtenFor}`] : []), ...(day ? [`Last updated: ${day}`] : [])];
        if (!parts.length) return null;
        const line = document.createElement('p');
        line.className = 'page-info-line';
        line.textContent = parts.join('; ');
        if (writtenFor && latest && latest.version) {
            const current = writtenFor === latest.version;
            const status = document.createElement('span');
            status.className = `page-info-status ${current ? 'is-current' : 'is-behind'}`;
            status.textContent = current ? 'Up to date' : `Not checked against ${latest.version} yet`;
            line.append('; ', status);
        }
        return line;
    };

    /**
     * A page's banners and badges, drawn at once from its flags and its content, then on a
     * character page its info line.
     */
    window.loadPageAlerts = async function (pageId) {
        if (!document.getElementById('character-alerts-container')) return;
        // Asked alongside, so the banners never wait on it.
        const title = document.querySelector('.character-header .character-title');
        const latest = title ? window.newestGameVersion() : null;
        const [flags, marks] = await Promise.all([pageFlags(pageId), pageMarks(pageId)]);
        window.drawPageMarks(marks, flags);
        if (!title) return;
        const line = window.pageInfoLine(marks.pageInfo, marks.updatedAt, await latest);
        if (line) title.after(line);
    };
})();
