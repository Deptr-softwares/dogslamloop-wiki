// The tier list editor (v0.14 item 3, second half).
//
// The rule this page exists to enforce: every character that moves gets a note
// from the author at the time they move it. Not a changelog field to fill in
// afterwards - a changelog written later is written from memory, and the notes
// worth having are the ones somebody wrote while they still knew why.
//
// So most of what follows tests the gate rather than the drag: moves are
// detected against the placement that was loaded, each demands a note, and
// SAVE does nothing until they all have one.
//
// The schema enforces it independently (tier_list_changes.note is NOT NULL
// with a length floor) and the RPC re-checks per-row ownership, because
// SECURITY DEFINER bypasses the policy. Neither is reachable from a browser.
const { test, expect } = require('@playwright/test');

// v0.16 fine-tuning 2 made every block in the editor start COLLAPSED, so a
// field inside one has no layout until its block is opened. The intro editor
// on this page is that block builder, so the three tests that type into it
// open the workspace first - the same thing an author does before editing.
async function openEveryBlock(page) {
    await page.evaluate(() => {
        // Not every page this helper runs on HAS a block builder - the tier
        // editor's access-denied screen replaces the whole body - and
        // renderBlockList writes straight into #block-list.
        if (!document.getElementById('block-list')) return;
        // Folders first. A block inside a collapsed folder stays hidden however
        // open the block itself is, and the pages these tests use really do
        // have folders.
        if (typeof window.setBlockFolderCollapsed === 'function') {
            document.querySelectorAll('#block-list .block-folder').forEach(f =>
                window.setBlockFolderCollapsed(f.getAttribute('data-folder'), false));
        }
        if (typeof window.setEditorBlockExpanded === 'function') {
            (window.getActiveBlocks() || []).forEach(b => window.setEditorBlockExpanded(b, true));
        }
        window.renderBlockList();
    });
}


const PAGE = '/tier-editor.html';

const LIST = {
    id: 'list-1',
    slug: 'owner',
    owner_id: 'u-me',
    author_name: 'Air Putrifier',
    tiers: [
        { name: 'S', color: '#ff0000', characters: ['ten_shadows'] },
        { name: 'B', color: '#ffff00', characters: ['vessel'] },
    ],
    reasoning: [],
};

// listDelay holds the list back the way a real network does. Without it the
// mocked list arrives before the site's dropdowns are built (100ms after
// DOMContentLoaded), which is the one ordering production never has.
async function openEditor(page, { list = LIST, session = { id: 'u-me' }, role = null, saveError = null, listDelay = 0, teamRole = null, submitResult = null } = {}) {
    await page.addInitScript(({ list, session, role, saveError, listDelay, teamRole, submitResult }) => {
        window.__rpcCalls = [];
        window.__listReads = 0;
        Object.defineProperty(window, 'supabase', {
            configurable: true,
            get() { return window.__lib; },
            set(lib) {
                window.__lib = lib;
                if (!lib || !lib.createClient || lib.__patched) return;
                lib.__patched = true;
                const orig = lib.createClient.bind(lib);
                lib.createClient = (...args) => {
                    const client = orig(...args);
                    client.auth.getSession = async () => ({
                        data: { session: session ? { user: { id: session.id, email: 'a@b.test' }, access_token: 't' } : null },
                    });
                    client.from = (table) => {
                        if (table === 'tier_lists') {
                            const chain = {
                                select() { return chain; }, eq() { return chain; },
                                maybeSingle: async () => {
                                    if (listDelay) await new Promise(r => setTimeout(r, listDelay));
                                    window.__listReads += 1;
                                    return { data: list, error: null };
                                },
                                then(r) { return r({ data: list ? [list] : [], error: null }); },
                            };
                            return chain;
                        }
                        if (table === 'user_roles') {
                            const chain = {
                                select() { return chain; }, eq() { return chain; },
                                maybeSingle: async () => ({ data: role ? { role } : null, error: null }),
                                then(r) { return r({ data: role ? [{ role }] : [], error: null }); },
                            };
                            return chain;
                        }
                        const inert = new Proxy({}, {
                            get(_t, p) {
                                if (p === 'then') return (r) => r({ data: [], error: null });
                                if (p === 'single' || p === 'maybeSingle') return async () => ({ data: null, error: null });
                                return () => inert;
                            },
                        });
                        return inert;
                    };
                    client.rpc = async (name, params) => {
                        window.__rpcCalls.push({ name, params });
                        if (name === 'save_tier_list') {
                            return saveError ? { data: null, error: saveError } : { data: 'Saved. 1 change recorded.', error: null };
                        }
                        if (name === 'my_tier_team_role') return { data: teamRole, error: null };
                        if (name === 'submit_tier_list_change') return submitResult || { data: 'sub-1', error: null };
                        return { data: null, error: null };
                    };
                    return client;
                };
            },
        });
    }, { list, session, role, saveError, listDelay, teamRole, submitResult });

    await page.goto(PAGE, { waitUntil: 'networkidle' });
    // Either outcome is a valid load: the board, or the denial screen that
    // replaces the whole body when there is no list to edit.
    await page.waitForSelector('.tier-editor-board, .access-denied-screen');
    await openEveryBlock(page);
}

// Moving a character is a data operation; the drag is one way to trigger it.
// Driven directly here so these tests are about the note rule rather than
// about pointer-event synthesis.
const move = (page, charId, target, before = null) =>
    page.evaluate(([c, t, b]) => window.tierEditorPlace(c, t, b), [charId, target, before]);

const rowKeys = (page, index) => page.locator('.tier-editor-row').nth(index).locator('[data-char-id]')
    .evaluateAll(nodes => nodes.map(node => node.dataset.charId));

// A real drag with the mouse, held over the left edge of the portrait it should land in
// front of before it lets go.
async function dragInFront(page, charId, targetId) {
    const from = await page.locator(`.tier-editor-board [data-char-id="${charId}"]`).boundingBox();
    const to = await page.locator(`.tier-editor-board [data-char-id="${targetId}"]`).boundingBox();
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x + 6, to.y + to.height / 2, { steps: 8 });
}

const saveBtn = (page) => page.locator('#btn-save-tier-list');

test('the board renders the loaded placement and everyone unranked', async ({ page }) => {
    await openEditor(page);

    await expect(page.locator('.tier-editor-row')).toHaveCount(2);
    await expect(page.locator('.tier-editor-row').nth(0).locator('.tier-portrait')).toHaveCount(1);
    // Everybody in the roster and in no tier, recomputed rather than stored -
    // so a character added after this list was written shows up rather than
    // being invisible forever. Boomcat is exactly that case.
    const tray = await page.locator('#tier-editor-tray .tier-portrait').count();
    expect(tray).toBeGreaterThan(0);
});

test('no moves means SAVE is available - editing the reasoning needs no note', async ({ page }) => {
    await openEditor(page);
    await expect(saveBtn(page)).toBeEnabled();
    await expect(page.locator('#tier-move-count')).toHaveText('0');
});

test('moving a character demands a note before SAVE will do anything', async ({ page }) => {
    await openEditor(page);

    await move(page, 'ten_shadows', '1');

    await expect(page.locator('.tier-move')).toHaveCount(1);
    await expect(page.locator('.tier-move-arrow')).toHaveText('S → B');
    await expect(saveBtn(page), 'the gate').toBeDisabled();
    await expect(page.locator('#tier-save-status')).toContainText('needs a note');

    // Under the schema's own floor of three characters, so the button and the
    // database agree about what counts.
    await page.fill('.tier-move-note', 'ok');
    await expect(saveBtn(page)).toBeDisabled();

    await page.fill('.tier-move-note', 'Nerfed domain startup.');
    await expect(saveBtn(page)).toBeEnabled();
});

