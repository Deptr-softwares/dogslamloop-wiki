// Combo Card: Multiple Sections - v0.19 C3b (owner, 2026-09-20).
//
// "Can you reuse the section box code to make it also work with combo card? In
// the site, it will appear as a toggle that goes 'Multiple Sections'."
//
// Their reference is a Dustloop-style combo page: a row of tabs - Preface, In
// Corner 6H, Midscreen 2D, Midscreen 5H - where each tab is a WHOLE variant
// with its own route, damage, difficulty, clip and write-up. 246 damage on one
// tab, 112 on another. So the row switches CARDS, not the text inside a card.
//
// REUSE, not a second implementation. The tab row, the delegated click
// listener, the CSS and the repaint restore are all the Section Box's, keyed on
// `.sbox-tabbed`; the card markup is one function shared by the single and
// tabbed paths. A second copy of either would be two things to keep in step,
// and this file exists partly to keep them one.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const PAGE = '/characters/Boomcat/index.html';
const EDITOR = '/edit.html?char=testchar&tab=overview';

// Modelled on the owner's screenshots, including a prose-only Preface tab and
// a tab label that differs from the card heading below it.
const CARD = {
    type: 'theorybox',
    title: 'Ky Combos',
    multiSections: true,
    sections: [
        { label: 'Preface', title: 'Before you start', content: [{ type: 'paragraph', content: 'Notation notes.' }] },
        {
            label: 'In Corner 6H',
            title: 'Optimized 6H Counterhit Corner Starter',
            oneliner: 'Utilize stagger pressure to catch mashing!',
            difficulty: 'Easy',
            sequence: ['CH 6H', '236H', '6H'],
            damage: '246',
            content: [{ type: 'paragraph', content: 'corner explanation' }],
        },
        {
            label: 'Midscreen 5H',
            title: 'Optimized 5H Counterhit Midscreen Oki Setup',
            difficulty: 'Easy',
            sequence: ['CH 5H', '214K', '2K'],
            damage: '112',
            content: [{ type: 'paragraph', content: 'midscreen explanation' }],
        },
    ],
};

async function boot(page) {
    await page.goto(PAGE, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof window.generateHTMLForBlocks === 'function', { timeout: 45000 });
}

async function render(page, blocks) {
    await page.evaluate((b) => {
        let host = document.getElementById('render-host');
        if (!host) {
            host = document.createElement('div');
            host.id = 'render-host';
            document.body.appendChild(host);
        }
        host.innerHTML = window.generateHTMLForBlocks(b, '');
    }, blocks);
}

async function editor(page, blocks) {
    await page.goto(EDITOR, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof window.initStrategyBlockBuilder === 'function', { timeout: 15000 });
    await page.evaluate((b) => {
        document.body.innerHTML = '<div id="block-host"></div>';
        window.activeAccordionPath = [];
        window.initStrategyBlockBuilder('block-host', b);
        (window.getActiveBlocks() || []).forEach(blk => window.setEditorBlockExpanded(blk, true));
        window.renderBlockList();
    }, blocks);
}

test('the switch is off by default and a card is still one card', async ({ page }) => {
    await boot(page);
    await render(page, [{
        type: 'theorybox', title: 'Corner BnB', sequence: ['M1', 'M1'], damage: '38',
        content: [{ type: 'paragraph', content: 'plain' }],
    }]);

    const out = await page.evaluate(() => ({
        tabs: document.querySelectorAll('#render-host .sbox-tab').length,
        cards: document.querySelectorAll('#render-host .theorybox').length,
        title: document.querySelector('#render-host .theorybox-title').textContent,
    }));

    expect(out.tabs, 'no tab row on an ordinary card').toBe(0);
    expect(out.cards).toBe(1);
    expect(out.title).toBe('Corner BnB');
});

