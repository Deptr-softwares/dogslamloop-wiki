// Accessibility on one page of each kind, checked with axe (WCAG 2.0 to 2.2,
// levels A and AA): in both looks and every theme at desktop size, and in both
// looks on Dark at phone size.
//
// Everything these pages read is frozen, so only a code change can change
// what axe finds: Supabase answers from here (Crow Charmer's page data from
// tests/fixtures, empty lists for the rest, no media), every local .json a
// page reads comes from tests/fixtures/axe-site.json, and site_lookups.js arrives with
// its character colours swapped for the copy in that file.
//
// Two kinds of finding are not axe's to judge:
// - text in a character's own colour in content (.sc-auto): those colours are
//   the owner's content;
// - stroked text (-webkit-text-stroke): axe scores it by its outline colour,
//   so it is measured again here by its fill against the ground axe found,
//   and kept as a finding only if the fill fails too.
//
// BASELINE is what axe found when the UI/UX pass (C-5) started. A new finding
// fails, and so does a listed one that is gone, so the list stays true.
// tests/accessibility.spec.js guards the v0.11 fixes.
const { test, expect } = require('@playwright/test');
const AxeBuilder = require('@axe-core/playwright').default;
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SITE = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'axe-site.json'), 'utf8'));
const CROW = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'crow-charmer-page-data.json'), 'utf8'));
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

const PAGES = [
    { url: '/index.html', ready: ['#global-sidebar-nav a'] },
    { url: '/characters/Crow_charmer/index.html', ready: ['#global-sidebar-nav a', '.wiki-section', '.toc-toggle-btn'] },
    { url: '/characters/index.html', ready: ['#global-sidebar-nav a'] },
    { url: '/systems/tierlist/index.html', ready: ['#global-sidebar-nav a'] },
    { url: '/privacy-policy.html', ready: ['#global-sidebar-nav a'] },
    { url: '/edit.html?page=crow_charmer', ready: ['#editor-splitter'] },
];

// Theme '' is Dark, each look's own colours.
const THEMES = ['', 'shadow', 'light', 'brown-paper', 'light-blue'];
const STATES = ['default', 'classic'].flatMap(look => [
    ...THEMES.map(theme => ({ look, theme, phone: false })),
    { look, theme: '', phone: true },
]);
const stateName = s => `${s.look} ${s.theme || 'dark'}${s.phone ? ' phone' : ''}`;
const PHONE = { width: 390, height: 844 };

