/**
 * The Frame Counter: anyone counts a move's frames from a recording on their own
 * computer, over several passes, and copies the agreed counts as a Frame Track for the
 * editor's PASTE TRACK. Nothing is uploaded: the recording is opened in the browser and
 * stays there.
 * @since v1.4
 * @touches registerWikiTool (tool_page.js); loadPlayer (page_render.js) and dressPlayer,
 *   clipFrame, clipLength and showClipFrame (video_player.js); FRAME_COLORS and
 *   FRAME_COLOR_LABELS (site_lookups.js); siteConfirm and showToast (site_utils.js);
 *   localStorage dsl_frame_counter (the phases and passes) and dsl_frame_counter_track
 *   (the copied track, read by PASTE TRACK in editor-framedata.js); the tour
 *   (site_tour.js, site-tour.css), loaded when TUTORIAL is pressed, and its steps from
 *   the page's own Blocks
 * @watch counts are in the game's 60 frames a second, as video_player.js counts, whatever
 *   the recording's own rate. A pass is a list of marks, one at the first frame of each
 *   phase and one at the frame after the last; the counts are the gaps between them.
 *   Every word a person typed or a file is called goes in as text, never markup.
 * @see docs/frame-counter.md
 */

(function () {
    'use strict';

    const PAGE_ID = 'frame_counter';
    const STORE_KEY = 'dsl_frame_counter';
    // What PASTE TRACK reads (editor-framedata.js).
    const TRACK_KEY = 'dsl_frame_counter_track';
    // Copying waits for this many passes.
    const MIN_PASSES = 3;
    // The other track's room before its first phase, so its bar lines up under the move's.
    const GAP = 'bg-transparent';
    // Frames are compared at 160x90 in grey: big enough to see a move, small enough that a
    // recording's compression noise mostly averages away. A pixel counts as changed past
    // LEVEL of 255, and a frame with fewer than SAME_MAX changed looks like the one before.
    const CHECK = { width: 160, height: 90 };
    const LEVEL = 24;
    const SAME_MAX = 8;
    // The difference view is drawn at most this wide; the zoom box shows ZOOM times what is
    // on screen.
    const DIFF_WIDTH = 640;
    const ZOOM = 3;
    const ZOOM_BOX = 240;

    // The Skill Card's own phase types, in its legend's words.
    const phaseTypes = () => Object.keys(window.FRAME_COLORS || {});
    const typeName = (key) => (key === GAP ? 'Gap' : ((window.FRAME_COLOR_LABELS || {})[key] || key));
    // As most counted moves on the wiki are drawn: the move's track, and the other
    // player's stun once the hit lands.
    const defaultTracks = () => [
        { on: true, phases: ['bg-tick-start', 'bg-tick-active', 'bg-tick-recov'] },
        { on: true, phases: ['bg-tick-targetstun'] },
    ];
    const TRACK_NAMES = ['Move track', 'Opponent track'];
    // A tour step's heading, lowercased, to the part of the tool it points at.
    const TOUR_SPOTLIGHTS = {
        'open a recording': '.fc-open',
        'the player': '.fc-player',
        'difference view': '.fc-switches',
        'zoom': '.fc-switches',
        'phases': '.fc-phases',
        'marks': '.fc-marks',
        'passes': '.fc-passes',
        'copy': '.fc-copy-row',
    };

    const state = {
        tracks: defaultTracks(),
        passes: [],     // [{ name, counts: [[...], [...]], drops: [frame] | null }]
        marks: [],      // the pass being marked: per track, a frame or null per mark
        pick: { t: 0, i: 0 },
        file: '',
        url: null,
        same: new Map(),    // frame -> looks like the one before, for this recording
        diff: false,
        zoom: false,
        zoomAt: { x: 0.5, y: 0.5 },
    };
    let root = null;
    let video = null;
    let scanner = null;
    const parts = {};

    const el = (tag, cls, text) => {
        const node = document.createElement(tag);
        if (cls) node.className = cls;
        if (text !== undefined) node.textContent = text;
        return node;
    };
    const button = (cls, text, act, attrs = {}) => {
        const b = el('button', cls, text);
        b.type = 'button';
        Object.entries(attrs).forEach(([name, value]) => b.setAttribute(name, value));
        b.addEventListener('click', act);
        return b;
    };
    // The site's toggle, as the Gallery's toolbar draws one.
    function toggle(label, act) {
        const b = button('filter-toggle btn-manga btn-manga-slanted', undefined, () => {
            const on = !b.classList.contains('active');
            b.classList.toggle('active', on);
            b.setAttribute('aria-pressed', String(on));
            act(on);
        }, { 'aria-pressed': 'false' });
        const content = el('div', 'btn-manga-content');
        content.appendChild(el('span', 'btn-manga-text', label));
        b.appendChild(content);
        return b;
    }

    // --- Kept on the device ---

    function load() {
        let saved = null;
        try { saved = JSON.parse(localStorage.getItem(STORE_KEY) || 'null'); } catch (e) { saved = null; }
        if (!saved || !Array.isArray(saved.tracks) || saved.tracks.length !== 2) return;
        const known = new Set(phaseTypes());
        const tracks = saved.tracks.map((t, i) => ({
            on: i === 0 || t.on !== false,
            phases: (Array.isArray(t.phases) ? t.phases : []).filter(p => known.has(p)),
        }));
        if (tracks.some(t => !t.phases.length)) return;
        state.tracks = tracks;
        const shape = columns().length;
        state.passes = (Array.isArray(saved.passes) ? saved.passes : []).filter(p => p && Array.isArray(p.counts)
            && flat(p.counts).length === shape && flat(p.counts).every(n => Number.isInteger(n) && n >= 0))
            .map(p => ({ name: String(p.name || ''), counts: p.counts, drops: Array.isArray(p.drops) ? p.drops.filter(Number.isInteger) : null }));
    }
    function save() {
        try {
            localStorage.setItem(STORE_KEY, JSON.stringify({ tracks: state.tracks, passes: state.passes }));
        } catch (e) { /* a browser that keeps nothing still counts; the passes go with the tab */ }
    }

    // --- Tracks, marks and counts ---

    const shownTracks = () => state.tracks.map((t, i) => ({ ...t, index: i })).filter(t => t.on);
    // A track's marks: the first frame of each phase, then the frame after the last.
    const markCount = (t) => state.tracks[t].phases.length + 1;
    function resetMarks() {
        state.marks = state.tracks.map((t, i) => Array(markCount(i)).fill(null));
        state.pick = { t: 0, i: 0 };
    }
    function markName(t, i) {
        const phases = state.tracks[t].phases;
        return i < phases.length ? `${typeName(phases[i])} starts` : `${typeName(phases[phases.length - 1])} ends`;
    }
    // The table's columns: the move's phases, then the other track's gap and phases.
    function columns() {
        const out = [];
        shownTracks().forEach((t) => {
            if (t.index > 0) out.push({ track: t.index, type: GAP });
            t.phases.forEach(type => out.push({ track: t.index, type }));
        });
        return out;
    }
    const flat = (counts) => counts.flat();

    /** What is wrong with the marks so far, by track and mark, or null. */
    function markProblem(t, i) {
        const own = state.marks[t];
        if (own[i] === null) return null;
        for (let j = i - 1; j >= 0; j--) {
            if (own[j] !== null) return own[i] > own[j] ? null : `Must be after ${markName(t, j)}`;
        }
        if (t > 0 && i === 0 && state.marks[0][0] !== null && own[0] < state.marks[0][0]) return `Must not be before ${markName(0, 0)}`;
        return null;
    }
    const marksDone = () => shownTracks().every(t => state.marks[t.index].every((m, i) => m !== null && !markProblem(t.index, i)));

    function countsOf(marks) {
        return shownTracks().map((t) => {
            const m = marks[t.index];
            const phases = m.slice(1).map((end, i) => end - m[i]);
            return t.index > 0 ? [m[0] - marks[0][0], ...phases] : phases;
        });
    }

    /** Each column's agreed count: the most common, null on a tie, with how many agree. */
    function agreed() {
        return columns().map((col, c) => {
            const seen = state.passes.map(p => flat(p.counts)[c]);
            const tally = new Map();
            seen.forEach(n => tally.set(n, (tally.get(n) || 0) + 1));
            const best = Math.max(0, ...tally.values());
            const top = [...tally].filter(([, k]) => k === best).map(([n]) => n);
            return {
                ...col,
                value: top.length === 1 ? top[0] : null,
                agree: best,
                spread: seen.length ? Math.max(...seen) - Math.min(...seen) : 0,
            };
        });
    }
    function copyProblem(cols) {
        if (state.passes.length < MIN_PASSES) return `COPY needs ${MIN_PASSES} passes.`;
        const tie = cols.find(c => c.value === null);
        return tie ? `${typeName(tie.type)} is a tie: count another pass.` : '';
    }

    // --- Reading frames ---

    // Each seek waits for the one before: two at once on one video land on neither.
    let queue = Promise.resolve();
    const inTurn = (job) => (queue = queue.then(job, job));

    // Once the file has a frame, a seek ends in seeked; showClipFrame says when there is
    // no seek, since the copy is on that frame already.
    async function seek(v, frame) {
        if (v.readyState < 2) await new Promise(done => v.addEventListener('loadeddata', done, { once: true }));
        await new Promise((done) => {
            v.addEventListener('seeked', done, { once: true });
            if (window.showClipFrame(v, frame) === false) {
                v.removeEventListener('seeked', done);
                done();
            }
        });
    }
    // The second copy's frame, at a size. Every comparison reads both of its frames
    // from that copy, so the one on screen can be anywhere, even mid-seek.
    async function frameAt(frame, width, height) {
        await seek(scanner, frame);
        const canvas = el('canvas');
        canvas.width = width;
        canvas.height = height;
        const g = canvas.getContext('2d', { willReadFrequently: true });
        g.drawImage(scanner, 0, 0, width, height);
        return g.getImageData(0, 0, width, height);
    }
    function grey(image) {
        const d = image.data;
        const out = new Uint8Array(d.length / 4);
        for (let i = 0; i < out.length; i++) out[i] = (d[i * 4] * 3 + d[i * 4 + 1] * 6 + d[i * 4 + 2]) / 10;
        return out;
    }
    const smallGrey = async (frame) => grey(await frameAt(frame, CHECK.width, CHECK.height));
    function looksSame(a, b) {
        let changed = 0;
        for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > LEVEL && ++changed >= SAME_MAX) return false;
        return true;
    }

    /** The frames from `from` to `to` that look like the one before them. */
    function framesLikeTheLast(from, to) {
        return inTurn(async () => {
            const out = [];
            let before = null;
            let beforeFrame = -1;
            for (let f = Math.max(1, from); f <= to; f++) {
                if (!state.same.has(f)) {
                    if (beforeFrame !== f - 1) before = await smallGrey(f - 1);
                    const now = await smallGrey(f);
                    state.same.set(f, looksSame(before, now));
                    before = now;
                    beforeFrame = f;
                }
                if (state.same.get(f)) out.push(f);
            }
            return out;
        });
    }

    /** After the shown frame settles: whether it looks like the one before it. */
    let liveWanted = -1;
    function checkShownFrame() {
        const f = window.clipFrame(video);
        liveWanted = f;
        if (f < 1 || !state.url) { paintFrameNote(false); return; }
        if (state.same.has(f)) { paintFrameNote(state.same.get(f)); paintDropTicks(); return; }
        inTurn(async () => {
            if (liveWanted !== f) return;
            const same = looksSame(await smallGrey(f - 1), await smallGrey(f));
            state.same.set(f, same);
            if (liveWanted === f) paintFrameNote(same);
            paintDropTicks();
        });
    }

    // --- The difference view and the zoom ---

    function paintDiff() {
        const canvas = parts.diff;
        canvas.hidden = !state.diff || !state.url;
        if (canvas.hidden) return;
        const f = window.clipFrame(video);
        inTurn(async () => {
            const width = Math.min(DIFF_WIDTH, scanner.videoWidth || DIFF_WIDTH);
            const height = Math.round(width * (scanner.videoHeight || 9) / (scanner.videoWidth || 16));
            const before = f > 0 ? (await frameAt(f - 1, width, height)).data : null;
            const now = await frameAt(f, width, height);
            const [r, gr, b] = litColour();
            const d = now.data;
            for (let i = 0; i < d.length; i += 4) {
                const lum = (d[i] * 3 + d[i + 1] * 6 + d[i + 2]) / 10;
                const was = before ? (before[i] * 3 + before[i + 1] * 6 + before[i + 2]) / 10 : lum;
                if (Math.abs(lum - was) > LEVEL) { d[i] = r; d[i + 1] = gr; d[i + 2] = b; }
                else { d[i] *= 0.35; d[i + 1] *= 0.35; d[i + 2] *= 0.35; }
            }
            canvas.width = width;
            canvas.height = height;
            canvas.dataset.frame = String(f);
            canvas.getContext('2d').putImageData(now, 0, 0);
        });
    }
    // The colour lives in the sheet, as --fc-lit; a canvas turns it into numbers.
    function litColour() {
        const dot = el('canvas');
        dot.width = dot.height = 1;
        const g = dot.getContext('2d', { willReadFrequently: true });
        g.fillStyle = getComputedStyle(root).getPropertyValue('--fc-lit').trim();
        g.fillRect(0, 0, 1, 1);
        return Array.from(g.getImageData(0, 0, 1, 1).data.slice(0, 3));
    }

    function paintZoom() {
        parts.zoomBox.hidden = !state.zoom;
        parts.zoomSpot.hidden = !state.zoom || !state.url;
        if (!state.zoom || !state.url || !video.videoWidth) return;
        const shown = parts.layer.getBoundingClientRect();
        if (!shown.width) return;
        // A square ZOOM_BOX / ZOOM pixels across on screen, in the video's own pixels.
        const across = ZOOM_BOX / ZOOM;
        const w = Math.min(video.videoWidth, across * video.videoWidth / shown.width);
        const h = Math.min(video.videoHeight, across * video.videoHeight / shown.height);
        const x = Math.max(0, Math.min(video.videoWidth - w, state.zoomAt.x * video.videoWidth - w / 2));
        const y = Math.max(0, Math.min(video.videoHeight - h, state.zoomAt.y * video.videoHeight - h / 2));
        const canvas = parts.zoom;
        const scale = window.devicePixelRatio || 1;
        canvas.width = Math.round(ZOOM_BOX * scale);
        canvas.height = Math.round(ZOOM_BOX * scale);
        const g = canvas.getContext('2d');
        g.imageSmoothingEnabled = false;
        g.drawImage(video, x, y, w, h, 0, 0, canvas.width, canvas.height);
        Object.assign(parts.zoomSpot.style, {
            left: `${(x / video.videoWidth) * 100}%`, top: `${(y / video.videoHeight) * 100}%`,
            width: `${(w / video.videoWidth) * 100}%`, height: `${(h / video.videoHeight) * 100}%`,
        });
    }

    // --- Drawing the tool ---

    function paintFrameNote(same) {
        parts.frameNote.hidden = !same;
    }
    function paintDropTicks() {
        const bar = root.querySelector('.wiki-player-track');
        if (!bar) return;
        bar.querySelectorAll('.fc-drop-tick').forEach(t => t.remove());
        const length = window.clipLength(video);
        if (!length) return;
        state.same.forEach((same, f) => {
            if (!same) return;
            const tick = el('span', 'fc-drop-tick');
            tick.style.left = `${(f / length) * 100}%`;
            tick.dataset.frame = String(f);
            bar.appendChild(tick);
        });
    }

    function paintPhases() {
        const box = parts.phases;
        box.replaceChildren();
        state.tracks.forEach((track, t) => {
            const row = el('div', 'fc-track');
            row.dataset.fcTrack = String(t);
            const head = el('div', 'fc-track-head');
            if (t === 0) head.appendChild(el('span', 'fc-track-name', TRACK_NAMES[t]));
            else {
                const label = el('label', 'fc-track-name editor-checkbox-label');
                const tick = el('input');
                tick.type = 'checkbox';
                tick.checked = track.on;
                tick.dataset.fcTrackOn = '';
                tick.addEventListener('change', () => changePhases(() => { track.on = tick.checked; }, () => { tick.checked = track.on; }));
                label.append(tick, ` ${TRACK_NAMES[t]}`);
                head.appendChild(label);
            }
            row.appendChild(head);
            const chips = el('div', 'fc-phase-list');
            if (track.on) {
                track.phases.forEach((type, p) => {
                    const chip = el('div', 'fc-phase');
                    const swatch = el('span', `legend-swatch ${type}`);
                    swatch.setAttribute('aria-hidden', 'true');
                    const pick = el('select', 'editor-select fc-phase-type');
                    pick.setAttribute('aria-label', `${TRACK_NAMES[t]}, phase ${p + 1}`);
                    phaseTypes().forEach((key) => {
                        const option = el('option', '', typeName(key));
                        option.value = key;
                        option.selected = key === type;
                        pick.appendChild(option);
                    });
                    pick.addEventListener('change', () => changePhases(() => { track.phases[p] = pick.value; }));
                    chip.append(swatch, pick);
                    if (track.phases.length > 1) {
                        chip.appendChild(button('btn-sys btn-sys-regular fc-phase-remove', '✖',
                            () => changePhases(() => { track.phases.splice(p, 1); }), { 'aria-label': `Remove ${typeName(type)}` }));
                    }
                    chips.appendChild(chip);
                });
                chips.appendChild(button('btn-sys btn-sys-blue fc-phase-add', '+ PHASE',
                    () => changePhases(() => { track.phases.push('bg-tick-active'); }), { 'data-fc-add-phase': String(t) }));
            }
            row.appendChild(chips);
            box.appendChild(row);
        });
    }

    // A pass counts the phases it was marked with, so new phases start the passes again.
    async function changePhases(change, undo = () => {}) {
        const started = state.passes.length || state.marks.some(m => m.some(f => f !== null));
        if (started && !(await window.siteConfirm('Changing the phases clears the passes and the marks.', { title: 'CHANGE THE PHASES?', confirmText: 'CHANGE' }))) {
            undo();
            paintPhases();
            return;
        }
        change();
        state.passes = [];
        resetMarks();
        save();
        paintAll();
    }

    function paintMarks() {
        const list = parts.marks;
        list.replaceChildren();
        shownTracks().forEach((t) => {
            const group = el('div', 'fc-mark-group');
            group.appendChild(el('span', 'fc-mark-group-name', TRACK_NAMES[t.index]));
            state.marks[t.index].forEach((frame, i) => {
                const picked = state.pick.t === t.index && state.pick.i === i;
                const problem = markProblem(t.index, i);
                const row = el('div', `fc-mark${picked ? ' is-picked' : ''}${problem ? ' is-wrong' : ''}`);
                const pickIt = button('fc-mark-pick', undefined, () => { state.pick = { t: t.index, i }; paintMarks(); },
                    { 'aria-pressed': String(picked), 'data-fc-mark': `${t.index}:${i}` });
                pickIt.append(el('span', 'fc-mark-name', markName(t.index, i)), el('span', 'fc-mark-frame', frame === null ? '-' : `frame ${frame}`));
                row.appendChild(pickIt);
                if (frame !== null) {
                    row.appendChild(button('btn-sys btn-sys-regular fc-mark-go', 'GO', () => { video.pause(); window.showClipFrame(video, frame); },
                        { 'aria-label': `Show frame ${frame}` }));
                }
                if (problem) row.appendChild(el('span', 'fc-mark-problem', problem));
                group.appendChild(row);
            });
            list.appendChild(group);
        });
        parts.markBtn.disabled = !state.url;
        parts.takeBack.disabled = !state.marks.some(m => m.some(f => f !== null));
        parts.addPass.disabled = !marksDone();
    }

    function paintPasses() {
        const cols = agreed();
        const table = parts.table;
        table.replaceChildren();
        const head = el('thead');
        const tracksRow = el('tr');
        tracksRow.append(el('th', '', ''), el('th', '', ''));
        shownTracks().forEach((t) => {
            const th = el('th', 'fc-col-track', TRACK_NAMES[t.index]);
            th.colSpan = cols.filter(c => c.track === t.index).length;
            tracksRow.appendChild(th);
        });
        tracksRow.append(el('th', '', ''), el('th', '', ''));
        const namesRow = el('tr');
        namesRow.append(el('th', '', 'Pass'), el('th', '', 'Recording'));
        cols.forEach(c => namesRow.appendChild(el('th', '', typeName(c.type))));
        namesRow.append(el('th', '', 'Frame drops'), el('th', '', ''));
        head.append(tracksRow, namesRow);

        const body = el('tbody');
        state.passes.forEach((pass, n) => {
            const row = el('tr');
            row.dataset.fcPass = String(n);
            row.append(el('td', '', String(n + 1)), el('td', 'fc-pass-name', pass.name));
            flat(pass.counts).forEach(v => row.appendChild(el('td', 'fc-count', String(v))));
            const drops = el('td', 'fc-pass-drops');
            paintDrops(drops, pass);
            const remove = el('td');
            remove.appendChild(button('btn-sys btn-sys-red fc-pass-remove', '✖', () => {
                state.passes.splice(n, 1);
                save();
                paintPasses();
            }, { 'aria-label': `Remove pass ${n + 1}` }));
            row.append(drops, remove);
            body.appendChild(row);
        });

        const foot = el('tfoot');
        const card = el('tr', 'fc-agreed');
        card.append(el('th', '', 'On the card'), el('td', '', ''));
        const agree = el('tr', 'fc-agree');
        agree.append(el('th', '', 'Agree'), el('td', '', ''));
        cols.forEach((c) => {
            const cell = el('td', 'fc-count', state.passes.length ? (c.value === null ? 'tie' : String(c.value)) : '-');
            if (state.passes.length && c.value === null) cell.classList.add('is-tie');
            if (c.spread > 1) cell.classList.add('is-spread');
            card.appendChild(cell);
            agree.appendChild(el('td', 'fc-count', state.passes.length ? `${c.agree} of ${state.passes.length}` : '-'));
        });
        card.append(el('td'), el('td'));
        agree.append(el('td'), el('td'));
        foot.append(card, agree);
        table.append(head, body, foot);

        const problem = copyProblem(cols);
        parts.copy.disabled = !!problem;
        parts.copyNote.textContent = problem;
        parts.clear.disabled = !state.passes.length;
    }

    function paintDrops(cell, pass) {
        cell.classList.toggle('has-drops', !!(pass.drops && pass.drops.length));
        delete cell.dataset.tip;
        if (pass.drops === null) cell.textContent = '…';
        else if (pass.drops.length) {
            cell.textContent = `⚠ ${pass.drops.length}`;
            cell.dataset.tip = pass.drops.map(f => `Frame ${f} looks the same as frame ${f - 1}`).join('\n');
        } else cell.textContent = '0';
    }

    function paintAll() {
        paintPhases();
        paintMarks();
        paintPasses();
    }

    // --- What the buttons do ---

    function openFile(file) {
        if (!file) return;
        if (!/^video\//.test(file.type) && !/\.(mp4|webm|mkv|mov|m4v)$/i.test(file.name)) {
            parts.fileNote.textContent = 'That is not a video.';
            return;
        }
        if (state.url) URL.revokeObjectURL(state.url);
        state.url = URL.createObjectURL(file);
        state.file = file.name;
        state.same = new Map();
        parts.fileName.textContent = file.name;
        parts.fileNote.textContent = '';
        video.src = state.url;
        scanner.src = state.url;
        resetMarks();
        paintAll();
        paintDropTicks();
        paintFrameNote(false);
    }

    function step(frames) {
        if (!state.url || !window.clipLength(video)) return;
        video.pause();
        window.showClipFrame(video, window.clipFrame(video) + frames);
    }

    function mark() {
        if (!state.url || !window.clipLength(video)) return;
        const { t, i } = state.pick;
        state.marks[t][i] = window.clipFrame(video);
        // On to the next mark not set yet, in the list's order.
        const order = shownTracks().flatMap(tr => state.marks[tr.index].map((f, j) => ({ t: tr.index, i: j, f })));
        const at = order.findIndex(m => m.t === t && m.i === i);
        const next = order.slice(at + 1).concat(order.slice(0, at)).find(m => m.f === null);
        if (next) state.pick = { t: next.t, i: next.i };
        paintMarks();
    }

    // The last mark set, in the list's order, back to unset.
    function takeBack() {
        const order = shownTracks().flatMap(tr => state.marks[tr.index].map((f, j) => ({ t: tr.index, i: j, f })));
        const last = order.filter(m => m.f !== null).pop();
        if (!last) return;
        state.marks[last.t][last.i] = null;
        state.pick = { t: last.t, i: last.i };
        paintMarks();
    }

    function addPass() {
        if (!marksDone()) return;
        const marks = state.marks.map(m => m.slice());
        const pass = { name: state.file, counts: countsOf(marks), drops: null };
        state.passes.push(pass);
        const frames = shownTracks().flatMap(t => marks[t.index]);
        resetMarks();
        save();
        paintMarks();
        paintPasses();
        // Every frame the pass counted, against the one before it, up to the last mark.
        framesLikeTheLast(Math.min(...frames) + 1, Math.max(...frames)).then((drops) => {
            pass.drops = drops;
            save();
            // Its own cell only: redrawing the table under a click on it would lose the click.
            const row = parts.table.querySelector(`tr[data-fc-pass="${state.passes.indexOf(pass)}"]`);
            if (row) paintDrops(row.querySelector('.fc-pass-drops'), pass);
            paintDropTicks();
        });
    }

    async function clearPasses() {
        if (!(await window.siteConfirm('Every pass goes, on this device.', { title: 'CLEAR THE PASSES?', confirmText: 'CLEAR' }))) return;
        state.passes = [];
        save();
        paintPasses();
    }

    /** The agreed counts as Frame Track tracks, in the Skill Card's own shape. */
    function trackFromCounts(cols) {
        const bars = shownTracks().map((t) => {
            const phases = cols.filter(c => c.track === t.index).filter(c => c.value > 0).map(c => ({
                duration: c.value,
                styleClass: c.type,
                label: c.type === GAP ? '' : `${typeName(c.type)}: ${c.value}f`,
            }));
            return { phases };
        });
        const length = Math.max(...bars.map(b => b.phases.reduce((sum, p) => sum + p.duration, 0)));
        return { bars, length, passes: state.passes.length };
    }

    function copyText(cols) {
        const lines = cols.filter(c => c.type !== GAP).map(c => `${typeName(c.type)}: ${c.value}f`);
        const passes = state.passes.map((p, n) => `${n + 1}. ${p.name}: ${columns().map((c, k) => `${typeName(c.type)} ${flat(p.counts)[k]}`).join(', ')}`);
        return [...lines, '', `${state.passes.length} passes:`, ...passes].join('\n');
    }

    async function copy() {
        const cols = agreed();
        if (copyProblem(cols)) return;
        try {
            localStorage.setItem(TRACK_KEY, JSON.stringify(trackFromCounts(cols)));
        } catch (e) {
            parts.copyNote.textContent = 'This browser keeps nothing for the page, so PASTE TRACK cannot have it.';
            return;
        }
        try {
            await navigator.clipboard.writeText(copyText(cols));
        } catch (e) {
            // Deliberately quiet: PASTE TRACK reads the device's copy, not the clipboard.
        }
        parts.copy.textContent = 'COPIED!';
        setTimeout(() => { parts.copy.textContent = 'COPY'; }, 1200);
    }

    // Comma and full stop step a frame (ten with Shift), M marks, Backspace takes one back.
    function onKey(e) {
        if (!root || !root.isConnected || e.ctrlKey || e.metaKey || e.altKey) return;
        const target = e.target;
        if (!(root.contains(target) || target === document.body)) return;
        // Typing, and the site's dropdowns, which take letters to find an option.
        if (target.closest && target.closest('input, textarea, select, [contenteditable="true"], [role="combobox"], [role="listbox"]')) return;
        if (document.querySelector('dialog[open]')) return;
        const keys = { Comma: () => step(e.shiftKey ? -10 : -1), Period: () => step(e.shiftKey ? 10 : 1), KeyM: mark, Backspace: takeBack };
        if (!keys[e.code]) return;
        e.preventDefault();
        keys[e.code]();
    }

    // --- The tour ---

    const blockWords = (b) => window.stripStyleShortcodes(Array.isArray(b.content) ? b.content.join(' ') : String(b.content || '')).trim();
    const headingSize = (b) => Number(String(b.size || 'h3').slice(1)) || 3;

    /**
     * The Blocks of the page's own "How to use the Frame Counter?" section, in its intro
     * or its notes: up to the next heading as big as its own. Empty when there is none.
     */
    function tourBlocks(page) {
        for (const list of [page.intro, page.notes]) {
            const blocks = Array.isArray(list) ? list.filter(b => b && typeof b === 'object') : [];
            const at = blocks.findIndex(b => b.type === 'heading' && /how to use the frame counter/i.test(blockWords(b)));
            if (at < 0) continue;
            const end = blocks.findIndex((b, i) => i > at && b.type === 'heading' && headingSize(b) <= headingSize(blocks[at]));
            return blocks.slice(at + 1, end < 0 ? undefined : end);
        }
        return [];
    }

    async function startTour(blocks) {
        try {
            await Promise.all(['js/utility/site_tour.js', 'style/site-tour.css'].map(window.loadSiteFile));
        } catch (e) {
            console.error('[Frame Counter] The tutorial did not load:', e);
            parts.fileNote.textContent = 'The tutorial could not be loaded. Try refreshing.';
            return;
        }
        window.startTour(window.tourSteps(blocks, TOUR_SPOTLIGHTS), { id: 'frame-counter-tour', label: 'Frame Counter tutorial' });
    }

    // --- Building it ---

    async function build(mount, { page = {} } = {}) {
        load();
        resetMarks();
        root = el('div', 'fc-tool');

        const open = el('div', 'fc-open');
        const fileInput = el('input');
        fileInput.type = 'file';
        fileInput.accept = 'video/*,.mkv';
        fileInput.hidden = true;
        fileInput.dataset.fcFile = '';
        fileInput.addEventListener('change', () => { openFile(fileInput.files[0]); fileInput.value = ''; });
        const pick = button('btn-sys btn-sys-blue fc-open-btn', 'OPEN A RECORDING', () => fileInput.click());
        parts.fileName = el('span', 'fc-file-name');
        parts.fileNote = el('span', 'fc-file-note');
        parts.fileNote.setAttribute('role', 'status');
        open.append(pick, fileInput, parts.fileName, parts.fileNote);
        // Only once the page has a section to read it from, with a step in it.
        const tour = tourBlocks(page);
        if (tour.some(b => b.type === 'heading' && headingSize(b) === 3)) {
            open.appendChild(button('btn-sys btn-sys-regular fc-tour-btn', 'TUTORIAL', () => startTour(tour)));
        }

        const player = el('div', 'wiki-player fc-player');
        player.setAttribute('data-wiki-player', '');
        const stage = el('div', 'wiki-player-stage fc-stage');
        video = el('video', 'wiki-video-native');
        video.preload = 'auto';
        video.playsInline = true;
        video.muted = true;
        video.addEventListener('error', () => {
            if (!state.url) return;
            parts.fileNote.textContent = 'This browser cannot play that file. MP4 and WebM work in every browser.';
        });
        // Over the picture inside the video's border: the difference view and where the
        // zoom is looking.
        parts.layer = el('div', 'fc-layer');
        parts.diff = el('canvas', 'fc-diff');
        parts.diff.hidden = true;
        parts.zoomSpot = el('div', 'fc-zoom-spot');
        parts.zoomSpot.hidden = true;
        parts.layer.append(parts.diff, parts.zoomSpot);
        stage.append(video, parts.layer);
        player.append(stage, el('div', 'wiki-player-controls'));
        // A second copy of the recording reads the frames around the one on screen, so
        // the picture never jumps while it does.
        scanner = el('video', 'fc-scanner');
        scanner.preload = 'auto';
        scanner.muted = true;
        scanner.setAttribute('aria-hidden', 'true');

        // Dropping a recording on the player opens it too.
        stage.addEventListener('dragover', (e) => { e.preventDefault(); });
        stage.addEventListener('drop', (e) => {
            e.preventDefault();
            openFile(e.dataTransfer && e.dataTransfer.files[0]);
        });
        stage.addEventListener('pointerdown', (e) => {
            if (!state.zoom) return;
            const box = parts.layer.getBoundingClientRect();
            state.zoomAt = { x: (e.clientX - box.left) / box.width, y: (e.clientY - box.top) / box.height };
            paintZoom();
        });

        parts.zoom = el('canvas', 'fc-zoom-canvas');
        parts.zoomBox = el('div', 'fc-zoom');
        parts.zoomBox.hidden = true;
        parts.zoomBox.appendChild(parts.zoom);
        const view = el('div', 'fc-view');
        view.append(player, parts.zoomBox);

        parts.frameNote = el('p', 'fc-frame-note', 'This frame looks the same as the one before.');
        parts.frameNote.hidden = true;
        const switches = el('div', 'fc-switches');
        switches.append(
            toggle('Difference view', (on) => { state.diff = on; paintDiff(); }),
            toggle('Zoom', (on) => { state.zoom = on; paintZoom(); }),
        );

        const marking = el('section', 'fc-section');
        marking.appendChild(el('h3', 'fc-section-title', 'Marks'));
        parts.marks = el('div', 'fc-marks');
        const markRow = el('div', 'fc-mark-actions');
        parts.markBtn = button('btn-sys btn-sys-green fc-mark-btn', 'MARK', mark, { 'aria-keyshortcuts': 'M' });
        parts.takeBack = button('btn-sys btn-sys-regular', 'TAKE BACK', takeBack, { 'aria-keyshortcuts': 'Backspace' });
        parts.addPass = button('btn-sys btn-sys-blue fc-add-pass', 'ADD PASS', addPass);
        markRow.append(parts.markBtn, parts.takeBack, parts.addPass);
        marking.append(parts.marks, markRow);

        const phasing = el('section', 'fc-section');
        phasing.appendChild(el('h3', 'fc-section-title', 'Phases'));
        parts.phases = el('div', 'fc-phases');
        phasing.appendChild(parts.phases);

        const passing = el('section', 'fc-section');
        passing.appendChild(el('h3', 'fc-section-title', 'Passes'));
        // Not the Table Block's .update-table: the format tags style every cell of one,
        // and a file's name is not page text.
        const scroll = el('div', 'fc-table-scroll');
        parts.table = el('table', 'fc-passes');
        scroll.appendChild(parts.table);
        const copyRow = el('div', 'fc-copy-row');
        parts.copy = button('btn-sys btn-sys-green fc-copy', 'COPY', copy);
        parts.clear = button('btn-sys btn-sys-red', 'CLEAR', clearPasses);
        parts.copyNote = el('span', 'fc-copy-note');
        parts.copyNote.setAttribute('role', 'status');
        copyRow.append(parts.copy, parts.clear, parts.copyNote);
        passing.append(scroll, copyRow);

        root.append(open, view, parts.frameNote, switches, phasing, marking, passing, scanner);
        mount.replaceChildren(root);

        await window.loadPlayer();
        window.dressPlayer(player);
        const row = player.querySelector('.wiki-player-controls');
        row.append(
            button('wiki-player-btn wiki-player-word fc-step', '-10', () => step(-10), { 'aria-label': '-10 frames', 'data-fc-step': '-10' }),
            button('wiki-player-btn wiki-player-word fc-step', '+10', () => step(10), { 'aria-label': '+10 frames', 'data-fc-step': '10' }),
        );
        video.addEventListener('seeked', () => { checkShownFrame(); paintDiff(); paintZoom(); });
        video.addEventListener('loadedmetadata', () => { paintDropTicks(); paintZoom(); });
        video.addEventListener('timeupdate', () => { if (!video.paused) paintZoom(); });
        video.addEventListener('pause', () => { checkShownFrame(); paintDiff(); });
        paintAll();
    }

    document.addEventListener('keydown', onKey);
    window.registerWikiTool(PAGE_ID, build);
})();
