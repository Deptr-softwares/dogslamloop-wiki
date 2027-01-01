/**
 * The badges page (badges.html): every badge by group, its picture, how it is earned and
 * how many people have it. Signed in, it also marks the reader's own, shows how far
 * they are toward each counted one, and how many of them all they have.
 * @since v1.5
 * @touches window.SITE_BADGES, BADGE_GROUPS, badgeSlot and badgeWords (user_badges.js,
 *   loaded on use, so the account boxes share the one load),
 *   badge_holders (through publicReadClient), my_badge_progress, user_profiles.badges
 *   (the reader's own row), visitCounts (site_account.js, the visiting badges),
 *   .profile-badges-bar (Modals.css), --badge on each card,
 *   which its bar is painted in (badges-page.css)
 * @watch only the highest rank is held, so a rank below it counts as the reader's, and
 *   a rank's holders are everyone at it or above. A secret badge is drawn as ??? until the
 *   reader holds it; its words are still in user_badges.js for anyone reading the source
 * @see docs/shared-code.md
 */
(function () {
    const el = (tag, className, text) => {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined) node.textContent = text;
        return node;
    };
    const number = n => n.toLocaleString('en-US');
    const kindOf = id => String(id).split(':')[0];
    const bar = (share) => {
        const track = el('span', 'profile-badges-bar');
        track.setAttribute('aria-hidden', 'true');
        const done = el('span');
        done.style.width = `${Math.min(100, 100 * share)}%`;
        track.appendChild(done);
        return track;
    };

    // Every kind of badge the reader has. Holding a rank means having passed every one
    // below it.
    function hadBy(held) {
        const badges = window.SITE_BADGES;
        const had = new Set(held.map(kindOf).filter(kind => Object.prototype.hasOwnProperty.call(badges, kind)));
        const top = Math.max(0, ...[...had].map(kind => badges[kind].edits || 0));
        Object.keys(badges).forEach(kind => { if (badges[kind].edits && badges[kind].edits <= top) had.add(kind); });
        return had;
    }

    // badge_holders() counts each account under the rank it holds; a rank's people are
    // everyone at it or above.
    function holdersFrom(rows) {
        const badges = window.SITE_BADGES;
        const held = Object.fromEntries(rows.map(row => [row.badge, Number(row.holders) || 0]));
        const counts = { ...held };
        Object.keys(badges).filter(kind => badges[kind].edits).forEach(kind => {
            counts[kind] = Object.keys(badges)
                .filter(other => badges[other].edits >= badges[kind].edits)
                .reduce((sum, other) => sum + (held[other] || 0), 0);
        });
        return counts;
    }

    async function readHolders() {
        const client = window.publicReadClient || window.supabaseClient;
        const { data, error } = await client.rpc('badge_holders', {}, { get: true });
        if (error) throw error;
        return data || [];
    }

    async function readOwn(userId) {
        const client = window.supabaseClient;
        const [row, progress] = await Promise.all([
            client.from('user_profiles').select('badges').eq('user_id', userId).maybeSingle(),
            client.rpc('my_badge_progress'),
        ]);
        if (row.error) throw row.error;
        if (progress.error) throw progress.error;
        // The visiting badges are counted in this browser, never by the database.
        const visits = progress.data && window.visitCounts ? await window.visitCounts().catch(() => ({})) : {};
        return { held: (row.data && row.data.badges) || [], progress: progress.data && { ...progress.data, ...visits } };
    }

    // A secret badge that is not yours yet: a question mark, and ??? for its words.
    function secretSlot() {
        const slot = el('span', 'user-badge user-badge-medium');
        const mark = el('span', 'user-badge-mark', '?');
        mark.setAttribute('aria-hidden', 'true');
        slot.appendChild(mark);
        return slot;
    }
    function secretWords() {
        const words = el('span', 'badge-words');
        words.append(el('strong', '', '???'), el('span', '', '???'));
        return words;
    }

    function holdersText(count) {
        if (!count) return 'Nobody has it yet';
        if (count === 1) return '1 person already has this';
        return `${number(count)} people already have this`;
    }

    function card(kind, { holders, own }) {
        const badge = window.SITE_BADGES[kind];
        const item = el('li', 'badges-card');
        item.dataset.badge = kind;
        if (badge.color) item.style.setProperty('--badge', badge.color);

        const secret = badge.secret && !(own && own.had.has(kind));
        const words = secret ? secretWords() : window.badgeWords(kind);
        if (badge.ended) words.appendChild(el('span', 'badges-card-ended', 'Cannot be earned any more'));
        const side = el('div', 'badges-card-side');
        if (holders) side.appendChild(el('span', 'badges-card-holders', holdersText(holders[kind])));
        item.append(secret ? secretSlot() : window.badgeSlot(kind, { size: 'medium' }), words, side);

        if (!own) return item;
        if (own.had.has(kind)) {
            item.classList.add('is-had');
            side.appendChild(el('span', 'badges-card-had', 'OBTAINED'));
        } else {
            item.classList.add('is-locked');
            const count = own.progress && badge.counts ? Number(own.progress[badge.counts]) : NaN;
            // A goal the database counts, like every character there is, or a fixed one.
            const goal = own.progress && badge.of ? Number(own.progress[badge.of]) : badge.goal;
            if (Number.isFinite(count) && goal > 0) {
                side.append(el('span', 'badges-card-count', `${number(Math.min(count, goal))} of ${number(goal)}`), bar(count / goal));
            }
        }
        return item;
    }

    function draw(root, { holders, own }) {
        const kinds = Object.keys(window.SITE_BADGES);
        if (own) {
            const had = kinds.filter(kind => own.had.has(kind)).length;
            const mine = el('div', 'badges-mine');
            mine.append(el('span', '', `You have ${number(had)} of ${number(kinds.length)}`), bar(had / kinds.length));
            root.appendChild(mine);
        }
        Object.entries(window.BADGE_GROUPS).forEach(([group, title]) => {
            const inGroup = kinds.filter(kind => window.SITE_BADGES[kind].group === group);
            if (!inGroup.length) return;
            const section = el('section', 'badges-group');
            const heading = el('h2', 'section-title', title);
            heading.id = `badges-${group}`;
            const list = el('ul', 'badges-list');
            list.setAttribute('aria-labelledby', heading.id);
            inGroup.forEach(kind => list.appendChild(card(kind, { holders, own })));
            section.append(heading, list);
            root.appendChild(section);
        });
    }

    /** Draws the page into #badges-root. */
    window.initBadgesPage = async function () {
        const root = document.getElementById('badges-root');
        if (!root || !window.supabaseClient) return;
        const header = el('header', 'home-main-header');
        header.appendChild(el('h1', 'home-main-title', 'Badges'));
        root.appendChild(header);

        // Asked for at once: the reads do not wait on the catalog, only what is made of them.
        const catalog = window.loadSiteFile('js/utility/user_badges.js').then(() => true, error => {
            console.error('[Badges] Could not load the badges:', error);
            return false;
        });
        const { data: { session } } = await window.supabaseClient.auth.getSession();
        const [loaded, rows, mine] = await Promise.all([
            catalog,
            readHolders().catch(error => {
                console.error('[Badges] Could not count who has each badge:', error);
                root.appendChild(el('p', 'badges-note', 'Could not count who has each badge.'));
                return null;
            }),
            session ? readOwn(session.user.id).catch(error => {
                console.error('[Badges] Could not read your badges:', error);
                root.appendChild(el('p', 'badges-note', 'Could not read your badges. Try refreshing.'));
                return null;
            }) : null,
        ]);
        if (!loaded) {
            root.appendChild(el('p', 'badges-note', 'Could not load the badges. Try refreshing.'));
            return;
        }
        draw(root, { holders: rows && holdersFrom(rows), own: mine && { had: hadBy(mine.held), progress: mine.progress } });
    };
})();