const BASELINE = {
    '/index.html': {
        'default dark': [
            'color-contrast .mb-2',
            'color-contrast .site-footer-note',
            'color-contrast div > .game-info-label',
        ],
        'default shadow': [
            'color-contrast .site-footer-note',
        ],
        'default light': [
            'color-contrast .game-info-link',
            'color-contrast .site-footer-note',
            'color-contrast a',
        ],
        'default brown-paper': [
            'color-contrast #filter-base > .btn-manga-content > .btn-manga-text',
            'color-contrast #filter-ea > .btn-manga-content > .btn-manga-text',
            'color-contrast #filter-hidden > .btn-manga-content > .btn-manga-text',
            'color-contrast #others-grid > .system-button-grid.system-button-grid-compact > .btn-manga-box.system-directory-btn.btn-manga > .btn-manga-content > .btn-manga-text',
            'color-contrast #tools-grid > .system-button-grid.system-button-grid-compact > .btn-manga-box.system-directory-btn.btn-manga > .btn-manga-content > .btn-manga-text',
            'color-contrast .btn-manga-box.system-directory-btn.btn-manga > .btn-manga-content > .btn-manga-text',
            'color-contrast .game-info-link',
            'color-contrast .m-0.btn-manga',
            'color-contrast .site-footer-copy',
            'color-contrast .site-footer-note',
            'color-contrast .system-button-grid.system-button-grid-compact > .btn-manga-box.system-directory-btn.btn-manga > .btn-manga-content > .btn-manga-text',
            'color-contrast .system-category-block > .system-button-grid.system-button-grid-compact > .btn-manga-box.system-directory-btn.btn-manga > .btn-manga-content > .btn-manga-text',
            'color-contrast a',
            'color-contrast button > .btn-manga-content > .btn-manga-text',
        ],
        'default light-blue': [
            'color-contrast .game-info-link',
            'color-contrast .site-footer-note',
            'color-contrast a',
        ],
        'default dark phone': [
            'color-contrast .mb-2',
            'color-contrast .site-footer-note',
            'color-contrast div > .game-info-label',
            'label-content-name-mismatch #mobile-nav-toggle',
        ],
        'classic dark': [
            'color-contrast .mb-2',
            'color-contrast .site-footer-note',
            'color-contrast .site-subtitle',
            'color-contrast div > .game-info-label',
            'target-size #mobile-toc-drawer > .btn-nav',
            'target-size .sidebar-group-wrapper > .sidebar-group-header.sidebar-nav-title',
            'target-size a',
            'target-size li > .toc-link-major.btn-nav',
        ],
        'classic shadow': [
            'color-contrast .site-footer-note',
            'target-size #mobile-toc-drawer > .btn-nav',
            'target-size .sidebar-group-wrapper > .sidebar-group-header.sidebar-nav-title',
            'target-size a',
            'target-size li > .toc-link-major.btn-nav',
        ],
        'classic light': [
            'color-contrast .game-info-link',
            'color-contrast .site-footer-note',
            'color-contrast a',
            'target-size #mobile-toc-drawer > .btn-nav',
            'target-size .sidebar-group-wrapper > .sidebar-group-header.sidebar-nav-title',
            'target-size a',
            'target-size li > .toc-link-major.btn-nav',
        ],
        'classic brown-paper': [
            'color-contrast #filter-base > .btn-manga-content > .btn-manga-text',
            'color-contrast #filter-ea > .btn-manga-content > .btn-manga-text',
            'color-contrast #filter-hidden > .btn-manga-content > .btn-manga-text',
            'color-contrast #master-sidebar > .sidebar-master-title',
            'color-contrast #others-grid > .system-button-grid.system-button-grid-compact > .btn-manga-box.system-directory-btn.btn-manga > .btn-manga-content > .btn-manga-text',
            'color-contrast #tools-grid > .system-button-grid.system-button-grid-compact > .btn-manga-box.system-directory-btn.btn-manga > .btn-manga-content > .btn-manga-text',
            'color-contrast .btn-manga-box.system-directory-btn.btn-manga > .btn-manga-content > .btn-manga-text',
            'color-contrast .game-info-link',
            'color-contrast .game-info-subtext',
            'color-contrast .m-0.btn-manga',
            'color-contrast .mb-2',
            'color-contrast .sidebar-nav-title',
            'color-contrast .site-footer-copy',
            'color-contrast .site-footer-note',
            'color-contrast .site-subtitle',
            'color-contrast .system-button-grid.system-button-grid-compact > .btn-manga-box.system-directory-btn.btn-manga > .btn-manga-content > .btn-manga-text',
            'color-contrast .system-category-block > .sidebar-master-title',
            'color-contrast .system-category-block > .system-button-grid.system-button-grid-compact > .btn-manga-box.system-directory-btn.btn-manga > .btn-manga-content > .btn-manga-text',
            'color-contrast .update-log-item > .update-log-summary > .update-log-meta > span',
            'color-contrast .wiki-section-empty',
            'color-contrast a',
            'color-contrast button > .btn-manga-content > .btn-manga-text',
            'color-contrast div > .game-info-label',
            'target-size #mobile-toc-drawer > .btn-nav',
            'target-size .sidebar-group-wrapper > .sidebar-group-header.sidebar-nav-title',
            'target-size a',
            'target-size li > .toc-link-major.btn-nav',
        ],
        'classic light-blue': [
            'color-contrast .game-info-link',
            'color-contrast .site-footer-note',
            'color-contrast a',
            'target-size #mobile-toc-drawer > .btn-nav',
            'target-size .sidebar-group-wrapper > .sidebar-group-header.sidebar-nav-title',
            'target-size a',
            'target-size li > .toc-link-major.btn-nav',
        ],
        'classic dark phone': [
            'color-contrast .mb-2',
            'color-contrast .site-footer-note',
            'color-contrast div > .game-info-label',
            'label-content-name-mismatch #mobile-nav-toggle',
        ],
    },
    '/characters/Crow_charmer/index.html': {
        'default dark': [
            'color-contrast .author-badge',
            'color-contrast .site-footer-link',
            'color-contrast .site-footer-note',
            'color-contrast a',
            'color-contrast th',
            'target-size a',
            'target-size li > .toc-group-row > .toc-toggle-btn',
            'target-size li > .toc-link-minor.btn-nav',
        ],
        'default shadow': [
            'color-contrast .author-badge',
            'color-contrast .site-footer-link',
            'color-contrast .site-footer-note',
            'color-contrast a',
            'color-contrast th',
            'target-size a',
            'target-size li > .toc-group-row > .toc-toggle-btn',
            'target-size li > .toc-link-minor.btn-nav',
        ],
        'default light': [
            'color-contrast .banner-red > .site-banner-body > .site-banner-title',
            'color-contrast .banner-yellow > .site-banner-body > .site-banner-title',
            'color-contrast .profile-pager-prev > .profile-pager-who > .profile-pager-name',
            'color-contrast .site-footer-note',
            'target-size a',
            'target-size li > .toc-group-row > .toc-toggle-btn',
            'target-size li > .toc-link-minor.btn-nav',
        ],
        'default brown-paper': [
            'color-contrast .banner-red > .site-banner-body > .site-banner-title',
            'color-contrast .banner-yellow > .site-banner-body > .site-banner-title',
            'color-contrast .profile-pager-prev > .profile-pager-who > .profile-pager-name',
            'color-contrast .site-footer-note',
            'target-size a',
            'target-size li > .toc-group-row > .toc-toggle-btn',
            'target-size li > .toc-link-minor.btn-nav',
        ],
        'default light-blue': [
            'color-contrast .banner-red > .site-banner-body > .site-banner-title',
            'color-contrast .banner-yellow > .site-banner-body > .site-banner-title',
            'color-contrast .profile-pager-prev > .profile-pager-who > .profile-pager-name',
            'color-contrast .site-footer-note',
            'target-size a',
            'target-size li > .toc-group-row > .toc-toggle-btn',
            'target-size li > .toc-link-minor.btn-nav',
        ],
        'default dark phone': [
            'color-contrast .author-badge',
            'color-contrast .site-footer-link',
            'color-contrast .site-footer-note',
            'color-contrast a',
            'color-contrast th',
            'label-content-name-mismatch #mobile-nav-toggle',
            'scrollable-region-focusable .wiki-table-wrapper',
        ],
        'classic dark': [
            'color-contrast .site-footer-note',
            'color-contrast .site-subtitle',
            'target-size .sidebar-group-wrapper > .sidebar-nav-title.sidebar-group-header',
            'target-size a',
            'target-size li > .toc-group-row > .toc-toggle-btn',
            'target-size li > .toc-link-major.btn-nav',
            'target-size li > .toc-link-minor.btn-nav',
        ],
        'classic shadow': [
            'color-contrast .site-footer-note',
            'target-size .sidebar-group-wrapper > .sidebar-nav-title.sidebar-group-header',
            'target-size a',
            'target-size li > .toc-group-row > .toc-toggle-btn',
            'target-size li > .toc-link-major.btn-nav',
            'target-size li > .toc-link-minor.btn-nav',
        ],
        'classic light': [
            'color-contrast .banner-red > .site-banner-body > .site-banner-title',
            'color-contrast .banner-yellow > .site-banner-body > .site-banner-title',
            'color-contrast .profile-pager-prev > .profile-pager-who > .profile-pager-name',
            'color-contrast .site-footer-note',
            'target-size .sidebar-group-wrapper > .sidebar-nav-title.sidebar-group-header',
            'target-size a',
            'target-size li > .toc-group-row > .toc-toggle-btn',
            'target-size li > .toc-link-major.btn-nav',
            'target-size li > .toc-link-minor.btn-nav',
        ],
        'classic brown-paper': [
            'color-contrast #btn-edit-current-tab',
            'color-contrast #btn-history-current-tab',
            'color-contrast #master-sidebar > .sidebar-master-title',
            'color-contrast #nav-combos > .btn-manga-content > .btn-manga-text',
            'color-contrast #nav-counterplay > .btn-manga-content > .btn-manga-text',
            'color-contrast #nav-gallery > .btn-manga-content > .btn-manga-text',
            'color-contrast #nav-m1s > .btn-manga-content > .btn-manga-text',
            'color-contrast #nav-matchups > .btn-manga-content > .btn-manga-text',
            'color-contrast #nav-skills > .btn-manga-content > .btn-manga-text',
            'color-contrast #nav-specials > .btn-manga-content > .btn-manga-text',
            'color-contrast #nav-starterGuide > .btn-manga-content > .btn-manga-text',
            'color-contrast #nav-techs > .btn-manga-content > .btn-manga-text',
            'color-contrast #nav-ultimateAtk > .btn-manga-content > .btn-manga-text',
            'color-contrast #sec-how-to-neutral > .sc-color',
            'color-contrast .banner-red > .site-banner-body > .site-banner-title',
            'color-contrast .banner-yellow > .site-banner-body > .site-banner-title',
            'color-contrast .combo-block > .combo-note-row > .combo-note',
            'color-contrast .discussion-empty-body',
            'color-contrast .profile-pager-next > .profile-pager-dir',
            'color-contrast .profile-pager-prev > .profile-pager-dir',
            'color-contrast .profile-pager-prev > .profile-pager-who > .profile-pager-name',
            'color-contrast .sidebar-tab-header > .sidebar-master-title',
            'color-contrast .site-footer-copy',
            'color-contrast .site-footer-note',
            'color-contrast .site-subtitle',
            'color-contrast button',
            'color-contrast figcaption',
            'target-size .sidebar-group-wrapper > .sidebar-nav-title.sidebar-group-header',
            'target-size a',
            'target-size li > .toc-group-row > .toc-toggle-btn',
            'target-size li > .toc-link-major.btn-nav',
            'target-size li > .toc-link-minor.btn-nav',
        ],
        'classic light-blue': [
            'color-contrast .banner-red > .site-banner-body > .site-banner-title',
            'color-contrast .banner-yellow > .site-banner-body > .site-banner-title',
            'color-contrast .profile-pager-prev > .profile-pager-who > .profile-pager-name',
            'color-contrast .site-footer-note',
            'target-size .sidebar-group-wrapper > .sidebar-nav-title.sidebar-group-header',
            'target-size a',
            'target-size li > .toc-group-row > .toc-toggle-btn',
            'target-size li > .toc-link-major.btn-nav',
            'target-size li > .toc-link-minor.btn-nav',
        ],
        'classic dark phone': [
            'color-contrast .site-footer-note',
            'label-content-name-mismatch #mobile-nav-toggle',
            'scrollable-region-focusable .wiki-table-wrapper',
        ],
    },
    '/characters/index.html': {
        'default dark': [
            'color-contrast .site-footer-note',
        ],
        'default shadow': [
            'color-contrast .site-footer-note',
        ],
        'default light': [
            'color-contrast .site-footer-note',
            'color-contrast strong',
        ],
        'default brown-paper': [
            'color-contrast #filter-base > .btn-manga-content > .btn-manga-text',
            'color-contrast #filter-ea > .btn-manga-content > .btn-manga-text',
            'color-contrast #filter-hidden > .btn-manga-content > .btn-manga-text',
            'color-contrast .btn-manga.m-0',
            'color-contrast .site-footer-copy',
            'color-contrast .site-footer-note',
            'color-contrast strong',
        ],
        'default light-blue': [
            'color-contrast .site-footer-note',
            'color-contrast strong',
        ],
        'default dark phone': [
            'color-contrast .site-footer-note',
            'label-content-name-mismatch #mobile-nav-toggle',
        ],
        'classic dark': [
            'color-contrast .site-footer-note',
            'color-contrast .site-subtitle',
            'target-size .sidebar-group-wrapper > .sidebar-nav-title.sidebar-group-header',
            'target-size a',
        ],
        'classic shadow': [
            'color-contrast .site-footer-note',
            'target-size .sidebar-group-wrapper > .sidebar-nav-title.sidebar-group-header',
            'target-size a',
        ],
        'classic light': [
            'color-contrast .site-footer-note',
            'color-contrast strong',
            'target-size .sidebar-group-wrapper > .sidebar-nav-title.sidebar-group-header',
            'target-size a',
        ],
        'classic brown-paper': [
            'color-contrast #filter-base > .btn-manga-content > .btn-manga-text',
            'color-contrast #filter-ea > .btn-manga-content > .btn-manga-text',
            'color-contrast #filter-hidden > .btn-manga-content > .btn-manga-text',
            'color-contrast #master-sidebar > .sidebar-master-title',
            'color-contrast #recent-character-edits > .wiki-section-empty',
            'color-contrast #tier-snapshot > .wiki-section-empty',
            'color-contrast .btn-manga.m-0',
            'color-contrast .needs-work-more',
            'color-contrast .needs-work-row > .needs-work-missing',
            'color-contrast .site-footer-copy',
            'color-contrast .site-footer-note',
            'color-contrast .site-subtitle',
            'color-contrast div > .sidebar-master-title',
            'color-contrast strong',
            'target-size .sidebar-group-wrapper > .sidebar-nav-title.sidebar-group-header',
            'target-size a',
        ],
        'classic light-blue': [
            'color-contrast .site-footer-note',
            'color-contrast strong',
            'target-size .sidebar-group-wrapper > .sidebar-nav-title.sidebar-group-header',
            'target-size a',
        ],
        'classic dark phone': [
            'color-contrast .site-footer-note',
            'label-content-name-mismatch #mobile-nav-toggle',
        ],
    },
    '/systems/tierlist/index.html': {
        'default dark': [
            'color-contrast .site-footer-note',
        ],
        'default shadow': [
            'color-contrast .site-footer-note',
        ],
        'default light': [
            'color-contrast .site-footer-note',
        ],
        'default brown-paper': [
            'color-contrast .site-footer-copy',
            'color-contrast .site-footer-note',
        ],
        'default light-blue': [
            'color-contrast .site-footer-note',
        ],
        'default dark phone': [
            'color-contrast .site-footer-note',
            'label-content-name-mismatch #mobile-nav-toggle',
        ],
        'classic dark': [
            'color-contrast .site-footer-note',
            'color-contrast .site-subtitle',
            'target-size .sidebar-group-wrapper > .sidebar-nav-title.sidebar-group-header',
        ],
        'classic shadow': [
            'color-contrast .site-footer-note',
            'target-size .sidebar-group-wrapper > .sidebar-nav-title.sidebar-group-header',
        ],
        'classic light': [
            'color-contrast .site-footer-note',
            'target-size .sidebar-group-wrapper > .sidebar-nav-title.sidebar-group-header',
        ],
        'classic brown-paper': [
            'color-contrast #btn-edit-current-tab',
            'color-contrast #master-sidebar > .sidebar-master-title',
            'color-contrast .loading-msg',
            'color-contrast .site-footer-copy',
            'color-contrast .site-footer-note',
            'color-contrast .site-subtitle',
            'color-contrast .tierlist-sidebar-title',
            'target-size .sidebar-group-wrapper > .sidebar-nav-title.sidebar-group-header',
        ],
        'classic light-blue': [
            'color-contrast .site-footer-note',
            'target-size .sidebar-group-wrapper > .sidebar-nav-title.sidebar-group-header',
        ],
        'classic dark phone': [
            'color-contrast .site-footer-note',
            'label-content-name-mismatch #mobile-nav-toggle',
        ],
    },
    '/privacy-policy.html': {
        'default dark': [
            'color-contrast .site-footer-note',
        ],
        'default shadow': [
            'color-contrast .site-footer-note',
        ],
        'default light': [
            'color-contrast .site-footer-note',
        ],
        'default brown-paper': [
            'color-contrast .site-footer-copy',
            'color-contrast .site-footer-note',
        ],
        'default light-blue': [
            'color-contrast .site-footer-note',
        ],
        'default dark phone': [
            'color-contrast .site-footer-note',
            'label-content-name-mismatch #mobile-nav-toggle',
        ],
        'classic dark': [
            'color-contrast .site-footer-note',
            'color-contrast .site-subtitle',
            'color-contrast .strategy-paragraph > a',
            'color-contrast a',
            'target-size #mobile-toc-drawer > .btn-nav',
            'target-size .sidebar-group-wrapper > .sidebar-group-header.sidebar-nav-title',
            'target-size a',
        ],
        'classic shadow': [
            'color-contrast .site-footer-note',
            'color-contrast .strategy-paragraph > a',
            'color-contrast a',
            'target-size #mobile-toc-drawer > .btn-nav',
            'target-size .sidebar-group-wrapper > .sidebar-group-header.sidebar-nav-title',
            'target-size a',
        ],
        'classic light': [
            'color-contrast .site-footer-note',
            'color-contrast .strategy-paragraph > span',
            'color-contrast li > span',
            'target-size #mobile-toc-drawer > .btn-nav',
            'target-size .sidebar-group-wrapper > .sidebar-group-header.sidebar-nav-title',
            'target-size a',
        ],
        'classic brown-paper': [
            'color-contrast #mobile-toc-drawer > .sidebar-nav-title',
            'color-contrast .sidebar-master-title',
            'color-contrast .site-footer-copy',
            'color-contrast .site-footer-note',
            'color-contrast .site-subtitle',
            'color-contrast .strategy-paragraph > span',
            'color-contrast li > span',
            'target-size #mobile-toc-drawer > .btn-nav',
            'target-size .sidebar-group-wrapper > .sidebar-group-header.sidebar-nav-title',
            'target-size a',
        ],
        'classic light-blue': [
            'color-contrast .site-footer-note',
            'color-contrast .strategy-paragraph > span',
            'color-contrast li > span',
            'target-size #mobile-toc-drawer > .btn-nav',
            'target-size .sidebar-group-wrapper > .sidebar-group-header.sidebar-nav-title',
            'target-size a',
        ],
        'classic dark phone': [
            'color-contrast .site-footer-note',
            'color-contrast .strategy-paragraph > a',
            'color-contrast a',
            'label-content-name-mismatch #mobile-nav-toggle',
        ],
    },
    '/edit.html?page=crow_charmer': {
        'default dark': [
            'color-contrast #editor-subtitle',
            'color-contrast #overview-nav-overview',
            'color-contrast .editor-section-banner-text',
            'target-size .daw-tab-insert-btn',
            'target-size button',
        ],
        'default shadow': [
            'color-contrast #editor-subtitle',
            'color-contrast #overview-nav-overview',
            'color-contrast .editor-section-banner-text',
            'target-size .daw-tab-insert-btn',
            'target-size button',
        ],
        'default light': [
            'color-contrast .profile-pager-prev > .profile-pager-who > .profile-pager-name',
            'target-size .daw-tab-insert-btn',
            'target-size button',
        ],
        'default brown-paper': [
            'color-contrast .profile-pager-prev > .profile-pager-who > .profile-pager-name',
            'target-size .daw-tab-insert-btn',
            'target-size button',
        ],
        'default light-blue': [
            'color-contrast .profile-pager-prev > .profile-pager-who > .profile-pager-name',
            'target-size .daw-tab-insert-btn',
            'target-size button',
        ],
        'default dark phone': [
            'color-contrast #editor-subtitle',
            'color-contrast #overview-nav-overview',
            'color-contrast .editor-section-banner-text',
        ],
        'classic dark': [
            'color-contrast #btn-clear-all',
            'color-contrast #btn-house-style',
            'color-contrast #btn-style-manual',
            'color-contrast #btn-toggle-diff',
            'target-size .btn-collapse',
            'target-size .btn-insert-below',
            'target-size .btn-up',
            'target-size .daw-tab-insert-btn',
            'target-size button',
        ],
        'classic shadow': [
            'target-size .btn-collapse',
            'target-size .btn-insert-below',
            'target-size .btn-up',
            'target-size .daw-tab-insert-btn',
            'target-size button',
        ],
        'classic light': [
            'color-contrast .profile-pager-prev > .profile-pager-who > .profile-pager-name',
            'target-size .btn-collapse',
            'target-size .btn-insert-below',
            'target-size .btn-up',
            'target-size .daw-tab-insert-btn',
            'target-size button',
        ],
        'classic brown-paper': [
            'color-contrast #btn-create-folder',
            'color-contrast #btn-editor-config',
            'color-contrast #btn-find-replace',
            'color-contrast #btn-toggle-add-menu',
            'color-contrast #edit-nav-combos > .btn-manga-content > .btn-manga-text',
            'color-contrast #edit-nav-counterplay > .btn-manga-content > .btn-manga-text',
            'color-contrast #edit-nav-gallery > .btn-manga-content > .btn-manga-text',
            'color-contrast #edit-nav-m1s > .btn-manga-content > .btn-manga-text',
            'color-contrast #edit-nav-matchups > .btn-manga-content > .btn-manga-text',
            'color-contrast #edit-nav-skills > .btn-manga-content > .btn-manga-text',
            'color-contrast #edit-nav-specials > .btn-manga-content > .btn-manga-text',
            'color-contrast #edit-nav-starterGuide > .btn-manga-content > .btn-manga-text',
            'color-contrast #edit-nav-techs > .btn-manga-content > .btn-manga-text',
            'color-contrast #edit-nav-ultimateAtk > .btn-manga-content > .btn-manga-text',
            'color-contrast #overview-nav-playstyle',
            'color-contrast #overview-nav-profile',
            'color-contrast #overview-nav-strategy',
            'color-contrast #submit-payload-btn',
            'color-contrast .character-mode-chip',
            'color-contrast .daw-reorder-label',
            'color-contrast .editor-hub-link',
            'color-contrast .profile-pager-next > .profile-pager-dir',
            'color-contrast .profile-pager-prev > .profile-pager-dir',
            'color-contrast .profile-pager-prev > .profile-pager-who > .profile-pager-name',
            'color-contrast button',
            'target-size .btn-collapse',
            'target-size .btn-insert-below',
            'target-size .btn-up',
            'target-size .daw-tab-insert-btn',
            'target-size button',
        ],
        'classic light-blue': [
            'color-contrast .profile-pager-prev > .profile-pager-who > .profile-pager-name',
            'target-size .btn-collapse',
            'target-size .btn-insert-below',
            'target-size .btn-up',
            'target-size .daw-tab-insert-btn',
            'target-size button',
        ],
        'classic dark phone': [
            'color-contrast #btn-clear-all',
            'color-contrast #btn-house-style',
            'color-contrast #btn-style-manual',
            'color-contrast #btn-toggle-diff',
        ],
    },
};