test('moving a character back to where it started cancels the move', async ({ page }) => {
    // The diff is against the placement that was loaded, not a running log, so
    // an experiment that ends where it began is not a change to explain.
    await openEditor(page);

    await move(page, 'ten_shadows', '1');
    await expect(page.locator('.tier-move')).toHaveCount(1);

    await move(page, 'ten_shadows', '0');
    await expect(page.locator('.tier-move')).toHaveCount(0);
    await expect(saveBtn(page)).toBeEnabled();
});

test('a real drag lands a character in front of the one it is let go over, and SAVE keeps that order', async ({ page }) => {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await openEditor(page, { list: { ...LIST, tiers: [{ name: 'S', color: '#ff0000', characters: ['ten_shadows', 'vessel', 'boomcat'] }, { name: 'B', color: '#ffff00', characters: [] }] } });

    await dragInFront(page, 'boomcat', 'ten_shadows');
    // Shown where it will land before it is let go.
    await expect(page.locator('.tier-editor-board [data-char-id="ten_shadows"]')).toHaveClass(/tier-drop-before/);
    await page.mouse.up();

    expect(await rowKeys(page, 0)).toEqual(['boomcat', 'ten_shadows', 'vessel']);
    await expect(page.locator('.tier-editor-board .tier-drop-before')).toHaveCount(0);
    // A reorder is no move: nothing waits for a note.
    await expect(page.locator('.tier-move')).toHaveCount(0);
    await saveBtn(page).click();

    await expect.poll(() => page.evaluate(() => window.__rpcCalls.filter(c => c.name === 'save_tier_list').length)).toBe(1);
    const save = await page.evaluate(() => window.__rpcCalls.find(c => c.name === 'save_tier_list'));
    expect(save.params.p_tiers[0].characters).toEqual(['boomcat', 'ten_shadows', 'vessel']);
    expect(save.params.p_changes).toEqual([]);
    expect(errors).toEqual([]);
});

test('a drag let go over its own place leaves it there', async ({ page }) => {
    await openEditor(page, { list: { ...LIST, tiers: [{ name: 'S', color: '#ff0000', characters: ['ten_shadows', 'vessel', 'boomcat'] }, { name: 'B', color: '#ffff00', characters: [] }] } });
    await dragInFront(page, 'vessel', 'vessel');
    await page.mouse.up();

    expect(await rowKeys(page, 0)).toEqual(['ten_shadows', 'vessel', 'boomcat']);
});

test('a drag let go past the last portrait lands at the end of the row', async ({ page }) => {
    await openEditor(page, { list: { ...LIST, tiers: [{ name: 'S', color: '#ff0000', characters: ['ten_shadows', 'vessel', 'boomcat'] }, { name: 'B', color: '#ffff00', characters: [] }] } });
    const from = await page.locator('.tier-editor-board [data-char-id="ten_shadows"]').boundingBox();
    const last = await page.locator('.tier-editor-board [data-char-id="boomcat"]').boundingBox();
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(last.x + last.width + 30, last.y + last.height / 2, { steps: 8 });
    await expect(page.locator('.tier-editor-board .tier-drop-before')).toHaveCount(0);
    await page.mouse.up();

    expect(await rowKeys(page, 0)).toEqual(['vessel', 'boomcat', 'ten_shadows']);
});

test('first placements and removals are moves too', async ({ page }) => {
    await openEditor(page);

    // Out of a tier entirely.
    await move(page, 'vessel', 'unranked');
    await expect(page.locator('.tier-move-arrow')).toHaveText('B → unranked');

    // ...and in from unranked.
    await move(page, 'boomcat', '0');
    const arrows = await page.locator('.tier-move-arrow').allTextContents();
    expect(arrows).toContain('→ S');
});

test('renaming a tier is not a move', async ({ page }) => {
    // The diff keys on the tier a character sits in, so a rename would
    // otherwise register as everyone in that tier moving - both wrong and a
    // wall of notes to write.
    await openEditor(page);

    await page.locator('.tier-control-name').first().fill('SS');

    await expect(page.locator('.tier-move')).toHaveCount(0);
    await expect(page.locator('.ctl-label').first()).toHaveText('SS');
    await expect(saveBtn(page)).toBeEnabled();
});

test('removing a tier returns its occupants to unranked as explainable moves', async ({ page }) => {
    await openEditor(page);

    await page.locator('.tier-control-row').first().locator('.btn-sys-red').click();

    await expect(page.locator('.tier-editor-row')).toHaveCount(1);
    await expect(page.locator('.tier-move')).toHaveCount(1);
    await expect(page.locator('.tier-move-arrow')).toHaveText('S → unranked');
    await expect(saveBtn(page), 'a removed tier is a ranking decision about everyone in it').toBeDisabled();
});

test('saving sends the placement, the reasoning and every note', async ({ page }) => {
    await openEditor(page);

    await move(page, 'ten_shadows', '1');
    await page.fill('.tier-move-note', 'Domain nerf landed.');
    await saveBtn(page).click();

    const call = await page.evaluate(() => window.__rpcCalls.find(c => c.name === 'save_tier_list'));
    expect(call.params.p_list_id).toBe('list-1');
    expect(call.params.p_changes).toEqual([{
        character_id: 'ten_shadows',
        from_tier: 'S',
        to_tier: 'B',
        note: 'Domain nerf landed.',
    }]);
    // The placement travels whole, not as a patch.
    const sTier = call.params.p_tiers.find(t => t.name === 'S');
    expect(sTier.characters).toEqual([]);
});

test('a successful save makes the new board the baseline', async ({ page }) => {
    await openEditor(page);

    await move(page, 'ten_shadows', '1');
    await page.fill('.tier-move-note', 'Domain nerf landed.');
    await saveBtn(page).click();

    await expect(page.locator('.tier-move')).toHaveCount(0);
    await expect(page.locator('#tier-save-status')).toContainText('Saved');
});

test('a failed save keeps the moves and their notes', async ({ page }) => {
    // Re-baselining before the write would mean a failed save silently
    // discarding the very moves it failed to record.
    await openEditor(page, { saveError: { message: 'This is not your tier list.' } });

    await move(page, 'ten_shadows', '1');
    await page.fill('.tier-move-note', 'Domain nerf landed.');
    await saveBtn(page).click();

    await expect(page.locator('#tier-save-status')).toContainText('not your tier list');
    await expect(page.locator('.tier-move')).toHaveCount(1);
    await expect(page.locator('.tier-move-note')).toHaveValue('Domain nerf landed.');
    await expect(saveBtn(page), 'still saveable, so a retry is possible').toBeEnabled();
});

test('somebody else\'s list is read only', async ({ page }) => {
    // The client half of the per-row rule. save_tier_list re-checks it, because
    // SECURITY DEFINER bypasses the policy that would otherwise enforce it.
    await openEditor(page, { list: { ...LIST, owner_id: 'someone-else' } });

    await expect(saveBtn(page)).toBeDisabled();
    await expect(page.locator('#tier-editor-subtitle')).toContainText('read only');
    await expect(page.locator('#tier-editor-status')).toContainText('belongs to somebody else');
});

test('the owner may edit anyone\'s list', async ({ page }) => {
    // Was 'an admin may edit anyone's list', when admin meant the owner.
    //
    // JUDGEMENT CALL, and a flaggable one: this stays with the OWNER rather
    // than following media deletion down to the admin. The rule is "which page
    // does the tool live on", and tier-editor.html is neither owner.html nor
    // overseer.html - so it falls back to the safer default, which is that the new
    // role gains nothing nobody granted it. The owner keeps exactly what they
    // had; only the admin is excluded. Mirrors save_tier_list(), which is
    // is_owner() as of 20260827000003, and assign_tier_list() beside it.
    await openEditor(page, { list: { ...LIST, owner_id: 'someone-else' }, role: 'owner' });

    await expect(saveBtn(page)).toBeEnabled();
    await expect(page.locator('#tier-editor-subtitle')).toContainText('Editing');
});

