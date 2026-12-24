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
    // The least a ground gives black or white text. Any less, and text in a color could
    // only read on it as a grey.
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

    // Text in a color, and the color it is a shade of: a Color tone picked over own colors
    // changes the accent, so these stay relative to it.
    const TEXTS = {
        'red-text': 'red', 'green-text': 'green', 'yellow-text': 'yellow', 'purple-text': 'purple',
        'accent-text': 'accent-blue', 'accent-hover-text': 'accent-blue-hover', 'accent-yellow-text': 'accent-yellow',
    };

    // An OKLCH color's luminance as it is drawn: one outside sRGB is clipped into it, which
    // darkens a light strong color and lightens a dark one.
    function drawnLight(l, c, hue) {
        const [a, b] = [c * Math.cos(hue), c * Math.sin(hue)];
        const [x, y, z] = [l + 0.3963377774 * a + 0.2158037573 * b, l - 0.1055613458 * a - 0.0638541728 * b, l - 0.0894841775 * a - 1.291485548 * b].map(v => v ** 3);
        return [4.0767416621 * x - 3.3077115913 * y + 0.2309699292 * z, -1.2684380046 * x + 2.6097574011 * y - 0.3413193965 * z, -0.0041960863 * x - 0.7034186147 * y + 1.707614701 * z]
            .reduce((sum, v, i) => sum + Math.min(1, Math.max(0, v)) * [0.2126, 0.7152, 0.0722][i], 0);
    }

    // How light text in any color has to be on these grounds (dark) or may be (light), and
    // how much of its strength it keeps. The site's own shade where that reads, then the
    // strongest color that does.
    function textShade(grounds, dark) {
        // More room than READS: the browser rounds a dark color by a bigger share of it.
        const need = READS + 0.2;
        const edge = dark ? need * (Math.max(...grounds) + 0.05) - 0.05 : (Math.min(...grounds) + 0.05) / need - 0.05;
        const reads = (l, share) => {
            for (let turn = 0; turn < 24; turn++) for (const c of [0, 0.1, 0.2, 0.3]) {
                const y = drawnLight(l, c * share, turn * Math.PI / 12);
                if (dark ? y < edge : y > edge) return false;
            }
            return true;
        };
        for (const share of [1, 0.8, 0.6, 0.4, 0.2, 0]) {
            for (let step = 0; step <= 30; step++) {
                const l = dark ? 0.7 + step * 0.01 : 0.44 - step * 0.44 / 30;
                if (reads(l, share)) return [l.toFixed(3), share];
            }
        }
        return dark ? ['1', 0] : ['0', 0];
    }

    /** A swatch's name on screen: its key, in words. */
    window.swatchName = key => key[0].toUpperCase() + key.slice(1).replace(/-/g, ' ');

    /** Whether a stored value is four colors, "#rrggbb" each, in the order of the pickers. */
    const isColors = window.isOwnColors = value => typeof value === 'string' && /^#[0-9a-f]{6}( #[0-9a-f]{6}){3}$/i.test(value);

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
        const muted = toward(mix(text, page, 0.35), ink, reads);
        const roles = {
            'bg-main': page,
            'bg-secondary': panels,
            'border-color': mix(panels, text, 0.22),
            'text-primary': text,
            'text-white': mix(text, ink, 0.6),
            'text-muted': muted,
            'grey-text': toward([0, 0, 0].map(() => muted.reduce((sum, v) => sum + v, 0) / 3), ink, reads),
            'accent-blue': accent,
            'accent-blue-hover': mix(accent, ink, 0.25),
            'character-ink': contrast(BLACK, accent) >= contrast(WHITE, accent) ? BLACK : WHITE,
        };
        const [shade, share] = textShade([light(page), light(panels)], dark);
        const lines = [
            ...(dark ? [] : ['color-scheme: light;']),
            ...Object.entries(roles).map(([role, color]) => `--${role}: ${toHex(color)};`),
            `--text-shade-${dark ? 'floor' : 'cap'}: ${shade};`,
            ...Object.entries(TEXTS).map(([name, from]) => `--${name}: oklch(from var(--${from}) ${dark ? 'max' : 'min'}(l, ${shade}) calc(c * ${share}) h);`),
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
