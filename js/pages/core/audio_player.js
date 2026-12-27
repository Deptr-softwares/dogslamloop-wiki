/**
 * The Audio Block's player: play, the waveform as its bar, the time, the speed and the
 * sound, in the shape of a Discord voice message. Loaded the first time an Audio Block is
 * on the page (page_render.js draws the file, its bars and the row these go in).
 * @since v1.4
 * @touches [data-wiki-audio] (wikiAudioPlayerHTML, page_render.js); the video player's
 *   button look and glyphs (video-player.css)
 * @watch one Audio Block plays at a time. The file downloads nothing until it plays, so
 *   pressing the waveform first asks only for its length.
 * @see docs/block-editor.md
 */
(function () {
    'use strict';

    const SPEEDS = [1, 1.5, 2];
    // An arrow key on the waveform moves this many seconds.
    const STEP_SECONDS = 5;
    const KEYS = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 };

    const make = (tag, attrs = {}, ...children) => {
        const el = document.createElement(tag);
        Object.entries(attrs).forEach(([name, value]) => el.setAttribute(name, value));
        el.append(...children);
        return el;
    };
    const glyph = (name) => make('span', { class: name, 'aria-hidden': 'true' });
    function control(cls, label, act, ...children) {
        const button = make('button', { type: 'button', class: `wiki-player-btn ${cls}`, 'aria-label': label }, ...children);
        button.addEventListener('click', act);
        return button;
    }
    const clock = (seconds) => {
        const s = Math.max(0, Math.floor(Number(seconds) || 0));
        return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    };

    // One at a time: a second Audio Block starting stops the first.
    document.addEventListener('play', (e) => {
        if (!(e.target instanceof HTMLAudioElement) || !e.target.closest('[data-wiki-audio]')) return;
        document.querySelectorAll('[data-wiki-audio] audio').forEach((other) => {
            if (other !== e.target && !other.paused) other.pause();
        });
    }, true);

    /** Builds an Audio Block's controls into its row, once. */
    window.dressAudioPlayer = function (box) {
        if (box.dataset.dressed) return;
        const audio = box.querySelector('audio');
        const row = box.querySelector('.wiki-audio-controls');
        const wave = box.querySelector('.wiki-audio-wave');
        if (!audio || !row || !wave) return;
        box.dataset.dressed = 'true';

        const saved = Number(row.dataset.duration) || 0;
        const length = () => (isFinite(audio.duration) && audio.duration > 0 ? audio.duration : saved);
        let aimed = null;   // where the waveform was pressed before the length was known

        const toggle = control('wiki-audio-toggle', 'Play', () => {
            if (audio.paused || audio.ended) audio.play().catch(() => { /* the reader can press it again */ });
            else audio.pause();
        }, glyph('wiki-player-glyph'));

        const time = make('span', { class: 'wiki-audio-time' }, clock(saved));

        const speed = control('wiki-player-word wiki-audio-speed', 'Speed', () => {
            const next = SPEEDS[(SPEEDS.indexOf(audio.playbackRate) + 1) % SPEEDS.length];
            // defaultPlaybackRate too: loading the file puts playbackRate back to it.
            audio.defaultPlaybackRate = audio.playbackRate = next;
            speed.textContent = `${next}X`;
        }, '1X');

        const mute = control('wiki-player-mute', 'Mute', () => {
            audio.muted = !(audio.muted || audio.volume === 0);
            if (!audio.muted && audio.volume === 0) audio.volume = 1;
            paintSound();
        }, glyph('wiki-player-sound'));
        const volume = make('input', { type: 'range', class: 'wiki-audio-volume', min: '0', max: '1', step: '0.05', 'aria-label': 'Volume' });
        volume.value = String(audio.volume);
        volume.addEventListener('input', () => {
            audio.volume = Number(volume.value);
            audio.muted = audio.volume === 0;
        });

        wave.setAttribute('role', 'slider');
        wave.setAttribute('tabindex', '0');
        wave.setAttribute('aria-label', 'Seek');
        wave.setAttribute('aria-valuemin', '0');
        wave.setAttribute('aria-valuemax', '100');

        // A place, from 0 to 1. Before the file's length is known, it is kept until it is.
        function seek(ratio) {
            const where = Math.max(0, Math.min(1, ratio));
            if (!(isFinite(audio.duration) && audio.duration > 0)) {
                aimed = where;
                if (audio.preload !== 'metadata' && audio.preload !== 'auto') {
                    audio.preload = 'metadata';
                    audio.load();
                }
                return;
            }
            audio.currentTime = where * audio.duration;
            paint();
        }
        wave.addEventListener('click', (e) => {
            const rect = wave.getBoundingClientRect();
            if (rect.width > 0) seek((e.clientX - rect.left) / rect.width);
        });
        wave.addEventListener('keydown', (e) => {
            const total = length();
            if (e.ctrlKey || e.metaKey || e.altKey || !total) return;
            let at = null;
            if (Object.prototype.hasOwnProperty.call(KEYS, e.key)) at = (audio.currentTime + KEYS[e.key] * STEP_SECONDS) / total;
            else if (e.key === 'Home') at = 0;
            else if (e.key === 'End') at = 1;
            if (at === null) return;
            e.preventDefault();
            seek(at);
        });

        // The volume opens over the speaker, as a voice message's does, so the waveform keeps
        // the room.
        const sound = make('span', { class: 'wiki-audio-sound' }, mute, volume);
        row.prepend(toggle);
        row.append(time, speed, sound);

        // --- What they show ---

        function paint() {
            const total = length();
            const part = total ? Math.max(0, Math.min(100, audio.currentTime / total * 100)) : 0;
            wave.style.setProperty('--played', `${part}%`);
            wave.setAttribute('aria-valuenow', String(Math.round(part)));
            wave.setAttribute('aria-valuetext', `${clock(audio.currentTime)} of ${clock(total)}`);
            // The length while it waits at the start, as a voice message shows it; where it is once moving.
            time.textContent = audio.paused && audio.currentTime === 0 ? clock(total) : clock(audio.currentTime);
        }
        function paintState() {
            const playing = !audio.paused && !audio.ended;
            box.classList.toggle('is-playing', playing);
            toggle.setAttribute('aria-label', playing ? 'Pause' : 'Play');
        }
        function paintSound() {
            const silent = audio.muted || audio.volume === 0;
            box.classList.toggle('is-muted', silent);
            mute.setAttribute('aria-label', silent ? 'Unmute' : 'Mute');
            volume.value = String(audio.muted ? 0 : audio.volume);
        }

        let following = false;
        const follow = () => {
            following = !audio.paused && box.isConnected;
            if (!following) return;
            paint();
            requestAnimationFrame(follow);
        };

        ['play', 'pause'].forEach(type => audio.addEventListener(type, paintState));
        audio.addEventListener('play', () => { if (!following) follow(); });
        // Back to the start when it ends, ready to play again.
        audio.addEventListener('ended', () => {
            audio.currentTime = 0;
            paintState();
            paint();
        });
        audio.addEventListener('volumechange', paintSound);
        ['timeupdate', 'loadedmetadata', 'durationchange', 'seeked'].forEach(type => audio.addEventListener(type, () => {
            if (aimed !== null && isFinite(audio.duration) && audio.duration > 0) {
                audio.currentTime = aimed * audio.duration;
                aimed = null;
            }
            paint();
        }));

        paintState();
        paintSound();
        paint();
    };
})();