test('an admin may NOT edit somebody else\'s list', async ({ page }) => {
    // The other half, which the rename made possible to state. Asserted because
    // the interesting failure here is silent: a client that enables Save while
    // save_tier_list() refuses would send the person into a dead end after they
    // had done the work.
    await openEditor(page, { list: { ...LIST, owner_id: 'someone-else' }, role: 'admin' });

    await expect(saveBtn(page)).toBeDisabled();
    await expect(page.locator('#tier-editor-subtitle')).toContainText('read only');
});

test('somebody with no list is told so rather than shown an empty editor', async ({ page }) => {
    await openEditor(page, { list: null });
    await expect(page.locator('.access-denied-title')).toContainText('NO TIER LIST ASSIGNED');
});

test('a signed-out visitor cannot reach the editor', async ({ page }) => {
    await openEditor(page, { session: null });
    await expect(page.locator('.access-denied-title')).toContainText('SIGN IN');
});

test('character names in the editor are never parsed as markup', async ({ page }) => {
    await openEditor(page, {
        list: { ...LIST, tiers: [{ name: '<img src=x onerror="window.__pwned=1">', color: '#f00', characters: ['ten_shadows'] }] },
    });

    const result = await page.evaluate(() => ({
        pwned: !!window.__pwned,
        imgs: document.querySelectorAll('.ctl-label img').length,
        label: document.querySelector('.ctl-label').textContent,
    }));

    expect(result.pwned).toBe(false);
    expect(result.imgs).toBe(0);
    expect(result.label).toContain('<img');
});

// --- THE TWO DOCUMENTS (v0.14 owner tools) -------------------------------
//
// One block editor, two documents. initStrategyBlockBuilder keeps a single
// module-level buffer, so switching has to flush the open one before loading
// the other - and the bug that pattern exists to prevent, in editor-tabs.js,
// was one tab's blocks being written into another's.

test('the editor opens on the introduction, which is what a new author writes first', async ({ page }) => {
    await openEditor(page);

    await expect(page.locator('#btn-doc-intro')).toHaveClass(/active/);
    await expect(page.locator('#btn-doc-reasoning')).not.toHaveClass(/active/);
    await expect(page.locator('#tier-doc-hint')).toContainText('does not go through the review queue');
});

test('switching documents changes what the hint describes', async ({ page }) => {
    await openEditor(page);

    await page.click('#btn-doc-reasoning');
    await expect(page.locator('#btn-doc-reasoning')).toHaveClass(/active/);
    await expect(page.locator('#btn-doc-intro')).not.toHaveClass(/active/);
    await expect(page.locator('#tier-doc-hint')).toContainText('folded at the top of your list');
});

test('saving sends both documents, whichever one is open', async ({ page }) => {
    // The failure this guards: saving while the introduction is open used to
    // mean writing a stale reasoning and silently dropping everything just
    // typed. The flush is what makes both correct regardless of which is open.
    await openEditor(page, {
        list: {
            ...LIST,
            intro: [{ type: 'paragraph', content: 'INTRO TEXT' }],
            reasoning: [{ type: 'paragraph', content: 'REASONING TEXT' }],
        },
    });

    await saveBtn(page).click();

    const call = await page.evaluate(() => window.__rpcCalls.find(c => c.name === 'save_tier_list'));
    expect(JSON.stringify(call.params.p_intro)).toContain('INTRO TEXT');
    expect(JSON.stringify(call.params.p_reasoning)).toContain('REASONING TEXT');
});

test('switching away and back does not lose the other document', async ({ page }) => {
    await openEditor(page, {
        list: {
            ...LIST,
            intro: [{ type: 'paragraph', content: 'INTRO TEXT' }],
            reasoning: [{ type: 'paragraph', content: 'REASONING TEXT' }],
        },
    });

    await page.click('#btn-doc-reasoning');
    await page.click('#btn-doc-intro');
    await saveBtn(page).click();

    const call = await page.evaluate(() => window.__rpcCalls.find(c => c.name === 'save_tier_list'));
    expect(JSON.stringify(call.params.p_intro)).toContain('INTRO TEXT');
    expect(JSON.stringify(call.params.p_reasoning), 'the document not on screen survived the round trip')
        .toContain('REASONING TEXT');
});

test('leaving the introduction from inside a Section Box keeps the rest of it', async ({ page }) => {
    // The page editor's bug (tests/editor-nested-flush.spec.js) in this
    // editor's own write-back: inside a box, getActiveBlocks() is the box's
    // list, and it was saved as the whole introduction.
    const p = (content) => ({ type: 'paragraph', content });
    await openEditor(page, {
        list: {
            ...LIST,
            intro: [
                p('Before the box.'),
                { type: 'sectionedbox', title: 'Box', intro: [], sections: [{ title: 'Inside', content: [p('inside text')] }] },
                p('After the box.'),
            ],
            reasoning: [p('REASONING TEXT')],
        },
    });

    // The workspace unloads a block scrolled out of it (virtual-unloaded), so
    // the box is scrolled to first, as an author would.
    await page.locator('#block-list .block-card').nth(1).scrollIntoViewIfNeeded();
    await page.locator('#block-list [data-sbox-edit="0"]').click();
    await page.locator('#block-list textarea[data-field="content-array"]').fill('inside text, edited');
    await page.click('#btn-doc-reasoning');
    await page.click('#btn-doc-intro');
    await saveBtn(page).click();

    const call = await page.evaluate(() => window.__rpcCalls.find(c => c.name === 'save_tier_list'));
    const intro = call.params.p_intro.map(b => (b.type === 'sectionedbox' ? `box[${b.sections[0].content[0].content}]` : b.content));
    expect(intro).toEqual(['Before the box.', 'box[inside text, edited]', 'After the box.']);
});

// --- THE WORKSPACE SCROLLS (v0.16 fine-tuning 3) ---

test('the workspace can be scrolled to the block editor at its bottom', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    // With an intro block, so there is a real field at the bottom to reach.
    // The default fixture has no intro at all, which renders an EMPTY block
    // list - and every "can I type in it" assertion below would then be about
    // an element that does not exist.
    await openEditor(page, {
        list: { ...LIST, intro: [{ type: 'paragraph', content: 'Intro text' }] },
    });

    // This page marks its panes with admin.css class names and never loads
    // admin.css, so .admin-sidebar-content matched nothing and only
    // .editor-workspace applied - and that rule is overflow: hidden, which
    // expects an inner scroll region that did not exist. The block editor is
    // the last thing in the column, so writing the Introduction meant typing
    // into something below the fold with no way to reach it.
    const before = await page.evaluate(() => {
        const content = document.querySelector(".admin-sidebar-content");
        const blocks = document.getElementById("strategy-block-target");
        return {
            overflow: getComputedStyle(content).overflowY,
            scrolls: content.scrollHeight > content.clientHeight,
            blocksBelowFold: blocks.getBoundingClientRect().bottom > window.innerHeight,
        };
    });

    expect(before.overflow, "the inner column is the scroll region").toBe("auto");
    // Guards the test itself: with nothing overflowing, "it scrolls" is vacuous.
    expect(before.scrolls, "the fixture is tall enough to need scrolling").toBe(true);
    expect(before.blocksBelowFold, "and the block editor starts out of reach").toBe(true);

    const reached = await page.evaluate(() => {
        const content = document.querySelector(".admin-sidebar-content");
        content.scrollTop = content.scrollHeight;
        const box = document.getElementById("strategy-block-target").getBoundingClientRect();
        return box.bottom <= window.innerHeight + 2;
    });
    expect(reached, "scrolling brings it fully into view").toBe(true);

    // The half this test was missing, and the reason I spent a session
    // convinced the scroll fix had broken the editor. Measuring the HOST only
    // says the container arrived; the field inside it can still be unusable.
    //
    // It was, when measured before scrolling - because the block card was
    // below the fold and the IntersectionObserver had unloaded it, which is
    // .block-card.virtual-unloaded > * { display: none } doing exactly its
    // job. Scroll to it and it loads. Typing into it is the actual claim.
    const field = page.locator("#block-list .block-card textarea").first();
    // The card only loads once the observer has seen it, which is a frame after
    // the scroll - waiting for the class to clear is waiting for the actual
    // condition rather than for a duration.
    await expect
        .poll(() => page.evaluate(() =>
            !document.querySelector("#block-list .block-card")?.classList.contains("virtual-unloaded")),
        { timeout: 10000 })
        .toBe(true);
    await field.click();
    await page.keyboard.type("x");
    expect(await field.inputValue()).toContain("x");
});

