// The editor's notepad: notes kept with the account, in a window over either editor. The
// table is answered here the way PostgREST answers, so the real client's calls are what is
// tested; its policies and its limit are the database's (supabase/migrations/
// 20261221000000_editor_notes.sql).
const { test, expect } = require('@playwright/test');
const { openEditor } = require('./helpers/frozen-page');

const DESC = { profile: { stats: [], image: '' }, overview: [{ type: 'paragraph', content: ['Fights.'], align: 'left' }], strategy: [], extras: [], matchups: [], counterplay: [] };
const note = (id, title, body, version = 1) => ({ id, title, body, version });

// The editor, signed in, with these notes in the table. db.rows is the table, db.calls what
// was asked of it, and db.fail an error to answer saves with.
async function open(page, rows = [], { notebook = true, phone = false, signedIn = true } = {}) {
    const db = { rows: rows.map(r => ({ ...r })), calls: [], fail: null, made: 0 };
    await page.route('**/rest/v1/editor_notes**', async (route) => {
        const req = route.request();
        const url = new URL(req.url());
        const is = name => (url.searchParams.get(name) || '').replace(/^eq\./, '') || null;
        const hit = row => (!is('id') || row.id === is('id')) && (!is('version') || String(row.version) === is('version'));
        const body = req.postDataJSON();
        db.calls.push([req.method(), is('id'), body]);
        if (db.fail && req.method() !== 'GET') return route.fulfill({ status: 400, json: { code: 'XX000', message: db.fail } });
        let out = db.rows.filter(hit);
        if (req.method() === 'POST') {
            out = [{ id: `new-${++db.made}`, version: 1, title: '', body: '', ...body }];
            db.rows.push(...out);
        } else if (req.method() === 'PATCH') {
            out.forEach(row => Object.assign(row, body, { version: row.version + 1 }));
        } else if (req.method() === 'DELETE') db.rows = db.rows.filter(row => !hit(row));
        const one = /vnd.pgrst.object/.test(req.headers().accept || '');
        return route.fulfill({ status: 200, json: one ? out[0] : out });
    });
    const errors = await openEditor(page, { notebook, phone, desc: DESC });
    await page.evaluate((signedIn) => {
        window.supabaseClient.auth.getSession = async () => ({ data: { session: signedIn ? { user: { id: 'me' } } : null } });
    }, signedIn);
    return { db, errors };
}

const win = page => page.getByRole('dialog', { name: 'Notes' });
const field = page => win(page).getByLabel('Note', { exact: true });
const status = page => win(page).getByRole('status');
const paper = page => win(page).locator('.notes-paper');
const openNotes = async (page) => { await page.click('#btn-notes'); await expect(win(page)).toBeVisible(); };

for (const [name, notebook] of [['the new editor', true], ['the legacy editor', false]]) {
    test(`${name}: a first note, its title, a checkbox from [], and it is all saved`, async ({ page }) => {
        const { db, errors } = await open(page, [], { notebook });
        await openNotes(page);
        await win(page).getByRole('button', { name: '+ NEW NOTE' }).click();
        await expect(win(page).getByLabel('Title')).toBeFocused();
        await page.keyboard.type('Salaryman to-do');
        await expect(win(page).getByRole('button', { name: 'Salaryman to-do' })).toHaveAttribute('aria-pressed', 'true');
        await field(page).click();
        await page.keyboard.type('[]Ratio');
        await page.keyboard.press('Enter');
        await page.keyboard.type('From [V1.84]');
        await expect(field(page)).toHaveValue('☐ Ratio\nFrom [V1.84]');
        await expect(paper(page).locator('.notes-box')).toHaveCount(1);
        await expect(status(page)).toHaveText('Saved with your account.');
        expect(db.rows).toEqual([{ id: 'new-1', title: 'Salaryman to-do', body: '☐ Ratio\nFrom [V1.84]', version: db.rows[0].version }]);
        expect(await page.evaluate(() => localStorage.getItem('dsl_notes_unsaved')), 'nothing left waiting here').toBeNull();
        expect(await page.evaluate(() => window.collectEditorDeltas()), 'a note is no edit of the page').toEqual([]);
        expect(errors).toEqual([]);
    });
}

