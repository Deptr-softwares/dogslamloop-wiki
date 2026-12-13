/**
 * The notebook editor's profile card, open: the reader's own card, at its width and
 * place, with a field in place of each piece of its text, in that text's type. The
 * portrait opens a panel over the page (its address, the Media Library and the crop),
 * and a row at the card's foot holds the banner. Previous and Next are drawn, filled
 * in for you, and cannot be edited. A part of the notebook (notebook.js), which loads
 * first; the forms part (notebook-forms.js) opens it in the card's place.
 * @since v1.3
 * @touches the profile it is handed (desc_data.profile, written in place, and put in
 *   window.currentEditorDescData at the first change), PORTRAIT_FOCUS_VALUES
 *   (site_media.js), fillProfilePager (page_render.js), openMediaLibraryPicker
 *   (editor-media.js), autoSizeEditorTextarea and keepFieldOneLine (editor-blocks.js),
 *   confirmDelete, PROFILE_BANNER_HINT (editor-tabs.js), window.notebookParts
 * @watch it writes what today's form writes (initProfileEditor, editor-tabs.js): an
 *   empty quote, speaker, Trivia or banner is no field, a new stat is "New Stat" and
 *   "Value", and Trivia keeps no blank line. It takes no step for Undo while open: the
 *   forms part takes one when the card closes.
 * @see docs/notebook-editor.md
 */
