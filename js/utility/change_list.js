/**
 * The change list: what an edit changed, part by part, each part's old words struck in red
 * and its new ones in green, with where on the page it is. The Overseer draws it against the
 * live page, and History against the page as it was right before the edit, so the two show
 * one change the same way.
 * @since v1.4
 * @touches diffBlocks, keyedEntryParts, pageFieldParts and clipInputBlocks (diff-markers.js),
 *   unwrapModeDelta, findSystemTab and indexSystemSections (revision_place.js),
 *   getKeyedSectionByScope, FIXED_BLOCK_SECTIONS and PAGE_FIELDS (character_tabs.js),
 *   populateTextSection and clipButtonAttributes (page_render.js), style/change-list.css
 * @watch every value is contributor text, escaped before it reaches the page. Every scope a
 *   submission can send needs a branch in drawDeltaChanges, or it shows as the raw fallback.
 * @see docs/overseer.md
 */

// Field names as a reviewer reads them. Listed: the ones de-camelCasing gets
// wrong; the rest follow the general rule, so a new field needs no entry.
const DIFF_FIELD_LABELS = {
    oneliner: 'Summary',
    worksOn: 'Works On',
    damageType: 'Damage Type',
    startup: 'Startup',
    active: 'Active',
    recovery: 'Recovery',
    blockAdv: 'Block Advantage',
    hitAdv: 'Hit Advantage',
    ver: 'Game Version',
    src: 'File',
    alt: 'Alt Text',
    url: 'Link',
    tier: 'Tier',
    opponent: 'Opponent',
    topic: 'Topic',
    starter: 'Starter',
    // Editor-only, and named so: joining a folder moves the Block, so it is shown.
    folder: 'Editor Folder',
    folderColor: 'Editor Folder Color',
    notations: 'Notation Styles',
};

window.humanFieldName = function(key) {
    if (DIFF_FIELD_LABELS[key]) return DIFF_FIELD_LABELS[key];
    return String(key)
        .replace(/[_-]+/g, ' ')
        .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
        .replace(/^\w/, c => c.toUpperCase());
};

