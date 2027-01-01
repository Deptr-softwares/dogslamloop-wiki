/**
 * The inline text diff and each Block type's diff, shared by the review queue and
 * the editor's diff mode, so the two screens cannot disagree about what a change is.
 * @since v0.20
 * @touches escapeHtml (site_utils.js), the block renderer (page_render.js), CHANGE_LIST
 *   and changeLines (character_tabs.js)
 * @watch the text stays raw and the change boundaries are control-character
 *   markers: the renderer escapes the text once, as it does all content, the
 *   markers pass through escapeHtml untouched, and resolveDiffMarkers then swaps
 *   them for <ins> and <del>. No Block can opt out of escaping. Never put diffed
 *   text in an attribute: the markers would become tags inside it.
 * @see docs/editor.md
 */
(function () {
    // Escape sequences on purpose: the raw control characters are invisible bytes
    // that some tools treat as binary.
    const ADD_OPEN = '\u0011';
    const ADD_CLOSE = '\u0012';
    const DEL_OPEN = '\u0013';
    const DEL_CLOSE = '\u0014';
    const ANY = /[\u0011-\u0014]/g;

    window.DIFF_MARKERS = Object.freeze({
        addOpen: ADD_OPEN, addClose: ADD_CLOSE,
        delOpen: DEL_OPEN, delClose: DEL_CLOSE,
    });

    /**
     * Turns diffTextLCS's markers into <ins> and <del> after the renderer escaped
     * everything around them, once per diff container. The tags are two fixed
     * strings with no contributor value, so a forged marker cannot inject anything.
     */
    window.resolveDiffMarkers = function (el) {
        if (!el || !el.innerHTML) return;
        if (!ANY.test(el.innerHTML)) { ANY.lastIndex = 0; return; }
        ANY.lastIndex = 0;

        el.innerHTML = el.innerHTML
            .split(ADD_OPEN).join('<ins class="diff-add">')
            .split(ADD_CLOSE).join('</ins>')
            .split(DEL_OPEN).join('<del class="diff-del">')
            .split(DEL_CLOSE).join('</del>');
    };

    window.diffTextLCS = function (oldStr, newStr) {
        // Contributor text cannot carry the markers, or a submission could open a tag
        // this never opened. Stripped: they are control characters, nothing real is lost.
        const clean = (s) => String(s || '').replace(ANY, '');
        oldStr = clean(oldStr);
        newStr = clean(newStr);

        if (oldStr === newStr) return newStr;
        if (!oldStr) return `${ADD_OPEN}${newStr}${ADD_CLOSE}`;
        if (!newStr) return `${DEL_OPEN}${oldStr}${DEL_CLOSE}`;

        const a = oldStr.split(/(\s+)/).filter(val => val.length > 0);
        const b = newStr.split(/(\s+)/).filter(val => val.length > 0);
        const matrix = Array(a.length + 1).fill(null).map(() => Array(b.length + 1).fill(0));

        for (let i = 1; i <= a.length; i++) {
            for (let j = 1; j <= b.length; j++) {
                if (a[i - 1] === b[j - 1]) matrix[i][j] = matrix[i - 1][j - 1] + 1;
                else matrix[i][j] = Math.max(matrix[i - 1][j], matrix[i][j - 1]);
            }
        }

        let i = a.length, j = b.length;
        const rawOps = [];

        while (i > 0 || j > 0) {
            if (i > 0 && j > 0 && a[i - 1] === b[j - 1]) {
                rawOps.unshift({ type: 'eq', text: a[i - 1] });
                i--; j--;
            } else if (j > 0 && (i === 0 || matrix[i][j - 1] >= matrix[i - 1][j])) {
                rawOps.unshift({ type: 'ins', text: b[j - 1] });
                j--;
            } else if (i > 0 && (j === 0 || matrix[i][j - 1] < matrix[i - 1][j])) {
                rawOps.unshift({ type: 'del', text: a[i - 1] });
                i--;
            }
        }

        for (let k = 1; k < rawOps.length - 1; k++) {
            if (rawOps[k].type === 'eq' && (!rawOps[k].text.trim() || rawOps[k].text.length === 1)) {
                if (rawOps[k - 1].type !== 'eq' && rawOps[k + 1].type !== 'eq') {
                    rawOps[k].type = 'trivial';
                }
            }
        }

        let finalHtml = '';
        let currentDels = '';
        let currentInss = '';

        const flushEdits = () => {
            if (currentDels) finalHtml += `${DEL_OPEN}${currentDels}${DEL_CLOSE}`;
            if (currentInss) finalHtml += `${ADD_OPEN}${currentInss}${ADD_CLOSE}`;
            currentDels = '';
            currentInss = '';
        };

        for (const op of rawOps) {
            if (op.type === 'eq') {
                flushEdits();
                finalHtml += op.text;
            } else if (op.type === 'del') {
                currentDels += op.text;
            } else if (op.type === 'ins') {
                currentInss += op.text;
            } else if (op.type === 'trivial') {
                currentDels += op.text;
                currentInss += op.text;
            }
        }
        flushEdits();

        return finalHtml;
    };

    /**
     * Every notation style's label and steps, diffed by position like the route
     * beside them. The review queue (admin-preview.js) and the editor's diff
     * (editor-sync.js) both call it, so the two cannot disagree.
     * @since v0.20
     */
    window.diffComboNotations = function (oldList, newList) {
        const before = Array.isArray(oldList) ? oldList : [];
        const after = Array.isArray(newList) ? newList : [];
        const out = [];
        for (let i = 0; i < Math.max(before.length, after.length); i++) {
            const o = before[i] || {};
            const n = after[i] || {};
            const oSteps = Array.isArray(o.sequence) ? o.sequence : [];
            const nSteps = Array.isArray(n.sequence) ? n.sequence : [];
            const steps = [];
            for (let k = 0; k < Math.max(oSteps.length, nSteps.length); k++) {
                steps[k] = window.diffTextLCS(oSteps[k] || '', nSteps[k] || '');
            }
            out.push({ label: window.diffTextLCS(o.label || '', n.label || ''), sequence: steps });
        }
        return out;
    };

    const text = (oldStr, newStr) => window.diffTextLCS(oldStr || '', newStr || '');
    // Position by position, into the copy's own list when it has one.
    const lines = (into, oldList, newList) => {
        const out = into || [];
        for (let j = 0; j < Math.max(oldList.length, newList.length); j++) out[j] = text(oldList[j], newList[j]);
        return out;
    };
    // Lines are diffed as one text and split again, so the renderer draws the line
    // breaks itself: a "<br>" in the text would be escaped and printed. A marker can
    // span a break, as both ends land in the same paragraph.
    const contentText = (b, oldB, newB) => {
        const joined = (B) => (Array.isArray(B.content) ? B.content.join('\n') : (B.content || ''));
        const diffed = window.diffTextLCS(joined(oldB), joined(newB));
        b.content = Array.isArray(oldB.content) || Array.isArray(newB.content) ? diffed.split('\n') : diffed;
    };
    const notations = (into, oldB, newB) => {
        if (oldB.notations || newB.notations) into.notations = window.diffComboNotations(oldB.notations, newB.notations);
    };
    // A Combo Card's own fields, which each of its Multiple Sections tabs holds too.
    // A tab's route is diffed into a new list.
    const cardFields = (into, oldB, newB, tab) => {
        ['title', 'oneliner', 'damage', 'difficulty', 'practicality'].forEach(f => { into[f] = text(oldB[f], newB[f]); });
        into.sequence = lines(tab ? [] : into.sequence, oldB.sequence || [], newB.sequence || []);
        notations(into, oldB, newB);
        into.content = window.diffBlocks(oldB.content || [], newB.content || []);
    };
    const accordion = (b, oldB, newB) => {
        b.title = text(oldB.title, newB.title);
        b.content = window.diffBlocks(oldB.content || [], newB.content || []);
    };

    /**
     * How a change inside each Block type is marked: (b, oldB, newB) writes the
     * diffed text into b, a copy of the new Block (of the old one when it went).
     * null is a type with no text of its own to compare: every type's caption and
     * author credit are diffed after it, in diffBlock.
     * @watch every type in BLOCK_TYPES (block-types.js) has an entry, null or not
     *   (tests/block-types.spec.js)
     */
    window.BLOCK_DIFFS = Object.freeze({
        heading: contentText,
        paragraph: contentText,
        table: (b, oldB, newB) => {
            b.headers = lines(b.headers, oldB.headers || [], newB.headers || []);
            const oldRows = oldB.rows || [];
            const newRows = newB.rows || [];
            const rows = b.rows || [];
            for (let r = 0; r < Math.max(oldRows.length, newRows.length); r++) rows[r] = lines(rows[r], oldRows[r] || [], newRows[r] || []);
            b.rows = rows;
        },
        list: (b, oldB, newB) => { b.items = lines(b.items, oldB.items || [], newB.items || []); },
        // An address is not text: a media Block's caption is diffed with every type's.
        image: null,
        video: null,
        audio: null,
        youtube: null,
        callout: (b, oldB, newB) => {
            contentText(b, oldB, newB);
            b.title = text(oldB.title, newB.title);
        },
        combo: (b, oldB, newB) => {
            b.sequence = lines(b.sequence, oldB.sequence || [], newB.sequence || []);
            b.damage = text(oldB.damage, newB.damage);
            b.note = text(oldB.note, newB.note);
            notations(b, oldB, newB);
        },
        accordion,
        // The accordion's old stored name.
        details: accordion,
        // Without this the card shows unchanged while its route was rewritten.
        theorybox: (b, oldB, newB) => {
            cardFields(b, oldB, newB);
            const oldSecs = oldB.sections || [];
            const newSecs = newB.sections || [];
            if (!Array.isArray(b.sections)) b.sections = [];
            for (let j = 0; j < Math.max(oldSecs.length, newSecs.length); j++) {
                const oSec = oldSecs[j] || {};
                const nSec = newSecs[j] || {};
                if (!b.sections[j]) b.sections[j] = {};
                b.sections[j].label = text(oSec.label, nSec.label);
                cardFields(b.sections[j], oSec, nSec, true);
            }
        },
        // Nests twice: an introduction and one list of Blocks per section.
        sectionedbox: (b, oldB, newB) => {
            b.title = text(oldB.title, newB.title);
            b.intro = window.diffBlocks(oldB.intro || [], newB.intro || []);
            const oldSecs = oldB.sections || [];
            const newSecs = newB.sections || [];
            if (!Array.isArray(b.sections)) b.sections = [];
            for (let j = 0; j < Math.max(oldSecs.length, newSecs.length); j++) {
                const oSec = oldSecs[j] || {};
                const nSec = newSecs[j] || {};
                if (!b.sections[j]) b.sections[j] = {};
                b.sections[j].title = text(oSec.title, nSec.title);
                b.sections[j].content = window.diffBlocks(oSec.content || [], nSec.content || []);
            }
        },
        divider: null,
        // Its credit, diffed with every type's.
        author: null,
        colorswatches: null,
        // Not marked: a person's name is also their picture's alt text, and a marker
        // in an attribute would become a tag inside it.
        collaborator: null,
        // Its ticks are its only fields, and a User page is never reviewed.
        profile: null,
    });

    const diffBlock = (b, oldB, newB) => {
        const own = Object.prototype.hasOwnProperty.call(window.BLOCK_DIFFS, b.type) ? window.BLOCK_DIFFS[b.type] : null;
        if (own) own(b, oldB, newB);
        if (b.caption !== undefined) b.caption = text(oldB.caption, newB.caption);
        if (b.author !== undefined) b.author = text(oldB.author, newB.author);
    };

    /**
     * Two lists of Blocks as one, every change marked, for the renderer to draw:
     * VIEW DIFF (editor-sync.js) and the review queue's preview (admin-preview.js).
     * Paired by position; a Block whose type changed shows as the old one removed
     * and the new one added.
     */
    window.diffBlocks = function (oldArr, newArr) {
        const diffedBlocks = [];
        const maxLen = Math.max((oldArr || []).length, (newArr || []).length);
        for (let i = 0; i < maxLen; i++) {
            const oldB = oldArr[i] || {};
            const newB = newArr[i] || null;
            if (newB && oldB.type && oldB.type !== newB.type) {
                const delB = JSON.parse(JSON.stringify(oldB));
                diffBlock(delB, oldB, {});
                diffedBlocks.push(delB);
                const addB = JSON.parse(JSON.stringify(newB));
                diffBlock(addB, {}, newB);
                diffedBlocks.push(addB);
                continue;
            }
            const b = JSON.parse(JSON.stringify(newB || oldB));
            diffBlock(b, oldB, newB || {});
            diffedBlocks.push(b);
        }
        return diffedBlocks;
    };

    // A change list as Blocks, so its lines are diffed as any list's: each heading with
    // its lines under it, all three once there is a line, as the page draws them.
    const changeListBlocks = (changes) => {
        const lists = window.CHANGE_LIST.map(c => ({ label: c.label, items: window.changeLines(changes, c.field) }));
        if (!lists.some(l => l.items.length)) return [];
        return lists.flatMap(l => [{ type: 'heading', content: l.label }, { type: 'list', items: l.items }]);
    };

    /**
     * A clip's inputs before and after as two lists of lines for diffBlocks, in the order
     * of the clip. A press only one side has stands across from an empty line, since a
     * list is compared line by line: one added at the start would mark every line after it.
     * @since v1.4
     * @returns {Array} [before, after], each Blocks
     */
    window.clipInputBlocks = function (before, after) {
        const line = ([key, start, end]) => `[noauto]${key}: frame ${start}, held ${end - start} frames[/noauto]`;
        const [old, now] = [before, after].map(list => (Array.isArray(list) ? list.filter(Array.isArray) : []));
        const rows = [...new Set(old.concat(now).sort((a, b) => a[1] - b[1]).map(line))];
        return [old, now].map((list) => {
            const has = new Set(list.map(line));
            return [{ type: 'list', items: rows.map(row => (has.has(row) ? row : '')) }];
        });
    };

    const listOf = (items) => (items.length ? [{ type: 'list', items }] : []);
    // [noauto], so a hex like #f00 is not read as a frame count.
    const plainText = (text) => `[noauto]${text}[/noauto]`;

    // Each whole-page field (PAGE_FIELDS, character_tabs.js) in the parts a reviewer reads.
    const PAGE_FIELD_PARTS = {
        pageConfig: (config) => [
            ['Auto-Color Words', listOf(((config && Array.isArray(config.words)) ? config.words : [])
                .filter(w => w && w.word)
                .map(w => `${w.word}: ${plainText((w.colors || []).join(' → '))}`))],
            ['House Style', window.houseStyleBlocks(config && config.houseStyle)],
        ],
        pageBanners: (list) => [
            ['Page Banners', listOf(window.pageBannersOf(list).map(b => plainText(b.kind === 'custom'
                ? `${b.icon} ${b.title} (custom, ${b.tone}): ${b.text}`.trim()
                : `${b.icon} ${b.title} (ready-made)`)))],
        ],
        // Each icon as text draws it, then its name and its address: a new picture under an
        // old name has to show.
        pageIcons: (list) => [['Custom Icons', listOf((Array.isArray(list) ? list : []).filter(icon => icon && icon.name)
            .map(icon => `[icon=${icon.name}] ${plainText(`${icon.name}: ${icon.src}`)}`))]],
        pageBadges: (badges) => {
            const { quality, completeness } = window.pageBadgesOf(badges);
            return [['Page Badges', listOf(badges ? [
                `Quality: ${quality ? quality.name : 'None'}`,
                `Completeness: ${completeness ? completeness.name : 'None'}`,
            ] : [])]];
        },
        pageInfo: (info) => [['Page Info', listOf(info ? [
            `Written for: ${plainText(info.writtenFor || 'None')}`,
            `Frame data checked: ${plainText(info.frameDataChecked || 'None')}`,
        ] : [])]],
    };

    /**
     * A whole-page field before and after, in the parts a reviewer compares. VIEW DIFF's
     * change list (editor-sync.js) and the Overseer's (admin-preview.js) both read it here.
     * @since v1.4
     * @returns {Array} { label, before, after } of each part, its sides Blocks
     */
    window.pageFieldParts = function (field, before, after) {
        const now = PAGE_FIELD_PARTS[field](after);
        return PAGE_FIELD_PARTS[field](before).map(([label, blocks], i) => ({ label, before: blocks, after: now[i][1] }));
    };

    /**
     * Everything an entry of a keyed section (character_tabs.js) holds, in the parts a
     * reviewer compares: its name and dropdown, its change list, and its Blocks or rows.
     * VIEW DIFF's change list (editor-sync.js) and the Overseer's (admin-preview.js)
     * both read an entry through this, so a change to any part shows in both.
     * @since v1.4
     * @param {Object} [entry] nothing for a side that has no such entry
     * @returns {Array} { label, kind, data } of each: kind is 'fields', 'blocks', 'rows'
     *   or 'whole', and both sides of an entry give the same parts in the same order
     */
    window.keyedEntryParts = function (section, entry) {
        const e = entry || {};
        if (section.wholeEntryDiff) return [{ label: '', kind: 'whole', data: entry || null }];
        const fields = { [section.keyField]: e[section.keyField] };
        if (section.metaField) fields[section.metaField] = e[section.metaField];
        const parts = [{ label: 'Metadata', kind: 'fields', data: fields }];
        if (section.changesField) parts.push({ label: 'Change List', kind: 'blocks', data: changeListBlocks(e[section.changesField]) });
        parts.push(section.rowsField
            ? { label: 'Rows', kind: 'rows', data: e[section.rowsField] || [] }
            : { label: 'Notes', kind: 'blocks', data: e.content || [] });
        return parts;
    };
})();
