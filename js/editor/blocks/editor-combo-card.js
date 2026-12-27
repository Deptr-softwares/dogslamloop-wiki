/**
 * The Combo Card's Multiple Sections (which section the editor shows, where a
 * field writes, seeding the first section) and the notation style fields of the
 * Combo Block and Combo Card. The Block form (block-forms.js) and the Combos tab's
 * card editor (editor-tabs.js) both call these, so the two editors keep one set
 * of rules.
 * @since v0.19, as part of editor-blocks.js
 * @touches desc_data combo cards and rows (sections, notations), the page's
 *   notation names (currentEditorDescData)
 * @watch a field added to the Combo Card goes in both editors (combo-card.md).
 *   The section on screen is kept by the Block, never stored.
 * @see docs/block-editor.md
 */

// Which section of a Combo Card the editor shows. Keyed by the Block and never
// stored, so readers never get it; UNDO replaces the Blocks and drops it.
const activeCardSection = new WeakMap();

/**
 * The Combo Card section on screen, and setEditorCardSection below.
 * @since v0.19
 */
window.editorCardSectionIndex = function (block) {
    const sections = (block && Array.isArray(block.sections)) ? block.sections : [];
    if (!sections.length) return -1;
    // The section it names may have been removed.
    return Math.max(0, Math.min(activeCardSection.get(block) || 0, sections.length - 1));
};

window.setEditorCardSection = function (block, index) {
    if (block && typeof block === 'object') activeCardSection.set(block, index);
};

/**
 * Where a Combo Card's fields write: the section on screen in Multiple Sections,
 * the card itself otherwise. Any other Block gets itself back.
 * @since v0.19
 */
window.editorCardFieldTarget = function (block) {
    if (!block || block.type !== 'theorybox' || !block.multiSections) return block;
    const at = window.editorCardSectionIndex(block);
    return at < 0 ? block : block.sections[at];
};


// The fields Multiple Sections moves between the card and its first section.
const CARD_TEXT_FIELDS = ['title', 'oneliner', 'difficulty', 'practicality', 'damage', 'video', 'anchor'];

/**
 * Multiple Sections on seeds the first section from the card, and off copies
 * the section on screen back up, so the switch loses nothing on screen. The
 * Combos and Techs card editor calls it too.
 * @since v0.19
 */
function seedCardSections(card, on) {
    if (!card || typeof card !== 'object') return;

    if (on) {
        if (Array.isArray(card.sections) && card.sections.length) return;
        // Empty: an optional override (a short tab name over a long heading), and the
        // reader falls back to the card's title. Seeded from the title, it kept a
        // default like "New Combo" for good.
        const seeded = { label: '' };
        CARD_TEXT_FIELDS.forEach(f => { seeded[f] = card[f] || ''; });
        seeded.sequence = Array.isArray(card.sequence) ? card.sequence.slice() : [];
        // Notation styles travel with the route.
        if (Array.isArray(card.notations) && card.notations.length) {
            seeded.notations = cloneComboNotations(card.notations);
        }
        seeded.content = Array.isArray(card.content) ? card.content : [];
        card.sections = [seeded];
        return;
    }

    const at = window.editorCardSectionIndex(card);
    if (at < 0) return;
    const sec = card.sections[at] || {};
    CARD_TEXT_FIELDS.forEach(f => { card[f] = sec[f] || ''; });
    card.sequence = Array.isArray(sec.sequence) ? sec.sequence.slice() : [];
    if (Array.isArray(sec.notations) && sec.notations.length) card.notations = cloneComboNotations(sec.notations);
    else delete card.notations;
    card.content = Array.isArray(sec.content) ? sec.content : [];
}

function cloneComboNotations(list) {
    return (Array.isArray(list) ? list : []).map(n => ({
        label: String((n && n.label) || ''),
        sequence: (n && Array.isArray(n.sequence)) ? n.sequence.slice() : [],
    }));
}

/** How a step keeps part of itself without its color, under every route an editor types. */
window.COMBO_PLAIN_HINT = 'Type \\ before a key or a move name to leave it without a color: \\1 M1.';

/**
 * A Combo's notation style fields, item.notations = [{ label, sequence }] beside
 * item.sequence. Four surfaces edit them (the Combo Block, the Combo Card, the
 * Combos and Techs card editor, the Combo Row modal), so the markup, the writes
 * and the add and remove rules are here once; each surface decides only which
 * item it edits. `lines` follows the surface's own route field: one step a line,
 * or comma separated on the Combo Block.
 * @since v0.20
 */
