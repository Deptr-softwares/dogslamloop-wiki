/**
 * The Block editor's colours: the preset groups, the gradient builder, the
 * picker that stands in for <input type="color">, the Recent colours row, and the
 * swatch popup a Heading's side bar and a folder's colour share. The format
 * toolbar's colour button (editor-format-toolbar.js) draws its popup from here.
 * @since v0.13, as part of editor-blocks.js
 * @touches FRAME_COLORS, WINDOW_COLORS and character colours (read when drawn),
 *   localStorage dsl_recent_colors, the Block list (editor-blocks.js) for the side
 *   bar and folder colours
 * @watch a colour lands in a style attribute, so it is allowlisted (SAFE_CSS_COLOR,
 *   safeColor), never only escaped. The presets are built when drawn, never while
 *   the file parses: the CSS variables they read may not be applied yet.
 * @see docs/block-editor.md
 */

// Colour presets. Built when drawn, never while this file parses: FRAME_COLORS
// and WINDOW_COLORS are read from CSS variables that may not be applied yet.

// The neutral choices, apart from two dozen character colours.
const BASIC_PRESET_COLORS = [
    'hsl(3, 93%, 63%)', 'hsl(217, 91%, 60%)', 'hsl(127, 59%, 58%)', 'hsl(261, 86%, 86%)',
    'hsl(39, 100%, 50%)', 'hsl(180, 100%, 50%)', 'hsl(0, 0%, 50%)',
];

