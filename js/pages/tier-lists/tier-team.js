/**
 * The tier list team's tools on the Tier List page, under the team's list: its open
 * submissions, each drawn as History's change list with its votes, the ones closed
 * lately, and the team, which a Trusted Tier List Maintainer changes here. Loaded by
 * certified-tier-lists.js for a signed-in member of the team only.
 * @since v1.4
 * @touches tier_list_submissions, list_tier_team(), find_tier_team_candidates(),
 *   set_tier_team_member(), vote_tier_list_submission(), decide_tier_list_submission(),
 *   withdraw_tier_list_submission(), changeListWriter (change_list.js), diff-markers.js,
 *   tierListPage (certified-tier-lists.js), tierListEntry (site_data.js), tierEntryMoves
 *   and tierPartWords (tier-submission.js), siteConfirm and showToast (site_utils.js), style/tier-team.css,
 *   style/change-list.css
 * @watch every author, note, tier and account name is contributor text, so it reaches
 *   the page as text only. What the buttons offer only decides what to show: the
 *   database checks every vote, decision and change to the team again.
 * @see docs/tier-lists.md
 */

(function () {
    const state = {
        role: null,      // 'maintainer' or 'member'
        userId: null,
        list: null,      // the team's list: id, slug
        section: null,
        shown: false,    // whether the team's list is the one on the page
    };

    const client = () => window.supabaseClient;

    function el(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined) node.textContent = text;
        return node;
    }

    function button(label, tone, onClick) {
        const btn = el('button', `btn-sys btn-sys-${tone}`, label);
        btn.type = 'button';
        btn.addEventListener('click', onClick);
        return btn;
    }

    const ART = { portrait: 'Portraits', icon: 'Icons' };

    // A character as the board shows it: a copy by its badge ("Vessel [Ult]").
    function nameOf(key, raw) {
        const id = String(key).split('#')[0];
        const meta = window.tierListPage.roster().get(id);
        const name = meta ? meta.name : id.replace(/_/g, ' ');
        const entry = raw ? window.tierListEntry(raw) : null;
        if (entry && entry.label) return `${name} [${entry.label}]`;
        return String(key).includes('#') ? `${name} (copy)` : name;
    }

    const partWords = (part) => window.tierPartWords(part, nameOf) || String(part || '');

    // What became of the tiers themselves: added, renamed, recoloured, removed and
    // reordered, each as [lead, parts].
    function tierLines(before, after) {
        const lines = [];
        after.forEach(tier => {
            if (tier.from === null || tier.from === undefined) { lines.push(['Added tier:', [tier.name]]); return; }
            const was = before[tier.from] || {};
            if (was.name !== tier.name) lines.push(['Renamed tier:', [was.name, tier.name]]);
            if ((was.color || '') !== (tier.color || '')) lines.push(['New colour:', [tier.name]]);
        });
        before.forEach((tier, index) => {
            if (!after.some(t => t.from === index)) lines.push(['Removed tier:', [tier.name]]);
        });
        const kept = after.filter(t => t.from !== null && t.from !== undefined).map(t => t.from);
        if (kept.some((from, i) => i > 0 && from < kept[i - 1])) {
            lines.push(['Tier order:', [before.map(t => t.name).join(', '), after.map(t => t.name).join(', ')]]);
        }
        return lines;
    }

    // One submission, part by part, in History's change list.
    function drawChanges(container, sub) {
        const out = window.changeListWriter(container);
        const base = sub.base || {};
        const next = sub.proposed || {};
        const arrow = () => [' → '];

        if (Array.isArray(base.tiers) && Array.isArray(next.tiers)) {
            const entries = Array.isArray(sub.entries) ? sub.entries : [];
            tierLines(base.tiers, next.tiers).forEach(([lead, parts]) => out.label(lead, parts, arrow));
            // A tier it sets the order of, as it was and as it will be.
            const rawOf = key => { const entry = entries.find(e => e.key === key); return entry ? (entry.after || entry.before) : null; };
            const names = keys => keys.map(key => nameOf(key, rawOf(key))).join(', ');
            next.tiers.forEach(tier => {
                if (!Array.isArray(tier.order)) return;
                const was = tier.from === null || tier.from === undefined ? null : (base.tiers[tier.from] || {}).order;
                out.label(`Order in ${tier.name}:`, Array.isArray(was) ? [names(was), names(tier.order)] : [names(tier.order)], arrow);
            });
            entries.forEach(entry => {
                const who = nameOf(entry.key, entry.after || entry.before);
                if (window.tierEntryMoves(entry, next.tiers)) {
                    const from = entry.from === null || entry.from === undefined ? null : (base.tiers[entry.from] || {}).name;
                    const to = entry.to === null || entry.to === undefined ? null : (next.tiers[entry.to] || {}).name;
                    out.label(`${who}:`, [window.tierListPage.moveLabel({ from_tier: from, to_tier: to })], arrow);
                    container.appendChild(el('p', 'tier-sub-note', entry.note || ''));
                } else {
                    const was = window.tierListEntry(entry.before) || {};
                    const now = window.tierListEntry(entry.after) || {};
                    out.label(`${who}:`, [`badge ${was.label || 'none'}`, now.label || 'none'], arrow);
                }
            });
        }
        if ('intro' in next) out.block('Tier List Introduction', base.intro, next.intro);
        if ('reasoning' in next) out.block('Reasoning', base.reasoning, next.reasoning);
        if ('game_version' in next) out.label('Game version:', [base.game_version || 'none', next.game_version || 'none'], arrow);
        if ('art_style' in next) out.label('Character art:', [ART[base.art_style] || base.art_style, ART[next.art_style] || next.art_style], arrow);
        out.finish();
    }

    function score(sub) {
        const net = (sub.supporters || []).length - (sub.opposers || []).length;
        return `${net > 0 ? '+' : ''}${net}`;
    }

    function closedWords(sub) {
        const by = sub.forced ? ' by a maintainer' : '';
        if (sub.status === 'applied') return `Applied${by}`;
        if (sub.status === 'rejected') return `Rejected${by}`;
        if (sub.status === 'withdrawn') return 'Withdrawn';
        if (sub.status === 'outdated') return `Outdated: ${partWords(sub.outdated_part)} changed first`;
        return sub.status;
    }

    // After every action: the queue again, and the list when the action changed it.
    async function act(call, args, done) {
        const { data, error } = await client().rpc(call, args);
        if (error) { window.showToast(error.message || 'That did not work.'); return; }
        const said = done ? done(data) : '';
        if (said) window.showToast(said);
        if (data === 'applied') await window.tierListPage.reload(state.list.slug);
        else await drawSubmissions();
    }

    const STATUS_WORDS = { applied: 'Applied.', rejected: 'Rejected.', outdated: 'Closed as outdated.', open: 'Vote counted.' };

    function voteButton(label, tone, choice, mine, sub) {
        const on = mine === choice;
        const btn = button(label, tone, () => act('vote_tier_list_submission',
            { submission_id: sub.id, choice: on ? 'none' : choice },
            status => (on && status === 'open' ? 'Vote taken back.' : STATUS_WORDS[status] || '')));
        btn.classList.toggle('is-active', on);
        btn.setAttribute('aria-pressed', on ? 'true' : 'false');
        return btn;
    }

    function actions(sub) {
        const row = el('div', 'tier-sub-actions');
        if (sub.author_id === state.userId) {
            row.appendChild(button('WITHDRAW', 'red', async () => {
                if (!(await window.siteConfirm('Withdraw this submission?', { confirmText: 'WITHDRAW' }))) return;
                act('withdraw_tier_list_submission', { submission_id: sub.id }, () => 'Withdrawn.');
            }));
        } else {
            const mine = (sub.supporters || []).includes(state.userId) ? 'support'
                : ((sub.opposers || []).includes(state.userId) ? 'oppose' : 'none');
            row.appendChild(voteButton('SUPPORT', 'green', 'support', mine, sub));
            row.appendChild(voteButton('OPPOSE', 'red', 'oppose', mine, sub));
        }
        if (state.role === 'maintainer') {
            row.appendChild(button('APPROVE NOW', 'green', async () => {
                if (!(await window.siteConfirm('Approve this submission without waiting for the votes?', { confirmText: 'APPROVE' }))) return;
                act('decide_tier_list_submission', { submission_id: sub.id, approve: true }, status => STATUS_WORDS[status] || '');
            }));
            row.appendChild(button('REJECT NOW', 'red', async () => {
                if (!(await window.siteConfirm('Reject this submission without waiting for the votes?', { confirmText: 'REJECT' }))) return;
                act('decide_tier_list_submission', { submission_id: sub.id, approve: false }, () => 'Rejected.');
            }));
        }
        return row;
    }

    // Joins the page before its parts are drawn: the change list finds the boxes it
    // fills by id.
    function card(sub, open, host) {
        const box = el('div', 'tier-sub');
        box.dataset.submission = sub.id;
        const head = el('div', 'tier-sub-head');
        head.appendChild(el('span', 'tier-sub-author', sub.author_name));
        head.appendChild(el('span', 'tier-sub-date', new Date(sub.created_at).toLocaleDateString()));
        head.appendChild(open ? el('span', 'tier-sub-score', score(sub)) : el('span', 'tier-sub-status', closedWords(sub)));
        box.appendChild(head);

        const changes = el('div', 'tier-sub-changes');
        host.appendChild(box);
        if (open) {
            box.appendChild(changes);
            drawChanges(changes, sub);
            box.appendChild(actions(sub));
        } else {
            // Closed ones fold away: what is still open is what needs the team.
            const more = el('details', 'tier-sub-more');
            more.appendChild(el('summary', null, 'What it changed'));
            more.appendChild(changes);
            more.addEventListener('toggle', () => { if (more.open && !changes.children.length) drawChanges(changes, sub); });
            box.appendChild(more);
        }
    }

    async function drawSubmissions() {
        const openHost = state.section.querySelector('.tier-team-open');
        const closedHost = state.section.querySelector('.tier-team-closed');
        const [open, closed] = await Promise.all([
            client().from('tier_list_submissions').select('*')
                .eq('list_id', state.list.id).eq('status', 'open').order('created_at', { ascending: true }),
            client().from('tier_list_submissions').select('*')
                .eq('list_id', state.list.id).neq('status', 'open').order('closed_at', { ascending: false }).limit(10),
        ]);
        openHost.innerHTML = '';
        closedHost.innerHTML = '';
        if (open.error || closed.error) {
            openHost.appendChild(el('p', 'loading-msg loading-msg-error', 'Could not load the submissions. Try reloading the page.'));
            return;
        }
        if (!open.data.length) openHost.appendChild(el('p', 'ctl-empty-note', 'Nothing waiting for a vote.'));
        open.data.forEach(sub => card(sub, true, openHost));
        if (!closed.data.length) closedHost.appendChild(el('p', 'ctl-empty-note', 'Nothing closed yet.'));
        closed.data.forEach(sub => card(sub, false, closedHost));
    }

    function roleWords(person) {
        const words = person.site_owner ? 'Site owner, Trusted Tier List Maintainer'
            : (person.is_maintainer ? 'Trusted Tier List Maintainer' : 'Member');
        return person.banned ? `${words} (banned)` : words;
    }

    async function setRole(userId, role, done) {
        const { error } = await client().rpc('set_tier_team_member', { target_user_id: userId, team_role: role });
        if (error) { window.showToast(error.message || 'That did not work.'); return; }
        window.showToast(done);
        await drawTeam();
    }

    async function drawTeam() {
        const host = state.section.querySelector('.tier-team-roster');
        const { data, error } = await client().rpc('list_tier_team');
        host.innerHTML = '';
        if (error) {
            host.appendChild(el('p', 'loading-msg loading-msg-error', 'Could not load the team. Try reloading the page.'));
            return;
        }
        (data || []).forEach(person => {
            const row = el('div', 'tier-team-row');
            row.dataset.userId = person.user_id;
            row.appendChild(el('span', 'tier-team-name', person.display_name));
            row.appendChild(el('span', 'tier-team-role', roleWords(person)));
            if (state.role === 'maintainer' && !person.site_owner) {
                const tools = el('div', 'tier-team-tools');
                tools.appendChild(person.is_maintainer
                    ? button('MAKE MEMBER', 'regular', () => setRole(person.user_id, 'member', 'Now a member.'))
                    : button('MAKE MAINTAINER', 'regular', () => setRole(person.user_id, 'maintainer', 'Now a maintainer.')));
                tools.appendChild(button('REMOVE', 'red', async () => {
                    if (!(await window.siteConfirm(`Take ${person.display_name} off the team?`, { confirmText: 'REMOVE' }))) return;
                    setRole(person.user_id, 'none', 'Taken off the team.');
                }));
                row.appendChild(tools);
            }
            host.appendChild(row);
        });
    }

    async function findPeople() {
        const field = state.section.querySelector('.tier-team-find');
        const host = state.section.querySelector('.tier-team-found');
        const { data, error } = await client().rpc('find_tier_team_candidates', { search_query: field.value });
        host.innerHTML = '';
        if (error) { host.appendChild(el('p', 'loading-msg loading-msg-error', error.message || 'Could not search.')); return; }
        if (!data || !data.length) { host.appendChild(el('p', 'ctl-empty-note', 'Nobody by that name.')); return; }
        data.forEach(person => {
            const row = el('div', 'tier-team-row');
            row.appendChild(el('span', 'tier-team-name', person.display_name));
            if (person.on_team) {
                row.appendChild(el('span', 'tier-team-role', 'On the team'));
            } else {
                const tools = el('div', 'tier-team-tools');
                tools.appendChild(button('ADD', 'green', () => setRole(person.user_id, 'member', 'Added.').then(findPeople)));
                tools.appendChild(button('ADD AS MAINTAINER', 'regular', () => setRole(person.user_id, 'maintainer', 'Added.').then(findPeople)));
                row.appendChild(tools);
            }
            host.appendChild(row);
        });
    }

    function buildSection() {
        const section = el('section', 'wiki-section tier-team-section hidden');
        section.id = 'tier-team-section';
        section.appendChild(el('h2', 'section-title', 'Tier List Team'));
        section.appendChild(el('h3', 'ctl-subheading', 'Open Submissions'));
        section.appendChild(el('div', 'tier-team-open'));
        section.appendChild(el('h3', 'ctl-subheading', 'Recently Closed'));
        section.appendChild(el('div', 'tier-team-closed'));
        section.appendChild(el('h3', 'ctl-subheading', 'The Team'));
        section.appendChild(el('div', 'tier-team-roster'));

        if (state.role === 'maintainer') {
            const add = el('div', 'tier-team-add');
            const field = el('input', 'editor-input tier-team-find');
            field.type = 'text';
            field.placeholder = 'Display name';
            field.setAttribute('aria-label', 'Find an account by its display name');
            field.addEventListener('keydown', (e) => { if (e.key === 'Enter') findPeople(); });
            add.appendChild(field);
            add.appendChild(button('FIND', 'regular', findPeople));
            section.appendChild(add);
            section.appendChild(el('div', 'tier-team-found'));
        }

        const anchor = document.getElementById('tier-people-section') || document.getElementById('tier-board-section');
        anchor.after(section);
        return section;
    }

    // Beside EDIT MY LIST: the tier editor on the team's list.
    function editButton(show) {
        let link = document.getElementById('btn-edit-team-list');
        if (!link) {
            const actionsHost = document.querySelector('.tierlist-sidebar-actions');
            if (!actionsHost) return;
            link = el('a', 'btn-sys btn-sys-regular tab-editor-btn-sidebar');
            link.id = 'btn-edit-team-list';
            const root = typeof window.getRootPath === 'function' ? window.getRootPath() : '../../';
            link.href = `${root}tier-editor.html?list=${encodeURIComponent(state.list.slug)}`;
            const icon = el('span', 'px-icon');
            icon.setAttribute('aria-hidden', 'true');
            icon.style.setProperty('--px-icon', "url('/medias/icons/edit.png')");
            link.append(icon, 'EDIT THE TEAM LIST');
            actionsHost.appendChild(link);
        }
        // .tab-editor-btn-sidebar shows only with is-active, as the edit button beside it.
        link.classList.toggle('is-active', show);
    }

    async function show(row) {
        state.shown = !!(row && row.kept_by_team);
        state.section.classList.toggle('hidden', !state.shown);
        editButton(state.shown);
        if (state.shown) await Promise.all([drawSubmissions(), drawTeam()]);
        if (typeof window.refreshTOC === 'function') window.refreshTOC();
    }

    /**
     * Draws the team's tools for a member, and keeps them beside the team's list as
     * the reader moves between lists.
     * @param {{ role: string, userId: string, list: { id, slug }, shown: Object|null }} opts
     *   `shown` is the list on the page as this loads.
     */
    window.initTierTeam = async function ({ role, userId, list, shown }) {
        state.role = role;
        state.userId = userId;
        state.list = list;
        await Promise.all([
            window.loadSiteFile('style/change-list.css'),
            window.loadSiteFile('style/tier-team.css'),
            window.loadSiteFile('js/utility/diff-markers.js'),
            window.loadSiteFile('js/utility/change_list.js'),
            window.loadSiteFile('js/pages/tier-lists/tier-submission.js'),
        ]);
        state.section = buildSection();
        document.addEventListener('tier-list-shown', (e) => { show(e.detail.row); });
        await show(shown);
        // An inbox notice links here, to a section the browser could not find on load.
        if (state.shown && window.location.hash === `#${state.section.id}`) {
            state.section.scrollIntoView({ behavior: window.scrollMotion(), block: 'start' });
        }
    };
})();
