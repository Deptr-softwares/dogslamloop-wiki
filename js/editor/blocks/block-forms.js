/**
 * Each Block type's form in the Workspace and the one line its card shows when
 * shut. renderBlockList draws a Block's form from here, and blockSummary its line
 * (editor-blocks.js). A form's fields carry data-field, which the Block list's
 * input handler writes back, so a form only draws.
 * @since v0.4, as part of editor.js
 * @touches BLOCK_TYPES (block-types.js); headingBarRowHTML, the table pick,
 *   linkLinesText and collaboratorLinkNote (editor-blocks.js);
 *   comboNotationFieldsHTML and editorCardSectionIndex (the Combo Card helpers)
 * @watch every value a form shows comes from a contributor and goes through
 *   escapeHtml, most of it inside an attribute. Every type in BLOCK_TYPES has a
 *   form (tests/block-types.spec.js). The Combo Card has a second editor in the
 *   Combos tab (editor-tabs.js): a field added here goes there too.
 * @see docs/block-editor.md
 */

// Top-level names share every page's one scope, hence the prefix.
const blockFormFirstText = (arr) => (Array.isArray(arr) && arr.length ? String(arr[0] || '') : '');
const blockFormMediaSummary = (block) => block.caption || block.alt
    || String(block.src || block.url || '').split('/').pop().split('?')[0];

const blockFormAlignHTML = (alignVal, defaultAlign = 'left') => {
    const align = alignVal || defaultAlign;
    return `
            <div class="align-group">
                <button class="align-btn ${align === 'left' ? 'active' : ''}" data-val="left" data-tip="Align/Float Left" aria-label="Align/Float Left">
                    ${window.uiIconHTML('align-left')}
                </button>
                <button class="align-btn ${align === 'center' ? 'active' : ''}" data-val="center" data-tip="Align/Float Center" aria-label="Align/Float Center">
                    ${window.uiIconHTML('align-center')}
                </button>
                <button class="align-btn ${align === 'right' ? 'active' : ''}" data-val="right" data-tip="Align/Float Right" aria-label="Align/Float Right">
                    ${window.uiIconHTML('align-right')}
                </button>
            </div>
        `;
};

/**
 * Per type: summary(block), the text of the card's one line before its tags are
 * stripped and it is cut to length (a type with none shows its title or content),
 * and form(block, index), the HTML under the card's header.
 */
