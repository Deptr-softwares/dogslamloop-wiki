/**
 * The Badges and Banners parts of Config > Page: the page's two badges, and the banners its
 * editors added, the ready-made ones and a custom one to add. Each is shown in the form as
 * readers see it.
 * @since v1.4
 * @touches desc_data.pageBadges and .pageBanners on window.editorMasterDescData,
 *   PAGE_BADGES, pageBadgesEl, PAGE_BANNER_OPTIONS, pageBannersOf and pageBannerEl
 *   (page_banners.js), saveLocalDraft, confirmDelete
 * @watch loaded when Config opens (editor-config.js). The page's data holds only what
 *   would be drawn: a custom banner with no words yet is on screen here and nowhere else.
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
            make('span', { class: 'config-option-hint' }, 'Shown beside the page\'s name. A completeness badge also takes the place of the Work In Progress banner.'));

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

    /**
     * Draws the form into host, over the page in the editor.
     * @since v1.4
     */
    window.initPageMarks = function (host) {
        host.replaceChildren(badgesForm(), bannersForm());
    };
})();