// --- THE PREVIEW PANEL (v0.16 fine-tuning 3) ---

test('editing a block does not throw, because updateLivePreview exists here', async ({ page }) => {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });

    await openEditor(page, {
        list: { ...LIST, intro: [{ type: 'paragraph', content: 'Intro text' }] },
    });

    // editor-blocks.js calls updateLivePreview() BY BARE NAME from about ten
    // sites after every block change, and it is declared in editor-sync.js -
    // which this page does not load. Every edit threw a ReferenceError,
    // silently, into the console.
    expect(await page.evaluate(() => typeof window.updateLivePreview)).toBe('function');

    // Scroll the workspace down and wait for the virtualization observer to
    // load the card: .block-card.virtual-unloaded > * is display:none, so a
    // field below the fold is present but not clickable.
    await page.evaluate(() => {
        const c = document.querySelector('.admin-sidebar-content');
        if (c) c.scrollTop = c.scrollHeight;
    });
    const field = page.locator('#block-list .block-card textarea').first();
    await expect(field).toBeVisible({ timeout: 10000 });
    await field.click();
    await page.keyboard.type('abc');
    await page.waitForTimeout(700);   // past the editor's 400ms typing debounce

    expect(errors, 'typing in the block editor must not throw').toEqual([]);
});

test('the preview uses the live page markup, not a second design', async ({ page }) => {
    await openEditor(page, {
        list: {
            ...LIST,
            intro: [{ type: 'paragraph', content: 'ZZQ INTRO LINE' }],
            reasoning: [{ type: 'paragraph', content: 'ZZQ REASONING LINE' }],
        },
    });

    const host = page.locator('#tier-preview-docs');

    // The classes are the ones js/pages/tier-lists/certified-tier-lists.js renders. A preview
    // with its own layout is not a preview - the first version of this had a
    // Finger-Paint card heading where the real page has a small mono label on
    // an accent border.
    // The introduction previews ABOVE the board, because that is where the
    // reader gets it. Asserted as a document-order relationship rather than by
    // host id alone, so moving it back below would fail here.
    const intro = page.locator('#tier-preview-intro');
    await expect(intro.locator('.ctl-intro .ctl-subheading')).toHaveText('Tier List Introduction');
    await expect(intro.locator('.ctl-intro-body')).toContainText('ZZQ INTRO LINE');

    const aboveBoard = await page.evaluate(() => {
        const i = document.querySelector('#tier-preview-intro .ctl-intro');
        const board = document.getElementById('tier-editor-board');
        return i.compareDocumentPosition(board) & Node.DOCUMENT_POSITION_FOLLOWING;
    });
    expect(aboveBoard, 'the introduction comes before the tiers, as it does live').toBeTruthy();
    await expect(host.locator('.ctl-reasoning .ctl-subheading')).toHaveText('Reasoning');
    await expect(host.locator('.ctl-reasoning-body')).toContainText('ZZQ REASONING LINE');

    // A move that is not saved yet still belongs here: it is the changelog
    // entry being written this minute, in the shape the reader will get it.
    await move(page, 'ten_shadows', '1');
    await page.fill('.tier-move-note', 'Nerfed domain startup.');

    await expect(host.locator('.ctl-changelog .ctl-change-pending')).toHaveCount(1);
    await expect(host.locator('.ctl-change-pending .ctl-change-note'))
        .toContainText('Nerfed domain startup.');
});

test('the preview follows what is being typed, not the last saved version', async ({ page }) => {
    await openEditor(page, {
        list: { ...LIST, intro: [{ type: 'paragraph', content: 'Before' }] },
    });

    await expect(page.locator('#tier-preview-intro')).toContainText('Before');

    // Scroll the workspace down and wait for the virtualization observer to
    // load the card: .block-card.virtual-unloaded > * is display:none, so a
    // field below the fold is present but not clickable.
    await page.evaluate(() => {
        const c = document.querySelector('.admin-sidebar-content');
        if (c) c.scrollTop = c.scrollHeight;
    });
    const field = page.locator('#block-list .block-card textarea').first();
    await expect(field).toBeVisible({ timeout: 10000 });
    await field.click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('ZZQ AFTER');

    // Driven through the real typing path, which is what calls
    // updateLivePreview - a preview that only refreshed on save would satisfy
    // the test above and still be useless while writing.
    await expect(page.locator('#tier-preview-intro')).toContainText('ZZQ AFTER', { timeout: 5000 });
});

// --- GAME VERSION (v0.15 item 13) ---

test('the game version loads and saves', async ({ page }) => {
    await openEditor(page, { list: { ...LIST, game_version: "Update 1.4.2" } });

    const field = page.locator("#tier-game-version");
    await expect(field).toHaveValue("Update 1.4.2");
    await expect(field).toBeEnabled();

    await field.fill("Update 1.5.0");
    await saveBtn(page).click();

    const call = await page.evaluate(() => window.__rpcCalls.find(c => c.name === "save_tier_list"));
    expect(call.params.p_game_version).toBe("Update 1.5.0");
});

test('a list with no game version sends an empty string, not undefined', async ({ page }) => {
    // Absent is the normal state - every list that exists predates this field.
    // undefined would be dropped from the JSON body entirely, and the RPC
    // COALESCEs a missing value to the stored one, so "I cleared it" would
    // silently mean "leave it alone".
    await openEditor(page);

    await expect(page.locator("#tier-game-version")).toHaveValue("");
    await saveBtn(page).click();

    const call = await page.evaluate(() => window.__rpcCalls.find(c => c.name === "save_tier_list"));
    expect(call.params.p_game_version).toBe("");
});

test('a read-only list cannot have its game version edited', async ({ page }) => {
    await openEditor(page, { list: { ...LIST, owner_id: "someone-else", game_version: "Update 1.4.2" } });

    await expect(page.locator("#tier-game-version")).toBeDisabled();
    await expect(page.locator("#tier-game-version")).toHaveValue("Update 1.4.2");
});

// --- THE TIER COLOUR PICKER (v0.16 fine-tuning 3) ---

test('tier colours use the site picker, not the operating system dialog', async ({ page }) => {
    await openEditor(page);

    // <input type="color"> opens the OS colour dialog on top of the wiki - a
    // different palette, different conventions, and a modal the page cannot
    // see. v0.14 removed it everywhere else; this row was the last one left.
    await expect(page.locator('.tier-control-row input[type="color"]')).toHaveCount(0);

    const swatch = page.locator('.tier-control-color').first();
    await expect(swatch).toBeVisible();
    await expect(page.locator('.tier-color-popup').first()).toBeHidden();

    await swatch.click();
    await expect(page.locator('.tier-color-popup').first()).toBeVisible();

    // Driven through the picker's own hex field and USE button, which is the
    // v0.14 engine rather than a reimplementation of it.
    const popup = page.locator('.tier-color-popup').first();
    await popup.locator('.cp-hex').fill('#123456');
    await popup.locator('.cp-apply').click();

    await expect(popup).toBeHidden();

    // The rendered consequence on the board, not just the stored value.
    const painted = await page.evaluate(() => {
        const label = document.querySelector('.tier-editor-row[data-tier-index="0"] .ctl-label');
        return getComputedStyle(label).backgroundColor;
    });
    expect(painted).toBe('rgb(18, 52, 86)');

    await saveBtn(page).click();
    const call = await page.evaluate(() => window.__rpcCalls.find(c => c.name === 'save_tier_list'));
    expect(call.params.p_tiers[0].color).toBe('#123456');
});

