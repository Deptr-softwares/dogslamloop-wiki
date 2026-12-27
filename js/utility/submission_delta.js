/**
 * The delta engine: applies a submission's change (a scope, a key and a payload)
 * to a page's data. The editor, the Overseer and History load it, after
 * revision_place.js, whose keys it reads; reader pages do not.
 * @since v0.4, as part of site_utils.js
 * @touches page_data (desc_data, frame_data), pending_revisions (target_scope,
 *   target_key, delta_payload), isBaseMode (site_data.js), getKeyedSectionByScope
 *   (character_tabs.js), unwrapModeDelta and the system page keys (revision_place.js)
 * @watch applyDeltaToData is the last step of approving a ticket: a scope it does
 *   not know is a console error and changes nothing, so a new scope needs its
 *   branch here. A reorder never deletes, and a delta is applied to a snapshot, so
 *   entries it does not name stay put.
 * @see docs/page-data.md
 */

/**
 * The order a submission sends for one list, or null when approval leaves the list
 * in that order anyway: what is kept in its old order, then what is new, in the
 * order the editor sends it (an added entry goes to the end of its list). Entries
 * are named by identity, a move's id or a keyed entry's key. A list with an entry
 * that has none, or two sharing one, sends nothing: applying an order refuses those.
 * @param {Array} localIds the list in the editor, in order
 * @param {Array} cloudIds the list as the page was loaded, in order
 * @returns {string[]|null}
 * @since v1.3
 * @watch every editor that sends a list's entries one by one sends its order
 *   through this, and after the entries, so an order naming a new entry finds it
 */
window.listOrderToSend = function(localIds, cloudIds) {
    const usable = (ids) => ids.every(v => v !== null && v !== undefined && v !== '')
        && new Set(ids.map(String)).size === ids.length;
    if (!usable(localIds || []) || !usable(cloudIds || [])) return null;

    const local = (localIds || []).map(String);
    const cloud = (cloudIds || []).map(String);
    const withoutOrder = cloud.filter(id => local.includes(id))
        .concat(local.filter(id => !cloud.includes(id)));
    return JSON.stringify(local) === JSON.stringify(withoutOrder) ? null : local;
};

/**
 * The addresses of every clip some page data names, as their inputs are filed.
 * @since v1.4
 */
window.clipAddressesIn = function(...data) {
    const found = new Set();
    const walk = (value) => {
        // Text is never an address, and a page has thousands of lines of it.
        if (typeof value === 'string') {
            if (value.length < 1000 && /[./]/.test(value) && !value.includes('\n')) found.add(window.clipAddress(value));
        } else if (value && typeof value === 'object') {
            Object.keys(value).forEach(key => { if (key !== 'clipInputs') walk(value[key]); });
        }
    };
    data.forEach(walk);
    return found;
};

// What a character tab draws, out of a page's data narrowed to one state.
function tabParts(tab, desc, frame) {
    if (window.FRAME_MOVE_CATEGORIES.includes(tab)) {
        const moves = (frame || {})[tab] || [];
        return [moves, moves.map(m => ((desc || {}).moveStrategies || {})[m && m.id])];
    }
    if (tab === 'overview') return ['profile', 'overview', 'strategy', 'extras'].map(field => (desc || {})[field]);
    return window.getKeyedSections().concat(window.FIXED_BLOCK_SECTIONS || [])
        .filter(s => s.tab === tab).map(s => (desc || {})[s.field]);
}

/**
 * The character tabs that show a clip in one state, in any of the versions given. A clip's
 * inputs are the page's, so an edit to them names no tab of its own.
 * @since v1.4
 * @param {...Object} versions { desc, frame } of each, whole
 */
window.tabsShowingClip = function (address, modeId, ...versions) {
    const parts = versions.map(({ desc, frame }) => [window.resolveModeDesc(desc || {}, modeId), window.resolveModeFrame(frame || {}, modeId)]);
    return window.getCharacterTabIds({ includeInjected: true, editableOnly: true })
        .filter(tab => window.clipAddressesIn(...parts.flatMap(([desc, frame]) => tabParts(tab, desc, frame))).has(address));
};

/**
 * Each clip whose inputs differ between two versions of a page, [{ address, before,
 * after }], a side without any null. Submit, VIEW DIFF's change list and the Merge
 * Compiler all ask it, so they agree.
 * @since v1.4
 * @param {Object} page the edited page, { desc, frame }, whole, never one state
 * @param {Object} live the page it is compared with, the same way
 * @watch a clip the edit takes off the page takes its inputs with it: left behind, they
 *   would keep its file "used" in the Media Library (media_usage reads the page's text)
 */