// Allowlisted, not escaped: these land in a style attribute, where an escaped
// value can still close the declaration and add its own.
const SAFE_CSS_COLOR = /^(#[0-9a-f]{3,8}|(?:hsla?|rgba?)\([0-9%.,\s/-]+\))$/i;

/**
 * The colour popup's preset groups: the basic seven, the characters' colours
 * and the frame-data colours.
 * @since v0.13
 */
function colorPresetGroups() {
    const fromDictionary = (dict) => Object.entries(dict || {}).map(([key, color]) => ({
        color: String(color || '').trim(),
        // A colour with no label still shows, under its key.
        label: (window.FRAME_COLOR_LABELS || {})[key] || key,
    }));

    const groups = [
        { label: 'Basic', swatches: BASIC_PRESET_COLORS.map(color => ({ color, label: color })) },
        {
            label: 'Characters',
            swatches: Object.entries(window.CHARACTER_COLORS || {})
                .map(([label, color]) => ({ color: String(color || '').trim(), label })),
        },
        {
            label: 'Frame types',
            swatches: [
                ...fromDictionary(window.FRAME_COLORS),
                ...fromDictionary(window.WINDOW_COLORS),
            ],
        },
    ];

    // A missing CSS variable reads as "", which would draw a swatch that does nothing.
    return groups
        .map(group => ({ ...group, swatches: group.swatches.filter(s => SAFE_CSS_COLOR.test(s.color)) }))
        .filter(group => group.swatches.length > 0);
}


// Gradient presets for [multicolor=]: two-stop pairs, plain hex so SAFE_CSS_COLOR
// passes them. More stops are the custom gradient's job, or typed by hand.
const GRADIENT_PRESETS = [
    { label: 'Cursed',   from: '#a855f7', to: '#22d3ee' },
    { label: 'Fire',     from: '#fbbf24', to: '#dc2626' },
    { label: 'Ice',      from: '#e0f2fe', to: '#2563eb' },
    { label: 'Toxic',    from: '#a3e635', to: '#15803d' },
    { label: 'Sunset',   from: '#fb923c', to: '#a855f7' },
    { label: 'Steel',    from: '#e5e7eb', to: '#4b5563' },
    { label: 'Blood',    from: '#ef4444', to: '#450a0a' },
    { label: 'Rainbow',  from: '#ef4444', to: '#3b82f6' },
];

/**
 * The gradient presets' row in a colour popup.
 * @since v0.19
 */
function gradientPresetsHTML() {
    const usable = GRADIENT_PRESETS.filter(g => SAFE_CSS_COLOR.test(g.from) && SAFE_CSS_COLOR.test(g.to));
    if (!usable.length) return '';

    // The attribute holds the tag's own value, so what is clicked is what is written.
    return `
                        <div class="format-color-popup-label">Gradients</div>
                        <div class="format-color-presets-row">
                            ${usable.map(g => `<button class="gradient-preset-btn"
                                data-gradient="${window.escapeHtml(`${g.from},${g.to}`)}"
                                style="background: linear-gradient(90deg, ${g.from}, ${g.to});"
                                data-tip="${window.escapeHtml(`${g.label} gradient`)}" aria-label="${window.escapeHtml(`${g.label} gradient`)}"></button>`).join('')}
                        </div>`;
}

// A custom gradient of two to six stops, each set on the popup's picker. Shut
// until its heading is clicked: open, it pushed the presets under the tab
// buttons on a short screen.
const GRADIENT_MAX_STOPS = 6;
const GRADIENT_START = ['#a855f7', '#22d3ee'];

/**
 * The custom gradient's markup, and wireGradientBuilder below, which returns
 * the hook initColorPicker calls as the picker moves.
 * @since v1.1
 */
function gradientBuilderHTML() {
    return `
                        <button type="button" class="cp-label cp-gradient-toggle" data-gradient-toggle aria-expanded="false">Custom gradient <span aria-hidden="true">▸</span></button>
                        <div class="cp-gradient" data-gradient-builder hidden>
                            <div class="cp-gradient-stops" data-gradient-stops></div>
                            <div class="cp-gradient-strip" data-gradient-strip></div>
                            <button type="button" class="btn-sys btn-sys-green cp-apply" data-gradient-use>USE GRADIENT</button>
                        </div>`;
}

function wireGradientBuilder(container, onUse) {
    const root = container.querySelector('[data-gradient-builder]');
    const toggle = container.querySelector('[data-gradient-toggle]');
    const hexField = container.querySelector('#cp-hex');
    if (!root || !toggle || !hexField) return null;

    function setOpen(open) {
        root.hidden = !open;
        toggle.setAttribute('aria-expanded', String(open));
        toggle.querySelector('span').textContent = open ? '▾' : '▸';
    }
    toggle.addEventListener('click', () => setOpen(root.hidden));

    const box = root.querySelector('[data-gradient-stops]');
    const strip = root.querySelector('[data-gradient-strip]');
    let stops = GRADIENT_START.slice();
    let active = -1;

    // Through the CSSOM, and only real colours: a stop can come from page data, and
    // "red), url(...)" would be a second background layer.
    const usable = (c) => !!window.safeColor(c) && CSS.supports('color', c);

    function paintStrip() {
        strip.style.background = '';
        strip.style.background = `linear-gradient(90deg, ${stops.join(', ')})`;
    }

    function draw() {
        box.innerHTML = stops.map((_, i) => `
                <span class="cp-gradient-stop-wrap">
                    <button type="button" class="cp-gradient-stop${i === active ? ' is-active' : ''}" data-stop="${i}"
                            aria-label="Gradient color ${i + 1}" aria-pressed="${i === active}"></button>${stops.length > 2 ? `
                    <button type="button" class="cp-gradient-stop-remove" data-stop-remove="${i}"
                            aria-label="Remove gradient color ${i + 1}">✕</button>` : ''}
                </span>`).join('')
            + (stops.length < GRADIENT_MAX_STOPS
                ? '<button type="button" class="cp-gradient-add" data-stop-add aria-label="Add a color" data-tip="Add a color">＋</button>'
                : '');
        box.querySelectorAll('[data-stop]').forEach((chip, i) => { chip.style.background = stops[i]; });
        paintStrip();
    }

    function edit(i) {
        active = i;
        hexField.value = stops[i];
        hexField.dispatchEvent(new Event('input'));
        draw();
    }

    root.addEventListener('click', (e) => {
        // A click here redraws the chips, so the "clicked outside?" listeners would see
        // a target no longer in the page and close the popup.
        e.stopPropagation();
        const chip = e.target.closest('[data-stop]');
        if (chip) { edit(Number(chip.getAttribute('data-stop'))); return; }
        const remove = e.target.closest('[data-stop-remove]');
        if (remove) {
            stops.splice(Number(remove.getAttribute('data-stop-remove')), 1);
            active = -1;
            draw();
            return;
        }
        if (e.target.closest('[data-stop-add]')) {
            stops.push(stops[stops.length - 1]);
            edit(stops.length - 1);
            return;
        }
        if (e.target.closest('[data-gradient-use]')) onUse(stops.slice());
    });

    draw();
    return {
        pickerChanged(hex) {
            if (active < 0 || !usable(hex)) return;
            stops[active] = hex;
            const chip = box.querySelector(`[data-stop="${active}"]`);
            if (chip) chip.style.background = hex;
            paintStrip();
        },
        // A word's own gradient, shown open, or the default, shut.
        load(colors) {
            const good = Array.isArray(colors) ? colors.filter(usable).slice(0, GRADIENT_MAX_STOPS) : [];
            stops = good.length >= 2 ? good : GRADIENT_START.slice();
            active = -1;
            draw();
            setOpen(good.length >= 2);
        },
    };
}

// The visual colour picker, in place of <input type="color">, which opens the
// system's own dialog and can take the text selection the toolbar is wrapping.
// Drawn with CSS gradients; its colour goes through applyFormat like a preset's.

function hsvToHex(h, s, v) {
    const f = (n) => {
        const k = (n + h / 60) % 6;
        const x = v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
        return Math.round(x * 255).toString(16).padStart(2, '0');
    };
    return `#${f(5)}${f(3)}${f(1)}`;
}

function hexToHsv(hex) {
    const match = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(String(hex || '').trim());
    if (!match) return null;

    let digits = match[1];
    if (digits.length === 3) digits = digits.split('').map(c => c + c).join('');

    const [r, g, b] = [0, 2, 4].map(i => parseInt(digits.slice(i, i + 2), 16) / 255);
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const d = max - min;

    let h = 0;
    if (d !== 0) {
        if (max === r) h = ((g - b) / d) % 6;
        else if (max === g) h = (b - r) / d + 2;
        else h = (r - g) / d + 4;
        h = (h * 60 + 360) % 360;
    }
    return { h, s: max === 0 ? 0 : d / max, v: max };
}

/**
 * A saturation and brightness square, a hue slider and a hex field in
 * `container`. onPick gets the colour chosen; onChange (optional) hears every
 * colour as the picker moves.
 * @since v0.14
 * @watch it looks only inside `container`, so two popups can repeat its ids
 */
function initColorPicker(container, onPick, onChange) {
    const surface = container.querySelector('#cp-surface');
    const surfaceThumb = container.querySelector('#cp-surface-thumb');
    const hue = container.querySelector('#cp-hue');
    const hueThumb = container.querySelector('#cp-hue-thumb');
    const preview = container.querySelector('#cp-preview');
    const hexField = container.querySelector('#cp-hex');
    const apply = container.querySelector('#cp-apply');

    if (!surface || !hue || !hexField || !apply) return;

    const state = { h: 0, s: 0, v: 1 };

    function paint(updateField = true) {
        const hex = hsvToHex(state.h, state.s, state.v);

        surface.style.backgroundColor = `hsl(${state.h}, 100%, 50%)`;
        surfaceThumb.style.left = `${state.s * 100}%`;
        surfaceThumb.style.top = `${(1 - state.v) * 100}%`;
        surfaceThumb.style.backgroundColor = hex;

        hueThumb.style.left = `${(state.h / 360) * 100}%`;
        hue.setAttribute('aria-valuenow', String(Math.round(state.h)));

        preview.style.backgroundColor = hex;
        if (updateField) hexField.value = hex;
        if (onChange) onChange(hex);
    }

    // Pointer events, so a stylus and a finger work too. Pointer capture keeps a
    // drag alive once the pointer leaves the small square.
    function drag(el, onMove) {
        const handle = (event) => {
            const rect = el.getBoundingClientRect();
            // A hidden popup measures 0x0, and 0/0 would make the hex "#NaNNaNNaN".
            if (!rect.width || !rect.height) return;

            const x = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
            const y = Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height));
            onMove(x, y);
            paint();
        };

        el.addEventListener('pointerdown', (event) => {
            // The same guard the toolbar uses to keep the text selection.
            event.preventDefault();

            // The colour first: setPointerCapture throws for a pointer that is not active,
            // and that would end the handler before any colour was applied.
            handle(event);
            try { el.setPointerCapture(event.pointerId); } catch (e) { /* a click, not a drag */ }
        });
        el.addEventListener('pointermove', (event) => {
            if (el.hasPointerCapture && el.hasPointerCapture(event.pointerId)) handle(event);
        });
        el.addEventListener('pointerup', (event) => {
            try { el.releasePointerCapture(event.pointerId); } catch (e) { /* never captured */ }
        });
    }

    drag(surface, (x, y) => { state.s = x; state.v = 1 - y; });
    drag(hue, (x) => { state.h = x * 360; });

    // Without arrow keys the hue could not be reached without a pointer.
    hue.addEventListener('keydown', (event) => {
        const step = event.shiftKey ? 10 : 1;
        if (event.key === 'ArrowLeft') state.h = (state.h - step + 360) % 360;
        else if (event.key === 'ArrowRight') state.h = (state.h + step) % 360;
        else return;
        event.preventDefault();
        paint();
    });

    // A pasted hex drives the square rather than going around it.
    hexField.addEventListener('input', () => {
        const parsed = hexToHsv(hexField.value);
        if (!parsed) return;
        Object.assign(state, parsed);
        paint(false);
    });

    hexField.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        apply.click();
    });

    apply.addEventListener('click', () => {
        const hex = hexToHsv(hexField.value) ? hexField.value.trim() : hsvToHex(state.h, state.s, state.v);
        onPick(hex.startsWith('#') ? hex : `#${hex}`);
    });

    paint();
}