(function () {
    'use strict';

    const nb = window.notebookParts;
    const { make } = nb;

    const BANNER_HINT = () => window.PROFILE_BANNER_HINT || '';

    /**
     * Draws the open card's fields into host, editing profile in place.
     * @since v1.3
     */
    function initProfileCard(host, profile) {
        if (!profile.stats) profile.stats = [];
        // Trivia as the fields show it, blank lines included; the data keeps none.
        const trivia = (Array.isArray(profile.trivia) ? profile.trivia : []).map(line => String(line == null ? '' : line));

        // The page's data holds the card from its first change, as with today's form.
        const changed = () => { nb.data().profile = profile; };
        const setOrDrop = (key, value) => {
            if (String(value).trim()) profile[key] = value;
            else delete profile[key];
            changed();
        };
        const keepTrivia = () => {
            const kept = trivia.filter(line => line.trim() !== '');
            if (kept.length) profile.trivia = kept;
            else delete profile.trivia;
            changed();
        };

        const field = (tag, cls, label, value, placeholder = '') => {
            const attrs = { class: `nb-profile-field${cls ? ` ${cls}` : ''}`, 'aria-label': label, placeholder };
            if (tag === 'textarea') attrs.rows = '1';
            else attrs.type = 'text';
            const el = make(tag, attrs);
            el.value = value == null ? '' : String(value);
            return el;
        };
        const button = (cls, text, label) => make('button', { type: 'button', class: `btn-sys ${cls}`, 'aria-label': label }, text);
        const size = (root) => root.querySelectorAll('textarea.nb-profile-field').forEach(window.autoSizeEditorTextarea);
        // A stat's name and value, each sized to its own text, then both to the taller,
        // so their lines meet.
        const sizeStat = (row) => {
            const pair = Array.from(row.querySelectorAll('textarea.nb-profile-field'));
            pair.forEach(window.autoSizeEditorTextarea);
            const tallest = Math.max(...pair.map(el => el.offsetHeight));
            if (tallest > 0) pair.forEach(el => { el.style.height = `${tallest}px`; });
        };
        // One line, as today's one-line fields: Enter adds no break.
        const oneLine = (el) => el.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && !e.isComposing) e.preventDefault();
        });

        // --- The portrait and its panel ---
        const portraitWrap = make('div', { class: 'nb-profile-portrait-wrap' });
        const portrait = make('button', { type: 'button', class: 'nb-profile-portrait', 'aria-label': 'Portrait: its image and crop', 'aria-expanded': 'false' });
        const panel = make('div', { class: 'nb-profile-panel', role: 'group', 'aria-label': 'Portrait' });
        panel.hidden = true;
        const address = make('input', { type: 'text', class: 'editor-input', 'aria-label': 'Image address', placeholder: 'Image Path/URL (e.g. /medias/images/Portrait.webp)' });
        address.value = profile.image || '';
        const pick = button('btn-sys-blue nb-profile-pick', 'Pick from Media Library', 'Pick the portrait from the Media Library');
        const grid = make('div', { class: 'portrait-focus-grid' });
        const focusOf = () => ((window.PORTRAIT_FOCUS_VALUES || []).includes(profile.imageFocus) ? profile.imageFocus : 'center center');
        (window.PORTRAIT_FOCUS_VALUES || []).forEach(value => {
            const dot = make('button', { type: 'button', class: 'portrait-focus-dot', 'data-focus': value, 'data-tip': value, 'aria-label': `Focus ${value}` });
            grid.appendChild(dot);
        });
        panel.append(
            make('label', { class: 'editor-field-label' }, 'Image address'), address, pick,
            make('span', { class: 'editor-field-label' }, 'Crop focus'), grid);
        portraitWrap.append(portrait, panel);

        // Drawn as the reader draws it: the image at its crop, or the empty square.
        const drawPortrait = () => {
            const shown = profile.image
                ? make('img', { class: 'profile-portrait', alt: 'Character Portrait', src: profile.image })
                : make('div', { class: 'profile-portrait-missing' }, '[No Portrait]');
            // From the allowlist, never the attribute: it lands in a style.
            if (profile.image && (window.PORTRAIT_FOCUS_VALUES || []).includes(profile.imageFocus)) shown.style.setProperty('--portrait-focus', profile.imageFocus);
            portrait.replaceChildren(shown);
            grid.querySelectorAll('.portrait-focus-dot').forEach(d => d.classList.toggle('active', d.dataset.focus === focusOf()));
        };
        const showPanel = (open) => {
            panel.hidden = !open;
            portrait.setAttribute('aria-expanded', open ? 'true' : 'false');
        };
        // The image as typed, as today's form keeps it.
        const setImage = (value) => { profile.image = value; changed(); drawPortrait(); };
        portrait.addEventListener('click', () => {
            showPanel(panel.hidden);
            if (!panel.hidden) address.focus();
        });
        address.addEventListener('input', () => setImage(address.value));
        pick.addEventListener('click', () => window.openMediaLibraryPicker((url) => {
            address.value = url;
            setImage(url);
        }));
        grid.addEventListener('click', (e) => {
            const dot = e.target.closest('.portrait-focus-dot');
            if (!dot || !(window.PORTRAIT_FOCUS_VALUES || []).includes(dot.dataset.focus)) return;
            profile.imageFocus = dot.dataset.focus;
            changed();
            drawPortrait();
        });
        // Escape puts the panel away and leaves the card open.
        panel.addEventListener('keydown', (e) => {
            if (e.key !== 'Escape') return;
            e.stopPropagation();
            showPanel(false);
            portrait.focus();
        });
        host.addEventListener('click', (e) => {
            if (!panel.hidden && !portraitWrap.contains(e.target)) showPanel(false);
        });

        // --- The stats ---
        const stats = make('div', { class: 'profile-stats-container' });
        const drawStats = (focusAt = null) => {
            stats.replaceChildren();
            profile.stats.forEach((stat, idx) => {
                const row = make('div', { class: 'profile-stat-row' });
                const label = field('textarea', 'profile-stat-label', 'Stat name', stat.label, 'Label');
                const value = field('textarea', 'profile-stat-val', 'Stat value', stat.value, 'Value');
                [[label, 'label'], [value, 'value']].forEach(([el, part]) => {
                    oneLine(el);
                    el.addEventListener('input', () => {
                        window.keepFieldOneLine(el);
                        sizeStat(row);
                        profile.stats[idx][part] = el.value;
                        changed();
                    });
                });
                const del = button('btn-sys-red nb-profile-del', '-', 'Remove this stat');
                del.addEventListener('click', async () => {
                    if (!(await window.confirmDelete('Delete this stat?'))) return;
                    profile.stats.splice(idx, 1);
                    changed();
                    drawStats();
                });
                row.append(label, value, del);
                stats.appendChild(row);
            });
            const add = button('btn-sys-green nb-profile-add', '+ Stat', 'Add a stat');
            add.addEventListener('click', () => {
                profile.stats.push({ label: 'New Stat', value: 'Value' });
                changed();
                drawStats(profile.stats.length - 1);
            });
            stats.appendChild(add);
            stats.querySelectorAll('.profile-stat-row').forEach(sizeStat);
            if (focusAt !== null) {
                const label = stats.querySelectorAll('.profile-stat-label')[focusAt];
                label.focus();
                label.select();
            }
        };

        // --- The quote, Trivia and Character Navigation ---
        const desc = make('div', { class: 'profile-desc' });
        const figure = make('figure', { class: 'profile-quote' });
        const quote = field('textarea', '', 'Quote', profile.quote, 'A line the character says');
        const speaker = field('input', '', 'Who says it', profile.quoteSpeaker, 'Who says it');
        const blockquote = make('blockquote');
        const caption = make('figcaption');
        blockquote.appendChild(quote);
        caption.appendChild(speaker);
        figure.append(blockquote, caption);
        quote.addEventListener('input', () => { window.autoSizeEditorTextarea(quote); setOrDrop('quote', quote.value); });
        speaker.addEventListener('input', () => setOrDrop('quoteSpeaker', speaker.value));

        const list = make('ul', { class: 'wiki-block-list profile-trivia' });
        const drawTrivia = (focusAt = null) => {
            list.replaceChildren();
            trivia.forEach((line, idx) => {
                // Marked styled: the page's format-tag pass (applyInternalStyling) draws a
                // list item again from its HTML, which holds no field's text.
                const item = make('li', { class: 'is-styled' });
                const row = make('div', { class: 'nb-profile-line' });
                const text = field('textarea', '', 'Trivia line', line, 'A fact, or Label | details');
                text.addEventListener('input', () => {
                    window.keepFieldOneLine(text);
                    window.autoSizeEditorTextarea(text);
                    trivia[idx] = text.value;
                    keepTrivia();
                });
                // A line holds no break: Enter adds a line under it.
                text.addEventListener('keydown', (e) => {
                    if (e.key !== 'Enter' || e.isComposing) return;
                    e.preventDefault();
                    trivia.splice(idx + 1, 0, '');
                    drawTrivia(idx + 1);
                });
                const del = button('btn-sys-red nb-profile-del', '-', 'Remove this line');
                del.addEventListener('click', async () => {
                    if (trivia[idx].trim() && !(await window.confirmDelete('Delete this line?'))) return;
                    trivia.splice(idx, 1);
                    keepTrivia();
                    drawTrivia();
                });
                row.append(text, del);
                item.appendChild(row);
                list.appendChild(item);
            });
            size(list);
            if (focusAt !== null) list.querySelectorAll('textarea')[focusAt].focus();
        };
        const addTrivia = button('btn-sys-green nb-profile-add', '+ Trivia', 'Add a Trivia line');
        addTrivia.addEventListener('click', () => {
            trivia.push('');
            drawTrivia(trivia.length - 1);
        });
        // Drawn and filled in as on the page, and out of reach: it is not the card's to edit.
        const pager = make('nav', { class: 'profile-pager', 'aria-label': 'Character navigation', 'data-profile-pager': '' });
        pager.hidden = true;
        pager.inert = true;
        desc.append(figure, make('div', { class: 'profile-trivia-title' }, 'Trivia'), list, addTrivia, pager);

        // --- The banner, at the card's foot ---
        const banner = make('div', { class: 'nb-profile-banner' });
        const drawBanner = () => {
            banner.replaceChildren(make('div', { class: 'profile-trivia-title' }, 'Banner'));
            const row = make('div', { class: 'nb-profile-banner-row' });
            row.appendChild(profile.banner
                ? make('img', { class: 'nb-profile-banner-img', alt: 'Banner', src: profile.banner })
                : make('span', { class: 'portrait-focus-empty' }, 'No banner yet'));
            const change = button('btn-sys-blue nb-profile-banner-change', 'Change', 'Change the banner');
            change.addEventListener('click', () => window.openMediaLibraryPicker((url) => {
                setOrDrop('banner', String(url).trim());
                drawBanner();
            }));
            row.appendChild(change);
            if (profile.banner) {
                const remove = button('btn-sys-red nb-profile-banner-remove', 'Remove', 'Remove the banner');
                remove.addEventListener('click', async () => {
                    if (!(await window.confirmDelete('Remove the banner?'))) return;
                    setOrDrop('banner', '');
                    drawBanner();
                });
                row.appendChild(remove);
            }
            banner.append(row, make('p', { class: 'config-option-hint' }, BANNER_HINT()));
        };

        host.replaceChildren(portraitWrap, stats, desc, banner);
        drawPortrait();
        drawStats();
        drawTrivia();
        drawBanner();
        size(desc);
        window.fillProfilePager(host, window.currentEditorCharId);
    }

    nb.share({ initProfileCard });
})();
