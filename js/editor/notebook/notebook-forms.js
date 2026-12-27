/**
 * The notebook editor's forms: a character's profile card and Playstyle, and a tool
 * page's tool, each the reader's own drawing marked as a cell. Clicking one puts its
 * form in its place (the card with fields over its text, notebook-profile.js; today's
 * initPlaystyleEditor in its 'cell' mode; the Tool Setup fields), and Done draws it
 * again from the data. A part of the notebook (notebook.js), which loads first and
 * calls these. Also the profile card's fold on a phone.
 * @since v1.3
 * @touches window.currentEditorDescData.profile, .playstyle and .tool (written by the
 *   forms), initProfileCard (notebook-profile.js), initPlaystyleEditor (editor-tabs.js),
 *   drawToolSetupFields (editor-tool.js), playstyleBox (page_render.js), profileCard and
 *   fillProfilePager (profile_card.js), drawToolMount (tool_page.js),
 *   window.notebookParts
 * @watch the forms fill in blanks when they open (`stats`, `likes`, `dislikes`), so
 *   a form closed with nothing changed puts the data back as it was, and a page with
 *   no profile or Playstyle keeps none. A state with no profile card of its own shows
 *   the base kit's, as a reader's page does (shownData), and its form starts from a
 *   copy of it, kept only once something changes.
 * @see docs/notebook-editor.md
 */