test('the legacy editor\'s header keeps to two rows of buttons, with Notes beside HUB', async ({ page }) => {
    await open(page, [], { notebook: false });
    await page.setViewportSize({ width: 1440, height: 900 });
    // Every button an editor of a real page has.
    const rows = await page.evaluate(() => {
        document.querySelectorAll('.header-actions > *').forEach(el => { el.hidden = false; el.classList.remove('hidden'); el.style.removeProperty('display'); });
        document.querySelectorAll('#btn-playground-new, #btn-playground-pull').forEach(el => el.remove());
        return new Set([...document.querySelectorAll('.header-actions > *')].filter(el => el.checkVisibility()).map(el => Math.round(el.getBoundingClientRect().top))).size;
    });
    expect(rows).toBeLessThanOrEqual(2);
    const [notes, hub] = await page.evaluate(() => ['#btn-notes', '.editor-hub-link'].map(s => document.querySelector(s).getBoundingClientRect().toJSON()));
    expect(Math.abs(notes.top - hub.top)).toBeLessThanOrEqual(1);
    expect(notes.height).toBeCloseTo(hub.height, 0);
    expect(hub.left).toBeGreaterThan(notes.right);
});

test('a box is ticked by a click on it or by Ctrl+Enter, crosses its line out, and Ctrl+Z takes it back', async ({ page }) => {
    const { db } = await open(page, [note('a', 'List', '☐ One\n☑ Two ☐ Three\nPlain')]);
    await openNotes(page);
    await expect(field(page)).toBeFocused();
    const boxes = paper(page).locator('.notes-box');
    const done = paper(page).locator('.notes-done');
    await expect(done).toHaveText([' Two ']);
    const at = await boxes.first().boundingBox();
    await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
    await expect(field(page)).toHaveValue('☑ One\n☑ Two ☐ Three\nPlain');
    await expect(done).toHaveText([' One', ' Two ']);
    expect(await done.first().evaluate(el => getComputedStyle(el).textDecorationLine)).toBe('line-through');
    await page.keyboard.press('Control+z');
    await expect(field(page)).toHaveValue('☐ One\n☑ Two ☐ Three\nPlain');
    // On the caret's own line, its first box.
    await field(page).evaluate(el => el.setSelectionRange(12, 12));
    await page.keyboard.press('Control+Enter');
    await expect(field(page)).toHaveValue('☐ One\n☐ Two ☐ Three\nPlain');
    expect(await field(page).evaluate(el => el.selectionStart), 'the caret stays').toBe(12);
    // Beside the box is text.
    const line = await paper(page).locator('.notes-line').nth(2).boundingBox();
    await page.mouse.click(line.x + 10, line.y + line.height / 2);
    await expect(field(page)).toHaveValue('☐ One\n☐ Two ☐ Three\nPlain');
    await expect.poll(() => db.rows[0].body).toBe('☐ One\n☐ Two ☐ Three\nPlain');
});

test('what is typed and what is seen are the same letters in the same places', async ({ page }) => {
    const long = `${'A long line that wraps in a narrow window. '.repeat(6)}\n\n☐ ${'word '.repeat(60)}\n${'x'.repeat(200)}\nend`;
    await open(page, [note('a', 'Long', long)]);
    await openNotes(page);
    const look = () => page.evaluate(() => {
        const [f, p] = ['.notes-field', '.notes-paper'].map(s => document.querySelector(s));
        const of = (el) => { const s = getComputedStyle(el); return ['fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing', 'paddingLeft', 'paddingTop', 'whiteSpaceCollapse', 'overflowWrap', 'tabSize'].map(k => s[k]); };
        return { field: of(f), paper: of(p), clips: f.scrollHeight - f.clientHeight, width: f.clientWidth - p.clientWidth, text: p.textContent.length };
    });
    for (const width of [360, 700]) {
        await win(page).evaluate((el, w) => { el.style.width = `${w}px`; }, width);
        const now = await look();
        expect(now.field).toEqual(now.paper);
        expect(now.width).toBe(0);
        // The field needs no more room than the paper gives it: every line wraps alike.
        expect(now.clips).toBeLessThanOrEqual(1);
        expect(now.text).toBe(long.replace(/\n/g, '').length);
    }
});

test('pasted text stays as it is, and a page\'s markup is text', async ({ page }) => {
    const { errors } = await open(page, [note('a', '<b>T</b>', '<img src=x onerror=window.pwned=1>')]);
    await openNotes(page);
    await expect(paper(page)).toHaveText('<img src=x onerror=window.pwned=1>');
    await expect(win(page).locator('img, b')).toHaveCount(0);
    await field(page).evaluate((el) => {
        el.setSelectionRange(0, el.value.length);
        el.setRangeText('[]', 0, el.value.length, 'end');
        el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertFromPaste' }));
    });
    await expect(field(page)).toHaveValue('[]');
    expect(await page.evaluate(() => window.pwned)).toBeUndefined();
    expect(errors).toEqual([]);
});