window.clipInputChanges = function(page, live) {
    const own = (data) => (data.desc || {}).clipInputs || {};
    const [mine, theirs] = [own(page), own(live)];
    const addresses = [...new Set([...Object.keys(theirs), ...Object.keys(mine)])];
    if (!addresses.length) return [];
    const [here, there] = [page, live].map(data => window.clipAddressesIn(data.desc, data.frame));
    const list = (all, address) => (Array.isArray(all[address]) && all[address].length ? all[address] : null);
    return addresses.map((address) => {
        const removed = !here.has(address) && (there.has(address) || !theirs[address]);
        return { address, before: list(theirs, address), after: removed ? null : list(mine, address) };
    }).filter(({ before, after }) => JSON.stringify(before) !== JSON.stringify(after));
};

// The list an order delta names by its dotted path ("frame.skills", "desc.comboGroups"),
// with the object holding it, in one version of a page.
function orderedList(desc, frame, key) {
    const parts = String(key || '').split('.');
    let parent = parts.shift() === 'frame' ? frame : desc;
    const last = parts.pop();
    for (const part of parts) {
        if (parent === null || parent === undefined) { parent = null; break; }
        parent = parent[/^\d+$/.test(part) ? Number(part) : part];
    }
    return { parent, last, list: parent && last !== undefined ? parent[last] : null };
}

// An entry's identity in an order: a move's id or a keyed entry's key field, tried in turn.
function orderIdentity(entry) {
    if (!entry || typeof entry !== 'object') return null;
    for (const field of ['id', 'title', 'opponent', 'topic', 'starter', 'theory', 'name']) {
        if (entry[field] !== undefined && entry[field] !== null) return String(entry[field]);
    }
    return null;
}

/**
 * Applies one stored delta (scope, key, payload) to copies of desc_data and
 * frame_data: the review screens' preview, the merge on approval, and History's
 * replay all go through it.
 * @returns {{ newDesc, newFrame }}
 */