test('each tab is a whole variant, with its own numbers', async ({ page }) => {
    await boot(page);
    await render(page, [CARD]);

    const out = await page.evaluate(() => {
        const panels = [...document.querySelectorAll('#render-host .sbox-panel')];
        return {
            tabs: [...document.querySelectorAll('#render-host .sbox-tab')].map(t => t.textContent),
            // One card per tab, each with its own heading and damage.
            headings: panels.map(p => p.querySelector('.theorybox-title')?.textContent || null),
            damages: panels.map(p => p.querySelector('.combo-damage')?.textContent || null),
            shown: panels.filter(p => getComputedStyle(p).display !== 'none')
                .map(p => p.querySelector('.theorybox-title')?.textContent),
        };
    });

    expect(out.tabs).toEqual(['Preface', 'In Corner 6H', 'Midscreen 5H']);
    // The tab label and the card heading are DIFFERENT strings, which is the
    // detail the owner's reference turns on.
    expect(out.headings[1]).toBe('Optimized 6H Counterhit Corner Starter');
    expect(out.damages[1]).toBe('246');
    expect(out.damages[2]).toBe('112');
    expect(out.shown, 'the first tab is the default, and only it').toEqual(['Before you start']);
});

test('a prose-only section is a Preface tab, with no route or damage', async ({ page }) => {
    await boot(page);
    await render(page, [CARD]);

    // Every part of the card is already conditional, so a section with no
    // sequence renders as prose - which is what makes a Preface tab possible
    // without inventing a second block type for it.
    const preface = await page.evaluate(() => {
        const panel = document.querySelector('#render-host .sbox-panel[data-sbox-panel="0"]');
        return {
            route: !!panel.querySelector('.theorybox-route'),
            damage: !!panel.querySelector('.combo-damage'),
            text: panel.textContent.replace(/\s+/g, ' ').trim(),
        };
    });

    expect(preface.route).toBe(false);
    expect(preface.damage).toBe(false);
    expect(preface.text).toContain('Notation notes.');
});

test('clicking a tab switches to that variant', async ({ page }) => {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));

    await boot(page);
    await render(page, [CARD]);
    await page.click('#render-host .sbox-tab:nth-child(3)');

    const shown = await page.evaluate(() =>
        [...document.querySelectorAll('#render-host .sbox-panel')]
            .filter(p => getComputedStyle(p).display !== 'none')
            .map(p => p.querySelector('.combo-damage')?.textContent));

    expect(errors).toEqual([]);
    expect(shown).toEqual(['112']);
});

test('the tab row is the Section Box machinery, not a second copy', async ({ page }) => {
    await boot(page);
    await render(page, [CARD]);

    // Stated as a structural claim because it is the point of the request -
    // "reuse the section box code". Both rows carry `.sbox-tabbed`, which is
    // what the one click listener and the one repaint restore key off.
    const shared = await page.evaluate(() => {
        const wrap = document.querySelector('#render-host .theorybox-sections');
        return {
            tabbed: wrap.classList.contains('sbox-tabbed'),
            usesSboxTabs: !!wrap.querySelector('.sbox-tabs > .sbox-tab'),
            usesSboxPanels: !!wrap.querySelector('.sbox-panel'),
        };
    });

    expect(shared).toEqual({ tabbed: true, usesSboxTabs: true, usesSboxPanels: true });

    // And the card markup is one function: a tabbed card and a plain card
    // produce the same structure.
    const src = fs.readFileSync(path.join(ROOT, 'js', 'pages', 'core', 'page_render.js'), 'utf8');
    expect(src, 'one card renderer, called by both paths')
        .toContain('function theoryboxCardHTML(');
});

test('the open tab survives the preview repaint', async ({ page }) => {
    await boot(page);
    await page.evaluate(() => {
        const host = document.createElement('div');
        host.id = 'preview-host';
        document.body.appendChild(host);
    });

    const repaint = (c) => page.evaluate((b) => {
        window.populateTextSection('preview-host', '', [b], '');
    }, c);

    await repaint(CARD);
    await page.click('#preview-host .sbox-tab:nth-child(2)');
    await repaint(CARD);

    const active = await page.evaluate(() =>
        document.querySelector('#preview-host .sbox-tab.is-active').textContent);

    expect(active, 'inherited from the Section Box, not rebuilt for this block').toBe('In Corner 6H');
});

