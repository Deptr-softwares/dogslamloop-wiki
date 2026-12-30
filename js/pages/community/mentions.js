/**
 * @mentions in posts: a person's @handle drawn as a button that opens their profile, a
 * character's @name as a link to their page in their colour, and the @ list a post box
 * opens while one is typed.
 * @since v1.5
 * @touches page_discussions.mentions (who the database found a post mentions),
 *   find_handles, data/navigation.json (the characters, through fetchNavigationData),
 *   CHARACTER_COLORS, CHARACTER_ALIASES, isDarkCharacterColor and rosterIconPath
 *   (site_lookups.js)
 * @watch a person is a link only when the post's own list names them: the words alone
 *   never decide who is meant, so a handle that changes hands never moves an old mention
 * @watch post text is attacker-written: every name here goes in with textContent
 * @see docs/discussions.md
 */

(function () {
    // The database's rule (resolve_discussion_mentions): 3 to 20 of a-z, 0-9 and _,
    // with no letter on either side. The group before the @ stands in for a lookbehind.
    const PERSON = /(^|[^A-Za-z0-9_])@([A-Za-z0-9_]{3,20})(?![A-Za-z0-9_])/g;
    // What the @ list reads before the caret: an @ at a word's start, then up to four
    // words of letters, digits or underscores, one space apart (a character's name has
    // spaces). Each word has a length, so a long one cannot make the match slow.
    const TYPING = /(^|[^A-Za-z0-9_])@([A-Za-z0-9_]{0,20}(?: [A-Za-z0-9_]{1,20}){0,3} ?)$/;
    const PEOPLE_SHOWN = 6;
    const CHARACTERS_SHOWN = 4;
    const SEARCH_DELAY_MS = 150;

    let characters = [];
    let characterPattern = null;
    let loading = null;

    /** The characters, once a page, longest name first so "@Honored One" beats a shorter one. */
    function ready() {
        if (!loading) {
            loading = Promise.resolve()
                .then(() => window.fetchNavigationData())
                .then(nav => {
                    const aliases = window.CHARACTER_ALIASES || {};
                    characters = ((nav && nav.Characters) || [])
                        .filter(c => c && c.name && c.url)
                        .map(c => ({ pageId: (c.cms_config || {}).pageId, name: c.name, url: c.url, aliases: aliases[c.name] || [] }))
                        .sort((a, b) => b.name.length - a.name.length);
                    characterPattern = characters.length
                        ? new RegExp(`@(${characters.map(c => window.escapeRegExp(c.name)).join('|')})(?![A-Za-z0-9_])`, 'gi')
                        : null;
                })
                .catch(e => {
                    // Posts still draw, with characters as plain text.
                    console.error('[Mentions] The character list could not be loaded:', e);
                });
        }
        return loading;
    }

    const byName = (name) => characters.find(c => c.name.toLowerCase() === name.toLowerCase());

    function personButton(userId, text) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'discussion-mention';
        btn.dataset.mentionUser = userId;
        btn.setAttribute('translate', 'no');
        btn.textContent = text;
        return btn;
    }

    // The name as a wiki page draws it (format_tags.js): the same classes, so every look
    // and the dark-name outline apply, inside the same kind of link.
    function characterLink(character, text) {
        const link = document.createElement('a');
        link.className = 'sc-char-link discussion-mention-character';
        link.href = window.getRootPath() + character.url;
        link.setAttribute('translate', 'no');

        const iconPath = typeof window.rosterIconPath === 'function' ? window.rosterIconPath(character.pageId) : null;
        if (iconPath) {
            const icon = document.createElement('img');
            icon.className = 'discussion-mention-icon';
            icon.src = window.getRootPath() + iconPath;
            icon.alt = '';
            icon.loading = 'lazy';
            icon.addEventListener('error', () => icon.remove(), { once: true });
            link.appendChild(icon);
        }

        const name = document.createElement('span');
        name.className = 'sc-auto sc-char char-text';
        const color = (window.CHARACTER_COLORS || {})[character.name];
        if (color) {
            // As a variable only, so a theme can shade it (Common.css, .char-text).
            name.style.setProperty('--char', color);
            if (typeof window.isDarkCharacterColor === 'function' && window.isDarkCharacterColor(color)) {
                name.classList.add('sc-char-dark');
            }
        }
        name.textContent = text;
        link.appendChild(name);
        return link;
    }

    // One text node's mentions, characters first, as the database reads them.
    function drawIn(textNode, people) {
        const text = textNode.data;
        if (!text.includes('@')) return;

        const hits = [];
        if (characterPattern) {
            for (const m of text.matchAll(characterPattern)) {
                const character = byName(m[1]);
                if (character) hits.push({ start: m.index, end: m.index + m[0].length, character });
            }
        }
        for (const m of text.matchAll(PERSON)) {
            const start = m.index + m[1].length;
            const end = start + 1 + m[2].length;
            if (hits.some(h => start < h.end && end > h.start)) continue;
            const userId = people.get(m[2].toLowerCase());
            if (userId) hits.push({ start, end, userId });
        }
        if (!hits.length) return;

        hits.sort((a, b) => a.start - b.start);
        const parts = document.createDocumentFragment();
        let last = 0;
        hits.forEach(hit => {
            parts.append(text.slice(last, hit.start));
            const written = text.slice(hit.start, hit.end);
            parts.append(hit.character ? characterLink(hit.character, written) : personButton(hit.userId, written));
            last = hit.end;
        });
        parts.append(text.slice(last));
        textNode.replaceWith(parts);
    }

    /**
     * Draws a post's mentions in its words, already in `node` as text (emoji.js leaves
     * pictures between text nodes, and a mention never spans one).
     * @param entry the post's row: its `mentions` list says who each @handle is
     */
    function draw(node, entry) {
        const listed = entry && Array.isArray(entry.mentions) ? entry.mentions : [];
        const people = new Map(listed
            .filter(m => m && typeof m.handle === 'string' && typeof m.user_id === 'string')
            .map(m => [m.handle.toLowerCase(), m.user_id]));
        if (!people.size && !characterPattern) return;

        const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
        const texts = [];
        while (walker.nextNode()) texts.push(walker.currentNode);
        texts.forEach(t => drawIn(t, people));
    }

    // ---- The @ list ----

    let listCount = 0;

    function optionNode(id, item) {
        const li = document.createElement('li');
        li.id = id;
        li.className = 'mention-option';
        li.setAttribute('role', 'option');
        li.setAttribute('aria-selected', 'false');
        li.setAttribute('translate', 'no');

        if (item.character) {
            const iconPath = typeof window.rosterIconPath === 'function' ? window.rosterIconPath(item.character.pageId) : null;
            if (iconPath) {
                const icon = document.createElement('img');
                icon.className = 'mention-option-icon';
                icon.src = window.getRootPath() + iconPath;
                icon.alt = '';
                icon.addEventListener('error', () => icon.remove(), { once: true });
                li.appendChild(icon);
            }
        }
        const name = document.createElement('span');
        name.className = 'mention-option-name';
        name.textContent = item.label;
        li.appendChild(name);
        if (item.detail) {
            const detail = document.createElement('span');
            detail.className = 'mention-option-detail';
            detail.textContent = item.detail;
            li.appendChild(detail);
        }
        return li;
    }

    function peopleFor(query, known) {
        const q = query.toLowerCase();
        return known.filter(p => p && p.handle && (p.handle.startsWith(q)
            || String(p.display_name || '').toLowerCase().includes(q)));
    }

    function charactersFor(query) {
        const q = query.toLowerCase().trimEnd();
        const out = [];
        characters.forEach(c => {
            if (c.name.toLowerCase().startsWith(q)) { out.push({ character: c, label: c.name, insert: `@${c.name} ` }); return; }
            const alias = c.aliases.find(a => a.toLowerCase().startsWith(q));
            if (alias && q) out.push({ character: c, label: c.name, detail: alias, insert: `@${c.name} ` });
        });
        return out.sort((a, b) => a.label.localeCompare(b.label)).slice(0, CHARACTERS_SHOWN);
    }

    /**
     * Opens the @ list under a post box while an @ is being typed: people in the thread
     * first, then the database's search, then characters. Arrow keys move, Enter or Tab
     * puts it in, Escape closes it.
     * @param {HTMLTextAreaElement} area
     * @param {{ people: function(): Array }} opts the thread's own people (their profiles)
     */
    function attach(area, { people = () => [] } = {}) {
        if (!area || area.dataset.mentions === 'on') return;
        area.dataset.mentions = 'on';
        ready();

        const list = document.createElement('ul');
        list.id = `mention-list-${++listCount}`;
        list.className = 'mention-list';
        list.setAttribute('role', 'listbox');
        list.setAttribute('aria-label', 'Mention');
        list.hidden = true;
        area.after(list);
        area.setAttribute('aria-autocomplete', 'list');
        area.setAttribute('aria-controls', list.id);

        let items = [];
        let active = -1;
        let typed = null;
        let asked = 0;
        let timer = null;

        function hide() {
            list.hidden = true;
            list.textContent = '';
            items = [];
            active = -1;
            area.removeAttribute('aria-activedescendant');
        }

        // Hidden, and the @ forgotten, so a search still on its way is dropped.
        function close() {
            clearTimeout(timer);
            asked++;
            typed = null;
            hide();
        }

        function setActive(i) {
            active = i;
            [...list.children].forEach((li, n) => {
                li.setAttribute('aria-selected', String(n === i));
                li.classList.toggle('is-active', n === i);
            });
            const li = list.children[i];
            if (li) {
                area.setAttribute('aria-activedescendant', li.id);
                li.scrollIntoView({ block: 'nearest' });
            } else {
                area.removeAttribute('aria-activedescendant');
            }
        }

        function show(next) {
            items = next;
            list.textContent = '';
            if (!items.length) { hide(); return; }
            items.forEach((item, i) => list.appendChild(optionNode(`${list.id}-${i}`, item)));
            list.hidden = false;
            setActive(0);
        }

        function personItem(p) {
            return { label: p.display_name || p.handle, detail: `@${p.handle}`, insert: `@${p.handle} `, userId: p.user_id };
        }

        function update() {
            const caret = area.selectionStart;
            if (caret !== area.selectionEnd) { close(); return; }
            const m = area.value.slice(0, caret).match(TYPING);
            if (!m) { close(); return; }
            const query = m[2];
            typed = { start: caret - query.length - 1, end: caret };

            const spaced = query.includes(' ');
            const seen = new Set();
            const fromThread = (spaced ? [] : peopleFor(query, people()))
                .filter(p => !seen.has(p.user_id) && seen.add(p.user_id))
                .slice(0, PEOPLE_SHOWN);
            show([...fromThread.map(personItem), ...charactersFor(query)]);

            // The database's search for anyone else, a moment after the typing stops. A reply
            // to an older question is dropped.
            clearTimeout(timer);
            if (spaced || !query || !window.supabaseClient) return;
            const ask = ++asked;
            timer = setTimeout(async () => {
                const { data, error } = await window.supabaseClient.rpc('find_handles', { p_query: query });
                if (ask !== asked) return;
                if (error) {
                    // Deliberately quiet: the list keeps the thread's people and the characters.
                    console.warn('[Mentions] The search did not answer:', error.message);
                    return;
                }
                const found = (data || []).filter(p => p && p.handle && !seen.has(p.user_id) && seen.add(p.user_id));
                const shown = [...fromThread, ...found].slice(0, PEOPLE_SHOWN).map(personItem);
                show([...shown, ...charactersFor(query)]);
            }, SEARCH_DELAY_MS);
        }

        function pick(i) {
            const item = items[i];
            if (!item || !typed) return;
            const { start, end } = typed;
            const length = area.value.length - (end - start) + item.insert.length;
            close();
            if (area.maxLength > 0 && length > area.maxLength) return;
            area.setRangeText(item.insert, start, end, 'end');
            area.dispatchEvent(new Event('input', { bubbles: true }));
            area.focus();
        }

        area.addEventListener('input', update);
        area.addEventListener('click', update);
        area.addEventListener('blur', close);
        area.addEventListener('keydown', (e) => {
            if (list.hidden) return;
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                const step = e.key === 'ArrowDown' ? 1 : -1;
                setActive((active + step + items.length) % items.length);
            } else if ((e.key === 'Enter' || e.key === 'Tab') && active >= 0) {
                e.preventDefault();
                pick(active);
            } else if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                close();
            }
        });
        area.addEventListener('keyup', (e) => {
            if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Home' || e.key === 'End') update();
        });
        // A press on an option must not take the focus, or the box's blur closes the list first.
        list.addEventListener('mousedown', (e) => e.preventDefault());
        list.addEventListener('click', (e) => {
            const li = e.target.closest('.mention-option');
            if (li) pick([...list.children].indexOf(li));
        });
    }

    window.DslMentions = { ready, draw, attach };
})();