test('a note changed in another tab is not written over: both texts are kept', async ({ page }) => {
    const { db } = await open(page, [note('a', 'Shared', 'start')]);
    await openNotes(page);
    await expect(field(page)).toHaveValue('start');
    Object.assign(db.rows[0], { body: 'from the other tab', version: 2 });
    await field(page).press('End');
    await page.keyboard.type(' here');
    await expect(status(page)).toHaveText('This note was changed in another tab. Yours is kept as "Shared (copy)".');
    expect(db.rows.map(r => [r.title, r.body])).toEqual([['Shared', 'from the other tab'], ['Shared (copy)', 'start here']]);
    await expect(field(page)).toHaveValue('start here');
    await expect(field(page)).toBeFocused();
    await win(page).getByRole('button', { name: 'Shared', exact: true }).click();
    await expect(field(page)).toHaveValue('from the other tab');
});

test('a note deleted in another tab comes back as a copy of what is typed here', async ({ page }) => {
    const { db } = await open(page, [note('a', 'Gone', 'start')]);
    await openNotes(page);
    await expect(field(page)).toHaveValue('start');
    db.rows.length = 0;
    await field(page).press('End');
    await page.keyboard.type('!');
    await expect.poll(() => db.rows.map(r => [r.title, r.body])).toEqual([['Gone (copy)', 'start!']]);
    await expect(win(page).locator('.notes-tabs .sub-tab')).toHaveText(['Gone (copy)', '+']);
});

test('a save that fails says so, is kept on this device, and goes out the next time', async ({ page }) => {
    const { db } = await open(page, [note('a', 'List', 'one')]);
    await openNotes(page);
    await expect(field(page)).toHaveValue('one');
    db.fail = 'the server is away';
    await field(page).press('End');
    await page.keyboard.type(' two');
    await expect(status(page)).toHaveText('Could not save: the server is away. It is kept on this device and sent again later.');
    const tries = db.calls.filter(c => c[0] === 'PATCH').length;
    db.fail = null;
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.notebookEditor && !document.body.classList.contains('notebook-starting'));
    await page.evaluate(() => { window.supabaseClient.auth.getSession = async () => ({ data: { session: { user: { id: 'me' } } } }); });
    await openNotes(page);
    await expect(field(page)).toHaveValue('one two');
    await expect.poll(() => db.rows[0].body).toBe('one two');
    expect(tries, 'it does not knock on a closed door over and over').toBeLessThanOrEqual(2);
    await expect.poll(() => page.evaluate(() => localStorage.getItem('dsl_notes_unsaved')), 'nothing left waiting here').toBeNull();
});

test('what one account left unsaved on this device is not given to another', async ({ page }) => {
    const { db } = await open(page, [note('a', 'Mine', 'mine')]);
    await page.evaluate(() => localStorage.setItem('dsl_notes_unsaved', JSON.stringify({ userId: 'someone', notes: [{ id: 'z', title: 'Theirs', body: 'secret', version: 1 }] })));
    await openNotes(page);
    await expect(win(page).locator('.notes-tabs .sub-tab')).toHaveText(['Mine', '+']);
    expect(db.calls.filter(c => c[0] !== 'GET')).toEqual([]);
});

test('deleting a note asks first, and the one beside it opens', async ({ page }) => {
    const { db } = await open(page, [note('a', 'One', 'x'), note('b', 'Two', 'y')]);
    await openNotes(page);
    await win(page).getByRole('button', { name: 'Delete note' }).click();
    await page.click('#editor-modal-cancel');
    expect(db.rows).toHaveLength(2);
    await win(page).getByRole('button', { name: 'Delete note' }).click();
    await page.click('#editor-modal-confirm');
    await expect(field(page)).toHaveValue('y');
    expect(db.rows.map(r => r.id)).toEqual(['b']);
    await win(page).getByRole('button', { name: 'Delete note' }).click();
    await page.click('#editor-modal-confirm');
    await expect(win(page)).toContainText('No notes yet.');
});

test('thirty notes is the most, and the button says why', async ({ page }) => {
    await open(page, Array.from({ length: 30 }, (_, i) => note(`n${i}`, `Note ${i}`, '')));
    await openNotes(page);
    const add = win(page).getByRole('button', { name: 'New note' });
    await expect(add).toBeDisabled();
    await expect(add).toHaveAttribute('data-tip', '30 notes at most. Delete one first.');
});

