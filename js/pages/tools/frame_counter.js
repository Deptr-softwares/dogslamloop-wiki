/**
 * The Frame Counter: anyone counts a move's frames from a recording on their own
 * computer, over several passes, and copies the agreed counts as a Frame Track for the
 * editor's PASTE TRACK. Nothing is uploaded: the recording is opened in the browser and
 * stays there.
 * @since v1.4
 * @touches registerWikiTool (tool_page.js); loadPlayer (page_render.js) and dressPlayer,
 *   clipFrame, clipLength, showClipFrame and the player's paintProgress (video_player.js);
 *   FRAME_COLORS and FRAME_COLOR_LABELS (site_lookups.js) and the Skill Card's
 *   .phase-solid colours (ColorCoding.css); siteConfirm and openDialog (site_utils.js); localStorage
 *   dsl_frame_counter (the phases, the passes and each recording's bookmarks) and
 *   dsl_frame_counter_track (the copied track, read by PASTE TRACK in
 *   editor-framedata.js); the tour (site_tour.js, site-tour.css), loaded when TUTORIAL is
 *   pressed, and its steps from the page's own Blocks
 * @watch counts are in the game's 60 frames a second, as video_player.js counts, whatever
 *   the recording's own rate. A pass is a list of marks, one at the first frame of each
 *   phase and one at the frame after the last; the counts are the gaps between them. A
 *   pass keeps the phases it was counted with, and only the passes counted with the
 *   phases set now go into the Mode. Every word a person typed or a file is called goes
 *   in as text, never markup.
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
    // The step buttons, each way.
    const STEPS = [1, 5, 10, 25, 60, 100];
    // A frame on the strip is never narrower than this, so it can still be clicked.
    const BLOCK_MIN = 8;
    // FIND NEXT REPEAT looks this many frames ahead, this many apart, then frame by frame
    // around the best.
    const FIND_SPAN = 60 * 60;
    const FIND_STRIDE = 3;
    // The longest a read waits for the browser to show the frame it sought.
    const SHOWN_WAIT = 250;
    // A pass looks counted on a 30 fps recording when at least this share of its frames,
    // and this many, look like the one before, and this share of those stand alone.
    const HALF_RATE = { share: 1 / 3, least: 4, alone: 0.8 };
    // The other player's stun, as the Skill Card calls it, and what its end measures.
    const STUN_WORDS = { 'bg-tick-targetstun': 'On hit', 'bg-tick-blockendlag': 'On block' };

    // The Skill Card's own phase types, in its legend's words.
    const phaseTypes = () => Object.keys(window.FRAME_COLORS || {});
    const typeName = (key) => (key === GAP ? 'Gap' : ((window.FRAME_COLOR_LABELS || {})[key] || key));
    // As most counted moves on the wiki are drawn: the move's track, and the other
    // player's stun once the hit lands.
    const defaultTracks = () => [
        { name: 'Move track', phases: ['bg-tick-start', 'bg-tick-active', 'bg-tick-recov'] },
        { name: 'Opponent track', phases: ['bg-tick-targetstun'] },
    ];
    const NAME_MAX = 40;
    // A tour step's heading, lowercased, to the part of the tool it points at.
    const TOUR_SPOTLIGHTS = {
        'phases': '.fc-phases',
        'open a recording': '.fc-open',
        'difference view': '.fc-switches',
        'zoom': '.fc-switches',
        'the player': '.fc-player',
        'steps': '.fc-steps',
        'the strip': '.fc-strip',
        'marks': '.fc-marking',
        'repeats': '.fc-repeats',
        'bookmarks': '.fc-repeats',
        'passes': '.fc-passes',
        'copy': '.fc-copy-row',
        'keys': '.fc-keys-btn',
    };

    const state = {
        tracks: defaultTracks(),
        passes: [],     // [{ name, key, tracks, counts: [[...], [gap, ...]], marks, drops: [frame] | null }]
        marks: [],      // the pass being marked: per track, a frame or null per mark
        region: null,   // the phase picked on the strip: { t, i }
        bookmarks: {},  // a recording's name and size -> its bookmarked frames
        file: '',
        key: '',
        url: null,
        same: new Map(),    // frame -> looks like the one before, for this recording
        diff: false,
        zoom: false,
        zoomAt: { x: 0.5, y: 0.5 },
        finding: null,  // the search under way: { stopped }
        removed: null,  // the pass ✖ took out last, for UNDO: { pass, at }
        loop: null,     // the pass playing over and over: { pass, from, to }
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
    const swatch = (type) => {
        const s = el('span', `legend-swatch ${type}`);
        s.setAttribute('aria-hidden', 'true');
        return s;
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
    const section = (cls, title, line) => {
        const box = el('section', `fc-section ${cls}`);
        box.appendChild(el('h3', 'fc-section-title', title));
        if (line) box.appendChild(el('p', 'fc-section-line', line));
        return box;
    };

    // --- Kept on the device ---

    // A track saved switched off, which only an older save has, is left out with its
    // marks: its counts were never kept.
    const kept = (t, i) => i === 0 || !!(t && t.on !== false);
    function readTracks(list) {
        if (!Array.isArray(list) || !list.length) return null;
        const known = new Set(phaseTypes());
        const named = defaultTracks();
        const tracks = list.filter(kept).map((t, i) => ({
            name: typeof t.name === 'string' ? t.name.slice(0, NAME_MAX) : (named[i] ? named[i].name : ''),
            phases: (Array.isArray(t.phases) ? t.phases : []).filter(p => known.has(p)),
        }));
        return tracks.some(t => !t.phases.length) ? null : tracks;
    }
    // A pass saved without its own phases was counted with the ones saved beside it.
    function readPass(p, tracks) {
        if (!p || !Array.isArray(p.counts)) return null;
        const own = readTracks(p.tracks) || tracks;
        const counts = p.counts.flat();
        if (counts.length !== columnsOf(own).length || !counts.every(n => Number.isInteger(n) && n >= 0)) return null;
        const saved = Array.isArray(p.marks) && Array.isArray(p.tracks) ? p.marks.filter((m, i) => kept(p.tracks[i], i)) : [];
        const marks = saved.length === own.length && own.every((t, i) => Array.isArray(saved[i])
            && saved[i].length === t.phases.length + 1 && saved[i].every(Number.isInteger)) ? saved : null;
        return {
            name: String(p.name || ''),
            key: typeof p.key === 'string' ? p.key : '',
            tracks: own,
            counts: p.counts,
            marks,
            drops: Array.isArray(p.drops) ? p.drops.filter(Number.isInteger) : null,
        };
    }
    function load() {
        let saved = null;
        try { saved = JSON.parse(localStorage.getItem(STORE_KEY) || 'null'); } catch (e) { saved = null; }
        if (!saved) return;
        if (saved.bookmarks && typeof saved.bookmarks === 'object') {
            Object.entries(saved.bookmarks).forEach(([key, frames]) => {
                const list = Array.isArray(frames) ? frames.filter(f => Number.isInteger(f) && f >= 0).sort((a, b) => a - b) : [];
                if (list.length) state.bookmarks[key] = list;
            });
        }
        const tracks = readTracks(saved.tracks);
        if (!tracks) return;
        state.tracks = tracks;
        state.passes = (Array.isArray(saved.passes) ? saved.passes : []).map(p => readPass(p, tracks)).filter(Boolean);
    }
    function save() {
        try {
            localStorage.setItem(STORE_KEY, JSON.stringify({ tracks: state.tracks, passes: state.passes, bookmarks: state.bookmarks }));
        } catch (e) { /* a browser that keeps nothing still counts; the passes go with the tab */ }
    }

    // --- Tracks, marks and counts ---

    const withIndex = (tracks) => tracks.map((t, i) => ({ ...t, index: i }));
    const allTracks = () => withIndex(state.tracks);
    // A track's name, or its place when it has none.
    const nameOf = (track, t) => String(track.name || '').trim() || `Track ${t + 1}`;
    const trackName = (t) => nameOf(state.tracks[t], t);
    // What a track's fields are read out as.
    const phaseLabel = (t, p) => `${trackName(t)}, phase ${p + 1}`;
    const removeTrackLabel = (t) => `Remove ${trackName(t)}`;
    // The table's columns: the move's phases, then each other track's gap and phases.
    function columnsOf(tracks) {
        const out = [];
        withIndex(tracks).forEach((t) => {
            if (t.index > 0) out.push({ track: t.index, type: GAP });
            t.phases.forEach(type => out.push({ track: t.index, type }));
        });
        return out;
    }
    const columns = () => columnsOf(state.tracks);
    // Two passes count the same thing when they have the same tracks with the same
    // phases. A track's name is not part of it.
    const shapeOf = (tracks) => JSON.stringify(tracks.map(t => t.phases));
    const fits = (pass) => shapeOf(pass.tracks) === shapeOf(state.tracks);
    const counted = () => state.passes.filter(fits);

    // A track's marks: the first frame of each phase, then the frame after the last.
    const markCount = (t) => state.tracks[t].phases.length + 1;
    function resetMarks() {
        state.marks = state.tracks.map((t, i) => Array(markCount(i)).fill(null));
        state.region = null;
    }
    function markName(t, i) {
        const phases = state.tracks[t].phases;
        return i < phases.length ? `${typeName(phases[i])} starts` : `${typeName(phases[phases.length - 1])} ends`;
    }
    // MARK sets them in this order: the move's, then each other track's.
    const markOrder = () => allTracks().flatMap(tr => state.marks[tr.index].map((f, i) => ({ t: tr.index, i, f })));
    const nextMark = () => markOrder().find(m => m.f === null) || null;
    const regionClosed = (t, i) => state.marks[t][i] !== null && state.marks[t][i + 1] !== null;

    /**
     * The frames mark i of track t can be on, and the mark that sets each end: every
     * phase keeps at least a frame, and no other track's first phase starts before the
     * press.
     */
    function markLimits(t, i) {
        const own = state.marks[t];
        let lo = { f: 0, by: null };
        let hi = { f: window.clipLength(video), by: null };
        for (let j = i - 1; j >= 0; j--) if (own[j] !== null) { lo = { f: own[j] + (i - j), by: [t, j] }; break; }
        for (let j = i + 1; j < own.length; j++) if (own[j] !== null) { hi = { f: own[j] - (j - i), by: [t, j] }; break; }
        const press = state.marks[0][0];
        if (t > 0 && i === 0 && press !== null && press > lo.f) lo = { f: press, by: [0, 0] };
        if (t === 0 && i === 0) {
            state.marks.forEach((m, k) => { if (k > 0 && m[0] !== null && m[0] < hi.f) hi = { f: m[0], by: [k, 0] }; });
        }
        return { lo, hi };
    }
    function setMark(t, i, f) {
        const { lo, hi } = markLimits(t, i);
        state.marks[t][i] = Math.max(lo.f, Math.min(hi.f, f));
        paintMarking();
    }

    function countsOf(marks) {
        return allTracks().map((t) => {
            const m = marks[t.index];
            const phases = m.slice(1).map((end, i) => end - m[i]);
            return t.index > 0 ? [m[0] - marks[0][0], ...phases] : phases;
        });
    }

    /** Each column's agreed count over the passes that fit: the Mode, null on a tie. */
    function agreed() {
        const passes = counted();
        return columns().map((col, c) => {
            const seen = passes.map(p => p.counts.flat()[c]);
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
    /**
     * Frame advantage from the Mode: for each other track whose last phase is the other
     * player's stun, the frame it ends on less the frame the move ends on, both from the
     * press. Plus means the move's side acts first. None while a count it needs is a tie.
     */
    function advantages(cols) {
        const end = (t) => cols.filter(c => c.track === t).reduce((sum, c) => (sum === null || c.value === null ? null : sum + c.value), 0);
        const move = end(0);
        const stunned = allTracks().slice(1).filter(t => STUN_WORDS[t.phases[t.phases.length - 1]]);
        return stunned.map((t) => {
            const theirs = end(t.index);
            if (move === null || theirs === null) return null;
            const n = theirs - move;
            const words = `${STUN_WORDS[t.phases[t.phases.length - 1]]}: ${n > 0 ? '+' : ''}${n}`;
            return stunned.length > 1 ? `${trackName(t.index)}, ${words.toLowerCase()}` : words;
        }).filter(Boolean);
    }

    function copyProblem(cols) {
        const n = counted().length;
        if (n < MIN_PASSES) return n < state.passes.length ? `COPY needs ${MIN_PASSES} passes with these phases.` : `COPY needs ${MIN_PASSES} passes.`;
        const tie = cols.find(c => c.value === null);
        return tie ? `${typeName(tie.type)} is a tie: count another pass.` : '';
    }

    // --- Reading frames ---

    // Each seek waits for the one before: two at once on one video land on neither.
    let queue = Promise.resolve();
    const inTurn = (job) => (queue = queue.then(job, job));

    // A seek ends in seeked, and resolves whether it seeked: showClipFrame says when
    // there is no seek, since the copy is on that frame already.
    function seek(v, frame) {
        return new Promise((done) => {
            const seeked = () => done(true);
            v.addEventListener('seeked', seeked, { once: true });
            if (window.showClipFrame(v, frame) === false) {
                v.removeEventListener('seeked', seeked);
                done(false);
            }
        });
    }
    // The next frame the browser shows of v, or SHOWN_WAIT when it shows none.
    function frameShown(v) {
        return new Promise((done) => {
            if (!v.requestVideoFrameCallback) { done(); return; }
            const late = setTimeout(done, SHOWN_WAIT);
            v.requestVideoFrameCallback(() => { clearTimeout(late); done(); });
        });
    }
    function samePicture(a, b) {
        for (let i = 0; i < a.data.length; i++) if (a.data[i] !== b.data[i]) return false;
        return true;
    }
    /**
     * The second copy's frame, at a size. Every comparison reads both of its frames
     * from that copy, so the one on screen can be anywhere, even mid-seek.
     * @watch Chromium can end a seek with the picture still on the frame before it,
     *   while the video on screen decodes too. That picture is the one drawn before the
     *   seek, so a picture the same as it is drawn again once the browser shows a frame;
     *   a recording's own repeated frame waits that long too.
     */
    async function frameAt(frame, width, height) {
        if (scanner.readyState < 2) await new Promise(done => scanner.addEventListener('loadeddata', done, { once: true }));
        const canvas = el('canvas');
        canvas.width = width;
        canvas.height = height;
        const g = canvas.getContext('2d', { willReadFrequently: true });
        const draw = () => {
            g.drawImage(scanner, 0, 0, width, height);
            return g.getImageData(0, 0, width, height);
        };
        const before = draw();
        if (!(await seek(scanner, frame))) return before;
        const now = draw();
        if (!samePicture(before, now)) return now;
        await frameShown(scanner);
        return draw();
    }
    function grey(image) {
        const d = image.data;
        const out = new Uint8Array(d.length / 4);
        for (let i = 0; i < out.length; i++) out[i] = (d[i * 4] * 3 + d[i * 4 + 1] * 6 + d[i * 4 + 2]) / 10;
        return out;
    }
    const smallGrey = async (frame) => grey(await frameAt(frame, CHECK.width, CHECK.height));
    function changedPixels(a, b, enough = Infinity) {
        let changed = 0;
        for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > LEVEL && ++changed >= enough) break;
        return changed;
    }
    const looksSame = (a, b) => changedPixels(a, b, SAME_MAX) < SAME_MAX;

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
        if (state.same.has(f)) { paintFrameNote(state.same.get(f)); paintTicks(); return; }
        inTurn(async () => {
            if (liveWanted !== f) return;
            const same = looksSame(await smallGrey(f - 1), await smallGrey(f));
            state.same.set(f, same);
            if (liveWanted === f) paintFrameNote(same);
            paintTicks();
            paintStrip();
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
        const shownBox = parts.layer.getBoundingClientRect();
        if (!shownBox.width) return;
        // A square ZOOM_BOX / ZOOM pixels across on screen, in the video's own pixels.
        const across = ZOOM_BOX / ZOOM;
        const w = Math.min(video.videoWidth, across * video.videoWidth / shownBox.width);
        const h = Math.min(video.videoHeight, across * video.videoHeight / shownBox.height);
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

    // --- The strip: one block per frame around the frame on screen ---

    const strip = { start: 0, n: 0, width: 0, key: '', drag: null };
    const bookmarksHere = () => (state.key && state.bookmarks[state.key]) || [];

    // The phase a frame is in on a track, the gap before the other track's first phase,
    // and the phase being marked, which runs up to the frame on screen.
    function frameSpans(t, frame) {
        const m = state.marks[t];
        const spans = state.tracks[t].phases.map((type, i) => ({ type, i, from: m[i], to: m[i + 1] }));
        if (t > 0) spans.unshift({ type: GAP, i: -1, from: state.marks[0][0], to: m[0] });
        const next = nextMark();
        return spans.filter(s => s.from !== null).map((s) => {
            const open = s.to === null && next && next.t === t && next.i === s.i + 1;
            return { ...s, open, to: s.to !== null ? s.to : (open ? Math.max(s.from, frame) : s.from) };
        });
    }

    function stripRow(t, start, n, frame) {
        const row = el('div', 'fc-strip-row');
        row.dataset.fcStripTrack = String(t);
        row.style.setProperty('--fc-blocks', String(n));
        const spans = frameSpans(t, frame);
        const marked = new Set(t === 0 ? bookmarksHere() : []);
        for (let k = start; k < start + n; k++) {
            const span = spans.find(s => k >= s.from && k < s.to);
            let cls = 'fc-block';
            if (span) cls += span.type === GAP ? ' is-gap' : ` phase-solid ${span.type}`;
            if (span && span.open) cls += ' is-open';
            if (k === frame) cls += ' is-here';
            if (state.same.get(k)) cls += ' is-same';
            if (marked.has(k)) cls += ' is-bookmark';
            const block = el('span', cls);
            block.dataset.frame = String(k);
            row.appendChild(block);
        }
        const at = (f) => `${((f - start) / n) * 100}%`;
        const pick = state.region;
        if (pick && pick.t === t) {
            const [from, to] = [state.marks[t][pick.i], state.marks[t][pick.i + 1]];
            if (to > start && from < start + n) {
                const box = el('span', 'fc-strip-pick');
                box.style.left = at(Math.max(start, from));
                box.style.width = `${((Math.min(start + n, to) - Math.max(start, from)) / n) * 100}%`;
                row.appendChild(box);
            }
        }
        state.marks[t].forEach((f, i) => {
            if (f === null || f < start || f > start + n) return;
            const edge = el('span', 'fc-strip-edge');
            edge.style.left = at(f);
            edge.dataset.fcEdge = `${t}:${i}`;
            row.appendChild(edge);
        });
        return row;
    }

    function paintStrip() {
        if (!parts.strip) return;
        const length = state.url ? window.clipLength(video) : 0;
        parts.strip.hidden = !length;
        if (!length) return;
        const frame = window.clipFrame(video);
        // Held still while an edge is dragged, so the edge stays under the pointer.
        let { start, n } = strip;
        if (!strip.drag) {
            n = Math.max(1, Math.min(length, Math.floor(strip.width / BLOCK_MIN)));
            start = Math.max(0, Math.min(length - n, frame - Math.floor(n / 2)));
        }
        // What it shows, and only that: a frame check that finds nothing draws nothing.
        const doubled = [];
        for (let k = start; k < start + n; k++) if (state.same.get(k)) doubled.push(k);
        const key = JSON.stringify([start, n, frame, state.marks, state.region, allTracks().map(t => [t.name, t.phases]), doubled, bookmarksHere(), state.key]);
        if (key === strip.key) return;
        Object.assign(strip, { start, n, key });
        parts.strip.replaceChildren(...allTracks().flatMap(t => [el('span', 'fc-strip-name', trackName(t.index)), stripRow(t.index, start, n, frame)]));
    }

    // On the press, not the click: the strip is drawn again every frame while the
    // recording plays, and a click whose press and release land on two elements is lost.
    function onStripDown(e) {
        const edge = e.target.closest('[data-fc-edge]');
        if (edge) {
            e.preventDefault();
            const [t, i] = edge.dataset.fcEdge.split(':').map(Number);
            strip.drag = { t, i, row: edge.parentElement.getBoundingClientRect() };
            parts.strip.setPointerCapture(e.pointerId);
            return;
        }
        const block = e.target.closest('.fc-block');
        if (!block) return;
        const k = Number(block.dataset.frame);
        const t = Number(block.parentElement.dataset.fcStripTrack);
        video.pause();
        window.showClipFrame(video, k);
        const i = state.tracks[t].phases.findIndex((type, j) => regionClosed(t, j) && k >= state.marks[t][j] && k < state.marks[t][j + 1]);
        state.region = i < 0 ? null : { t, i };
        paintMarking();
    }
    function onStripMove(e) {
        if (!strip.drag) return;
        const { t, i, row } = strip.drag;
        const f = strip.start + Math.round(((e.clientX - row.left) / row.width) * strip.n);
        if (f !== state.marks[t][i]) setMark(t, i, f);
    }
    function onStripUp() {
        if (!strip.drag) return;
        strip.drag = null;
        paintStrip();
    }

    // --- Drawing the tool ---

    function paintFrameNote(same) {
        parts.frameNote.hidden = !same;
    }
    // On the player's bar: a frame that looks like the one before it, and each bookmark.
    function paintTicks() {
        const bar = root.querySelector('.wiki-player-track');
        if (!bar) return;
        bar.querySelectorAll('.fc-drop-tick, .fc-bookmark-tick').forEach(t => t.remove());
        const length = window.clipLength(video);
        if (!length || !state.url) return;
        const tick = (cls, f) => {
            const mark = el('span', cls);
            mark.style.left = `${(f / length) * 100}%`;
            mark.dataset.frame = String(f);
            bar.appendChild(mark);
        };
        state.same.forEach((same, f) => { if (same) tick('fc-drop-tick', f); });
        bookmarksHere().forEach(f => tick('fc-bookmark-tick', f));
    }

    function paintPhases() {
        const box = parts.phases;
        box.replaceChildren();
        state.tracks.forEach((track, t) => {
            const row = el('div', 'fc-track');
            row.dataset.fcTrack = String(t);
            const head = el('div', 'fc-track-head');
            const name = el('input', 'editor-input fc-track-name');
            name.type = 'text';
            name.value = track.name;
            name.maxLength = NAME_MAX;
            name.setAttribute('aria-label', `Track ${t + 1}, name`);
            name.dataset.fcTrackName = String(t);
            // Everything that shows the name, but not this list: drawing it again would
            // take the field away from under the typing. Its fields' names are changed in
            // place instead, the site's dropdown's button too, which copied its select's.
            name.addEventListener('input', () => {
                track.name = name.value;
                // The hidden select is read by nothing while the dropdown stands in for it.
                row.querySelectorAll('select.fc-phase-type').forEach((pick, p) => {
                    const trigger = pick.nextElementSibling && pick.nextElementSibling.querySelector('[role="combobox"]');
                    if (trigger) trigger.setAttribute('aria-label', phaseLabel(t, p));
                });
                const remove = row.querySelector('.fc-track-remove');
                if (remove) remove.setAttribute('aria-label', removeTrackLabel(t));
                save();
                paintRegions();
                paintPasses();
                paintStrip();
            });
            head.appendChild(name);
            if (t > 0) {
                head.appendChild(button('btn-sys btn-sys-red fc-track-remove', '✖', () => changePhases(() => {
                    state.tracks.splice(t, 1);
                    state.marks.splice(t, 1);
                }), { 'aria-label': removeTrackLabel(t), 'data-fc-remove-track': String(t) }));
            }
            row.appendChild(head);
            const chips = el('div', 'fc-phase-list');
            track.phases.forEach((type, p) => {
                const chip = el('div', 'fc-phase');
                const pick = el('select', 'editor-select fc-phase-type');
                pick.setAttribute('aria-label', phaseLabel(t, p));
                phaseTypes().forEach((key) => {
                    const option = el('option', '', typeName(key));
                    option.value = key;
                    option.selected = key === type;
                    pick.appendChild(option);
                });
                pick.addEventListener('change', () => changePhases(() => { track.phases[p] = pick.value; }));
                chip.append(swatch(type), pick);
                if (track.phases.length > 1) {
                    chip.appendChild(button('btn-sys btn-sys-regular fc-phase-remove', '✖',
                        () => changePhases(() => removePhase(t, p)), { 'aria-label': `Remove ${typeName(type)}` }));
                }
                chips.appendChild(chip);
            });
            chips.appendChild(button('btn-sys btn-sys-blue fc-phase-add', '+ PHASE', () => changePhases(() => {
                // The last phase's end becomes the new one's start.
                track.phases.push('bg-tick-active');
                state.marks[t].push(null);
            }), { 'data-fc-add-phase': String(t) }));
            row.appendChild(chips);
            box.appendChild(row);
        });
        // A projectile, a second hitbox, a summon: as many tracks as the move needs.
        box.appendChild(button('btn-sys btn-sys-blue fc-track-add', '+ TRACK', () => changePhases(() => {
            state.tracks.push({ name: `Track ${state.tracks.length + 1}`, phases: ['bg-tick-active'] });
            state.marks.push([null, null]);
        }), { 'data-fc-add-track': '' }));
    }

    // The phases on either side keep their frames: the one before grows over it, or,
    // for the first phase, the one after starts where it did.
    function removePhase(t, p) {
        const phases = state.tracks[t].phases;
        state.marks[t].splice(p === phases.length - 1 ? p + 1 : p, 1);
        phases.splice(p, 1);
    }

    // Nothing is lost: a pass keeps the phases it was counted with, and the marks stay.
    function changePhases(change) {
        change();
        state.region = null;
        save();
        paintAll();
    }

    function say(text) {
        parts.markNote.textContent = text;
    }

    function paintRegions() {
        const box = parts.regions;
        box.replaceChildren();
        allTracks().forEach((t) => {
            const row = el('div', 'fc-region-row');
            row.appendChild(el('span', 'fc-region-track', trackName(t.index)));
            const m = state.marks[t.index];
            if (t.index > 0) {
                const press = state.marks[0][0];
                const gap = el('span', 'fc-region is-gap', 'Gap ');
                gap.appendChild(el('span', 'fc-region-count', press !== null && m[0] !== null ? String(m[0] - press) : '-'));
                row.appendChild(gap);
            }
            t.phases.forEach((type, i) => {
                const closed = regionClosed(t.index, i);
                const picked = !!(state.region && state.region.t === t.index && state.region.i === i);
                const chip = button(`fc-region${picked ? ' is-picked' : ''}`, undefined, () => {
                    state.region = picked ? null : { t: t.index, i };
                    paintMarking();
                }, { 'aria-pressed': String(picked), 'data-fc-region': `${t.index}:${i}` });
                chip.disabled = !closed;
                chip.append(swatch(type), `${typeName(type)} `, el('span', 'fc-region-count', closed ? String(m[i + 1] - m[i]) : '-'));
                row.appendChild(chip);
            });
            box.appendChild(row);
        });
    }

    function paintMarking() {
        paintRegions();
        const next = nextMark();
        parts.next.textContent = next ? `Next: ${markName(next.t, next.i)}` : 'Next: ADD PASS';
        parts.markBtn.disabled = !state.url || !next;
        parts.takeBack.disabled = !markOrder().some(m => m.f !== null);
        parts.addPass.disabled = !state.url || !!next;
        paintStrip();
    }

    function paintPasses() {
        const cols = agreed();
        const fitting = counted();
        const table = parts.table;
        table.replaceChildren();
        const head = el('thead');
        const tracksRow = el('tr');
        tracksRow.append(el('th', '', ''), el('th', '', ''), el('th', '', ''));
        allTracks().forEach((t) => {
            const th = el('th', 'fc-col-track', trackName(t.index));
            th.colSpan = cols.filter(c => c.track === t.index).length;
            tracksRow.appendChild(th);
        });
        tracksRow.append(el('th', '', ''), el('th', '', ''));
        const namesRow = el('tr');
        namesRow.append(el('th', '', 'Pass'), el('th', '', 'Recording'), el('th', '', 'Frames'));
        cols.forEach(c => namesRow.appendChild(el('th', '', typeName(c.type))));
        namesRow.append(el('th', '', 'Frame drops'), el('th', '', ''));
        head.append(tracksRow, namesRow);

        const body = el('tbody');
        state.passes.forEach((pass, n) => {
            const row = el('tr', fits(pass) ? '' : 'is-other');
            row.dataset.fcPass = String(n);
            row.append(el('td', '', String(n + 1)), el('td', 'fc-pass-name', pass.name), placeCell(pass));
            if (fits(pass)) {
                pass.counts.flat().forEach((v, k) => {
                    const cell = el('td', 'fc-count', String(v));
                    // Not the count seen most often: the pass to look at again.
                    if (cols[k].value !== null && v !== cols[k].value) {
                        cell.classList.add('is-odd');
                        cell.dataset.tip = `Not the Mode (${cols[k].value})`;
                    }
                    row.appendChild(cell);
                });
            } else {
                // Under its own tracks and phases, which are not the columns.
                const cell = el('td', 'fc-other-counts', countsWords(pass.tracks, pass.counts));
                cell.colSpan = cols.length;
                row.appendChild(cell);
            }
            const drops = el('td', 'fc-pass-drops');
            paintDrops(drops, pass);
            const remove = el('td');
            remove.appendChild(button('btn-sys btn-sys-red fc-pass-remove', '✖', () => {
                state.removed = { pass: state.passes.splice(n, 1)[0], at: n };
                if (state.loop && state.loop.pass === pass) video.pause();
                save();
                paintPasses();
                paintRepeats();
            }, { 'aria-label': `Remove pass ${n + 1}` }));
            row.append(drops, remove);
            body.appendChild(row);
        });

        const foot = el('tfoot');
        // Each label spans the pass, its recording and its frames, so the widest of them
        // does not widen the pass number's column.
        const label = (text) => {
            const th = el('th', '', text);
            th.colSpan = 3;
            return th;
        };
        const card = el('tr', 'fc-agreed');
        card.appendChild(label('Mode'));
        const agree = el('tr', 'fc-agree');
        agree.appendChild(label('Mode\'s ratio'));
        cols.forEach((c) => {
            const cell = el('td', 'fc-count', fitting.length ? (c.value === null ? 'tie' : String(c.value)) : '-');
            if (fitting.length && c.value === null) cell.classList.add('is-tie');
            if (c.spread > 1) cell.classList.add('is-spread');
            card.appendChild(cell);
            agree.appendChild(el('td', 'fc-count', fitting.length ? `${c.agree} of ${fitting.length}` : '-'));
        });
        card.append(el('td'), el('td'));
        agree.append(el('td'), el('td'));
        foot.append(card, agree);
        table.append(head, body, foot);

        const ahead = advantages(cols);
        parts.advantage.textContent = ahead.join('\n');
        parts.advantage.hidden = !ahead.length;
        parts.otherNote.hidden = fitting.length === state.passes.length;
        const problem = copyProblem(cols);
        parts.copy.disabled = !!problem;
        parts.copyNote.textContent = problem;
        parts.clear.disabled = !state.passes.length;
        const gone = state.removed;
        parts.undoNote.textContent = gone ? `Pass ${gone.at + 1} removed.` : '';
        parts.undo.hidden = !gone;
    }

    // Where in the recording a pass was counted, and GO to see it, on that recording.
    function placeCell(pass) {
        const cell = el('td');
        if (!pass.marks) { cell.textContent = '-'; return cell; }
        const frames = pass.marks.flat();
        const [from, to] = [Math.min(...frames), Math.max(...frames)];
        const place = el('div', 'fc-pass-place');
        place.appendChild(el('span', 'fc-pass-frames', `${from} to ${to}`));
        cell.appendChild(place);
        if (pass.key && pass.key === state.key) {
            // Together, under the frames when the column is narrow.
            const acts = el('span', 'fc-pass-acts');
            acts.append(
                button('btn-sys btn-sys-regular fc-pass-go', 'GO', () => goToFrame(from), { 'aria-label': `Go to frame ${from}` }),
                button('btn-sys btn-sys-regular fc-pass-loop', 'LOOP', () => toggleLoop(pass, from, to),
                    { 'aria-pressed': String(!!state.loop && state.loop.pass === pass) }),
            );
            place.appendChild(acts);
        }
        return cell;
    }

    // Each pass's LOOP, pressed while that pass plays: in place, since the table is not
    // drawn again for it.
    function paintLoops() {
        parts.table.querySelectorAll('.fc-pass-loop').forEach((b) => {
            const pass = state.passes[Number(b.closest('tr').dataset.fcPass)];
            b.setAttribute('aria-pressed', String(!!state.loop && state.loop.pass === pass));
        });
    }

    // A 30 fps recording counted in the game's 60ths shows each of its frames twice, so
    // about every other frame looks like the one before, seldom two in a row. Frames
    // standing still, which a 60 fps recording has too, come in runs.
    function looksLike30(pass) {
        const drops = pass.drops || [];
        if (!pass.marks || drops.length < HALF_RATE.least) return false;
        const frames = pass.marks.flat();
        const checked = Math.max(...frames) - Math.min(...frames);
        const seen = new Set(drops);
        const alone = drops.filter(f => !seen.has(f - 1)).length;
        return drops.length >= checked * HALF_RATE.share && alone >= drops.length * HALF_RATE.alone;
    }

    function paintDrops(cell, pass) {
        cell.classList.toggle('has-drops', !!(pass.drops && pass.drops.length));
        delete cell.dataset.tip;
        if (pass.drops === null) cell.textContent = '…';
        else if (looksLike30(pass)) {
            cell.textContent = '⚠ 30 fps';
            cell.dataset.tip = 'Every other frame looks the same as the one before, as in a 30 fps recording. Counts need a 60 fps one.';
        } else if (pass.drops.length) {
            cell.textContent = `⚠ ${pass.drops.length}`;
            cell.dataset.tip = pass.drops.map(f => `Frame ${f} looks the same as frame ${f - 1}`).join('\n');
        } else cell.textContent = '0';
    }

    // The bookmark buttons follow the frame on screen, so this runs with the strip.
    function paintRepeats() {
        if (!parts.bookmark) return;
        const open = !!state.url && !!window.clipLength(video);
        const f = window.clipFrame(video);
        const list = bookmarksHere();
        parts.bookmark.disabled = !open;
        parts.bookmark.setAttribute('aria-pressed', String(open && list.includes(f)));
        parts.bookBack.disabled = !open || !list.some(b => b < f);
        parts.bookNext.disabled = !open || !list.some(b => b > f);
        const count = !open ? '' : (list.length === 1 ? '1 bookmark' : `${list.length} bookmarks`);
        if (parts.bookCount.textContent !== count) parts.bookCount.textContent = count;
        parts.find.disabled = !open || (!state.finding && !lastPassHere());
        parts.find.textContent = state.finding ? 'STOP' : 'FIND NEXT REPEAT';
    }

    function paintAll() {
        paintPhases();
        paintMarking();
        paintPasses();
        paintRepeats();
    }

    // --- What the buttons do ---

    function openFile(file) {
        if (!file) return;
        if (!/^video\//.test(file.type) && !/\.(mp4|webm|mkv|mov|m4v)$/i.test(file.name)) {
            parts.fileNote.textContent = 'That is not a video.';
            return;
        }
        if (state.finding) state.finding.stopped = true;
        state.loop = null;
        if (state.url) URL.revokeObjectURL(state.url);
        state.url = URL.createObjectURL(file);
        state.file = file.name;
        state.key = `${file.name}:${file.size}`;
        state.same = new Map();
        parts.fileName.textContent = file.name;
        parts.fileNote.textContent = '';
        parts.findNote.textContent = '';
        video.src = state.url;
        scanner.src = state.url;
        resetMarks();
        say('');
        paintAll();
        paintTicks();
        paintFrameNote(false);
    }

    // Any frame, paused there: past the ends it holds on the first or the last.
    function goToFrame(frame) {
        if (!state.url || !window.clipLength(video)) return;
        video.pause();
        window.showClipFrame(video, frame);
    }
    const step = (frames) => goToFrame(window.clipFrame(video) + frames);

    /**
     * A pass played from its first mark to its last, over and over, at the speed picked;
     * LOOP again, a pause, a step or a mark stops it.
     * @watch the wrap is in the player's paintProgress, which runs every frame it plays
     */
    function toggleLoop(pass, from, to) {
        const again = !!state.loop && state.loop.pass === pass;
        state.loop = null;
        if (again) {
            video.pause();
        } else {
            // The frame after the move, or the recording's last frame when that is past it.
            state.loop = { pass, from, to: Math.min(to, window.clipLength(video) - 1) };
            window.showClipFrame(video, from);
            video.play().catch((e) => {
                console.error('[Frame Counter] The recording would not play:', e);
                state.loop = null;
                paintLoops();
            });
        }
        paintLoops();
    }
    function keepLooping() {
        const loop = state.loop;
        if (loop && !video.paused && window.clipFrame(video) >= loop.to) window.showClipFrame(video, loop.from);
    }

    // The next mark in order, on the frame on screen, unless it would leave a phase with
    // no frames or put the other track's phase before the press.
    function mark() {
        if (!state.url || !window.clipLength(video)) return;
        if (state.loop) video.pause();
        const next = nextMark();
        if (!next) return;
        const f = window.clipFrame(video);
        const { lo, hi } = markLimits(next.t, next.i);
        const name = markName(next.t, next.i);
        if (f < lo.f) {
            const [t, j] = lo.by;
            say(t !== next.t ? `${name} must not be before ${markName(t, j)}.` : `${name} must be after ${markName(t, j)}.`);
            return;
        }
        if (f > hi.f) {
            say(`${name} must be before ${markName(...hi.by)}.`);
            return;
        }
        state.marks[next.t][next.i] = f;
        say('');
        paintMarking();
    }

    // The last mark set, in MARK's order, back to unset.
    function takeBack() {
        const last = markOrder().filter(m => m.f !== null).pop();
        if (!last) return;
        state.marks[last.t][last.i] = null;
        if (state.region && !regionClosed(state.region.t, state.region.i)) state.region = null;
        say('');
        paintMarking();
    }

    // [ puts the picked phase's first frame on the frame on screen, ] its last.
    function moveEdge(side) {
        if (!state.url || !window.clipLength(video)) return;
        if (!state.region) { say('Click a phase on the strip first.'); return; }
        const { t, i } = state.region;
        const f = window.clipFrame(video);
        say('');
        if (side === 'start') setMark(t, i, f);
        else setMark(t, i + 1, f + 1);
    }

    function addPass() {
        if (!state.url || nextMark()) return;
        state.removed = null;
        const marks = state.marks.map(m => m.slice());
        const pass = {
            name: state.file,
            key: state.key,
            tracks: state.tracks.map(t => ({ name: t.name, phases: t.phases.slice() })),
            counts: countsOf(state.marks),
            marks,
            drops: null,
        };
        state.passes.push(pass);
        const frames = marks.flat();
        const last = Math.max(...frames);
        resetMarks();
        say('');
        save();
        paintMarking();
        paintPasses();
        // On to the next repeat: the next bookmark past the move, or the frame after it.
        const ahead = bookmarksHere().find(b => b > last);
        video.pause();
        window.showClipFrame(video, ahead === undefined ? last : ahead);
        paintRepeats();
        // Every frame the pass counted, against the one before it, up to the last mark.
        framesLikeTheLast(Math.min(...frames) + 1, last).then((drops) => {
            pass.drops = drops;
            save();
            // Its own cell only: redrawing the table under a click on it would lose the click.
            const row = parts.table.querySelector(`tr[data-fc-pass="${state.passes.indexOf(pass)}"]`);
            if (row) paintDrops(row.querySelector('.fc-pass-drops'), pass);
            paintTicks();
            paintStrip();
        });
    }

    async function clearPasses() {
        if (!(await window.siteConfirm('Every pass goes, on this device.', { title: 'CLEAR THE PASSES?', confirmText: 'CLEAR' }))) return;
        state.passes = [];
        state.removed = null;
        save();
        paintPasses();
        paintRepeats();
    }

    // The pass ✖ took out, back in its place. Only until the passes change again.
    function undoRemove() {
        const gone = state.removed;
        if (!gone) return;
        state.removed = null;
        state.passes.splice(Math.min(gone.at, state.passes.length), 0, gone.pass);
        save();
        paintPasses();
        paintRepeats();
    }

    // --- Long recordings: bookmarks and the next repeat ---

    // B on a frame with a bookmark takes it away; while the recording plays, it lands
    // on the frame showing when it was pressed.
    function toggleBookmark() {
        if (!state.url || !window.clipLength(video)) return;
        const f = window.clipFrame(video);
        const list = bookmarksHere().filter(b => b !== f);
        if (list.length === bookmarksHere().length) list.push(f);
        list.sort((a, b) => a - b);
        if (list.length) state.bookmarks[state.key] = list;
        else delete state.bookmarks[state.key];
        save();
        paintTicks();
        paintRepeats();
        paintStrip();
    }
    function goBookmark(way) {
        if (!state.url) return;
        const f = window.clipFrame(video);
        const list = bookmarksHere();
        const to = way > 0 ? list.find(b => b > f) : list.filter(b => b < f).pop();
        if (to === undefined) return;
        video.pause();
        window.showClipFrame(video, to);
    }

    /** The last pass counted on the recording open now, with its marks. */
    function lastPassHere() {
        for (let n = state.passes.length - 1; n >= 0; n--) {
            const p = state.passes[n];
            if (p.key && p.key === state.key && p.marks && p.marks[0].length) return p;
        }
        return null;
    }

    /**
     * A guess at where the move starts again: the next frame that looks like the last
     * pass's first Active frame, less that pass's frames before it. Null when nothing
     * ahead looks like it, or the search was stopped.
     * @watch it looks for the Active frame, not the press: a press often looks like
     *   standing still, and so does every frame between repeats.
     */
    async function searchAhead(pass, job) {
        const move = pass.marks[0];
        const active = pass.tracks[0].phases.indexOf('bg-tick-active');
        const ref = move[Math.max(0, active)];
        const back = ref - move[0];
        const length = window.clipLength(video);
        const end = Math.min(length - 1, Math.max(...pass.marks.flat()));
        const from = Math.max(window.clipFrame(video) + back, end) + 1;
        const to = Math.min(length - 1, from + FIND_SPAN);
        const greyAt = (f) => inTurn(() => smallGrey(f));
        const target = await greyAt(ref);
        // Half as different as the press or the frame after the move counts as alike.
        const unlike = Math.max(changedPixels(target, await greyAt(move[0])), changedPixels(target, await greyAt(end)));
        const alike = Math.max(SAME_MAX, unlike / 2);
        const score = async (f) => changedPixels(target, await greyAt(f));
        let best = null;
        // Frames like it where the search starts are the repeat on screen, still in its
        // Active frames: they are passed first.
        let floor = from;
        for (let f = from; f <= to; f += FIND_STRIDE) {
            if (job.stopped) return null;
            parts.findNote.textContent = `Searching: frame ${f}`;
            const s = await score(f);
            if (floor === f && s <= alike) { floor = f + FIND_STRIDE; continue; }
            if (best && s >= best.s) break;
            if (best || s <= alike) best = { f, s };
        }
        if (!best || job.stopped) return null;
        for (let f = Math.max(floor, best.f - FIND_STRIDE + 1); f <= Math.min(to, best.f + FIND_STRIDE - 1); f++) {
            if (job.stopped) return null;
            const s = await score(f);
            if (s < best.s) best = { f, s };
        }
        return Math.max(0, best.f - back);
    }

    async function findNextRepeat() {
        if (state.finding) { state.finding.stopped = true; return; }
        const pass = lastPassHere();
        if (!pass || !state.url) return;
        const job = { stopped: false };
        state.finding = job;
        video.pause();
        paintRepeats();
        let found = null;
        try {
            found = await searchAhead(pass, job);
        } catch (e) {
            console.error('[Frame Counter] The search failed:', e);
            parts.findNote.textContent = 'The search failed. Try again.';
            return;
        } finally {
            if (state.finding === job) state.finding = null;
            paintRepeats();
        }
        if (job.stopped) { parts.findNote.textContent = ''; return; }
        if (found === null) { parts.findNote.textContent = 'No repeat found ahead.'; return; }
        parts.findNote.textContent = `Frame ${found} looks like the next repeat.`;
        window.showClipFrame(video, found);
    }

    /**
     * The agreed counts as Frame Track tracks, in the Skill Card's own shape, each
     * with its name as its header.
     */
    function trackFromCounts(cols) {
        const bars = allTracks().map((t) => {
            const phases = cols.filter(c => c.track === t.index).filter(c => c.value > 0).map(c => ({
                duration: c.value,
                styleClass: c.type,
                label: c.type === GAP ? '' : `${typeName(c.type)}: ${c.value}f`,
            }));
            return { headerInfo: trackName(t.index), phases };
        });
        const length = Math.max(...bars.map(b => b.phases.reduce((sum, p) => sum + p.duration, 0)));
        return { bars, length, passes: counted().length };
    }

    // A pass's counts in words, by track: "Move track (Startup 12, Active 3), ...".
    function countsWords(tracks, counts) {
        const cols = columnsOf(tracks);
        const all = counts.flat();
        return withIndex(tracks).map((t) => {
            const words = cols.map((c, k) => ({ c, v: all[k] })).filter(x => x.c.track === t.index).map(x => `${typeName(x.c.type)} ${x.v}`);
            return `${nameOf(t, t.index)} (${words.join(', ')})`;
        }).join(', ');
    }

    function copyText(cols) {
        const lines = allTracks().map(t => `${trackName(t.index)}: ${cols.filter(c => c.track === t.index && c.type !== GAP).map(c => `${typeName(c.type)} ${c.value}f`).join(', ')}`)
            .concat(advantages(cols));
        const passes = counted();
        const each = passes.map((p, n) => `${n + 1}. ${p.name}: ${countsWords(state.tracks, p.counts)}`);
        return [...lines, '', `${passes.length} passes:`, ...each].join('\n');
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

    // Every key the tool answers, in the KEYS box's order: the handler and the box both
    // read this list. A key with shift is pressed with Shift, one without, without it.
    const KEYS = [
        { code: 'Space', words: 'Space', what: 'Play or pause', act: () => playPause() },
        { code: 'KeyK', words: 'K', what: 'Play or pause', act: () => playPause() },
        { code: 'Comma', words: ',', what: 'Back 1 frame', act: () => step(-1) },
        { code: 'Period', words: '.', what: 'On 1 frame', act: () => step(1) },
        { code: 'Comma', shift: true, words: 'Shift + ,', what: 'Back 10 frames', act: () => step(-10) },
        { code: 'Period', shift: true, words: 'Shift + .', what: 'On 10 frames', act: () => step(10) },
        { code: 'KeyM', words: 'M', what: 'Mark', act: () => mark() },
        { code: 'Backspace', words: 'Backspace', what: 'Take back the last mark', act: () => takeBack() },
        { code: 'BracketLeft', words: '[', what: 'The picked phase starts on this frame', act: () => moveEdge('start') },
        { code: 'BracketRight', words: ']', what: 'The picked phase ends on this frame', act: () => moveEdge('end') },
        { code: 'Enter', words: 'Enter', what: 'Add the pass', act: () => addPass() },
        { code: 'KeyB', words: 'B', what: 'Bookmark this frame, or take its bookmark away', act: () => toggleBookmark() },
        { code: 'KeyN', words: 'N', what: 'Next bookmark', act: () => goBookmark(1) },
        { code: 'KeyN', shift: true, words: 'Shift + N', what: 'Bookmark before', act: () => goBookmark(-1) },
        // By the character, wherever a keyboard puts it.
        { char: '?', words: '?', what: 'This list', act: () => openKeys() },
    ];

    function onKey(e) {
        if (!root || !root.isConnected || e.ctrlKey || e.metaKey || e.altKey) return;
        const target = e.target;
        if (!(root.contains(target) || target === document.body)) return;
        // Typing, and the site's dropdowns, which take letters to find an option.
        if (target.closest && target.closest('input, textarea, select, [contenteditable="true"], [role="combobox"], [role="listbox"]')) return;
        // Space and Enter press a button, a link or a control that has the focus.
        if ((e.code === 'Space' || e.code === 'Enter') && target.closest && target.closest('button, a[href], summary, [tabindex]')) return;
        if (document.querySelector('dialog[open]')) return;
        const key = KEYS.find(k => (k.char ? e.key === k.char : k.code === e.code && !!k.shift === e.shiftKey));
        if (!key) return;
        e.preventDefault();
        key.act();
    }

    // The player's own button, so a key does what pressing it does.
    function playPause() {
        const toggle = root.querySelector('.fc-player [data-player-toggle]');
        if (state.url && toggle) toggle.click();
    }

    // Built the first time it opens, and kept: the list never changes.
    function keysDialog() {
        if (parts.keysBox) return parts.keysBox;
        const box = el('dialog', 'site-dialog dialog-md fc-keys-dialog');
        box.setAttribute('aria-labelledby', 'fc-keys-title');
        const head = el('div', 'dialog-header');
        const title = el('h3', '', 'KEYS');
        title.id = 'fc-keys-title';
        head.appendChild(title);
        const list = el('table', 'fc-keys');
        KEYS.forEach((k) => {
            const row = el('tr');
            const cell = el('td', 'fc-keys-key');
            const kbd = el('kbd', 'sc-kbd', k.words);
            kbd.translate = false;
            cell.appendChild(kbd);
            row.append(cell, el('td', '', k.what));
            list.appendChild(row);
        });
        const body = el('div', 'dialog-body');
        body.appendChild(list);
        const foot = el('div', 'dialog-footer');
        foot.appendChild(button('btn-sys btn-sys-regular', 'CLOSE', () => box.close()));
        box.append(head, body, foot);
        document.body.appendChild(box);
        parts.keysBox = box;
        return box;
    }
    function openKeys() {
        window.openDialog(keysDialog(), { light: true });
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

    function buildSteps() {
        const row = el('div', 'fc-steps');
        const way = (sign) => {
            const group = el('div', 'fc-steps-way');
            const sizes = sign < 0 ? STEPS.slice().reverse() : STEPS;
            sizes.forEach((n) => {
                const label = `${sign < 0 ? '-' : '+'}${n}`;
                group.appendChild(button('wiki-player-btn wiki-player-word fc-step', label, () => step(sign * n),
                    { 'aria-label': `${label} frames`, 'data-fc-step': String(sign * n) }));
            });
            return group;
        };
        // Straight to a frame by its number, Enter or GO.
        const field = el('input', 'editor-input fc-goto-input');
        field.type = 'number';
        field.min = '0';
        field.step = '1';
        field.placeholder = 'Frame';
        field.setAttribute('aria-label', 'Go to frame');
        const go = () => {
            const n = Number(field.value);
            if (field.value.trim() !== '' && Number.isInteger(n)) goToFrame(n);
        };
        field.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
        const goto = el('div', 'fc-goto');
        goto.append(field, button('btn-sys btn-sys-regular fc-goto-btn', 'GO', go, { 'aria-label': 'Go to the frame typed' }));
        row.append(way(-1), way(1), goto);
        return row;
    }

    async function build(mount, { page = {} } = {}) {
        load();
        resetMarks();
        root = el('div', 'fc-tool');

        const phasing = section('fc-phasing', 'Phases', 'You need to define the move segments/phases first, such as: does this move have multiple active hitboxes/phases in between its attack, or does this move have some special property that doesn\'t allow it to be expressed normally, etc.');
        parts.phases = el('div', 'fc-phases');
        phasing.appendChild(parts.phases);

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
        open.append(pick, fileInput, parts.fileName, parts.fileNote,
            button('btn-sys btn-sys-regular fc-keys-btn', 'KEYS', openKeys, { 'aria-keyshortcuts': '?' }));
        // Only once the page has a section to read it from, with a step in it.
        const tour = tourBlocks(page);
        if (tour.some(b => b.type === 'heading' && headingSize(b) === 3)) {
            open.appendChild(button('btn-sys btn-sys-regular fc-tour-btn', 'TUTORIAL', () => startTour(tour)));
        }

        const switches = el('div', 'fc-switches');
        switches.append(
            toggle('Difference view', (on) => { state.diff = on; paintDiff(); }),
            toggle('Zoom', (on) => { state.zoom = on; paintZoom(); }),
        );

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

        // Everything on the strip has a button or a key too, so it is left out of what a
        // screen reader reads.
        parts.strip = el('div', 'fc-strip');
        parts.strip.hidden = true;
        parts.strip.setAttribute('aria-hidden', 'true');
        parts.strip.addEventListener('pointerdown', onStripDown);
        parts.strip.addEventListener('pointermove', onStripMove);
        parts.strip.addEventListener('pointerup', onStripUp);
        parts.strip.addEventListener('lostpointercapture', onStripUp);
        const main = el('div', 'fc-main');
        main.append(player, buildSteps(), parts.strip);

        parts.zoom = el('canvas', 'fc-zoom-canvas');
        parts.zoomBox = el('div', 'fc-zoom');
        parts.zoomBox.hidden = true;
        parts.zoomBox.appendChild(parts.zoom);
        const view = el('div', 'fc-view');
        view.append(main, parts.zoomBox);

        parts.frameNote = el('p', 'fc-frame-note', 'This frame looks the same as the one before.');
        parts.frameNote.hidden = true;

        const marking = section('fc-marking', 'Marks', 'Press MARK on the first frame of each phase, then on the frame after the last one. To fix a phase, click it, go to a frame and press [ or ], or drag its edge on the strip.');
        parts.next = el('p', 'fc-next');
        parts.regions = el('div', 'fc-regions');
        const markRow = el('div', 'fc-mark-actions');
        parts.markBtn = button('btn-sys btn-sys-green fc-mark-btn', 'MARK', mark, { 'aria-keyshortcuts': 'M' });
        parts.takeBack = button('btn-sys btn-sys-regular', 'TAKE BACK', takeBack, { 'aria-keyshortcuts': 'Backspace' });
        parts.addPass = button('btn-sys btn-sys-blue fc-add-pass', 'ADD PASS', addPass, { 'aria-keyshortcuts': 'Enter' });
        parts.markNote = el('span', 'fc-mark-note');
        parts.markNote.setAttribute('role', 'status');
        markRow.append(parts.markBtn, parts.takeBack, parts.addPass, parts.markNote);
        marking.append(parts.next, parts.regions, markRow);

        const repeats = section('fc-repeats', 'Repeats', 'For a long recording of the same move: press B on each repeat as it plays, then NEXT and BACK go between them.');
        const bookRow = el('div', 'fc-repeat-actions');
        bookRow.setAttribute('role', 'group');
        bookRow.setAttribute('aria-label', 'Bookmarks');
        parts.bookBack = button('btn-sys btn-sys-regular fc-book-back', 'BACK', () => goBookmark(-1), { 'aria-keyshortcuts': 'Shift+N' });
        parts.bookmark = button('btn-sys btn-sys-regular fc-bookmark', 'BOOKMARK', toggleBookmark, { 'aria-keyshortcuts': 'B', 'aria-pressed': 'false' });
        parts.bookNext = button('btn-sys btn-sys-regular fc-book-next', 'NEXT', () => goBookmark(1), { 'aria-keyshortcuts': 'N' });
        parts.bookCount = el('span', 'fc-book-count');
        parts.find = button('btn-sys btn-sys-blue fc-find', 'FIND NEXT REPEAT', findNextRepeat,
            { 'data-tip': 'A guess: it looks up to 60 seconds ahead for a frame like the last pass\'s first Active frame.' });
        parts.findNote = el('span', 'fc-find-note');
        parts.findNote.setAttribute('role', 'status');
        bookRow.append(parts.bookBack, parts.bookmark, parts.bookNext, parts.bookCount, parts.find, parts.findNote);
        repeats.appendChild(bookRow);

        const passing = section('fc-passing', 'Passes', 'Count the move 3 times or more. Each phase takes its Mode, the count seen most often.');
        // Not the Table Block's .update-table: the format tags style every cell of one,
        // and a file's name is not page text.
        const scroll = el('div', 'fc-table-scroll');
        parts.table = el('table', 'fc-passes');
        scroll.appendChild(parts.table);
        // A frame data word and a number: kept in English.
        parts.advantage = el('p', 'fc-advantage');
        parts.advantage.translate = false;
        parts.advantage.hidden = true;
        parts.otherNote = el('p', 'fc-other-note', 'Greyed passes were counted with other phases and are left out of the Mode.');
        parts.otherNote.hidden = true;
        const copyRow = el('div', 'fc-copy-row');
        parts.copy = button('btn-sys btn-sys-green fc-copy', 'COPY', copy);
        parts.clear = button('btn-sys btn-sys-red', 'CLEAR', clearPasses);
        parts.copyNote = el('span', 'fc-copy-note');
        parts.copyNote.setAttribute('role', 'status');
        parts.undoNote = el('span', 'fc-undo-note');
        parts.undoNote.setAttribute('role', 'status');
        parts.undo = button('btn-sys btn-sys-regular fc-undo', 'UNDO', undoRemove);
        parts.undo.hidden = true;
        copyRow.append(parts.copy, parts.clear, parts.copyNote, parts.undoNote, parts.undo);
        passing.append(scroll, parts.advantage, parts.otherNote, copyRow);

        root.append(phasing, open, switches, view, parts.frameNote, marking, repeats, passing, scanner);
        mount.replaceChildren(root);

        await window.loadPlayer();
        window.dressPlayer(player);
        // The strip and the bookmark buttons follow the frame wherever the player draws it:
        // every seek, and every frame while it plays.
        const paintProgress = player.paintProgress;
        player.paintProgress = () => { keepLooping(); paintProgress(); paintStrip(); paintRepeats(); };
        new ResizeObserver(() => { strip.width = main.clientWidth; paintStrip(); }).observe(main);
        video.addEventListener('seeked', () => { checkShownFrame(); paintDiff(); paintZoom(); });
        video.addEventListener('loadedmetadata', () => { paintTicks(); paintZoom(); paintMarking(); paintRepeats(); });
        video.addEventListener('timeupdate', () => { if (!video.paused) paintZoom(); });
        video.addEventListener('pause', () => {
            // The loop never pauses, so a pause is someone stopping it.
            if (state.loop) { state.loop = null; paintLoops(); }
            checkShownFrame();
            paintDiff();
        });
        paintAll();
    }

    document.addEventListener('keydown', onKey);
    window.registerWikiTool(PAGE_ID, build);
})();