window.BLOCK_FORMS = Object.freeze({
    heading: {
        summary: (block) => block.content,
        form(block) {
            return `
                <input type="text" class="editor-input block-heading-input" data-field="content" value="${window.escapeHtml(block.content)}" placeholder="Heading Text">
                <div class="editor-row">
                    <div>
                        <select class="editor-select" data-field="size" aria-label="Heading size">
                            <option value="h2" ${block.size === 'h2' ? 'selected' : ''}>Main Section (H2)</option>
                            <option value="h3" ${(!block.size || block.size === 'h3') ? 'selected' : ''}>Subsection (H3)</option>
                            <option value="h4" ${block.size === 'h4' ? 'selected' : ''}>Minor (H4)</option>
                        </select>
                    </div>
                    <div>${blockFormAlignHTML(block.align, 'left')}</div>
                </div>
                ${headingBarRowHTML(block)}
            `;
        },
    },
    paragraph: {
        summary: (block) => block.content,
        form(block) {
            const textValue = Array.isArray(block.content) ? block.content.join('\n') : block.content;
            return `
                <textarea class="editor-textarea" data-field="content-array" placeholder="Enter paragraph. Use new lines to break array elements. Tip: Use [M1] for keybinds.">${window.escapeHtml(textValue)}</textarea>
                <div class="editor-row">
                    <div>${blockFormAlignHTML(block.align, 'left')}</div>
                    <div><input type="text" class="editor-input" data-field="author" value="${window.escapeHtml(block.author || '')}" placeholder="Author Credit (Optional)"></div>
                </div>
            `;
        },
    },
    list: {
        summary: (block) => blockFormFirstText(block.items),
        form(block) {
            const listValue = Array.isArray(block.items) ? block.items.join('\n') : block.items;
            return `
                <textarea class="editor-textarea" data-field="list-items" placeholder="Enter list items. Use a new line for each bullet point.">${window.escapeHtml(listValue)}</textarea>
                <div class="editor-row">
                    <div>${blockFormAlignHTML(block.align, 'left')}</div>
                    <div><input type="text" class="editor-input" data-field="author" value="${window.escapeHtml(block.author || '')}" placeholder="Author Credit (Optional)"></div>
                </div>
                <label class="block-video-controls-label"><input type="checkbox" data-field="boxed" ${block.boxed ? 'checked' : ''}> Box this list</label>
            `;
        },
    },
    image: {
        summary: blockFormMediaSummary,
        form(block) {
            return `
                <input type="text" class="editor-input" data-field="src" value="${window.escapeHtml(block.src || '')}" placeholder="Image Path/URL (e.g. VesselPortrait.webp)">
                <div class="editor-row">
                    <div><input type="text" class="editor-input" data-field="alt" value="${window.escapeHtml(block.alt || '')}" placeholder="Alt Text (Required for accessibility)"></div>
                    <div><input type="text" class="editor-input" data-field="caption" value="${window.escapeHtml(block.caption || '')}" placeholder="Caption (Optional)"></div>
                </div>
                <div class="editor-row">
                    <div>${blockFormAlignHTML(block.align, 'center')}</div>
                    <div><input type="text" class="editor-input" data-field="width" value="${window.escapeHtml(block.width || '100%')}" placeholder="Width (e.g. 50% or 400px)"></div>
                </div>
                <input type="text" class="editor-input" data-field="sound" value="${window.escapeHtml(block.sound || '')}" placeholder="Sound URL, played on click (Optional)">
            `;
        },
    },
    video: {
        summary: blockFormMediaSummary,
        form(block) {
            return `
                <input type="text" class="editor-input" data-field="src" value="${window.escapeHtml(block.src)}" placeholder="Video URL (e.g. /medias/videos/NoNeutralCS.webm)">
                <div class="editor-row">
                    <div><input type="text" class="editor-input" data-field="caption" value="${window.escapeHtml(block.caption || '')}" placeholder="Caption (Optional)"></div>
                    <div><input type="text" class="editor-input" data-field="width" value="${window.escapeHtml(block.width || '100%')}" placeholder="Width (e.g. 50%)"></div>
                </div>
                <div class="editor-row">
                    <div>${blockFormAlignHTML(block.align, 'center')}</div>
                    <div class="block-video-controls-row">
                        <label class="block-video-controls-label"><input type="checkbox" data-field="controls" ${block.controls ? 'checked' : ''}> Show Controls</label>
                    </div>
                </div>
            `;
        },
    },
    audio: {
        summary: blockFormMediaSummary,
        form(block) {
            return `
                <input type="text" class="editor-input" data-field="src" value="${window.escapeHtml(block.src || '')}" placeholder="Audio file URL (MP3, M4A or OGG)">
                <div class="editor-row">
                    <div><input type="text" class="editor-input" data-field="caption" value="${window.escapeHtml(block.caption || '')}" placeholder="Caption (Optional)"></div>
                    <div><input type="text" class="editor-input" data-field="width" value="${window.escapeHtml(block.width || '75%')}" placeholder="Width (e.g. 75%)"></div>
                </div>
                <div class="editor-row">
                    <div>${blockFormAlignHTML(block.align, 'center')}</div>
                    <div></div>
                </div>
            `;
        },
    },
    youtube: {
        summary: blockFormMediaSummary,
        form(block) {
            return `
                <input type="text" class="editor-input" data-field="videoId" value="${window.escapeHtml(block.videoId || '')}" placeholder="YouTube Video ID (e.g. dQw4w9WgXcQ)">
                <div class="editor-row">
                    <div><input type="text" class="editor-input" data-field="caption" value="${window.escapeHtml(block.caption || '')}" placeholder="Caption (Optional)"></div>
                    <div><input type="text" class="editor-input" data-field="width" value="${window.escapeHtml(block.width || '100%')}" placeholder="Width (e.g. 75%)"></div>
                </div>
                <div class="editor-row">
                    <div>${blockFormAlignHTML(block.align, 'center')}</div>
                    <div></div>
                </div>
            `;
        },
    },
    combo: {
        form(block) {
            const seq = block.sequence ? block.sequence.join(', ') : '';
            return `
                <input type="text" class="editor-input" data-field="combo-sequence" value="${window.escapeHtml(seq)}" placeholder="Sequence (Comma separated: M1, M1, Skill)">
                ${window.comboNotationFieldsHTML(block, { lines: false })}
                <div class="editor-row">
                    <div><input type="text" class="editor-input" data-field="damage" value="${window.escapeHtml(block.damage || '')}" placeholder="Damage text (e.g. 40 DMG)"></div>
                    <div><input type="text" class="editor-input" data-field="note" value="${window.escapeHtml(block.note || '')}" placeholder="Condition/Note (e.g. Corner Only)"></div>
                </div>
                <div class="editor-row">
                    <div>${blockFormAlignHTML(block.align, 'left')}</div>
                    <div><input type="text" class="editor-input" data-field="author" value="${window.escapeHtml(block.author || '')}" placeholder="Author Credit (Optional)"></div>
                </div>
            `;
        },
    },
    table: {
        summary: (block) => blockFormFirstText(block.headers),
        form(block) {
            let tableHTML = `<div class="block-table-wrapper"><table class="block-table">`;
            const pick = tablePickFor(block);
            const del = tableDeleteButtons(pick);
            // In the new editor a cell is a field that wraps and grows; the Workspace is
            // too narrow for that and keeps a one-line field. Either way a cell holds one
            // line (editor-blocks.js).
            const wraps = window.editorBuilderMode === 'cell';
            const field = (kind, at, value, placeholder) => (wraps
                ? `<textarea class="editor-textarea ${kind}" ${at} rows="1" placeholder="${placeholder}">${window.escapeHtml(value)}</textarea>`
                : `<input type="text" class="editor-input ${kind}" ${at} value="${window.escapeHtml(value)}" placeholder="${placeholder}">`);

            tableHTML += `<tr>`;
            block.headers.forEach((h, c) => {
                tableHTML += `<td class="${tablePickedClass(pick, null, c)}">${field('table-header-input', `data-col="${c}"`, h, 'Header')}</td>`;
            });
            tableHTML += `</tr>`;

            block.rows.forEach((r, rIdx) => {
                tableHTML += `<tr>`;
                r.forEach((cell, cIdx) => {
                    tableHTML += `<td class="${tablePickedClass(pick, rIdx, cIdx)}">${field('table-cell-input', `data-row="${rIdx}" data-col="${cIdx}"`, cell, '...')}</td>`;
                });
                tableHTML += `</tr>`;
            });
            tableHTML += `</table></div>`;

            return `
                ${tableHTML}
                <div class="block-table-actions-row">
                    <button class="btn-sys btn-sys-regular btn-table-add-row" data-tip="Add Row Below">⊞ +Row</button>
                    <button class="btn-sys btn-sys-regular btn-table-add-col" data-tip="Add Column Right">⊞ +Col</button>
                    <button class="btn-sys btn-sys-red btn-table-del-row" data-tip="${del.row.title}">${del.row.label}</button>
                    <button class="btn-sys btn-sys-red btn-table-del-col" data-tip="${del.col.title}">${del.col.label}</button>
                </div>
                <input type="text" class="editor-input" data-field="author" value="${window.escapeHtml(block.author || '')}" placeholder="Author Credit (Optional)">
            `;
        },
    },
    accordion: {
        summary: (block) => block.title,
        form(block, index) {
            const innerCount = block.content ? block.content.length : 0;
            return `
                <input type="text" class="editor-input" data-field="title" value="${window.escapeHtml(block.title || '')}" placeholder="Accordion Title">
                <div class="editor-row editor-row-spaced-md">
                    <div>${blockFormAlignHTML(block.align, 'center')}</div>
                    <div><input type="text" class="editor-input" data-field="author" value="${window.escapeHtml(block.author || '')}" placeholder="Author Credit (Optional)"></div>
                </div>
                <div class="accordion-inner-block-wrapper">
                    <button class="btn-sys btn-sys-purple" onclick="window.activeAccordionPath.push(${index}); renderBlockList();">
                        ⮑ EDIT INNER BLOCKS (${innerCount})
                    </button>
                </div>
            `;
        },
    },
        // The Section Box: a title, one introduction and N sections. The introduction
        // and each section hold Blocks, reached the way an accordion's are, with the
        // step naming which array.
    sectionedbox: {
        form(block, index) {
            const sections = Array.isArray(block.sections) ? block.sections : [];
            const introCount = Array.isArray(block.intro) ? block.intro.length : 0;

            const rows = sections.map((section, sIdx) => `
                <div class="sbox-editor-row">
                    <input type="text" class="editor-input" data-sbox-title="${sIdx}"
                           value="${window.escapeHtml(section.title || '')}" placeholder="Section ${sIdx + 1}">
                    <button class="btn-sys btn-sys-purple" data-sbox-edit="${sIdx}">
                        ⮑ CONTENTS (${Array.isArray(section.content) ? section.content.length : 0})
                    </button>
                    <button class="btn-sys btn-sys-red" data-sbox-remove="${sIdx}" data-tip="Remove this section" aria-label="Remove this section">✖</button>
                </div>
            `).join('');

            return `
                <input type="text" class="editor-input" data-field="title" value="${window.escapeHtml(block.title || '')}" placeholder="Section Box Title">
                <div class="editor-row editor-row-spaced-md">
                    <div>${blockFormAlignHTML(block.align, 'left')}</div>
                    <div><input type="text" class="editor-input" data-field="author" value="${window.escapeHtml(block.author || '')}" placeholder="Author Credit (Optional)"></div>
                </div>
                <div class="accordion-inner-block-wrapper">
                    <button class="btn-sys btn-sys-purple" data-sbox-intro="${index}">
                        ⮑ EDIT INTRODUCTION (${introCount})
                    </button>
                </div>
                <div class="sbox-editor-sections">
                    <div class="sbox-editor-label">SECTIONS</div>
                    ${rows || '<div class="sbox-editor-empty">No sections yet - the box needs at least one tab to show.</div>'}
                    <button class="btn-sys btn-sys-green" data-sbox-add="${index}">+ ADD SECTION</button>
                </div>
            `;
        },
    },
    theorybox: {
        summary: (block) => block.title,
        form(block) {
            const multi = !!block.multiSections;
            const sections = Array.isArray(block.sections) ? block.sections : [];
            const secIdx = multi ? window.editorCardSectionIndex(block) : -1;
            // With the switch on, the fields edit the section on screen; off, the card.
            const card = (secIdx >= 0) ? sections[secIdx] : block;

            const innerCount = card.content ? card.content.length : 0;
            const route = Array.isArray(card.sequence) ? card.sequence.join('\n') : '';
            const difficulties = ['', ...(window.COMBO_DIFFICULTIES || [])]
                .map(d => `<option value="${window.escapeHtml(d)}" ${card.difficulty === d ? 'selected' : ''}>${window.escapeHtml(d || '- none -')}</option>`)
                .join('');

            // The tab strip. The label is its own field: a short tab name over a long heading.
            const strip = (multi && sections.length) ? `
                <div class="cardsec-strip">
                    <div class="cardsec-label">SECTIONS</div>
                    <div class="sub-tabs cardsec-tabs">
                        <div class="sub-tabs-list" role="tablist" aria-label="Card sections">
                        ${sections.map((sec, i) =>
                            `<button class="sub-tab cardsec-tab${i === secIdx ? ' is-active' : ''}" data-cardsec="${i}">`
                            + `${window.escapeHtml(sec.label || sec.title || `Section ${i + 1}`)}</button>`).join('')}
                        </div>
                        <button class="btn-sys btn-sys-green sub-tabs-action" data-cardsec-add="1" data-tip="Add a section" aria-label="Add a section">+</button>
                        ${sections.length > 1 ? `<button class="btn-sys btn-sys-red sub-tabs-action" data-cardsec-remove="${secIdx}" data-tip="Remove this section" aria-label="Remove this section">&#10006;</button>` : ''}
                    </div>
                    <input type="text" class="editor-input" data-cardsec-label="${secIdx}"
                           value="${window.escapeHtml(card.label || '')}" placeholder="Tab label (e.g. In Corner 6H)">
                </div>` : '';

            return `
                <label class="block-video-controls-label cardsec-switch">
                    <input type="checkbox" data-field="multiSections" ${multi ? 'checked' : ''}> Multiple Sections
                </label>
                ${strip}
                <input type="text" class="editor-input" data-field="title" value="${window.escapeHtml(card.title || '')}" placeholder="Combo name (e.g. Corner BnB)">
                <input type="text" class="editor-input" data-field="oneliner" value="${window.escapeHtml(card.oneliner || '')}" placeholder="One line: what this combo is for">
                <div class="editor-row editor-row-spaced-md">
                    <div>
                        <label class="editor-field-label-sm">Route - one step per line</label>
                        <textarea class="editor-textarea" data-field="sequence-lines" rows="4">${window.escapeHtml(route)}</textarea>
                    </div>
                </div>
                ${window.comboNotationFieldsHTML(card, { lines: true })}
                <div class="editor-row editor-row-spaced-md">
                    <div><input type="text" class="editor-input" data-field="damage" value="${window.escapeHtml(card.damage || '')}" placeholder="Damage (e.g. 38-46)"></div>
                    <div><select class="editor-select" data-field="difficulty" aria-label="Difficulty">${difficulties}</select></div>
                    <div><input type="text" class="editor-input" data-field="practicality" value="${window.escapeHtml(card.practicality || '')}" placeholder="Practicality (anything)"></div>
                </div>
                <div class="editor-row editor-row-spaced-md">
                    <div><input type="text" class="editor-input" data-field="video" value="${window.escapeHtml(card.video || '')}" placeholder="Video URL (optional)"></div>
                    <div><input type="text" class="editor-input" data-field="author" value="${window.escapeHtml(block.author || '')}" placeholder="Author Credit (Optional)"></div>
                </div>
                <div class="accordion-inner-block-wrapper">
                    <button class="btn-sys btn-sys-purple" data-cardsec-edit="${secIdx}">
                        &#11157; EDIT THE WRITE-UP (${innerCount})
                    </button>
                </div>
            `;
        },
    },
    callout: {
        summary: (block) => block.title,
        form(block) {
            const textValue = Array.isArray(block.content) ? block.content.join('\n') : block.content;
            return `
                <div class="editor-row">
                    <div>
                        <select class="editor-select" data-field="intent" aria-label="Callout type">
                            <option value="info" ${block.intent === 'info' ? 'selected' : ''}>Info (Cyan)</option>
                            <option value="tip" ${block.intent === 'tip' ? 'selected' : ''}>Tip (Yellow)</option>
                            <option value="warning" ${block.intent === 'warning' ? 'selected' : ''}>Warning (Orange)</option>
                            <option value="danger" ${block.intent === 'danger' ? 'selected' : ''}>Danger (Red)</option>
                        </select>
                    </div>
                    <div><input type="text" class="editor-input" data-field="title" value="${window.escapeHtml(block.title || '')}" placeholder="Callout Title"></div>
                    <div>${blockFormAlignHTML(block.align, 'center')}</div>
                </div>
                <textarea class="editor-textarea" data-field="content-array" placeholder="Tooltip text...">${window.escapeHtml(textValue)}</textarea>
            `;
        },
    },
    divider: {
        form(block) {
            const currentStyle = block.style || (block.invisible ? 'invisible' : 'diamond');
            const currentPad = block.padding || 'normal';
            
            return `
                <div class="editor-row">
                    <div>
                        <label class="block-field-label-sm">Divider Style</label>
                        <select class="editor-select" data-field="style">
                            <option value="diamond" ${currentStyle === 'diamond' ? 'selected' : ''}>Diamond (Default)</option>
                            <option value="solid" ${currentStyle === 'solid' ? 'selected' : ''}>Solid Line</option>
                            <option value="dashed" ${currentStyle === 'dashed' ? 'selected' : ''}>Dashed Line</option>
                            <option value="dotted" ${currentStyle === 'dotted' ? 'selected' : ''}>Dotted Line</option>
                            <option value="double" ${currentStyle === 'double' ? 'selected' : ''}>Double Line</option>
                            <option value="circle" ${currentStyle === 'circle' ? 'selected' : ''}>Center Circle</option>
                            <option value="cross" ${currentStyle === 'cross' ? 'selected' : ''}>Center Cross</option>
                            <option value="fade" ${currentStyle === 'fade' ? 'selected' : ''}>Cinematic Fade</option>
                            <option value="slash" ${currentStyle === 'slash' ? 'selected' : ''}>Slashes (///)</option>
                            <option value="invisible" ${currentStyle === 'invisible' ? 'selected' : ''}>Invisible (Spacer)</option>
                        </select>
                    </div>
                    <div>
                        <label class="block-field-label-sm">Vertical Padding</label>
                        <select class="editor-select" data-field="padding">
                            <option value="none" ${currentPad === 'none' ? 'selected' : ''}>None (0rem)</option>
                            <option value="small" ${currentPad === 'small' ? 'selected' : ''}>Small (1rem)</option>
                            <option value="normal" ${currentPad === 'normal' ? 'selected' : ''}>Normal (2.5rem)</option>
                            <option value="large" ${currentPad === 'large' ? 'selected' : ''}>Large (4rem)</option>
                            <option value="massive" ${currentPad === 'massive' ? 'selected' : ''}>Massive (6rem)</option>
                        </select>
                    </div>
                </div>
            `;
        },
    },
    author: {
        summary: (block) => block.author,
        form(block) {
            return `
                <div class="editor-row editor-row-nomargin">
                    <input type="text" class="editor-input" data-field="author" value="${window.escapeHtml(block.author || '')}" placeholder="Contributor Name(s) (Comma separated)">
                </div>
            `;
        },
    },
    collaborator: {
        summary: (block) => block.name,
        form(block) {
            let html = '';
            const isLine = block.kind === 'line';
            const badges = window.COLLABORATOR_BADGES || {};
            const badge = badges[block.badge] ? block.badge : 'badge-general';
            html += `
                <div class="editor-row">
                    <div>
                        <label class="block-field-label-sm">Shown as</label>
                        <select class="editor-select" data-field="kind">
                            <option value="card" ${isLine ? '' : 'selected'}>Main contributor (full card)</option>
                            <option value="line" ${isLine ? 'selected' : ''}>Special thanks (one line)</option>
                        </select>
                    </div>
                    <div><input type="text" class="editor-input" data-field="name" value="${window.escapeHtml(block.name || '')}" placeholder="Name"></div>
                </div>
            `;
            if (isLine) {
                html += `<textarea class="editor-textarea" data-field="description" placeholder="Why they are thanked">${window.escapeHtml(block.description || '')}</textarea>`;
            } else {
                html += `
                    <div class="editor-row">
                        <div><input type="text" class="editor-input" data-field="role" value="${window.escapeHtml(block.role || '')}" placeholder="Tag, e.g. Frame Data &amp; Testing"></div>
                        <div>
                            <label class="block-field-label-sm">Tag color</label>
                            <select class="editor-select" data-field="badge">
                                ${Object.entries(badges).map(([value, label]) =>
                                    `<option value="${window.escapeHtml(value)}" ${badge === value ? 'selected' : ''}>${window.escapeHtml(label)}</option>`).join('')}
                            </select>
                        </div>
                    </div>
                    <input type="text" class="editor-input" data-field="avatar" value="${window.escapeHtml(block.avatar || '')}" placeholder="Icon path, e.g. /medias/images/Something.webp, or a Media Library address">
                    <textarea class="editor-textarea" data-field="description" placeholder="What they did">${window.escapeHtml(block.description || '')}</textarea>
                    <textarea class="editor-textarea" data-field="links-lines" placeholder="Links, one per line: GitHub | https://github.com/someone">${window.escapeHtml(linkLinesText(block.links))}</textarea>
                    <p class="collaborator-links-note" data-links-note ${collaboratorLinkNote(block.links) ? '' : 'hidden'}>${window.escapeHtml(collaboratorLinkNote(block.links))}</p>
                `;
            }
            return html;
        },
    },
    colorswatches: {
        summary: (block) => { const sets = window.COLOR_SWATCH_SETS || {}; return sets[block.set] || sets.characters; },
        form(block) {
            const sets = window.COLOR_SWATCH_SETS || {};
            const set = sets[block.set] ? block.set : 'characters';
            return `
                <div class="editor-row editor-row-nomargin">
                    <div>
                        <label class="block-field-label-sm">Swatches</label>
                        <select class="editor-select" data-field="set">
                            ${Object.entries(sets).map(([value, label]) =>
                                `<option value="${window.escapeHtml(value)}" ${set === value ? 'selected' : ''}>${window.escapeHtml(label)}</option>`).join('')}
                        </select>
                    </div>
                </div>
            `;
        },
    },
    // A tick for each row; a row nobody unticked is shown (PROFILE_BLOCK_ROWS, page_render.js).
    profile: {
        summary: (block) => window.PROFILE_BLOCK_ROWS.filter(([key]) => block[key] !== false).map(([, label]) => label).join(', '),
        form(block) {
            return `
                <p class="block-field-label-sm">Drawn from your account. Untick a row to leave it out.</p>
                <div class="block-profile-ticks">
                    ${window.PROFILE_BLOCK_ROWS.map(([key, label]) => `<label class="block-video-controls-label"><input type="checkbox" data-field="${key}" ${block[key] !== false ? 'checked' : ''}> ${label}</label>`).join('')}
                </div>
            `;
        },
    },
});