window.applyDeltaToData = function(baseDesc, baseFrame, scope, key, payload) {
    let newDesc = JSON.parse(JSON.stringify(baseDesc || {}));
    let newFrame = JSON.parse(JSON.stringify(baseFrame || {}));

    // A bundled submission: each part applied in turn.
    if (scope === 'multi' && Array.isArray(payload)) {
        payload.forEach(edit => {
            const res = window.applyDeltaToData(newDesc, newFrame, edit.scope, edit.key, edit.payload);
            newDesc = res.newDesc;
            newFrame = res.newFrame;
        });
        return { newDesc, newFrame };
    }

    // A delta aimed at one state: key `<modeId>::<innerScope>[::<innerKey>]`, the
    // payload what the inner scope carries. The mode is peeled off and the inner scope
    // applied to that mode's own data, so a new scope needs nothing here. A base-mode
    // delta is the plain scope, so every older ticket applies unchanged.
    if (scope === 'mode' && typeof key === 'string') {
        const firstSep = key.indexOf('::');
        if (firstSep === -1) return { newDesc, newFrame };

        const modeId = key.slice(0, firstSep);
        const rest = key.slice(firstSep + 2);
        const secondSep = rest.indexOf('::');
        const innerScope = secondSep === -1 ? rest : rest.slice(0, secondSep);
        const innerKey = secondSep === -1 ? 'full' : rest.slice(secondSep + 2);

        if (window.isBaseMode(modeId)) {
            return window.applyDeltaToData(newDesc, newFrame, innerScope, innerKey, payload);
        }

        if (!newDesc.modeData) newDesc.modeData = {};
        if (!newFrame.modeData) newFrame.modeData = {};

        const res = window.applyDeltaToData(
            newDesc.modeData[modeId] || {},
            newFrame.modeData[modeId] || {},
            innerScope, innerKey, payload
        );

        newDesc.modeData[modeId] = res.newDesc;
        newFrame.modeData[modeId] = res.newFrame;
        return { newDesc, newFrame };
    }

    // The toggle itself, apart from the content, so renaming a mode touches no Block.
    if (scope === 'modes') {
        newFrame.modes = payload;
        return { newDesc, newFrame };
    }

    // The whole desc_data at once: kept for tickets already queued. Approving two of
    // them for one page reverted the first, so new submissions use the scopes below.
    if (scope === 'system_data') {
        return { newDesc: JSON.parse(JSON.stringify(payload)), newFrame };
    }

    // One section of one tab (editor-system.js buildSystemDeltas).
    if (scope === 'system_section') {
        const { tabKey, secKey } = window.splitSystemKey(key);
        let tab = window.findSystemTab(newDesc, tabKey);
        if (!tab) {
            if (payload === null) return { newDesc, newFrame };
            // A section whose tab is not on the page brings the tab with it, named from its
            // key, since dropping the section would lose what was written. A system_tab
            // delta in the same batch gives the tab its own name.
            if (!Array.isArray(newDesc.tabs)) newDesc.tabs = [];
            tab = { tabId: tabKey, tabLabel: window.systemKeyInWords(tabKey), sections: [] };
            newDesc.tabs.push(tab);
        }
        if (!Array.isArray(tab.sections)) tab.sections = [];

        const idx = window.indexSystemSections(newDesc)
            .findIndex(e => e.tabKey === tabKey && e.secKey === secKey);

        if (payload === null) {
            if (idx > -1) {
                const target = window.indexSystemSections(newDesc)[idx];
                target.tab.sections.splice(target.secIdx, 1);
            }
        } else if (idx > -1) {
            const target = window.indexSystemSections(newDesc)[idx];
            target.tab.sections[target.secIdx] = payload;
        } else {
            // Appended: where it goes is the tab's business, and the tab sends its own order.
            tab.sections.push(payload);
        }
        return { newDesc, newFrame };
    }

    // A tab's own metadata and its sections' order, apart from the sections, so
    // renaming a tab touches no Block.
    if (scope === 'system_tab') {
        if (!Array.isArray(newDesc.tabs)) newDesc.tabs = [];
        const tabIdx = window.indexSystemTabs(newDesc).findIndex(t => t.tabKey === key);

        if (payload === null) {
            if (tabIdx > -1) newDesc.tabs.splice(tabIdx, 1);
            return { newDesc, newFrame };
        }
        if (tabIdx === -1) {
            newDesc.tabs.push(payload);
            return { newDesc, newFrame };
        }

        const tab = newDesc.tabs[tabIdx];
        const existing = tab.sections || [];
        Object.keys(payload).forEach(k => { if (k !== 'sections' && k !== 'order') tab[k] = payload[k]; });

        // The order is a list of section keys, never content, so a reorder cannot carry a
        // stale copy of somebody's prose.
        if (Array.isArray(payload.order)) {
            const byKey = new Map(window.indexSystemSections(newDesc)
                .filter(e => e.tabKey === key)
                .map(e => [e.secKey, e.section]));
            const reordered = payload.order.map(k => byKey.get(k)).filter(Boolean);
            existing.forEach(s => { if (!reordered.includes(s)) reordered.push(s); });
            tab.sections = reordered;
        }
        return { newDesc, newFrame };
    }

    // The order of the tabs themselves: page-level (key 'full'), and a list of tab keys,
    // never content, so moving a tab cannot overwrite an edit made to it meanwhile.
    if (scope === 'system_tab_order') {
        if (!Array.isArray(newDesc.tabs)) newDesc.tabs = [];
        if (!Array.isArray(payload)) {
            console.error('[Delta] system_tab_order payload is not a list of tab keys.');
            return { newDesc, newFrame };
        }

        // indexSystemTabs makes keys unique itself (`basics`, `basics-2`), so two tabs can
        // never share one here.
        const keys = window.indexSystemTabs(newDesc).map(t => t.tabKey);
        const wanted = payload.map(String).filter(k => keys.includes(k));
        const named = new Set(wanted);
        const queue = wanted.map(k => newDesc.tabs[keys.indexOf(k)]);

        // A tab the payload does not name keeps its index: added since the snapshot, it is
        // not this delta's business.
        newDesc.tabs = newDesc.tabs.map((tab, i) => (named.has(keys[i]) ? queue.shift() : tab));
        return { newDesc, newFrame };
    }

    // A tier list's tiers and changelog, per tab, not per tier: moving a character from
    // A to S changes two tiers, and per tier that would be a conflict.
    if (scope === 'tierlist_tiers' || scope === 'tierlist_changelog') {
        const field = scope === 'tierlist_tiers' ? 'tiers' : 'changelog';
        const tab = window.findSystemTab(newDesc, key);
        if (!tab) {
            console.error(`[Delta] ${scope} names tab "${key}", which this page no longer has.`);
            return { newDesc, newFrame };
        }
        tab[field] = payload;
        return { newDesc, newFrame };
    }

    // The order of a list. Every other scope replaces an entry in place, so nothing
    // else can say a sequence changed. `key` is the dotted path editor-reorder.js names
    // its lists by ("frame.skills", "desc.comboGroups"); `payload` is each entry's
    // identity in the new order.
    if (scope === 'order') {
        const { parent, last, list } = orderedList(newDesc, newFrame, key);
        if (!Array.isArray(list) || !Array.isArray(payload)) {
            console.error(`[Delta] order names "${key}", which is not a list on this page.`);
            return { newDesc, newFrame };
        }
        // When in doubt, change nothing: an entry with no identity, or two sharing one
        // (combo group titles can repeat), leaves the list as it was. A lost reorder is
        // visible and recoverable; a shuffled page is neither. editor-core.js declines to
        // send these too.
        const ids = list.map(orderIdentity);
        if (ids.some(id => id === null)) {
            console.warn(`[Delta] order "${key}" skipped: an entry has no identity to order by.`);
            return { newDesc, newFrame };
        }
        if (new Set(ids).size !== ids.length) {
            console.warn(`[Delta] order "${key}" skipped: two entries share an identity.`);
            return { newDesc, newFrame };
        }

        // An entry the payload does not name keeps its index: added since the snapshot, it
        // is not this delta's business.
        const wanted = payload.map(String).filter(id => ids.includes(id));
        const named = new Set(wanted);
        const queue = wanted.map(id => list[ids.indexOf(id)]);

        const ordered = list.map(entry => (named.has(orderIdentity(entry)) ? queue.shift() : entry));

        parent[last] = ordered;
        return { newDesc, newFrame };
    }

    // Whole-value Block sections: the fixed four, plus FIXED_BLOCK_SECTIONS
    // (character_tabs.js), such as comboIntro.
    const fixedScopes = ['profile', 'playstyle', 'overview', 'strategy']
        .concat((window.FIXED_BLOCK_SECTIONS || []).map(f => f.scope));

    if (fixedScopes.includes(scope)) {
        const field = ((window.FIXED_BLOCK_SECTIONS || []).find(f => f.scope === scope) || {}).field || scope;
        newDesc[field] = payload;
    }
    else if (scope === 'extra') {
        if (!newDesc.extras) newDesc.extras = [];
        if (payload === null) {
            newDesc.extras = newDesc.extras.filter(e => e.title !== key);
        } else {
            const idx = newDesc.extras.findIndex(e => e.title === key);
            if (idx > -1) newDesc.extras[idx] = payload; else newDesc.extras.push(payload);
        }
    }
    // Every keyed section (character_tabs.js): matchups, counterplay, starterGuide and
    // any declared there later.
    else if (window.getKeyedSectionByScope && window.getKeyedSectionByScope(scope)) {
        const section = window.getKeyedSectionByScope(scope);
        const field = section.field;
        const keyField = section.keyField;

        if (!newDesc[field]) newDesc[field] = [];
        if (payload === null) {
            newDesc[field] = newDesc[field].filter(e => e[keyField] !== key);
        } else {
            const idx = newDesc[field].findIndex(e => e[keyField] === key);
            if (idx > -1) newDesc[field][idx] = payload; else newDesc[field].push(payload);
        }
    }
    // One delta per gallery item, keyed by name: many people add items independently,
    // and each submission names only its own.
    else if (scope === 'gallery_item') {
        if (!newDesc.items) newDesc.items = [];
        if (payload === null) {
            newDesc.items = newDesc.items.filter(i => i.name !== key);
        } else {
            const idx = newDesc.items.findIndex(i => i.name === key);
            if (idx > -1) newDesc.items[idx] = payload; else newDesc.items.push(payload);
        }
    }
    // Whole-value replacements: a gallery's or tool page's intro, and a tool's config.
    // 'gallery_intro' is the old name, kept for tickets already queued.
    else if (scope === 'gallery_intro' || scope === 'intro') {
        newDesc.intro = payload;
    }
    else if (scope === 'notes') {
        newDesc.notes = payload;
    }
    else if (scope === 'tool_config') {
        newDesc.tool = payload;
    }
    // What belongs to the whole page (its settings, its banners and badges). On a character with
    // states it sits beside modeData, never in it. null removes it.
    else if (Object.prototype.hasOwnProperty.call(window.PAGE_FIELDS, scope)) {
        if (payload === null || payload === undefined) delete newDesc[scope];
        else newDesc[scope] = payload;
    }
    // One clip's inputs, filed under its address. The page's too; null removes them, and
    // the last ones take the list with them.
    else if (scope === 'clipInputs') {
        const all = { ...newDesc.clipInputs };
        if (payload === null || payload === undefined) delete all[key];
        else all[key] = payload;
        if (Object.keys(all).length) newDesc.clipInputs = all;
        else delete newDesc.clipInputs;
    }
    else if (scope === 'move') {
        const [cat, moveId] = key.split('::');
        if (payload === null) {
            if (newFrame[cat]) newFrame[cat] = newFrame[cat].filter(m => m.id !== moveId);
            if (newDesc.moveStrategies) delete newDesc.moveStrategies[moveId];
        } else {
            if (!newFrame[cat]) newFrame[cat] = [];
            const idx = newFrame[cat].findIndex(m => m.id === moveId);
            if (payload.frame_data) {
                if (idx > -1) newFrame[cat][idx] = payload.frame_data;
                else newFrame[cat].push(payload.frame_data);
            }
            // A half the delta leaves out is the live page's (moveDeltaPayload).
            if ('desc_data' in payload) {
                if (!newDesc.moveStrategies) newDesc.moveStrategies = {};
                newDesc.moveStrategies[moveId] = payload.desc_data || [];
            }
        }
    }
    // Nothing matched, which is always a bug: a new scope with no branch here, or
    // character_tabs.js not loaded. A silent return would let a reviewer approve a
    // ticket that writes nothing.
    else {
        console.error(
            `[Delta] No handler for scope "${scope}" - the edit was NOT applied. `
            + `If this is a keyed section, check js/utility/character_tabs.js loaded before this file.`,
            { scope, key }
        );
    }

    return { newDesc, newFrame };
};

