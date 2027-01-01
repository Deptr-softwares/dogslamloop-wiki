/**
 * The video player's controls: play, the sound, the bar, a frame counter, a button each
 * way to move one frame, Repeat and the speed. Loaded the first time a player is on the
 * page (page_render.js draws the clip and the row these go in).
 * @since v0.15 as part of description.js, its own file v1.4
 * @touches [data-wiki-player] (wikiVideoPlayerHTML) and ensurePlayerSource, both in
 *   page_render.js; player.paintInputs, set by clip_inputs.js; the speed is a
 *   select.editor-select, which site_utils.js draws as the site's dropdown
 * @see docs/character-page.md
 */
(function () {
    'use strict';

    // A clip is counted in the game's frames, 60 a second, as the frame data is, whatever
    // rate the clip itself was recorded at.
    const FPS = 60;
    const SPEEDS = [0.25, 0.5, 0.75, 1, 1.5, 2];
    // The bar's keys: an arrow is one frame, Home and End the first and the last.
    const KEYS = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, Home: -Infinity, End: Infinity };

    /** An element with its attributes and children, for the files that add to the player. */
    window.makePlayerPart = (tag, attrs = {}, ...children) => {
        const el = document.createElement(tag);
        Object.entries(attrs).forEach(([name, value]) => el.setAttribute(name, value));
        el.append(...children);
        return el;
    };
    const make = window.makePlayerPart;

    /** The frame a clip is on, and how many it has (0 until it is known). */
    window.clipFrame = (video) => Math.floor(video.currentTime * FPS + 0.01);
    window.clipLength = (video) => (isFinite(video.duration) ? Math.floor(video.duration * FPS) : 0);

    /**
     * Puts a clip on one of its frames: in the middle of it, so rounding never shows the
     * one before. The bar, the counter and the inputs go there at once, ahead of the
     * picture.
     * @returns {boolean} whether it seeks: when the clip is on that frame already it
     *   does not, and no seeked event comes
     * @watch Chromium sends a clip asked for the time it is already on, on its last
     *   frame, to its end, and with Repeat on to its first frame
     */
    window.showClipFrame = function (video, frame) {
        const last = Math.max(0, window.clipLength(video) - 1);
        const time = (Math.max(0, Math.min(last, frame)) + 0.5) / FPS;
        // A millisecond is well inside a frame, and covers how the browser rounds the time.
        const moves = video.seeking || Math.abs(video.currentTime - time) > 0.001;
        if (moves) video.currentTime = time;
        const player = video.closest('[data-wiki-player]');
        if (player && player.paintProgress) player.paintProgress();
        return moves;
    };

    const glyph = (name) => make('span', { class: name, 'aria-hidden': 'true' });
    function control(attrs, act, ...children) {
        const button = make('button', { type: 'button', ...attrs, class: `wiki-player-btn ${attrs.class || ''}`.trim() }, ...children);
        button.addEventListener('click', act);
        return button;
    }

    /** Builds a player's controls into its row, once. */
    window.dressPlayer = function (player) {
        if (player.paintProgress) return;
        const video = player.querySelector('video');
        const row = player.querySelector('.wiki-player-controls');
        if (!video || !row) return;
        // On from the start: most clips are a few seconds long.
        video.loop = true;
        let aimed = null;       // where the bar was pressed before the clip's length was known

        const ensureSource = () => window.ensurePlayerSource(video);
        // preload="none" fetches nothing until the reader plays, so on its own the length
        // would never arrive. This is the smallest request that brings it.
        function askForLength() {
            if (video.preload === 'metadata' || video.preload === 'auto') return;
            video.preload = 'metadata';
            video.load();
        }

        const toggle = control({ class: 'wiki-player-toggle', 'data-player-toggle': '' }, () => {
            ensureSource();
            if (video.paused || video.ended) video.play().catch(() => { /* the reader can press it again */ });
            else video.pause();
        }, glyph('wiki-player-glyph'));

        const mute = control({ class: 'wiki-player-mute', 'data-player-mute': '' }, () => {
            // Unmuting a clip whose volume went to zero elsewhere restores a level too, or
            // the button appears to do nothing.
            video.muted = !(video.muted || video.volume === 0);
            if (!video.muted && video.volume === 0) video.volume = 1;
            // Now as well as on volumechange, which a clip that starts loading drops.
            paintSound();
        }, glyph('wiki-player-sound'));

        const fill = make('div', { class: 'wiki-player-fill', 'data-player-fill': '' });
        const track = make('div', {
            class: 'wiki-player-track', 'data-player-track': '', role: 'slider', tabindex: '0',
            'aria-label': 'Seek', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': '0',
        }, fill);
        track.addEventListener('click', (e) => {
            const box = track.getBoundingClientRect();
            if (box.width <= 0) return;
            const ratio = Math.max(0, Math.min(1, (e.clientX - box.left) / box.width));
            ensureSource();
            // Pressing the bar of a clip not opened yet did nothing while its length was
            // unknown: the place is kept until that arrives.
            if (!window.clipLength(video)) { aimed = ratio; askForLength(); return; }
            video.currentTime = ratio * video.duration;
            player.paintProgress();
        });

        // It stops the clip: one frame forward in a playing one shows nothing.
        function step(frames) {
            ensureSource();
            if (!window.clipLength(video)) { askForLength(); return; }
            video.pause();
            window.showClipFrame(video, window.clipFrame(video) + frames);
        }
        track.addEventListener('keydown', (e) => {
            if (!Object.prototype.hasOwnProperty.call(KEYS, e.key) || e.ctrlKey || e.metaKey || e.altKey) return;
            e.preventDefault();
            step(KEYS[e.key]);
        });
        const stepper = (frames, name) => control({ 'data-player-step': frames, 'aria-label': name }, () => step(frames), glyph('wiki-player-step-glyph'));

        const count = make('span', { class: 'wiki-player-count', 'data-player-count': '' }, '');
        const repeat = control({ class: 'wiki-player-word', 'aria-pressed': 'true' }, () => {
            video.loop = !video.loop;
            repeat.setAttribute('aria-pressed', String(video.loop));
        }, 'Repeat');

        const speed = make('select', { class: 'editor-select wiki-player-speed', 'data-player-speed': '', 'aria-label': 'Speed' },
            ...SPEEDS.map(s => make('option', { value: s, ...(s === 1 ? { selected: '' } : {}) }, `${s}x`)));
        // defaultPlaybackRate too: loading a source puts playbackRate back to it.
        speed.addEventListener('change', () => {
            video.defaultPlaybackRate = video.playbackRate = Number(speed.value);
            // The slowest speed: the Slow Motion badge (site_account.js).
            if (video.playbackRate === SPEEDS[0] && window.earnBadge) window.earnBadge('slow-motion');
        });

        // Ahead of what an editor's page has put there (Edit inputs).
        row.prepend(toggle, mute, track, count, stepper(-1, 'Back one frame'), stepper(1, 'Forward one frame'), repeat, speed);

        // --- What they show ---

        const paintState = () => {
            const playing = !video.paused && !video.ended;
            player.classList.toggle('is-playing', playing);
            toggle.setAttribute('aria-label', playing ? 'Pause' : 'Play');
        };
        const paintSound = () => {
            // Volume 0 counts as muted: a button that says "Unmute" on a silent clip is wrong.
            const silent = video.muted || video.volume === 0;
            player.classList.toggle('is-muted', silent);
            mute.setAttribute('aria-label', silent ? 'Unmute' : 'Mute');
        };
        const counted = count.firstChild;
        player.paintProgress = () => {
            const [frame, length] = [window.clipFrame(video), window.clipLength(video)];
            // A clip still loading has no length, and a width of "NaN%" would leave the bar
            // wherever it was.
            const part = length ? Math.max(0, Math.min(100, video.currentTime / video.duration * 100)) : 0;
            fill.style.width = `${part}%`;
            // The text node's own data: a new node every frame would wake every observer.
            counted.data = `frame ${frame} / ${length}`;
            track.setAttribute('aria-valuenow', String(Math.round(part)));
            track.setAttribute('aria-valuetext', `frame ${frame} of ${length}`);
            if (player.paintInputs) player.paintInputs(frame);
        };

        // While it plays, every frame: timeupdate comes about four times a second. One loop,
        // however often it is paused and played.
        let following = false;
        const follow = () => {
            following = !video.paused && player.isConnected;
            if (!following) return;
            player.paintProgress();
            requestAnimationFrame(follow);
        };

        ['play', 'pause', 'ended'].forEach(type => video.addEventListener(type, paintState));
        video.addEventListener('play', () => { if (!following) follow(); });
        video.addEventListener('volumechange', paintSound);
        ['timeupdate', 'loadedmetadata', 'durationchange', 'seeked'].forEach(type => video.addEventListener(type, () => {
            if (aimed !== null && window.clipLength(video)) {
                video.currentTime = aimed * video.duration;
                aimed = null;
            }
            player.paintProgress();
        }));
        // It may have been playing since before this file came.
        paintState();
        paintSound();
        player.paintProgress();
        follow();
    };
})();
