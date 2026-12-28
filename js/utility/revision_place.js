/**
 * Where a submission's change is: the keys both sides of a change derive (a state's
 * delta, a system page's tabs and sections) and the words a reader sees for the
 * place (revisionPlace). The pages that apply a change load it before
 * submission_delta.js; Recent Changes and My Submissions load it alone. What each part
 * of a change is called, and what it says, is change_words.js, loaded on use.
 * @since v0.4, as part of site_utils.js
 * @touches pending_revisions and approved_revisions (target_scope, target_key,
 *   delta_payload); getCharacterTabLabels, the keyed sections and
 *   FIXED_BLOCK_SECTIONS (character_tabs.js)
 * @watch a system page's keys are made from its titles on both sides of a change,
 *   never stored: a change to slugifySystemKey makes every pending system edit
 *   miss its section.
 * @see docs/page-data.md
 */

/**
 * Splits a delta aimed at one state into { modeId, scope, key }, modeId null for an
 * ordinary delta. Everything that reads a revision's scope splits it here, the same
 * way.
 */
window.unwrapModeDelta = function(scope, key) {
    if (scope !== 'mode' || typeof key !== 'string') return { modeId: null, scope, key };

    const parts = key.split('::');
    const modeId = parts.shift();
    const innerScope = parts.shift() || '';
    return { modeId, scope: innerScope, key: parts.join('::') || 'full' };
};

/**
 * Whether a submission is a whole page sent in one piece, with no parts.
 * @since v1.5
 */
window.isWholePageSubmission = function (rev) {
    return !rev.is_delta || rev.target_scope === 'system_data';
};

/**
 * A submission's changes, [{ scope, key, payload }], one a part: a batch's list, or the one
 * change it is. None for a whole page sent in one piece.
 * @since v1.4
 */
window.submissionEdits = function (rev) {
    if (!rev || window.isWholePageSubmission(rev)) return [];
    if (rev.target_scope !== 'multi') return [{ scope: rev.target_scope, key: rev.target_key, payload: rev.delta_payload }];
    return (Array.isArray(rev.delta_payload) ? rev.delta_payload : []).filter(e => e && typeof e === 'object');
};

/**
 * A system page's tab or section key, derived from its title. Nothing in a system
 * page has a stored id (tabId is re-slugged on every rename), so both sides of a
 * delta derive the same key; a rename reads as a delete plus an add. Position is
 * never part of a key, so a reorder does not look like every section changing.
 */
window.slugifySystemKey = function(text) {
    return String(text == null ? '' : text)
        .trim().toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'untitled';
};

window.indexSystemTabs = function(descData) {
    const tabs = (descData && Array.isArray(descData.tabs)) ? descData.tabs : [];
    const seen = Object.create(null);
    return tabs.map((tab, tabIdx) => {
        const base = window.slugifySystemKey((tab && (tab.tabId || tab.tabLabel)) || '');
        seen[base] = (seen[base] || 0) + 1;
        const tabKey = seen[base] === 1 ? base : `${base}-${seen[base]}`;
        return { tabKey, tabIdx, tab };
    });
};

window.indexSystemSections = function(descData) {
    const out = [];
    window.indexSystemTabs(descData).forEach(({ tabKey, tabIdx, tab }) => {
        const sections = (tab && Array.isArray(tab.sections)) ? tab.sections : [];
        const seen = Object.create(null);
        sections.forEach((section, secIdx) => {
            const base = window.slugifySystemKey((section && section.sectionTitle) || '');
            seen[base] = (seen[base] || 0) + 1;
            const secKey = seen[base] === 1 ? base : `${base}-${seen[base]}`;
            out.push({ tabKey, secKey, key: `${tabKey}::${secKey}`, tabIdx, secIdx, tab, section });
        });
    });
    return out;
};

window.splitSystemKey = function(key) {
    const parts = String(key == null ? '' : key).split('::');
    return { tabKey: parts[0] || '', secKey: parts.slice(1).join('::') || '' };
};

window.findSystemTab = function(descData, tabKey) {
    const hit = window.indexSystemTabs(descData).find(t => t.tabKey === tabKey);
    return hit ? hit.tab : null;
};

/** A system page key as a name: made from one, it still reads as one without its page. */
window.systemKeyInWords = function (key) {
    const words = String(key || '').replace(/-+/g, ' ').trim();
    return words.charAt(0).toUpperCase() + words.slice(1);
};