/**
 * The colour popup's preset groups as swatches. `afterFirst` goes between the
 * first group and the second (the gradient row, see its caller).
 * @since v0.13
 */
function colorPresetsHTML(afterFirst = '') {
    return colorPresetGroups().map((group, i) => `
                        <div class="format-color-popup-label">${window.escapeHtml(group.label)}</div>
                        <div class="format-color-presets-row">
                            ${group.swatches.map(swatch => `<button class="color-preset-btn" data-color="${window.escapeHtml(swatch.color)}" style="background: ${swatch.color};" data-tip="${window.escapeHtml(swatch.label)}" aria-label="${window.escapeHtml(swatch.label)}"></button>`).join('')}
                        </div>${i === 0 ? afterFirst : ''}`).join('');
}

// Recent colours: the last ten an editor applied, gradients too, newest first,
// saved per device. A colour with a preset is left out, and using one again
// moves it to the front. Compared once the browser has read both, since the
// presets are hsl() and the picker gives a hex.
const RECENT_COLORS_KEY = 'dsl_recent_colors';
const RECENT_COLORS_MAX = 10;
const STRICT_HEX = /^#[0-9a-f]{6}$/;
let recentColorsMemory = null;   // the list, while storage refuses writes
let colorReader = null;

// The browser's own reading of a colour as #rrggbb. Null for one it cannot
// parse, and for one with transparency, which no picker here makes.
function resolveHex(color) {
    const value = String(color || '').trim();
    if (!SAFE_CSS_COLOR.test(value) || !CSS.supports('color', value)) return null;
    if (!colorReader) colorReader = document.createElement('canvas').getContext('2d');
    if (!colorReader) return null;
    colorReader.fillStyle = value;
    const hex = String(colorReader.fillStyle).toLowerCase();
    return STRICT_HEX.test(hex) ? hex : null;
}