/**
 * A Skill Card's delta: the card, its strategies, or both, whichever differs from
 * the page as it was loaded. A new card carries both. A half left out is not sent,
 * so approving the delta keeps what another approval wrote to it meanwhile.
 * @param {object} card the card in the editor
 * @param {object} cloudCard the card as the page was loaded, undefined for a new one
 * @param {Array} strategies its strategy Blocks in the editor
 * @param {Array} cloudStrategies its strategy Blocks as the page was loaded
 * @returns {object|null} null when neither half differs
 * @since v1.4
 * @watch the editor, a reviewer's update of a ticket and MERGE TICKETS all build a
 *   move delta here, and applyDeltaToData reads a missing desc_data as "unchanged"
 */
window.moveDeltaPayload = function(card, cloudCard, strategies, cloudStrategies) {
    const differs = (a, b) => JSON.stringify(a || null) !== JSON.stringify(b || null);
    // No strategies and an empty list are the same, so neither sends that half.
    const blocks = (list) => (Array.isArray(list) && list.length ? list : null);
    const isNew = !cloudCard;
    const payload = {};
    if (isNew || differs(card, cloudCard)) payload.frame_data = card;
    if (isNew || differs(blocks(strategies), blocks(cloudStrategies))) payload.desc_data = strategies || [];
    return Object.keys(payload).length ? payload : null;
};