// Listed findings that hang on how fonts render, so they may be gone, by page.
const MAY_BE_GONE = {
    // The ToC's collapse button measures 22.9px on Windows and passes on CI's Linux runner.
    '/characters/Crow_charmer/index.html': ['target-size li > .toc-group-row > .toc-toggle-btn'],
};

async function freeze(page) {
    const unfrozen = [];
    await page.route(/\.supabase\.co\//, route => {
        const request = route.request();
        if (/\/storage\/v1\//.test(request.url())) return route.abort();
        // .single() and .maybeSingle() ask for one object; anything else, a list.
        const one = /vnd\.pgrst\.object/.test(request.headers()['accept'] || '');
        // Three visible posts, so the jump-to-discussion button shows its count.
        if (/\/rest\/v1\/page_discussions/.test(request.url()) && /count=exact/.test(request.headers()['prefer'] || '')) {
            return route.fulfill({
                status: 200, contentType: 'application/json', body: '[]',
                headers: { 'content-range': '*/3', 'access-control-expose-headers': 'content-range' },
            });
        }
        if (/\/rest\/v1\/page_data/.test(request.url()) && request.url().includes('page_id=eq.crow_charmer')) {
            return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(one ? CROW : [CROW]) });
        }
        return route.fulfill({ status: 200, contentType: 'application/json', body: one ? 'null' : '[]' });
    });
    await page.route(/^http:\/\/localhost:\d+\/[^?#]*\.json(?:[?#]|$)/, route => {
        const file = new URL(route.request().url()).pathname.slice(1);
        if (!(file in SITE.data)) {
            unfrozen.push(file);
            return route.abort();
        }
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(SITE.data[file]) });
    });
    await page.route('**/js/utility/site_lookups.js*', async route => {
        const response = await route.fetch();
        const body = (await response.text()).replace(
            /(\/\/ --- GENERATED REGION: CHARACTER_COLORS[^\n]*\n)[\s\S]*?(\n\/\/ --- END GENERATED REGION)/,
            (_, open, close) => `${open}${SITE.characterColorsRegion}${close}`);
        return route.fulfill({ response, body });
    });
    return unfrozen;
}

