/**
 * Writing checks: character names written the anime's way, and broken format
 * tags. A yellow line under the field while typing, with FIX for a name, and at
 * Submit a list of what is left in the text the submission adds or changes,
 * which can still be sent. That list also names entries that share one name, of
 * which approval would keep one.
 * @since v1.1, changed v1.4
 * @touches walkEditorStrings and buildFindPattern (editor-find-replace.js),
 *   CHARACTER_ALIASES (site_lookups.js), formatTag (character_tabs.js),
 *   pageIconsOf, the icon grammar and noautoRegionPattern (format_tags.js), getKeyedSections
 *   (character_tabs.js)
 * @watch exact case and whole words, nothing inside [noauto], and the same text
 *   Find and Replace walks, so the two agree on what a page says. An IIFE: one
 *   global scope.
 * @see docs/editor.md
 */
(function () {
    'use strict';

    // The JJK names, both orders where site_lookups.js has them. Each resolves to its
    // character through CHARACTER_ALIASES, which also holds the nicknames left out.
    const JJK_NAMES = [
        'Gojo', 'Gojo Satoru', 'Satoru Gojo',
        'Itadori Yuji', 'Yuji Itadori', 'Yuji',
        'Kinji Hakari', 'Hakari Kinji', 'Hakari',
        'Fushiguro Megumi', 'Megumi Fushiguro', 'Megumi',
        'Mahito', 'Choso',
        'Aoi Todo', 'Todo Aoi', 'Todo',
        'Hiromi Higuruma', 'Higuruma Hiromi', 'Higuruma', 'Higgy',
        'Yuta Okkotsu', 'Okkotsu Yuta', 'Yuta',
        'Ultimate Mechamaru', 'Mechamaru', 'Kokichi Muta', 'Muta Kokichi', 'Kokichi',
        'Zenin Naoya', 'Naoya Zenin', 'Naoya',
        'Kento Nanami', 'Nanami Kento', 'Nanami',
        'Hanami',
        'Ryu Ishigori', 'Ishigori Ryu', 'Ryu',
        'Reggie Star', 'Reggie',
        'Ko Guy',
        'Yuki Tsukumo', 'Tsukumo Yuki', 'Yuki',
        'Charles Bernard', 'Charles',
        'Haruta Shigemo', 'Shigemo Haruta', 'Haruta',
        'Mei Mei',
        'Kurourushi', 'Kuro',
    ];
    window.JJK_NAMES = JJK_NAMES;

    let names = null;

    function nameLookup() {
        if (names) return names;
        const aliases = window.CHARACTER_ALIASES;
        if (!aliases) return { character: new Map(), pattern: null };
        const character = new Map();
        Object.entries(aliases).forEach(([canonical, list]) => (list || []).forEach(a => character.set(a, canonical)));
        // Longest first, so "Yuji Itadori" is one name, not "Yuji" and a word.
        const known = JJK_NAMES.filter(n => character.has(n)).sort((a, b) => b.length - a.length);
        names = {
            character,
            // Find and Replace's whole-word edge: not next to a letter, digit, _ or -.
            pattern: known.length ? new RegExp(`(?<![\\w-])(?:${known.map(window.escapeRegExp).join('|')})(?![\\w-])`, 'g') : null,
        };
        return names;
    }

    // [noauto] regions and every [tag] blanked to spaces of the same length, so an
    // index here is an index in the field.
    const ANY_TAG = /\[[^\]\n]*\]/g;
    const blank = (m) => ' '.repeat(m.length);

    function nameMatches(text) {
        const { character, pattern } = nameLookup();
        if (!pattern) return [];
        const prose = text.replace(window.noautoRegionPattern(), blank).replace(ANY_TAG, blank);
        const out = [];
        pattern.lastIndex = 0;
        let m;
        while ((m = pattern.exec(prose)) !== null) {
            out.push({ index: m.index, name: m[0], character: character.get(m[0]) });
        }
        return out;
    }

    // Any bracketed word, checked against FORMAT_TAGS (character_tabs.js) in any case.
    // One that is no tag and has no "=" is left alone: "[M1]" is how a keybind is
    // written.
    const TAG = /\[(\/?)([a-z][a-z0-9]*)(=[^\]\n]*)?\]/gi;

    // A mini icon, by the renderer's own grammar (TEXT_ICON_SOURCE, format_tags.js). One with
    // no group has to be on the page's own list.
    function isIconTag(tag) {
        const [whole, group, name] = new RegExp(`^${TEXT_ICON_SOURCE}$`, 'i').exec(tag) || [];
        return !!whole && (!!group || window.pageIconsOf(window.shownPageField('pageIcons')).has(name.toLowerCase()));
    }

    function tagProblems(text) {
        const problems = [];
        const open = []; // [{ name, shown }]
        TAG.lastIndex = 0;
        let m;
        while ((m = TAG.exec(text)) !== null) {
            const [, slash, written, value] = m;
            const name = written.toLowerCase();
            const tag = window.formatTag(name);
            // A tag that stands alone (the mini icon, by its own grammar) opens nothing.
            if (!slash && tag && tag.alone && isIconTag(m[0])) continue;
            const known = !!tag && !tag.alone;

            if (slash) {
                if (!known || value) { problems.push(`[/${written}] is not a format tag.`); continue; }
                const at = open.map(o => o.name).lastIndexOf(name);
                if (at < 0) { problems.push(`[/${written}] has no [${written}] before it.`); continue; }
                if (at < open.length - 1) {
                    const inner = open[open.length - 1].shown;
                    problems.push(`${inner} is still open at [/${written}]. Close ${inner} first.`);
                }
                open.splice(at, 1);
                continue;
            }

            if (!known) {
                if (value) problems.push(tag ? `${m[0]} is not an icon of the site or of this page.` : `[${written}] is not a format tag.`);
                continue;
            }
            // A tag missing its value, or with one it does not take, prints as typed, so it
            // opens nothing.
            const opens = tag.value === 'all'
                ? (!value || value.toLowerCase() === '=all')
                : (tag.value === 'required' ? !!value && value.length > 1 : !value);
            if (opens) open.push({ name, shown: `[${written}]` });
        }
        open.forEach(o => problems.push(`${o.shown} is never closed.`));
        return problems;
    }

    // Everything wrong with one text: each name once, with its FIX, then each tag.
    function writingIssues(text) {
        const value = String(text === null || text === undefined ? '' : text);
        const issues = [];
        const seen = new Set();
        nameMatches(value).forEach(m => {
            if (seen.has(m.name)) return;
            seen.add(m.name);
            issues.push({ fix: m.name, text: `"${m.name}" is ${m.character} in game.` });
        });
        tagProblems(value).forEach(text => issues.push({ text }));
        return issues;
    }
    window.writingIssues = writingIssues;

    // Fields in the Workspace and the Combo Row window, and in the notebook editor
    // whatever is open (a Block, a heading, a form, a move, a table row's fields) and
    // the row under its bar, less those that hold no page text: a key Find and Replace
    // skips, and the editor's own controls.
    const FIELD_SCOPE = '#interactive-builder, #combo-row-modal, .nb-open, .nb-row-fields, .nb-bar-panel';
    const NOT_TEXT = '.cp-hex, [data-nstyle-label], .format-jump-search, .block-folder-name-input, #profile-image-input, .nb-profile-panel input, #new-move-id';

    function isCheckedField(el) {
        if (!el || !el.matches || !el.matches('textarea, input[type="text"]')) return false;
        if (!el.closest(FIELD_SCOPE) || el.matches(NOT_TEXT)) return false;
        const key = el.getAttribute('data-field') || el.getAttribute('data-card-field') || el.getAttribute('data-combo-field');
        return !(key && typeof window.isEditorSkipField === 'function' && window.isEditorSkipField(key));
    }

    const boxOf = new WeakMap(); // field -> its line
    const fieldOf = new WeakMap(); // line -> its field

    // A table cell's line goes under the table's buttons, so typing never moves them,
    // a line of the new editor's profile card under its row, after its "-", and an
    // open move's name or metadata under its title or its metadata line.
    function anchorFor(field) {
        const row = field.closest('.nb-open .profile-stat-row, .nb-profile-line, .nb-open .skill-title, .nb-open .skill-subtitle');
        if (row) return row;
        const table = field.closest('.block-table-wrapper');
        if (!table) return field;
        const actions = table.nextElementSibling;
        return actions && actions.matches('.block-table-actions-row') ? actions : table;
    }

    function showIssues(field) {
        const issues = writingIssues(field.value);
        let box = boxOf.get(field);
        if (box && !box.isConnected) box = null;
        if (!issues.length) {
            if (box) box.remove();
            boxOf.delete(field);
            return;
        }
        if (!box) {
            box = document.createElement('div');
            box.className = 'writing-checks';
            box.setAttribute('data-writing-checks', '');
            anchorFor(field).insertAdjacentElement('afterend', box);
            boxOf.set(field, box);
            fieldOf.set(box, field);
        }
        box.innerHTML = issues.map(i => `
            <div class="writing-check"><span>${window.escapeHtml(i.text)}</span>${i.fix
                ? `<button type="button" class="btn-sys btn-sys-yellow writing-check-fix" data-writing-fix="${window.escapeHtml(i.fix)}">FIX</button>`
                : ''}</div>`).join('');
    }

    // Every occurrence, through the field's own input handler, so each surface stores
    // it as typing. The caret stays where it was.
    function fixName(field, name) {
        const value = field.value;
        const matches = nameMatches(value).filter(m => m.name === name);
        if (!matches.length) return;
        const caret = field.selectionStart === null ? value.length : field.selectionStart;
        let out = '';
        let from = 0;
        let shift = 0;
        matches.forEach(m => {
            out += value.slice(from, m.index) + m.character;
            from = m.index + m.name.length;
            if (m.index < caret) shift += m.character.length - m.name.length;
        });
        field.value = out + value.slice(from);
        field.focus();
        field.setSelectionRange(caret + shift, caret + shift);
        field.dispatchEvent(new Event('input', { bubbles: true }));
    }

    // Capture: some of the editor's handlers stop the event first.
    document.addEventListener('input', (e) => {
        if (isCheckedField(e.target)) showIssues(e.target);
    }, true);

    // FIX keeps the focus, and the toolbar's remembered selection, in the field.
    document.addEventListener('mousedown', (e) => {
        if (e.target.closest && e.target.closest('[data-writing-fix]')) e.preventDefault();
    });
    document.addEventListener('click', (e) => {
        const btn = e.target.closest && e.target.closest('[data-writing-fix]');
        if (!btn) return;
        const field = fieldOf.get(btn.closest('[data-writing-checks]'));
        if (field && field.isConnected) fixName(field, btn.getAttribute('data-writing-fix'));
    });

    // Entries of one list are sent each under its name, so of two with one name, or
    // with none, approval keeps the last. In every state's lists.
    function sharedNames(page) {
        return [page, ...Object.values(page.modeData || {})].flatMap(desc => window.getKeyedSections().flatMap(section => {
            const all = ((desc && desc[section.field]) || []).map(entry => String((entry && entry[section.keyField]) || ''));
            return [...new Set(all.filter((name, i) => all.indexOf(name) !== i))].map(name => ({
                where: section.label,
                text: `${all.filter(n => n === name).length} entries ${name ? `are named "${name}"` : 'have no name'}, and only one would be kept. Give each its own.`,
            }));
        }));
    }

    // At Submit, only text this submission adds or changes: a string already on the
    // page as loaded is somebody else's, or moved, not written.
    function changedIssues() {
        const root = window.editorMasterDescData || window.currentEditorDescData;
        if (!root || typeof window.walkEditorStrings !== 'function') return [];
        const before = window.originalCloudMasterDesc || window.originalCloudDescData;
        const old = new Set();
        if (before) window.walkEditorStrings(before, [], (value) => old.add(value));
        const found = [];
        window.walkEditorStrings(root, [], (value, path) => {
            if (old.has(value)) return;
            writingIssues(value).forEach(i => found.push({ where: window.describeEditorPath(root, path), text: i.text }));
        });
        const known = new Set(before ? sharedNames(before).map(s => s.where + s.text) : []);
        return found.concat(sharedNames(root).filter(s => !known.has(s.where + s.text)));
    }

    /**
     * True to carry on and send, false to go back. True at once when there is
     * nothing to show.
     */
    window.confirmWritingChecks = function () {
        const found = changedIssues();
        if (!found.length) return Promise.resolve(true);

        const overlay = document.createElement('dialog');
        overlay.className = 'site-dialog dialog-md tone-yellow writing-checks-modal';
        overlay.setAttribute('aria-labelledby', 'writing-checks-title');
        overlay.innerHTML = `
                <div class="dialog-header"><h3 id="writing-checks-title">CHECK BEFORE SENDING</h3></div>
                <div class="dialog-body">
                    <p class="modal-prompt-text">${found.length === 1 ? '1 thing' : `${found.length} things`} to check before sending:</p>
                    <ul class="writing-checks-list">${found.map(f => `
                        <li><span class="writing-checks-where">${window.escapeHtml(f.where)}:</span> ${window.escapeHtml(f.text)}</li>`).join('')}
                    </ul>
                </div>
                <div class="dialog-footer">
                    <button type="button" class="btn-sys btn-sys-regular" data-writing-back>GO BACK</button>
                    <button type="button" class="btn-sys btn-sys-yellow" data-writing-send>SEND ANYWAY</button>
                </div>`;
        document.body.appendChild(overlay);

        // Escape and a click outside are GO BACK: nothing is sent without SEND ANYWAY.
        const back = overlay.querySelector('[data-writing-back]');
        return window.runDialog(overlay, {
            buttons: [[back, false], [overlay.querySelector('[data-writing-send]'), true]],
            cancel: false, backdrop: true, focus: back,
            onClose: () => overlay.remove(),
        });
    };
})();