/** A system tab's name, from the page's data when that has it, else from its key. */
window.systemTabName = function (desc, tabKey) {
    const tab = window.findSystemTab(desc, tabKey);
    return (tab && (tab.tabLabel || tab.tabId)) || window.systemKeyInWords(tabKey);
};

// Scopes with no tab of their own, in a reader's words.
const PAGE_PLACES = {
    system_data: 'the whole page', system_tab_order: 'the tab order', modes: 'the states',
    move: 'a move', order: 'the order', intro: 'the intro', gallery_intro: 'the intro', notes: 'the notes', tool_config: 'the tool',
    tierlist_tiers: 'the tiers', tierlist_changelog: 'the changelog',
    clipInputs: 'a video\'s inputs', ...window.PAGE_FIELDS,
};

/**
 * The character tab a change is on, from its scope and key with any state unwrapped. null
 * for a scope with no tab: what belongs to the whole page, a clip's inputs (the tabs that
 * show the clip, tabsShowingClip), a system page's parts.
 * @since v1.4
 */
window.scopeTab = function (scope, key) {
    const [first, second] = String(key || '').split(scope === 'order' ? '.' : '::');
    if (scope === 'move') return first || null;
    if (scope === 'order' && first === 'frame') return second || null;
    if (['profile', 'playstyle', 'overview', 'strategy', 'extra'].includes(scope) || (scope === 'order' && second === 'extras')) return 'overview';
    const section = scope === 'order' ? window.getKeyedSectionByField(second)
        : window.getKeyedSectionByScope(scope) || (window.FIXED_BLOCK_SECTIONS || []).find(f => f.scope === scope);
    return section ? section.tab : null;
};

/** A clip's file name, for saying which one: contributor text, so escape it. */
window.clipFileName = function (url) {
    const name = String(url || '').trim().replace(/[?#].*$/, '').split('/').pop();
    try { return decodeURIComponent(name); } catch (e) { return name; }
};

/** The list an 'order' change names by its path, as the page calls it: "frame.skills" is "Skills". */
window.orderListName = function (key) {
    const [root, field] = String(key || '').split('.');
    if (root === 'frame') return window.getCharacterTabLabels()[field] || field;
    if (field === 'extras') return 'Custom Tabs';
    const section = window.getKeyedSectionByField(field);
    return section ? section.label : String(field || key || '');
};

/**
 * Where an approved edit was, in the tab strip's words: "Skills", "Skills and
 * Innate", "5 places", "the whole page". History's card, Recent Changes and the
 * editor's past versions all say it here.
 * @since v1.3
 * @touches getCharacterTabLabels (character_tabs.js); desc, a system page's data for its tab
 *   names (the editor's page when left out)
 * @watch a multi-edit names its places only when the revision carries
 *   delta_payload: the editor's list does not fetch it, and says "several places".
 *   A gallery item is named by its title, which is contributor text: escape it.
 *   A system tab is named from the page's data when it has it (desc, or the
 *   editor's page), else from its key.
 */
window.revisionPlace = function(rev, desc) {
    if (!rev.is_delta) return 'the whole page';
    const labels = window.getCharacterTabLabels();
    // Up to three places by name, in the tab strip's order; past that, how many.
    if (rev.target_scope === 'multi') {
        const edits = Array.isArray(rev.delta_payload) ? rev.delta_payload : [];
        if (!edits.length) return 'several places';
        const strip = Object.values(labels);
        const rank = place => (strip.includes(place) ? strip.indexOf(place) : strip.length);
        const places = [...new Set(edits.map(e =>
            window.revisionPlace({ is_delta: true, target_scope: e.scope, target_key: e.key }, desc)))]
            .sort((a, b) => rank(a) - rank(b));
        if (places.length > 3) return `${places.length} places`;
        return places.length === 1 ? places[0] : `${places.slice(0, -1).join(', ')} and ${places[places.length - 1]}`;
    }
    const { scope, key } = window.unwrapModeDelta(rev.target_scope, rev.target_key);
    const tab = window.scopeTab(scope, key);
    if (tab && labels[tab]) return labels[tab];
    if (scope === 'system_section' || scope === 'system_tab') {
        const tabKey = scope === 'system_section' ? window.splitSystemKey(key).tabKey : key;
        return window.systemTabName(desc || window.currentEditorDescData || {}, tabKey) || 'a tab';
    }
    if (scope === 'gallery_item' && key) return String(key);
    return PAGE_PLACES[scope] || String(scope);
};
