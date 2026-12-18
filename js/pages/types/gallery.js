/**
 * Gallery pages (page_type 'gallery'): one flat, searchable list of media, like
 * Emotes, where the only navigation anyone wants is typing the name, sorted A-Z by
 * default and filtered by tag.
 * desc_data is { intro: [blocks], items: [{ name, src, alt, tags: [], note }] }.
 * @since v0.12, changed v1.4
 * @touches page_data.desc_data.items and intro (or window.currentEditorDescData in
 *   the editor), wikiClipHTML, galleryCardCaption and initLazyMedia (page_render.js)
 * @watch built for hundreds of clips: media is lazy, the filter reads a prebuilt
 *   index rather than the DOM, and the grid is rebuilt from a fragment
 * @see docs/page-shell.md
 */

// Kept at file level, so filtering never refetches or reparses: the search box
// fires on every keystroke.
let galleryItems = [];
let galleryPageId = null;

/**
 * The tags an item on a gallery page can carry, in the order the filter shows them:
 * a fixed list, so an editor ticks them and never types them.
 * @since v1.4
 */
window.GALLERY_TAGS = ['Stationary', 'Traversal', 'Solo', 'Duo', 'Group', 'Interactive', 'Limited', 'Unobtainable'];

// What the reader picked: the search, the order, the tags, and whether an item needs
// every picked tag (Exclusive) or any of them (Inclusive). Set back on every draw, so
// the controls drawn show what is applied.
const GALLERY_VIEW = () => ({ query: '', sort: 'az', tags: new Set(), every: true });
let galleryView = GALLERY_VIEW();

const byGalleryName = (a, b) => String(a.name || '').localeCompare(String(b.name || ''), undefined, { numeric: true });

function visibleGalleryItems() {
    // The notebook editor ties each card to its item by place: every item, in the
    // page's order. Its CSS leaves the controls out.
    if (window.notebookEditor) return galleryItems;
    const q = galleryView.query.trim().toLowerCase();
    const picked = [...galleryView.tags];
    const items = galleryItems.filter(item => {
        if (q && !item._haystack.includes(q)) return false;
        const has = (tag) => (item.tags || []).includes(tag);
        return !picked.length || (galleryView.every ? picked.every(has) : picked.some(has));
    });
    if (galleryView.sort === 'az') items.sort(byGalleryName);
    else if (galleryView.sort === 'za') items.sort((a, b) => byGalleryName(b, a));
    return items;
}

const showGalleryView = () => renderGrid(visibleGalleryItems());

// The extension from the path, as skill_card.js reads it, so a query or a fragment
// cannot make a video look like an image.
function isVideoSrc(src) {
    const path = String(src || '').split(/[?#]/)[0].toLowerCase();
    return ['.mp4', '.webm', '.mov', '.m4v', '.ogv'].some(ext => path.endsWith(ext));
}

// One searchable string per item, built once, so typing stays responsive at a few
// hundred items.
function indexItems(items) {
    return items.map(item => ({
        ...item,
        _haystack: [item.name, item.note, ...(item.tags || [])]
            .filter(Boolean).join(' ').toLowerCase(),
    }));
}

function buildGalleryCard(item) {
    const card = document.createElement('figure');
    card.className = 'gallery-card';

    const media = document.createElement('div');
    media.className = 'gallery-card-media';

    if (item.src) {
        if (isVideoSrc(item.src)) {
            // The shared clip (wikiClipHTML): lazy, since a gallery is where loading every clip
            // at once matters most. An aria-label, because <video> has no alt.
            media.innerHTML = window.wikiClipHTML(item.src, {
                className: 'gallery-media', label: item.alt || item.name || '',
            });
        } else {
            const img = document.createElement('img');
            img.src = item.src;
            img.className = 'gallery-media';
            img.loading = 'lazy';
            img.alt = item.alt || item.name || '';
            media.appendChild(img);
        }
    } else {
        media.innerHTML = `<div class="gallery-media-missing">[ No media ]</div>`;
    }

    card.appendChild(media);
    card.appendChild(window.galleryCardCaption(item));
    return card;
}

function renderGrid(items) {
    const grid = document.getElementById('gallery-grid');
    const count = document.getElementById('gallery-count');
    if (!grid) return;

    grid.innerHTML = '';

    if (items.length === 0) {
        grid.innerHTML = `<p class="empty-tab-msg">Nothing matches that search.</p>`;
        if (count) count.textContent = '';
        return;
    }

    // One fragment, one reflow: the difference shows at a few hundred cards.
    const fragment = document.createDocumentFragment();
    items.forEach(item => fragment.appendChild(buildGalleryCard(item)));
    grid.appendChild(fragment);

    if (count) {
        count.textContent = items.length === galleryItems.length
            ? `${items.length} total`
            : `${items.length} of ${galleryItems.length}`;
    }

    // Re-armed after every render: the observer only tracks the elements that
    // existed when it was set up, and filtering replaces all of them.
    if (typeof window.initLazyMedia === 'function') window.initLazyMedia(grid);
}

function applyGalleryFilter(query) {
    galleryView.query = String(query || '');
    showGalleryView();
}

// One of the toolbar's toggles: the site's filter button, its words set as text.
function galleryToggle(attrs, label, tip, on = false) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `filter-toggle btn-manga btn-manga-slanted${on ? ' active' : ''}`;
    Object.entries(attrs).forEach(([name, value]) => button.setAttribute(name, value));
    if (tip) button.dataset.tip = tip;
    const content = document.createElement('div');
    content.className = 'btn-manga-content';
    const text = document.createElement('span');
    text.className = 'btn-manga-text';
    text.textContent = label;
    content.appendChild(text);
    button.appendChild(content);
    return button;
}

// Exclusive and Inclusive on the first row, beside Sort (in the tags' row a picked
// chip, drawn bold, pushed them onto a line of their own), and a chip for each tag.
function fillGalleryToggles(shell) {
    shell.querySelector('.gallery-tag-mode').append(
        galleryToggle({ 'data-gallery-every': 'true', 'aria-pressed': 'true' }, 'Exclusive', 'Items with every tag picked', true),
        galleryToggle({ 'data-gallery-every': 'false', 'aria-pressed': 'false' }, 'Inclusive', 'Items with any tag picked'));
    shell.querySelector('.gallery-tag-bar').append(...window.GALLERY_TAGS.map(tag =>
        galleryToggle({ 'data-gallery-tag': tag, 'aria-pressed': 'false' }, tag)));
}

function bindGalleryControls(shell) {
    const search = shell.querySelector('#gallery-search');
    search.addEventListener('input', () => applyGalleryFilter(search.value));
    // Escape clears, which is what a search box that filters live should do.
    search.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') { search.value = ''; applyGalleryFilter(''); }
    });
    // The site's dropdown dispatches change, never input.
    shell.querySelector('#gallery-sort').addEventListener('change', (e) => {
        galleryView.sort = e.target.value;
        showGalleryView();
    });
    shell.querySelector('.gallery-toolbar').addEventListener('click', (e) => {
        const tagBtn = e.target.closest('[data-gallery-tag]');
        const modeBtn = e.target.closest('[data-gallery-every]');
        if (tagBtn) {
            const tag = tagBtn.dataset.galleryTag;
            if (galleryView.tags.has(tag)) galleryView.tags.delete(tag); else galleryView.tags.add(tag);
            const on = galleryView.tags.has(tag);
            tagBtn.classList.toggle('active', on);
            tagBtn.setAttribute('aria-pressed', String(on));
        } else if (modeBtn) {
            galleryView.every = modeBtn.dataset.galleryEvery === 'true';
            shell.querySelectorAll('[data-gallery-every]').forEach(btn => {
                const on = (btn.dataset.galleryEvery === 'true') === galleryView.every;
                btn.classList.toggle('active', on);
                btn.setAttribute('aria-pressed', String(on));
            });
        } else return;
        showGalleryView();
    });
    if (typeof window.initializeMangaSelects === 'function') window.initializeMangaSelects();
}

