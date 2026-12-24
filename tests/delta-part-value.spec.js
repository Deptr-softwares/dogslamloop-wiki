// What changed since an edit began, part by part (lost edits). Approval and Submit read the
// part an edit writes in two versions of the page, through deltaPartValue, and call it a
// clash only when that part moved between them (editsChangedMeanwhile). The reading must
// match where applyDeltaToData writes, scope by scope: a scope read in the wrong place
// either clashes with every edit or misses the one clash that loses somebody's work. Each
// case below gives an edit, another change to the same part, and a change somewhere else.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const CLIP = 'https://cdn.example/clips/boomcat/m1.mp4';
const para = (text) => ({ type: 'paragraph', content: text });

const CHARACTER = {
    desc: {
        profile: { stats: [{ label: 'HP', value: '100' }] },
        overview: [para('Overview.')],
        extras: [{ title: 'Lore', blocks: [para('Old lore.')] }],
        matchups: [{ opponent: 'A', tier: 'even', content: [] }, { opponent: 'B', tier: 'even', content: [] }],
        comboIntro: [para('Read first.')],
        moveStrategies: { m1: [para('Jab first.')] },
        pageBadges: { quality: 'good' },
        clipInputs: { [CLIP]: [{ frame: 1, input: 'M1' }] },
        modeData: { awk: { overview: [para('Awakened.')] } },
    },
    frame: {
        m1s: [{ id: 'm1', name: 'M1', startup: 8 }, { id: 'm2', name: 'M2', startup: 9 }, { id: 'm3', name: 'M3', startup: 10 }],
        modes: [{ id: 'base', label: 'Base' }, { id: 'awk', label: 'Awakened' }],
        modeData: { awk: { m1s: [{ id: 'a1', name: 'Awakened M1', startup: 6 }] } },
    },
};
const SYSTEM = {
    desc: {
        tabs: [
            { tabId: 'basics', tabLabel: 'Basics', sections: [{ sectionTitle: 'One', blocks: [para('1')] }, { sectionTitle: 'Two', blocks: [para('2')] }, { sectionTitle: 'Four', blocks: [para('4')] }] },
            { tabId: 'more', tabLabel: 'More', sections: [{ sectionTitle: 'Three', blocks: [para('3')] }] },
            { tabId: 'last', tabLabel: 'Last', sections: [] },
        ],
        intro: [para('Intro.')],
        notes: [para('Notes.')],
        tool: { url: 'https://tool.example' },
        items: [{ name: 'Cap', blocks: [] }, { name: 'Hat', blocks: [] }],
    },
    frame: {},
};
const TIERS = {
    desc: { tabs: [{ tabId: 'overall', tabLabel: 'Overall', tiers: [{ name: 'S', characters: ['a'] }], changelog: [para('v1')] }] },
    frame: {},
};

const d = (scope, key, payload) => ({ scope, key, payload });
const card = (id, startup) => ({ id, name: id.toUpperCase(), startup });