test('the window is dragged and resized, stays on the screen, and opens where it was left, on its note', async ({ page }) => {
    await open(page, [note('a', 'One', 'x'), note('b', 'Two', 'y')]);
    await openNotes(page);
    await win(page).getByRole('button', { name: 'Two' }).click();
    const drag = async (x, y) => {
        const head = await win(page).locator('.notes-head').boundingBox();
        await page.mouse.move(head.x + 60, head.y + 10);
        await page.mouse.down();
        await page.mouse.move(x, y, { steps: 4 });
        await page.mouse.up();
        return win(page).boundingBox();
    };
    const before = await win(page).locator('.notes-head').boundingBox();
    const from = await win(page).boundingBox();
    let at = await drag(260, 130);
    expect([at.x - from.x, at.y - from.y]).toEqual([260 - before.x - 60, 130 - before.y - 10]);
    // The browser's own corner.
    await page.mouse.move(at.x + at.width - 4, at.y + at.height - 4);
    await page.mouse.down();
    await page.mouse.move(at.x + at.width + 96, at.y + at.height + 46, { steps: 4 });
    await page.mouse.up();
    const sized = await win(page).boundingBox();
    expect(sized.width - at.width).toBeGreaterThan(80);
    at = await drag(1399, 1);
    expect([at.x + at.width, at.y]).toEqual([1400, 0]);

    await win(page).getByRole('button', { name: 'Close the notes' }).click();
    await expect(win(page)).toBeHidden();
    await expect(page.locator('#btn-notes')).toBeFocused();
    await openNotes(page);
    expect(await win(page).boundingBox()).toEqual(at);
    await expect(field(page)).toHaveValue('y');
    // A smaller screen still holds all of it.
    await page.setViewportSize({ width: 900, height: 500 });
    await expect.poll(async () => { const b = await win(page).boundingBox(); return b.x >= 0 && b.y >= 0 && b.x + b.width <= 900 && b.y + b.height <= 500; }).toBe(true);
    await page.keyboard.press('Escape');
    await expect(win(page)).toBeHidden();
});

test('after a reload the notes open on the one left open', async ({ page }) => {
    await open(page, [note('a', 'One', 'x'), note('b', 'Two', 'y')]);
    await openNotes(page);
    await win(page).getByRole('button', { name: 'Two' }).click();
    await page.keyboard.press('Escape');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.notebookEditor && !document.body.classList.contains('notebook-starting'));
    await page.evaluate(() => { window.supabaseClient.auth.getSession = async () => ({ data: { session: { user: { id: 'me' } } } }); });
    await openNotes(page);
    await expect(field(page)).toHaveValue('y');
});

test('Ctrl+Z pressed on one of the window\'s buttons does not undo the page', async ({ page }) => {
    await open(page, [note('a', 'One', 'x')], { notebook: false });
    const block = page.locator('#block-list .block-card textarea.editor-textarea').first();
    await block.fill('Fights well.');
    await expect(page.locator('#btn-undo')).toBeEnabled();
    await openNotes(page);
    await win(page).getByRole('button', { name: 'One' }).click();
    await page.keyboard.press('Control+z');
    await expect(block).toHaveValue('Fights well.');
    // The same press outside it does.
    await page.locator('#btn-notes').focus();
    await page.keyboard.press('Control+z');
    await expect(block).toHaveValue('Fights.');
});

test('the editor never hears what is pressed in the notes, and its open Block stays open', async ({ page }) => {
    await open(page, [note('a', 'One', 'x')]);
    await page.locator('#tab-overview .is-styled', { hasText: 'Fights.' }).first().click();
    const cell = page.locator('.nb-cell.nb-open textarea').first();
    await cell.fill('Fights well.');
    await openNotes(page);
    await expect(cell).toBeVisible();
    await field(page).click();
    await page.keyboard.type('abc');
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Delete');
    await expect(cell).toHaveValue('Fights well.');
});

test('signed out it asks to sign in, and asks the table nothing', async ({ page }) => {
    const { db } = await open(page, [], { signedIn: false });
    await openNotes(page);
    await expect(win(page)).toContainText('Sign in to keep notes.');
    await expect(win(page).getByRole('button', { name: 'SIGN IN' })).toBeVisible();
    expect(db.calls).toEqual([]);
});

test('on a phone it fills the screen, and a tap on a box ticks it without the keyboard', async ({ page }) => {
    await open(page, [note('a', 'List', '☐ One')], { phone: true });
    await openNotes(page);
    expect(await win(page).boundingBox()).toEqual({ x: 0, y: 0, width: 390, height: 844 });
    await expect(field(page)).not.toBeFocused();
    const at = await paper(page).locator('.notes-box').boundingBox();
    await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
    await expect(field(page)).toHaveValue('☑ One');
    await expect(field(page)).not.toBeFocused();
});