test('opening one tier colour picker closes the others', async ({ page }) => {
    await openEditor(page);

    await page.locator('.tier-control-color').nth(0).click();
    await expect(page.locator('.tier-color-popup').nth(0)).toBeVisible();

    await page.locator('.tier-control-color').nth(1).click();
    await expect(page.locator('.tier-color-popup').nth(1)).toBeVisible();
    await expect(page.locator('.tier-color-popup').nth(0), 'two open pickers is two answers')
        .toBeHidden();
});

// --- TIER NAMES LONGER THAN A LETTER (v0.16 fine-tuning 3) ---

test('a tier can be renamed by typing, not one letter per click', async ({ page }) => {
    await openEditor(page);

    // Typed key by key through the real field. The bug was never a length cap:
    // the input handler called renderBoard(), which rebuilt the controls and
    // destroyed the very input being typed into, so focus was lost after each
    // keystroke and the name had to be entered one letter at a time with a
    // click in between. fill() would have masked it completely - it sets the
    // value in one shot and never needs focus to survive.
    const field = page.locator('.tier-control-name').first();
    await field.click();
    await page.keyboard.press('Control+a');
    await page.keyboard.type('Situational');

    await expect(field).toHaveValue('Situational');
    await expect(field, 'the field kept focus the whole way through').toBeFocused();

    const state = await page.evaluate(() => ({
        board: [...document.querySelectorAll('.tier-editor-row .ctl-label')].map(l => l.textContent),
        inputs: [...document.querySelectorAll('.tier-control-name')].map(i => i.value),
    }));
    expect(state.inputs[0]).toBe('Situational');
    expect(state.board[0], 'and the board followed along').toBe('Situational');
});

test('renaming a tier still does not register as a move', async ({ page }) => {
    // The old handler rebuilt everything partly to keep this true. It has to
    // stay true now that it does not.
    await openEditor(page);

    const field = page.locator('.tier-control-name').first();
    await field.click();
    await page.keyboard.press('Control+a');
    await page.keyboard.type('Elite');

    await expect(page.locator('#tier-move-count')).toHaveText('0');
    await expect(saveBtn(page)).toBeEnabled();
});

test('a long tier name shrinks every label, not just its own', async ({ page }) => {
    await openEditor(page, {
        list: {
            ...LIST,
            tiers: [
                { name: 'S', color: '#ff0000', characters: ['ten_shadows'] },
                { name: 'Situational', color: '#ffff00', characters: ['vessel'] },
                { name: 'B', color: '#00ff00', characters: [] },
            ],
        },
    });

    // The web font arrives after first paint and is far wider than the
    // fallback, so the fit is recomputed when it lands. Measured before that
    // settles, this reads a size chosen for the wrong typeface.
    await page.evaluate(() => document.fonts.ready);
    await expect
        .poll(() => page.evaluate(() => {
            const l = document.querySelectorAll('.tier-editor-row .ctl-label')[1];
            const style = getComputedStyle(l);
            const available = l.clientWidth
                - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
            const range = document.createRange();
            range.selectNodeContents(l);
            return range.getBoundingClientRect().width <= available + 1;
        }), { timeout: 10000 })
        .toBe(true);

    const out = await page.evaluate(() => {
        const labels = [...document.querySelectorAll('.tier-editor-row .ctl-label')];
        // Measured with a Range, NOT scrollWidth. The box centres its text, so
        // an oversized name spills out of both sides and scrollWidth reports
        // only the right-hand half - the first version of this assertion used
        // it and called a fitting label unfitted.
        const fits = (el) => {
            const style = getComputedStyle(el);
            const available = el.clientWidth
                - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
            const range = document.createRange();
            range.selectNodeContents(el);
            return range.getBoundingClientRect().width <= available + 1;
        };
        return {
            sizes: labels.map(l => getComputedStyle(l).fontSize),
            longestFitsOneLine: labels.every(fits),
            stillNoWrap: labels.every(l => getComputedStyle(l).whiteSpace === 'nowrap'),
            texts: labels.map(l => l.textContent),
        };
    });

    expect(out.texts).toEqual(['S', 'Situational', 'B']);
    expect(out.longestFitsOneLine, 'the long name fits its box').toBe(true);
    expect(out.stillNoWrap, 'and did so without falling back to wrapping').toBe(true);

    // The point of the item: these labels are a scale, so they all wear the
    // size the longest one forced. Shrinking only the long one leaves a board
    // whose marks disagree about their own importance.
    expect(new Set(out.sizes).size, 'one size across every tier').toBe(1);

    // And it really did shrink - otherwise "they all match" is satisfied by
    // doing nothing at all.
    expect(parseFloat(out.sizes[0])).toBeLessThan(24);
});

test('short tier names keep the full size', async ({ page }) => {
    // The other direction. A fitter that always shrank would pass the test
    // above without ever measuring anything.
    await openEditor(page);

    const sizes = await page.evaluate(() =>
        [...document.querySelectorAll('.tier-editor-row .ctl-label')]
            .map(l => parseFloat(getComputedStyle(l).fontSize)));

    expect(sizes.length).toBe(2);
    sizes.forEach(size => expect(size).toBe(24)); // 1.5rem at the 16px root
});

// --- v0.18 FT4: THE CONTRIBUTOR PICKS THE ART ---

test('the control loads the choice already stored on the list', async ({ page }) => {
    await openEditor(page, { list: { ...LIST, art_style: 'icon' } });
    await expect(page.locator('#tier-art-style')).toHaveValue('icon');
});

test('an Icons list opens as Icons: the control says so, and the board draws icons', async ({ page }) => {
    // Reported 2026-10-01: "Whenever you enter the editor for tier list, the
    // tier list always default back to the Portraits mode". The stored value was
    // never the problem (4 of the 5 live lists were 'icon' that day, and a save
    // sent 'icon' back). Two things showed Portraits over it: the board was
    // drawn before the control was set, and the site's dropdown, built before
    // the list arrived, only re-reads its <select> on `change`. The test above
    // reads the hidden <select>, which was right all along.
    await openEditor(page, { list: { ...LIST, art_style: 'icon' }, listDelay: 600 });
    await expect(page.locator('#tier-art-style')).toHaveValue('icon');

    const control = page.locator('#tier-art-style + .manga-select-wrapper');
    await expect(control.locator('.manga-select-trigger')).toHaveText('Icons');
    await expect(control.locator('.manga-option.selected')).toHaveText('Icons');

    // Every character, the unranked tray included, and none left as a portrait.
    await expect(page.locator('.tier-portrait-icon').first()).toBeVisible();
    await expect(page.locator('.tier-portrait:not(.tier-portrait-icon)')).toHaveCount(0);
    expect(await page.locator('.tier-portrait-img').first().getAttribute('src')).toContain('medias/images/');
});

test('a list from before the column existed shows the default', async ({ page }) => {
    // The normal state between writing a migration and the release: the column
    // is simply absent from the row. It must read as "portrait", which is what
    // every such list actually renders as - not as blank, and not as icon.
    await openEditor(page);
    await expect(page.locator('#tier-art-style')).toHaveValue('portrait');
});

// .editor-select is enhanced into the site's own dropdown, so the native
// <select> is not what a contributor clicks and page.selectOption() cannot
// reach it - it times out on an element the site has hidden. That is the right
// outcome rather than a nuisance: a bare .editor-input here would have rendered
// an OS dropdown among a page of custom ones, which is the exact bug
// media-framing.spec.js exists to hold shut. Driving the real control is also
// the only way to prove the change listener fires, because the custom dropdown
// dispatches `change` and nothing else.
async function pickArtStyle(page, label) {
    const wrapper = page.locator('#tier-art-style + .manga-select-wrapper');
    await wrapper.locator('.manga-select-trigger').click();
    try {
        await expect(wrapper).toHaveClass(/open/, { timeout: 2000 });
    } catch {
        await wrapper.locator('.manga-select-trigger').click();
        await expect(wrapper).toHaveClass(/open/);
    }
    await wrapper.locator('.manga-option', { hasText: label }).first().click();
}

