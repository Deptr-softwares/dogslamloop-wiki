/**
 * Presets: a whole look in one piece (the Site Settings about looks, and a stylesheet),
 * taken from this device, checked, and tried on. Loaded on use by the style shop, a
 * Forum post that carries a style and, while a style is being tried, by every page.
 * @since v1.4
 * @touches window.siteSettings, window.keepOwnColors (site_styles.js), window.checkOwnCss
 *   (own_css.js), localStorage: dsl_own_css, and dsl_style_before, the look to go back to
 * @watch a preset comes from a stranger: window.readPreset is the only way in, and every
 *   value in what it returns is one the store knows. A setting about looks added to the
 *   store is added to LOOKS here, or presets leave it behind
 * @see docs/looks.md
 */
(function () {
    const BEFORE = 'dsl_style_before';
    const CSS = 'dsl_own_css';
    const NAME = 'ownCssName';
    // What a preset may carry, in the order the store is set: the theme before the colors
    // that stand in for it. countVisits and the editor's switches stay a person's own.
    const LOOKS = ['look', 'characterColors', 'fontTitle', 'fontLabel', 'fontBody', 'accent', 'background', 'textColor', 'colors', 'theme', 'editorColors', 'editorTheme', 'editorAccent', 'editorBackground', 'motionOff'];
    // Own colors are four codes that a sheet is made from, so they go with the theme that
    // draws them and nowhere else.
    const OWN_COLORS = { theme: ['custom', 'colors'], editorTheme: ['custom-editor', 'editorColors'] };

    const store = () => window.siteSettings;
    const read = key => { try { return localStorage.getItem(key); } catch (e) { return null; } };
    const isPlain = value => !!value && typeof value === 'object' && !Array.isArray(value);

    /** The look on this device, as a preset: only what differs from the site's defaults. */
    window.presetFromHere = function () {
        const { get, DEFAULTS } = store();
        const settings = {};
        LOOKS.forEach(key => { if (get(key) !== DEFAULTS[key]) settings[key] = get(key); });
        Object.entries(OWN_COLORS).forEach(([theme, [own, colors]]) => { if (get(theme) !== own) delete settings[colors]; });
        return { settings, css: (get('ownCss') && read(CSS)) || '' };
    };

    /**
     * A preset from anywhere, made safe: values the store does not know are left out.
     * @param {{ settings?: object, css?: string }} from
     * @returns {{ preset: { settings: object, css: string }, problems: string[], websites: string[], pictures: string[], fonts: string[] }}
     *   problems is empty when it can be used; websites is where its pictures come from,
     *   pictures their addresses, and fonts the font services it loads from
     */
    window.readPreset = function (from) {
        const { valid } = store();
        const given = isPlain(from) && isPlain(from.settings) ? from.settings : {};
        const settings = {};
        LOOKS.forEach(key => { if (Object.prototype.hasOwnProperty.call(given, key) && valid(key, given[key])) settings[key] = given[key]; });
        Object.entries(OWN_COLORS).forEach(([theme, [own, colors]]) => {
            if (settings[theme] === own && window.isOwnColors(settings[colors])) return;
            if (settings[theme] === own) delete settings[theme];
            delete settings[colors];
        });
        // It can ask for stillness, and never start movement for somebody who turned it off.
        if (settings.motionOff !== true) delete settings.motionOff;
        const css = isPlain(from) && typeof from.css === 'string' ? from.css.trim() : '';
        const { problems, websites, pictures, fonts } = css ? window.checkOwnCss(css) : { problems: [], websites: [], pictures: [], fonts: [] };
        if (!css && !Object.keys(settings).length) problems.push('There is no style in it.');
        return { preset: { settings, css }, problems, websites, pictures, fonts };
    };

    // Puts a look on: its own values, and the site's defaults for the rest. False when the
    // browser kept nothing.
    function put({ settings, css, off }, name) {
        const { set, get, DEFAULTS } = store();
        try {
            if (css) localStorage.setItem(CSS, css);
            else localStorage.removeItem(CSS);
            sessionStorage.removeItem('dsl_own_css_off');
        } catch (e) {
            return false;
        }
        Object.entries(OWN_COLORS).forEach(([theme, [own, colors]]) => { if (settings[theme] === own) window.keepOwnColors(own, settings[colors]); });
        const still = get('motionOff');
        LOOKS.forEach(key => set(key, Object.prototype.hasOwnProperty.call(settings, key) ? settings[key] : key === 'motionOff' ? still : DEFAULTS[key]));
        set(NAME, css ? name.slice(0, 60) : '');
        return set('ownCss', !!css && !off);
    }

    function lookBefore() {
        try {
            const kept = JSON.parse(read(BEFORE) || 'null');
            return isPlain(kept) && isPlain(kept.settings) ? kept : null;
        } catch (e) {
            return null;
        }
    }

    /** The style being tried on this device: its name, and the post it came from; or null. */
    window.styleOnTrial = function () {
        const before = lookBefore();
        return before && !before.kept ? { name: String(before.name || ''), from: String(before.from || '') } : null;
    };

    /** Whether there is a look from before the last kept style to go back to. */
    window.hasLookBefore = () => !!lookBefore();

    /**
     * Tries a checked preset on, the look from before kept beside it. A second style tried
     * before the first is settled goes back to the same look.
     * @param {{ settings: object, css: string }} preset from window.readPreset
     * @param {{ name: string, from?: string }} about
     * @returns {boolean} false when this browser could not keep it, and nothing changed
     */
    window.tryPreset = function (preset, { name, from = '' }) {
        const earlier = lookBefore();
        const { get } = store();
        const settings = {};
        LOOKS.forEach(key => { settings[key] = get(key); });
        const mine = earlier && !earlier.kept ? earlier : { settings, css: read(CSS) || '', off: !get('ownCss'), cssName: get(NAME) };
        try {
            localStorage.setItem(BEFORE, JSON.stringify({ settings: mine.settings, css: mine.css, off: mine.off, cssName: mine.cssName, name, from }));
        } catch (e) {
            return false;
        }
        if (!put(preset, name)) {
            window.putLookBack();
            return false;
        }
        window.showStyleBar();
        return true;
    };

    /** The style tried stays. The look from before is still kept, to go back to later. */
    window.keepTriedStyle = function () {
        const before = lookBefore();
        if (before) try { localStorage.setItem(BEFORE, JSON.stringify({ ...before, kept: true })); } catch (e) { /* it shrank nothing: the bar asks again on the next page */ }
        window.showStyleBar();
    };

    /** Puts back the look from before the style. */
    window.putLookBack = function () {
        const before = lookBefore();
        if (!before) return;
        put(before, String(before.cssName || ''));
        try { localStorage.removeItem(BEFORE); } catch (e) { /* storage went away: nothing to clear */ }
        window.showStyleBar();
    };

    // The style on trial is drawn over the bar too, and a sheet that hid it would leave no
    // way back. So the bar's own box is styled on the element, which beats every sheet,
    // and what is in it sits in a shadow root, where no sheet of the page reaches. Its
    // colors are written out: a variable does reach in, and the style could set it.
    const BAR = { all: 'initial', display: 'block', position: 'fixed', inset: 'auto 0 0 0', 'z-index': '2147483647', opacity: '1', visibility: 'visible', transform: 'none', filter: 'none', 'clip-path': 'none', 'pointer-events': 'auto' };
    const INSIDE = `
        div { display: flex; align-items: center; justify-content: center; flex-wrap: wrap; gap: 0.75rem; padding: 10px 16px calc(10px + env(safe-area-inset-bottom)); background: #101014; border-top: 2px solid #8a8a94; color: #fff; font: 600 15px/1.4 system-ui, sans-serif; }
        span { overflow-wrap: anywhere; }
        button { padding: 8px 14px; background: #2c2c36; border: 2px solid #8a8a94; color: #fff; font: inherit; cursor: pointer; }
        button:hover { background: #454552; }
        button:focus-visible { outline: 3px solid #fff; outline-offset: 2px; }
        button:first-of-type { background: #14532d; border-color: #4ade80; }`;

    // Over a phone's own bottom bar, which stays in reach; a style that makes that bar tall
    // cannot lift this one off the screen.
    function settle(bar) {
        const below = document.getElementById('mobile-bottom-bar');
        bar.style.setProperty('bottom', `${Math.min(90, below ? below.offsetHeight : 0)}px`, 'important');
    }

    /** The bar at the foot of every page while a style is tried: keep it, or go back. */
    window.showStyleBar = function () {
        const trial = window.styleOnTrial();
        let bar = document.getElementById('style-bar');
        document.dispatchEvent(new CustomEvent('stylechange'));
        if (!trial) {
            if (bar) bar.remove();
            return;
        }
        if (!bar) {
            bar = document.createElement('div');
            bar.id = 'style-bar';
            Object.entries(BAR).forEach(([name, value]) => bar.style.setProperty(name, value, 'important'));
            const inside = document.createElement('div');
            inside.setAttribute('role', 'region');
            inside.setAttribute('aria-label', 'The style you are trying');
            const words = document.createElement('span');
            words.setAttribute('role', 'status');
            const make = (text, press) => {
                const button = document.createElement('button');
                button.type = 'button';
                button.textContent = text;
                button.addEventListener('click', press);
                return button;
            };
            inside.append(words, make('KEEP IT', window.keepTriedStyle), make('PUT MINE BACK', window.putLookBack));
            const look = document.createElement('style');
            look.textContent = INSIDE;
            bar.attachShadow({ mode: 'open' }).append(look, inside);
            // Beside the body, so nothing done to the body moves or fades it.
            document.documentElement.append(bar);
            window.addEventListener('resize', () => settle(bar));
        }
        settle(bar);
        bar.shadowRoot.querySelector('span').textContent = `You are trying ${trial.name || 'a style'}.`;
    };
})();
