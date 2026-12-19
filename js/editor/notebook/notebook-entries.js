/**
 * The notebook editor's entries: a matchup, a Counterplay or Starter Guide topic, a
 * Changelog Card, a Combos or Techs group, a Combo List or Tech List table, a custom
 * tab, a Gallery item, a system page's section, a gallery page's item. Each entry's
 * heading is a cell of its own, which opens into its fields with the entry's tools
 * on its top edge, and the Blocks under it stay cells of the notebook (notebook.js),
 * which loads first and calls these. Also the Adds for Block lists the reader draws
 * nothing for while empty, and which entries a phone starts folded.
 * @since v1.3
 * @touches window.currentEditorDescData (written directly; the Gallery and the
 *   Changelog are the character's on every state, isCharacterWideTab), drawMatchupEntry,
 *   drawKeyedEntry, documentGroupHeading, drawMatchupsTab, drawKeyedTab,
 *   renderDocumentTab, renderComboListTable and drawOverviewExtras (page_render.js),
 *   getKeyedSections, getDocumentSections and getDocumentTabIds (character_tabs.js),
 *   newEntryData, offeredMatchupTiers and initChangeListEditor (editor-tabs.js),
 *   characterGalleryCard and
 *   renderCharacterGalleryTab (page_render.js), openMediaItemModal (editor-gallery.js),
 *   desc_data.tabs[].sections with drawSystemTab (page_render.js) and
 *   newSystemSection (editor-system.js), desc_data.items with renderGalleryPage
 *   (gallery.js), window.notebookParts
 * @watch an entry's heading is the reader's own element, marked, never wrapped.
 *   Adding, moving or deleting an entry draws its tab again; an entry's Blocks are
 *   found through the box the reader drew, by the entry's place in its tab. A table
 *   has rows rather than Blocks (notebook-tables.js marks them).
 * @see docs/notebook-editor.md
 */
