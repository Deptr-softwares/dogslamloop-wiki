/**
 * A person's profile page, dogslamloop.com/u/<username>. 404.html draws it into its main
 * column, since GitHub Pages serves that file for an address with no file behind it, and
 * loads this file only there. At the top, the person as their profile box shows them;
 * then their posts, newest first, and the styles they shared, as the Style Shop's cards.
 * A private profile shows the person without their description or either list.
 * @since v1.5
 * @touches user_by_handle, list_user_posts, list_styles; personCard and fillPerson
 *   (account_boxes.js), drawStyleCards (style-shop.js), loadPresets, style/forum.css (the
 *   rows of the list), openAuthModal and the profile box it opens
 * @watch everything shown is somebody's own words, set as text. The address names the
 *   person, so the visit counter is told /u/ only (analytics.js)
 * @see docs/discussions.md
 */
(function () {
    const PAGE_SIZE = 20;
    const PREFIX = 'profile-page';

    const client = () => window.supabaseClient;
    const el = (tag, className, text) => {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined) node.textContent = text;
        return node;
    };
    // Spaced as the Forum's column is, so LOAD MORE stands off the list as it does there.
    const section = title => {
        const box = el('section', 'wiki-section space-y-6');
        box.appendChild(el('h2', 'section-title', title));
        return box;
    };

    function postRow(post) {
        const row = el('a', 'forum-row');
        // The address a reply notice links to, and the post's own anchor in its thread.
        row.href = `${post.url}#post-${encodeURIComponent(post.id)}`;
        const top = el('div', 'forum-row-top');
        const place = el('span', 'forum-row-title', post.place);
        // A page's name is a character's or a mechanic's; a Forum post's title is somebody's words.
        if (!/^forum\.html/.test(post.url)) place.setAttribute('translate', 'no');
        top.appendChild(place);
        const words = String(post.body || '').trim();
        const meta = el('div', 'forum-row-meta');
        const when = new Date(post.created_at);
        meta.appendChild(el('span', 'forum-row-time', isNaN(when) ? '' : when.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })));
        row.append(top, el('p', 'forum-row-words', words || (post.pictures ? '[picture]' : '')), meta);
        return row;
    }

    async function drawPosts(box, userId, offset = 0) {
        const { data, error } = await client().rpc('list_user_posts', { p_user_id: userId, p_limit: PAGE_SIZE, p_offset: offset });
        if (error) {
            console.error('[Profile] Could not load the posts:', error);
            box.appendChild(el('p', 'forum-empty', 'Could not load the posts. Try refreshing.'));
            return;
        }
        if (!offset && !data.length) {
            box.appendChild(el('p', 'forum-empty', 'No posts yet.'));
            return;
        }
        const list = box.querySelector('.forum-list') || box.appendChild(el('div', 'forum-list'));
        data.forEach(post => list.appendChild(postRow(post)));
        if (data.length < PAGE_SIZE) return;
        const more = el('button', 'btn-sys btn-sys-regular forum-more', 'LOAD MORE');
        more.type = 'button';
        more.addEventListener('click', () => { more.remove(); drawPosts(box, userId, offset + PAGE_SIZE); });
        box.appendChild(more);
    }

    // Most people share no style, so the shop's files load only for someone who has.
    async function drawStyles(main, userId) {
        const { data, error } = await client().rpc('list_styles', { p_status: 'live', p_limit: 1, p_offset: 0, p_author: userId });
        if (!error && !data.length) return;
        const box = main.appendChild(section('Styles'));
        if (error) {
            console.error('[Profile] Could not load the styles:', error);
            box.appendChild(el('p', 'forum-empty', 'Could not load the styles. Try refreshing.'));
            return;
        }
        try {
            await Promise.all([window.loadSiteFile('js/pages/community/style-shop.js'), window.loadPresets()]);
        } catch (e) {
            console.error('[Profile] Could not load the Style Shop:', e);
            box.appendChild(el('p', 'forum-empty', 'Could not load the styles. Try refreshing.'));
            return;
        }
        await window.drawStyleCards(box.appendChild(el('div', 'style-grid')), { author: userId });
    }

    // What the page shows now: { main, userId, profile }.
    let shown = null;

    // What was saved in one's own profile box shows on the page, at the address of the
    // username it ended with. Once, however often the page is drawn again.
    function watchOwnBox() {
        window.injectAccountBoxes();
        const box = document.getElementById('profile-modal-overlay');
        if (box.dataset.profilePage) return;
        box.dataset.profilePage = 'watched';
        box.addEventListener('close', async () => {
            const { main, userId, profile } = shown;
            window.__publicProfileCache.delete(userId);
            const now = (await window.fetchPublicProfiles([userId])).get(userId);
            if (!now || JSON.stringify(now) === JSON.stringify(profile)) return;
            if (now.handle !== profile.handle) history.replaceState(history.state, '', `/u/${encodeURIComponent(now.handle)}`);
            window.drawProfilePage(main, now.handle);
        });
    }

    function nobody(main) {
        const header = el('header', 'home-main-header');
        header.appendChild(el('h1', 'home-main-title', '404. Page Not Found'));
        const box = el('section', 'wiki-section');
        box.appendChild(el('p', 'strategy-paragraph', 'Nobody has this username.'));
        main.replaceChildren(header, box);
    }

    /**
     * Draws the profile page of the person with this username into main.
     * @param {HTMLElement} main 404.html's main column
     * @param {string} handle the username in the address, in any case
     * @watch a username nobody has is a page that says so, with no error: an address can
     *   outlive a username that was changed
     */
    window.drawProfilePage = async function (main, handle) {
        const files = Promise.all(['js/utility/account_boxes.js', 'js/utility/user_badges.js', 'style/forum.css'].map(window.loadSiteFile));
        const [{ data: userId, error }] = await Promise.all([client().rpc('user_by_handle', { p_handle: handle }), files]);
        if (error) {
            console.error('[Profile] Could not find the username:', error);
            const line = el('p', 'loading-msg loading-msg-error', 'Could not load this profile. Try refreshing.');
            main.replaceChildren(line);
            return;
        }
        if (!userId) return nobody(main);

        const person = el('section', 'wiki-section');
        person.appendChild(window.personCard(PREFIX, { heading: true }));
        main.replaceChildren(person);
        const [profile, { data: { session } }] = await Promise.all([window.fillPerson(PREFIX, userId), client().auth.getSession()]);
        if (!profile) return;
        document.title = `${profile.display_name || profile.handle} | Dogslamloop Wiki`;

        shown = { main, userId, profile };
        if (session && session.user.id === userId) {
            const edit = el('button', 'btn-sys btn-sys-purple', 'EDIT PROFILE');
            edit.type = 'button';
            edit.addEventListener('click', () => window.openAuthModal());
            person.appendChild(edit);
            watchOwnBox();
        }

        if (profile.is_private) {
            const box = el('section', 'wiki-section');
            box.appendChild(el('p', 'forum-empty', 'Their posts and styles are private.'));
            main.appendChild(box);
            return;
        }
        const posts = main.appendChild(section('Posts'));
        await Promise.all([drawPosts(posts, userId), drawStyles(main, userId)]);
    };
})();
