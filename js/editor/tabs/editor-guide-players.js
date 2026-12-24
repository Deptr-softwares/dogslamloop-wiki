/**
 * The featured guide's and the players' fields in a character's Profile form, the same in
 * both editors: a YouTube link, whose title and channel YouTube fills in, and each player's
 * name, note, links, MLG matches (YouTube links, titled the same way) and picture.
 * @since v1.4
 * @touches profile.guide ({ url, title, author }) and profile.players ([{ name, note,
 *   urls, matches: [{ url, title, author }], avatar }]), written in place; youTubeId (page_render.js), linkSiteName and
 *   PLAYER_LIMITS (profile_card.js), openMediaLibraryPicker, confirmDelete, youtube.com/oembed, which
 *   answers with a video's title and channel
 * @watch loaded the first time a Profile form opens (guideAndPlayersForm, editor-tabs.js).
 *   Only a link that can be shown is kept: anything else typed is on screen here and not
 *   in the page's data. YouTube is asked by the editor's browser, never by a reader's.
 * @see docs/editor.md
 */
(function () {
    'use strict';

    const make = (tag, attrs = {}, text = '') => {
        const el = document.createElement(tag);
        Object.entries(attrs).forEach(([name, value]) => el.setAttribute(name, value));
        if (text) el.textContent = text;
        return el;
    };

    let fieldCount = 0;
    /** A field under its label. `address` is one the writing checks and Find & Replace leave alone. */
    function field(tag, label, value, { placeholder = '', address = false } = {}) {
        const id = `guide-players-${++fieldCount}`;
        const el = make(tag, { id, class: tag === 'textarea' ? 'editor-textarea' : 'editor-input', placeholder, ...(address ? { 'data-field': 'url', spellcheck: 'false' } : {}) });
        if (tag === 'textarea') el.rows = 2;
        else el.type = 'text';
        el.value = value == null ? '' : String(value);
        const row = make('div', { class: 'guide-players-row' });
        row.append(make('label', { class: 'editor-field-label', for: id }, label), el);
        return { el, row };
    }

    // The title and the channel of a video, or why there are none.
    async function askYouTube(id) {
        const video = encodeURIComponent(`https://www.youtube.com/watch?v=${id}`);
        let response;
        try {
            response = await fetch(`https://www.youtube.com/oembed?url=${video}&format=json`);
        } catch (e) {
            return { problem: 'YouTube could not be reached. Type the title and the channel yourself.' };
        }
        if (!response.ok) return { problem: 'YouTube will not show this video here. It may be private, deleted, or not allowed on other sites.' };
        const { title, author_name: author } = await response.json();
        return { title, author };
    }

    function guideForm(profile, changed) {
        const guide = { ...profile.guide };
        const group = make('div', { class: 'guide-players-group', 'data-profile-part': 'guide' });
        const link = field('input', 'YouTube link', guide.url, { placeholder: 'https://www.youtube.com/watch?v=...', address: true });
        const title = field('input', 'Title', guide.title, { placeholder: 'Filled in from the link' });
        const author = field('input', 'Channel', guide.author, { placeholder: 'Filled in from the link' });
        const note = make('p', { class: 'config-option-hint', 'aria-live': 'polite' });

        const write = () => {
            if (window.youTubeId(link.el.value)) {
                profile.guide = { url: link.el.value.trim(), title: title.el.value.trim(), author: author.el.value.trim() };
            } else delete profile.guide;
            changed();
        };
        let asked = window.youTubeId(guide.url);
        link.el.addEventListener('input', async () => {
            const id = window.youTubeId(link.el.value);
            const another = id && id !== asked;
            // Never the last video's title over a new one's picture.
            if (another) title.el.value = author.el.value = '';
            write();
            note.textContent = link.el.value.trim() && !id ? 'Not a YouTube link, so nothing shows yet.' : '';
            if (!another) return;
            asked = id;
            note.textContent = 'Reading the title from YouTube...';
            const said = await askYouTube(id);
            // Another link since: that one's answer is on its way.
            if (asked !== id || window.youTubeId(link.el.value) !== id) return;
            note.textContent = said.problem || '';
            if (said.problem) return;
            title.el.value = said.title;
            author.el.value = said.author;
            write();
        });
        [title, author].forEach(({ el }) => el.addEventListener('input', write));

        group.append(
            make('div', { class: 'profile-trivia-title' }, 'Featured guide'),
            make('p', { class: 'config-option-hint' }, 'One YouTube guide for this character. Readers watch it on the page.'),
            link.row, note, title.row, author.row);
        return group;
    }

    // A player's MLG matches, one YouTube link a line, each titled by YouTube once.
    function matchesField(player, write) {
        const { matches: most } = window.PLAYER_LIMITS;
        const box = field('textarea', 'MLG matches, one per line', (player.matches || []).map(m => m.url).join('\n'), { placeholder: 'https://www.youtube.com/watch?v=...', address: true });
        const heard = make('p', { class: 'config-option-hint', 'aria-live': 'polite' });
        let asking = 0;
        const lines = () => box.el.value.split('\n').map(l => l.trim()).filter(Boolean);
        const say = (problem = '') => {
            const bad = lines().filter(line => !window.youTubeId(line));
            const kept = player.matches || [];
            heard.textContent = bad.length ? `Not shown, as only a YouTube link plays here: ${bad.join(', ')}`
                : problem || (asking ? 'Reading the titles from YouTube...'
                    : kept.length > most ? `Only the first ${most} show.`
                        : kept.length ? `Shown as: ${kept.map(m => m.title || m.url).join(', ')}` : '');
        };
        box.el.addEventListener('input', () => {
            const before = player.matches || [];
            player.matches = lines().filter(line => window.youTubeId(line)).map((url) => {
                const known = before.find(m => window.youTubeId(m.url) === window.youTubeId(url));
                return known ? Object.assign(known, { url }) : { url };
            });
            write();
            say();
            // A video is asked about once: a failed answer leaves an empty title, not another try.
            player.matches.filter(m => !('title' in m) && !m.asked).forEach(async (match) => {
                match.asked = true;
                asking++;
                say();
                const answer = await askYouTube(window.youTubeId(match.url));
                asking--;
                Object.assign(match, answer.problem ? { title: '', author: '' } : { title: answer.title, author: answer.author });
                write();
                say(answer.problem);
            });
        });
        say();
        return [box.row, heard];
    }

    function playersForm(profile, changed) {
        const { players: most, links: mostLinks } = window.PLAYER_LIMITS;
        const players = (Array.isArray(profile.players) ? profile.players : []).map(p => ({ ...p }));
        const group = make('div', { class: 'guide-players-group', 'data-profile-part': 'players' });
        const list = make('div', { class: 'guide-players-list' });
        const add = make('button', { type: 'button', class: 'btn-sys btn-sys-green guide-players-add' }, '+ Player');

        // What the page would draw: a player with no name yet is only here, and an empty
        // field is no field.
        const write = () => {
            const kept = players.filter(p => (p.name || '').trim()).map((p) => {
                const urls = (p.urls || []).filter(Boolean);
                const matches = (p.matches || []).filter(m => window.youTubeId(m.url))
                    .map(m => ({ url: m.url, ...(m.title && { title: m.title }), ...(m.author && { author: m.author }) }));
                return { name: p.name.trim(), ...(p.note && { note: p.note }), ...(urls.length && { urls }), ...(matches.length && { matches }), ...(p.avatar && { avatar: p.avatar }) };
            });
            if (kept.length) profile.players = kept;
            else delete profile.players;
            changed();
        };

        const draw = () => {
            list.replaceChildren(...players.map((player) => {
                const card = make('div', { class: 'guide-players-card' });
                const name = field('input', 'Name', player.name, { placeholder: 'Their name' });
                const note = field('textarea', 'Note', player.note, { placeholder: 'Why to watch them. Shown on hover. Format tags work here.' });
                const links = field('textarea', 'Links, one per line', (player.urls || []).join('\n'), { placeholder: 'https://www.youtube.com/@...', address: true });
                const named = make('p', { class: 'config-option-hint', 'aria-live': 'polite' });
                const avatar = field('input', 'Picture', player.avatar, { placeholder: 'Image address, or pick one', address: true });
                const say = () => {
                    const urls = player.urls || [];
                    const bad = urls.filter(url => !window.linkSiteName(url));
                    named.textContent = bad.length ? `Not shown, as only an http or https address links: ${bad.join(', ')}`
                        : urls.length > mostLinks ? `Only the first ${mostLinks} show.`
                            : urls.length ? `Shown as: ${urls.map(window.linkSiteName).join(', ')}` : '';
                };
                say();
                name.el.addEventListener('input', () => { player.name = name.el.value; write(); });
                note.el.addEventListener('input', () => { player.note = note.el.value.trim() ? note.el.value : ''; write(); });
                links.el.addEventListener('input', () => { player.urls = links.el.value.split('\n').map(l => l.trim()).filter(Boolean); say(); write(); });
                const setAvatar = (value) => { player.avatar = String(value).trim(); write(); };
                avatar.el.addEventListener('input', () => setAvatar(avatar.el.value));
                const pick = make('button', { type: 'button', class: 'btn-sys btn-sys-blue' }, 'Pick from Media Library');
                pick.addEventListener('click', () => window.openMediaLibraryPicker((url) => { avatar.el.value = url; setAvatar(url); }));
                const remove = make('button', { type: 'button', class: 'btn-sys btn-sys-red' }, 'Remove');
                remove.addEventListener('click', async () => {
                    if ((player.name || '').trim() && !(await window.confirmDelete('Remove this player?'))) return;
                    players.splice(players.indexOf(player), 1);
                    write();
                    draw();
                });
                const tools = make('div', { class: 'guide-players-tools' });
                tools.append(pick, remove);
                card.append(name.row, note.row, links.row, named, ...matchesField(player, write), avatar.row, tools);
                return card;
            }));
            add.disabled = players.length >= most;
        };
        add.addEventListener('click', () => {
            players.push({ name: '' });
            draw();
            list.lastElementChild.querySelector('input').focus();
        });
        draw();

        group.append(
            make('div', { class: 'profile-trivia-title' }, 'Players to watch'),
            make('p', { class: 'config-option-hint' }, `Up to ${most} notable players of this character. Link only the accounts they made public.`),
            list, add);
        return group;
    }

    /**
     * Draws the fields into host, editing profile in place and calling changed after each
     * edit.
     * @since v1.4
     */
    window.initGuideAndPlayers = function (host, profile, changed) {
        host.replaceChildren(guideForm(profile, changed), playersForm(profile, changed));
    };
})();