window.renderStructuredDiff = function(oldObj, newObj) {

    // A value a reviewer can read: a list of objects as one line each, never one
    // line of braces.
    const formatValue = (val) => {
        if (val === undefined || val === null) return '';
        if (Array.isArray(val)) {
            if (!val.length) return '(empty)';
            if (val.every(v => v === null || typeof v !== 'object')) {
                return val.map(v => String(v)).join(', ');
            }
            return val.map((v, i) => {
                const name = v && (v.name || v.label || v.combo || v.title || v[Object.keys(v)[0]]);
                return `${i + 1}. ${name === undefined ? '(item)' : String(name)}`;
            }).join('\n');
        }
        if (typeof val === 'object') {
            return Object.keys(val)
                .map(k => `${window.humanFieldName(k)}: ${val[k] === null || typeof val[k] === 'object' ? formatValue(val[k]) : String(val[k])}`)
                .join('\n');
        }
        return String(val);
    };

    // Escaped first, so the <br> is the only markup left.
    const show = (val) => window.escapeHtml(formatValue(val)).replace(/\n/g, '<br>');

    const renderFields = (oldO, newO, depth) => {
        const safeOld = oldO && typeof oldO === 'object' ? oldO : {};
        const safeNew = newO && typeof newO === 'object' ? newO : {};
        const allKeys = [...new Set([...Object.keys(safeOld), ...Object.keys(safeNew)])];

        // Accolades are stored as ids; a reviewer reads their names, in the card's order.
        const readable = (key, val) => (key === 'accolades' && Array.isArray(val) && typeof window.orderedAccolades === 'function'
            ? window.orderedAccolades(val).map(a => a.name) : val);

        let rowsHtml = '';
        allKeys.forEach(key => {
            const oldVal = readable(key, safeOld[key]);
            const newVal = readable(key, safeNew[key]);
            if (JSON.stringify(oldVal) === JSON.stringify(newVal)) return;

            const bothPlainObjects = oldVal && newVal && typeof oldVal === 'object' && typeof newVal === 'object'
                && !Array.isArray(oldVal) && !Array.isArray(newVal);
            // Lists of objects compare position by position, so one changed field shows as
            // that field, and a list that is new or gone shows all each thing holds.
            const [oldList, newList] = [oldVal, newVal].map(v => (v === undefined ? [] : v));
            const bothObjectArrays = Array.isArray(oldList) && Array.isArray(newList) && (depth || 0) < 3
                && [...oldList, ...newList].some(v => v && typeof v === 'object')
                && [...oldList, ...newList].every(v => v === null || typeof v === 'object');

            let valueHtml;
            if (bothPlainObjects) {
                valueHtml = `<div class="diff-field-nested">${renderFields(oldVal, newVal, (depth || 0) + 1)}</div>`;
            } else if (bothObjectArrays) {
                let inner = '';
                for (let i = 0; i < Math.max(oldList.length, newList.length); i++) {
                    if (JSON.stringify(oldList[i]) === JSON.stringify(newList[i])) continue;
                    const label = i + 1;
                    if (oldList[i] === undefined) inner += `<div class="diff-field-row"><span class="diff-field-key">Added #${label}</span> <ins class="diff-add">${show(newList[i])}</ins></div>`;
                    else if (newList[i] === undefined) inner += `<div class="diff-field-row"><span class="diff-field-key">Removed #${label}</span> <del class="diff-del">${show(oldList[i])}</del></div>`;
                    else inner += `<div class="diff-field-row"><span class="diff-field-key">#${label}</span><div class="diff-field-nested">${renderFields(oldList[i], newList[i], (depth || 0) + 1)}</div></div>`;
                }
                valueHtml = `<div class="diff-field-nested">${inner}</div>`;
            } else if (oldVal === undefined) {
                valueHtml = `<ins class="diff-add">${show(newVal)}</ins>`;
            } else if (newVal === undefined) {
                valueHtml = `<del class="diff-del">${show(oldVal)}</del>`;
            } else {
                valueHtml = `<del class="diff-del">${show(oldVal)}</del> <ins class="diff-add">${show(newVal)}</ins>`;
            }

            rowsHtml += `<div class="diff-field-row"><span class="diff-field-key">${window.escapeHtml(window.humanFieldName(key))}:</span> ${valueHtml}</div>`;
        });

        return rowsHtml || `<div class="diff-field-row diff-field-unchanged">No field-level changes detected.</div>`;
    };

    return `<div class="diff-structured">${renderFields(oldObj, newObj, 0)}</div>`;
};

/**
 * Writes a change list into container: where each change is, and each part before and after.
 * Block lists are drawn by the page's own renderer once finish() runs, since each write
 * rebuilds the container's markup.
 * @since v0.4, as part of admin.js
 * @returns {{ container, label, location, block, comboRows, entryParts, finish }}
 */