(function () {
    'use strict';

    const nb = window.notebookParts;
    const {
        byId, pageKind, isSystem, isCharacter, data, characterData, make, tool, doneButton, addRow, blockSections, sectionByKey, withCells,
        dropStrayCells, drawList, bindSection, refreshTabFooter, hydrate, closeAny, recordChange,
    } = nb;

    // The lists of named entries the notebook edits, each drawn by the reader as a
    // heading and the Blocks under it. `shape` says where the heading is: at the top of
    // its card (`card`), at the top of the entry's own Block list (`list`, a custom
    // tab), or a heading of its own, with the entry's Blocks after it (`heading`, a
    // Combos or Techs group). The words are the current editor's.
    function entryKinds() {
        if (isSystem()) return sectionKinds();
        if (pageKind() === 'gallery') return [galleryPageKind()];
        if (!isCharacter()) return [];
        const d = data();
        // The Gallery and the Changelog are the character's, the same on every state.
        const mine = characterData();
        const descOf = (tab) => (window.isCharacterWideTab(tab) ? mine : d);
        const tabBox = (tab) => byId(`tab-${tab}`);
        const under = (tab, selector) => {
            const box = tabBox(tab);
            return box ? Array.from(box.querySelectorAll(selector)) : [];
        };
        const kind = (k) => {
            const from = descOf(k.tab);
            return {
                desc: from,
                list: () => from[k.field],
                own: () => (Array.isArray(from[k.field]) ? from[k.field] : (from[k.field] = [])),
                ...k,
            };
        };
        const card = (k, drawEntry) => kind({
            shape: 'card', drawEntry,
            units: () => under(k.tab, ':scope > section.wiki-section:not(.combo-intro)'),
            head: (unit) => unit.querySelector(':scope > .card-header-flex'),
            box: (unit) => unit.querySelector(':scope > div[id]'),
            redrawBlocks: (i) => redrawEntry(kinds.find(x => x.field === k.field), i),
            ...k,
        });
        const kinds = [
            kind({
                field: 'extras', tab: 'overview', noun: 'Custom Tab', shape: 'list',
                fields: [{ key: 'title', label: 'Custom Tab Name', placeholder: 'Custom Tab Name' }],
                deleteQuestion: 'Delete this custom tab and all its contents?',
                units: () => under('overview', ':scope > [id^="overview-extra-"]'),
                head: (unit) => unit.querySelector(':scope > section > h3.strategy-title, :scope > .wiki-section-empty'),
                body: (unit) => unit.querySelector(':scope > section > div'),
                drawTab: () => {
                    under('overview', ':scope > [id^="overview-extra-"]').forEach(el => el.remove());
                    window.drawOverviewExtras(tabBox('overview'), d.extras);
                },
            }),
            card({
                field: 'matchups', tab: 'matchups', noun: 'Matchup', context: 'matchup',
                fields: [
                    { key: 'opponent', label: 'Opponent Name', placeholder: 'e.g. Gojo' },
                    { key: 'tier', label: 'Difficulty Tier', options: (entry) => {
                        const { current, offered } = window.offeredMatchupTiers(entry.tier);
                        return { values: offered.map(t => t.id), value: current.id };
                    } },
                ],
                deleteQuestion: 'Delete this entire matchup?',
                drawTab: () => window.drawMatchupsTab(d),
            }, (entry, put) => window.drawMatchupEntry(entry, put)),
            ...window.getKeyedSections().filter(s => !s.customRenderer).map(s => card({
                field: s.field, tab: s.tab, noun: s.entryLabel, context: s.tab,
                intro: window.getTabIntro(s.tab), newestFirst: s.newestFirst === true,
                fields: [{ key: s.keyField, label: s.keyLabel || `${s.entryLabel} Name`, placeholder: s.placeholder || 'e.g. Dealing with M1s' }]
                    .concat(s.metaField ? [{ key: s.metaField, label: capital(s.metaLabel || s.metaField), options: (entry) => {
                        const values = Object.keys(s.metaColors || {});
                        const value = entry[s.metaField] || '';
                        return { values: !value || values.includes(value) ? values : [value, ...values], value };
                    } }] : [])
                    .concat(s.changesField ? [{ key: s.changesField, type: 'form',
                        mount: (host, entry) => window.initChangeListEditor(host, entry, s.changesField, { mode: 'cell', onChange: () => recordChange() }) }] : []),
                deleteQuestion: `Delete this entire ${s.entryLabel.toLowerCase()}?`,
                drawTab: () => window.drawKeyedTab(s, descOf(s.tab)),
            }, (entry, put) => window.drawKeyedEntry(s, entry, put))),
            ...window.getDocumentTabIds().map(id => {
                const { intro, groups } = window.getDocumentSections(id);
                return kind({
                    field: groups.field, tab: id, noun: groups.entryLabel, context: id, shape: 'heading', intro,
                    fields: [{ key: groups.keyField, label: 'Group Title', placeholder: 'e.g. True Combos' }],
                    deleteQuestion: 'Delete this group and everything in it?',
                    units: () => under(id, `:scope > h3.combo-group-title, :scope > .nb-open[data-nb-unit="${groups.field}"]`),
                    head: (unit) => unit,
                    box: (unit) => unit.nextElementSibling,
                    drawHead: (entry) => window.documentGroupHeading(groups, entry),
                    drawTab: () => window.renderDocumentTab(id, d),
                    redrawBlocks: () => drawEntryTab(kinds.find(x => x.field === groups.field)),
                });
            }),
            // A Combo List or Tech List table: its name is its heading and its rows are
            // cells of their own (notebook-tables.js). It holds no Blocks.
            ...window.getDocumentTabIds().map(id => window.getDocumentSections(id).list).filter(Boolean).map(list => card({
                field: list.field, tab: list.tab, noun: list.entryNoun, rows: list,
                fields: [{ key: list.keyField, label: `${list.entryNoun} Name`, placeholder: 'e.g. M1 Starters' }],
                deleteQuestion: `Delete this ${list.entryNoun.toLowerCase()} and everything in it?`,
                units: () => under(list.tab, ':scope > .combo-list-section > section.combo-list-table'),
                box: (unit) => unit.querySelector(':scope > .combo-table-scroll, :scope > .empty-notes-msg'),
                // An empty list's Add goes where the reader would draw it: last, before the credits.
                addBefore: ':scope > .tab-contributors-footer',
                drawTab: () => window.renderDocumentTab(list.tab, d),
            }, (entry, put) => put(window.renderComboListTable(entry || {}, { ...list, __columns: nb.tableColumns(list) })))),
            // A character's Gallery: each item's card is its heading, a cell in the grid that
            // opens into its name and note, and a new one comes through today's upload dialog.
            kind({
                field: 'gallery', tab: 'gallery', noun: 'Media', shape: 'item',
                fields: MEDIA_FIELDS,
                deleteQuestion: (entry) => `Remove "${entry.name || 'this item'}" from this character's gallery?`,
                units: () => under('gallery', ':scope > .gallery-grid > figure.gallery-card, :scope > .gallery-grid > .nb-open[data-nb-unit="gallery"]'),
                grid: () => under('gallery', ':scope > .gallery-grid')[0],
                head: (unit) => unit,
                box: () => null,
                drawHead: (entry) => window.characterGalleryCard(entry),
                drawTab: () => window.renderCharacterGalleryTab(mine),
                // The reader draws a page's Gallery once, so the notebook draws it whenever it
                // draws the page again.
                drawnOnce: true,
                add: (place) => window.openMediaItemModal({ items: () => mine.gallery || [], onAdd: place }),
            }),
        ];
        return kinds;
    }

    // A media item's fields, in a character's Gallery and on a gallery page.
    const MEDIA_FIELDS = [
        { key: 'name', label: 'Name', placeholder: 'Name' },
        { key: 'note', label: 'Note', placeholder: 'Note (optional)' },
    ];

    // A gallery page's item also has tags, ticked from the fixed list (GALLERY_TAGS,
    // gallery.js) and stored in its order.
    const GALLERY_PAGE_FIELDS = [...MEDIA_FIELDS, {
        key: 'tags', label: 'Tags', type: 'tags', choices: () => window.GALLERY_TAGS || [],
        read: (box) => Array.from(box.closest('[data-nb-tags]').querySelectorAll('input:checked')).map(b => b.value),
    }];

    // A gallery page's items, as the character's Gallery items are, in the page's own
    // grid, which has no tab around it. The page is drawn again after a change.
    function galleryPageKind() {
        const d = data();
        const shell = () => document.querySelector('.main-content-area > .gallery-shell');
        return {
            field: 'items', tab: 'gallery-page', noun: 'Item', shape: 'item',
            list: () => d.items,
            own: () => (Array.isArray(d.items) ? d.items : (d.items = [])),
            fields: GALLERY_PAGE_FIELDS,
            deleteQuestion: (entry) => `Remove "${entry.name || 'this item'}" from the gallery?`,
            tabBox: shell,
            units: () => {
                const grid = byId('gallery-grid');
                return grid ? Array.from(grid.querySelectorAll(':scope > figure.gallery-card, :scope > .nb-open[data-nb-unit="items"]')) : [];
            },
            grid: () => byId('gallery-grid'),
            head: (unit) => unit,
            box: () => null,
            drawHead: (entry) => window.characterGalleryCard(entry),
            drawTab: () => window.renderGalleryPage(window.currentEditorCharId),
            add: (place) => window.openMediaItemModal({ items: () => d.items || [], onAdd: place }),
        };
    }

    // The element an entry tab is drawn in: its tab's box, or the kind's own.
    const tabOf = (kind) => (kind.tabBox ? kind.tabBox() : byId(`tab-${kind.tab}`));

    // A system page's sections, one list per tab: each section's title is its heading,
    // at the top of its box, and its Blocks are the notebook's (blockSections). Drawing
    // the page writes an older layout name's width, alignment and row into the section
    // (drawSystemTab), so its fields read them as stored.
    const SECTION_FIELDS = [
        { key: 'sectionTitle', label: 'Section Title (Header)', placeholder: 'Section Title' },
        {
            key: 'width', label: 'Width (%)', type: 'number', attrs: { min: '10', max: '100', step: '5' },
            read: (input) => parseFloat(input.value) || 100,
        },
        { key: 'alignment', label: 'Alignment', options: (section) => ({
            values: ['left', 'center', 'right'], labels: ['Left', 'Center', 'Right'], value: section.alignment || 'left',
        }) },
        { key: 'forceBreak', label: 'Force New Row (Cut Down)', type: 'checkbox', read: (input) => input.checked },
    ];

    function sectionKinds() {
        return (data().tabs || []).map((tab, t) => ({
            field: `sections-${t}`, tab: tab.tabId, noun: 'Section', shape: 'card',
            list: () => tab.sections,
            own: () => (Array.isArray(tab.sections) ? tab.sections : (tab.sections = [])),
            fields: SECTION_FIELDS,
            deleteQuestion: 'Delete this section and all its blocks?',
            units: () => {
                const box = byId(`tab-${tab.tabId}`);
                return box ? Array.from(box.querySelectorAll(':scope > section.system-content-grid-section')) : [];
            },
            head: (unit) => unit.querySelector(':scope > h2.section-title'),
            box: (unit) => unit.querySelector(':scope > div[id]'),
            add: (place) => place(window.newSystemSection()),
            // A section's width and row place the sections after it too.
            redrawsTab: true,
            startsShown: true,
            drawTab: () => window.drawSystemTab(byId(`tab-${tab.tabId}`), tab),
        }));
    }

    const kindByField = (field) => entryKinds().find(k => k.field === field) || null;
    const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);
    // A heading open in place: { kind, index, form, head, original }.
    let headOpen = null;
    // On a phone each entry starts as its heading alone, until it is shown or folded by
    // hand. A system page's sections are the page itself, so they start shown there too.
    const phone = window.matchMedia('(max-width: 640px)');
    phone.addEventListener('change', () => entryKinds().forEach(markEntries));

    // Marks each entry's heading as a cell, numbers the entries, draws each one's fold
    // button, and gives an empty list its Add.
    function markEntries(kind) {
        const tab = tabOf(kind);
        if (!tab) return;
        tab.querySelectorAll(`:scope > [data-nb-entry-row="${kind.field}"]`).forEach(row => row.remove());
        const list = kind.list() || [];
        const units = kind.units();
        if (units.length !== list.length) {
            console.warn(`[Notebook] ${kind.field}: ${units.length} entries drawn for ${list.length}; left as drawn.`);
            return;
        }
        units.forEach((unit, i) => {
            unit.dataset.nbUnit = kind.field;
            unit.dataset.nbIndex = String(i);
            if (kind.rows) nb.markRows(kind, unit, i);
            if (unit.matches('.nb-open') || unit.querySelector('.nb-head.nb-open')) return;
            let head = kind.head(unit);
            if (!head) {
                // A custom tab with no title, whose list the reader draws without one.
                head = make('div', { class: 'nb-head-blank' }, `${kind.noun} with no name`);
                unit.prepend(head);
            }
            head.classList.add('nb-head');
            head.setAttribute('tabindex', '0');
            head.dataset.nbEntries = kind.field;
            head.dataset.nbEntry = String(i);
            paintFold(kind, unit, head, list[i]);
        });
        // A grid of items always ends with its Add, where a new one goes.
        const grid = kind.grid && kind.grid();
        if (grid) {
            grid.querySelectorAll(':scope > .nb-add-tile').forEach(tile => tile.remove());
            const tile = entryAddRow(kind, `+ Add ${kind.noun}`);
            tile.className = 'nb-add-tile';
            grid.appendChild(tile);
            return;
        }
        if (list.length) return;
        // Where the reader would draw the first: before the Combo List and the credits.
        const row = entryAddRow(kind, `+ Add ${kind.noun}`);
        row.dataset.nbEntryRow = kind.field;
        const next = tab.querySelector(kind.addBefore || ':scope > .combo-list-section, :scope > .tab-contributors-footer');
        if (next) next.before(row);
        else tab.appendChild(row);
    }

    function entryAddRow(kind, label) {
        const row = make('div', { class: 'nb-add-row' });
        row.appendChild(make('button', { type: 'button', class: 'btn-sys btn-sys-green nb-add-btn', 'data-nb-add-entry': kind.field }, label));
        return row;
    }

    // The arrow in an entry's heading, which folds the entry to it. A Gallery item is its
    // picture, with nothing under it to fold.
    function paintFold(kind, unit, head, entry) {
        if (!(kind.shape === 'list' ? kind.body(unit) : kind.box(unit))) return;
        unit.dataset.nbShape = kind.shape;
        nb.dressFold(unit, entry, kind.noun.toLowerCase(), { host: head, startsShut: phone.matches && kind.startsShown !== true });
    }

    function findHead(kind, index) {
        const unit = kind.units()[index];
        if (!unit) return null;
        return unit.matches('.nb-head') ? unit : unit.querySelector('.nb-head');
    }

    // The heading's fields: an input, a dropdown of the values on offer, a box to
    // tick, or a box for each of a list of tags. `read` turns what was typed into what
    // is stored.
    function headField(field, entry) {
        const id = `nb-head-${field.key}`;
        const wrap = make('div', { class: 'nb-head-field' });
        // A form of its own (a change list), drawn once the heading is in the page.
        if (field.type === 'form') {
            wrap.classList.add('nb-head-field-wide', 'nb-form-fields');
            wrap.dataset.nbMount = field.key;
            return wrap;
        }
        const value = entry[field.key];
        if (field.type === 'tags') {
            const group = make('fieldset', { class: 'nb-head-tags', 'data-nb-tags': field.key });
            group.appendChild(make('legend', { class: 'editor-field-label-sm' }, field.label));
            const picked = Array.isArray(value) ? value : [];
            field.choices().forEach(tag => {
                const label = make('label', { class: 'nb-head-tag' });
                const box = make('input', { type: 'checkbox', value: tag, 'data-nb-field': field.key });
                box.checked = picked.includes(tag);
                label.append(box, tag);
                group.appendChild(label);
            });
            wrap.classList.add('nb-head-field-wide');
            wrap.appendChild(group);
            return wrap;
        }
        if (field.type === 'checkbox') {
            const label = make('label', { for: id, class: 'editor-field-label-sm nb-head-check' });
            const box = make('input', { id, type: 'checkbox', 'data-nb-field': field.key });
            box.checked = !!value;
            label.append(box, field.label);
            wrap.appendChild(label);
            return wrap;
        }
        wrap.appendChild(make('label', { for: id, class: 'editor-field-label-sm' }, field.label));
        if (field.options) {
            const { values, labels, value: picked } = field.options(entry);
            const select = make('select', { id, class: 'editor-select', 'data-nb-field': field.key });
            values.forEach((v, i) => select.appendChild(make('option', { value: v }, labels ? labels[i] : v)));
            select.value = picked;
            wrap.appendChild(select);
        } else {
            const input = make('input', {
                id, type: field.type || 'text', class: 'editor-input', 'data-nb-field': field.key, ...(field.attrs || {}),
            });
            if (field.placeholder) input.placeholder = field.placeholder;
            input.value = value == null ? '' : String(value);
            wrap.appendChild(input);
        }
        return wrap;
    }

    function openHead(head, focusTool = null) {
        const kind = kindByField(head.dataset.nbEntries);
        const index = Number(head.dataset.nbEntry);
        if (!kind || !(kind.list() || [])[index]) return;
        closeAny();
        // Closing what was open can draw this entry again.
        const shown = findHead(kind, index);
        const entry = kind.list()[index];
        if (!shown || !entry) return;
        nb.unfold(entry);
        paintFold(kind, kind.units()[index], shown, entry);

        const noun = kind.noun.toLowerCase();
        const form = make('div', { class: 'nb-head nb-open', 'data-nb-entries': kind.field, 'data-nb-entry': String(index) });
        if (shown.dataset.nbUnit) Object.assign(form.dataset, { nbUnit: kind.field, nbIndex: String(index), nbShape: kind.shape });
        const tools = make('div', { class: 'nb-tools', role: 'toolbar', 'aria-label': `This ${noun}` });
        tools.append(
            tool('drag', '⠿', `Drag this ${noun} to another place`),
            tool('up', '▲', 'Move up'),
            tool('down', '▼', 'Move down'),
            tool('delete', '✖', `Delete this ${noun}`),
            doneButton());
        const fields = make('div', { class: 'nb-head-fields' });
        kind.fields.forEach(f => fields.appendChild(headField(f, entry)));
        form.append(tools, fields);
        // Under the entry's Blocks: the new one goes after the whole entry.
        const unit = kind.units()[index];
        const addRow = entryAddRow(kind, `+ Add ${kind.noun} here`);
        // Over the entry where the newest comes first.
        if (kind.newestFirst) unit.prepend(addRow);
        else if (kind.shape === 'heading') kind.box(unit).after(addRow);
        else if (kind.shape === 'item') form.appendChild(addRow);
        else unit.appendChild(addRow);
        shown.replaceWith(form);
        headOpen = { kind, index, form, head: shown, addRow, original: JSON.stringify(entry) };
        kind.fields.filter(f => f.mount).forEach(f => f.mount(form.querySelector(`[data-nb-mount="${f.key}"]`), entry));

        const target = focusTool ? form.querySelector(`[data-nb-tool="${focusTool}"]`) : form.querySelector('[data-nb-field]');
        if (target) target.focus({ preventScroll: true });
        form.scrollIntoView({ block: 'nearest' });
    }

    // Draws the heading again from the entry. Returns the heading shown.
    function closeHead() {
        if (!headOpen) return null;
        const { kind, index, form, head, addRow, original } = headOpen;
        headOpen = null;
        addRow.remove();
        const entry = (kind.list() || [])[index];
        if (!entry || JSON.stringify(entry) === original) {
            form.replaceWith(head);
            return head;
        }
        if (kind.redrawsTab) {
            drawEntryTab(kind);
        } else if (kind.rows || (kind.shape === 'card' && !(entry.content || []).length)) {
            // No Blocks to keep: drawn again whole.
            redrawEntry(kind, index);
        } else if (kind.shape === 'card') {
            // A new card, keeping the old one's Blocks: the box takes the new card's id,
            // which follows the entry's name.
            const unit = form.closest('[data-nb-unit]');
            const oldBox = kind.box(unit);
            let card = null;
            kind.drawEntry({ ...entry, content: [] }, (fresh) => { unit.replaceWith(fresh); card = fresh; });
            const freshBox = kind.box(card);
            oldBox.id = freshBox.id;
            freshBox.replaceWith(oldBox);
        } else if (kind.shape === 'heading' || kind.shape === 'item') {
            const fresh = kind.drawHead(entry);
            form.replaceWith(fresh);
            hydrate(fresh);
        } else {
            form.replaceWith(head);
            drawList(sectionByKey(`extra-${index}`));
        }
        markEntries(kind);
        recordChange();
        return findHead(kind, index);
    }

    function onHeadInput(e) {
        const key = e.target.getAttribute && e.target.getAttribute('data-nb-field');
        if (!key || !headOpen || !headOpen.form.contains(e.target)) return;
        const entry = (headOpen.kind.list() || [])[headOpen.index];
        const field = headOpen.kind.fields.find(f => f.key === key);
        if (entry) entry[key] = field && field.read ? field.read(e.target) : e.target.value;
    }

    // One entry again, Blocks and all, for a change its cells cannot carry.
    function redrawEntry(kind, index) {
        const unit = kind.units()[index];
        const entry = (kind.list() || [])[index];
        if (!unit || !entry) return false;
        let card = null;
        withCells(() => kind.drawEntry(entry, (fresh) => { unit.replaceWith(fresh); card = fresh; }));
        if (typeof window.applyInternalStyling === 'function') window.applyInternalStyling();
        if (typeof window.renderMathIfAny === 'function') window.renderMathIfAny(card);
        blockSections().filter(s => s.key === `${kind.field}-${index}`).forEach(bindSection);
        markEntries(kind);
        return true;
    }

    // An entry's tab again, as the reader draws it, after an entry is added, moved or
    // deleted.
    function drawEntryTab(kind) {
        const tabEl = `tab-${kind.tab}`;
        if (!tabOf(kind)) return true;
        withCells(() => kind.drawTab());
        // Drawn again, a gallery page is a new element.
        const box = tabOf(kind);
        dropStrayCells(box);
        if (typeof window.applyInternalStyling === 'function') window.applyInternalStyling();
        if (typeof window.renderMathIfAny === 'function') window.renderMathIfAny(box);
        blockSections().filter(s => s.tabEl === tabEl).forEach(bindSection);
        entryKinds().filter(k => k.tab === kind.tab).forEach(markEntries);
        markMissingLists();
        refreshTabFooter(tabEl);
        return true;
    }

    // The open entry's tab drawn again with the entry at `index`, open.
    function reopenEntryAt(kind, index, focusTool) {
        headOpen = null;
        recordChange();
        drawEntryTab(kind);
        const head = findHead(kind, index);
        if (head) openHead(head, focusTool);
    }

    function moveEntryBy(step) {
        const { kind, index } = headOpen;
        const list = kind.own();
        const to = index + step;
        if (to < 0 || to >= list.length) return;
        [list[index], list[to]] = [list[to], list[index]];
        reopenEntryAt(kind, to, step < 0 ? 'up' : 'down');
    }

    function dragEntry(e) {
        const { kind, form } = headOpen;
        const unit = form.closest('[data-nb-unit]');
        nb.dragCell(e, unit, () => kind.units(), (from, to) => {
            const list = kind.own();
            list.splice(to, 0, list.splice(from, 1)[0]);
            reopenEntryAt(kind, to, 'drag');
        }, {
            label: () => `${kind.noun}: ${kind.list()[headOpen.index][kind.fields[0].key] || 'no name'}`,
            stillOpen: () => !!headOpen && headOpen.form === form, grid: kind.shape === 'item',
        });
    }

    async function deleteEntry() {
        const { kind, index, form } = headOpen;
        const question = typeof kind.deleteQuestion === 'function' ? kind.deleteQuestion(kind.list()[index]) : kind.deleteQuestion;
        if (!(await window.confirmDelete(question))) return;
        if (!headOpen || headOpen.form !== form) return;
        headOpen = null;
        kind.own().splice(index, 1);
        recordChange();
        drawEntryTab(kind);
    }

    // After the open entry (before it where the newest comes first), or at the end of an
    // empty list, as the current editor adds it, and opened.
    function addEntry(btn) {
        const kind = kindByField(btn.getAttribute('data-nb-add-entry'));
        if (!kind) return;
        const at = headOpen && headOpen.addRow.contains(btn) ? headOpen.index + (kind.newestFirst ? 0 : 1) : (kind.list() || []).length;
        closeAny();
        if (kind.add) kind.add((entry) => placeEntry(kind, at, entry));
        else placeEntry(kind, at, window.newEntryData(kind.field));
    }

    function placeEntry(kind, at, entry) {
        kind.own().splice(at, 0, entry);
        recordChange();
        drawEntryTab(kind);
        const head = findHead(kind, at);
        if (head) openHead(head);
    }

    function onOpenHeadClick(e) {
        const toolBtn = e.target.closest('[data-nb-tool]');
        if (!toolBtn || !headOpen.form.querySelector(':scope > .nb-tools').contains(toolBtn)) return;
        const name = toolBtn.getAttribute('data-nb-tool');
        if (name === 'done') closeHead();
        else if (name === 'up') moveEntryBy(-1);
        else if (name === 'down') moveEntryBy(1);
        else if (name === 'delete') deleteEntry();
    }

    // Escape in the open heading, or its Add row under the entry, closes it and puts
    // the focus on the heading. Returns whether it did.
    function escapeHead(target) {
        if (!headOpen || !(headOpen.form.contains(target) || headOpen.addRow.contains(target))) return false;
        const head = closeHead();
        if (head) head.focus();
        return true;
    }

    // A Block list the reader draws nothing for while it is empty (General Strategy, a
    // tab's introduction) has no box to hold its Add Block, so it gets a row where the
    // reader would draw it.
    function markMissingLists() {
        document.querySelectorAll('.live-preview-pane .nb-add-missing').forEach(row => row.remove());
        if (!isCharacter()) return;
        const first = (tab, selector, row) => {
            const before = tab.querySelector(selector);
            if (before) before.after(row);
            else tab.prepend(row);
        };
        [{ key: 'strategy', tab: 'overview', label: 'General Strategy', after: ':scope > .profile-top-split' }]
            .concat(entryKinds().filter(kind => kind.intro)
                .map(kind => ({ key: kind.intro.field, tab: kind.tab, label: kind.intro.label, after: ':scope > .empty-tab-msg' })))
            .forEach(({ key, tab: id, label, after }) => {
                const tab = byId(`tab-${id}`);
                const section = sectionByKey(key);
                if (!tab || !section || byId(section.containerId)) return;
                const row = addRow('nb-add-row nb-add-missing', `+ Add ${label}`);
                row.querySelector('button').setAttribute('data-nb-add-to', key);
                first(tab, after, row);
            });
    }

    // The heading over a change list, which opens with it: a click on the list opens both.
    function headOver(el) {
        const list = el.closest('.change-list');
        const unit = list && list.closest('[data-nb-unit]');
        return unit ? unit.querySelector(':scope > .nb-head:not(.nb-open)') : null;
    }

    nb.share({
        headOver, entryKinds, kindByField, markEntries, markMissingLists, drawEntryTab, redrawEntry, openHead, closeHead, onOpenHeadClick,
        escapeHead, addEntry, dragEntry, onHeadInput,
        openHeadForm: () => (headOpen ? headOpen.form : null),
    });
})();
