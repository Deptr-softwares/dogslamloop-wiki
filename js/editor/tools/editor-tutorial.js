/**
 * The editor's guided tour and the Manual of Style. The tour spotlights each
 * part of the editor in turn and reads out what it does: once per browser, from
 * GOT IT on the editor's notice, and from the MoS modal's REWATCH TUTORIAL.
 * @since v0.19
 * @touches page_data for writing_guide (both read it, one fetch),
 *   localStorage dsl_editor_tutorial_seen, the tour in site_tour.js (tourSteps,
 *   startTour, pauseTour, resumeTour), stripStyleShortcodes (character_tabs.js)
 * @watch no word of the script is in this file: the steps come from the Writing
 *   Guide's "How to use the editor?" section, one per h3 heading, in the guide's
 *   order, so a heading added there is a step here. Images are skipped. A step
 *   whose target is missing on this page type is drawn centred. The notebook editor
 *   reads its own section, "How to use the new editor?", with spotlights of its own
 * @see docs/editor.md
 */

(function () {
    'use strict';

    const SEEN_KEY = 'dsl_editor_tutorial_seen';

    // The notices' address too; a copy beats a cross-file dependency for one string.
    const GUIDE_URL = 'https://dogslamloop.com/systems/writing_guide/index.html';

    // Heading text (tags stripped, lowercased) -> what to spotlight. Keyed on the
    // guide's wording, so reordering the guide cannot re-point a spotlight.
    const SPOTLIGHTS = {
        'workspace header': '#editor-header',
        'workspace navigation': '#editor-tab-nav',
        'workspace': '#interactive-builder',
        'workspace footer': '.add-block-toolbar',
        'preview panel': '.live-preview-pane',
    };
    // The notebook editor (js/editor/notebook/) has a section of the guide and parts
    // of its own.
    const NOTEBOOK_SPOTLIGHTS = {
        'editor bar': '.nb-bar',
        'tabs and states': '#nb-page-nav',
        'cells': '.nb-cell[data-nb-section]',
        'undo and redo': '.nb-bar #btn-undo',
        'tools': '#nb-tool-menu + .manga-select-wrapper',
    };
    // Which editor the page opens, which GOT IT can ask before it has.
    const notebookOn = () => !!window.editorConfig && window.editorConfig.newEditor();

    let steps = [];

    function hasSeen() {
        try { return window.localStorage.getItem(SEEN_KEY) === '1'; }
        catch (e) { return false; }
    }
    function markSeen() {
        try { window.localStorage.setItem(SEEN_KEY, '1'); }
        catch (e) { /* shows once more, which is harmless */ }
    }

    // Tags are styled after this is in the page: escaped text in, styled markup out.
    // A tour about writing must never show a raw [b].
    const stripCodes = (v) => window.stripStyleShortcodes(v).trim();

    const blockText = (b) => (Array.isArray(b.content) ? b.content.join(' ') : String(b.content || ''));

    /** The guide's section, cut into steps at its own h3 headings. */
    const buildSteps = (section, spotlights = SPOTLIGHTS) => window.tourSteps(section.blocks, spotlights);

    // One fetch for the tour and the MoS, kept for the page's life.
    let guideTabs = null;

    async function loadGuideSection(pattern) {
        if (!guideTabs) {
            if (!window.supabaseClient) throw new Error('not connected');
            const { data, error } = await window.supabaseClient
                .from('page_data').select('desc_data').eq('page_id', 'writing_guide').maybeSingle();
            if (error) throw error;

            const tabs = ((data || {}).desc_data || {}).tabs || [];
            if (!tabs.length) throw new Error('the Writing Guide has no tabs');
            guideTabs = tabs;
        }

        // Any tab: the guide is reorganised through the site, so a section is found by
        // its title wherever it is.
        for (const tab of guideTabs) {
            const section = ((tab && tab.sections) || []).find(s => s && pattern.test(s.sectionTitle || ''));
            if (section) return section;
        }
        const missing = new Error('the Writing Guide is missing that section');
        missing.missing = true;
        throw missing;
    }

    // Kept for the page's life: switching editors reloads the page.
    async function loadSteps() {
        if (steps.length) return steps;

        const section = notebookOn()
            ? await loadGuideSection(/how to use the new editor/i)
            : await loadGuideSection(/how to use the editor/i);
        steps = buildSteps(section, notebookOn() ? NOTEBOOK_SPOTLIGHTS : SPOTLIGHTS);
        if (!steps.length) throw new Error('the editor section is empty');
        return steps;
    }

    /**
     * Opens the tour; `force` replays it for someone who has seen it (REWATCH).
     * Resolves true when it opened.
     */
    window.startEditorTutorial = async function (opts = {}) {
        if (window.tourOpen()) return false;
        if (!opts.force && hasSeen()) return false;

        try {
            await loadSteps();
        } catch (e) {
            // Silent unless asked for: on a first visit an error box in front of the editor
            // is worse than no tour, and REWATCH is owed an answer.
            if (opts.force && notebookOn() && e.missing) {
                window.editorAlert('The new editor\'s tour is not written yet. It will come from the Writing Guide\'s "How to use the new editor?" section.');
            } else if (opts.force && typeof window.editorAlert === 'function') {
                window.editorAlert('The tutorial could not be loaded - ' + e.message);
            } else {
                console.warn('Editor tutorial unavailable:', e);
            }
            return false;
        }

        markSeen();
        return window.startTour(steps, { id: 'editor-tutorial', label: 'Editor tutorial' });
    };

    /** The MoS modal's REWATCH TUTORIAL. */
    window.replayEditorTutorial = function () {
        return window.startEditorTutorial({ force: true });
    };

    /**
     * Steps out of the way for a modal and back afterwards: the tour's box sits where
     * a notice's GOT IT lands. True if it paused something, so the caller owes a
     * resume.
     */
    window.pauseEditorTutorial = () => window.pauseTour();
    window.resumeEditorTutorial = () => window.resumeTour();


    // The Manual of Style: a red MoS button opens the Writing Guide's "Universal
    // Rules > Basics" without leaving the editor, with the language standard and the
    // way back into the tour. The rules come from the guide, so a contributor and a
    // reviewer read the same words. The language standard is the one thing written
    // here, since the guide states none.
    const LANGUAGE_STANDARD = [
        'This wiki is written in <strong>American English</strong>, following '
        + "Wikipedia's Manual of Style for capitalization, headings and numbers.",
        'Game terms keep the spelling and casing they have <strong>in-game</strong> '
        + '("Domain Expansion" &gt; "domain expansion")',
    ];

    /** The guide's "Basics" list, as an array of raw item strings. */
    function readBasics(section) {
        const blocks = (section && section.blocks) || [];
        let inBasics = false;
        const items = [];

        for (const block of blocks) {
            if (!block || typeof block !== 'object') continue;
            if (block.type === 'heading') {
                // From the guide's own heading to the next one: the Basics only.
                inBasics = /^basics$/i.test(stripCodes(blockText(block)));
                continue;
            }
            if (!inBasics) continue;
            if (block.type === 'list') items.push(...(block.items || []).filter(i => String(i || '').trim()));
        }
        return items;
    }

    async function loadBasics() {
        const section = await loadGuideSection(/universal rules/i);
        const items = readBasics(section);
        if (!items.length) throw new Error('the Writing Guide has no Basics list yet');
        return items;
    }

    window.openStyleManual = async function () {
        if (document.getElementById('editor-mos-modal')) return false;

        let items;
        try {
            items = await loadBasics();
        } catch (e) {
            if (typeof window.editorAlert === 'function') {
                window.editorAlert('The Manual of Style could not be loaded - ' + e.message);
            }
            return false;
        }

        const box = document.createElement('dialog');
        box.className = 'site-dialog dialog-lg';
        box.id = 'editor-mos-modal';
        box.setAttribute('aria-labelledby', 'editor-mos-title');

        // Escaped, then styled: "[s]Yuji[/s], Vessel" is the rule showing itself.
        box.innerHTML = `
                <div class="dialog-header"><h3 id="editor-mos-title">MANUAL OF STYLE</h3></div>
                <div class="dialog-body mos-body">
                    <h4 class="mos-heading">The language</h4>
                    ${LANGUAGE_STANDARD.map(p => `<p class="strategy-paragraph">${p}</p>`).join('')}

                    <h4 class="mos-heading">The basics</h4>
                    <ul class="wiki-block-list">${items.map(i => `<li>${window.escapeHtml(i)}</li>`).join('')}</ul>

                    <p class="mos-footnote">
                        These come from the
                        <a href="${GUIDE_URL}" target="_blank" rel="noopener">Writing Guide</a>,
                        which is the full version and the one edits are judged against.
                    </p>
                </div>
                <div class="dialog-footer">
                    <button type="button" class="btn-sys btn-sys-regular" data-mos="rewatch">REWATCH TUTORIAL</button>
                    <button type="button" class="btn-sys btn-sys-green" data-mos="ok">OK</button>
                </div>`;

        document.body.appendChild(box);
        if (typeof window.applyInternalStyling === 'function') window.applyInternalStyling();

        box.addEventListener('close', () => box.remove());
        box.addEventListener('click', (e) => {
            const action = e.target.closest('[data-mos]');
            if (!action) return;
            // Closed first, or the tour would spotlight something this box covers.
            box.close();
            if (action.getAttribute('data-mos') === 'rewatch') window.replayEditorTutorial();
        });
        // Only reading in it: a click outside closes it.
        window.openDialog(box, { light: true });

        const ok = box.querySelector('[data-mos="ok"]');
        if (ok && typeof ok.focus === 'function') ok.focus();
        return true;
    };

    // For tests: the parsing is the real logic, and checking it through the database
    // would test Supabase.
    window.__editorTutorial = { buildSteps, readBasics, SPOTLIGHTS, LANGUAGE_STANDARD };
})();