window.changeListWriter = function (container) {
    const queue = [];

    // A label over a change: its lead word, then each part as text.
    const labelLine = (lead, parts, between) => {
        const label = document.createElement('div');
        label.className = 'diff-location-label';
        const leadEl = document.createElement('span');
        leadEl.className = 'diff-location-lead';
        leadEl.textContent = lead;
        label.append(leadEl, ' ');
        parts.forEach((part, i) => {
            if (i) label.append(...between());
            label.append(String(part));
        });
        container.appendChild(label);
    };

    // Where the change is, in one shape for every page type.
    const renderLocation = (crumbs) => {
        const parts = crumbs.filter(Boolean);
        if (!parts.length) return;
        labelLine('Changed:', parts, () => {
            const sep = document.createElement('span');
            sep.className = 'diff-crumb-sep';
            sep.textContent = '›';
            return [' ', sep, ' '];
        });
    };

    // Combo List rows pair by position, since a route is the part most likely to
    // change; each changed row is named by its route.
    const renderComboRowsDiff = (section, oldRows, newRows) => {
        const max = Math.max(oldRows.length, newRows.length);
        let rendered = 0;

        for (let i = 0; i < max; i++) {
            const o = oldRows[i];
            const n = newRows[i];
            if (JSON.stringify(o) === JSON.stringify(n)) continue;

            const route = (n && n.combo) || (o && o.combo) || `Row ${i + 1}`;
            rendered++;

            if (o === undefined) renderDiffBlock(`Combo Added: ${route}`, null, n);
            else if (n === undefined) renderDiffBlock(`Combo Removed: ${route}`, o, null);
            else renderDiffBlock(`Combo: ${route}`, o, n);
        }

        // A reorder or a renamed starter changes the table and no row: said, not left blank.
        if (!rendered && JSON.stringify(oldRows) !== JSON.stringify(newRows)) {
            renderDiffBlock(`${section.entryLabel}: order changed`, oldRows, newRows, 'json');
        }
    };

    // An entry part by part (keyedEntryParts). `at` tells one entry from the next
    // where the whole page is compared.
    const renderEntryParts = (section, oldEntry, newEntry, at = '') => {
        const before = window.keyedEntryParts(section, oldEntry);
        window.keyedEntryParts(section, newEntry).forEach((part, i) => {
            if (part.kind === 'rows') renderComboRowsDiff(section, before[i].data, part.data);
            else renderDiffBlock(`${section.entryLabel} ${part.label}`.trim() + at, before[i].data, part.data);
        });
    };

    function renderDiffBlock(title, oldData, newData, context = '') {
        const oldStr = JSON.stringify(oldData || null);
        const newStr = JSON.stringify(newData || null);
        if (oldStr === newStr) return;

        const safeId = title.replace(/[^a-zA-Z0-9]/g, '-').toLowerCase() + '-' + Math.floor(Math.random() * 10000);

        if (Array.isArray(oldData) || Array.isArray(newData)) {
            const oldBlocks = Array.isArray(oldData) ? oldData : [];
            const newBlocks = Array.isArray(newData) ? newData : [];

            const diffedBlocks = window.diffBlocks(oldBlocks, newBlocks);

            const target = document.createElement('div');
            target.id = `diff-inline-${safeId}`;
            target.className = 'diff-inline-target';
            container.appendChild(titledBox(title, target));
            queue.push(() => {
                if (typeof window.populateTextSection === 'function') window.populateTextSection(`diff-inline-${safeId}`, '', diffedBlocks, context);
                // The renderer has escaped the text once; the diff markers it left become tags.
                // Unguarded on purpose, like editor-sync.js, so a missing helper is loud.
                window.resolveDiffMarkers(document.getElementById(`diff-inline-${safeId}`));
            });

        } else {
            // renderStructuredDiff escapes every value: this is where a reviewer sees a
            // contributor's data least processed.
            const fields = document.createElement('template');
            fields.innerHTML = window.renderStructuredDiff(oldData, newData);
            container.appendChild(titledBox(title, fields.content));
        }
    }

    // A changed part's box under its title.
    function titledBox(title, body) {
        const box = document.createElement('div');
        box.className = 'diff-container';
        const heading = document.createElement('h3');
        heading.className = 'diff-section-title';
        heading.textContent = title.toUpperCase();
        box.append(heading, body);
        return box;
    }

    return {
        container,
        label: labelLine,
        location: renderLocation,
        block: renderDiffBlock,
        comboRows: renderComboRowsDiff,
        entryParts: renderEntryParts,
        finish() {
            queue.forEach(fn => fn());
            if (typeof window.applyInternalStyling === 'function') setTimeout(window.applyInternalStyling, 50);
        },
    };
};

/**
 * What a submission sent, part by part, against `live`: the page it was laid on.
 * @since v0.4, as part of admin.js
 * @param {Object} out a changeListWriter
 * @param {Object} rev the submission: is_delta, target_scope, target_key, delta_payload
 * @param {Object} live { desc, frame }, whole
 * @param {string} pageType the page's kind from the page list
 */