// The contrast findings on stroked text whose fill reads at the ratio axe asked
// for, by index. Colours are read through a canvas, which resolves any CSS colour
// syntax to sRGB the way it is drawn.
function strokedButReadable(page, nodes) {
    return page.evaluate(nodes => {
        const canvas = Object.assign(document.createElement('canvas'), { width: 1, height: 1 });
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        const lum = colour => {
            ctx.clearRect(0, 0, 1, 1);
            ctx.fillStyle = colour;
            ctx.fillRect(0, 0, 1, 1);
            const [r, g, b] = [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3).map(v => {
                v /= 255;
                return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
            });
            return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        };
        return nodes.flatMap(({ target, bg, need }, i) => {
            const el = target.length === 1 && document.querySelector(target[0]);
            if (!el || !bg || !need) return [];
            const cs = getComputedStyle(el);
            if (!(parseFloat(cs.webkitTextStrokeWidth) > 0)) return [];
            const [x, y] = [lum(cs.webkitTextFillColor), lum(bg)].sort((p, q) => q - p);
            return (x + 0.05) / (y + 0.05) >= parseFloat(need) ? [i] : [];
        });
    }, nodes);
}

// One entry per kind of element: a selector without its :nth-child() or
// attribute parts, so one more row of the same kind is the same finding.
const key = (rule, target) => `${rule} ${target.join(' ').replace(/:nth-child\(\d+\)/g, '').replace(/\[[^\]]*\]/g, '')}`;

