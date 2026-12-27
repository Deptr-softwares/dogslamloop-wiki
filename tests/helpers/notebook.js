// For the notebook editor's specs: a tab as the notebook drew it, without what the
// notebook adds, beside the reader's own drawing of the same data into the same
// place. Media is left out: a clip's source and still arrive on the page's own
// schedule. So is what the page's later passes add: links on character names and
// their icons' names, once the roster is in, a Section Box's tab roles, and the
// headings' anchors, which the contents list names.
// `tab` 'strategy' is the Overview's General Strategy alone.
function readerAndMine(page, tab) {
    return page.evaluate((tab) => {
        const box = document.getElementById(tab === 'strategy' ? 'overview-strategy-subnode' : `tab-${tab}`);
        const tidy = (root) => {
            root.querySelectorAll('.nb-add-row, .nb-add-tile, .nb-folder, .nb-fold, .nb-head-blank').forEach(el => el.remove());
            root.querySelectorAll('.nb-cell, a.sc-char-link').forEach(c => c.replaceWith(...c.childNodes));
            root.querySelectorAll('.sc-linked').forEach(el => el.classList.remove('sc-linked'));
            root.querySelectorAll('.text-icon-character').forEach(el => ['alt', 'data-tip'].forEach(a => el.removeAttribute(a)));
            root.querySelectorAll('.sbox-tab').forEach(el => ['role', 'aria-selected', 'tabindex', 'aria-controls'].forEach(a => el.removeAttribute(a)));
            root.querySelectorAll('[id^="sec-"]').forEach(el => el.removeAttribute('id'));
            // And a heading's measured width, set once it is laid out (site_utils.js).
            root.querySelectorAll('[style*="--title-words"]').forEach(el => {
                el.style.removeProperty('--title-words');
                if (!el.getAttribute('style')) el.removeAttribute('style');
            });
            // A custom tab's credits join the Overview's, which this leaves out.
            if (tab === 'overview') root.querySelectorAll('.aggregated-contributors-footer').forEach(el => el.remove());
            root.querySelectorAll('*').forEach(el => {
                // A heading and a table's row are cells, which a reader's page never tabs to.
                const cell = el.classList.contains('nb-head') || el.hasAttribute('data-nb-rows');
                Array.from(el.attributes).forEach(a => {
                    if (a.name.startsWith('data-nb-') || (a.name === 'tabindex' && cell)) el.removeAttribute(a.name);
                });
                el.classList.remove('nb-head', 'nb-section', 'nb-shut', 'nb-folded');
                if (el.getAttribute('class') === '') el.removeAttribute('class');
            });
            root.querySelectorAll('.wiki-media').forEach(el => el.replaceWith(document.createElement('i')));
            return root.innerHTML.replace(/\s+/g, ' ');
        };
        const d = window.currentEditorDescData;
        const mine = tab === 'overview'
            ? Array.from(box.querySelectorAll(':scope > [id^="overview-extra-"]')).map(el => tidy(el.cloneNode(true))).join('|')
            : tidy(box.cloneNode(true));
        // As a reader's page draws: the current editor's marks off. The notebook's own
        // drawing goes back afterwards, for the rest of the test.
        const kept = Array.from(box.childNodes);
        const prior = window.previewBlockAnchor;
        delete window.previewBlockAnchor;
        if (tab === 'overview') {
            box.querySelectorAll(':scope > [id^="overview-extra-"]').forEach(el => el.remove());
            window.drawOverviewExtras(box, d.extras);
        } else if (tab === 'strategy') window.populateTextSection('overview-strategy-subnode', 'General Strategy', d.strategy, '');
        else if (tab === 'matchups') window.drawMatchupsTab(d);
        else if (tab === 'gallery') window.renderCharacterGalleryTab(d);
        else if (window.getDocumentSections(tab)) window.renderDocumentTab(tab, d);
        else window.drawKeyedTab(window.getKeyedSectionByTab(tab), d);
        window.applyInternalStyling();
        if (prior) window.previewBlockAnchor = prior;
        const reader = tab === 'overview'
            ? Array.from(box.querySelectorAll(':scope > [id^="overview-extra-"]')).map(el => tidy(el.cloneNode(true))).join('|')
            : tidy(box.cloneNode(true));
        box.replaceChildren(...kept);
        return { mine, reader };
    }, tab);
}

// A phone's monospace face (SF Mono, Droid Sans Mono) is 0.6em a letter, as Linux's
// is; Windows' Consolas is 0.55em, so a bar that fits on Windows can wrap on a
// phone. Courier New is 0.6em on Windows, and Linux draws it as Liberation Mono,
// which has the same widths.
function phoneMonospace(page) {
    return page.addStyleTag({ content: ':root { --face-mono: "Courier New", monospace; }' });
}

// The tab buttons and a character's state chips above the page, as a reader's page
// has them, picked by their words.
const tabButtons = (page) => page.locator('#nb-tab-nav [data-nb-show-tab]');
const shownTabButton = (page) => page.locator('#nb-tab-nav [data-nb-show-tab][aria-selected="true"]');
const stateChips = (page) => page.locator('#nb-state-bar [data-nb-state]');
const shownStateChip = (page) => page.locator('#nb-state-bar [data-nb-state][aria-selected="true"]');
const pickTab = (page, label) => tabButtons(page).getByText(label, { exact: true }).click();
const pickState = (page, label) => stateChips(page).getByText(label, { exact: true }).click();

module.exports = { readerAndMine, phoneMonospace, tabButtons, shownTabButton, stateChips, shownStateChip, pickTab, pickState };
