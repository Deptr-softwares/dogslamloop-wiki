// data/terms.json, the Terminologies page's terms that character pages explain on
// hover (scripts/fetch-search-index.js writes it nightly, js/pages/core/page_terms.js
// reads it). In the content gate: it reads the committed file, which the owner's
// edits to Terminologies change. No count of anything: the owner adds and takes away
// terms.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const TERMS = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'terms.json'), 'utf8'));
const NAV = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'navigation.json'), 'utf8'));
const { loadVocabulary, TERM_TEXT_LIMIT } = require('../scripts/fetch-search-index.js');

test('the file names the Terminologies page by the address the registry gives it', () => {
    const { pageId } = loadVocabulary().TERMINOLOGIES;
    const entry = Object.values(NAV).flat().find(e => e && e.cms_config && e.cms_config.pageId === pageId);
    expect(entry, 'the Terminologies page is in the registry').toBeTruthy();
    expect(TERMS.page).toBe(entry.url);
});

test('every term has a name, a tab, an anchor the page mints and a short explanation', () => {
    expect(Array.isArray(TERMS.terms)).toBe(true);
    expect(TERMS.terms.length).toBeGreaterThan(0);
    for (const t of TERMS.terms) {
        expect(typeof t.term === 'string' && t.term.trim().length > 0, JSON.stringify(t)).toBe(true);
        expect(typeof t.tab === 'string' && t.tab.length > 0, JSON.stringify(t)).toBe(true);
        expect(t.anchor, t.term).toMatch(/^sec-[a-z0-9-]+$/);
        expect(typeof t.text, t.term).toBe('string');
        // The cut adds one character, the ellipsis.
        expect(t.text.length, t.term).toBeLessThanOrEqual(TERM_TEXT_LIMIT + 1);
    }
    const anchors = TERMS.terms.map(t => t.anchor);
    expect(new Set(anchors).size, 'no two terms share an anchor').toBe(anchors.length);
});