test('a changed card section is marked in the diff both review screens share', async ({ page }) => {
    // VIEW DIFF and the review queue both diff through window.diffBlocks
    // (diff-markers.js). Without a tab's own fields a reviewer would see the tab
    // unchanged while its combo was rewritten.
    await boot(page);
    await page.addScriptTag({ url: '/js/utility/diff-markers.js' });
    const sec = await page.evaluate((card) => {
        const next = JSON.parse(JSON.stringify(card));
        next.sections[1].label = 'In Corner 5H';
        next.sections[1].sequence[1] = '214K';
        next.sections[1].content[0].content = 'corner explanation, reworded';
        const { addOpen, addClose, delOpen, delClose } = window.DIFF_MARKERS;
        const between = (v, open, close) => (String(v).split(open)[1] || '').split(close)[0];
        const s = window.diffBlocks([card], [next])[0].sections[1];
        return {
            label: [between(s.label, delOpen, delClose), between(s.label, addOpen, addClose)],
            step: [between(s.sequence[1], delOpen, delClose), between(s.sequence[1], addOpen, addClose)],
            writeUp: between(s.content[0].content, addOpen, addClose),
            untouched: s.sequence[0],
        };
    }, CARD);

    expect(sec.label, 'the tab label').toEqual(['6H', '5H']);
    expect(sec.step, 'the route').toEqual(['236H', '214K']);
    expect(sec.writeUp, 'the write-up').toContain('reworded');
    expect(sec.untouched, 'an unchanged step stays plain').toBe('CH 6H');
});

test('nothing an author types into a tab is parsed as markup', async ({ page }) => {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));

    await boot(page);
    await render(page, [{
        type: 'theorybox', multiSections: true,
        sections: [{ label: '<img src=x onerror="window.__PWN=1">', title: 'ok', content: [] }],
    }]);
    await page.waitForTimeout(300);

    const out = await page.evaluate(() => ({
        fired: !!window.__PWN,
        injected: document.querySelectorAll('#render-host img').length,
        label: document.querySelector('#render-host .sbox-tab').textContent,
    }));

    expect(errors).toEqual([]);
    expect(out.fired).toBe(false);
    expect(out.injected).toBe(0);
    expect(out.label, 'it survives ESCAPED rather than being dropped').toContain('<img');
});

// --- THE EDITOR SIDE ---

test('turning the switch on seeds the first section from the card', async ({ page }) => {
    await editor(page, [{
        type: 'theorybox', title: 'Corner BnB', damage: '38', sequence: ['M1', '2H'],
        content: [{ type: 'paragraph', content: 'existing write-up' }],
    }]);

    await page.check('[data-field="multiSections"]');

    // An author who has already written a combo must not find it stranded
    // behind a switch.
    const seeded = await page.evaluate(() => {
        const b = window.getActiveBlocks()[0];
        return {
            on: b.multiSections,
            count: b.sections.length,
            title: b.sections[0].title,
            damage: b.sections[0].damage,
            sequence: b.sections[0].sequence,
            content: b.sections[0].content.map(x => x.content),
        };
    });

    expect(seeded.on).toBe(true);
    expect(seeded.count).toBe(1);
    expect(seeded.title).toBe('Corner BnB');
    expect(seeded.damage).toBe('38');
    expect(seeded.sequence).toEqual(['M1', '2H']);
    expect(seeded.content).toEqual(['existing write-up']);
});

test("the card's fields edit the section on screen, not the card", async ({ page }) => {
    await editor(page, [JSON.parse(JSON.stringify(CARD))]);

    // Switch to the second tab in the editor strip, then type a damage value.
    await page.click('[data-cardsec="1"]');
    await page.fill('[data-field="damage"]', '999');

    const out = await page.evaluate(() => {
        const b = window.getActiveBlocks()[0];
        return {
            section1: b.sections[1].damage,
            section2: b.sections[2].damage,
            card: b.damage,
        };
    });

    expect(out.section1, 'the one on screen took it').toBe('999');
    expect(out.section2, 'and no other section did').toBe('112');
    expect(out.card || '', 'and not the card, which has no fields of its own now').toBe('');
});

