/**
 * The featured guide's fields in a character's Profile form, the same in both editors: a
 * YouTube link, and its title and channel, which YouTube fills in.
 * @since v1.4
 * @touches profile.guide ({ url, title, author }), written in place; youTubeId
 *   (page_render.js), youtube.com/oembed, which answers with a video's title and channel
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

    /**
     * Draws the fields into host, editing profile in place and calling changed after each
     * edit.
     * @since v1.4
     */
    window.initGuideAndPlayers = function (host, profile, changed) {
        host.replaceChildren(guideForm(profile, changed));
    };
})();
