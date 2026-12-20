/**
 * The editor's own colors: their part of Config, a theme, a color tone and a background,
 * each the site's until picked. Loaded when Config opens.
 * @since v1.4
 * @touches window.siteSettings (editorTheme, editorAccent, editorBackground,
 *   editorColors), site_styles.js (the pickers and the swatches' names)
 * @watch only edit.html draws them: its window.applySiteSettings puts them in the place
 *   of the site's (EDITOR_COLORS, scripts/page-scripts.js), and of the color of the
 *   character being edited
 * @see docs/editor.md
 */
(function () {
    const OWN = 'custom-editor';

    /** Draws the three lists into host, and the four pickers while "Your own colors" is picked. */
    window.drawEditorColors = function (host) {
        const { get, set, THEMES, SWATCHES } = window.siteSettings;
        const make = (tag, className, text = '') => Object.assign(document.createElement(tag), { className, textContent: text });
        const note = make('p', 'config-option-hint config-word-note');
        note.setAttribute('role', 'status');

        const list = (name, options, key, onPick) => {
            const row = make('div', 'config-word-main');
            const select = make('select', 'editor-select');
            select.setAttribute('aria-label', name);
            select.append(...options.map(([id, label]) => new Option(label, id)));
            select.value = get(key);
            select.addEventListener('change', () => onPick(select.value));
            row.append(make('span', 'config-option-hint config-word-text', name), select);
            return row;
        };
        const swatches = (name, setting, key) => list(name,
            [['site', 'Same as the site'], ['', 'The theme\'s own'], ...SWATCHES[setting].map(id => [id, window.swatchName(id)])],
            key, id => set(key, id));

        const drawOwn = (value) => {
            const { kept, notes } = window.keepOwnColors(OWN, value);
            set('editorColors', value);
            set('editorTheme', OWN);
            note.textContent = kept ? notes.join(' ') : 'This browser blocked saving, so your own colors cannot be used here.';
        };
        const pickers = window.ownColorPickers(drawOwn);
        // A theme comes with its own accent and ground: the site's swatches would hide them.
        const pickTheme = (id) => {
            const rest = id === 'site' ? 'site' : '';
            set('editorAccent', rest);
            set('editorBackground', rest);
            if (id === OWN) {
                pickers.show(get('editorColors'));
                drawOwn(pickers.value());
            } else set('editorTheme', id);
            const said = note.textContent;
            window.drawEditorColors(host);
            const drawn = document.documentElement.getAttribute('data-theme') || '';
            host.querySelector('[role="status"]').textContent = id === OWN ? said
                : id !== 'site' && drawn !== id ? 'This theme could not load. Check your connection and pick it again.' : '';
            host.querySelector('.manga-select-trigger, select').focus();
        };

        const themes = [['site', 'Same as the site'], ...Object.entries(THEMES).map(([id, { name }]) => [id, name]), [OWN, 'Your own colors']];
        host.replaceChildren(
            make('span', 'config-option-hint', 'For the editor alone. The site keeps its own.'),
            list('Theme', themes, 'editorTheme', pickTheme));
        if (get('editorTheme') === OWN) {
            host.append(pickers);
            pickers.show(get('editorColors'));
        }
        host.append(
            swatches('Color tone', 'accent', 'editorAccent'),
            swatches('Background', 'background', 'editorBackground'),
            note);
    };
})();