// Arrays of #rrggbb: one colour, or a gradient's stops. Anything else in
// storage was not written here, and is dropped.
function readRecentColors() {
    let list = recentColorsMemory;
    if (!list) {
        try { list = JSON.parse(window.localStorage.getItem(RECENT_COLORS_KEY) || '[]'); }
        catch (e) { list = []; /* blocked or unreadable: nothing recent yet */ }
    }
    if (!Array.isArray(list)) return [];
    return list.filter(entry => Array.isArray(entry) && entry.length >= 1 && entry.length <= GRADIENT_MAX_STOPS
        && entry.every(c => typeof c === 'string' && STRICT_HEX.test(c))).slice(0, RECENT_COLORS_MAX);
}

const sameStops = (a, b) => a.length === b.length && a.every((c, i) => c === b[i]);

function hasPreset(stops) {
    if (stops.length === 1) {
        return colorPresetGroups().some(group => group.swatches.some(s => resolveHex(s.color) === stops[0]));
    }
    return GRADIENT_PRESETS.some(g => sameStops([resolveHex(g.from), resolveHex(g.to)], stops));
}

/**
 * Records colours a popup applied (an array of stops), for the Recent row.
 * @since v1.1
 */
function rememberColors(colors) {
    const stops = (Array.isArray(colors) ? colors : []).map(resolveHex);
    if (!stops.length || stops.length > GRADIENT_MAX_STOPS || stops.includes(null) || hasPreset(stops)) return;
    const list = [stops, ...readRecentColors().filter(entry => !sameStops(entry, stops))].slice(0, RECENT_COLORS_MAX);
    try {
        window.localStorage.setItem(RECENT_COLORS_KEY, JSON.stringify(list));
        recentColorsMemory = null;
    } catch (e) {
        recentColorsMemory = list;   // remembered on this page only
    }
}