/**
 * A system tab's own settings (its name, id and the like), without what travels in
 * scopes of its own: its sections, tiers and changelog, and a delta's section order.
 * @since v1.4
 */
window.systemTabSettings = function(tab) {
    if (!tab) return undefined;
    const settings = {};
    Object.keys(tab).forEach(k => {
        if (!['sections', 'tiers', 'changelog', 'order'].includes(k)) settings[k] = tab[k];
    });
    return settings;
};

/**
 * Whether two versions of one part of a page differ. Submit, VIEW DIFF's change list
 * (editor-sync.js) and the check of what changed since an edit began all ask it, so they
 * agree. An empty list is no list: the editor makes one as it opens a section that has none.
 * @since v1.4
 */
window.editorDataDiffers = function (a, b) {
    const plain = (value) => JSON.stringify(Array.isArray(value) && !value.length ? null : value || null);
    return plain(a) !== plain(b);
};

/**
 * What one version of a page holds where a change goes, shaped like what the change sends:
 * a Skill Card's halves only as the change names them, an order as the entries it names, in
 * the page's order. Two versions compared through it say whether that part changed between
 * them, and no other.
 * @since v1.4
 * @param {Object} page { desc, frame }, whole, never one state's slice
 * @param {Object} edit { scope, key, payload }: one change, never a 'multi'
 * @watch it reads each scope where applyDeltaToData writes it: a scope added there needs its
 *   reading here, or a clash on it is never seen
 */