window.comboNotationFieldsHTML = function (item, opts) {
    const lines = !!(opts && opts.lines);
    const list = (item && Array.isArray(item.notations)) ? item.notations : [];

    const rows = list.map((n, i) => {
        const steps = Array.isArray(n && n.sequence) ? n.sequence : [];
        const route = lines
            ? `<textarea class="editor-textarea" data-nstyle-route="${i}" rows="3"
                   placeholder="The route in this style, one step per line">${window.escapeHtml(steps.join('\n'))}</textarea>`
            : `<input type="text" class="editor-input" data-nstyle-route="${i}" value="${window.escapeHtml(steps.join(', '))}"
                   placeholder="The route in this style (comma separated)">`;
        return `<div class="nstyle-row" data-nstyle-row="${i}">
                <div class="nstyle-row-head">
                    <input type="text" class="editor-input" data-nstyle-label="${i}" value="${window.escapeHtml((n && n.label) || '')}"
                           placeholder="Style name (e.g. Keyboard)">
                    <button type="button" class="btn-sys btn-sys-red" data-nstyle-remove="${i}"
                            data-tip="Remove this notation style" aria-label="Remove this notation style">&#10006;</button>
                </div>
                ${route}
            </div>`;
    }).join('');

    return `<p class="nstyle-editor-empty">${window.escapeHtml(window.COMBO_PLAIN_HINT)}</p>
        <div class="nstyle-editor">
            <div class="nstyle-editor-label">NOTATION STYLES</div>
            ${rows || '<div class="nstyle-editor-empty">Optional. Readers click the route to switch styles.</div>'}
            <button type="button" class="btn-sys btn-sys-green" data-nstyle-add="1">+ ADD NOTATION STYLE</button>
        </div>`;
};

/**
 * Writes one style field into `item`, true when `el` was one. Runs on every
 * keystroke, so it never re-renders: that would take the caret away.
 * @since v0.20
 */
window.applyComboNotationInput = function (item, el) {
    if (!item || !el) return false;
    const labelAt = el.getAttribute('data-nstyle-label');
    const routeAt = el.getAttribute('data-nstyle-route');
    if (labelAt === null && routeAt === null) return false;

    const at = parseInt(labelAt !== null ? labelAt : routeAt, 10);
    if (!Array.isArray(item.notations) || !item.notations[at]) return true;

    if (labelAt !== null) {
        item.notations[at].label = el.value;
    } else {
        // Blank steps are dropped: a style is new data, with nothing older to match.
        const parts = el.tagName === 'TEXTAREA' ? el.value.split('\n') : el.value.split(',');
        item.notations[at].sequence = parts.map(s => s.trim()).filter(Boolean);
    }
    return true;
};

/**
 * Adds or removes a style from a click on `btn`. Returns the index to focus
 * (the new style's name), -1 after a removal, or null when `btn` was not ours.
 * @since v0.20
 */
window.applyComboNotationClick = function (item, btn) {
    if (!item || !btn) return null;
    if (btn.hasAttribute('data-nstyle-add')) {
        if (!Array.isArray(item.notations)) item.notations = [];
        item.notations.push({ label: '', sequence: [] });
        return item.notations.length - 1;
    }
    if (btn.hasAttribute('data-nstyle-remove')) {
        const at = parseInt(btn.getAttribute('data-nstyle-remove'), 10);
        if (Array.isArray(item.notations)) item.notations.splice(at, 1);
        // An empty list is dropped, so the combo saves as it did before.
        if (Array.isArray(item.notations) && !item.notations.length) delete item.notations;
        return -1;
    }
    return null;
};

window.focusComboNotationField = function (root, at) {
    if (!root || at === null || at < 0) return;
    const field = root.querySelector(`[data-nstyle-label="${at}"]`);
    if (field) field.focus();
};

// The style names this page already uses, under a style name field, most used
// first. A reader's choice follows the name, so "Keyboard" and "KBM" are two
// styles. Counted wherever `notations` appears in the page's data, so a new
// surface is not missed, and only from what renders.
function pageNotationNames() {
    const names = new Map();   // key -> { label, count }
    const seen = new WeakSet();
    const count = (list) => list.forEach(n => {
        const label = String((n && n.label) || '').trim().replace(/\s+/g, ' ');
        const key = window.comboNotationKey(label);
        if (!key) return;
        const entry = names.get(key) || { label, count: 0 };
        entry.count++;
        names.set(key, entry);
    });
    const walk = (node, depth) => {
        if (!node || typeof node !== 'object' || seen.has(node) || depth > 40) return;
        seen.add(node);
        if (Array.isArray(node)) { node.forEach(child => walk(child, depth + 1)); return; }
        const multi = !!node.multiSections && Array.isArray(node.sections) && node.sections.length > 0;
        if (Array.isArray(node.notations) && !multi) count(node.notations);
        Object.keys(node).forEach(key => {
            if (key === 'notations') return;
            if (key === 'sections' && node.type === 'theorybox' && !multi) return;
            walk(node[key], depth + 1);
        });
    };
    walk(window.editorMasterDescData || window.currentEditorDescData, 0);
    return names;
}

