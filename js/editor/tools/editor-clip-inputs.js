/**
 * Edit inputs, in the video pop-up of both editors: a clip's inputs are recorded by
 * pressing the real keys along with it, after a countdown, and each press is a bar that
 * can be moved, stretched or deleted. Loaded the first time it opens.
 * @since v1.4
 * @touches desc_data.clipInputs through window.editorMasterDescData, saveLocalDraft,
 *   window.notebookEditor.inputsChanged (the new editor's Undo); clip_inputs.js, which
 *   loads before it, and the player's clipFrame, clipLength and showClipFrame
 *   (page_render.js)
 * @watch every change is in the page at once, so closing the pop-up loses nothing. While
 *   a take runs its keys are read on the document, ahead of every shortcut of the page
 * @see docs/editor.md
 */
(function () {
    'use strict';

    const COUNT_FROM = 3;
    // In frames. A press shorter than this is gone before a reader sees it light.
    const SHORTEST = 3;
    const UNDO_LIMIT = 50;
    const DIGITS = /^(?:Digit|Numpad)([1-4])$/;

    const make = window.makeClipPart;
    const copy = (list) => list.map(i => i.slice());

    // The key an event names: a digit and a letter by its place on the board when what it
    // types is something else (Shift + 1, another alphabet).
    function keyOf(e) {
        if (e.ctrlKey || e.metaKey || e.altKey) return null;
        if (e.code === 'Space') return 'Space';
        if (e.key === 'Shift') return 'Shift';
        const digit = DIGITS.exec(e.code);
        if (digit) return digit[1];
        const typed = /^[a-z]$/i.test(e.key) ? e.key : (/^Key([A-Z])$/.exec(e.code) || [])[1];
        const key = String(typed || '').toUpperCase();
        return window.CLIP_KEYS.includes(key) ? key : null;
    }

    const saved = (address) => window.readClipInputs(((window.editorMasterDescData || {}).clipInputs || {})[address]);

    function save(address, list) {
        const desc = window.editorMasterDescData;
        const all = { ...desc.clipInputs };
        if (list.length) all[address] = copy(list);
        else delete all[address];
        // With none left the page is as it was before its first.
        if (Object.keys(all).length) desc.clipInputs = all;
        else delete desc.clipInputs;
        if (typeof window.saveLocalDraft === 'function') window.saveLocalDraft();
    }

    // The clip's buttons on the page as the page draws them now, in place: drawing the
    // page again would start every clip over.
    function markButtons(address) {
        document.querySelectorAll('[data-wiki-video]').forEach((button) => {
            const url = button.dataset.wikiVideo;
            if (window.clipAddress(url) !== address) return;
            const word = button.matches('.wiki-clip-open') ? null : button.textContent.trim();
            Object.entries(window.clipButtonAttributes(url, word)).forEach(([name, value]) => {
                if (value === null) button.removeAttribute(name);
                else button.setAttribute(name, value);
            });
        });
    }

    /**
     * Opens the recorder under a player in the pop-up.
     * @param {HTMLButtonElement} opener the Edit inputs button, hidden while it is open
     */
    window.editClipInputs = function (player, url, opener) {
        const modal = player.closest('dialog');
        const stage = player.querySelector('.wiki-player-stage');
        const video = stage.querySelector('video');
        const speed = player.querySelector('[data-player-speed]');
        const address = window.clipAddress(url);

        let list = saved(address);
        const before = JSON.stringify(list);
        const undone = [];
        let picked = null;      // the input whose bar is picked
        let take = null;        // the recording under way
        let said = '';

        // --- The box ---

        const word = (text, act) => {
            const button = make('button', { type: 'button', class: 'wiki-player-btn wiki-player-word' }, text);
            button.addEventListener('click', act);
            return button;
        };
        const record = word('Record', () => (take ? endTake() : startTake()));
        record.classList.add('clip-record');
        const undo = word('Undo', undoLast);
        const remove = word('Delete', deletePicked);
        const clear = word('Delete all', () => change([]));
        const done = word('Done', close);
        const hint = make('p', { class: 'clip-hint', role: 'status' });
        const pad = make('div', { class: 'clip-pad', role: 'group', 'aria-label': 'Keys' },
            ...window.CLIP_KEYS.map(key => window.clipKeycap(key, 'button')));
        const lanes = make('div', { class: 'clip-lanes', role: 'group', 'aria-label': 'Recorded inputs' });
        const count = make('div', { class: 'clip-countdown', role: 'status' });
        const box = make('div', { class: 'clip-recorder' },
            make('div', { class: 'wiki-player-controls' }, record, undo, remove, clear, done), pad, hint, lanes);

        // --- The inputs as bars ---

        const total = () => Math.max(1, window.clipLength(video));
        const describe = ([key, start, end]) => `${key}: frame ${start}, held ${end - start} ${end - start === 1 ? 'frame' : 'frames'}`;

        function placeBar(bar, input) {
            bar.style.left = `${input[1] / total() * 100}%`;
            bar.style.width = `${(input[2] - input[1]) / total() * 100}%`;
            bar.setAttribute('aria-label', describe(input));
        }

        function drawLanes() {
            const keys = window.CLIP_KEYS.filter(key => list.some(i => i[0] === key));
            lanes.replaceChildren(...keys.map((key) => {
                const row = make('div', { class: 'clip-lane-row' });
                list.forEach((input, at) => {
                    if (input[0] !== key) return;
                    const bar = make('button', { type: 'button', class: 'clip-bar', 'data-at': at, 'aria-pressed': input === picked });
                    if (input === picked) bar.append(make('span', { 'data-grip': 'start' }), make('span', { 'data-grip': 'end' }));
                    placeBar(bar, input);
                    row.append(bar);
                });
                return make('div', { class: 'clip-lane', 'data-key': key }, make('b', {}, key), row);
            }), ...(keys.length ? [make('div', { class: 'clip-line' })] : []));
        }

        function paintLine(frame) {
            const line = lanes.querySelector('.clip-line');
            if (line) line.style.setProperty('--at', Math.min(1, frame / total()));
            if (!take) record.firstChild.data = list.length && startFrame() ? 'Record from here' : 'Record';
        }

        // What to do next, or what just happened.
        function hintText() {
            if (take) return take.live ? 'Recording. Escape or Stop ends it.' : 'Get ready.';
            if (picked) return `${describe(picked)}. Drag it to move it, drag its ends to stretch it, or delete it.`;
            if (said) return said;
            if (!list.length) return 'Press Record, then press the keys as they happen. A click on the video is M1.';
            return 'Click an input to move it, stretch it or delete it. Record starts at the line and replaces what comes after it.';
        }

        function draw(shown = list) {
            window.showClipInputs(player, shown);
            const paint = player.paintInputs;
            player.paintInputs = (frame) => { if (paint) paint(frame); paintLine(frame); };
            drawLanes();
            record.firstChild.data = 'Stop';
            record.setAttribute('aria-pressed', String(!!take));
            [undo.disabled, remove.disabled, clear.disabled, done.disabled] = [!!take || !undone.length, !!take || !picked, !!take || !list.length, !!take];
            pad.querySelectorAll('button').forEach((key) => { key.disabled = !take; });
            hint.textContent = hintText();
            player.paintInputs(window.clipFrame(video));
        }

        // `by` is one kind of change to one input, so holding an arrow down is one Undo.
        let lastBy = null;
        function remember(by = null, was = list) {
            if (by && by === lastBy) return;
            undone.push(JSON.stringify(was));
            if (undone.length > UNDO_LIMIT) undone.shift();
            lastBy = by;
        }
        function keep() {
            list.sort((a, b) => a[1] - b[1]);
            save(address, list);
            markButtons(address);
            draw();
        }
        function change(next) {
            remember();
            list = next;
            picked = null;
            said = '';
            keep();
        }
        function undoLast() {
            if (take || !undone.length) return;
            list = JSON.parse(undone.pop());
            lastBy = null;
            picked = null;
            said = '';
            keep();
        }
        function deletePicked() {
            if (picked && !take) change(list.filter(i => i !== picked));
        }

        // An input moved or stretched by `by` frames from where it was, inside the clip.
        function moved([key, start, end], part, by) {
            if (part === 'start') return [key, Math.max(0, Math.min(end - 1, start + by)), end];
            if (part === 'end') return [key, start, Math.max(start + 1, Math.min(total(), end + by))];
            const at = Math.max(0, Math.min(total() - (end - start), start + by));
            return [key, at, at + end - start];
        }
        const showEdge = (part) => window.showClipFrame(video, part === 'end' ? picked[2] : picked[1]);
        const focusPicked = () => { const bar = lanes.querySelector('.clip-bar[aria-pressed="true"]'); if (bar) bar.focus({ preventScroll: true }); };

        function onLanesDown(e) {
            if (take || e.button) return;
            e.preventDefault();
            video.pause();
            const bar = e.target.closest('.clip-bar');
            const row = e.target.closest('.clip-lane') && e.target.closest('.clip-lane').querySelector('.clip-lane-row');
            if (!row) return;
            const { left, width } = row.getBoundingClientRect();
            if (!bar) {
                picked = null;
                draw();
                window.showClipFrame(video, Math.floor((e.clientX - left) / width * total()));
                return;
            }
            const part = e.target.dataset.grip || 'whole';
            picked = list[Number(bar.dataset.at)];
            const from = picked.slice();
            const was = copy(list);
            draw();
            showEdge(part);
            const onMove = (ev) => {
                moved(from, part, Math.round((ev.clientX - e.clientX) / width * total())).forEach((v, i) => { picked[i] = v; });
                placeBar(lanes.querySelector('.clip-bar[aria-pressed="true"]'), picked);
                hint.textContent = hintText();
                showEdge(part);
            };
            const onUp = () => {
                document.removeEventListener('pointermove', onMove);
                document.removeEventListener('pointerup', onUp);
                document.removeEventListener('pointercancel', onUp);
                if (String(picked) !== String(from)) {
                    remember(null, was);
                    keep();
                }
                focusPicked();
            };
            document.addEventListener('pointermove', onMove);
            document.addEventListener('pointerup', onUp);
            document.addEventListener('pointercancel', onUp);
        }

        // A bar from the keyboard: Enter picks it, the arrows move it a frame, with Shift
        // its end.
        function onLanesKey(e) {
            const bar = e.target.closest('.clip-bar');
            if (!bar || take || e.ctrlKey || e.metaKey || e.altKey) return;
            const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
            const deletes = e.key === 'Delete' || e.key === 'Backspace';
            if (!by && !deletes && e.key !== 'Enter' && e.key !== ' ') return;
            e.preventDefault();
            picked = list[Number(bar.dataset.at)];
            if (deletes) { deletePicked(); record.focus(); return; }
            if (by) {
                const part = e.shiftKey ? 'end' : 'whole';
                remember(`${list.indexOf(picked)} ${part}`);
                moved(picked, part, by).forEach((v, i) => { picked[i] = v; });
                showEdge(part);
                keep();
            } else draw();
            focusPicked();
        }

        // --- Recording ---

        // Where a take starts: at the line, or at the start once the clip is at its end.
        function startFrame() {
            const at = window.clipFrame(video);
            return at >= total() - 1 ? 0 : at;
        }

        function startTake() {
            const from = startFrame();
            picked = null;
            said = '';
            take = {
                from, live: false, down: new Map(), added: [], loops: video.loop, left: COUNT_FROM,
                kept: list.filter(i => i[1] < from).map(([key, start, end]) => [key, start, Math.min(end, from)]),
            };
            video.loop = false;
            video.pause();
            window.showClipFrame(video, from);
            player.classList.add('clip-recording');
            draw(take.kept);
            stage.append(count);
            // Off the button, or Space would press it.
            stage.focus({ preventScroll: true });
            document.addEventListener('keydown', onKeyDown, true);
            document.addEventListener('keyup', onKeyUp, true);
            window.addEventListener('blur', letGo);
            video.addEventListener('ended', endTake);
            tick();
        }

        function tick() {
            if (take.left) {
                count.textContent = take.left--;
                take.timer = setTimeout(tick, 1000);
                return;
            }
            count.remove();
            take.live = true;
            // Held through the countdown: held from the first frame.
            take.down.forEach((start, key) => take.down.set(key, take.from));
            hint.textContent = hintText();
            video.play().catch((err) => {
                console.error('[Editor] The clip did not play:', err);
                said = 'The clip could not be played, so nothing was recorded.';
                endTake();
            });
        }

        const capOf = (key) => pad.querySelector(`[data-key="${key}"]`);
        function press(key) {
            if (!take || take.down.has(key)) return;
            take.down.set(key, take.live ? window.clipFrame(video) : null);
            capOf(key).classList.add('is-down');
        }
        function release(key) {
            if (!take || !take.down.has(key)) return;
            const start = take.down.get(key);
            take.down.delete(key);
            capOf(key).classList.remove('is-down');
            if (start === null) return;
            const end = Math.min(total(), Math.max(start + SHORTEST, window.clipFrame(video)));
            if (end > start) take.added.push([key, start, end]);
        }
        // The window lost the keyboard: their releases would never come.
        function letGo() {
            if (take) [...take.down.keys()].forEach(release);
        }

        function onKeyDown(e) {
            if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                endTake();
                return;
            }
            const key = keyOf(e);
            if (!key) return;
            e.preventDefault();
            e.stopPropagation();
            if (!e.repeat) press(key);
        }
        function onKeyUp(e) {
            const key = keyOf(e);
            if (!key) return;
            e.preventDefault();
            e.stopPropagation();
            release(key);
        }

        function endTake() {
            if (!take) return;
            letGo();
            const { added, kept, from, loops, timer } = take;
            clearTimeout(timer);
            document.removeEventListener('keydown', onKeyDown, true);
            document.removeEventListener('keyup', onKeyUp, true);
            window.removeEventListener('blur', letGo);
            video.removeEventListener('ended', endTake);
            count.remove();
            player.classList.remove('clip-recording');
            take = null;
            video.pause();
            video.loop = loops;
            if (!added.length) {
                said = said || 'Nothing was pressed, so nothing changed.';
                draw();
            } else change(joined(kept, added, from));
            if (record.isConnected) record.focus({ preventScroll: true });
        }

        // What was kept and what was pressed, as one list: a key held over the line is one
        // press, and no press runs into the next of its key.
        function joined(kept, added, from) {
            added.sort((a, b) => a[1] - b[1]);
            const rest = added.filter((input) => {
                const held = input[1] === from && kept.find(i => i[0] === input[0] && i[2] === from);
                if (held) held[2] = input[2];
                return !held;
            });
            const all = kept.concat(rest);
            all.forEach((input, at) => {
                const next = all.find((i, n) => n > at && i[0] === input[0]);
                if (next) input[2] = Math.min(input[2], next[1]);
            });
            return all.filter(i => i[2] > i[1]);
        }

        // M1 on the video, and any key on the pad, for as long as it is pressed.
        function holds(el, keyFor) {
            el.addEventListener('pointerdown', (e) => {
                const key = take && !e.button && keyFor(e);
                if (!key) return;
                e.preventDefault();
                press(key);
                const up = (ev) => {
                    if (ev.pointerId !== e.pointerId) return;
                    document.removeEventListener('pointerup', up);
                    document.removeEventListener('pointercancel', up);
                    release(key);
                };
                document.addEventListener('pointerup', up);
                document.addEventListener('pointercancel', up);
            });
            // A long press on a phone opens a menu instead.
            el.addEventListener('contextmenu', (e) => { if (take) e.preventDefault(); });
        }

        // --- Opening and closing ---

        // A click that lands beside the pop-up would close it in the middle of a take.
        const holdOpen = (e) => { if (take && e.target === modal) e.stopImmediatePropagation(); };
        const onModalKey = (e) => {
            if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.key.toLowerCase() !== 'z') return;
            e.preventDefault();
            // The page's own Undo is under the pop-up.
            e.stopPropagation();
            undoLast();
        };

        const setSpeed = (value) => {
            speed.value = value;
            speed.dispatchEvent(new Event('change', { bubbles: true }));
        };

        function end() {
            endTake();
            modal.removeEventListener('close', end);
            modal.removeEventListener('pointerdown', holdOpen, true);
            modal.removeEventListener('keydown', onModalKey);
            if (JSON.stringify(list) !== before && window.notebookEditor) window.notebookEditor.inputsChanged();
        }
        function close() {
            end();
            box.remove();
            player.classList.remove('clip-editing');
            window.showClipInputs(player, list);
            setSpeed('1');
            opener.hidden = false;
            opener.focus();
        }

        holds(stage, () => 'M1');
        holds(pad, e => (e.target.closest('[data-key]') || { dataset: {} }).dataset.key);
        lanes.addEventListener('pointerdown', onLanesDown);
        lanes.addEventListener('keydown', onLanesKey);
        modal.addEventListener('close', end);
        modal.addEventListener('pointerdown', holdOpen, true);
        modal.addEventListener('keydown', onModalKey);

        stage.tabIndex = -1;
        opener.hidden = true;
        player.classList.add('clip-editing');
        player.append(box);
        setSpeed('0.5');
        // From its start, since the pop-up has been playing it: Record starts at the line.
        video.pause();
        window.showClipFrame(video, 0);
        // Its length places every bar, and the pop-up can be faster than the clip.
        if (!window.clipLength(video)) video.addEventListener('loadedmetadata', () => draw(), { once: true });
        draw();
        record.focus({ preventScroll: true });
    };
})();
