/**
 * The editor's notepad: plain notes kept with the account, in a window that floats over
 * the editor. Typing [] makes a checkbox.
 * @since v1.4
 * @touches editor_notes (the writer's own rows), openAuthModal, confirmDelete,
 *   localStorage dsl_notes_window and dsl_notes_open (its place and the note it showed, on
 *   this device) and dsl_notes_unsaved (what has not reached the database yet)
 * @watch the window itself takes the focus (tabindex -1), so a press on its empty parts
 *   still leaves the editor's keys alone. A checkbox is a character of the text (☐ or ☑), so a note stays plain text and
 *   the field keeps the browser's own undo, selection and paste. The field's letters are
 *   transparent over .notes-paper, which draws the same text with its boxes: the two must
 *   share every measure of the type (editor-notes.css). A save names the version it read:
 *   when another tab has changed the note, both texts are kept.
 * @see docs/editor.md
 */
(function () {
    'use strict';

    // The database's own limits (editor_notes).
    const LIMITS = { notes: 30, title: 80, body: 20000 };
    const PLACE_KEY = 'dsl_notes_window';
    const OPEN_KEY = 'dsl_notes_open';
    const UNSAVED_KEY = 'dsl_notes_unsaved';
    const OFF = '☐';
    const ON = '☑';
    const SAVE_AFTER = 800;
    const PHONE = window.matchMedia('(max-width: 768px)');

    const make = (tag, attrs = {}, text = '') => {
        const el = document.createElement(tag);
        Object.entries(attrs).forEach(([name, value]) => el.setAttribute(name, value));
        if (text) el.textContent = text;
        return el;
    };
    const table = () => window.supabaseClient.from('editor_notes');
    const stored = (key) => {
        try { return JSON.parse(localStorage.getItem(key)) || {}; } catch (e) { return {}; }
    };
    const store = (key, value) => {
        // A full or blocked storage costs the window its place, never the typing.
        try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { console.warn('[Notes] Not kept on this device:', e); }
    };

    let userId = null;
    // Each { id, title, body, version, saved: { title, body } }.
    let notes = [];
    let current = null;
    let saveTimer = 0;

    // --- The window ---

    const box = make('section', { class: 'notes-window', role: 'dialog', 'aria-labelledby': 'notes-window-title', tabindex: '-1' });
    const head = make('div', { class: 'notes-head' });
    const shut = make('button', { type: 'button', class: 'notes-close', 'aria-label': 'Close the notes' }, '✖');
    head.append(make('h3', { id: 'notes-window-title' }, 'Notes'), shut);
    const tabs = make('div', { class: 'notes-tabs', role: 'group', 'aria-label': 'Your notes' });
    const title = make('input', { type: 'text', class: 'editor-input notes-title', 'aria-label': 'Title', maxlength: String(LIMITS.title), autocomplete: 'off' });
    const sheet = make('div', { class: 'notes-sheet' });
    const paper = make('div', { class: 'notes-paper', 'aria-hidden': 'true' });
    const field = make('textarea', { class: 'notes-field', 'aria-label': 'Note', maxlength: String(LIMITS.body), spellcheck: 'true' });
    sheet.append(paper, field);
    const foot = make('div', { class: 'notes-foot' });
    const status = make('p', { class: 'notes-status', role: 'status' });
    const remove = make('button', { type: 'button', class: 'btn-sys btn-sys-red notes-delete' }, 'Delete note');
    foot.append(make('p', {}, 'Type [] for a checkbox. Click it, or press Ctrl+Enter on its line, to tick it.'), status, remove);
    const empty = make('div', { class: 'notes-empty' });
    box.append(head, tabs, title, sheet, foot, empty);
    box.hidden = true;

    const say = (text) => { status.textContent = text; };

    // What the window shows without a note open: a message and what to do about it.
    function showEmpty(text, label, onClick) {
        [title, sheet, foot].forEach(el => { el.hidden = true; });
        empty.hidden = false;
        empty.replaceChildren(make('p', {}, text));
        if (!label) return;
        const button = make('button', { type: 'button', class: 'btn-sys btn-sys-green' }, label);
        button.addEventListener('click', onClick);
        empty.append(button);
    }

    // --- Its place: where it was left on this device, whole on the screen ---

    function setPlace() {
        // A phone's window is the screen (editor-notes.css).
        if (PHONE.matches) { box.removeAttribute('style'); return; }
        const kept = stored(PLACE_KEY);
        const width = Math.min(kept.width || 360, window.innerWidth);
        const height = Math.min(kept.height || 440, window.innerHeight);
        const inside = (at, room) => Math.min(Math.max(0, at), Math.max(0, room));
        box.style.width = `${width}px`;
        box.style.height = `${height}px`;
        box.style.left = `${inside(kept.left ?? window.innerWidth - width - 24, window.innerWidth - width)}px`;
        box.style.top = `${inside(kept.top ?? window.innerHeight - height - 96, window.innerHeight - height)}px`;
    }

    function keepPlace() {
        if (box.hidden || PHONE.matches) return;
        const { left, top, width, height } = box.getBoundingClientRect();
        store(PLACE_KEY, { left, top, width, height });
    }

    head.addEventListener('pointerdown', (e) => {
        if (e.button || PHONE.matches || e.target.closest('button')) return;
        e.preventDefault();
        const from = box.getBoundingClientRect();
        const move = (ev) => {
            box.style.left = `${Math.min(Math.max(0, from.left + ev.clientX - e.clientX), window.innerWidth - from.width)}px`;
            box.style.top = `${Math.min(Math.max(0, from.top + ev.clientY - e.clientY), window.innerHeight - from.height)}px`;
        };
        const end = () => {
            head.removeEventListener('pointermove', move);
            head.removeEventListener('pointerup', end);
            head.removeEventListener('pointercancel', end);
            keepPlace();
        };
        head.setPointerCapture(e.pointerId);
        head.addEventListener('pointermove', move);
        head.addEventListener('pointerup', end);
        head.addEventListener('pointercancel', end);
    });
    // The corner that resizes it is the browser's own.
    new ResizeObserver(() => keepPlace()).observe(box);
    window.addEventListener('resize', setPlace);

    // --- Drawing a note ---

    function paintPaper() {
        let at = 0;
        const lines = field.value.split('\n').map((line) => {
            const el = make('div', { class: 'notes-line' });
            let into = el;
            line.split(/([☐☑])/).forEach((part) => {
                if (part === OFF || part === ON) {
                    el.append(make('span', { class: part === ON ? 'notes-box is-on' : 'notes-box', 'data-at': String(at) }, part));
                    into = part === ON ? el.appendChild(make('span', { class: 'notes-done' })) : el;
                } else if (part) into.append(part);
                at += part.length;
            });
            at += 1;
            if (!line) el.append(make('br'));
            return el;
        });
        paper.replaceChildren(...lines);
    }

    function drawTabs() {
        // Drawn again under the press that asked for it: the focus stays in the window.
        const held = tabs.contains(document.activeElement);
        const add = make('button', { type: 'button', class: 'sub-tab notes-add', 'aria-label': 'New note', 'data-tip': 'New note' }, '+');
        add.disabled = notes.length >= LIMITS.notes;
        if (add.disabled) add.setAttribute('data-tip', `${LIMITS.notes} notes at most. Delete one first.`);
        add.addEventListener('click', addNote);
        tabs.replaceChildren(...notes.map((note) => {
            const tab = make('button', { type: 'button', class: note === current ? 'sub-tab is-active' : 'sub-tab', 'aria-pressed': String(note === current) }, note.title.trim() || 'Untitled');
            tab.addEventListener('click', () => show(note));
            return tab;
        }), add);
        if (held) (tabs.querySelector('.is-active') || add).focus();
    }

    function show(note) {
        if (current && current !== note) saveNow(current);
        current = note;
        drawTabs();
        if (!note) {
            showEmpty('No notes yet. They are yours alone, and they stay after you submit.', '+ NEW NOTE', addNote);
            return;
        }
        [title, sheet, foot].forEach(el => { el.hidden = false; });
        empty.hidden = true;
        store(OPEN_KEY, { id: note.id });
        title.value = note.title;
        field.value = note.body;
        paintPaper();
        say(isSaved(note) ? 'Saved with your account.' : 'Not saved yet.');
    }

    // --- Checkboxes ---

    // Puts `text` over a stretch of the field as typing would, so Ctrl+Z takes it back. A
    // field that does not hold the focus is written directly: focusing it would raise a
    // phone's keyboard for a tap on a box.
    function typeOver(start, end, text) {
        if (document.activeElement === field) {
            field.setSelectionRange(start, end);
            if (document.execCommand('insertText', false, text)) return;
        }
        field.setRangeText(text, start, end, 'end');
        field.dispatchEvent(new Event('input', { bubbles: true }));
    }

    function tick(at) {
        const was = field.value[at];
        if (was !== OFF && was !== ON) return;
        const { selectionStart, selectionEnd } = field;
        typeOver(at, at + 1, was === ON ? OFF : ON);
        window.editorSound?.('tick');
        field.setSelectionRange(selectionStart, selectionEnd);
    }

    // The boxes lie over the field and are all of the paper that can be pressed. The press
    // itself does nothing, so the caret stays where it was.
    paper.addEventListener('mousedown', e => e.preventDefault());
    paper.addEventListener('click', (e) => {
        if (e.target.dataset.at) tick(Number(e.target.dataset.at));
    });

    field.addEventListener('input', (e) => {
        const at = field.selectionStart;
        const typed = /^insert/.test(e.inputType || '') && !/FromPaste|FromDrop/.test(e.inputType);
        if (typed && field.value.slice(at - 2, at) === '[]') {
            typeOver(at - 2, at, `${OFF} `);
            return;
        }
        paintPaper();
        changed();
    });
    title.addEventListener('input', () => {
        changed();
        drawTabs();
    });

    // --- Keeping it ---

    const isSaved = note => note.title === note.saved.title && note.body === note.saved.body;

    // What the database has not got yet, on this device, so a closed tab or a lost
    // connection loses nothing.
    function keepUnsaved() {
        const open = notes.filter(note => !isSaved(note));
        if (open.length) store(UNSAVED_KEY, { userId, notes: open.map(({ id, title: t, body, version }) => ({ id, title: t, body, version })) });
        else localStorage.removeItem(UNSAVED_KEY);
    }

    function changed() {
        current.title = title.value;
        current.body = field.value;
        keepUnsaved();
        say('Not saved yet.');
        clearTimeout(saveTimer);
        const note = current;
        saveTimer = setTimeout(() => saveNow(note), SAVE_AFTER);
    }

    async function saveNow(note) {
        if (isSaved(note) || note.saving) return;
        const sent = { title: note.title, body: note.body };
        note.saving = true;
        if (note === current) say('Saving...');
        const { data, error } = await table().update(sent).eq('id', note.id).eq('version', note.version).select('version').maybeSingle();
        if (!error && !data) await keepBoth(note, sent);
        note.saving = false;
        const typedSince = note.title !== sent.title || note.body !== sent.body;
        if (error) {
            if (note === current) say(`Could not save: ${error.message}. It is kept on this device and sent again later.`);
            return;
        }
        if (data) {
            note.version = data.version;
            note.saved = sent;
            if (note === current) say('Saved with your account.');
        }
        keepUnsaved();
        if (typedSince && !isSaved(note) && notes.includes(note)) saveNow(note);
    }

    // The note was changed, or deleted, in another tab: what was typed here becomes a note
    // of its own, and the other tab's stays as it is.
    async function keepBoth(note, sent) {
        const name = `${sent.title.slice(0, LIMITS.title - 7)} (copy)`;
        const made = await table().insert({ title: name, body: sent.body }).select('id, title, body, version').single();
        if (made.error) {
            if (note === current) say(`This note was changed in another tab, and yours could not be kept beside it: ${made.error.message} It is kept on this device.`);
            return;
        }
        const live = await table().select('id, title, body, version').eq('id', note.id).maybeSingle();
        const copy = fresh(made.data);
        // What was typed while the copy was made belongs to it.
        copy.body = note.body;
        notes.push(copy);
        if (live.data) Object.assign(note, fresh(live.data));
        else if (!live.error) notes.splice(notes.indexOf(note), 1);
        if (current === note) show(copy);
        else drawTabs();
        if (!isSaved(copy)) saveNow(copy);
        say(`This note was changed in another tab. Yours is kept as "${name}".`);
    }

    const fresh = ({ id, title: t, body, version }) => ({ id, title: t, body, version, saved: { title: t, body } });

    async function load() {
        const { data, error } = await table().select('id, title, body, version').order('created_at').order('id');
        if (error) {
            showEmpty(`Could not open your notes: ${error.message}`, 'TRY AGAIN', start);
            return;
        }
        const was = current && current.id;
        notes = data.map(fresh);
        // What this device still holds goes back over it, and out again.
        const held = stored(UNSAVED_KEY);
        const waiting = held.userId === userId && Array.isArray(held.notes) ? held.notes : [];
        waiting.forEach((mine) => {
            let note = notes.find(n => n.id === mine.id);
            if (!note) {
                note = fresh({ id: mine.id, title: '', body: '', version: 0 });
                notes.push(note);
            }
            Object.assign(note, { title: mine.title, body: mine.body, version: mine.version });
        });
        current = null;
        show(notes.find(n => n.id === was) || notes.find(n => n.id === stored(OPEN_KEY).id) || notes[0] || null);
        waiting.forEach(mine => saveNow(notes.find(n => n.id === mine.id)));
    }

    async function addNote() {
        const { data, error } = await table().insert({ title: 'New note', body: '' }).select('id, title, body, version').single();
        if (error) { say(error.message); return; }
        const note = fresh(data);
        notes.push(note);
        show(note);
        title.focus();
        title.select();
    }

    remove.addEventListener('click', async () => {
        const note = current;
        if ((note.body.trim() || note.title.trim() !== 'New note') && !(await window.confirmDelete(`Delete the note "${note.title.trim() || 'Untitled'}"?`))) return;
        const { error } = await table().delete().eq('id', note.id);
        if (error) { say(`Could not delete it: ${error.message}`); return; }
        const at = notes.indexOf(note);
        notes.splice(at, 1);
        note.saved = { title: note.title, body: note.body };
        keepUnsaved();
        current = null;
        show(notes[Math.min(at, notes.length - 1)] || null);
    });

    // --- Opening and closing ---

    async function start() {
        showEmpty('Loading...');
        const { data } = await window.supabaseClient.auth.getSession();
        userId = data && data.session ? data.session.user.id : null;
        if (!userId) {
            tabs.replaceChildren();
            showEmpty('Sign in to keep notes. They are saved with your account, for you alone.', 'SIGN IN', () => window.openAuthModal());
            return;
        }
        await load();
        // A phone would raise its keyboard over the note.
        if (current && !PHONE.matches) field.focus();
    }

    function close() {
        if (current) saveNow(current);
        box.hidden = true;
        document.getElementById('btn-notes').focus();
    }

    shut.addEventListener('click', close);
    // The editor's own keys (Ctrl+Z, Delete on picked Blocks) never hear what is pressed here.
    box.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Escape') { e.preventDefault(); close(); return; }
        // Nor does the browser, whose own undo reaches any field of the page from a button.
        if ((e.ctrlKey || e.metaKey) && /^[zy]$/i.test(e.key) && !e.target.matches('input, textarea')) e.preventDefault();
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && e.target === field) {
            e.preventDefault();
            const from = field.value.lastIndexOf('\n', field.selectionStart - 1) + 1;
            const line = field.value.slice(from).split('\n', 1)[0];
            const at = line.search(/[☐☑]/);
            if (at > -1) tick(from + at);
        }
    });

    // Back from another tab: what changed there shows here, unless something here waits.
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) { if (current) saveNow(current); return; }
        if (!box.hidden && userId && notes.every(note => isSaved(note) && !note.saving)) load();
    });
    window.addEventListener('online', () => notes.forEach(saveNow));
    PHONE.addEventListener('change', setPlace);

    document.body.append(box);

    /**
     * Opens the notepad, or closes it when it is open.
     * @since v1.4
     */
    window.toggleEditorNotes = function () {
        if (!box.hidden) { close(); return; }
        box.hidden = false;
        setPlace();
        start();
    };
})();
