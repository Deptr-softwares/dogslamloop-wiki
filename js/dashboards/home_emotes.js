/**
 * The home page's Emotes column: a search box over the Emotes page's items, their
 * names A-Z in a list that scrolls, and a box with an emote's clip, description and
 * tags when one is picked.
 * @since v1.4
 * @touches page_data.desc_data.items of the page it is given, characterGalleryCard,
 *   galleryItemName, galleryItemText, byGalleryItemName and initLazyMedia
 *   (page_render.js), applyInternalStyling (format_tags.js), openDialog and buildPageUrl (site_utils.js)
 * @watch names, notes and tags are contributor text: put in with textContent. The
 *   sort and the search are the Emotes page's own (byGalleryItemName, galleryItemText).
 * @see docs/home.md
 */
(function () {
    let emotes = [];
    let pageUrl = null;

    function drawList(list, query) {
        const q = query.trim().toLowerCase();
        const shown = q ? emotes.filter(e => e.haystack.includes(q)) : emotes;
        list.replaceChildren();
        if (!shown.length) {
            const none = document.createElement('li');
            none.className = 'loading-msg';
            none.textContent = emotes.length ? 'No emote matches that search.' : 'No emotes yet.';
            list.appendChild(none);
            return;
        }
        shown.forEach(emote => {
            const row = document.createElement('li');
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'home-emote-btn';
            button.dataset.emote = String(emote.index);
            button.textContent = window.galleryItemName(emote.item) || 'Untitled';
            row.appendChild(button);
            list.appendChild(row);
        });
    }

    // Built on first use and reused: most readers never open one.
    function emoteDialog() {
        let box = document.getElementById('home-emote-dialog');
        if (box) return box;
        box = document.createElement('dialog');
        box.id = 'home-emote-dialog';
        box.className = 'site-dialog dialog-md emote-dialog';
        box.setAttribute('aria-labelledby', 'home-emote-title');
        box.innerHTML = `
            <div class="dialog-header"><h3 id="home-emote-title"></h3></div>
            <div class="dialog-body emote-dialog-body"></div>
            <div class="dialog-footer">
                <a class="btn-sys btn-sys-blue emote-dialog-page">ALL EMOTES</a>
                <button type="button" class="btn-sys btn-sys-regular" data-dialog-close>CLOSE</button>
            </div>`;
        document.body.appendChild(box);
        // Emptied however it closes, so the clip stops and its buffer goes.
        box.addEventListener('close', () => box.querySelector('.emote-dialog-body').replaceChildren());
        return box;
    }

    function openEmote(item) {
        const box = emoteDialog();
        box.querySelector('#home-emote-title').textContent = window.galleryItemName(item) || 'Untitled';
        const link = box.querySelector('.emote-dialog-page');
        if (pageUrl) link.href = pageUrl; else link.removeAttribute('href');
        const body = box.querySelector('.emote-dialog-body');
        // Opening the box is asking for the clip.
        body.replaceChildren(window.characterGalleryCard(item, { autoplay: true }));
        window.openDialog(box, { light: true });
        // The box is outside <main>, where format tags are drawn by themselves.
        if (typeof window.applyInternalStyling === 'function') window.applyInternalStyling();
        if (typeof window.initLazyMedia === 'function') window.initLazyMedia(body);
    }

    /**
     * Fills the column from the page's items: the list, the search over it, and the
     * box each name opens.
     * @param {string} pageId the Emotes page's id
     */
    window.loadHomeEmotes = async function (pageId) {
        const list = document.getElementById('home-emote-list');
        const search = document.getElementById('home-emote-search');
        const viewAll = document.getElementById('home-emote-view-all');
        if (!list || !search) return;

        if (typeof window.primePageUrlIndex === 'function') {
            await window.primePageUrlIndex();
            pageUrl = (window.getRootPath ? window.getRootPath() : './') + window.buildPageUrl(pageId, 'gallery');
            if (viewAll) viewAll.href = pageUrl;
        }

        const { data: row, error } = await window.supabaseClient
            .from('page_data').select('desc_data').eq('page_id', pageId).maybeSingle();
        if (error) {
            list.innerHTML = '<li class="loading-msg">The emotes could not be loaded. Try refreshing.</li>';
            return;
        }
        const items = (row && row.desc_data && Array.isArray(row.desc_data.items)) ? row.desc_data.items : [];
        emotes = items.map((item, index) => ({
            item, index,
            haystack: window.galleryItemText(item),
        })).sort((a, b) => window.byGalleryItemName(a.item, b.item));

        drawList(list, search.value);
        search.addEventListener('input', () => drawList(list, search.value));
        search.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') { search.value = ''; drawList(list, ''); }
        });
        list.addEventListener('click', (e) => {
            const button = e.target.closest('[data-emote]');
            if (!button) return;
            const emote = emotes.find(em => String(em.index) === button.dataset.emote);
            if (emote) openEmote(emote.item);
        });
    };
})();
