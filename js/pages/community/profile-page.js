/**
 * A person's profile page, dogslamloop.com/u/<username>. 404.html draws it into its main
 * column, since GitHub Pages serves that file for an address with no file behind it, and
 * loads this file only there. At the top, the person as their profile box shows them;
 * then their posts, newest first, and the styles they shared, as the Style Shop's cards.
 * Someone with a User page has it first, under their name, and all of that on a second
 * tab, Activity. A private profile shows the person without their description, either
 * list or their User page.
 * @since v1.5
 * @touches user_by_handle, user_page, list_user_posts, list_styles; personCard and
 *   fillPerson (account_boxes.js), fetchPublicProfiles, drawStyleCards (style-shop.js),
 *   loadPresets, drawSystemTab (page_render.js), setupTabs and followTabStrip
 *   (page_shell.js), style/forum.css (the rows of the list and this page's own parts),
 *   openAuthModal and the profile box it opens, edit.html's User page (?type=user),
 *   window.userPagePerson (whose standing a Profile Block draws)
 * @watch everything shown is somebody's own words, set as text, and a User page is drawn
 *   by the reader's own Block renderer, which escapes it. The address names the person,
 *   so the visit counter is told /u/ only (analytics.js)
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
            if (now.handle !== profile.handle) history.replaceState(history.state, '', window.profilePageUrl(now.handle));
            window.drawProfilePage(main, now.handle);
        });
    }

    // A User page as readers get it. Every storage address is drawn from the site's own,
    // whatever host was saved with it, since the database cannot know its own address
    // to check one. A picture, clip or sound with no address is left out: one still
    // waiting for a reviewer comes to other readers with its address taken out.
    const MEDIA_KEYS = ['src', 'sound', 'video', 'avatar'];
    const STORAGE = /^https?:\/\/[^/?#]+(\/storage\/v1\/object\/public\/\S+)$/;
    const noFile = block => !!block && typeof block === 'object' && ['image', 'video', 'audio'].includes(block.type)
        && !String(block.src || '').trim();
    function forReaders(value, key) {
        if (Array.isArray(value)) return value.filter(item => !noFile(item)).map(item => forReaders(item, key));
        if (value && typeof value === 'object') {
            return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, forReaders(item, name)]));
        }
        if (typeof value !== 'string' || !MEDIA_KEYS.includes(key)) return value;
        const ours = value.match(STORAGE);
        return ours ? SUPABASE_URL + ours[1] : value;
    }

    // The sections of its one tab, or none when nothing is written in them.
    function userPageSections(page) {
        const tab = page && Array.isArray(page.desc.tabs) ? page.desc.tabs[0] : null;
        const sections = tab && Array.isArray(tab.sections) ? tab.sections.filter(s => s && typeof s === 'object') : [];
        return sections.some(s => Array.isArray(s.blocks) && s.blocks.length) ? sections : [];
    }

    function editUserPage(userId) {
        const link = el('a', 'btn-sys btn-sys-blue', 'EDIT USER PAGE');
        link.href = `/edit.html?type=user&page=${encodeURIComponent(`user:${userId}`)}`;
        return link;
    }

    // What its person and staff see under a picture nobody else does yet.
    function markWaiting(pane, page) {
        const marks = [[page.held, 'Waiting for a reviewer'], [page.refused, 'Refused by a reviewer']];
        pane.querySelectorAll('img').forEach(img => {
            const [, words] = marks.find(([paths]) => (paths || []).some(p => img.src.endsWith(`/discussion-media/${p}`))) || [];
            if (words) img.insertAdjacentElement('afterend', el('p', 'profile-page-waiting', words));
        });
    }

    // The title line, the tabs, and the User page drawn as a system page's tab: only
    // what its person put there. Activity is the rest of the page.
    function drawTabs(main, activity, { profile, page, sections, own, userId }) {
        const header = el('header', 'character-header profile-page-header');
        const title = header.appendChild(el('div', 'profile-page-title'));
        title.appendChild(el('h1', 'home-main-title', profile.display_name || 'Anonymous')).setAttribute('translate', 'no');
        if (profile.handle) title.appendChild(el('span', 'pubprofile-handle', `@${profile.handle}`)).setAttribute('translate', 'no');
        if (own) title.appendChild(editUserPage(userId));
        const nav = header.appendChild(el('nav', 'character-nav'));
        nav.setAttribute('role', 'tablist');
        nav.setAttribute('aria-label', 'Profile tabs');
        [['user', 'User page'], ['activity', 'Activity']].forEach(([id, words], i) => {
            const button = nav.appendChild(el('button', `btn-manga btn-manga-slanted${i ? '' : ' active'}`));
            button.type = 'button';
            button.id = `profile-tab-${id}`;
            button.appendChild(el('div', 'btn-manga-content')).appendChild(el('span', 'btn-manga-text', words));
        });

        const pane = el('div', 'tab-content wiki-tab-content');
        pane.id = 'profile-pane-user';
        activity.id = 'profile-pane-activity';
        activity.className = 'tab-content hidden';
        main.replaceChildren(header, pane, activity);
        window.drawSystemTab(pane, { tabId: 'user-page', sections });
        // Every Block on it is its person's, so the credits line would only name them.
        pane.querySelectorAll('.tab-contributors-footer').forEach(footer => footer.remove());
        markWaiting(pane, page);
        window.setupTabs('profile-tab', 'profile-pane', ['user', 'activity']);
        window.followTabStrip(nav);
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

        // The person's profile asked for beside the User page, so the tabs cost no wait:
        // fillPerson reads it from the cache.
        const [read, , { data: { session } }] = await Promise.all([
            client().rpc('user_page', { p_user_id: userId }),
            window.fetchPublicProfiles([userId]),
            client().auth.getSession(),
        ]);
        const own = !!session && session.user.id === userId;
        const page = read.data && read.data.desc ? { ...read.data, desc: forReaders(read.data.desc) } : null;
        const sections = userPageSections(page);

        // With a User page, the page's one heading is the title line above the tabs.
        const activity = el('div');
        const person = activity.appendChild(el('section', 'wiki-section'));
        person.appendChild(window.personCard(PREFIX, { heading: !sections.length }));
        main.replaceChildren(activity);
        if (read.error) {
            console.error('[Profile] Could not load the User page:', read.error);
            main.prepend(el('p', 'loading-msg loading-msg-error', 'Could not load their User page. Try refreshing.'));
        }
        const profile = await window.fillPerson(PREFIX, userId);
        if (!profile) return;
        document.title = `${profile.display_name || profile.handle} | Dogslamloop Wiki`;

        shown = { main, userId, profile };
        if (own) {
            const edit = el('button', 'btn-sys btn-sys-purple', 'EDIT PROFILE');
            edit.type = 'button';
            edit.addEventListener('click', () => window.openAuthModal());
            const actions = person.appendChild(el('div', 'profile-page-actions'));
            actions.appendChild(edit);
            if (!sections.length) actions.appendChild(editUserPage(userId));
            watchOwnBox();
        }
        // Whose standing a Profile Block on the page draws (page_render.js).
        window.userPagePerson = userId;
        if (sections.length) drawTabs(main, activity, { profile, page, sections, own, userId });

        if (profile.is_private) {
            const box = el('section', 'wiki-section');
            box.appendChild(el('p', 'forum-empty', 'Their posts and styles are private.'));
            activity.appendChild(box);
            return;
        }
        const posts = activity.appendChild(section('Posts'));
        await Promise.all([drawPosts(posts, userId), drawStyles(activity, userId)]);
    };
})();