test('sections add and remove, and the write-up descends into the right one', async ({ page }) => {
    await editor(page, [JSON.parse(JSON.stringify(CARD))]);

    await expect(page.locator('[data-cardsec]')).toHaveCount(3);
    await page.click('[data-cardsec-add]');
    await expect(page.locator('[data-cardsec]')).toHaveCount(4);

    // Back to the corner variant and into its write-up.
    await page.click('[data-cardsec="1"]');
    await page.click('[data-cardsec-edit]');

    const inside = await page.evaluate(() => ({
        blocks: window.getActiveBlocks().map(b => b.content),
        banner: document.querySelector('.accordion-back-title')?.textContent.trim(),
    }));

    expect(inside.blocks, 'the corner section, not the card and not another tab')
        .toEqual(['corner explanation']);
    expect(inside.banner).toContain('In Corner 6H');
});

// --- THE OTHER EDITOR: a card inside a Combos/Techs group ---
//
// A Combo Card has TWO editor surfaces, and the first pass added the switch to
// only one of them - the owner found it present on the block and missing on a
// card in the Combos tab. The author-credit field went the same way once
// before; the comment beside that field in editor-tabs.js records it. So the
// first test here is derived from the source rather than rendered, because
// "one of the two surfaces was forgotten" is not a thing a rendering test of
// either surface can notice.
test('both Combo Card editors offer the switch, and share one set of rules', () => {
    const block = fs.readFileSync(path.join(ROOT, 'js', 'editor', 'blocks', 'editor-blocks.js'), 'utf8');
    const tabs = fs.readFileSync(path.join(ROOT, 'js', 'editor', 'tabs', 'editor-tabs.js'), 'utf8');

    expect(block, 'the theorybox block form').toMatch(/data-field="multiSections"/);
    expect(tabs, 'the Combos/Techs card form').toMatch(/data-card-multi/);

    // And the card form reaches the BLOCK form's helpers rather than carrying
    // its own copy of when to seed, which section is open and where a field
    // writes - three rules that would drift independently.
    expect(tabs).toMatch(/window\.editorCardSectionIndex\(card\)/);
    expect(tabs).toMatch(/window\.seedCardSections/);
    expect(tabs).toMatch(/window\.editorCardFieldTarget\(card\)/);
});

test('the switch works on a card inside a Combos group', async ({ page }) => {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));

    await page.setViewportSize({ width: 1400, height: 950 });
    await page.goto('/edit.html?char=boomcat&type=character&tab=combos', { waitUntil: 'networkidle' });
    await page.waitForTimeout(1200);

    // A card lives inside a group, and the card editor only exists once one is
    // open - the same route theorybox.spec.js takes.
    await page.locator('[onclick*="addDocumentGroup"]').click();
    await page.waitForTimeout(400);
    await page.locator('#combo-card-add').click();
    await page.waitForTimeout(400);

    // The oversight itself: the switch has to be here at all.
    await expect(page.locator('[data-card-multi]')).toHaveCount(1);

    await page.fill('[data-card-field="damage"]', '38');
    await page.check('[data-card-multi]');
    await page.waitForTimeout(400);

    // Seeded from the card, so what was typed before the switch survives it.
    await expect(page.locator('[data-cardsec]')).toHaveCount(1);
    expect(await page.inputValue('[data-card-field="damage"]')).toBe('38');

    await page.click('[data-cardsec-add]');
    await page.waitForTimeout(400);
    await expect(page.locator('[data-cardsec]')).toHaveCount(2);

    // The fields now edit the NEW section, which is empty.
    expect(await page.inputValue('[data-card-field="damage"]')).toBe('');
    await page.fill('[data-card-field="damage"]', '112');

    await page.click('[data-cardsec="0"]');
    await page.waitForTimeout(400);
    expect(await page.inputValue('[data-card-field="damage"]'), 'its own value, not the other tab\'s').toBe('38');

    expect(errors).toEqual([]);
});