/**
 * The Recent row, or "" while nothing is recent. Every value passed STRICT_HEX
 * on its way out of storage, so it is safe in a style attribute.
 * @since v1.1
 */
function recentColorsHTML(withGradients) {
    const entries = readRecentColors().filter(entry => withGradients || entry.length === 1);
    if (!entries.length) return '';
    return `
                        <div class="format-color-popup-label">Recent</div>
                        <div class="format-color-presets-row" data-recent-colors>
                            ${entries.map(entry => (entry.length === 1
                                ? `<button type="button" class="color-preset-btn" data-color="${entry[0]}" style="background: ${entry[0]};" data-tip="${entry[0]}" aria-label="${entry[0]}"></button>`
                                : `<button type="button" class="gradient-preset-btn" data-gradient="${entry.join(',')}" style="background: linear-gradient(90deg, ${entry.join(', ')});" data-tip="Gradient ${entry.join(', ')}" aria-label="Gradient ${entry.join(', ')}"></button>`)).join('')}
                        </div>`;
}

// A Heading Block's optional side bar, in any colour (block.sideBar, drawn by
// page_render.js).
function headingBarRowHTML(block) {
    const bar = typeof window.safeColor === 'function' ? window.safeColor(block.sideBar) : null;
    // safeColor, the renderer's own filter, so the value stays in the attribute.
    return `
                <div class="heading-bar-row">
                    <span class="editor-field-label-sm">Side bar</span>
                    <button type="button" class="heading-bar-swatch${bar ? '' : ' is-none'}" data-heading-bar
                            aria-label="Side bar color" aria-expanded="false"${bar ? ` style="background: ${bar};"` : ''}>${bar ? '' : 'None'}</button>
                </div>`;
}

// The popup behind a colour swatch (a heading's side bar, a folder's colour).
// Made on open and removed on close: its picker repeats the toolbar's ids.
let swatchPopup = null;   // { popup, swatch }

