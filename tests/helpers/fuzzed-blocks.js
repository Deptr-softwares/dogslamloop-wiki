// Every Block type the editor can create, with markup in every text field: the Blocks the
// escaping tests hand to a renderer (tests/block-fuzz-escaping.spec.js, and a User page
// in tests/profile-page.spec.js). fuzzedBlocks runs in a page that has the editor's
// templates (window.BLOCK_TYPES, spawnBlockWithAuthor): pass it as its source.

// Closes an attribute ("'>) before it opens elements, so it escapes a
// value="..." as well as a text node.
const PAYLOAD = '"\'><b data-pwn="1">x</b><img src=x onerror="window.__PWN=(window.__PWN||0)+1">';

// Runs in the page. Each template is taken as the editor makes it and as an
// author fills it in (sample text, a file name where a URL goes), then tried
// with every text field holding the payload at once, and with each field
// holding it alone: a field set to junk can send the renderer down a
// different branch, so one field at a time reaches the ordinary path too. A
// block keeps its type; an empty list of child blocks gets one; a card is
// also tried with its sections on.
function fuzzedBlocks(payload) {
    const realistic = (value, key) => {
        if (typeof value === 'string') {
            if (key === 'type' || value) return value;
            return /src|url|video|image/i.test(key || '') ? 'clip.webp' : 'sample';
        }
        if (Array.isArray(value)) {
            if (!value.length && key === 'content') return [{ type: 'paragraph', content: 'sample' }];
            if (!value.length && key === 'sequence') return ['M1', 'Skill'];
            return value.map(v => realistic(v, null));
        }
        if (value && typeof value === 'object') {
            const out = {};
            for (const [k, v] of Object.entries(value)) out[k] = realistic(v, k);
            return out;
        }
        return value;
    };
    // Paths to every string that is not a type.
    const paths = (value, at = []) => {
        if (typeof value === 'string') return at[at.length - 1] === 'type' ? [] : [at];
        if (Array.isArray(value)) return value.flatMap((v, i) => paths(v, [...at, i]));
        if (value && typeof value === 'object') return Object.entries(value).flatMap(([k, v]) => paths(v, [...at, k]));
        return [];
    };
    const setAt = (obj, at) => { let o = obj; at.slice(0, -1).forEach(k => { o = o[k]; }); o[at[at.length - 1]] = payload; return obj; };
    const copy = (v) => JSON.parse(JSON.stringify(v));

    // Both as the editor makes it (an image with no file yet takes its own
    // branch) and filled in.
    const fresh = Object.keys(window.BLOCK_TYPES).map(t => window.spawnBlockWithAuthor(t));
    const card = window.spawnBlockWithAuthor('theorybox');
    card.multiSections = true;
    if (typeof window.seedCardSections === 'function') window.seedCardSections(card);
    fresh.push(card);
    const bases = [...fresh, ...fresh.map(b => realistic(b, null))];

    const blocks = [];
    for (const base of bases) {
        const all = copy(base);
        paths(base).forEach(at => setAt(all, at));
        blocks.push(all);
        for (const at of paths(base)) blocks.push(setAt(copy(base), at));
    }
    blocks.push({ type: payload, content: payload });
    return { types: Object.keys(window.BLOCK_TYPES), blocks };
}

module.exports = { PAYLOAD, fuzzedBlocks };
