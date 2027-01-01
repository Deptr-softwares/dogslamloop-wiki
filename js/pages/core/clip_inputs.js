/**
 * The input indicator in the video pop-up: the keys a clip uses, lit while they are
 * pressed, the last few presses, and every input in order, each a way to its moment.
 * Loaded the first time a clip that has inputs opens.
 * @since v1.4
 * @touches desc_data.clipInputs, { <clip address>: [[key, start, end], ...] } in frames,
 *   60 a second; INPUT_SLOT_IDS (input_slots.js); video_player.js, which loads with it:
 *   makePlayerPart, showClipFrame, and player.paintInputs, called with each frame shown;
 *   localStorage dsl_clip_inputs, 'off' once a reader hides the indicator
 * @watch a clip's inputs are contributor data: readClipInputs drops what is not a key,
 *   and everything is drawn as text
 * @see docs/character-page.md
 */
(function () {
    'use strict';

    /** The keys an input can be, in the order they are drawn: the ten slots, Awakening and the four that walk. */
    window.CLIP_KEYS = Object.freeze([...window.INPUT_SLOT_IDS, 'G', 'W', 'A', 'S', 'D']);
    window.CLIP_INPUT_LIMIT = 500;

    const STORE = 'dsl_clip_inputs';
    const HISTORY_ROWS = 6;
    // In frames. Two presses this close, the second while the first is down, are one step
    // of the Route (Space + M1). A press shorter than HELD is a tap, and its length unsaid.
    const TOGETHER = 6;
    const HELD = 20;

    // Asked for when it is used: the two files load together, in either order.
    const make = (...part) => window.makePlayerPart(...part);

    /** A clip's stored inputs as they can be drawn: known keys, whole frames, by their start. */
    window.readClipInputs = (list) => (Array.isArray(list) ? list : [])
        .filter(i => Array.isArray(i) && window.CLIP_KEYS.includes(i[0])
            && Number.isInteger(i[1]) && Number.isInteger(i[2]) && i[1] >= 0 && i[2] > i[1])
        .slice(0, window.CLIP_INPUT_LIMIT)
        .map(([key, start, end]) => [key, start, end])
        .sort((a, b) => a[1] - b[1]);

    /** A key as a keycap in its input's colour. */
    window.clipKeycap = (key, tag = 'span') => make(tag, { class: 'clip-key', 'data-key': key }, key);

    const usedKeys = (inputs) => window.CLIP_KEYS.filter(key => inputs.some(i => i[0] === key));

    // Storage can be refused (a private window): the indicator then shows every time.
    const isOff = () => { try { return localStorage.getItem(STORE) === 'off'; } catch (e) { return false; } };
    const remember = (off) => { try { localStorage.setItem(STORE, off ? 'off' : 'on'); } catch (e) { /* not kept */ } };

    function buildRoute(inputs, video) {
        const steps = [];
        inputs.forEach((input) => {
            const step = steps[steps.length - 1];
            if (step && input[1] - step[0][1] < TOGETHER && input[1] < step[0][2]) step.push(input);
            else steps.push([input]);
        });
        const caps = [];
        const buttons = steps.map((step) => {
            const button = make('button', { type: 'button', class: 'clip-step' });
            step.forEach((input, i) => {
                const cap = window.clipKeycap(input[0]);
                caps.push([cap, input]);
                button.append(...(i ? ['+'] : []), cap);
            });
            const held = Math.max(...step.map(i => i[2] - i[1]));
            if (held >= HELD) button.append(make('small', {}, `held ${held}f`));
            button.addEventListener('click', () => window.showClipFrame(video, step[0][1]));
            return button;
        });
        const route = make('div', { class: 'clip-route', role: 'group', 'aria-label': 'Inputs, in order' }, ...buttons);
        let shown = null;
        const paint = (frame) => {
            // Filled on the frames its key is down, as on the video and in History; the
            // step on screen is outlined until the next one starts.
            caps.forEach(([cap, [, start, end]]) => cap.classList.toggle('is-down', start <= frame && frame < end));
            const now = steps.findLastIndex(step => step[0][1] <= frame);
            if (now === shown) return;
            shown = now;
            buttons.forEach((button, i) => {
                button.classList.toggle('is-past', i < now);
                if (i === now) button.setAttribute('aria-current', 'step');
                else button.removeAttribute('aria-current');
            });
            // A long route scrolls in its own box: scrollIntoView would move the page too.
            const at = buttons[Math.max(0, now)];
            route.scrollTop = at.offsetTop - (route.clientHeight - at.offsetHeight) / 2;
        };
        return { route, paint };
    }

    function buildHistory(inputs, stage, keys) {
        const history = make('div', { class: 'clip-history', 'aria-hidden': 'true' });
        let shown = '';
        const paint = (frame) => {
            const past = inputs.filter(i => i[1] <= frame).slice(-HISTORY_ROWS)
                .map(([key, start, end]) => ({ key, down: frame < end, held: Math.min(frame, end) - start }));
            const now = JSON.stringify(past);
            if (now === shown) return;
            shown = now;
            const rows = past.map(({ key, down, held }) => {
                const cap = window.clipKeycap(key);
                cap.classList.toggle('is-down', down);
                return make('div', {}, cap, ...(held >= HELD ? [make('small', {}, `${held}f`)] : []));
            });
            history.replaceChildren(...rows);
            // As many as fit over the keys, the oldest going first.
            const room = stage.clientHeight - keys.offsetHeight - 2 * history.offsetTop;
            while (history.childElementCount > 1 && history.offsetHeight > room) history.firstChild.remove();
        };
        return { history, paint };
    }

    /**
     * Puts the indicator on a player, in place of any it has, or takes it off when the
     * list is empty.
     * @since v1.4
     */
    window.showClipInputs = function (player, list) {
        player.querySelectorAll('[data-clip-part]').forEach(el => el.remove());
        player.paintInputs = null;
        const inputs = window.readClipInputs(list);
        if (!inputs.length) return;

        const stage = player.querySelector('.wiki-player-stage');
        const video = stage.querySelector('video');
        const keys = make('div', { class: 'clip-keys', 'aria-hidden': 'true' }, ...usedKeys(inputs).map(key => window.clipKeycap(key)));
        const { history, paint: paintHistory } = buildHistory(inputs, stage, keys);
        const { route, paint: paintRoute } = buildRoute(inputs, video);
        const toggle = make('button', { type: 'button', class: 'wiki-player-btn wiki-player-word' }, 'Inputs');

        const show = (off) => {
            player.classList.toggle('clip-inputs-off', off);
            toggle.setAttribute('aria-pressed', String(!off));
        };
        toggle.addEventListener('click', () => {
            const off = !player.classList.contains('clip-inputs-off');
            remember(off);
            show(off);
        });
        show(isOff());

        [keys, history, route, toggle].forEach(el => el.setAttribute('data-clip-part', ''));
        stage.append(keys, history);
        stage.after(route);
        player.querySelector('.wiki-player-speed').before(toggle);

        player.paintInputs = (frame) => {
            const down = new Set(inputs.filter(i => i[1] <= frame && frame < i[2]).map(i => i[0]));
            keys.childNodes.forEach(cap => cap.classList.toggle('is-down', down.has(cap.dataset.key)));
            paintHistory(frame);
            paintRoute(frame);
        };
        player.paintInputs(window.clipFrame(video));
    };
})();