function closeSwatchPopup() {
    if (!swatchPopup) return;
    swatchPopup.swatch.setAttribute('aria-expanded', 'false');
    swatchPopup.popup.remove();
    swatchPopup = null;
}

// Below the swatch, in its row. The same swatch again closes it; onPick gets a
// colour, or null for NONE.
function openSwatchPopup(swatch, noneLabel, onPick) {
    const reopen = !swatchPopup || swatchPopup.popup.parentElement !== swatch.parentElement;
    closeSwatchPopup();
    if (!reopen) return;

    const pick = (color) => {
        closeSwatchPopup();
        if (color) rememberColors([color]);
        onPick(color);
    };
    const popup = document.createElement('div');
    popup.className = 'swatch-popup';
    popup.innerHTML = `
        <button type="button" class="btn-sys btn-sys-regular" data-swatch-none>${window.escapeHtml(noneLabel)}</button>
        <div class="format-color-presets-scroll">${recentColorsHTML(false)}${colorPresetsHTML()}</div>
        <div class="cp-label">Custom</div>
        <div class="cp-surface" id="cp-surface"><div class="cp-thumb" id="cp-surface-thumb"></div></div>
        <div class="cp-hue" id="cp-hue" role="slider" tabindex="0"
             aria-label="Hue" aria-valuemin="0" aria-valuemax="359" aria-valuenow="0">
            <div class="cp-thumb cp-hue-thumb" id="cp-hue-thumb"></div>
        </div>
        <div class="format-color-custom-row">
            <span class="cp-preview" id="cp-preview"></span>
            <input type="text" id="cp-hex" class="cp-hex" value="#ffffff"
                   maxlength="7" spellcheck="false" autocomplete="off" aria-label="Hex color">
            <button type="button" class="btn-sys btn-sys-green cp-apply" id="cp-apply">USE</button>
        </div>`;
    popup.addEventListener('click', (e) => {
        if (e.target.closest('[data-swatch-none]')) { pick(null); return; }
        const preset = e.target.closest('.color-preset-btn');
        if (preset) pick(preset.getAttribute('data-color'));
    });
    swatch.parentElement.appendChild(popup);
    initColorPicker(popup, pick);
    swatchPopup = { popup, swatch };
    swatch.setAttribute('aria-expanded', 'true');
    popup.scrollIntoView({ block: 'nearest' });
}

// A click anywhere else puts it away, and so does Escape, which hands the focus back
// to the swatch.
document.addEventListener('click', (e) => {
    if (swatchPopup && !swatchPopup.popup.contains(e.target) && !e.target.closest('[data-heading-bar], [data-folder-color]')) {
        closeSwatchPopup();
    }
});
document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !swatchPopup) return;
    e.preventDefault();
    e.stopPropagation();
    const swatch = swatchPopup.swatch;
    closeSwatchPopup();
    swatch.focus();
});

function setHeadingBar(index, color) {
    const block = window.getActiveBlocks()[index];
    if (!block || block.type !== 'heading') return;
    if (color) block.sideBar = color;
    else delete block.sideBar;
    renderBlockList();
    updateLivePreview();
}

function openHeadingBarPopup(swatch) {
    const index = parseInt(swatch.closest('.block-card').getAttribute('data-index'), 10);
    openSwatchPopup(swatch, 'NO BAR', color => setHeadingBar(index, color));
}

// Readers never see a folder, but the preview is redrawn anyway: that call is
// what records the change for UNDO and the autosave.
function setFolderColor(name, color) {
    const safe = color ? window.safeColor(color) : null;
    if (color && !safe) return;
    window.setBlockFolderColor(window.getActiveBlocks(), name, safe);
    renderBlockList();
    updateLivePreview();
}

function openFolderColorPopup(swatch, name) {
    openSwatchPopup(swatch, 'NO COLOR', color => setFolderColor(name, color));
}