// [name, page, the edit, another change to its part, a change elsewhere]
const CASES = [
    ['profile', CHARACTER, d('profile', 'full', { stats: [{ label: 'HP', value: '120' }] }), d('profile', 'full', { stats: [] }), d('overview', 'full', [para('Other.')])],
    ['a fixed Block section', CHARACTER, d('comboIntro', 'full', [para('New.')]), d('comboIntro', 'full', []), d('overview', 'full', [para('Other.')])],
    ['a custom tab', CHARACTER, d('extra', 'Lore', { title: 'Lore', blocks: [para('New lore.')] }), d('extra', 'Lore', null), d('extra', 'Tips', { title: 'Tips', blocks: [] })],
    ['a keyed entry', CHARACTER, d('matchup', 'B', { opponent: 'B', tier: 'adv', content: [] }), d('matchup', 'B', { opponent: 'B', tier: 'dis', content: [] }), d('matchup', 'A', { opponent: 'A', tier: 'adv', content: [] })],
    ['a Skill Card\'s strategies', CHARACTER, d('move', 'm1s::m1', { desc_data: [para('Mash.')] }), d('move', 'm1s::m1', { desc_data: [para('Wait.')] }), d('move', 'm1s::m1', { frame_data: card('m1', 7) })],
    ['a Skill Card\'s card', CHARACTER, d('move', 'm1s::m1', { frame_data: card('m1', 7) }), d('move', 'm1s::m1', { frame_data: card('m1', 6) }), d('move', 'm1s::m1', { desc_data: [para('Mash.')] })],
    ['a Skill Card taken out', CHARACTER, d('move', 'm1s::m2', null), d('move', 'm1s::m2', { desc_data: [para('New.')] }), d('move', 'm1s::m1', { frame_data: card('m1', 7) })],
    ['an order', CHARACTER, d('order', 'frame.m1s', ['m3', 'm1', 'm2']), d('order', 'frame.m1s', ['m2', 'm1', 'm3']), d('move', 'm1s::m4', { frame_data: card('m4', 12), desc_data: [] })],
    ['a state\'s part', CHARACTER, d('mode', 'awk::overview::full', [para('Woke.')]), d('mode', 'awk::overview::full', [para('Slept.')]), d('overview', 'full', [para('Base only.')])],
    ['a state\'s Skill Card', CHARACTER, d('mode', 'awk::move::m1s::a1', { frame_data: card('a1', 5) }), d('mode', 'awk::move::m1s::a1', { frame_data: card('a1', 4) }), d('move', 'm1s::m1', { frame_data: card('m1', 4) })],
    ['the list of states', CHARACTER, d('modes', 'full', [{ id: 'base', label: 'Base' }]), d('modes', 'full', [{ id: 'base', label: 'Base' }, { id: 'awk', label: 'Woke' }]), d('overview', 'full', [para('Other.')])],
    ['a page field', CHARACTER, d('pageBadges', 'full', { quality: 'great' }), d('pageBadges', 'full', { quality: 'poor' }), d('pageInfo', 'full', { writtenFor: 'v1.82' })],
    ['a clip\'s inputs', CHARACTER, d('clipInputs', CLIP, [{ frame: 2, input: 'M1' }]), d('clipInputs', CLIP, [{ frame: 3, input: 'M1' }]), d('clipInputs', 'https://cdn.example/clips/boomcat/m2.mp4', [{ frame: 1, input: 'M2' }])],
    ['a system section', SYSTEM, d('system_section', 'basics::two', { sectionTitle: 'Two', blocks: [para('New 2')] }), d('system_section', 'basics::two', null), d('system_section', 'basics::one', { sectionTitle: 'One', blocks: [para('New 1')] })],
    ['a system tab\'s settings', SYSTEM, d('system_tab', 'basics', { tabId: 'basics', tabLabel: 'The Basics' }), d('system_tab', 'basics', { tabId: 'basics', tabLabel: 'Basic Stuff' }), d('system_section', 'basics::one', { sectionTitle: 'One', blocks: [] })],
    ['a system tab\'s section order', SYSTEM, d('system_tab', 'basics', { tabId: 'basics', tabLabel: 'Basics', order: ['two', 'one', 'four'] }), d('system_tab', 'basics', { tabId: 'basics', tabLabel: 'Basics', order: ['four', 'one', 'two'] }), d('system_section', 'more::three', null)],
    ['the order of the tabs', SYSTEM, d('system_tab_order', 'full', ['more', 'basics', 'last']), d('system_tab_order', 'full', ['last', 'basics', 'more']), d('system_tab', 'new', { tabId: 'new', tabLabel: 'New', sections: [] })],
    ['a gallery item', SYSTEM, d('gallery_item', 'Cap', { name: 'Cap', blocks: [para('Red.')] }), d('gallery_item', 'Cap', null), d('gallery_item', 'Hat', { name: 'Hat', blocks: [para('Blue.')] })],
    ['an introduction', SYSTEM, d('intro', 'full', [para('New intro.')]), d('intro', 'full', []), d('notes', 'full', [para('New notes.')])],
    ['the notes', SYSTEM, d('notes', 'full', [para('New notes.')]), d('notes', 'full', []), d('intro', 'full', [para('New intro.')])],
    ['a tool\'s setup', SYSTEM, d('tool_config', 'full', { url: 'https://new.example' }), d('tool_config', 'full', { url: 'https://other.example' }), d('intro', 'full', [para('New intro.')])],
    ['a tier list\'s tiers', TIERS, d('tierlist_tiers', 'overall', [{ name: 'S', characters: ['b'] }]), d('tierlist_tiers', 'overall', []), d('tierlist_changelog', 'overall', [para('v2')])],
    ['a tier list\'s changelog', TIERS, d('tierlist_changelog', 'overall', [para('v2')]), d('tierlist_changelog', 'overall', [para('v3')]), d('tierlist_tiers', 'overall', [])],
    ['the whole page', SYSTEM, d('system_data', 'full', { tabs: [] }), d('notes', 'full', [para('Moved on.')]), null],
];