test('the art control is the site dropdown, not the browser one', async ({ page }) => {
    await openEditor(page);
    await expect(page.locator('#tier-art-style + .manga-select-wrapper')).toHaveCount(1);
});

test('changing the art redraws the board immediately, not on save', async ({ page }) => {
    // Choosing between two pieces of art is a decision you make by LOOKING at
    // them. A control whose effect only appears after a round trip is one
    // nobody trusts enough to try - and the editor board showing portraits
    // while the reader page shows icons is how a shipped feature reads as
    // broken.
    await openEditor(page);

    const before = await page.locator('.tier-portrait-img').first().getAttribute('src');
    expect(before).not.toContain('medias/images/');

    await pickArtStyle(page, 'Icons');
    await page.waitForTimeout(300);

    const after = await page.locator('.tier-portrait-img').first().getAttribute('src');
    expect(after, 'the board has to follow the control').toContain('medias/images/');
    await expect(page.locator('.tier-portrait-icon').first()).toBeVisible();
});

test('saving carries the art choice with everything else', async ({ page }) => {
    await openEditor(page);
    await pickArtStyle(page, 'Icons');
    await saveBtn(page).click();

    const call = await page.evaluate(() => window.__rpcCalls.find(c => c.name === 'save_tier_list'));
    expect(call.params.p_art_style).toBe('icon');
});

test('somebody else\'s list cannot have its art changed either', async ({ page }) => {
    // The client half only. save_tier_list re-checks the row itself, because
    // this control is reachable by anyone who can open the page.
    await openEditor(page, { session: { id: 'someone-else' } });
    await expect(page.locator('#tier-art-style')).toBeDisabled();
});

test.describe('the art_style migration', () => {
    const fs = require('fs');
    const path = require('path');
    const SQL = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'migrations',
        '20260909000000_tier_list_art_style.sql'), 'utf8');

    test('the legal values are a database constraint, not just a dropdown', () => {
        // The renderer branches on this value and a stray one falls through to
        // whichever side the branch treats as its default. PostgREST is
        // reachable directly, so the set of legal answers is stated where it
        // cannot be bypassed.
        expect(SQL).toMatch(/CHECK\s*\(\s*"art_style"\s+IN\s*\(\s*'portrait'\s*,\s*'icon'\s*\)/);
    });

    test('the default leaves every existing list exactly as it was', () => {
        expect(SQL).toMatch(/ADD COLUMN IF NOT EXISTS "art_style" text NOT NULL DEFAULT 'portrait'/);
    });

    test('the rebuilt RPC revokes the default PUBLIC grant', () => {
        // Postgres grants EXECUTE to PUBLIC on creation, so every new or
        // recreated function starts exposed to anonymous callers.
        //
        // Plain substrings rather than a built regex: the signature is full of
        // parentheses and the escaping got this wrong once already, in a way
        // that turned "(uuid, ...)" into a capture group and quietly matched
        // nothing.
        const FN = '"public"."save_tier_list"(uuid, jsonb, jsonb, jsonb, jsonb, text, text)';
        expect(SQL).toContain(`REVOKE ALL ON FUNCTION ${FN} FROM PUBLIC;`);
        expect(SQL).toContain(`REVOKE ALL ON FUNCTION ${FN} FROM "anon";`);
        expect(SQL).toContain(`GRANT EXECUTE ON FUNCTION ${FN} TO "authenticated";`);
    });

    test('the old signature is dropped, not left as an overload', () => {
        // Six args, not seven: the one that exists in production today. Left
        // behind, PostgREST could still resolve a call to it and write a list
        // with the art_style silently dropped.
        expect(SQL).toContain(
            'DROP FUNCTION IF EXISTS "public"."save_tier_list"(uuid, jsonb, jsonb, jsonb, jsonb, text);');
    });

    test('the rebuilt body keeps is_owner and never names a role', () => {
        // THE ONE THAT MATTERS. This function is recreated wholesale, and the
        // body was carried from 20260827000003_owner_role.sql rather than from
        // 20260818000000, which still reads get_my_role() = 'admin'. Copying
        // the older one would have re-locked the owner out of every tier list,
        // silently, while looking like a faithful copy.
        const body = SQL.slice(SQL.indexOf('CREATE OR REPLACE FUNCTION'));
        expect(body).toContain('"public"."is_owner"()');
        expect(body, 'a literal role name is how v0.16 bug 6 happened')
            .not.toMatch(/get_my_role\(\)\s*=\s*'/);
    });

    test('the per-row check survives the rebuild', () => {
        // The OR half is what keeps a list-holder in their own list. A rewrite
        // that lost it would lock every contributor out of the thing they own.
        expect(SQL).toMatch(/target\.owner_id IS NOT NULL AND target\.owner_id = "auth"\."uid"\(\)/);
    });

    test('an omitted art_style leaves the stored one alone', () => {
        expect(SQL).toMatch(/art_style = COALESCE\("p_art_style", art_style\)/);
    });

    test('SECURITY DEFINER still pins its search_path', () => {
        expect(SQL).toMatch(/SET "search_path" TO 'public'/);
    });
});

// --- v0.18 batch 3.5 ---

test('the editor draws the CURRENT portraits, not the old guessed ones', async ({ page }) => {
    // THE THIRD COPY OF loadRoster, AND THE SECOND FOUND BROKEN. It read
    // `entry.image` off a navigation.json entry, which carries no image field
    // on any character - so meta.image was undefined and portrait() fell
    // through to a guessed Supabase URL built from the display name. That URL
    // 404s for the five characters whose files end "Portrait2.webp" or drop the
    // suffix, and resolves to STALE art for the rest, which is what the owner
    // saw: the editor showing old portraits while the reader page showed
    // current ones.
    await openEditor(page);

    const src = await page.locator('.tier-portrait-img').first().getAttribute('src');
    expect(src, 'the local mirror, same as every other surface').toContain('medias/portraits/');
    expect(src, 'never the guessed cloud URL').not.toContain('supabase.co');
});

test('the art options are named, not explained', async ({ page }) => {
    // Owner, 2026-09-09: "remove the flavor text beside the two options". The
    // dropdown is two words wide now, and the heading above it already says
    // what it is for.
    await openEditor(page);

    const labels = await page.locator('#tier-art-style option').allTextContents();
    expect(labels).toEqual(['Portraits', 'Icons']);

    // The site dropdown mirrors the native options, so it has to agree - a
    // stale copy there is what a contributor would actually read.
    const rendered = await page.locator('#tier-art-style + .manga-select-wrapper .manga-option')
        .allTextContents();
    expect(rendered.map(t => t.trim())).toEqual(['Portraits', 'Icons']);
});

test('the editor board mirrors the icon treatment the reader will get', async ({ page }) => {
    // A contributor picking icons is previewing a decision. If the board keeps
    // the coloured fill while the live page moves the colour to the border,
    // they are choosing against the wrong picture.
    await openEditor(page);
    await pickArtStyle(page, 'Icons');
    await page.waitForTimeout(300);

    const box = await page.locator('.tier-portrait').first().evaluate(el => ({
        borderWidth: getComputedStyle(el).borderTopWidth,
        hatching: getComputedStyle(el).backgroundImage,
        charColor: el.style.getPropertyValue('--char-color').trim(),
        inlineBg: el.style.backgroundColor,
    }));

    expect(box.charColor).toBeTruthy();
    expect(box.inlineBg).toBe('');
    expect(box.borderWidth).toBe('3px');
    expect(box.hatching).toContain('repeating-linear-gradient');
    // And the reader's hidden name behind a loaded icon (v1.1 batch 10).
    await expect(page.locator('.tier-portrait').first().locator('.tier-portrait-name')).toBeHidden();
});