window.drawDeltaChanges = function (out, rev, live, pageType) {
    const diffContainer = out.container;
    const { location: renderLocation, block: renderDiffBlock, entryParts: renderEntryParts } = out;

    const formatScopeName = (scope) => {
        const map = {
            'move': 'Move Strategy & Frames',
            'extra': 'Custom Tab',
            'profile': 'Profile Metadata',
            'playstyle': 'Playstyle',
            'overview': 'Overview',
            'strategy': 'General Strategy'
        };
        // Keyed sections name themselves, so a new one shows its real name.
        window.getKeyedSections().forEach(s => { map[s.scope] = s.entryLabel; });
        (window.FIXED_BLOCK_SECTIONS || []).forEach(s => { map[s.scope] = s.label; });
        Object.assign(map, {
            'gallery_item': 'Gallery Item',
            'gallery_intro': 'Introduction',
            'intro': 'Introduction',
            'notes': 'Notes',
            'tool_config': 'Tool Setup',
            'order': 'Order',
            'clipInputs': 'Video inputs',
            ...window.PAGE_FIELDS,
        });
        return map[scope] || scope;
    };

    const fixedSectionByScope = (scope) =>
        (window.FIXED_BLOCK_SECTIONS || []).find(s => s.scope === scope) || null;

    // A system or tier list page's scopes name the page's own tabs, read from its data.
    const SYSTEM_SCOPES = ['system_section', 'system_tab', 'tierlist_tiers', 'tierlist_changelog'];

    const renderDeltaDiff = (rawScope, rawKey, payload) => {
        // A character state's edit compares against that state's live data in modeData,
        // never the base kit.
        const { modeId, scope, key } = window.unwrapModeDelta(rawScope, rawKey);
        const liveDesc = modeId ? ((live.desc.modeData || {})[modeId] || {}) : live.desc;
        const liveFrame = modeId ? ((live.frame.modeData || {})[modeId] || {}) : live.frame;
        const where = modeId ? modeId.toUpperCase() + ' / ' : '';

        // A key may be null (older merged tickets), so it is never used as a string
        // unchecked. The location reads as the page does: tab, section, entry
        // ("Combos › Read First"), and 'full' names no entry.
        const tabLabels = window.getCharacterTabLabels ? window.getCharacterTabLabels() : {};
        const owningTab = (window.getKeyedSectionByScope && window.getKeyedSectionByScope(scope))
            || fixedSectionByScope(scope);
        let tabName = owningTab ? tabLabels[owningTab.tab] : null;
        if (!tabName && ['profile', 'playstyle', 'overview', 'strategy', 'extra'].includes(scope)) {
            tabName = tabLabels.overview;
        }
        if (!tabName && scope === 'move' && key) tabName = tabLabels[String(key).split('::')[0]];

        const rawKeyLabel = key === null || key === undefined ? 'full' : String(key);
        const entryName = scope === 'clipInputs' ? window.clipFileName(rawKeyLabel)
            : (rawKeyLabel === 'full' ? '' : rawKeyLabel.split('::').pop());

        // A system page's tabs are its own, so their names come from the data.
        if (SYSTEM_SCOPES.includes(scope)) {
            const tabKey = scope === 'system_section'
                ? window.splitSystemKey(key).tabKey : String(key || '');
            const tab = window.findSystemTab(liveDesc, tabKey);
            const tabName = tab ? (tab.tabLabel || tab.tabId || tabKey) : tabKey;

            let leaf = '';
            if (scope === 'system_section') {
                const found = window.indexSystemSections(liveDesc).find(e => e.key === key);
                leaf = (payload && payload.sectionTitle)
                    || (found && found.section && found.section.sectionTitle)
                    || window.splitSystemKey(key).secKey;
            } else if (scope === 'system_tab') leaf = 'Tab settings';
            else if (scope === 'tierlist_tiers') leaf = 'Tiers';
            else if (scope === 'tierlist_changelog') leaf = 'Changelog';

            renderLocation([tabName, leaf]);
        } else {
            renderLocation([where.replace(/ \/ $/, ''), tabName, formatScopeName(scope), entryName]);
        }

        if (['profile', 'playstyle', 'overview', 'strategy'].includes(scope)) {
            renderDiffBlock(formatScopeName(scope), liveDesc[scope], payload);
        }
        else if (scope === 'extra') {
            const oldExtra = liveDesc.extras?.find(e => e.title === key) || {};
            if (payload === null) {
                renderDiffBlock('Custom Tab Deleted', oldExtra, null, 'json');
            } else {
                if (oldExtra.title !== payload.title) renderDiffBlock('Custom Tab Title', { title: oldExtra.title }, { title: payload.title });
                renderDiffBlock('Custom Tab Strategy', oldExtra.content || [], payload.content || []);
            }
        }
        else if (scope === 'matchup') {
            const oldMu = liveDesc.matchups?.find(m => m.opponent === key) || {};
            if (payload === null) {
                renderDiffBlock('Matchup Deleted', oldMu, null, 'json');
            } else {
                renderDiffBlock('Matchup Metadata', { opponent: oldMu.opponent, tier: oldMu.tier }, { opponent: payload.opponent, tier: payload.tier });
                renderDiffBlock('Matchup Strategy', oldMu.content || [], payload.content || []);
            }
        }
        // Every other keyed section. Matchups keeps its own branch above.
        else if (window.getKeyedSectionByScope(scope)) {
            const section = window.getKeyedSectionByScope(scope);
            const oldEntry = liveDesc[section.field]?.find(e => e[section.keyField] === key) || {};
            if (payload === null) {
                renderDiffBlock(`${section.entryLabel} Deleted`, oldEntry, null, 'json');
            }
            else renderEntryParts(section, oldEntry, payload);
        }
        // An order change moves entries without changing one, so it shows the two
        // sequences and which entries moved.
        else if (scope === 'order') {
            const listKey = key;
            const before = (() => {
                const [root, ...rest] = String(listKey).split('.');
                let node = root === 'frame' ? liveFrame : liveDesc;
                for (const p of rest) node = node ? node[/^\d+$/.test(p) ? Number(p) : p] : null;
                if (!Array.isArray(node)) return [];
                return node.map(e => {
                    if (!e || typeof e !== 'object') return null;
                    for (const f of ['name', 'id', 'title', 'opponent', 'topic', 'starter', 'theory']) {
                        if (e[f]) return String(e[f]);
                    }
                    return null;
                }).filter(Boolean);
            })();

            const after = Array.isArray(payload) ? payload.map(String) : [];

            const moved = after
                .map((name, i) => ({ name, from: before.indexOf(name), to: i }))
                .filter(m => m.from !== -1 && m.from !== m.to);

            renderDiffBlock(`${window.orderListName(listKey)} order`,
                { order: before }, { order: after });

            if (moved.length) {
                out.label('Moved:', moved.map(m => `${m.name}: ${m.from + 1} → ${m.to + 1}`), () => [document.createElement('br')]);
            }
        }
        else if (scope === 'move') {
            const [cat, moveId] = key.split('::');
            const oldFrame = liveFrame[cat]?.find(m => m.id === moveId) || {};
            const oldDesc = liveDesc.moveStrategies?.[moveId] || [];

            if (payload === null) {
                renderDiffBlock(`Move Deleted: ${moveId}`, oldFrame, null, 'json');
            } else {
                // A half the delta leaves out is unchanged (moveDeltaPayload), never emptied.
                if ('frame_data' in payload) renderDiffBlock('Move Stats & Frames', oldFrame, payload.frame_data || {});
                if ('desc_data' in payload) renderDiffBlock('Move Strategy Text', oldDesc, payload.desc_data || []);
            }
        }
        // A fixed Block section (FIXED_BLOCK_SECTIONS, character_tabs.js).
        else if (fixedSectionByScope(scope)) {
            const section = fixedSectionByScope(scope);
            renderDiffBlock(section.label, liveDesc[section.field] || [], payload || []);
        }
        // A gallery page: one delta per item, keyed by name.
        else if (scope === 'gallery_item') {
            const oldItem = liveDesc.items?.find(i => i.name === key) || {};
            if (payload === null) {
                renderDiffBlock(`Gallery Item Removed: ${key}`, oldItem, null, 'json');
            } else {
                renderDiffBlock('Gallery Item', oldItem, payload);
            }
        }
        // Whole-value replacements.
        else if (scope === 'gallery_intro' || scope === 'intro') {
            renderDiffBlock('Introduction', liveDesc.intro || [], payload || []);
        }
        else if (scope === 'notes') {
            renderDiffBlock('Notes', liveDesc.notes || [], payload || []);
        }
        else if (scope === 'tool_config') {
            renderDiffBlock('Tool Configuration', liveDesc.tool || {}, payload);
        }
        // What belongs to the whole page: its settings, its banners and badges.
        else if (Object.prototype.hasOwnProperty.call(window.PAGE_FIELDS, scope)) {
            window.pageFieldParts(scope, liveDesc[scope], payload)
                .forEach(part => renderDiffBlock(part.label, part.before, part.after));
        }
        // A clip's inputs, a line each, and the clip itself to watch with the new ones.
        else if (scope === 'clipInputs') {
            renderDiffBlock('Video inputs', ...window.clipInputBlocks((liveDesc.clipInputs || {})[key], payload));
            const watch = document.createElement('button');
            watch.className = 'wiki-video-btn';
            watch.textContent = 'Watch';
            Object.entries({ type: 'button', 'data-wiki-video': key, ...window.clipButtonAttributes(key, 'Watch') })
                .forEach(([name, value]) => { if (value !== null) watch.setAttribute(name, value); });
            diffContainer.append(watch);
        }
        // The prose diffs as prose and the layout fields as fields, so a reviewer tells
        // a wording change from a width change.
        else if (scope === 'system_section') {
            const found = window.indexSystemSections(liveDesc).find(e => e.key === key);
            const before = (found && found.section) || {};
            const title = (payload && payload.sectionTitle) || before.sectionTitle || 'Section';

            if (payload === null) {
                renderDiffBlock(`Section Removed: ${title}`, before, null, 'json');
            } else {
                if (before.sectionTitle !== payload.sectionTitle) {
                    renderDiffBlock('Section Name', { sectionTitle: before.sectionTitle }, { sectionTitle: payload.sectionTitle });
                }
                const layoutOf = (s) => ({ layout: s.layout, width: s.width, alignment: s.alignment });
                renderDiffBlock('Layout', layoutOf(before), layoutOf(payload));
                renderDiffBlock(title, before.blocks || [], payload.blocks || [], 'system-content');
            }
        }
        // A tab's metadata and its section order, as the names the keys resolve to.
        else if (scope === 'system_tab') {
            const tab = window.findSystemTab(liveDesc, key) || {};
            if (payload === null) {
                renderDiffBlock('Tab Removed', { tabLabel: tab.tabLabel }, null, 'json');
            } else {
                const meta = (t) => {
                    const m = {};
                    Object.keys(t || {}).forEach(k => {
                        if (k !== 'sections' && k !== 'tiers' && k !== 'changelog' && k !== 'order') m[k] = t[k];
                    });
                    return m;
                };
                renderDiffBlock('Tab Settings', meta(tab), meta(payload));

                if (Array.isArray(payload.order)) {
                    const nameFor = (secKey) => {
                        const hit = window.indexSystemSections(liveDesc)
                            .find(e => e.tabKey === key && e.secKey === secKey);
                        return (hit && hit.section && hit.section.sectionTitle) || secKey;
                    };
                    const beforeOrder = window.indexSystemSections(liveDesc)
                        .filter(e => e.tabKey === key).map(e => e.secKey);
                    renderDiffBlock('Section Order',
                        { order: beforeOrder.map(nameFor) },
                        { order: payload.order.map(nameFor) });
                }
            }
        }
        // The order of the tabs, as their labels: a renamed tab's key differs from its name.
        else if (scope === 'system_tab_order') {
            const indexed = window.indexSystemTabs(liveDesc);
            const nameFor = (tabKey) => {
                const hit = indexed.find(t => t.tabKey === tabKey);
                return (hit && hit.tab && hit.tab.tabLabel) || tabKey;
            };
            renderDiffBlock('Tab Order',
                { order: indexed.map(t => nameFor(t.tabKey)) },
                { order: (payload || []).map(nameFor) });
        }
        else if (scope === 'tierlist_tiers' || scope === 'tierlist_changelog') {
            const tab = window.findSystemTab(liveDesc, key) || {};
            const field = scope === 'tierlist_tiers' ? 'tiers' : 'changelog';
            renderDiffBlock(field === 'tiers' ? 'Tiers' : 'Changelog', tab[field] || [], payload || [], 'json');
        }
        // Nothing matched: never silent. A raw dump with a banner, since a heading over
        // a blank space reads as "nothing changed".
        else {
            diffContainer.innerHTML += `<div class="diff-unknown-scope">`
                + `This change is shown in its raw form because the review screen has no`
                + ` purpose-built view for "${window.escapeHtml(scope)}" yet. It is a real change and`
                + ` it will be applied if you approve it.`
                + `</div>`;
            renderDiffBlock(formatScopeName(scope), null, payload, 'json');
        }
    };

    if (rev.target_scope === 'multi') {
        const edits = rev.delta_payload.length;
        diffContainer.appendChild(window.siteBanner({
            tone: 'green',
            title: 'Batched submission',
            text: `${edits} ${edits === 1 ? 'edit' : 'edits'} in this submission.`,
            small: true,
            className: 'diff-batch-banner',
        }));

        // One entry that throws must not hide the rest of the ticket.
        rev.delta_payload.forEach((edit, i) => {
            try {
                renderDeltaDiff(edit.scope, edit.key, edit.payload);
            } catch (err) {
                console.error('[Diff] Edit', i + 1, 'failed to render:', err, edit);
                const line = document.createElement('div');
                line.className = 'diff-location-label';
                line.textContent = `Edit ${i + 1} of ${rev.delta_payload.length} could not be displayed`
                    + ` (scope: ${(edit && edit.scope) || ''}). It is still part of this ticket.`;
                diffContainer.appendChild(line);
            }
        });
    } else if (rev.target_scope === 'system_data') {
        const oldTabs = live.desc.tabs || [];
        const newTabs = rev.delta_payload.tabs || [];
        const allTabIds = Array.from(new Set([...oldTabs.map(t=>t.tabId || t.id), ...newTabs.map(t=>t.tabId || t.id)]));

        allTabIds.forEach(tabId => {
            const oTab = oldTabs.find(t => (t.tabId || t.id) === tabId) || { sections: [] };
            const nTab = newTabs.find(t => (t.tabId || t.id) === tabId) || { sections: [] };
            const tabLabel = nTab.tabLabel || nTab.label || oTab.tabLabel || oTab.label || tabId;

            // The location goes in the breadcrumb, not into every block title.
            if ((oTab.tabLabel || oTab.label) !== (nTab.tabLabel || nTab.label)) {
                 renderLocation([tabLabel, 'Tab name']);
                 renderDiffBlock('Tab Name', { label: oTab.tabLabel || oTab.label }, { label: nTab.tabLabel || nTab.label });
            }

            if (pageType === 'tierlist') {
                 if (JSON.stringify(oTab.tiers || []) !== JSON.stringify(nTab.tiers || [])) {
                      renderLocation([tabLabel, 'Tiers']);
                      renderDiffBlock('Tiers', oTab.tiers || [], nTab.tiers || [], 'json');
                 }
                 if (JSON.stringify(oTab.changelog || []) !== JSON.stringify(nTab.changelog || [])) {
                      renderLocation([tabLabel, 'Changelog']);
                      renderDiffBlock('Changelog', oTab.changelog || [], nTab.changelog || [], 'json');
                 }
            } else {
                 const oSecs = oTab.sections || [];
                 const nSecs = nTab.sections || [];
                 const secMax = Math.max(oSecs.length, nSecs.length);

                 for(let i=0; i < secMax; i++) {
                      const oSec = oSecs[i] || {};
                      const nSec = nSecs[i] || {};
                      const secTitle = nSec.sectionTitle || oSec.sectionTitle || `Section ${i+1}`;
                      const layoutChanged = oSec.layout !== nSec.layout
                          || oSec.width !== nSec.width || oSec.alignment !== nSec.alignment;
                      const blocksChanged = JSON.stringify(oSec.blocks || []) !== JSON.stringify(nSec.blocks || []);
                      if (!layoutChanged && !blocksChanged) continue;

                      renderLocation([tabLabel, secTitle]);
                      if (layoutChanged) {
                           renderDiffBlock('Layout',
                               { layout: oSec.layout, width: oSec.width, alignment: oSec.alignment },
                               { layout: nSec.layout, width: nSec.width, alignment: nSec.alignment }
                           );
                      }
                      if (blocksChanged) renderDiffBlock(secTitle, oSec.blocks || [], nSec.blocks || [], 'system-content');
                 }
            }
        });
    } else {
        renderDeltaDiff(rev.target_scope, rev.target_key, rev.delta_payload);
    }
};