window.deltaPartValue = function (page, edit) {
    const { modeId, scope, key } = window.unwrapModeDelta(edit.scope, edit.key);
    const ofState = data => (modeId && !window.isBaseMode(modeId) ? ((data || {}).modeData || {})[modeId] : data) || {};
    const desc = ofState(page && page.desc);
    const frame = ofState(page && page.frame);
    const payload = edit.payload;
    const entryIn = (list, field) => (Array.isArray(list) ? list : []).find(e => e && e[field] === key);

    if (scope === 'modes') return frame.modes;
    if (scope === 'system_data') return desc;
    if (scope === 'system_section') return (window.indexSystemSections(desc).find(e => e.key === key) || {}).section;
    if (scope === 'system_tab') {
        const tab = window.findSystemTab(desc, key);
        if (!tab) return undefined;
        const settings = window.systemTabSettings(tab);
        if (payload && Array.isArray(payload.order)) {
            settings.order = window.indexSystemSections(desc).filter(e => e.tabKey === key).map(e => e.secKey);
        }
        return settings;
    }
    if (scope === 'system_tab_order') {
        const named = (Array.isArray(payload) ? payload : []).map(String);
        return window.indexSystemTabs(desc).map(t => t.tabKey).filter(k => named.includes(k));
    }
    if (scope === 'tierlist_tiers' || scope === 'tierlist_changelog') {
        return (window.findSystemTab(desc, key) || {})[scope === 'tierlist_tiers' ? 'tiers' : 'changelog'];
    }
    if (scope === 'order') {
        const { list } = orderedList(desc, frame, key);
        const named = (Array.isArray(payload) ? payload : []).map(String);
        return (Array.isArray(list) ? list : []).map(orderIdentity).filter(id => named.includes(id));
    }
    if (scope === 'move') {
        const [category, id] = String(key).split('::');
        const whole = payload === null || payload === undefined;
        const part = {};
        if (whole || payload.frame_data) part.frame_data = (frame[category] || []).find(m => m && m.id === id) || null;
        if (whole || 'desc_data' in payload) {
            const strategies = (desc.moveStrategies || {})[id];
            part.desc_data = Array.isArray(strategies) && strategies.length ? strategies : null;
        }
        return part;
    }
    if (scope === 'extra') return entryIn(desc.extras, 'title');
    if (scope === 'gallery_item') return entryIn(desc.items, 'name');
    if (scope === 'gallery_intro' || scope === 'intro') return desc.intro;
    if (scope === 'notes') return desc.notes;
    if (scope === 'tool_config') return desc.tool;
    if (scope === 'clipInputs') return (desc.clipInputs || {})[key];
    if (Object.prototype.hasOwnProperty.call(window.PAGE_FIELDS, scope)) return desc[scope];
    const keyed = window.getKeyedSectionByScope && window.getKeyedSectionByScope(scope);
    if (keyed) return entryIn(desc[keyed.field], keyed.keyField);
    const fixed = (window.FIXED_BLOCK_SECTIONS || []).find(f => f.scope === scope);
    return desc[fixed ? fixed.field : scope];
};

/**
 * The changes of an edit that somebody else made too, between the version of the page the
 * edit started from and the page now: that part differs between the two, and the page does
 * not already say what the edit says.
 * @since v1.4
 * @param {Array} edits [{ scope, key, payload }], each one change, never a 'multi'
 * @param {Object} base { desc, frame } where the edit started, whole
 * @param {Object} live { desc, frame } now, whole
 * @returns {Array} those edits, in the order given
 */
window.editsChangedMeanwhile = function (edits, base, live) {
    return (edits || []).filter(edit => window.editorDataDiffers(window.deltaPartValue(base, edit), window.deltaPartValue(live, edit))
        && window.editChangesPage(edit, live));
};

/**
 * Whether applying an edit to a page changes the part it goes in: false when the page
 * already says what the edit says.
 * @since v1.4
 * @param {Object} edit { scope, key, payload }, one change
 * @param {Object} page { desc, frame }, whole
 */
window.editChangesPage = function (edit, page) {
    const after = window.applyDeltaToData(page.desc, page.frame, edit.scope, edit.key, edit.payload);
    return window.editorDataDiffers(window.deltaPartValue({ desc: after.newDesc, frame: after.newFrame }, edit), window.deltaPartValue(page, edit));
};