test('every scope applyDeltaToData writes is read back by deltaPartValue, and has a case here', () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'js', 'utility', 'submission_delta.js'), 'utf8');
    const body = (name) => {
        const start = source.indexOf(`window.${name} = function`);
        expect(start, name).toBeGreaterThan(-1);
        const next = source.indexOf('\nwindow.', start + 1);
        return source.slice(start, next === -1 ? undefined : next);
    };
    const literals = (text) => [...new Set([...text.matchAll(/scope === '(\w+)'/g)].map(m => m[1]))];
    // A batch is applied part by part, and a state's change is read through unwrapModeDelta.
    const written = literals(body('applyDeltaToData')).filter(scope => !['multi', 'mode'].includes(scope));
    expect(written.length, 'the pattern still finds the scopes').toBeGreaterThan(10);
    expect(written.filter(scope => !literals(body('deltaPartValue')).includes(scope)), 'read nowhere').toEqual([]);
    const cased = new Set(CASES.map(([, , edit]) => innerScope(edit)));
    expect(written.filter(scope => !cased.has(scope) && scope !== 'gallery_intro'), 'with no case below').toEqual([]);
});
// Only for naming a case's scope: the state wrapping, as revision_place.js splits it.
function innerScope({ scope, key }) {
    return scope === 'mode' ? String(key).split('::')[1] : scope;
}

test('each part is read where it is written: an edit clashes only with another change to its own part', async ({ page }) => {
    await page.goto('/overseer.html', { waitUntil: 'networkidle' });
    const results = await page.evaluate((cases) => {
        const apply = (page, edit) => {
            const { newDesc, newFrame } = window.applyDeltaToData(page.desc, page.frame, edit.scope, edit.key, edit.payload);
            return { desc: newDesc, frame: newFrame };
        };
        const clashes = (edit, base, live) => window.editsChangedMeanwhile([edit], base, live).length === 1;
        return cases.map(([name, base, edit, same, other]) => ({
            name,
            moves: window.editorDataDiffers(window.deltaPartValue(apply(base, edit), edit), window.deltaPartValue(base, edit)),
            nothingSince: clashes(edit, base, base),
            sameSince: clashes(edit, base, apply(base, same)),
            otherSince: other ? clashes(edit, base, apply(base, other)) : false,
            alreadyLive: clashes(edit, base, apply(base, edit)),
        }));
    }, CASES);
    for (const r of results) {
        expect(r, r.name).toEqual({ name: r.name, moves: true, nothingSince: false, sameSince: true, otherSince: false, alreadyLive: false });
    }
});

test('a Skill Card\'s two halves are two parts: a new card and new strategies by two people never clash', async ({ page }) => {
    await page.goto('/overseer.html', { waitUntil: 'networkidle' });
    const read = await page.evaluate((base) => {
        const strategies = { scope: 'move', key: 'm1s::m1', payload: { desc_data: [{ type: 'paragraph', content: 'Mash.' }] } };
        const both = { scope: 'move', key: 'm1s::m1', payload: { frame_data: { id: 'm1', startup: 7 }, desc_data: [] } };
        return {
            strategies: window.deltaPartValue(base, strategies),
            both: Object.keys(window.deltaPartValue(base, both)).sort(),
            gone: Object.keys(window.deltaPartValue(base, { scope: 'move', key: 'm1s::m1', payload: null })).sort(),
        };
    }, CHARACTER);
    expect(read.strategies).toEqual({ desc_data: [{ type: 'paragraph', content: 'Jab first.' }] });
    expect(read.both).toEqual(['desc_data', 'frame_data']);
    expect(read.gone, 'a card taken out takes both halves').toEqual(['desc_data', 'frame_data']);
});
