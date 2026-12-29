// What a browser's translator must leave in English: names, notation and the frame data
// words sit inside an element marked translate="no" (docs/page-shell.md).

/**
 * The elements on the page that should be marked and are not.
 * @param names words that are names wherever they are drawn (a character, a move, a
 *   person): an element whose own text is one of them, compared without case and with
 *   "vs." allowed in front, as a matchup is titled
 * @param selectors kinds of element that are kept whole (notation, a key)
 * @param root where to look, the whole page unless it is named
 * @returns {{ checked: number, unmarked: string[] }} how many were found, and each one
 *   not marked, as the start of its HTML
 */
async function unmarkedNames(page, { names = [], selectors = [], root = 'body' }) {
    return page.evaluate(({ names, selectors, root }) => {
        const scope = document.querySelector(root);
        const wanted = new Set(names.map(n => n.trim().toLowerCase()).filter(Boolean));
        const kept = (el) => !!el.closest('[translate="no"]');
        const found = new Set();
        const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) {
            const text = walker.currentNode.nodeValue.trim().replace(/\s+/g, ' ').toLowerCase().replace(/^vs\.? /, '');
            if (wanted.has(text) && walker.currentNode.parentElement) found.add(walker.currentNode.parentElement);
        }
        selectors.forEach(sel => scope.querySelectorAll(sel).forEach(el => found.add(el)));
        const unmarked = [...found].filter(el => !kept(el)).map(el => el.outerHTML.slice(0, 140));
        return { checked: found.size, unmarked };
    }, { names, selectors, root });
}

/** unmarkedNames, as a test: some were found, and every one is marked. */
async function expectKeptEnglish(page, opts) {
    const { expect } = require('@playwright/test');
    const { checked, unmarked } = await unmarkedNames(page, opts);
    expect(unmarked).toEqual([]);
    expect(checked, 'nothing of these kinds on the page').toBeGreaterThan(0);
}

/** The characters' names, from the list every page reads. */
async function characterNames(page) {
    return page.evaluate(async () => {
        const nav = await (await fetch(`${window.getRootPath()}data/navigation.json`)).json();
        return (nav.Characters || []).map(c => c.name);
    });
}

module.exports = { unmarkedNames, expectKeptEnglish, characterNames };
