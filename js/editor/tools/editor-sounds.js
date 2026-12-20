/**
 * The editors' sounds, and their part of Config: three sets, and for each action its own
 * pick or none. Loaded only on a device that switched them on.
 * @since v1.4
 * @touches window.editorConfig (sounds, soundVolume, soundSet, soundPicks), the Web Audio
 *   API
 * @watch there are no sound files: each is a few oscillators and a burst of noise. The
 *   editors say what happened with window.editorSound?.('drop'), which is not there while
 *   the sounds were never on. Typing and ticking are heard here, for every field and box
 *   of the page at once.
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

    // A browser lets a page make sound once somebody has pressed something on it, and every
    // sound here follows a press.
    function now() {
        if (!audio) {
            audio = new AudioContext();
            out = audio.createGain();
            out.connect(audio.destination);
        }
        audio.resume();
        // Squared, since loudness is heard on a curve.
        out.gain.value = (config.get('soundVolume') / 100) ** 2;
        return audio.currentTime + 0.005;
    }

    // One voice sliding from one pitch to another and fading over `time` seconds.
    function tone(shape, from, to, time, loud, after = 0, cut = 0) {
        const at = now() + after;
        const voice = audio.createOscillator();
        const fade = audio.createGain();
        voice.type = shape;
        voice.frequency.setValueAtTime(from, at);
        voice.frequency.exponentialRampToValueAtTime(to, at + time);
        fade.gain.setValueAtTime(0, at);
        fade.gain.linearRampToValueAtTime(loud, at + 0.004);
        fade.gain.exponentialRampToValueAtTime(0.0001, at + time);
        if (cut) {
            const dull = audio.createBiquadFilter();
            dull.type = 'lowpass';
            dull.frequency.value = cut;
            voice.connect(dull).connect(fade);
        } else voice.connect(fade);
        fade.connect(out);
        voice.start(at);
        voice.stop(at + time + 0.02);
    }

    // A burst of noise through one band: a key, a tap, a brush.
    function tap(band, width, time, loud, after = 0) {
        const at = now() + after;
        const length = Math.ceil(audio.sampleRate * time);
        const noise = audio.createBuffer(1, length, audio.sampleRate);
        const samples = noise.getChannelData(0);
        for (let i = 0; i < length; i++) samples[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 3;
        const voice = audio.createBufferSource();
        const pass = audio.createBiquadFilter();
        const fade = audio.createGain();
        voice.buffer = noise;
        pass.type = 'bandpass';
        pass.frequency.value = band;
        pass.Q.value = width;
        fade.gain.value = loud;
        voice.connect(pass).connect(fade).connect(out);
        voice.start(at);
    }

    const between = (low, high) => low + Math.random() * (high - low);
    const tune = (shape, notes, time, loud, step, cut) => notes.forEach((note, i) => tone(shape, note, note, time, loud, i * step, cut));

    // Each set has a sound for every action.
    const SETS = {
        soft: {
            label: 'Soft',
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
        keyboard: {
            label: 'Keyboard',
            type: () => { tap(between(1700, 2400), 1.2, 0.03, 0.7); tone('sine', 170, 90, 0.035, 0.18); },
            add: () => { tap(1200, 1.5, 0.04, 0.8); tap(2600, 2, 0.05, 0.6, 0.06); },
            lift: () => tap(3000, 1, 0.05, 0.5),
            drop: () => { tap(500, 1, 0.07, 1.2); tone('sine', 120, 60, 0.09, 0.5); },
            delete: () => tap(900, 0.6, 0.16, 0.8),
            undo: () => { tap(2000, 2, 0.03, 0.6); tap(1400, 2, 0.03, 0.6, 0.05); },
            tick: () => { tap(3400, 3, 0.02, 0.9); tap(2200, 3, 0.02, 0.6, 0.035); },
            tab: () => tap(1600, 2, 0.035, 0.6),
            saved: () => { tap(1400, 2, 0.04, 0.8); tap(2200, 2, 0.04, 0.8, 0.07); tone('sine', 880, 880, 0.16, 0.14, 0.1); },
            sent: () => { [0, 0.06, 0.12].forEach((after, i) => tap(1200 + i * 700, 2, 0.04, 0.8, after)); tone('sine', 988, 988, 0.4, 0.18, 0.18); },
            wrong: () => { tap(350, 1, 0.09, 1.2); tap(280, 1, 0.09, 1.2, 0.11); },
        },
        arcade: {
            label: 'Arcade',
            type: () => tone('square', between(520, 600), 480, 0.028, 0.06, 0, 3000),
            add: () => { tone('square', 440, 440, 0.05, 0.1, 0, 4000); tone('square', 880, 880, 0.08, 0.1, 0.05, 4000); },
            lift: () => tone('square', 330, 660, 0.07, 0.09, 0, 4000),
            drop: () => tone('triangle', 300, 80, 0.12, 0.45),
            delete: () => tone('sawtooth', 520, 70, 0.2, 0.11, 0, 2600),
            undo: () => { tone('square', 660, 660, 0.035, 0.08, 0, 4000); tone('square', 520, 520, 0.05, 0.08, 0.04, 4000); },
            tick: () => tone('square', 988, 1319, 0.06, 0.07, 0, 5000),
            tab: () => tone('square', 700, 700, 0.03, 0.06, 0, 4000),
            saved: () => tune('square', [660, 880], 0.09, 0.09, 0.08, 4500),
            sent: () => tune('square', [523, 659, 784, 1047, 1319], 0.11, 0.09, 0.07, 5000),
            wrong: () => { tone('square', 196, 185, 0.12, 0.12, 0, 2000); tone('square', 147, 139, 0.18, 0.12, 0.12, 2000); },
        },
    };

    // An action's own pick, or the set's; 'off' is in no set.
    function play(action) {
        const set = SETS[(config.get('soundPicks') || {})[action] || config.get('soundSet')];
        if (set) set[action]();
    }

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
            row('Set', picker('Set', SET_OPTIONS, config.get('soundSet'), (id) => { config.set('soundSet', id); play('add'); })),
            ...Object.entries(ACTIONS).map(([action, name]) => {
                const listen = make('button', { type: 'button', class: 'btn-sys btn-sys-regular', 'aria-label': `Play ${name}`, 'data-tip': 'Play' }, '▶');
                listen.addEventListener('click', () => play(action));
                const pick = picker(name, [['', 'The set\'s'], ...SET_OPTIONS, ['off', 'Off']], (config.get('soundPicks') || {})[action] || '', (id) => {
                    const picks = { ...config.get('soundPicks'), [action]: id };
                    if (!id) delete picks[action];
                    config.set('soundPicks', picks);
                    play(action);
                });
                return row(name, pick, listen);
            }));
    };
})();