// This page loads the block builder WITHOUT js/editor/core/editor-core.js, so there is no
// window.customConfirm here, and CLEAR ALL threw "window.customConfirm is not
// a function" and cleared nothing (found 2026-10-18). Every delete now asks
// through window.confirmDelete, which asks in the site's own confirm
// (window.siteConfirm) on a page with no editor confirm box.
test('CLEAR ALL asks, then clears, on a page with no confirm modal', async ({ page }) => {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await openEditor(page);
    await page.evaluate(() => {
        window.getActiveBlocks().push({ type: 'paragraph', content: ['x'] });
        window.renderBlockList();
    });

    const native = [];
    page.on('dialog', d => { native.push(d.type()); d.dismiss(); });
    await page.locator('#btn-clear-all').click();
    await expect(page.locator('#site-confirm-text')).toHaveText('Delete all blocks in this section?');
    await page.locator('#site-confirm-ok').click();

    await expect.poll(() => page.evaluate(() => window.getActiveBlocks().length)).toBe(0);
    expect(native, 'never the box the browser draws').toEqual([]);
    expect(errors).toEqual([]);
});

// The link button's prompt was the browser's own on this page, for the same reason.
test('the link button asks in the site prompt, on a page with no editor confirm box', async ({ page }) => {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const native = [];
    page.on('dialog', d => { native.push(d.type()); d.dismiss(); });
    await openEditor(page);
    await page.evaluate(() => {
        window.getActiveBlocks().push({ type: 'paragraph', content: 'Read the guide' });
        window.renderBlockList();
    });
    await openEveryBlock(page);
    // A card below the fold is unloaded until it scrolls into view.
    const card = page.locator('#block-list .block-card').last();
    await card.scrollIntoViewIfNeeded();
    await expect(card).not.toHaveClass(/virtual-unloaded/);
    const field = card.locator('.editor-textarea');
    await field.click();
    await page.keyboard.press('Control+End');
    for (let i = 0; i < 'guide'.length; i++) await page.keyboard.press('Shift+ArrowLeft');
    await page.locator('.format-toolbar .format-btn[data-tag="url"]').last().click();

    const input = page.locator('#site-confirm-modal .dialog-input');
    await expect(input).toBeFocused();
    await input.fill('/systems/hud/');
    await input.press('Enter');
    await expect(field).toHaveValue(/\[url=\/systems\/hud\/\]guide\[\/url\]/);
    expect(native, 'never the box the browser draws').toEqual([]);
    expect(errors).toEqual([]);
});

test('a move between two tiers of one name is caught, not saved unlogged', async ({ page }) => {
    // The diff once keyed on tier names, so a character moved between two tiers that
    // shared one was no move at all: it saved with no note and no changelog row.
    await openEditor(page);
    await page.locator('.tier-control-name').nth(1).fill('S');

    await move(page, 'ten_shadows', '1');

    await expect(page.locator('.tier-move')).toHaveCount(1);
    await page.fill('.tier-move-note', 'Moved within S.');
    await expect(saveBtn(page)).toBeDisabled();
    await expect(page.locator('#tier-save-status')).toHaveText('Ten Shadows moves between two tiers named S. Rename one first.');
});

// The Dogslamloop Tier List: the team's, which changes through its submissions.
const TEAM = {
    ...LIST, id: 'team-1', slug: 'dogslamloop', owner_id: null, author_name: 'Dogslamloop Tier List',
    kept_by_team: true, intro: [{ type: 'paragraph', content: 'Kept by the team.' }], reasoning: [], game_version: 'v1.80', art_style: 'portrait',
};
const submitted = (page) => page.evaluate(() => window.__rpcCalls.filter(c => c.name === 'submit_tier_list_change').map(c => c.params));
const frames = [{ name: 'S', color: '#ff0000' }, { name: 'B', color: '#ffff00' }];