/**
 * Draws a gallery page: its intro Blocks, the search, sort and tag controls and the
 * grid, into the page's main area or the box given (the Overseer's preview pane).
 * @watch the notebook editor draws it again after each change, from its own data,
 *   in the page's own order (visibleGalleryItems)
 */
window.renderGalleryPage = async function(pageId, host = null) {
    galleryPageId = pageId;
    galleryView = GALLERY_VIEW();

    const main = host || document.querySelector('.main-content-area');
    if (!main) return;

    // Drawn again, it replaces the last drawing rather than stacking under it.
    const previous = main.querySelector(':scope > .gallery-shell');
    if (previous) previous.remove();

    const shell = document.createElement('div');
    shell.className = 'gallery-shell';
    shell.innerHTML = `
        <div id="gallery-intro" class="gallery-intro"></div>
        <div class="gallery-toolbar">
            <label class="gallery-search-label" for="gallery-search">Search</label>
            <input type="search" id="gallery-search" class="editor-input gallery-search"
                   placeholder="Names, descriptions and tags..." autocomplete="off" spellcheck="false">
            <label class="gallery-search-label" for="gallery-sort">Sort</label>
            <select id="gallery-sort" class="filter-select editor-select gallery-sort">
                <option value="az">A-Z</option>
                <option value="za">Z-A</option>
                <option value="page">Page order</option>
            </select>
            <span class="gallery-tag-mode" role="group" aria-label="Tag matching"></span>
            <span id="gallery-count" class="gallery-count"></span>
            <div class="gallery-tag-bar" role="group" aria-label="Filter by tag">
                <span class="gallery-search-label">Tags</span>
            </div>
        </div>
        <div id="gallery-grid" class="gallery-grid"></div>
    `;
    main.appendChild(shell);
    fillGalleryToggles(shell);
    bindGalleryControls(shell);

    // The editor's own object wins, as on a tool page, so the notebook editor shows
    // unsaved work.
    let data = window.currentEditorDescData || null;
    if (!data && window.supabaseClient) {
        const { data: row } = await window.supabaseClient
            .from('page_data').select('desc_data').eq('page_id', pageId).maybeSingle();
        data = row ? row.desc_data : null;
    }

    const intro = (data && Array.isArray(data.intro)) ? data.intro : [];
    const items = (data && Array.isArray(data.items)) ? data.items : [];

    if (intro.length && typeof window.generateHTMLForBlocks === 'function') {
        document.getElementById('gallery-intro').innerHTML = window.generateHTMLForBlocks(intro, '');
    }

    galleryItems = indexItems(items);

    if (galleryItems.length === 0) {
        document.getElementById('gallery-grid').innerHTML =
            `<p class="empty-tab-msg">Nothing here yet. Press EDIT PAGE to add the first entry.</p>`;
        return;
    }

    showGalleryView();
};

// Exported for tests and for the editor's preview, which renders the same grid
// from unsaved data rather than from the database.
window.galleryInternals = { indexItems, applyGalleryFilter, renderGrid, isVideoSrc, buildGalleryCard };
Object.defineProperty(window, 'galleryItemsForTest', {
    get: () => galleryItems,
    set: (v) => { galleryItems = v; },
});
