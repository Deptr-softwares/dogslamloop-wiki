/**
 * What a submission changes, in words: the name of each part, and "Startup 8 to 10
 * frames. Notes changed." beside the page as it is now. Loaded on use: by My Submissions
 * with the first WHAT CHANGED, and by the editor's Edit Conflict Check for the names.
 * @since v1.4
 * @touches the keyed sections (character_tabs.js), the system page keys
 *   (revision_place.js), page_data, loadSiteFile, BLOCK_TYPES (block-types.js) and PAGE_BADGES (page_banners.js) for names
 * @watch everything here returns contributor text: show it with textContent. A field this
 *   file has no name for is still said, under its stored name, so a new one is never
 *   left out: give it a name in FIELD_NAMES when the page calls it something else.
 * @see docs/records.md
 */
(function () {
    // Parts that are one of a kind, by their scope.
    const PART_NAMES = {
        profile: 'Profile Card', playstyle: 'Playstyle', overview: 'Character Overview', strategy: 'General Strategy',
        modes: 'the list of states', tool_config: 'Tool setup', ...window.PAGE_FIELDS,
        system_tab_order: 'the order of the tabs', intro: 'Introduction', gallery_intro: 'Introduction', notes: 'Notes',
        system_data: 'the whole page',
    };

    /**
     * One part of a page in words. The editor's Edit Conflict Check says `words` whole; My
     * Submissions lists `name` under `group`, the tab it is on.
     * @since v1.4
     * @param {string} rawScope a change's scope as stored, its state still wrapped round it
     * @param {Object} [page] { desc, frame }, whole: names moves, sections, tabs and states,
     *   which without it are told by their keys
     * @param {*} [payload] what the change sends, for the name of something the page has not got
     * @returns {{ group: string, name: string, words: string }}
     * @watch names are contributor text: escape them
     */
    window.partOfPage = function (rawScope, rawKey, page = {}, payload = null) {
        const { modeId, scope, key: innerKey } = window.unwrapModeDelta(rawScope, rawKey);
        const key = innerKey === null || innerKey === undefined ? '' : String(innerKey);
        const labels = window.getCharacterTabLabels();
        const ofState = (data) => (modeId && !window.isBaseMode(modeId) ? ((data || {}).modeData || {})[modeId] : data) || {};
        const [desc, frame] = [ofState(page.desc), ofState(page.frame)];

        const named = (() => {
            const is = (group, name, words = name) => ({ group, name, words });
            const tab = labels[window.scopeTab(scope, key)];
            if (!scope) return is('Page', 'the whole page');
            if (PART_NAMES[scope]) return is(tab || 'Page', PART_NAMES[scope]);
            if (scope === 'extra') return is(tab, `Custom tab "${key}"`);
            if (scope === 'order') {
                const list = window.orderListName(key);
                return is(tab || 'Page', `${list} order`, `the order of ${list}`);
            }
            if (scope === 'move') {
                const [category, id] = key.split('::');
                const move = (payload && payload.frame_data) || (frame[category] || []).find(m => m && m.id === id);
                const name = (move && move.name) || id;
                return is(tab || category, name, `${tab || category}: ${name}`);
            }
            if (scope === 'system_section') {
                const { tabKey, secKey } = window.splitSystemKey(key);
                const live = window.indexSystemSections(desc).find(s => s.key === key);
                const name = (payload && payload.sectionTitle) || (live && live.section.sectionTitle) || window.systemKeyInWords(secKey);
                return is(window.systemTabName(desc, tabKey), name, `Section "${name}" in tab "${window.systemTabName(desc, tabKey)}"`);
            }
            if (scope === 'system_tab') {
                const name = (payload && payload.tabLabel) || window.systemTabName(desc, key);
                return is(name, 'Tab settings', `Tab "${name}"`);
            }
            if (scope === 'tierlist_tiers' || scope === 'tierlist_changelog') {
                const list = scope === 'tierlist_tiers' ? 'Tiers' : 'Changelog';
                return is(window.systemTabName(desc, key), list, `${list} of tab "${window.systemTabName(desc, key)}"`);
            }
            if (scope === 'gallery_item') return is('Gallery items', key, `Gallery item "${key}"`);
            if (scope === 'clipInputs') return is('Videos', `Inputs of ${window.clipFileName(key)}`, `the inputs of ${window.clipFileName(key)}`);
            const keyed = window.getKeyedSectionByScope(scope);
            // A tab can hold groups and a list, and one name can be in both.
            if (keyed) return is(tab, keyed.role === 'list' ? `${keyed.label}: ${key}` : key, `${keyed.entryLabel} "${key}"`);
            const fixed = window.FIXED_BLOCK_SECTIONS.find(s => s.scope === scope);
            if (fixed) return is(tab, fixed.label);
            return is('Page', key && key !== 'full' ? `${scope} "${key}"` : scope);
        })();

        const name = named.name.replace(/^the /, '');
        named.name = name.charAt(0).toUpperCase() + name.slice(1);
        if (!modeId) return named;
        const state = (window.getCharacterModes(page.frame || {}).find(m => m.id === modeId) || {}).label || modeId;
        return { ...named, group: `${named.group}, ${state}`, words: `${named.words} (${state} state)` };
    };

    // A value past this is told as changed, never quoted.
    const SHORT = 40;
    // Names past this many are counted instead.
    const NAMED = 4;

    // What the editor calls a field, where its stored name would not say it.
    const FIELD_NAMES = {
        media: 'Clip', src: 'Media', alt: 'Media description', image: 'Picture', imageFocus: 'Picture position',
        damageType: 'Damage type', noFrameData: 'No frame data', totalScale: 'Frame bar scale', desc_data: 'Notes',
        content: 'Text', blocks: 'Text', tabLabel: 'Tab name', sectionTitle: 'Section title', forceBreak: 'Force New Row',
        likes: 'Pick if you like', dislikes: 'Avoid if you dislike', guide: 'Featured guide', players: 'Players to watch',
        words: 'Auto-Color Words', houseStyle: 'House Style', changes: 'Change list',
        pageIcons: 'Icons', pageBanners: 'Banners', writtenFor: 'Written for', frameDataChecked: 'Frame data checked',
    };
    // Kept for the editor's own use, or made from another field: nothing a reader sees.
    const UNSEEN = ['id', 'uid', 'tabId', 'folder', 'folderColor'];
    // Blocks told together as the text they are.
    const TEXT_BLOCKS = ['heading', 'paragraph', 'list', 'callout'];
    // Told as one thing, however many fields they hold.
    const WHOLE = ['media', 'guide'];
    // Told last: what a line says first is the number or the name that changed.
    const LONG = ['content', 'blocks', 'desc_data'];

    const isObject = value => !!value && typeof value === 'object' && !Array.isArray(value);
    const isBlock = value => isObject(value) && typeof value.type === 'string';
    const isEmpty = value => value === null || value === undefined || value === '' || value === false
        || (typeof value === 'object' && Object.values(value).every(isEmpty));
    const same = (a, b) => (isEmpty(a) && isEmpty(b)) || JSON.stringify(a) === JSON.stringify(b);
    const plain = value => window.stripStyleShortcodes(value).replace(/<br\s*\/?>|\s+/gi, ' ').replace(/ +/g, ' ').trim();
    // As it stands in a sentence: without its own full stop.
    const quoted = value => plain(value).replace(/([^.])\.$/, '$1');
    const fieldName = (field) => {
        if (Object.prototype.hasOwnProperty.call(FIELD_NAMES, field)) return FIELD_NAMES[field];
        const words = String(field).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').trim().toLowerCase();
        return words.charAt(0).toUpperCase() + words.slice(1);
    };
    const verb = (a, b) => (isEmpty(a) ? 'added' : isEmpty(b) ? 'removed' : 'changed');

    // What two lists do not share, each entry counted once for each time it is there.
    function leftOver(before, after) {
        const gone = (before || []).map(item => JSON.stringify(item));
        const added = (after || []).filter((item) => {
            const at = gone.indexOf(JSON.stringify(item));
            if (at > -1) gone.splice(at, 1);
            return at === -1;
        });
        return { added, removed: gone.map(item => JSON.parse(item)) };
    }

    // "2 combos added, 1 removed": one that went where another came is one that changed.
    // Without a noun, "2 added, 1 removed".
    function counted(noun, { added, removed }) {
        const changed = Math.min(added.length, removed.length);
        const first = count => (noun ? `${count} ${noun}${count === 1 ? '' : 's'}` : count);
        return [[added.length - changed, 'added'], [removed.length - changed, 'removed'], [changed, 'changed']]
            .filter(([count]) => count)
            .map(([count, did], i) => `${i ? count : first(count)} ${did}`).join(', ');
    }

    function valueWords(name, a, b) {
        if (typeof a === 'boolean' || typeof b === 'boolean') return `${name} turned ${isEmpty(b) ? 'off' : 'on'}`;
        const [old, now] = [a, b].map(value => (isEmpty(value) ? '' : quoted(value)));
        const quotable = text => text.length <= SHORT && !/\/\S*\.\w+$|^https?:/i.test(text);
        if (old === now || !quotable(old) || !quotable(now)) return `${name} ${verb(a, b)}`;
        if (!old) return `${name} set to ${now}`;
        return now ? `${name} ${old} to ${now}` : `${name} removed`;
    }

    // A list of names or lines: by name while they are few and short.
    function listWords(name, before, after) {
        const { added, removed } = leftOver((before || []).map(String), (after || []).map(String));
        const all = added.concat(removed).map(quoted);
        if (!all.length) return `${name} order changed`;
        if (all.length > NAMED || all.some(text => text.length > SHORT)) return `${name}: ${counted('', { added, removed })}`;
        return [[added, 'added'], [removed, 'removed']].filter(([items]) => items.length)
            .map(([items, did]) => `${name} ${did}: ${items.map(quoted).join(', ')}`).join('. ');
    }

    // Things with a name of their own (stats, variants, players, states). `detail` says what
    // changed in one both sides have; without it they are named, as the new ones are.
    function namedWords(name, before, after, nameOf, detail) {
        const index = (list) => {
            const seen = new Map();
            (list || []).forEach((item) => {
                let key = nameOf(item);
                while (seen.has(key)) key += ' ';
                seen.set(key, item);
            });
            return seen;
        };
        const [old, now] = [index(before), index(after)];
        const added = [...now.keys()].filter(key => !old.has(key));
        const removed = [...old.keys()].filter(key => !now.has(key));
        const changed = [...now.keys()].filter(key => old.has(key) && !same(old.get(key), now.get(key)));
        const out = [];
        if (added.length) out.push(listWords(name, [], added));
        if (removed.length) out.push(listWords(name, removed, []));
        if (detail) changed.forEach(key => out.push(detail(key.trim(), old.get(key), now.get(key))));
        else if (changed.length) out.push(changed.length > NAMED ? `${name}: ${changed.length} changed` : `${name} changed: ${changed.map(key => key.trim()).join(', ')}`);
        return out.length ? out.join('. ') : `${name} order changed`;
    }

    const statWords = (before, after) => namedWords('Stats', before, after, stat => plain(stat.label) || 'Unnamed', (label, a, b) =>
        (same(a.value, b.value) ? `${label} highlight changed` : valueWords(label, a.value, b.value)));

    // Every Block and every Block inside it, each without the ones it holds.
    function flatBlocks(blocks) {
        const out = [];
        const bare = (value) => {
            if (Array.isArray(value)) {
                if (value.length && value.every(isBlock)) { value.forEach(take); return []; }
                return value.map(bare);
            }
            if (!isObject(value)) return value;
            return Object.fromEntries(Object.entries(value).filter(([key]) => !UNSEEN.includes(key)).map(([key, v]) => [key, bare(v)]));
        };
        const take = (block) => {
            const at = out.push(null) - 1;
            out[at] = bare(block);
        };
        (blocks || []).forEach(take);
        return out;
    }

    function blocksWords(name, before, after) {
        const { added, removed } = leftOver(flatBlocks(before), flatBlocks(after));
        const isText = block => TEXT_BLOCKS.includes(block.type);
        const out = [];
        if (added.concat(removed).some(isText)) out.push(`${name} ${verb(removed.filter(isText), added.filter(isText))}`);
        new Set(added.concat(removed).filter(block => !isText(block)).map(block => block.type)).forEach((type) => {
            const of = list => list.filter(block => block.type === type);
            out.push(counted((window.BLOCK_TYPES[type] || {}).label || fieldName(type), { added: of(added), removed: of(removed) }));
        });
        return out.length ? out.join('. ') : `${name} order changed`;
    }

    // A frame bar whose phases are the same ones: each whose length changed, by the name
    // the legend gives its colour.
    function barWords(before, after) {
        const shape = bars => (bars || []).map(bar => (bar.phases || []).map(phase => phase.styleClass));
        if (isEmpty(before) || isEmpty(after) || !same(shape(before), shape(after))) return `Frame data ${verb(before, after)}`;
        const now = after.flatMap(bar => bar.phases || []);
        const changed = before.flatMap(bar => bar.phases || []).map((phase, i) => [phase, now[i]])
            .filter(([a, b]) => String(a.duration) !== String(b.duration));
        if (!changed.length || changed.length > NAMED) return 'Frame data changed';
        const frames = phase => (isEmpty(phase.duration) ? 'no length' : `${phase.duration} frames`);
        return changed.map(([a, b]) => {
            const name = window.FRAME_COLOR_LABELS[a.styleClass] || plain(a.label || '') || 'A phase';
            return `${name} ${isEmpty(a.duration) ? '' : `${a.duration} to `}${frames(b)}`;
        }).join('. ');
    }

    // A move's variants and the variants inside them, each without the ones it holds.
    function flatVariants(variants, above = '') {
        return Object.entries(variants || {}).filter(([, variant]) => isObject(variant)).flatMap(([id, variant]) => {
            const label = above + (plain(variant.label) || id);
            return [{ ...variant, label, variants: undefined }, ...flatVariants(variant.variants, `${label}, `)];
        });
    }

    const variantWords = (before, after) => namedWords('Variants', flatVariants(before), flatVariants(after), variant => variant.label, (label, a, b) =>
        (same(a.bars, b.bars) ? `Variant ${label} changed` : `Variant ${label}: ${barWords(a.bars, b.bars)}`));

    const accoladeNames = ids => (ids || []).map(id => (window.ACCOLADES.find(a => a.id === id) || { name: id }).name);

    // The fields with a telling of their own, by their stored name.
    const FIELD_WORDS = {
        stats: statWords,
        bars: barWords,
        variants: variantWords,
        accolades: (before, after) => listWords('Accolades', accoladeNames(before), accoladeNames(after)),
        tier: (before, after) => valueWords('Tier', ...[before, after].map(tier => tier && window.resolveMatchupTier(tier).id)),
        ...Object.fromEntries(['quality', 'completeness'].map(kind => [kind, (before, after) =>
            valueWords(fieldName(kind), ...[before, after].map(id => (id && (window.PAGE_BADGES[kind][id] || { name: id }).name) || 'None'))])),
    };

    function fieldWords(field, before, after) {
        if (FIELD_WORDS[field]) return FIELD_WORDS[field](before, after);
        const name = fieldName(field);
        if (WHOLE.includes(field)) return `${name} ${verb(before, after)}`;
        const both = [before, after].flatMap(side => (Array.isArray(side) ? side : []));
        if (both.length && both.every(isBlock)) return blocksWords(name, before, after);
        if (both.length && both.every(item => typeof item === 'string')) return listWords(name, before, after);
        if (both.length) {
            const nameOf = item => plain((item && (item.name || item.label || item.word || item.title)) || 'Unnamed');
            return both.every(isObject) ? namedWords(name, before, after, nameOf) : `${name} changed`;
        }
        if (isObject(before) || isObject(after)) return objectWords(before, after);
        return valueWords(name, before, after);
    }

    // Every field two versions of one thing do not share, in the order it keeps them, the long text last.
    function objectWords(before, after, skip = []) {
        const [old, now] = [before || {}, after || {}];
        const fields = [...new Set([...Object.keys(now), ...Object.keys(old)])];
        return fields.filter(field => !LONG.includes(field)).concat(LONG.filter(field => fields.includes(field)))
            .filter(field => !UNSEEN.includes(field) && !skip.includes(field) && !same(old[field], now[field]))
            .map(field => fieldWords(field, old[field], now[field])).filter(Boolean).join('. ');
    }

    const entryIn = (list, field, key) => (Array.isArray(list) ? list : []).find(entry => entry && entry[field] === key);

    // What the page has now where a change goes, and how the difference is told. A scope with
    // nothing here is a whole value under its own name.
    function livePart(scope, key, desc, frame) {
        if (scope === 'move') {
            const [category, id] = key.split('::');
            const live = entryIn(frame[category], 'id', id);
            const notes = (desc.moveStrategies || {})[id];
            // A half the change leaves out is the page's own (moveDeltaPayload).
            return {
                live: live && { ...live, desc_data: notes },
                sent: p => ({ ...('frame_data' in p ? p.frame_data : live), desc_data: 'desc_data' in p ? p.desc_data : notes }),
            };
        }
        if (scope === 'extra') return { live: entryIn(desc.extras, 'title', key) };
        if (scope === 'gallery_item') return { live: entryIn(desc.items, 'name', key) };
        if (scope === 'system_section') return { live: (window.indexSystemSections(desc).find(s => s.key === key) || {}).section };
        if (scope === 'system_tab') {
            const order = window.indexSystemSections(desc).filter(s => s.tabKey === key).map(s => s.secKey);
            return {
                live: window.findSystemTab(desc, key),
                tell: (a, b) => [objectWords(a, b, ['sections', 'tiers', 'changelog', 'order']),
                    b.order && !same(b.order, order) ? 'Sections added, removed or moved' : ''].filter(Boolean).join('. '),
            };
        }
        if (scope === 'tierlist_tiers' || scope === 'tierlist_changelog') return { live: (window.findSystemTab(desc, key) || {})[scope.slice('tierlist_'.length)], tell: () => 'Changed' };
        if (scope === 'clipInputs') return { live: (desc.clipInputs || {})[key], tell: (a, b) => counted('input', leftOver(a, b)) };
        if (scope === 'modes') return { live: frame.modes };
        const keyed = window.getKeyedSectionByScope(scope);
        if (keyed) {
            const unit = (window.getKeyedSectionsForTab(keyed.tab).find(s => s.unitNoun) || {}).unitNoun || 'Row';
            return {
                live: entryIn(desc[keyed.field], keyed.keyField, key),
                tell: (a, b) => [objectWords(a, b, [keyed.rowsField]),
                    keyed.rowsField && !same(a[keyed.rowsField], b[keyed.rowsField]) ? rowWords(unit, a[keyed.rowsField], b[keyed.rowsField]) : ''].filter(Boolean).join('. '),
            };
        }
        const fixed = window.FIXED_BLOCK_SECTIONS.find(s => s.scope === scope);
        const field = fixed ? fixed.field : { tool_config: 'tool', gallery_intro: 'intro' }[scope] || scope;
        return { live: desc[field], tell: (a, b) => (isObject(a) || isObject(b) ? objectWords(a, b) : fieldWords('content', a, b)) };
    }

    const rowWords = (unit, before, after) => counted(unit.toLowerCase(), leftOver(before, after)) || `${unit} order changed`;

    /**
     * One change of a submission in words, against the page as it is now.
     * @since v1.4
     * @param {Object} edit { scope, key, payload } as the submission stores it
     * @param {Object} page { desc, frame } of the live page, whole
     * @returns {string} sentences, never empty
     */
    window.changeWords = function (edit, page) {
        const { modeId, scope, key } = window.unwrapModeDelta(edit.scope, edit.key);
        if (scope === 'order' || scope === 'system_tab_order') return 'Order changed.';
        if (!scope || scope === 'system_data') return 'Sent again as a whole.';
        const ofState = data => (modeId && !window.isBaseMode(modeId) ? ((data || {}).modeData || {})[modeId] : data) || {};
        const { live, sent = p => p, tell = (a, b) => (isObject(b) ? objectWords(a, b) : fieldWords(scope, a, b)) } =
            livePart(scope, String(key === null || key === undefined ? '' : key), ofState(page.desc), ofState(page.frame));
        if (isEmpty(edit.payload)) return isEmpty(live) ? 'Already gone from the page.' : 'Removed.';
        if (isEmpty(live)) return 'Added.';
        const now = sent(edit.payload);
        return `${same(live, now) ? 'The page already says this' : tell(live, now) || 'Small changes'}.`;
    };

    const make = (tag, className, text) => {
        const el = document.createElement(tag);
        if (className) el.className = className;
        if (text) el.textContent = text;
        return el;
    };

    // A card's parts under the tab each is on, in the order they were sent, with what
    // changes in each when there is a page to compare with.
    function partsEls(edits, page, compare) {
        const groups = new Map();
        edits.forEach((edit) => {
            const { group, name } = window.partOfPage(edit.scope, edit.key, page, edit.payload);
            if (!groups.has(group)) groups.set(group, make(compare ? 'dl' : 'ul', 'submission-changes-parts'));
            groups.get(group).append(...(compare ? [make('dt', '', plain(name)), make('dd', '', window.changeWords(edit, page))] : [make('li', '', plain(name))]));
        });
        return [...groups].flatMap(([group, items]) => [make('h4', 'submission-changes-tab', group), items]);
    }

    /**
     * Fills the list under a card's WHAT CHANGED.
     * @since v1.4
     * @param {Object} rev the submission
     * @param {Array} edits its changes, { scope, key, payload } each
     * @param {boolean} waiting whether it is still in the queue: only then is it compared
     *   with the live page. What the page was before a closed one is kept for staff alone,
     *   so that one names its parts, and an approved one says where the versions are.
     * @returns {Promise<boolean>} false when the page could not be read, and the list says so
     */
    window.fillSubmissionChanges = async function (rev, edits, waiting, list) {
        const [{ data, error }] = await Promise.all([
            window.supabaseClient.from('page_data').select('desc_data, frame_data').eq('page_id', rev.page_id).maybeSingle(),
            window.loadSiteFile('js/editor/blocks/block-types.js'), window.loadSiteFile('js/pages/core/page_banners.js'),
        ]);
        const page = { desc: (data && data.desc_data) || {}, frame: (data && data.frame_data) || {} };
        const els = partsEls(edits, page, waiting && !error);
        if (error) els.push(make('p', 'ticket-thread-status', `Could not read the page to compare with: ${error.message}. Close this and open it again to retry.`));
        if (rev.status === 'approved') {
            const link = make('a', 'submission-changes-history', 'See this page\'s versions in History →');
            link.href = `history.html?page=${encodeURIComponent(rev.page_id)}`;
            els.push(link);
        }
        list.replaceChildren(...els);
        return !error;
    };
})();