(function () {
    'use strict';

    const nb = window.notebookParts;
    const { CELL_CONTROLS, byId, pageKind, data, shownData, make, doneButton, hydrate, closeAny, recordChange } = nb;

    const HOST_ID = 'nb-form-editor';

    // Each form, with the kind of page it is on, where the reader draws it and where its
    // Add goes while the page has none. The words are the current editor's.
    const KINDS = [
        {
            // Open, it is the reader's own card box, with fields over its text
            // (notebook-profile.js), so it keeps the card's width and place.
            field: 'profile', label: 'Profile', page: 'character', boxClass: 'wiki-section profile-card',
            init: (id, value) => nb.initProfileCard(byId(id), value),
            find: () => document.querySelector('#tab-overview > .profile-top-split > .profile-card'),
            draw: () => window.profileCard(shownData().profile),
            placeAdd: (row) => {
                const split = document.querySelector('#tab-overview > .profile-top-split');
                if (split) split.prepend(row);
            },
        },
        {
            field: 'playstyle', label: 'Playstyle', page: 'character',
            init: (id, value, options) => window.initPlaystyleEditor(id, value, options),
            find: () => {
                const box = document.querySelector('#tab-overview .profile-text-wrapper > div > .playstyle-container');
                return box ? box.parentElement : null;
            },
            draw: () => window.playstyleBox(shownData().playstyle),
            placeAdd: (row) => {
                const overview = byId('overview-text-subnode');
                if (overview) overview.after(row);
            },
        },
        {
            // A tool page's tool: today's Tool Setup fields, and the tool drawn again. They
            // write at each keystroke with no typing wait, so the form is one step of Undo
            // when it closes, as a heading is.
            field: 'tool', label: 'Tool', page: 'tool',
            init: (id, value) => window.drawToolSetupFields(byId(id), value),
            find: () => byId('tool-mount'),
            draw: () => {
                const mount = make('div', { id: 'tool-mount', class: 'tool-frame' });
                window.drawToolMount(mount, window.currentEditorCharId, data().tool || {});
                return mount;
            },
            // The page always draws the tool's box.
            placeAdd: () => {},
        },
    ];
    const kindOf = (field) => KINDS.find(k => k.field === field && k.page === pageKind()) || null;

    // The open form: { kind, box, value, original, opened }.
    let formOpen = null;
    // On a phone the profile card starts folded into a row.
    let profileShown = false;

    // Marks what the reader drew as a cell, and gives a missing one its Add where the
    // reader would draw it.
    function markForms() {
        document.querySelectorAll('#tab-overview .nb-form-add').forEach(row => row.remove());
        KINDS.filter(kind => kind.page === pageKind()).forEach(kind => {
            if (formOpen && formOpen.kind === kind) return;
            const el = kind.find();
            if (el) {
                el.classList.add('nb-form');
                el.setAttribute('tabindex', '0');
                el.dataset.nbForm = kind.field;
                if (kind.field === 'profile') foldProfile(el);
                return;
            }
            const row = make('div', { class: 'nb-add-row nb-form-add' });
            row.appendChild(make('button', { type: 'button', class: 'btn-sys btn-sys-green nb-add-btn', 'data-nb-add-form': kind.field },
                `+ Add ${kind.label}`));
            kind.placeAdd(row);
        });
    }

    // On a phone the reader's profile card comes first and pushes the Overview's
    // Blocks down a screen or more, so there it folds into a row (style/notebook.css
    // keeps the row and the fold to that width).
    function foldProfile(card) {
        let row = card.previousElementSibling;
        if (!row || !row.matches('.nb-profile-row')) {
            const toggle = make('button', { type: 'button', class: 'nb-folder-toggle nb-profile-toggle' });
            toggle.append(
                make('span', { class: 'nb-folder-chevron', 'aria-hidden': 'true' }),
                make('span', { class: 'nb-folder-name' }, 'Profile card'));
            row = make('div', { class: 'nb-profile-row' });
            row.appendChild(toggle);
            card.before(row);
        }
        paintProfileFold(row.firstElementChild, card);
    }

    function paintProfileFold(toggle, card) {
        toggle.setAttribute('aria-expanded', profileShown ? 'true' : 'false');
        toggle.firstElementChild.textContent = profileShown ? '▾' : '▸';
        card.classList.toggle('nb-profile-folded', !profileShown);
    }

    // The card's form open under the row closes first, so the row folds the card.
    function toggleProfileFold(toggle) {
        if (formOpen && formOpen.kind.field === 'profile') closeForm();
        profileShown = !profileShown;
        const card = kindOf('profile').find();
        if (card) paintProfileFold(toggle, card);
    }

    function openForm(field) {
        const kind = kindOf(field);
        if (!kind || (formOpen && formOpen.kind === kind)) return;
        closeAny();
        const spot = kind.find() || document.querySelector(`[data-nb-add-form="${field}"]`)?.closest('.nb-form-add');
        if (!spot) return;
        const d = data();
        const original = JSON.stringify(d[field]);
        // A page with none gets one only once something is written in it. A state with
        // none shows the base kit's, and starts from a copy of it.
        const value = d[field] || JSON.parse(JSON.stringify(shownData()[field] || {}));
        if (field === 'profile') profileShown = true;

        const box = make('div', { class: `nb-form nb-open${kind.boxClass ? ` ${kind.boxClass}` : ''}`, 'data-nb-form': field });
        const tools = make('div', { class: 'nb-tools', role: 'toolbar', 'aria-label': `The ${kind.label.toLowerCase()}` });
        tools.append(doneButton());
        box.append(tools, make('div', { id: HOST_ID, class: 'nb-form-fields' }));
        spot.replaceWith(box);
        kind.init(HOST_ID, value, { mode: 'cell', onChange: formChanged });
        formOpen = { kind, box, value, original, opened: JSON.stringify(value) };

        // The first one shown: the profile card's portrait panel starts shut.
        const first = Array.from(box.querySelectorAll(`#${HOST_ID} :is(input, textarea)`)).find(el => el.checkVisibility());
        if (first) first.focus({ preventScroll: true });
        box.scrollIntoView({ block: 'nearest' });
    }

    // The form wrote into the page's data: one step for Undo, and the draft.
    function formChanged() {
        if (formOpen) recordChange();
    }

    // Draws it again from the data. Returns what was drawn in its place, if anything.
    function closeForm() {
        if (!formOpen) return null;
        const { kind, box, value, original, opened } = formOpen;
        formOpen = null;
        const d = data();
        if (JSON.stringify(value) !== opened) d[kind.field] = value;
        // Opened and closed with nothing changed: as it was, without the blanks the
        // form fills in.
        else if (original === undefined) delete d[kind.field];
        else d[kind.field] = JSON.parse(original);
        recordChange();

        const fresh = kind.draw();
        if (fresh) {
            box.replaceWith(fresh);
            if (kind.field === 'profile') window.fillProfilePager(fresh, window.currentEditorCharId);
            hydrate(fresh);
        } else box.remove();
        markForms();
        return fresh;
    }

    function onOpenFormClick(e) {
        const toolBtn = e.target.closest('[data-nb-tool="done"]');
        if (toolBtn && formOpen.box.querySelector(':scope > .nb-tools').contains(toolBtn)) closeForm();
    }

    // A click on a closed form opens it; a link in it is text to edit here.
    function onFormClick(e) {
        const t = e.target;
        const add = t.closest('[data-nb-add-form]');
        if (add) {
            openForm(add.getAttribute('data-nb-add-form'));
            return true;
        }
        const el = t.closest('[data-nb-form]:not(.nb-open)');
        if (!el || t.closest(CELL_CONTROLS)) return false;
        if (t.closest('a')) e.preventDefault();
        openForm(el.dataset.nbForm);
        return true;
    }

    // Escape in the open form closes it and puts the focus on what is drawn in its
    // place, or its Add. Returns whether it did.
    function escapeForm(target) {
        if (!formOpen || !formOpen.box.contains(target)) return false;
        const { field } = formOpen.kind;
        const back = closeForm() || document.querySelector(`[data-nb-add-form="${field}"]`);
        if (back) back.focus();
        return true;
    }

    nb.share({
        markForms, openForm, closeForm, onOpenFormClick, onFormClick, escapeForm, toggleProfileFold,
        openFormBox: () => (formOpen ? formOpen.box : null),
    });
})();
