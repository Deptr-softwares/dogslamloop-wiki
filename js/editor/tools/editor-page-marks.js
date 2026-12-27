/**
 * The Badges, Banners and Custom icons parts of Config > Page: the page's two badges, the
 * banners its editors added, the ready-made ones and a custom one to add, and the pictures
 * its text can use as icons. Each is shown in the form as readers see it. And the box that
 * shows the page's house style.
 * @since v1.4
 * @touches desc_data.pageBadges, .pageBanners and .pageIcons on
 *   window.editorMasterDescData, PAGE_BADGES, pageBadgesEl, PAGE_BANNER_OPTIONS,
 *   pageBannersOf and pageBannerEl (page_banners.js), pageIconsOf (format_tags.js),
 *   openMediaLibraryPicker, saveLocalDraft, confirmDelete, drawLivePreviewNow
 * @watch loaded when Config opens, or the House Style button is pressed (editor-config.js). The page's data holds only what
 *   would be drawn: a custom banner with no words yet, or an icon with no picture, is on
 *   screen here and nowhere else.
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
    const button = (cls, text) => make('button', { type: 'button', class: `btn-sys ${cls}` }, text);

    // An empty field is removed, so clearing everything leaves the data as it was.
    function save(field, value) {
        const desc = window.editorMasterDescData;
        if (value) desc[field] = value;
        else delete desc[field];
        window.saveLocalDraft();
    }

    // One choice out of a few, each a button: a colour or an icon.
    function choices(label, options, picked, onPick) {
        const row = make('div', { class: 'page-mark-choices', role: 'group', 'aria-label': label });
        const draw = (now) => row.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.choice === now)));
        options.forEach(({ value, name, cls = '', text = '' }) => {
            const b = make('button', { type: 'button', class: `page-mark-choice ${cls}`.trim(), 'data-choice': value, 'aria-label': name, 'data-tip': name }, text);
            b.addEventListener('click', () => { draw(value); onPick(value); });
            row.appendChild(b);
        });
        draw(picked);
        return row;
    }

    function badgesForm() {
        const picked = { ...window.editorMasterDescData.pageBadges };
        const group = make('fieldset', { class: 'config-group', 'data-page-marks': 'badges' });
        const preview = make('div', { class: 'page-mark-preview' });
        group.append(
            make('legend', { class: 'config-option-label' }, 'Badges'),
            make('span', { class: 'config-option-hint' }, 'On a character page, quality shows by the discussion button and completeness in the discussion. On any other page, both show beside its name. A completeness badge also takes the place of the Work In Progress banner.'));

        const draw = () => {
            const badges = window.pageBadgesEl(picked);
            preview.replaceChildren(...(badges ? [badges] : []));
            group.querySelectorAll('[data-badge-hint]').forEach((hint) => {
                const badge = window.pageBadgesOf(picked)[hint.dataset.badgeHint];
                hint.textContent = badge ? badge.hint : '';
            });
        };
        [['quality', 'Quality'], ['completeness', 'Completeness']].forEach(([kind, label]) => {
            const select = make('select', { class: 'editor-select', id: `page-badge-${kind}` });
            select.append(new Option('None', ''), ...Object.entries(window.PAGE_BADGES[kind]).map(([id, badge]) => new Option(badge.name, id)));
            select.value = window.pageBadgesOf(picked)[kind] ? picked[kind] : '';
            select.addEventListener('change', () => {
                if (select.value) picked[kind] = select.value;
                else delete picked[kind];
                save('pageBadges', Object.keys(picked).length ? { ...picked } : null);
                draw();
            });
            group.append(
                make('label', { class: 'editor-field-label', for: select.id }, label), select,
                make('span', { class: 'config-option-hint', 'data-badge-hint': kind }));
        });
        group.append(preview);
        draw();
        return group;
    }

    function bannersForm() {
        const { ready, tones, icons, limit, titleLength, textLength } = window.PAGE_BANNER_OPTIONS;
        const stored = window.editorMasterDescData.pageBanners;
        const banners = (Array.isArray(stored) ? stored : []).filter(b => b && typeof b === 'object').map(b => ({ ...b }));
        const shown = (banner) => window.pageBannersOf([banner])[0];
        const write = () => {
            const kept = banners.filter(shown);
            save('pageBanners', kept.length ? kept : null);
        };

        const group = make('fieldset', { class: 'config-group', 'data-page-marks': 'banners' });
        const list = make('div', { class: 'page-mark-list' });
        const add = make('div', { class: 'config-actions' });
        const count = make('span', { class: 'config-option-hint', 'data-banner-count': '' });
        group.append(
            make('legend', { class: 'config-option-label' }, 'Banners'),
            make('span', { class: 'config-option-hint' }, 'Shown at the top of the page, under the ones the owner sets.'),
            list, add);

        const customFields = (banner, redraw) => {
            const fields = make('div', { class: 'page-mark-fields' });
            const text = (tag, part, label, most) => {
                const id = `page-banner-${part}-${banners.indexOf(banner)}`;
                const el = make(tag, { class: tag === 'input' ? 'editor-input' : 'editor-textarea', id, maxlength: String(most) });
                if (tag === 'textarea') el.rows = 2;
                el.value = banner[part] || '';
                el.addEventListener('input', () => { banner[part] = el.value; redraw(); write(); });
                fields.append(make('label', { class: 'editor-field-label', for: id }, label), el);
            };
            text('input', 'title', 'Title', titleLength);
            text('textarea', 'text', 'Text', textLength);
            const pick = (part) => (value) => { banner[part] = value; redraw(); write(); };
            fields.append(
                make('span', { class: 'editor-field-label' }, 'Color'),
                choices('Color', tones.map(t => ({ value: t, name: t.charAt(0).toUpperCase() + t.slice(1), cls: `banner-${t}` })), banner.tone, pick('tone')),
                make('span', { class: 'editor-field-label' }, 'Icon'),
                choices('Icon', [{ value: '', name: 'No icon', text: '-' }, ...icons.map(i => ({ value: i, name: i, text: i }))], banner.icon || '', pick('icon')));
            return fields;
        };

        const draw = () => {
            list.replaceChildren(...banners.map((banner, i) => {
                const card = make('div', { class: 'page-mark-card', 'data-banner-card': String(i) });
                const preview = make('div', { class: 'page-mark-preview' });
                const redraw = () => {
                    const now = shown(banner);
                    preview.replaceChildren(now ? window.pageBannerEl(now) : make('p', { class: 'config-option-hint' }, 'Give it a title or a text and it shows here.'));
                };
                redraw();
                const remove = button('btn-sys-red page-mark-remove', 'Remove');
                remove.addEventListener('click', async () => {
                    if (shown(banner) && !(await window.confirmDelete('Remove this banner?'))) return;
                    banners.splice(banners.indexOf(banner), 1);
                    write();
                    draw();
                });
                card.append(preview);
                if (!ready.some(r => r.kind === banner.kind)) card.append(customFields(banner, redraw));
                card.append(remove);
                return card;
            }));

            const full = banners.length >= limit;
            const adder = (label, banner, used = false) => {
                const b = button('btn-sys-regular', label);
                b.disabled = full || used;
                b.addEventListener('click', () => {
                    banners.push(banner());
                    write();
                    draw();
                    const title = list.lastElementChild.querySelector('input');
                    if (title) title.focus();
                });
                return b;
            };
            count.textContent = `${banners.length} of ${limit}`;
            add.replaceChildren(
                adder('+ CUSTOM', () => ({ kind: 'custom', tone: tones[0], icon: icons[0], title: '', text: '' })),
                ...ready.map(r => adder(`+ ${r.title.toUpperCase()}`, () => ({ kind: r.kind }), banners.some(b => b.kind === r.kind))),
                count);
        };
        draw();
        return group;
    }

    function iconsForm() {
        const limit = window.PAGE_ICON_LIMIT;
        const stored = window.editorMasterDescData.pageIcons;
        const icons = (Array.isArray(stored) ? stored : []).filter(icon => icon && typeof icon === 'object')
            .map(icon => ({ name: String(icon.name || ''), src: String(icon.src || '') }));
        const group = make('fieldset', { class: 'config-group', 'data-page-marks': 'icons' });
        const list = make('div', { class: 'config-words' });
        const add = button('btn-sys-regular', '+ ADD ICON');
        const count = make('span', { class: 'config-option-hint', 'data-icon-count': '' });
        const actions = make('div', { class: 'config-actions' });
        actions.append(add, count);
        group.append(
            make('legend', { class: 'config-option-label' }, 'Custom icons'),
            make('span', { class: 'config-option-hint' }, 'Give a picture or a GIF a short name, then write [icon=name] anywhere on this page. They come first in the icon button\'s list.'),
            list, actions);

        const write = () => {
            notes();
            const kept = [...window.pageIconsOf(icons.filter(icon => !isVideo(icon.src)))].map(([name, src]) => ({ name, src }));
            if (JSON.stringify(kept) === JSON.stringify(window.editorMasterDescData.pageIcons || [])) return;
            save('pageIcons', kept.length ? kept : null);
            // The text on screen was drawn with the list as it was. The notebook draws its
            // page again when Config closes.
            if (!window.notebookEditor) window.drawLivePreviewNow(true);
        };
        const isVideo = (src) => /\.(webm|mp4|mov|ogv|m4v)([?#]|$)/i.test(src);
        const noteFor = (icon, i) => {
            if (isVideo(icon.src)) return 'That is a video. Only pictures and GIFs can be icons.';
            if (icon.name && icons.findIndex(other => other.name === icon.name) !== i) return 'Listed twice. The first one is used.';
            return icon.name ? `[icon=${icon.name}]` : '';
        };
        const notes = () => list.querySelectorAll('[data-icon-note]').forEach((note, i) => { note.textContent = noteFor(icons[i], i); });

        const draw = () => {
            list.replaceChildren(...icons.map((icon, i) => {
                const row = make('div', { class: 'config-word-row', 'data-icon-row': String(i) });
                const fields = make('div', { class: 'config-word-main' });
                const preview = make('img', { class: 'format-icon-character', alt: '' });
                const name = make('input', { type: 'text', class: 'editor-input config-word-text', 'aria-label': 'Icon name', placeholder: 'name', maxlength: '64', spellcheck: 'false', autocomplete: 'off' });
                const src = make('input', { type: 'text', class: 'editor-input', 'aria-label': 'Picture address', placeholder: 'Picture or GIF address', spellcheck: 'false' });
                const pick = make('button', { type: 'button', class: 'btn-sys btn-sys-blue', 'aria-label': 'Pick from Media Library', 'data-tip': 'Pick from Media Library' }, '📁');
                const remove = make('button', { type: 'button', class: 'btn-sys btn-sys-red', 'aria-label': 'Delete this icon', 'data-tip': 'Delete this icon' }, '✖');
                const show = () => {
                    const shown = window.pageIconsOf([{ name: 'shown', src: icon.src }]).get('shown');
                    if (shown) preview.src = shown;
                    else preview.removeAttribute('src');
                };
                name.value = icon.name;
                src.value = icon.src;
                show();
                // What [icon=] can write, as it is typed: "Ratio Punch" is ratio-punch.
                name.addEventListener('input', () => {
                    const at = name.selectionStart;
                    icon.name = name.value.toLowerCase().replace(/\s/g, '-').replace(/[^a-z0-9_-]/g, '');
                    if (name.value !== icon.name) {
                        name.value = icon.name;
                        name.setSelectionRange(at, at);
                    }
                    write();
                });
                const setSrc = (value) => { icon.src = value.trim(); show(); write(); };
                src.addEventListener('input', () => setSrc(src.value));
                pick.addEventListener('click', () => window.openMediaLibraryPicker((url) => { src.value = url; setSrc(url); }));
                remove.addEventListener('click', async () => {
                    if ((icon.name || icon.src) && !(await window.confirmDelete('Delete this icon? Any [icon=] that uses it shows as typed.'))) return;
                    icons.splice(icons.indexOf(icon), 1);
                    draw();
                    write();
                });
                fields.append(preview, name, pick, remove);
                row.append(fields, src, make('span', { class: 'config-option-hint config-word-note', 'data-icon-note': '' }));
                return row;
            }));
            notes();
            add.disabled = icons.length >= limit;
            count.textContent = `${icons.length} of ${limit}`;
        };
        add.addEventListener('click', () => {
            icons.push({ name: '', src: '' });
            draw();
            list.lastElementChild.querySelector('input').focus();
        });
        draw();
        return group;
    }

    /**
     * Shows a page's house style, its format tags drawn as on a page.
     * @since v1.1, as part of editor-config.js
     */
    window.showHouseStyle = function (text) {
        if (document.getElementById('editor-house-style-modal')) return;
        const blocks = window.houseStyleBlocks(text);
        const box = make('dialog', { class: 'site-dialog dialog-lg', id: 'editor-house-style-modal', 'aria-labelledby': 'editor-house-style-title' });
        const head = make('div', { class: 'dialog-header' });
        head.append(make('h3', { id: 'editor-house-style-title' }, 'HOUSE STYLE'));
        const body = make('div', { class: 'dialog-body mos-body' });
        if (blocks.length) {
            const words = make('div', { class: 'house-style-text' });
            window.drawBlockListInto(words, blocks);
            body.append(words, make('p', { class: 'mos-footnote' }, 'Written by this page\'s editors for the ones who come after them. Change it in Config > Page.'));
        } else {
            body.append(
                make('p', { class: 'house-style-empty' }, 'This page\'s house style hasn\'t been written yet.'),
                make('p', { class: 'mos-footnote' }, 'Anyone can write it in Config > Page.'));
        }
        const foot = make('div', { class: 'dialog-footer' });
        const ok = make('button', { type: 'button', class: 'btn-sys btn-sys-green', 'data-dialog-close': '', 'data-house-style-ok': '' }, 'OK');
        foot.append(ok);
        box.append(head, body, foot);
        document.body.append(box);
        window.applyInternalStyling();
        box.addEventListener('close', () => box.remove());
        // Only reading in it: a click outside closes it.
        window.openDialog(box, { light: true });
        ok.focus();
    };

    /**
     * Draws the form into host, over the page in the editor.
     * @since v1.4
     */
    window.initPageMarks = function (host) {
        host.replaceChildren(badgesForm(), bannersForm(), iconsForm());
    };
})();
