/**
 * The games page (games/index.html): the News timeline, which is the blog, the Update
 * Log and each game's own versions together, newest first; and the Contribute and Tools
 * boxes, whose pages are named by id and drawn with their names from navigation.json.
 * The page's search box and account dock are the wiki's own (search.js, page_shell.js);
 * site_account.js draws the dock on every page by itself.
 * @since v1.5
 * @touches site_posts (fetchPosts, posts.js), data/updates.json (logDay, posts.js),
 *   list_game_updates, data/navigation.json (fetchNavigationData), openAuthModal,
 *   initSiteSearch
 * @watch a page id the registry no longer has, or one hidden, leaves its button out; a
 *   renamed page keeps its button under its new name
 * @see docs/home.md
 */
(function () {
    const GUIDES = ['writing_guide', 'starter-guide', 'terminologies', 'Forum-Rules'];
    const TOOLS = ['Frame-Counter', 'Editor-Playground', 'Create-Tier-List'];
    const NEWS = 8;
    // The game the Game Updates list is about, until each game has its own list.
    const GAME = 'Jujutsu Shenanigans';

    const make = (tag, cls, text) => {
        const el = document.createElement(tag);
        if (cls) el.className = cls;
        if (text) el.textContent = text;
        return el;
    };
    const link = (cls, text, href) => {
        const a = make('a', cls, text);
        a.href = href;
        return a;
    };
    const dayOf = date => date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
    const isoDay = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

    // Each source answers with its entries, or throws; one that fails leaves the rest.
    async function blogNews() {
        const { data, error } = await fetchPosts({ kind: 'blog', limit: NEWS });
        if (error) throw error;
        return (data || []).filter(post => post.published_at).map(post => ({
            date: new Date(post.published_at), kind: 'blog', what: 'Blog', title: post.title,
            href: `${window.getRootPath()}blog.html?post=${encodeURIComponent(post.slug)}`,
        }));
    }
    async function siteNews() {
        const data = await window.fetchJson(`${window.getRootPath()}data/updates.json`, { cache: true });
        return (data.changelogs || []).slice(0, NEWS).map(log => ({
            date: logDay(log.date), kind: 'site', what: 'Site update',
            title: String(log.title || '').replace(/<[^>]*>/g, '').trim(),
            href: `${window.getRootPath()}systems/updatelog/index.html`,
        })).filter(entry => !isNaN(entry.date));
    }
    async function gameNews() {
        const { data, error } = await window.supabaseClient.rpc('list_game_updates', { p_limit: NEWS });
        if (error) throw error;
        return (data || []).map(update => ({ date: new Date(update.released_at), kind: 'game', what: 'Game update', game: GAME, title: update.version }));
    }

    function newsItem(entry) {
        const item = make('li', `games-news-item games-news-${entry.kind}`);
        const when = make('time', 'games-news-day', dayOf(entry.date));
        when.dateTime = isoDay(entry.date);
        const title = make('span', 'games-news-title');
        if (entry.game) {
            const name = make('span', '', entry.game);
            name.setAttribute('translate', 'no');
            title.append(name, ` ${entry.title}`);
        } else title.append(link('', entry.title, entry.href));
        item.append(when, make('span', `games-news-kind games-news-kind-${entry.kind}`, entry.what), title);
        return item;
    }

    /** Fills the News timeline: the newest of the three sources, together. */
    window.drawGamesNews = async function (listId) {
        const list = document.getElementById(listId);
        const answers = await Promise.allSettled([blogNews(), siteNews(), gameNews()]);
        const failed = answers.filter(a => a.status === 'rejected');
        failed.forEach(a => console.error('[Games] A source of news did not load:', a.reason));
        const entries = answers.flatMap(a => (a.status === 'fulfilled' ? a.value : []))
            .sort((a, b) => b.date - a.date)
            .slice(0, NEWS);
        if (!entries.length) {
            list.replaceChildren(make('li', `loading-msg${failed.length ? ' loading-msg-error' : ''}`, failed.length ? 'Could not load the news. Try refreshing.' : 'No news yet.'));
            return;
        }
        list.replaceChildren(...entries.map(newsItem));
        if (failed.length) list.append(make('li', 'loading-msg loading-msg-error', 'Some of the news could not be loaded. Try refreshing.'));
    };

    /** A box's buttons: the pages named, by id, as navigation.json names them now. */
    window.drawGamesPages = async function (boxId, ids) {
        const box = document.getElementById(boxId);
        let nav;
        try {
            nav = await fetchNavigationData();
        } catch (e) {
            console.error('[Games] The page list did not load:', e);
            box.replaceChildren(make('p', 'loading-msg loading-msg-error', 'Could not load these pages. Try refreshing.'));
            return;
        }
        const pages = Object.values(nav || {}).flat();
        const shown = ids.map(id => pages.find(page => page.id === id)).filter(page => page && !page.isHidden);
        box.replaceChildren(...shown.map(page => link('btn-sys btn-sys-regular', page.name, window.getRootPath() + page.url)));
    };

    /** Everything the page draws after it is read. */
    window.drawGamesPage = function () {
        window.initSiteSearch('games-search-spot');
        window.drawGamesNews('games-news-list');
        window.drawGamesPages('games-guides', GUIDES);
        window.drawGamesPages('games-tools', TOOLS);
        const signIn = document.getElementById('games-sign-in');
        signIn.querySelector('button').addEventListener('click', () => window.openAuthModal());
        window.supabaseClient.auth.getSession()
            .then(({ data }) => { signIn.hidden = !!(data && data.session); })
            .catch(e => console.error('[Games] Could not read the session:', e));
    };
})();
