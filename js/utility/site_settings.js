/**
 * The Site Settings box, saved on this device through window.siteSettings
 * (site_utils.js). Loaded the first time it opens, by window.openSiteSettings in
 * site_utils.js, which stays on every page with the store.
 * @since v1.1, as part of site_utils.js
 * @touches window.siteSettings, window.openDialog, the site dropdown
 *   (initializeMangaSelects), site_styles.js (own colors), own_css.js (own stylesheet)
 * @watch every control names its setting in data-setting: a new setting is one
 *   more control, and the box reads and saves it with the rest
 * @see docs/shared-code.md
 */

(function () {
// Every control at its saved value, each row of swatches with its picked one named.
function showSaved(box) {
    const { get } = window.siteSettings;
    box.querySelectorAll('[data-setting]').forEach(control => {
        const value = get(control.dataset.setting);
        if (control.type === 'checkbox') control.checked = value;
        else if (control.type === 'radio') control.checked = control.value === value;
        else control.value = value;
    });
    box.querySelectorAll('.site-setting-swatches').forEach(row => {
        const picked = row.querySelector('input:checked');
        row.parentElement.querySelector('.site-setting-swatch-name').textContent = picked ? picked.getAttribute('aria-label') : '';
    });
    const own = get('theme') === 'custom';
    box.querySelector('#site-setting-own-colors').checked = own;
    box.querySelector('#site-setting-own-note').hidden = !own;
}

// The Custom tab's own colors: four pickers, on from the first color picked. They stand
// in for the theme and the swatches, so those go back to their defaults, and a swatch
// picked afterwards draws over them.
function buildOwnColors(box) {
    const { get, set } = window.siteSettings;
    const tick = box.querySelector('#site-setting-own-colors');
    const note = document.createElement('p');
    note.className = 'site-setting-hint site-setting-note';
    note.setAttribute('role', 'status');
    let themeBefore = '';

    const draw = value => {
        const { kept, notes } = window.keepOwnColors('custom', value);
        if (get('theme') !== 'custom') themeBefore = get('theme');
        set('colors', value);
        ['accent', 'background', 'textColor'].forEach(key => set(key, ''));
        set('theme', 'custom');
        note.textContent = notes.join(' ');
        const error = box.querySelector('.site-settings-error');
        error.hidden = kept;
        if (!kept) error.textContent = 'This browser blocked saving, so your own colors cannot be used here.';
        showSaved(box);
    };
    const pickers = window.ownColorPickers(draw);
    tick.addEventListener('change', () => {
        if (tick.checked) return draw(pickers.value());
        set('theme', themeBefore);
        note.textContent = '';
        showSaved(box);
    });
    box.querySelector('#site-setting-own').append(pickers, note);
}

// The stylesheet part, its script loaded the first time the tab opens; a failure says so
// and the next open tries again.
async function openOwnCss(host) {
    if (host.childElementCount > 1 && !host.querySelector('.site-settings-error')) return;
    try {
        await window.loadSiteFile('js/utility/own_css.js');
        if (host.querySelector('textarea')) return;
        while (host.childElementCount > 1) host.lastElementChild.remove();
        window.buildOwnCss(host);
    } catch (e) {
        console.error('[Settings] Could not load the stylesheet part:', e);
        if (host.childElementCount > 1) return;
        const failed = document.createElement('p');
        failed.className = 'site-settings-error';
        failed.textContent = 'This part could not load. Check your connection and open the tab again.';
        host.append(failed);
    }
}

/**
 * Builds the box on first open, shows each setting's saved value and opens it.
 * Every value in it is the site's own, so nothing is escaped.
 */
window.showSiteSettings = function () {
    let overlay = document.getElementById('site-settings-overlay');
    if (!overlay) {
        overlay = document.createElement('dialog');
        overlay.id = 'site-settings-overlay';
        overlay.className = 'site-dialog';
        overlay.setAttribute('aria-labelledby', 'site-settings-title');
        overlay.innerHTML = `
                <div class="dialog-header"><h3 id="site-settings-title">Site settings</h3></div>
                <div class="dialog-body site-settings-body">
                    <div class="sub-tabs" role="tablist" aria-label="Site settings">
                        <button type="button" class="sub-tab is-active" data-settings-tab="colors">Colors</button>
                        <button type="button" class="sub-tab" data-settings-tab="text">Text</button>
                        <button type="button" class="sub-tab" data-settings-tab="custom">Custom</button>
                        <button type="button" class="sub-tab" data-settings-tab="other">Other</button>
                    </div>
                    <div class="site-setting-pane" role="tabpanel" aria-label="Colors" data-settings-pane="colors">
                    <fieldset class="site-setting-group">
                        <legend class="site-setting-name">Look</legend>
                        <label class="site-setting" for="site-setting-look-default">
                            <input type="radio" name="site-setting-look" id="site-setting-look-default" value="default" data-setting="look">
                            <span class="site-setting-text">
                                <span class="site-setting-name">Default</span>
                                <span class="site-setting-hint">The site's usual look.</span>
                            </span>
                        </label>
                        <label class="site-setting" for="site-setting-look-classic">
                            <input type="radio" name="site-setting-look" id="site-setting-look-classic" value="classic" data-setting="look">
                            <span class="site-setting-text">
                                <span class="site-setting-name">Classic</span>
                                <span class="site-setting-hint">A plain, dark wiki look.</span>
                            </span>
                        </label>
                    </fieldset>
                    <fieldset class="site-setting-group">
                        <legend class="site-setting-name">Theme</legend>
                        <span class="site-setting-hint">The colors, over either look. Dark is each look's own.</span>
                        <span class="site-setting-hint" id="site-setting-own-note" hidden>Your own colors are on (the Custom tab). Pick a theme to leave them.</span>
                        <div class="site-setting-trays">
                            <fieldset class="site-setting-tray" id="site-setting-themes-dark"><legend class="site-setting-hint">Dark themes</legend></fieldset>
                            <fieldset class="site-setting-tray" id="site-setting-themes-light"><legend class="site-setting-hint">Light themes</legend></fieldset>
                        </div>
                        <label class="site-setting" for="site-setting-character-colors">
                            <input type="checkbox" id="site-setting-character-colors" data-setting="characterColors">
                            <span class="site-setting-text">
                                <span class="site-setting-name">Character colors</span>
                                <span class="site-setting-hint">In the Default look, character pages take their character's color: a dark tone on dark themes, a light one on light themes.</span>
                            </span>
                        </label>
                    </fieldset>
                    <fieldset class="site-setting-group">
                        <legend class="site-setting-name">Color tone</legend>
                        <span class="site-setting-hint">The accent: links, headings, tabs and lines.</span>
                        <div class="site-setting-swatches" id="site-setting-swatches-accent"></div>
                        <span class="site-setting-swatch-name" aria-hidden="true"></span>
                    </fieldset>
                    <fieldset class="site-setting-group">
                        <legend class="site-setting-name">Background</legend>
                        <span class="site-setting-hint">The page and its panels, dark on dark themes and light on light ones.</span>
                        <div class="site-setting-swatches" id="site-setting-swatches-background"></div>
                        <span class="site-setting-swatch-name" aria-hidden="true"></span>
                    </fieldset>
                    </div>
                    <div class="site-setting-pane" role="tabpanel" aria-label="Text" data-settings-pane="text" hidden>
                    <fieldset class="site-setting-group">
                        <legend class="site-setting-name">Text color</legend>
                        <span class="site-setting-hint">Reading text only: paragraphs, lists, tables and posts.</span>
                        <div class="site-setting-swatches" id="site-setting-swatches-textColor"></div>
                        <span class="site-setting-swatch-name" aria-hidden="true"></span>
                    </fieldset>
                    <fieldset class="site-setting-group">
                        <legend class="site-setting-name">Fonts</legend>
                        <div class="site-setting-font">
                            <label class="site-setting-text" for="site-setting-font-title">
                                <span class="site-setting-name">Title text</span>
                                <span class="site-setting-hint">Page and section titles, the big tabs and buttons.</span>
                            </label>
                            <select class="editor-select" id="site-setting-font-title" data-setting="fontTitle"></select>
                        </div>
                        <div class="site-setting-font">
                            <label class="site-setting-text" for="site-setting-font-label">
                                <span class="site-setting-name">Sub-heading text</span>
                                <span class="site-setting-hint">Small headings, labels, badges and table headers.</span>
                            </label>
                            <select class="editor-select" id="site-setting-font-label" data-setting="fontLabel"></select>
                        </div>
                        <div class="site-setting-font">
                            <label class="site-setting-text" for="site-setting-font-body">
                                <span class="site-setting-name">Regular text</span>
                                <span class="site-setting-hint">Everything else you read.</span>
                            </label>
                            <select class="editor-select" id="site-setting-font-body" data-setting="fontBody"></select>
                        </div>
                    </fieldset>
                    </div>
                    <div class="site-setting-pane" role="tabpanel" aria-label="Custom" data-settings-pane="custom" hidden>
                    <fieldset class="site-setting-group" id="site-setting-own">
                        <legend class="site-setting-name">Your own colors</legend>
                        <label class="site-setting" for="site-setting-own-colors">
                            <input type="checkbox" id="site-setting-own-colors">
                            <span class="site-setting-text">
                                <span class="site-setting-name">Use my own colors</span>
                                <span class="site-setting-hint">In place of a theme, over either look. Lines, muted text and the rest follow from these four.</span>
                            </span>
                        </label>
                    </fieldset>
                    <fieldset class="site-setting-group" id="site-setting-css">
                        <legend class="site-setting-name">Your own stylesheet</legend>
                    </fieldset>
                    </div>
                    <div class="site-setting-pane" role="tabpanel" aria-label="Other" data-settings-pane="other" hidden>
                    <label class="site-setting" for="site-setting-motion-off">
                        <input type="checkbox" id="site-setting-motion-off" data-setting="motionOff">
                        <span class="site-setting-text">
                            <span class="site-setting-name">Turn off animations</span>
                            <span class="site-setting-hint">Stops hover lifts, button sweeps, flashes and smooth scrolling. If your device is set to reduce motion, the site already follows it.</span>
                        </span>
                    </label>
                    <label class="site-setting" for="site-setting-count-visits">
                        <input type="checkbox" id="site-setting-count-visits" data-setting="countVisits">
                        <span class="site-setting-text">
                            <span class="site-setting-name">Count my visits</span>
                            <span class="site-setting-hint">Your visits are counted anonymously with Umami Cloud, as the Privacy Policy says. Untick it and the site stops loading Umami on this device.</span>
                        </span>
                    </label>
                    </div>
                    <p class="site-settings-note">Saved on this device only.</p>
                    <p class="site-settings-error" role="alert" hidden></p>
                </div>
                <div class="dialog-footer"><button type="button" class="btn-sys btn-sys-regular" data-dialog-close>CLOSE</button></div>`;
        // Each font takes the look's own or a face the store knows, filled before the
        // box joins the page, so the site dropdown it becomes has its rows.
        overlay.querySelectorAll('select[data-setting]').forEach(select => {
            select.add(new Option('Site Current Default', ''));
            Object.entries(window.siteSettings.FACES).forEach(([key, name]) => select.add(new Option(name, key)));
        });
        // One radio a theme, in the store's order, each in its tray, Dark first.
        Object.entries(window.siteSettings.THEMES).forEach(([key, { name, light }]) => {
            const id = `site-setting-theme-${key || 'dark'}`;
            const label = document.createElement('label');
            label.className = 'site-setting';
            label.htmlFor = id;
            const input = document.createElement('input');
            Object.assign(input, { type: 'radio', name: 'site-setting-theme', id, value: key });
            input.dataset.setting = 'theme';
            const text = document.createElement('span');
            text.className = 'site-setting-name';
            text.textContent = name;
            label.append(input, text);
            overlay.querySelector(`#site-setting-themes-${light ? 'light' : 'dark'}`).appendChild(label);
        });
        // One dot a swatch, Site Current Default first. A dot takes its colour from the
        // page's own rule for that swatch (style/Common.css), so the two cannot differ.
        Object.entries(window.siteSettings.SWATCHES).forEach(([setting, swatches]) => {
            const attr = `data-${setting.replace(/[A-Z]/g, c => `-${c.toLowerCase()}`)}`;
            ['', ...swatches].forEach(key => {
                const name = key ? window.swatchName(key) : 'Site Current Default';
                const label = document.createElement('label');
                label.className = 'site-setting-swatch';
                label.title = name;
                const input = document.createElement('input');
                Object.assign(input, { type: 'radio', name: `site-setting-${setting}`, value: key });
                input.dataset.setting = setting;
                input.setAttribute('aria-label', name);
                const dot = document.createElement('span');
                dot.className = key ? 'site-setting-dot' : 'site-setting-dot site-setting-dot-default';
                if (key) dot.setAttribute(attr, key);
                label.append(input, dot);
                overlay.querySelector(`#site-setting-swatches-${setting}`).appendChild(label);
            });
        });
        overlay.querySelector('[role="tablist"]').addEventListener('click', e => {
            const tab = e.target.closest('[data-settings-tab]');
            if (!tab) return;
            overlay.querySelectorAll('[data-settings-tab]').forEach(b => b.classList.toggle('is-active', b === tab));
            overlay.querySelectorAll('[data-settings-pane]').forEach(p => { p.hidden = p.dataset.settingsPane !== tab.dataset.settingsTab; });
            overlay.querySelector('.site-settings-body').scrollTop = 0;
            if (tab.dataset.settingsTab === 'custom') openOwnCss(overlay.querySelector('#site-setting-css'));
        });
        buildOwnColors(overlay);
        overlay.addEventListener('change', e => {
            const key = e.target.dataset.setting;
            if (!key) return;
            const value = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
            const saved = window.siteSettings.set(key, value);
            // A theme is a file of its own, asked for the first time it is picked.
            const missing = key === 'theme' && value !== (document.documentElement.getAttribute('data-theme') || '');
            const error = overlay.querySelector('.site-settings-error');
            error.hidden = saved && !missing;
            if (!error.hidden) error.textContent = missing ? 'This theme could not load. Check your connection and pick it again.' : 'This browser blocked saving, so the setting only lasts until you leave this page.';
            showSaved(overlay);
        });
        document.body.appendChild(overlay);
    }
    showSaved(overlay);
    overlay.querySelector('.site-setting-colors').show(window.siteSettings.get('colors'));
    // Nothing typed in it: a click outside closes it.
    window.openDialog(overlay, { light: true });
    const look = overlay.querySelector('[data-setting="look"]:checked');
    (look.closest('[hidden]') ? overlay.querySelector('.sub-tab.is-active') : look).focus();
};
})();
