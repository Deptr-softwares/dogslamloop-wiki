/**
 * The editors' sounds, and their part of Config: the owner's sets, each a folder of
 * files, and Claudism, made in the browser; and for each action its own pick or none.
 * Loaded only on a device that switched them on.
 * @since v1.4
 * @touches window.editorConfig (sounds, soundVolume, soundSet, soundPicks), the Web Audio
 *   API, medias/sounds/<set>/<action>.wav
 * @watch a set's files are fetched once, the first time it is wanted, and an action whose
 *   file is missing stays silent. Claudism has no files: each sound is a few oscillators.
 *   A pick saved for a set that is gone falls back to the set, and a set that is gone to
 *   the default. The editors say what happened with window.editorSound?.('drop'), which
 *   is not there while the sounds were never on. Typing and ticking are heard here, for
 *   every field and box of the page at once.
 * @see docs/editor.md
 */
(function () {
    'use strict';

    const config = window.editorConfig;
    const ACTIONS = {
        type: 'Typing', add: 'Add a Block', lift: 'Pick up', drop: 'Drop', delete: 'Delete', undo: 'Undo / Redo',
        tick: 'Tick a box', tab: 'Change tab', saved: 'Saved', sent: 'Submitted', wrong: 'Something went wrong',
    };

    // --- Making a sound ---

    let audio = null;
    let out = null;

    // Made before any press, to decode the files into: it stays silent until resumed.
    function context() {
        if (!audio) {
            audio = new AudioContext();
            out = audio.createGain();
            out.connect(audio.destination);
        }
        return audio;
    }

    // A browser lets a page make sound once somebody has pressed something on it, and every
    // sound here follows a press.
    function now() {
        context().resume();
        // Squared, since loudness is heard on a curve.
        out.gain.value = (config.get('soundVolume') / 100) ** 2;
        return audio.currentTime + 0.005;
    }

    // One voice sliding from one pitch to another and fading over `time` seconds.
    function tone(shape, from, to, time, loud, after = 0) {
        const at = now() + after;
        const voice = audio.createOscillator();
        const fade = audio.createGain();
        voice.type = shape;
        voice.frequency.setValueAtTime(from, at);
        voice.frequency.exponentialRampToValueAtTime(to, at + time);
        fade.gain.setValueAtTime(0, at);
        fade.gain.linearRampToValueAtTime(loud, at + 0.004);
        fade.gain.exponentialRampToValueAtTime(0.0001, at + time);
        voice.connect(fade).connect(out);
        voice.start(at);
        voice.stop(at + time + 0.02);
    }

    const between = (low, high) => low + Math.random() * (high - low);
    const tune = (shape, notes, time, loud, step) => notes.forEach((note, i) => tone(shape, note, note, time, loud, i * step));

    // A set's file, decoded once; null when it cannot be had.
    const decoded = new Map();
    function fileOf(folder, action) {
        const key = `${folder}/${action}`;
        if (!decoded.has(key)) {
            const url = `${window.getRootPath()}medias/sounds/${folder}/${action}.wav`;
            decoded.set(key, fetch(url)
                .then(response => (response.ok ? response.arrayBuffer() : Promise.reject(new Error(`HTTP ${response.status}`))))
                .then(data => context().decodeAudioData(data))
                .catch((err) => {
                    // Silent for this action, said once in the console.
                    console.warn(`[Sounds] ${key} did not load:`, err.message);
                    return null;
                }));
        }
        return decoded.get(key);
    }
    function playFile(folder, action) {
        const at = now();
        fileOf(folder, action).then((buffer) => {
            if (!buffer) return;
            const voice = audio.createBufferSource();
            voice.buffer = buffer;
            voice.connect(out);
            voice.start(Math.max(at, audio.currentTime));
        });
    }

    // Each set has a sound for every action: the owner's as files in their folder, the
    // first of them the default (editorConfig's DEFAULTS.soundSet), and Claudism made
    // here. Claudism keeps the key it had as Soft, so a device that picked it keeps it.
    const SETS = {
        kagioto: { label: 'Kagioto', folder: 'Kagioto' },
        fawn: { label: 'Fawn', folder: 'Fawn' },
        soft: {
            label: 'Claudism',
            type: () => tone('sine', between(300, 360), 180, 0.05, 0.16),
            add: () => { tone('sine', 420, 420, 0.1, 0.25); tone('sine', 630, 630, 0.16, 0.22, 0.06); },
            lift: () => tone('sine', 300, 420, 0.08, 0.22),
            drop: () => tone('sine', 260, 130, 0.12, 0.4),
            delete: () => tone('sine', 360, 120, 0.2, 0.3),
            undo: () => tone('sine', 500, 380, 0.09, 0.22),
            tick: () => tone('sine', 700, 760, 0.06, 0.18),
            tab: () => tone('sine', 480, 520, 0.05, 0.14),
            saved: () => tune('sine', [523, 659, 784], 0.18, 0.2, 0.07),
            sent: () => tune('sine', [523, 659, 784, 1047], 0.3, 0.22, 0.09),
            wrong: () => { tone('sine', 240, 220, 0.16, 0.3); tone('sine', 190, 170, 0.2, 0.3, 0.12); },
        },
    };

    const chosenSet = () => (SETS[config.get('soundSet')] ? config.get('soundSet') : config.DEFAULTS.soundSet);
    // An action's own pick, '' for the set's, or 'off'.
    const pickOf = (action) => {
        const pick = (config.get('soundPicks') || {})[action];
        return pick === 'off' || SETS[pick] ? pick : '';
    };
    function setFor(action) {
        const pick = pickOf(action);
        return pick === 'off' ? null : SETS[pick || chosenSet()];
    }

    function play(action) {
        const set = setFor(action);
        if (!set) return;
        if (set.folder) playFile(set.folder, action);
        else set[action]();
    }

    // The files of what is picked now, fetched ahead of the first press.
    function fetchPicked() {
        Object.keys(ACTIONS).forEach((action) => {
            const set = setFor(action);
            if (set && set.folder) fileOf(set.folder, action);
        });
    }
    fetchPicked();

    /** Plays the sound of what just happened (one of ACTIONS), while the sounds are on. */
    window.editorSound = function (action) {
        if (config.get('sounds')) play(action);
    };

    // --- What every field and box does ---

    let lastKey = 0;
    document.addEventListener('input', (e) => {
        if (!/^(insert|delete)/.test(e.inputType || '') || !e.target.matches('textarea, input')) return;
        // A key held down is a purr, not a buzz.
        if (e.timeStamp - lastKey < 40) return;
        lastKey = e.timeStamp;
        window.editorSound('type');
    }, true);
    document.addEventListener('change', (e) => {
        if (e.target.matches('input[type="checkbox"]')) window.editorSound('tick');
    }, true);

    // --- Its part of Config ---

    const make = (tag, attrs = {}, text = '') => {
        const el = document.createElement(tag);
        Object.entries(attrs).forEach(([name, value]) => el.setAttribute(name, value));
        if (text) el.textContent = text;
        return el;
    };
    const picker = (label, options, value, onPick) => {
        const select = make('select', { class: 'editor-select', 'aria-label': label });
        select.append(...options.map(([id, name]) => new Option(name, id)));
        select.value = value;
        select.addEventListener('change', () => onPick(select.value));
        return select;
    };
    const SET_OPTIONS = Object.entries(SETS).map(([id, set]) => [id, set.label]);

    /**
     * Draws the volume, the set and each action's own pick into host.
     * @since v1.4
     */
    window.drawEditorSounds = function (host) {
        const volume = make('input', { type: 'range', min: '0', max: '100', step: '5', 'aria-label': 'Volume' });
        volume.value = config.get('soundVolume');
        volume.addEventListener('input', () => config.set('soundVolume', Number(volume.value)));
        // Heard once it is let go.
        volume.addEventListener('change', () => play('add'));

        const row = (name, ...controls) => {
            const el = make('div', { class: 'config-word-main' });
            el.append(make('span', { class: 'config-option-hint config-word-text' }, name), ...controls);
            return el;
        };
        host.replaceChildren(
            row('Volume', volume),
            row('Set', picker('Set', SET_OPTIONS, chosenSet(), (id) => { config.set('soundSet', id); fetchPicked(); play('add'); })),
            ...Object.entries(ACTIONS).map(([action, name]) => {
                const listen = make('button', { type: 'button', class: 'btn-sys btn-sys-regular', 'aria-label': `Play ${name}`, 'data-tip': 'Play' }, '▶');
                listen.addEventListener('click', () => play(action));
                const pick = picker(name, [['', 'The set\'s'], ...SET_OPTIONS, ['off', 'Off']], pickOf(action), (id) => {
                    const picks = { ...config.get('soundPicks'), [action]: id };
                    if (!id) delete picks[action];
                    config.set('soundPicks', picks);
                    play(action);
                });
                return row(name, pick, listen);
            }));
    };
})();