for (const { url, ready } of PAGES) {
    for (const state of STATES) {
        const name = stateName(state);
        test(`axe finds nothing new on ${url} (${name})`, async ({ page }) => {
            if (state.phone) await page.setViewportSize(PHONE);
            await page.addInitScript(s => localStorage.setItem('dsl_site_settings', s),
                JSON.stringify({ look: state.look, theme: state.theme }));
            const unfrozen = await freeze(page);
            await page.goto(url, { waitUntil: 'networkidle' });
            for (const selector of ready) await expect(page.locator(selector).first()).toBeAttached();
            await page.evaluate(() => document.fonts.ready);

            const { violations } = await new AxeBuilder({ page }).withTags(TAGS).exclude('.sc-auto').analyze();
            const nodes = violations.flatMap(v => v.nodes.map(n => ({ rule: v.id, target: n.target, data: (n.any[0] && n.any[0].data) || {} })));
            const contrast = nodes.filter(n => n.rule === 'color-contrast');
            const readable = new Set((await strokedButReadable(page, contrast.map(n => ({
                target: n.target, bg: n.data.bgColor, need: n.data.expectedContrastRatio,
            })))).map(i => contrast[i]));
            const found = [...new Set(nodes.filter(n => !readable.has(n)).map(n => key(n.rule, n.target)))].sort();

            expect(unfrozen, 'a page read a data file the fixture does not freeze').toEqual([]);
            const listed = [...((BASELINE[url] || {})[name] || [])].sort();
            const mayBeGone = MAY_BE_GONE[url] || [];
            expect({ new: found.filter(f => !listed.includes(f)), gone: listed.filter(f => !found.includes(f) && !mayBeGone.includes(f)) })
                .toEqual({ new: [], gone: [] });
        });
    }
}