test("a section's write-up is flushed before switching away from it", async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 950 });
    await page.goto('/edit.html?char=boomcat&type=character&tab=combos', { waitUntil: 'networkidle' });
    await page.waitForTimeout(1200);
    await page.locator('[onclick*="addDocumentGroup"]').click();
    await page.waitForTimeout(400);
    await page.locator('#combo-card-add').click();
    await page.waitForTimeout(400);

    await page.check('[data-card-multi]');
    await page.waitForTimeout(400);
    await page.click('[data-cardsec-add]');
    await page.waitForTimeout(400);

    // Write into the second section's write-up, then leave and come back. The
    // builder holds the blocks in a buffer, so without a flush on the way out
    // this is simply lost - which is the most expensive way for this to be
    // wrong, because the author has no reason to suspect it.
    await page.evaluate(() => {
        window.getActiveBlocks().push({ type: 'paragraph', content: 'second section notes' });
        window.renderBlockList();
    });

    await page.click('[data-cardsec="0"]');
    await page.waitForTimeout(400);
    const inFirst = await page.evaluate(() => window.getActiveBlocks().map(b => b.content));

    await page.click('[data-cardsec="1"]');
    await page.waitForTimeout(400);
    const backInSecond = await page.evaluate(() => window.getActiveBlocks().map(b => b.content));

    expect(inFirst, 'the first section has its own, empty write-up').toEqual([]);
    expect(backInSecond, 'and the second still has what was typed into it').toEqual(['second section notes']);
});

// --- v0.20 BUG 1: the card's name in the list of cards ---
//
// Owner: "Combo Card in the Combos tab when they have multiple sections turned
// on, their name renders as 'New Combo' in the editor."
//
// Reproduced before it was fixed, and the reproduction is the whole point: the
// list read `card.title` directly, which is DEAD DATA once the switch is on.
// page_render.js renders a tab per section and each section carries its own
// heading, so the card's own title reaches no reader. A card switched on before
// it was named therefore kept the template default, "New Combo", in the list
// while the name field beside it showed what the author had actually typed.
//
// Both surfaces now resolve through window.comboCardLabel, so the keystroke
// update and the next full render cannot disagree.
test('a card named after the switch is on is named in the list too', async ({ page }) => {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));

    await page.setViewportSize({ width: 1400, height: 950 });
    await page.goto('/edit.html?char=boomcat&type=character&tab=combos', { waitUntil: 'networkidle' });
    await page.waitForTimeout(1200);
    await page.locator('[onclick*="addDocumentGroup"]').click();
    await page.waitForTimeout(400);
    await page.locator('#combo-card-add').click();
    await page.waitForTimeout(400);

    // The owner's order: the switch goes on BEFORE the card is named, which is
    // what strands the template default in `card.title`.
    await page.check('[data-card-multi]');
    await page.waitForTimeout(400);
    await page.fill('[data-card-field="title"]', 'Corner BnB');
    await page.waitForTimeout(300);

    // Live, on the keystroke.
    expect(await page.locator('[data-card="0"]').textContent()).toContain('Corner BnB');

    // And after the row is rebuilt from scratch, which is the path that was
    // wrong. Adding a second card is what rebuilds it.
    await page.locator('#combo-card-add').click();
    await page.waitForTimeout(500);

    const labels = await page.locator('[data-card]').allTextContents();
    expect(labels[0], 'the card the author named').toContain('Corner BnB');
    expect(labels[0]).not.toContain('New Combo');

    expect(errors).toEqual([]);
});

test('the tab label names the card, but only the first tab does', async ({ page }) => {
    // comboCardLabel reads the FIRST section, not the active one: a reader
    // lands on tab 0, and using the open tab would rename the card in the list
    // every time the author clicked a different one.
    // The EDITOR page: comboCardLabel lives in editor-blocks.js, which a
    // reader page never loads.
    await page.goto(EDITOR, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof window.comboCardLabel === 'function', { timeout: 45000 });

    const labels = await page.evaluate(() => {
        const card = {
            type: 'theorybox', title: 'New Combo', multiSections: true,
            sections: [
                { label: 'In Corner 6H', title: 'Optimized Corner Starter' },
                { label: 'Midscreen 5H', title: 'Midscreen Oki' },
            ],
        };
        const plain = { type: 'theorybox', title: 'Plain Card' };
        const routeOnly = { type: 'theorybox', title: '', sequence: ['M1', '2'] };
        return {
            multi: window.comboCardLabel(card, 0),
            plain: window.comboCardLabel(plain, 0),
            routeOnly: window.comboCardLabel(routeOnly, 3),
            empty: window.comboCardLabel({ type: 'theorybox' }, 4),
        };
    });

    expect(labels.multi, 'the first section heading, not the stranded card title').toBe('Optimized Corner Starter');
    expect(labels.plain, 'switch off: the card is still its own title').toBe('Plain Card');
    expect(labels.routeOnly, 'falls back to the route').toBe('M1 > 2');
    expect(labels.empty, 'and then to its position').toBe('Card 5');
});