test.describe('the team list', () => {
    test('SAVE reads SUBMIT, and a move goes to the team as one entry, never a save', async ({ page }) => {
        await openEditor(page, { list: TEAM, teamRole: 'member' });
        await expect(saveBtn(page)).toHaveText('SUBMIT');
        await expect(page.locator('#tier-editor-subtitle')).toHaveText('Editing the Dogslamloop Tier List');

        await move(page, 'ten_shadows', '1');
        await page.fill('.tier-move-note', 'Domain nerf landed.');
        await saveBtn(page).click();

        await expect.poll(() => submitted(page)).toEqual([{
            target_list_id: 'team-1',
            base: { tiers: frames },
            proposed: { tiers: [{ ...frames[0], from: 0 }, { ...frames[1], from: 1 }] },
            entries: [{ key: 'ten_shadows', from: 0, to: 1, before: 'ten_shadows', after: 'ten_shadows', note: 'Domain nerf landed.' }],
        }]);
        expect(await page.evaluate(() => window.__rpcCalls.some(c => c.name === 'save_tier_list'))).toBe(false);
    });

    test('only what changed is sent: an introduction alone carries no tiers', async ({ page }) => {
        await openEditor(page, { list: TEAM, teamRole: 'member' });
        await page.evaluate(() => { currentStrategyBlocks[0].content = 'Kept by the whole team.'; });
        await saveBtn(page).click();

        await expect.poll(() => submitted(page)).toEqual([{
            target_list_id: 'team-1',
            base: { intro: [{ type: 'paragraph', content: 'Kept by the team.' }] },
            proposed: { intro: [{ type: 'paragraph', content: 'Kept by the whole team.' }] },
            entries: [],
        }]);
    });

    test('a renamed tier and a new game version, and nobody moved', async ({ page }) => {
        await openEditor(page, { list: TEAM, teamRole: 'member' });
        await page.locator('.tier-control-name').first().fill('S+');
        await page.fill('#tier-game-version', 'v1.81');
        await saveBtn(page).click();

        await expect.poll(() => submitted(page)).toEqual([{
            target_list_id: 'team-1',
            base: { tiers: frames, game_version: 'v1.80' },
            proposed: { tiers: [{ name: 'S+', color: '#ff0000', from: 0 }, { ...frames[1], from: 1 }], game_version: 'v1.81' },
            entries: [],
        }]);
    });

    test('a new copy placed is an entry from nowhere, with its badge and note', async ({ page }) => {
        await openEditor(page, { list: TEAM, teamRole: 'member' });
        await page.evaluate(() => {
            const select = document.getElementById('tier-copy-character');
            select.value = 'vessel';
            select.dispatchEvent(new Event('change'));
        });
        await page.fill('#tier-copy-label', 'Ult');
        await page.click('#btn-add-copy');
        const key = await page.evaluate(() => [...document.querySelectorAll('#tier-editor-tray [data-char-id]')].map(n => n.dataset.charId).find(k => k.startsWith('vessel#')));
        await move(page, key, '0');
        await page.fill('.tier-move-note', 'Its ultimate is its own character.');
        await saveBtn(page).click();

        const [call] = await submitted(page);
        expect(call.entries).toEqual([{ key, from: null, to: 0, before: null,
            after: { id: 'vessel', copy: key.split('#')[1], label: 'Ult', color: '#888888' }, note: 'Its ultimate is its own character.' }]);
    });

    test('a badge given to a character in place is an entry with no note', async ({ page }) => {
        await openEditor(page, { list: TEAM, teamRole: 'member' });
        await page.evaluate(() => {
            const select = document.getElementById('tier-copy-character');
            select.value = 'vessel';
            select.dispatchEvent(new Event('change'));
        });
        await page.fill('#tier-copy-label', 'Ult');
        await page.click('#btn-add-copy');
        await page.locator('.tier-copy-row[data-copy-key="vessel"] .tier-copy-label-input').fill('Main');
        const key = await page.evaluate(() => [...document.querySelectorAll('#tier-editor-tray [data-char-id]')].map(n => n.dataset.charId).find(k => k.startsWith('vessel#')));
        await move(page, key, '0');
        await page.fill('.tier-move-note', 'Its ultimate is its own character.');
        await saveBtn(page).click();

        const [call] = await submitted(page);
        expect(call.entries.find(e => e.key === 'vessel')).toEqual({ key: 'vessel', from: 1, to: 1, before: 'vessel',
            after: { id: 'vessel', label: 'Main', color: '#888888' }, note: null });
        expect(call.entries).toHaveLength(2);
        // The database keeps a badge given in place where it is, so no order is needed.
        expect(call.proposed.tiers.some(tier => 'order' in tier)).toBe(false);
    });

    test('a refused submit says which part changed, and keeps the moves', async ({ page }) => {
        await openEditor(page, { list: TEAM, teamRole: 'member', submitResult: {
            data: null, error: { message: 'Part of the list changed since you opened it.', details: 'entry:ten_shadows' } } });
        await move(page, 'ten_shadows', '1');
        await page.fill('.tier-move-note', 'Domain nerf landed.');
        await saveBtn(page).click();

        await expect(page.locator('#tier-save-status')).toHaveText("Ten Shadows's place changed since you opened the editor. Reload it to see the change.");
        await expect(page.locator('.tier-move')).toHaveCount(1);
        await expect(saveBtn(page)).toBeEnabled();
    });

    test('after a submit the editor starts again from the list as it is', async ({ page }) => {
        await openEditor(page, { list: TEAM, teamRole: 'member' });
        const reads = await page.evaluate(() => window.__listReads);
        await move(page, 'ten_shadows', '1');
        await page.fill('.tier-move-note', 'Domain nerf landed.');
        await saveBtn(page).click();

        await expect(page.locator('#tier-save-status')).toHaveText('Submitted. The team votes on it on the Tier List page.');
        await expect(page.locator('.tier-move')).toHaveCount(0);
        await expect(page.locator('.tier-editor-row').first().locator('[data-char-id="ten_shadows"]')).toHaveCount(1);
        expect(await page.evaluate(() => window.__listReads)).toBeGreaterThan(reads);
    });

    test('nothing changed, nothing sent', async ({ page }) => {
        await openEditor(page, { list: TEAM, teamRole: 'member' });
        await saveBtn(page).click();

        await expect(page.locator('#tier-save-status')).toHaveText('Nothing has changed yet.');
        expect(await submitted(page)).toEqual([]);
    });

    test('somebody off the team reads it, read only', async ({ page }) => {
        await openEditor(page, { list: TEAM, teamRole: null, role: 'admin' });
        await expect(saveBtn(page)).toBeDisabled();
        await expect(page.locator('#tier-editor-subtitle')).toHaveText('Dogslamloop Tier List, read only');
        await expect(page.locator('#tier-editor-status')).toHaveText('Only the tier list team can change this list.');
    });

    test('two tiers of one name stop a submission', async ({ page }) => {
        await openEditor(page, { list: TEAM, teamRole: 'member' });
        await page.click('#btn-add-tier');
        await page.locator('.tier-control-name').nth(2).fill('s');

        await expect(saveBtn(page)).toBeDisabled();
        await expect(page.locator('#tier-save-status')).toHaveText('Two tiers have the same name.');
    });

    test('a reorder inside a tier is submitted with the tier\'s order as it was and as it is', async ({ page }) => {
        await openEditor(page, { list: { ...TEAM, tiers: [{ name: 'S', color: '#ff0000', characters: ['ten_shadows', 'boomcat'] }, { ...frames[1], characters: ['vessel'] }] }, teamRole: 'member' });
        await move(page, 'boomcat', '0', 'ten_shadows');
        expect(await rowKeys(page, 0)).toEqual(['boomcat', 'ten_shadows']);
        // Nobody changed tier, so nothing waits for a note.
        await expect(page.locator('.tier-move')).toHaveCount(0);
        await saveBtn(page).click();

        await expect.poll(() => submitted(page)).toEqual([{
            target_list_id: 'team-1',
            base: { tiers: [{ ...frames[0], order: ['ten_shadows', 'boomcat'] }, frames[1]] },
            proposed: { tiers: [{ ...frames[0], from: 0, order: ['boomcat', 'ten_shadows'] }, { ...frames[1], from: 1 }] },
            entries: [],
        }]);
    });

    test('a move into the middle of a tier carries its order; the tier it left needs none', async ({ page }) => {
        await openEditor(page, { list: { ...TEAM, tiers: [{ name: 'S', color: '#ff0000', characters: ['ten_shadows', 'boomcat'] }, { ...frames[1], characters: ['vessel'] }] }, teamRole: 'member' });
        await move(page, 'vessel', '0', 'boomcat');
        await page.fill('.tier-move-note', 'Up with the best.');
        await saveBtn(page).click();

        const [call] = await submitted(page);
        expect(call.base.tiers).toEqual([{ ...frames[0], order: ['ten_shadows', 'boomcat'] }, frames[1]]);
        expect(call.proposed.tiers).toEqual([{ ...frames[0], from: 0, order: ['ten_shadows', 'vessel', 'boomcat'] }, { ...frames[1], from: 1 }]);
        expect(call.entries).toEqual([{ key: 'vessel', from: 1, to: 0, before: 'vessel', after: 'vessel', note: 'Up with the best.' }]);
    });

    test('characters dropped at the end of a tier in turn carry no order', async ({ page }) => {
        await openEditor(page, { list: { ...TEAM, tiers: [{ name: 'S', color: '#ff0000', characters: ['ten_shadows'] }, { ...frames[1], characters: ['vessel'] }] }, teamRole: 'member' });
        await move(page, 'boomcat', '0');
        await move(page, 'vessel', '0');
        await page.locator('.tier-move-note').nth(0).fill('First in.');
        await page.locator('.tier-move-note').nth(1).fill('Second in.');
        await saveBtn(page).click();

        const [call] = await submitted(page);
        expect(call.proposed.tiers.some(tier => 'order' in tier)).toBe(false);
        expect(call.base.tiers.some(tier => 'order' in tier)).toBe(false);
        // In the board's order, which is the order the database appends them in.
        expect(call.entries.map(e => e.key)).toEqual(['boomcat', 'vessel']);
    });

    test('a new tier filled from Unranked carries no order', async ({ page }) => {
        await openEditor(page, { list: TEAM, teamRole: 'member' });
        await page.click('#btn-add-tier');
        await page.locator('.tier-control-name').nth(2).fill('C');
        await move(page, 'boomcat', '2');
        await move(page, 'switcher', '2');
        await page.locator('.tier-move-note').nth(0).fill('Into the new tier.');
        await page.locator('.tier-move-note').nth(1).fill('This one too.');
        await saveBtn(page).click();

        const [call] = await submitted(page);
        expect(call.proposed.tiers[2]).toEqual({ name: 'C', color: '#888888', from: null });
        expect(call.entries.map(e => [e.key, e.from, e.to])).toEqual([['boomcat', null, 2], ['switcher', null, 2]]);
    });

    test('a refused submit over a tier\'s order names the tier', async ({ page }) => {
        await openEditor(page, { list: { ...TEAM, tiers: [{ name: 'S', color: '#ff0000', characters: ['ten_shadows', 'boomcat'] }, frames[1]] }, teamRole: 'member', submitResult: {
            data: null, error: { message: 'Part of the list changed since you opened it.', details: 'order:S' } } });
        await move(page, 'boomcat', '0', 'ten_shadows');
        await saveBtn(page).click();

        await expect(page.locator('#tier-save-status')).toHaveText('The order in S changed since you opened the editor. Reload it to see the change.');
    });

    test('the hints say the team votes on what is written', async ({ page }) => {
        await openEditor(page, { list: TEAM, teamRole: 'member' });
        await expect(page.locator('#tier-doc-hint')).toHaveText("Shown at the top of the team's list. It changes once the team votes it in.");
    });
});
