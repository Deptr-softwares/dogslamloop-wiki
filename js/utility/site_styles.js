/**
 * A device's own colors: four picked colors made into a theme's sheet that reads.
 * Loaded on use by the Site Settings box and the editor's Config.
 * @since v1.4
 * @touches localStorage (dsl_theme_css_<key>, the sheet window.applySiteSettings
 *   draws in every page's head), the roles and text shades of style/Common.css
 * @watch the sheet is made once, when a color is picked, and kept: a role added to
 *   the themes (style/themes/) is added to the sheet here too
 * @see docs/looks.md
 */
(function () {
    const PARTS = { page: 'Page', panels: 'Panels', text: 'Text', accent: 'Accent' };
    const WHITE = [255, 255, 255];
    const BLACK = [0, 0, 0];
    // WCAG AA is 4.5:1; a little over, so rounding a color to hex cannot take it under.
    const READS = 4.6;
    // The least a ground gives black or white text, so the quieter text and the status
    // colors have room to read on it too.
    const GROUND = 7;

    const toRgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
    const toHex = rgb => `#${rgb.map(v => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
    const mix = (a, b, share) => a.map((v, i) => v + (b[i] - v) * share);
    const light = rgb => rgb.map(v => v / 255).map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
        .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
    const contrast = (a, b) => {
        const [x, y] = [light(a), light(b)].sort((p, q) => q - p);
        return (x + 0.05) / (y + 0.05);
    };
    // The color, moved toward an end only as far as it takes.
    function toward(color, end, enough) {
        let share = 0;
        while (share < 1 && !enough(mix(color, end, share))) share += 0.02;
        return toRgb(toHex(mix(color, end, Math.min(share, 1))));
    }

    /** A swatch's name on screen: its key, in words. */
    window.swatchName = key => key[0].toUpperCase() + key.slice(1).replace(/-/g, ' ');

    /** Whether a stored value is four colors, "#rrggbb" each, in the order of the pickers. */
    const isColors = value => typeof value === 'string' && /^#[0-9a-f]{6}( #[0-9a-f]{6}){3}$/i.test(value);

    /**
     * The sheet four picked colors make, and what had to change for text to read.
     * @param {string} value page, panels, text and accent, "#rrggbb" each, a space apart
     * @returns {{ css: string, notes: string[] }}
     */
    window.ownColorsCss = function (value) {
        const [pickedPage, pickedPanels, pickedText, accent] = value.split(' ').map(toRgb);
        const dark = contrast(WHITE, pickedPage) >= contrast(BLACK, pickedPage);
        const [ink, away] = dark ? [WHITE, BLACK] : [BLACK, WHITE];
        const [page, panels] = [pickedPage, pickedPanels].map(c => toward(c, away, ground => contrast(ink, ground) >= GROUND));
        const reads = c => contrast(c, page) >= READS && contrast(c, panels) >= READS;
        const text = toward(pickedText, ink, reads);
        const roles = {
            'bg-main': page,
            'bg-secondary': panels,
            'border-color': mix(panels, text, 0.22),
            'text-primary': text,
            'text-white': mix(text, ink, 0.6),
            'text-muted': toward(mix(text, page, 0.35), ink, reads),
            'accent-blue': accent,
            'accent-blue-hover': mix(accent, ink, 0.25),
            'character-ink': contrast(BLACK, accent) >= contrast(WHITE, accent) ? BLACK : WHITE,
        };
        // How light text in a color must be (dark) or may be (light) to read on both
        // grounds, as an OKLCH lightness. A lightness cubed is a grey's luminance; a hue's
        // is down to 0.75 of it, and up to 1.5 once the browser clips a bright one.
        const grounds = [light(page), light(panels)];
        const shade = dark
            ? `--text-shade-floor: ${Math.min(1, Math.max(0.7, Math.cbrt((READS * (Math.max(...grounds) + 0.05) - 0.05) / 0.75))).toFixed(3)};`
            : `--text-shade-cap: ${Math.min(0.44, Math.cbrt(Math.max(0, (Math.min(...grounds) + 0.05) / READS - 0.05) / 1.5)).toFixed(3)};`;
        const floored = name => `--${name}: oklch(from var(--${{ 'accent-text': 'accent-blue', 'accent-hover-text': 'accent-blue-hover' }[name] || name.replace('-text', '')}) max(l, var(--text-shade-floor)) c h);`;
        const lines = [
            ...(dark ? [] : ['color-scheme: light;']),
            ...Object.entries(roles).map(([role, color]) => `--${role}: ${toHex(color)};`),
            shade,
            ...(dark ? ['green-text', 'yellow-text', 'accent-text', 'accent-hover-text', 'accent-yellow-text'].map(floored) : []),
        ];
        const moved = [['Page', pickedPage, page], ['Panels', pickedPanels, panels]].filter(([, a, b]) => toHex(a) !== toHex(b)).map(([name]) => name);
        const notes = [];
        if (moved.length) notes.push(`${moved.join(' and ')} ${moved[0] === 'Page' && moved.length === 1 ? 'is' : 'are'} drawn ${dark ? 'darker' : 'lighter'} than you picked, so text reads on ${moved.length === 1 && moved[0] === 'Page' ? 'it' : 'them'}.`);
        if (toHex(text) !== toHex(pickedText)) notes.push(`Text is drawn ${dark ? 'lighter' : 'darker'} than you picked, so it reads.`);
        return { css: `@layer theme.sheet {\nhtml {\n    ${lines.join('\n    ')}\n}\n}\n`, notes };
    };

    // The colors of the theme on the page now, for pickers nobody has touched yet.
    function colorsOnPage() {
        const pen = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
        const drawn = getComputedStyle(document.documentElement);
        return ['--bg-main', '--bg-secondary', '--text-primary', '--accent-blue'].map(role => {
            pen.fillStyle = drawn.getPropertyValue(role);
            pen.fillRect(0, 0, 1, 1);
            return toHex([...pen.getImageData(0, 0, 1, 1).data].slice(0, 3));
        }).join(' ');
    }

    /**
     * Draws a set of own colors and keeps its sheet on this device.
     * @param {string} key the theme key the sheet is kept under ('custom', or the editor's)
     * @param {string} value the four colors
     * @returns {{ kept: boolean, notes: string[] }} kept is false where the browser
     *   blocks storage: the sheet is only drawn from there
     */
    window.keepOwnColors = function (key, value) {
        const { css, notes } = window.ownColorsCss(value);
        try {
            window.localStorage.setItem(`dsl_theme_css_${key}`, css);
            return { kept: true, notes };
        } catch (e) {
            return { kept: false, notes };
        }
    };

    /**
     * The four pickers, with each color's code beside its name.
     * @param {(value: string) => void} onPick called with all four at every change, also
     *   while the browser's color box is still open
     * @returns {HTMLElement & { show: (value: string) => void, value: () => string }}
     *   show takes the stored value; one that is not four colors shows the page's own
     */
    window.ownColorPickers = function (onPick) {
        const row = document.createElement('div');
        row.className = 'site-setting-colors';
        const inputs = Object.values(PARTS).map(name => {
            const label = document.createElement('label');
            label.className = 'site-setting-color';
            const input = document.createElement('input');
            input.type = 'color';
            input.setAttribute('aria-label', name);
            const words = document.createElement('span');
            words.className = 'site-setting-text';
            const title = document.createElement('span');
            title.className = 'site-setting-name';
            title.textContent = name;
            const code = document.createElement('span');
            code.className = 'site-setting-hint';
            words.append(title, code);
            label.append(input, words);
            row.append(label);
            return input;
        });
        const codes = () => inputs.forEach(input => { input.parentElement.querySelector('.site-setting-hint').textContent = input.value; });
        row.value = () => inputs.map(input => input.value).join(' ');
        row.show = value => {
            (isColors(value) ? value : colorsOnPage()).split(' ').forEach((color, i) => { inputs[i].value = color; });
            codes();
        };
        row.addEventListener('input', () => { codes(); onPick(row.value()); });
        return row;
    };
})();
