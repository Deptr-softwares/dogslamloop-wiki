/**
 * The Tier List page: the Dogslamloop Tier List, which the tier list team keeps, and
 * under it one tier list per assigned person, credited by name. The page opens on the
 * team's list, or the one ?list= names, and a person's card opens theirs in place.
 * Every published list is read whole at once, so switching between them asks for
 * nothing more. Above the board sit the list's introduction, reasoning and changelog,
 * folded, and a filter that dims whoever does not match. At the bottom, the team's list
 * has a discussion. For a signed-in member of the team, the team's tools load from
 * tier-team.js.
 * @since v0.14, changed v1.4
 * @touches tier_lists, tier_list_changes, my_tier_team_role(), loadCharacterRoster
 *   (site_data.js), tier-team.js (initTierTeam), the Accordion Block's classes
 *   (Blocks.css), loadDiscussionNear (discussion-loader.js)
 * @watch kept apart from tierlist.js, which renders the older desc_data.tabs shape
 *   still in page_data: two data models and two permission stories. Each list shown
 *   fires tier-list-shown on document, which tier-team.js listens for.
 * @see docs/tier-lists.md
 */

(function () {
    const state = {
        lists: [],
        roster: new Map(),   // page_id -> { name, url, image, archetype }
        activeSlug: null,
        loaded: new Map(),   // slug -> full row
        entryByKey: new Map(), // the open list's entries by key
        teamSlug: null,      // the team's list, when there is one
        filter: { text: '', archetype: '' },
    };

    const client = () => window.supabaseClient;
    const rootPath = () => (typeof window.getRootPath === 'function' ? window.getRootPath() : '../../');

    function el(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined) node.textContent = text;
        return node;
    }

    function timeAgo(iso) {
        const then = new Date(iso).getTime();
        if (!then) return '';
        const days = Math.floor((Date.now() - then) / 86400000);
        if (days < 1) return 'updated today';
        if (days === 1) return 'updated yesterday';
        if (days < 30) return `updated ${days} days ago`;
        if (days < 365) return `updated ${Math.floor(days / 30)} months ago`;
        return `updated ${new Date(iso).toLocaleDateString()}`;
    }

    // Keyed by page_id, which the tiers store, through loadCharacterRoster, shared by
    // every tier list.
    async function loadRoster() {
        if (state.roster.size) return;
        state.roster = await window.loadCharacterRoster();
    }

    // `style` is the list's own art_style, 'portrait' or 'icon', passed per call since
    // two lists in one session can differ. An unknown value draws the portrait (the
    // database CHECK keeps them out). `raw` is one tiers[].characters entry: a page_id,
    // a badged character or a copy (tierListEntry); anything else is not drawn.
    function portrait(raw, style) {
        const entry = window.tierListEntry(raw);
        if (!entry) return null;
        const pageId = entry.id;
        const meta = state.roster.get(pageId) || { name: String(pageId).replace(/_/g, ' ') };
        const useIcon = style === 'icon';

        const wrap = el('a', 'tier-portrait');
        if (useIcon) wrap.classList.add('tier-portrait-icon');
        wrap.href = meta.url ? rootPath() + meta.url : '#';
        wrap.dataset.tip = meta.name;
        // So the changelog can find this portrait once it has loaded, by key, so each copy
        // carries its own last move.
        wrap.dataset.ctlChar = entry.key;

        // In icon mode the colour moves from the fill to the border, as on the roster
        // cards, as a custom property, since an inline style would beat Layout.css.
        const charColor = window.CHARACTER_COLORS && window.CHARACTER_COLORS[meta.name];
        if (charColor) {
            if (useIcon) wrap.style.setProperty('--char-color', charColor);
            else wrap.style.backgroundColor = charColor;
        }

        // The name sits underneath and shows through if the portrait 404s,
        // which is the same trick the old renderer used and the reason an
        // unresolved key is visible rather than silently blank.
        const name = el('span', 'tier-portrait-name', meta.name);
        name.setAttribute('translate', 'no');
        wrap.appendChild(name);

        const img = document.createElement('img');
        img.className = 'tier-portrait-img';
        img.loading = 'lazy';
        img.alt = '';
        img.addEventListener('error', () => { img.style.display = 'none'; });

        // The icon path from rosterIconPath, as on the roster, so an icon the owner adds
        // shows here at once. No icon: the img hides and the name shows.
        const iconPath = useIcon && typeof window.rosterIconPath === 'function'
            ? window.rosterIconPath(pageId)
            : null;
        // Hides the name, which showed through the icon's clear parts
        // (style/Layout.css). Only once it has loaded, so a missing icon still
        // shows the name.
        if (iconPath) img.addEventListener('load', () => wrap.classList.add('is-icon-loaded'));

        img.src = iconPath
            ? rootPath() + iconPath
            : (meta.image
                ? rootPath() + meta.image
                : `https://gtqswjspxymjdopljmfi.supabase.co/storage/v1/object/public/wiki-media/${encodeURIComponent(String(meta.name).replace(/[^a-zA-Z0-9]/g, ''))}Portrait.webp`);
        wrap.appendChild(img);

        const badge = window.tierBadgeElement(entry);
        if (badge) wrap.appendChild(badge);

        return wrap;
    }

    // A changelog row names its character the way the board shows it: a copy
    // by its badge ("Vessel [Ult]"), and a copy deleted since as "(copy)".
    function labelledName(key) {
        const entry = state.entryByKey.get(key);
        const id = entry ? entry.id : String(key).split('#')[0];
        const who = state.roster.get(id);
        const name = who ? who.name : id;
        if (entry && entry.label) return `${name} [${entry.label}]`;
        return String(key).includes('#') ? `${name} (copy)` : name;
    }

    // How one move reads, in one place, for the changelog and the portrait tooltip. A
    // NULL from_tier is newly placed, a NULL to_tier removed.
    function moveLabel(change) {
        if (change.from_tier && change.to_tier) return `${change.from_tier} → ${change.to_tier}`;
        if (change.to_tier) return `added to ${change.to_tier}`;
        return `removed from ${change.from_tier || '-'}`;
    }

    // Hovering a portrait shows its character's most recent move, from the changelog
    // rows in hand: they arrive newest first, so the first one seen is the latest. No
    // change recorded: no tooltip.
    function attachPortraitChangeTooltips(changes) {
        const ui = document.getElementById('tier-list-ui');
        if (!ui || typeof window.bindTooltip !== 'function') return;

        const latest = new Map();
        (changes || []).forEach(change => {
            if (!latest.has(change.character_id)) latest.set(change.character_id, change);
        });

        ui.querySelectorAll('[data-ctl-char]').forEach(portraitEl => {
            const change = latest.get(portraitEl.dataset.ctlChar);
            if (!change) return;

            const when = new Date(change.created_at);
            const date = isNaN(when) ? '' : when.toLocaleDateString();

            // bindTooltip assigns innerHTML, so every value here is escaped.
            // The note and the author name are written by whoever owns the
            // list, which makes them contributor content on a public page.
            let html = `<div class="ctl-tip-move">${window.escapeHtml(moveLabel(change))}</div>`;
            if (date) html += `<div class="ctl-tip-date">${window.escapeHtml(date)}</div>`;
            html += `<div class="ctl-tip-note">${window.escapeHtml(change.note)}</div>`;
            if (change.author_name) {
                html += `<div class="ctl-tip-author">- ${window.escapeHtml(change.author_name)}</div>`;
            }

            // Its name hint would otherwise replace this one after a moment. The
            // name is not lost: it is rendered under the portrait already.
            portraitEl.removeAttribute('data-tip');
            window.bindTooltip(portraitEl, html);
        });
    }

    // The sidebar's contents, after every change to what is showing.
    function refreshContents() {
        if (typeof window.refreshTOC === 'function') window.refreshTOC();
    }

    // The page's heading names the list showing: the team's by its own name, a person's
    // as theirs.
    function setHeading(row) {
        const title = document.getElementById('system-main-title');
        if (!title) return;
        if (!row) title.textContent = 'Tier Lists';
        else title.textContent = row.kept_by_team ? row.author_name : `${row.author_name}'s Tier List`;
    }

    // Under the heading: the way back to the team's list from a person's, what they say
    // about theirs, and how current it is.
    function renderHead(row) {
        const head = document.getElementById('tier-list-head');
        if (!head) return;
        head.innerHTML = '';
        if (!row) return;

        const team = state.teamSlug ? state.loaded.get(state.teamSlug) : null;
        if (!row.kept_by_team && team) {
            const back = el('a', 'btn-ghost ctl-back', `← ${team.author_name}`);
            back.href = window.location.pathname;
            back.dataset.listSlug = team.slug;
            head.appendChild(back);
        }
        if (row.blurb) head.appendChild(el('p', 'ctl-blurb', row.blurb));

        const stamp = el('div', 'ctl-stamp');
        stamp.appendChild(el('span', 'ctl-updated', timeAgo(row.updated_at)));
        // The game version beside "updated 3 weeks ago": a reader deciding whether a
        // ranking holds needs the patch it was written against. Absent when the author has
        // not said.
        if (row.game_version) stamp.appendChild(el('span', 'ctl-game-version', row.game_version));
        head.appendChild(stamp);
    }

    // One fold in the Accordion Block's look. Only the introduction starts open: it
    // says what the list is, and the reasoning and the changelog are there for
    // whoever wants them.
    function fold(kind, title) {
        const wrap = el('div', `wiki-accordion-wrapper ctl-fold ctl-fold-${kind}`);
        const details = el('details', 'manga-accordion');
        details.open = kind === 'intro';
        const summary = el('summary', 'wiki-accordion-summary');
        summary.appendChild(el('span', null, title));
        const arrow = el('span', 'accordion-arrow', '▼');
        arrow.setAttribute('aria-hidden', 'true');
        summary.appendChild(arrow);
        const body = el('div', `wiki-accordion-body ctl-${kind}-body`);
        details.append(summary, body);
        wrap.appendChild(details);
        return { wrap, body };
    }

    // The introduction and the reasoning, each folded when it has anything in it, and
    // the changelog, always.
    async function renderFolds(row) {
        const host = document.getElementById('tier-list-folds');
        if (!host) return;
        host.innerHTML = '';
        if (!row) return;

        [['intro', 'Introduction', row.intro], ['reasoning', 'Reasoning', row.reasoning]].forEach(([kind, title, blocks]) => {
            if (!Array.isArray(blocks) || !blocks.length || typeof window.generateHTMLForBlocks !== 'function') return;
            const { wrap, body } = fold(kind, title);
            // The site's own Block renderer, over content only the list's author or the
            // team's vote can write: every wiki page's path for the same data.
            body.innerHTML = window.generateHTMLForBlocks(blocks);
            host.appendChild(wrap);
        });
        if (typeof window.applyInternalStyling === 'function') window.applyInternalStyling();

        const { wrap, body } = fold('changelog', 'Changelog');
        host.appendChild(wrap);

        // One query for the whole board's tooltips, newest first, of its own since the
        // changelog went to pages, so a character whose last move is on page 3 still gets
        // one.
        const { data: recent } = await client()
            .from('tier_list_changes')
            .select('character_id, from_tier, to_tier, note, author_name, created_at')
            .eq('list_id', row.id)
            .order('created_at', { ascending: false })
            .limit(100);
        attachPortraitChangeTooltips(recent);

        await drawChangelogPage(body, row.id, 0);
    }

    // A name search and one chip per archetype on the board. Whoever does not match is
    // dimmed, not hidden, so the tiers keep their shape.
    function renderFilter() {
        const host = document.getElementById('tier-list-filter');
        if (!host) return;
        const ids = new Set([...state.entryByKey.values()].map(entry => entry.id));
        host.hidden = !ids.size;
        if (!ids.size) return;

        if (!host.dataset.built) {
            host.dataset.built = 'true';
            const search = el('input', 'editor-input ctl-search');
            search.type = 'search';
            search.placeholder = 'Search characters...';
            search.setAttribute('aria-label', 'Search characters');
            search.addEventListener('input', () => { state.filter.text = search.value; applyFilter(); });
            const chips = el('div', 'ctl-chips');
            chips.setAttribute('role', 'group');
            chips.setAttribute('aria-label', 'Archetype');
            chips.addEventListener('click', (e) => {
                const chip = e.target.closest('[data-archetype]');
                if (!chip) return;
                state.filter.archetype = chip.dataset.archetype;
                renderFilter();
            });
            host.append(search, chips);
        }

        const kinds = [...new Set([...ids].map(id => (state.roster.get(id) || {}).archetype).filter(Boolean))].sort();
        if (!kinds.includes(state.filter.archetype)) state.filter.archetype = '';
        const chips = host.querySelector('.ctl-chips');
        chips.innerHTML = '';
        ['', ...kinds].forEach(kind => {
            const chip = el('button', 'filter-toggle btn-manga btn-manga-slanted ctl-chip');
            chip.type = 'button';
            chip.dataset.archetype = kind;
            const content = el('div', 'btn-manga-content');
            content.appendChild(el('span', 'btn-manga-text', kind || 'All'));
            chip.appendChild(content);
            const on = kind === state.filter.archetype;
            chip.classList.toggle('active', on);
            chip.setAttribute('aria-pressed', on ? 'true' : 'false');
            chips.appendChild(chip);
        });
        applyFilter();
    }

    function applyFilter() {
        const text = state.filter.text.trim().toLowerCase();
        document.querySelectorAll('#tier-list-ui [data-ctl-char]').forEach(node => {
            const key = node.dataset.ctlChar;
            const entry = state.entryByKey.get(key);
            const meta = entry ? state.roster.get(entry.id) : null;
            const named = !text || labelledName(key).toLowerCase().includes(text);
            const kind = !state.filter.archetype || !!(meta && meta.archetype === state.filter.archetype);
            node.classList.toggle('ctl-dimmed', !(named && kind));
        });
    }

    // Each person's list as a card under the board: whose, how current, and the first
    // few of their top tier. The team's list is the page itself, so it has none.
    function renderPeople() {
        const section = document.getElementById('tier-people-section');
        const host = document.getElementById('tier-people');
        if (!section || !host) return;
        const people = state.lists.filter(list => !list.kept_by_team);
        section.classList.toggle('hidden', !people.length);
        host.innerHTML = '';

        people.forEach(list => {
            // A link, so it opens in a new tab like one; a plain click opens it in place.
            const card = el('a', 'ctl-person');
            card.href = `?list=${encodeURIComponent(list.slug)}`;
            card.dataset.listSlug = list.slug;
            if (list.slug === state.activeSlug) {
                card.classList.add('active');
                card.setAttribute('aria-current', 'true');
            }
            card.appendChild(el('span', 'ctl-person-name', list.author_name));
            card.appendChild(el('span', 'ctl-author-updated', timeAgo(list.updated_at)));

            const top = (Array.isArray(list.tiers) ? list.tiers : [])
                .find(tier => Array.isArray(tier.characters) && tier.characters.length);
            const icons = el('span', 'ctl-person-top');
            (top ? top.characters : []).map(raw => window.tierListEntry(raw)).filter(Boolean).slice(0, 4).forEach(entry => {
                const path = typeof window.rosterIconPath === 'function' ? window.rosterIconPath(entry.id) : null;
                if (!path) return;
                const img = el('img', 'ctl-person-icon');
                img.alt = '';
                img.loading = 'lazy';
                img.addEventListener('error', () => img.remove());
                img.src = rootPath() + path;
                icons.appendChild(img);
            });
            if (icons.children.length) card.appendChild(icons);
            host.appendChild(card);
        });
    }

    // The thread is the team's list's: a person's list has none. It starts hidden.
    function showThread(row) {
        const section = document.getElementById('discussion-section');
        if (section) section.classList.toggle('hidden', !(row && row.kept_by_team));
    }

    // With no team list to land on, nobody's list is passed off as the site's: the
    // reader picks one.
    function renderNobodySelected() {
        const ui = document.getElementById('tier-list-ui');
        if (!ui) return;

        state.activeSlug = null;
        state.entryByKey = new Map();
        setHeading(null);
        renderHead(null);
        renderFolds(null);
        renderFilter();
        renderPeople();

        ui.innerHTML = '';
        const box = el('div', 'ctl-nobody');
        box.appendChild(el('p', 'ctl-nobody-title', state.lists.length
            ? 'Pick someone to read their list.'
            : 'No tier lists have been published yet.'));
        ui.appendChild(box);
        refreshContents();
    }

    async function showList(slug) {
        const ui = document.getElementById('tier-list-ui');
        if (!ui) return;

        state.activeSlug = slug;
        renderPeople();

        ui.innerHTML = '';
        ui.appendChild(el('p', 'loading-msg loading-msg-busy', 'Loading…'));

        let row = state.loaded.get(slug);
        if (!row) {
            const { data, error } = await client()
                .from('tier_lists')
                .select('*')
                .eq('slug', slug)
                .maybeSingle();

            if (error || !data) {
                ui.innerHTML = '';
                ui.appendChild(el('p', 'empty-tab-msg', 'That list could not be loaded.'));
                return;
            }
            row = data;
            state.loaded.set(slug, row);
        }

        showThread(row);
        setHeading(row);
        renderHead(row);
        ui.innerHTML = '';

        const tiers = Array.isArray(row.tiers) ? row.tiers : [];
        if (!tiers.length) {
            ui.appendChild(el('p', 'empty-tab-msg', 'This list has not been filled in yet.'));
        }

        // Every entry on this list by its key, for the changelog's names and the filter.
        state.entryByKey = new Map();
        tiers.forEach(tier => {
            const rowEl = el('div', 'ctl-row');

            const label = el('div', 'ctl-label', tier.name || '');
            if (tier.color) label.style.backgroundColor = tier.color;
            rowEl.appendChild(label);

            const chars = el('div', 'ctl-chars');
            (Array.isArray(tier.characters) ? tier.characters : []).forEach(raw => {
                const node = portrait(raw, row.art_style);
                if (!node) return;
                const entry = window.tierListEntry(raw);
                state.entryByKey.set(entry.key, entry);
                chars.appendChild(node);
            });
            if (!chars.children.length) {
                chars.appendChild(el('span', 'ctl-empty-note', 'nobody'));
            }
            rowEl.appendChild(chars);

            ui.appendChild(rowEl);
        });

        fitTierLabels();
        renderFilter();

        await renderFolds(row);
        refreshContents();
        document.dispatchEvent(new CustomEvent('tier-list-shown', { detail: { row } }));
    }

    // The list a link or the address names, the team's without one, or nobody.
    function landOn(requested) {
        if (requested && state.lists.some(l => l.slug === requested)) return showList(requested);
        if (state.teamSlug) return showList(state.teamSlug);
        renderNobodySelected();
        return Promise.resolve();
    }

    // A list opened in place puts its link in the address, so a reload, a shared link
    // and the back button all land on what was showing.
    function openList(slug) {
        const url = slug === state.teamSlug
            ? window.location.pathname
            : `${window.location.pathname}?list=${encodeURIComponent(slug)}`;
        history.pushState({ list: slug }, '', url);
        window.scrollTo({ top: 0, behavior: window.scrollMotion() });
        return showList(slug);
    }

    // The cards and the way back are links: a plain click opens the list in place, and a
    // click meant for a new tab is left to the browser.
    function wireListLinks() {
        ['tier-list-head', 'tier-people'].forEach(id => {
            const host = document.getElementById(id);
            if (!host || host.dataset.wired === 'true') return;
            host.dataset.wired = 'true';
            host.addEventListener('click', (e) => {
                const link = e.target.closest('[data-list-slug]');
                if (!link || !host.contains(link)) return;
                if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                e.preventDefault();
                openList(link.dataset.listSlug);
            });
        });
        window.addEventListener('popstate', () => {
            landOn(new URLSearchParams(window.location.search).get('list'));
        });
    }

    // What tier-team.js draws with: the roster's names, and a list shown again from
    // the database after the team changes it.
    window.tierListPage = {
        roster: () => state.roster,
        moveLabel,
        reload: async (slug) => {
            state.loaded.delete(slug);
            await showList(slug);
        },
    };

    // The team's tools load only for its members, so other readers download none of
    // them. Deliberately silent when the role cannot be read: the list above is
    // already drawn, and the tools are extra.
    async function offerTeamTools() {
        const team = state.lists.find(l => l.kept_by_team);
        if (!team || typeof window.loadSiteFile !== 'function') return;
        const { data: sessionData } = await client().auth.getSession();
        const session = sessionData ? sessionData.session : null;
        if (!session) return;
        const { data: role, error } = await client().rpc('my_tier_team_role');
        if (error || !role) return;
        await window.loadSiteFile('js/pages/tier-lists/tier-team.js');
        window.initTierTeam({ role, userId: session.user.id, list: team, shown: state.loaded.get(state.activeSlug) || null });
    }

    // Long tier names fit on one line, one size for every tier, since the labels are a
    // scale. A deliberate twin of tier-editor.js's: the two files share no dependency,
    // and site_utils.js, which every page loads, is no place for it.
    const TIER_LABEL_MAX_REM = 1.5;
    const TIER_LABEL_MIN_REM = 0.6;

    // Measured with a Range over the text rather than by scrollWidth: the box
    // is a centred flex container, so an oversized name spills out of BOTH
    // sides and scrollWidth counts only the right-hand half.
    function labelOverflows(label) {
        const style = getComputedStyle(label);
        const available = label.clientWidth
            - parseFloat(style.paddingLeft || 0)
            - parseFloat(style.paddingRight || 0);
        if (!(available > 0)) return false;

        const range = document.createRange();
        range.selectNodeContents(label);
        return range.getBoundingClientRect().width > available + 1;
    }

    function tierLabels() {
        return Array.prototype.slice.call(
            document.querySelectorAll('#tier-list-ui .ctl-row .ctl-label'));
    }

    function fitTierLabels() {
        const labels = tierLabels();
        if (!labels.length) return;

        labels.forEach(label => {
            label.style.fontSize = '';
            label.style.whiteSpace = 'nowrap';
        });

        const tooWide = () => labels.some(labelOverflows);

        let size = TIER_LABEL_MAX_REM;
        while (tooWide() && size > TIER_LABEL_MIN_REM) {
            size = Math.round((size - 0.1) * 10) / 10;
            labels.forEach(label => { label.style.fontSize = size + 'rem'; });
        }

        if (tooWide()) {
            labels.forEach(label => { label.style.whiteSpace = ''; });
        }
    }

    // Fitted again once the web font is in, and on resize: measured against the
    // fallback font, a long name settles on the wrong size.
    if (document.fonts && document.fonts.ready && typeof document.fonts.ready.then === 'function') {
        document.fonts.ready.then(() => fitTierLabels());
    }
    let ctlRefitTimer = null;
    window.addEventListener('resize', () => {
        clearTimeout(ctlRefitTimer);
        ctlRefitTimer = setTimeout(fitTierLabels, 120);
    });

    // The changelog, 20 moves a page, newest first.
    const CHANGELOG_PAGE_SIZE = 20;

    async function drawChangelogPage(box, listId, page) {
        // Ordered by created_at AND id, so two moves saved in the same instant
        // cannot swap pages. The count rides on the same request.
        const { data, count } = await client()
            .from('tier_list_changes')
            .select('*', { count: 'exact' })
            .eq('list_id', listId)
            .order('created_at', { ascending: false })
            .order('id', { ascending: false })
            .range(page * CHANGELOG_PAGE_SIZE, page * CHANGELOG_PAGE_SIZE + CHANGELOG_PAGE_SIZE - 1);
        const changes = data || [];

        box.querySelectorAll(':scope > .ctl-change, :scope > .ctl-empty-note, :scope > .ctl-pager')
            .forEach(node => node.remove());

        // A page emptied since it was offered goes back to the newest.
        if (!changes.length && page > 0) return drawChangelogPage(box, listId, 0);
        if (!changes.length) {
            box.appendChild(el('p', 'ctl-empty-note', 'No moves recorded yet.'));
            return;
        }

        changes.forEach(change => {
            const entry = el('div', 'ctl-change');

            const meta = el('div', 'ctl-change-head');
            meta.appendChild(el('span', 'ctl-change-char', labelledName(change.character_id)));

            meta.appendChild(el('span', 'ctl-change-move', moveLabel(change)));
            meta.appendChild(el('span', 'ctl-change-date', new Date(change.created_at).toLocaleDateString()));
            entry.appendChild(meta);

            // Required by the schema, so it is always here to render.
            entry.appendChild(el('p', 'ctl-change-note', change.note));

            box.appendChild(entry);
        });

        const pages = typeof count === 'number'
            ? Math.max(1, Math.ceil(count / CHANGELOG_PAGE_SIZE))
            : (changes.length === CHANGELOG_PAGE_SIZE ? page + 2 : page + 1);
        if (pages < 2) return;

        // Listeners on the buttons themselves: they are built here, with the
        // list's id in hand, and never carry anything user-written.
        const pager = el('div', 'ctl-pager');
        const go = (label, to) => {
            const btn = el('button', 'btn-sys btn-sys-regular ctl-page-btn', label);
            btn.type = 'button';
            btn.addEventListener('click', async () => {
                await drawChangelogPage(box, listId, to);
                box.scrollIntoView({ behavior: window.scrollMotion(), block: 'start' });
            });
            pager.appendChild(btn);
        };
        if (page > 0) go('NEWER', page - 1);
        pager.appendChild(el('span', 'ctl-page-label', `Page ${page + 1} of ${pages}`));
        if (page < pages - 1) go('OLDER', page + 1);
        box.appendChild(pager);
    }

    window.loadCertifiedTierLists = async function () {
        const ui = document.getElementById('tier-list-ui');
        if (!ui || !client()) return;

        await loadRoster();

        // Every published list whole, in one request: the page draws the list it opens
        // on, and the ones a reader picks, without another trip to the database.
        const { data, error } = await client()
            .from('tier_lists')
            .select('*')
            .eq('status', 'published')
            .order('updated_at', { ascending: false });

        if (error) {
            ui.innerHTML = '';
            // The normal state between writing a migration and the release
            // that applies it.
            const missing = error.code === 'PGRST205' || /schema cache/i.test(error.message || '');
            ui.appendChild(el('p', 'empty-tab-msg', missing
                ? 'The certified tier lists arrive with the next release.'
                : 'Tier lists could not be loaded.'));
            return;
        }

        state.lists = data || [];
        state.lists.forEach(l => state.loaded.set(l.slug, l));
        const team = state.lists.find(l => l.kept_by_team);
        state.teamSlug = team ? team.slug : null;
        wireListLinks();

        await landOn(new URLSearchParams(window.location.search).get('list'));

        // Under the page's registry id, whose address reply notices link to.
        if (state.teamSlug) {
            window.loadDiscussionNear('tierlist', { stylesheet: true, placeholder: 'Start a discussion about the tier list…' });
        }

        offerTeamTools().catch(e => console.warn('The tier list team tools did not load:', e.message));
    };
})();