test('renaming a card renames its first tab, because the label is not pre-filled', async ({ page }) => {
    // The half of v0.20 bug 1 that the list test does NOT cover, found by the
    // falsification passing: restoring the old `label: card.title` seed left
    // every list assertion green, because comboCardLabel reads the title first.
    // The stale label is only visible on the READER's tab row.
    await page.goto(EDITOR, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof window.seedCardSections === 'function', { timeout: 45000 });

    const out = await page.evaluate(() => {
        // An unnamed card, exactly as the block registry creates one.
        const card = { type: 'theorybox', title: 'New Combo', multiSections: false, sections: [] };
        window.seedCardSections(card, true);
        card.multiSections = true;

        // The author names it afterwards, which writes to the section.
        const seeded = card.sections[0];
        seeded.title = 'Corner BnB';

        return {
            seededLabel: seeded.label,
            html: window.generateHTMLForBlocks([card], 'combos'),
        };
    });

    expect(out.seededLabel, 'the tab label is an override, not a copy').toBe('');
    expect(out.html).toContain('Corner BnB');
    expect(out.html, 'the template default never reaches a reader').not.toContain('New Combo');
});

// --- v0.20 BUG 2: the preview snapping back to the first tab ---
//
// Owner, with a screen recording: "Editting multiple section in a section box
// reset you back to the first section every single time (Also happens in Combo
// Card)." The recording is the Combos tab. The form is editing the second
// section, the author types one line into Route, and the preview beside it
// jumps from "Stealing Evasive" to "Bread and Butter".
//
// v0.19 fixed exactly this, in populateTextSection, and that is the whole
// lesson: renderDocumentTab is a SECOND repaint path and never got it. The
// capture and restore is now one pair of functions called from both, so a third
// path cannot quietly go without.
test('the preview keeps the open tab while the form is typed into', async ({ page }) => {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));

    await page.setViewportSize({ width: 1500, height: 1000 });
    await page.goto('/edit.html?char=boomcat&type=character&tab=combos', { waitUntil: 'networkidle' });
    await page.waitForTimeout(1200);
    await page.locator('[onclick*="addDocumentGroup"]').click();
    await page.waitForTimeout(400);
    await page.locator('#combo-card-add').click();
    await page.waitForTimeout(400);

    await page.check('[data-card-multi]');
    await page.waitForTimeout(400);
    await page.fill('[data-card-field="title"]', 'First Variant');
    await page.click('[data-cardsec-add]');
    await page.waitForTimeout(400);
    await page.fill('[data-card-field="title"]', 'Second Variant');
    // Blur and let the preview settle BEFORE the reader-side click. Clicking a
    // tab straight from a focused field repaints on the blur, under the click.
    await page.locator('[data-card-field="title"]').blur();
    await page.waitForTimeout(700);

    const preview = page.locator('#tab-combos');
    const tabs = preview.locator('.theorybox-sections .sbox-tab');
    await expect(tabs).toHaveCount(2);

    // The reader-side click, in the preview, on the second tab.
    await tabs.nth(1).click();
    await page.waitForTimeout(300);
    await expect(tabs.nth(1)).toHaveClass(/is-active/);

    // Now type, which repaints the preview.
    await page.fill('[data-card-field="damage"]', '246');
    await page.waitForTimeout(600);

    await expect(tabs.nth(1), 'the tab the author was looking at').toHaveClass(/is-active/);
    await expect(tabs.nth(0)).not.toHaveClass(/is-active/);

    // And again on a second keystroke, since the repaint runs per character.
    await page.fill('[data-card-field="oneliner"]', 'corner route');
    await page.waitForTimeout(600);
    await expect(tabs.nth(1)).toHaveClass(/is-active/);

    expect(errors).toEqual([]);
});