function notationNameNote(names, typed) {
    const key = window.comboNotationKey(typed);
    if (!key || !names.length || names.some(n => window.comboNotationKey(n.label) === key)) return '';
    return `No other combo on this page uses "${typed.trim()}". Readers who picked ${names[0].label} won't see it.`;
}

// The other styles' names, for `field`: its own name is in the data too, once.
function showNotationNames(field) {
    const row = field.closest('.nstyle-row');
    // owner.html loads this file without page_render.js.
    if (!row || typeof window.comboNotationKey !== 'function') return;
    const counts = pageNotationNames();
    const own = counts.get(window.comboNotationKey(field.value));
    if (own && --own.count === 0) counts.delete(window.comboNotationKey(field.value));
    const names = [...counts.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));

    const old = row.querySelector('[data-nstyle-names]');
    if (old) old.remove();
    if (!names.length) return;

    const box = document.createElement('div');
    box.className = 'nstyle-names';
    box.setAttribute('data-nstyle-names', '');
    box.innerHTML = `<span class="nstyle-names-label">On this page:</span>${names.map((n, i) => `
            <button type="button" class="nstyle-name-chip" data-nstyle-name="${i}">${window.escapeHtml(n.label)}<span class="nstyle-name-count">${n.count}</span></button>`).join('')}
            <div class="nstyle-names-note" data-nstyle-note></div>`;
    box.notationNames = names;
    const head = row.querySelector('.nstyle-row-head');
    (head || field).insertAdjacentElement('afterend', box);
    box.querySelector('[data-nstyle-note]').textContent = notationNameNote(names, field.value);
}

document.addEventListener('focusin', (e) => {
    if (e.target.matches && e.target.matches('[data-nstyle-label]')) showNotationNames(e.target);
});

// Capture: the Workspace's own handler stops the event at the list.
document.addEventListener('input', (e) => {
    if (!e.target.matches || !e.target.matches('[data-nstyle-label]')) return;
    const box = e.target.closest('.nstyle-row') && e.target.closest('.nstyle-row').querySelector('[data-nstyle-names]');
    if (box) box.querySelector('[data-nstyle-note]').textContent = notationNameNote(box.notationNames, e.target.value);
}, true);

// Put away once focus leaves the name, its remove button and the chips.
document.addEventListener('focusout', (e) => {
    if (!e.target.matches || !e.target.closest('[data-nstyle-label], .nstyle-row-head, [data-nstyle-names]')) return;
    const row = e.target.closest('.nstyle-row');
    const next = e.relatedTarget;
    if (!row || (next && row.contains(next) && next.closest('.nstyle-row-head, [data-nstyle-names]'))) return;
    const box = row.querySelector('[data-nstyle-names]');
    if (box) box.remove();
});

// Through the field's own input handler, so every surface stores it as typing.
document.addEventListener('mousedown', (e) => {
    if (e.target.closest && e.target.closest('.nstyle-name-chip')) e.preventDefault();
});
document.addEventListener('click', (e) => {
    const chip = e.target.closest && e.target.closest('.nstyle-name-chip');
    if (!chip) return;
    const box = chip.closest('[data-nstyle-names]');
    const field = box && box.closest('.nstyle-row').querySelector('[data-nstyle-label]');
    const name = box && box.notationNames[Number(chip.getAttribute('data-nstyle-name'))];
    if (!field || !name) return;
    field.value = name.label;
    field.dispatchEvent(new Event('input', { bubbles: true }));
    field.focus();
});
// Said out loud: the Combos and Techs card editor calls it, and the switch must
// behave the same in both editors.
window.seedCardSections = seedCardSections;

/**
 * A Combo Card's name in a list of cards. With Multiple Sections on, its own
 * title is never shown, so the first section's (the tab a reader lands on).
 * @since v0.20
 */
window.comboCardLabel = function (card, fallbackIndex) {
    const nth = `Card ${(fallbackIndex || 0) + 1}`;
    if (!card || typeof card !== 'object') return nth;

    const sections = Array.isArray(card.sections) ? card.sections : [];
    const source = (card.multiSections && sections.length) ? (sections[0] || {}) : card;

    const steps = Array.isArray(source.sequence) ? source.sequence : [];
    // The heading first: the tab label is a short switcher. The reader's tab row
    // resolves the other way, which is right there.
    return source.title || source.label || steps.join(' > ') || nth;
};
