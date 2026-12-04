/**
 * The format toolbar over the Block list: which field it writes into (the last one
 * focused, and fields outside the builder marked data-format-field), Ctrl+B and the
 * other hotkeys, the tag buttons, and the colour, section link and icon pickers.
 * initStrategyBlockBuilder (editor-blocks.js) calls initFormatToolbar on each draw.
 * @since v0.4, as part of editor.js
 * @touches the builder's markup (#btn-format-color, #format-jump-popup,
 *   #format-icon-popup), the colours (editor-colors.js), collectSectionTargets and
 *   the icon groups (format_tags.js), updateLivePreview (editor-sync.js)
 * @watch the document listeners for outside fields are replaced on every draw
 *   (window._formatFieldHandlers), so a tab switch never leaves one holding the
 *   previous builder. The Escape key for the pickers is the builder's.
 * @see docs/block-editor.md
 */

/**
 * Wires the toolbar inside `container`, the builder just drawn.
 */
window.initFormatToolbar = function (container) {
    let lastFocusedInput = null;
    let lastSelection = { start: 0, end: 0 };
    
    // On the whole builder: the Gallery bin is a sibling of #block-list. The guard
    // below decides, not the host.
    container.addEventListener('focusin', (e) => {
        // Inside a card or a Gallery bin row only: the toolbar writes into whatever was
        // last focused, and a folder's name is not content.
        if (!e.target.closest) return;
        if (!e.target.closest('.block-card') && !e.target.closest('.gallery-bin-row')) return;
        if(e.target.tagName === 'TEXTAREA' || (e.target.tagName === 'INPUT' && e.target.type === 'text')) {
            lastFocusedInput = e.target;
        }
    });
    const saveSelection = (e) => {
        if(e.target === lastFocusedInput) {
            lastSelection.start = lastFocusedInput.selectionStart;
            lastSelection.end = lastFocusedInput.selectionEnd;
        }
    };
    container.addEventListener('mouseup', saveSelection);
    container.addEventListener('keyup', saveSelection);

    // Applies a Ctrl+key format to a field already found to be content.
    const formatHotkey = (e) => {
        let formatTag = null;
        if (e.key.toLowerCase() === 'b') formatTag = 'b';
        else if (e.key.toLowerCase() === 'i') formatTag = 'i';
        else if (e.key.toLowerCase() === 'u') formatTag = 'u';
        else if (e.key === '5') formatTag = 's';
        else if (e.key.toLowerCase() === 'c' && e.shiftKey) formatTag = 'code';
        else if (e.key.toLowerCase() === 'k') formatTag = 'url';

        if (formatTag) {
            e.preventDefault(); // not the browser's own save or bold
            
            lastFocusedInput = e.target;
            lastSelection.start = e.target.selectionStart;
            lastSelection.end = e.target.selectionEnd;
            applyFormat(formatTag);
        }
    };

    container.addEventListener('keydown', (e) => {
        if (!e.ctrlKey && !e.metaKey) return;

        const isInput = ['INPUT', 'TEXTAREA'].includes(e.target.tagName);
        if (!isInput) return;
        // Content fields only: this listener covers the whole builder, colour hex and
        // link search included.
        if (!e.target.closest('.block-card') && !e.target.closest('.gallery-bin-row')) return;

        formatHotkey(e);
    });

    // Fields outside the builder carry `data-format-field` (the Combo Card's Name,
    // drawn above its write-up). On `document`, and replaced on every init, so a tab
    // switch never leaves one holding the previous builder.
    const outsideField = (el) => !!(el && el.matches && el.matches('[data-format-field]')
        && !container.contains(el));
    if (window._formatFieldHandlers) {
        Object.entries(window._formatFieldHandlers)
            .forEach(([type, fn]) => document.removeEventListener(type, fn));
    }
    window._formatFieldHandlers = {
        focusin: (e) => { if (outsideField(e.target)) lastFocusedInput = e.target; },
        mouseup: (e) => { if (outsideField(e.target)) saveSelection(e); },
        keyup: (e) => { if (outsideField(e.target)) saveSelection(e); },
        keydown: (e) => {
            if ((e.ctrlKey || e.metaKey) && outsideField(e.target)) formatHotkey(e);
        },
    };
    Object.entries(window._formatFieldHandlers)
        .forEach(([type, fn]) => document.addEventListener(type, fn));

    const formatToolbar = container.querySelector('.format-toolbar');
    
    formatToolbar.addEventListener('mousedown', (e) => {
        if (e.target.closest('.format-btn') || e.target.closest('.color-preset-btn')) e.preventDefault(); 
    });

    const applyFormat = async (tag, value = null, fallbackText = '') => {
        if (!lastFocusedInput) return;
        // Taken before the await: the link prompt is a modal, and focus moves meanwhile.
        const field = lastFocusedInput;
        const start = lastSelection.start !== undefined ? lastSelection.start : field.selectionStart;
        const end = lastSelection.end !== undefined ? lastSelection.end : field.selectionEnd;
        const text = field.value;
        // A section link with nothing highlighted is named after its section, never an
        // empty link nobody can see.
        const selectedText = text.substring(start, end) || fallbackText;

        let openTag = `[${tag}]`;

        if (tag === 'url' && !value) {
            const linkTarget = await window.customPrompt(
                'Enter the URL or relative path:', { placeholder: 'https://example.com  or  /characters/Boomcat/' });
            if (!linkTarget) return;
            openTag = `[url=${linkTarget}]`;
        } else if (value) {
            openTag = `[${tag}=${value}]`;
        }

        let closeTag = `[/${tag}]`;

        const newText = text.substring(0, start) + openTag + selectedText + closeTag + text.substring(end);
        field.value = newText;

        field.dispatchEvent(new Event('input', { bubbles: true }));
        field.focus();
        // From the inserted text, so the caret is right when the fallback gave the label.
        field.setSelectionRange(start + openTag.length, start + openTag.length + selectedText.length);
    };

    // A tag that wraps nothing (a mini icon) goes in at the caret, before any
    // highlighted text, and the caret ends after it.
    const insertTag = (tag) => {
        if (!lastFocusedInput) return;
        const field = lastFocusedInput;
        const at = lastSelection.start !== undefined ? lastSelection.start : field.selectionStart;
        field.value = field.value.substring(0, at) + tag + field.value.substring(at);
        field.dispatchEvent(new Event('input', { bubbles: true }));
        field.focus();
        field.setSelectionRange(at + tag.length, at + tag.length);
        lastSelection.start = lastSelection.end = at + tag.length;
    };

    formatToolbar.addEventListener('click', (e) => {
        const btn = e.target.closest('.format-btn');
        if (btn && btn.hasAttribute('data-tag')) applyFormat(btn.getAttribute('data-tag'));
    });

    const colorBtn = container.querySelector('#btn-format-color');
    const colorPopup = container.querySelector('#format-color-popup');

    // Pulls the popup back inside whatever clips it. Measured, since the overflow
    // depends on where the button sits and how wide the pane is. Left is reset
    // first, and it only ever pulls left.
    function keepColorPopupOnScreen(popup) {
        popup.style.left = '';

        let clipper = popup.parentElement;
        while (clipper && clipper !== document.body) {
            const style = getComputedStyle(clipper);
            if (/(auto|scroll|hidden)/.test(style.overflowX + style.overflowY)) break;
            clipper = clipper.parentElement;
        }
        const bounds = (clipper && clipper !== document.body)
            ? clipper.getBoundingClientRect()
            : { left: 0, right: window.innerWidth, top: 0 };
        const limit = Math.min(bounds.right, window.innerWidth) - 8;

        const overflow = popup.getBoundingClientRect().right - limit;
        if (overflow > 0) popup.style.left = `${-overflow}px`;

        // Upward too: the popup opens above its button in a scrolling pane, so the
        // presets' scroll region is capped to the room above. Measured, since the
        // swatches grow with the roster; the custom picker below it stays in view.
        const scroll = popup.querySelector('.format-color-presets-scroll');
        if (!scroll) return;

        scroll.style.maxHeight = '';
        const top = popup.getBoundingClientRect().top;
        const ceiling = Math.max(bounds.top, 0) + 8;
        if (top < ceiling) {
            const room = scroll.getBoundingClientRect().height - (ceiling - top);
            // Below this it would be a useless sliver: better clipped.
            scroll.style.maxHeight = `${Math.max(room, 80)}px`;
        }
    }

    if (colorBtn && colorPopup) {
        // Filled on open, so it is measured with the Recent row in it.
        const recentSlot = colorPopup.querySelector('[data-recent-slot]');
        colorBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            colorPopup.classList.toggle('hidden');
            if (colorPopup.classList.contains('hidden')) return;
            if (recentSlot) recentSlot.innerHTML = recentColorsHTML(true);
            keepColorPopupOnScreen(colorPopup);
        });

        colorPopup.addEventListener('click', (e) => {
            // Not .color-preset-btn: every member of that class carries data-color (a test
            // checks), and the plain-colour handler would wrap a gradient in an empty [color=].
            const gradient = e.target.closest('.gradient-preset-btn');
            if (gradient) {
                const value = gradient.getAttribute('data-gradient');
                rememberColors(value.split(','));
                applyFormat('multicolor', value);
                colorPopup.classList.add('hidden');
                return;
            }

            const preset = e.target.closest('.color-preset-btn');
            if (preset) {
                rememberColors([preset.getAttribute('data-color')]);
                applyFormat('color', preset.getAttribute('data-color'));
                colorPopup.classList.add('hidden');
            }
        });

        // The popup, not the container: a side bar or folder popup repeats the ids.
        const gradientBuilder = wireGradientBuilder(colorPopup, (stops) => {
            rememberColors(stops);
            applyFormat('multicolor', stops.join(','));
            colorPopup.classList.add('hidden');
        });

        initColorPicker(container, (hex) => {
            rememberColors([hex]);
            applyFormat('color', hex);
            colorPopup.classList.add('hidden');
        }, gradientBuilder ? gradientBuilder.pickerChanged : null);

        document.addEventListener('click', (e) => {
            if (!e.target.closest('#format-color-popup') && !e.target.closest('#btn-format-color')) {
                colorPopup.classList.add('hidden');
            }
        });
    }

    // The section link picker, from collectSectionTargets over desc_data: the editor
    // draws only the tab being edited, so a list from the page would stay in that tab.
    const jumpBtn = container.querySelector('#btn-format-jump');
    const jumpPopup = container.querySelector('#format-jump-popup');
    const jumpList = container.querySelector('#format-jump-list');
    const jumpSearch = container.querySelector('#format-jump-search');

    if (jumpBtn && jumpPopup && jumpList) {

        // A section title is contributor-written: data- attributes and a delegated
        // listener, never an inline handler.
        const itemHTML = (target, cls) =>
            `<button type="button" class="${cls}"
                     data-anchor="${window.escapeHtml(target.id)}"
                     data-title="${window.escapeHtml(target.title)}">${window.escapeHtml(target.title)}</button>`;

        const renderJumpList = (filter) => {
            const data = window.currentEditorDescData || window.editorMasterDescData || {};
            const frame = window.currentEditorFrameData || window.editorMasterFrameData || {};
            const all = typeof window.collectSectionTargets === 'function'
                ? window.collectSectionTargets(data, frame)
                : [];

            const needle = String(filter || '').trim().toLowerCase();
            const hit = (text) => text.toLowerCase().includes(needle);

            // A section stays when one of its headings matches, or the match would vanish
            // inside it.
            const shown = !needle ? all : all
                .map(t => {
                    const kids = t.children.filter(c => hit(c.title));
                    if (hit(t.title) || hit(t.tabLabel)) return { ...t, matchedChildren: kids };
                    if (kids.length) return { ...t, matchedChildren: kids, childOnly: true };
                    return null;
                })
                .filter(Boolean);

            if (!shown.length) {
                jumpList.innerHTML = `<p class="format-jump-empty">${
                    all.length ? 'No section matches that.' : 'This page has no named sections yet.'
                }</p>`;
                return;
            }

            // Two levels, like the table of contents, but shut by default: a filled-in page
            // has over a hundred headings, and the picker is for finding one.
            let html = '';
            let lastTab = null;
            shown.forEach(target => {
                if (target.tab !== lastTab) {
                    html += `<div class="format-jump-group">${window.escapeHtml(target.tabLabel)}</div>`;
                    lastTab = target.tab;
                }

                const children = needle ? (target.matchedChildren || []) : target.children;
                // Open when the search found the children, or the match would be hidden.
                const open = !!needle && children.length > 0;

                html += '<div class="format-jump-row">';
                html += itemHTML(target, 'format-jump-item');
                if (children.length) {
                    html += `<button type="button" class="format-jump-toggle" aria-expanded="${open}"
                                     aria-label="Sections inside ${window.escapeHtml(target.title)}">▼</button>`;
                }
                html += '</div>';

                if (children.length) {
                    html += `<div class="format-jump-children${open ? '' : ' hidden'}">`
                          + children.map(c => itemHTML(c, 'format-jump-item format-jump-item-minor')).join('')
                          + '</div>';
                }
            });
            jumpList.innerHTML = html;
        };

        jumpBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            const opening = jumpPopup.classList.contains('hidden');
            jumpPopup.classList.toggle('hidden');
            if (!opening) return;
            if (jumpSearch) jumpSearch.value = '';
            renderJumpList('');
            keepColorPopupOnScreen(jumpPopup);
        });

        // The toolbar's mousedown guard covers .format-btn only, and the selection this
        // wraps dies once focus moves.
        jumpPopup.addEventListener('mousedown', (e) => {
            if (!e.target.closest('.format-jump-search')) e.preventDefault();
        });

        if (jumpSearch) {
            jumpSearch.addEventListener('input', () => renderJumpList(jumpSearch.value));
        }

        jumpList.addEventListener('click', (e) => {
            const toggle = e.target.closest('.format-jump-toggle');
            if (toggle) {
                const children = toggle.parentElement && toggle.parentElement.nextElementSibling;
                if (!children) return;
                const open = children.classList.toggle('hidden') === false;
                toggle.setAttribute('aria-expanded', String(open));
                return;
            }

            const item = e.target.closest('.format-jump-item');
            if (!item) return;
            applyFormat('url', `#${item.getAttribute('data-anchor')}`, item.getAttribute('data-title'));
            jumpPopup.classList.add('hidden');
        });

        document.addEventListener('click', (e) => {
            if (!e.target.closest('#format-jump-popup') && !e.target.closest('#btn-format-jump')) {
                jumpPopup.classList.add('hidden');
            }
        });
    }

    // The icon picker: the groups format_tags.js draws for [icon=]. A character
    // with no icon uploaded is left out, since its tag would come back as text.
    const iconBtn = container.querySelector('#btn-format-icon');
    const iconPopup = container.querySelector('#format-icon-popup');
    const iconList = container.querySelector('#format-icon-list');
    const iconSearch = container.querySelector('#format-icon-search');

    if (iconBtn && iconPopup && iconList) {
        // null until the roster and its icons are in, then [{ id, name, src }].
        let characters = null;
        let charactersFailed = false;

        const iconLoads = (src) => new Promise(resolve => {
            const img = new Image();
            img.onload = () => resolve(img.naturalWidth > 0);
            img.onerror = () => resolve(false);
            img.src = src;
        });
        const loadCharacters = async () => {
            const roster = await window.loadCharacterRoster();
            const rows = [...roster.entries()]
                .filter(([, entry]) => !entry.hidden)
                .map(([id, entry]) => ({ id, name: entry.name, src: '/' + window.rosterIconPath(id) }));
            const uploaded = await Promise.all(rows.map(row => iconLoads(row.src)));
            return rows.filter((row, i) => uploaded[i]);
        };

        const renderIconList = (filter) => {
            const needle = String(filter || '').trim().toLowerCase();
            const hit = (name) => !needle || String(name).toLowerCase().includes(needle);
            const accolades = (window.ACCOLADES || []).filter(a => hit(a.name));
            const people = (characters || []).filter(c => hit(c.name));
            const site = (window.UI_ICONS || []).filter(i => hit(i.name) || hit(i.id));

            let html = '';
            if (accolades.length) {
                html += '<div class="format-jump-group">Accolades</div>' + accolades.map(a =>
                    `<button type="button" class="format-jump-item format-icon-item" data-icon="accolade/${window.escapeHtml(a.id)}">`
                    + `<span class="format-icon-glyph" style="color: ${window.escapeHtml(a.color)}">${window.accoladeIconHTML(a)}</span>`
                    + `<span>${window.escapeHtml(a.name)}</span></button>`).join('');
            }
            if (people.length) {
                html += '<div class="format-jump-group">Characters</div>' + people.map(c =>
                    `<button type="button" class="format-jump-item format-icon-item" data-icon="character/${window.escapeHtml(c.id)}">`
                    + `<img class="format-icon-character" src="${window.escapeHtml(c.src)}" alt="">`
                    + `<span>${window.escapeHtml(c.name)}</span></button>`).join('');
            } else if (!needle && (charactersFailed || !characters)) {
                html += '<div class="format-jump-group">Characters</div>' + (charactersFailed
                    ? '<p class="format-jump-empty">The characters could not be loaded.</p>'
                    : '<p class="loading-msg loading-msg-busy">Loading the characters...</p>');
            }
            // The site's own icons, [icon=ui/<id>], after the characters.
            if (site.length) {
                html += '<div class="format-jump-group">UI</div>' + site.map(i =>
                    `<button type="button" class="format-jump-item format-icon-item" data-icon="ui/${window.escapeHtml(i.id)}">`
                    + `<span class="format-icon-glyph">${window.uiIconHTML(i.id)}</span>`
                    + `<span>${window.escapeHtml(i.name)}</span></button>`).join('');
            }
            iconList.innerHTML = html || '<p class="format-jump-empty">No icon matches that.</p>';
        };

        iconBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            const opening = iconPopup.classList.contains('hidden');
            iconPopup.classList.toggle('hidden');
            if (!opening) return;
            if (iconSearch) iconSearch.value = '';
            renderIconList('');
            keepColorPopupOnScreen(iconPopup);
            if (characters || charactersFailed) return;
            loadCharacters().then(list => { characters = list; }, err => {
                console.error('The icon picker could not load the characters:', err);
                charactersFailed = true;
            }).then(() => {
                if (!iconPopup.classList.contains('hidden')) renderIconList(iconSearch ? iconSearch.value : '');
            });
        });

        // The selection the icon goes in at dies once focus moves.
        iconPopup.addEventListener('mousedown', (e) => {
            if (!e.target.closest('.format-jump-search')) e.preventDefault();
        });
        if (iconSearch) iconSearch.addEventListener('input', () => renderIconList(iconSearch.value));

        iconList.addEventListener('click', (e) => {
            const item = e.target.closest('.format-icon-item');
            if (!item) return;
            insertTag(`[icon=${item.getAttribute('data-icon')}]`);
            iconPopup.classList.add('hidden');
        });

        document.addEventListener('click', (e) => {
            if (!e.target.closest('#format-icon-popup') && !e.target.closest('#btn-format-icon')) {
                iconPopup.classList.add('hidden');
            }
        });
    }
};
