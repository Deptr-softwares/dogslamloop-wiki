/**
 * Terms on hover: on a character page, the first use of each Terminologies term in a
 * tab's prose, in the term's own capitals, links to that term, and hovering, focusing
 * or tapping it shows the term's explanation. Its own pass after format_tags.js has
 * coloured the prose and found the move names, because a term inside a name (a
 * character's, a move's) is part of that name.
 * @since v1.5
 * @touches data/terms.json (scripts/fetch-search-index.js), window.applyInternalStyling
 *   (wrapped, as format_tags.js wraps it for input slots), the shared tooltip's data-tip
 *   and data-tip-tap (site_media.js)
 * @watch the first use is counted from the tab as it is drawn, so a tab drawn again
 *   (a state switched) marks its terms again
 * @watch only prose the move-name pass has finished (.is-slotted-prose), which needs
 *   the page's frame data
 * @see docs/format-tags.md
 */
(function () {
    const route = window.PAGE_ROUTE;
    if (!route || route.pageType !== 'character') return;

    // Paragraphs and list items. Not headings, Skill Cards, Combo Cards, tables or
    // notation: a term there is a label, and the explanation would cover the card.
    const PROSE = '.strategy-paragraph, .wiki-block-list li';
    const NOT_PROSE = '.skill-entry-card, .theorybox';
    // What a term is never looked for inside: a name, a link, [noauto], a key, maths.
    const SKIP = 'a, [translate="no"], .sc-noauto, .sc-timing, kbd, .katex';

    let terms = null;

    // A frame data word format_tags.js coloured: a term of its own, kept whole.
    const isFrameWord = (el) => el.classList.length === 1 && el.classList.contains('sc-auto');

    function buildTerms(file) {
        const list = file && Array.isArray(file.terms) ? file.terms : [];
        const page = file && typeof file.page === 'string' ? file.page : '';
        const rootPath = window.getRootPath ? window.getRootPath() : './';
        const byTerm = new Map();
        list.forEach(t => {
            if (!t || typeof t.term !== 'string' || !t.term.trim() || typeof t.anchor !== 'string') return;
            // A term listed in two tabs links to the first, and explains both.
            if (!byTerm.has(t.term)) {
                byTerm.set(t.term, {
                    href: `${rootPath}${page}?tab=${encodeURIComponent(t.tab || '')}#${encodeURIComponent(t.anchor)}`,
                    parts: [],
                });
            }
            byTerm.get(t.term).parts.push(t);
        });
        if (!page || !byTerm.size) return null;
        byTerm.forEach(entry => {
            entry.tip = entry.parts.length > 1
                ? entry.parts.map(p => `${p.tabLabel || p.tab}: ${p.text || ''}`).join('\n\n')
                : (entry.parts[0].text || '');
        });
        // Longest first: alternation is first-match.
        const source = [...byTerm.keys()].sort((a, b) => b.length - a.length).map(window.escapeRegExp).join('|');
        return { byTerm, pattern: new RegExp(`(?<![\\w-])(${source})(?![\\w-])`, 'g') };
    }

    function termLink(term) {
        const entry = terms.byTerm.get(term);
        const link = document.createElement('a');
        link.className = 'sc-term';
        link.href = entry.href;
        link.setAttribute('translate', 'no');
        link.dataset.term = term;
        link.dataset.tip = entry.tip;
        link.setAttribute('data-tip-tap', '');
        return link;
    }

    // Text nodes and frame words, in page order, outside what SKIP names.
    function candidates(node, out) {
        node.childNodes.forEach(child => {
            if (child.nodeType === Node.TEXT_NODE) out.push(child);
            else if (child.nodeType === Node.ELEMENT_NODE) {
                if (isFrameWord(child)) out.push(child);
                else if (!child.matches(SKIP)) candidates(child, out);
            }
        });
        return out;
    }

    function markText(node, used) {
        const text = node.nodeValue;
        terms.pattern.lastIndex = 0;
        const parts = [];
        let last = 0;
        let match;
        while ((match = terms.pattern.exec(text))) {
            if (used.has(match[0])) continue;
            used.add(match[0]);
            if (match.index > last) parts.push(document.createTextNode(text.slice(last, match.index)));
            const link = termLink(match[0]);
            link.textContent = match[0];
            parts.push(link);
            last = match.index + match[0].length;
        }
        if (!parts.length) return;
        if (last < text.length) parts.push(document.createTextNode(text.slice(last)));
        node.replaceWith(...parts);
    }

    function markBlock(block, used) {
        candidates(block, []).forEach(node => {
            if (node.nodeType === Node.TEXT_NODE) { markText(node, used); return; }
            const term = node.textContent;
            if (!terms.byTerm.has(term) || used.has(term)) return;
            used.add(term);
            const link = termLink(term);
            node.replaceWith(link);
            link.appendChild(node);
        });
    }

    function markTerms() {
        if (!terms) return;
        document.querySelectorAll('.main-content-area > [id^="tab-"]').forEach(tab => {
            const blocks = [...tab.querySelectorAll('.is-slotted-prose:not(.is-termed)')]
                .filter(block => block.matches(PROSE) && !block.closest(NOT_PROSE));
            if (!blocks.length) return;
            const used = new Set([...tab.querySelectorAll('.sc-term')].map(link => link.dataset.term));
            blocks.forEach(block => {
                block.classList.add('is-termed');
                markBlock(block, used);
            });
        });
    }

    function safely() {
        try {
            markTerms();
        } catch (e) {
            // Decoration: losing it must never cost the page its prose.
            console.warn('[Terms] marking terms failed:', e);
        }
    }

    const styleBefore = window.applyInternalStyling;
    window.applyInternalStyling = function () {
        const result = styleBefore.apply(this, arguments);
        safely();
        return result;
    };

    const rootPath = window.getRootPath ? window.getRootPath() : './';
    window.fetchJson(`${rootPath}data/terms.json`, { cache: true })
        .then(file => { terms = buildTerms(file); safely(); })
        // Without the file the prose is the same, with no hovers.
        .catch(e => console.warn('[Terms] could not load data/terms.json:', e));
})();
