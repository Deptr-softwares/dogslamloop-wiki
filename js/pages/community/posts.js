/**
 * The blog and the hotfix notes (site_posts), reader side. A post stores the same
 * Block list a page does, so it renders through generateHTMLForBlocks plus the two
 * steps populateTextSection adds: callout tooltips and lazy media.
 * @since v0.9
 * @touches site_posts
 * @see docs/discussions.md
 */

window.POSTS_PAGE_SIZE = 10;

function postDate(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (isNaN(d)) return '';
    return d.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
}

/**
 * Injects a post's block content into a container, reproducing the callout
 * and lazy-media wiring populateTextSection does. Without those two steps
 * callouts render as dead buttons and videos never load.
 */
window.renderPostBody = function(container, blocks) {
    if (!container) return;

    const body = document.createElement('div');
    body.className = 'wiki-section post-body';
    body.innerHTML = window.generateHTMLForBlocks(Array.isArray(blocks) ? blocks : [], '');
    container.appendChild(body);

    body.querySelectorAll('.inline-callout-btn').forEach(btn => {
        const tooltip = btn.getAttribute('data-tooltip');
        if (tooltip && typeof window.bindTooltip === 'function') {
            window.bindTooltip(btn, decodeURIComponent(tooltip));
        }
    });

    if (typeof window.initLazyMedia === 'function') window.initLazyMedia(body);
};

async function fetchPosts({ kind, limit, slug }) {
    if (!window.supabaseClient) return { data: null, error: new Error('Database connection is offline.') };

    let query = window.supabaseClient
        .from('site_posts')
        .select('id, kind, status, title, slug, summary, content, author_name, published_at')
        .eq('status', 'published');

    if (kind) query = query.eq('kind', kind);
    if (slug) query = query.eq('slug', slug);

    // Nulls last so a published post with no published_at still appears
    // rather than silently sorting off the end of the list.
    query = query.order('published_at', { ascending: false, nullsFirst: false });
    if (limit) query = query.limit(limit);

    return query;
}

/**
 * Renders a list of post cards. Used by blog.html and the homepage widget.
 */
window.loadPostList = async function(containerId, { kind = 'blog', limit = window.POSTS_PAGE_SIZE, emptyMessage } = {}) {
    const container = document.getElementById(containerId);
    if (!container) return;

    container.innerHTML = `<p class="loading-msg loading-msg-busy">Loading posts...</p>`;

    const { data, error } = await fetchPosts({ kind, limit });

    if (error) {
        // console.warn: posts are optional, and a page that draws fine without them has
        // not failed.
        console.warn('Posts unavailable:', error.message || error);
        container.innerHTML = `<div class="wiki-section-empty">${window.escapeHtml(emptyMessage || 'Nothing posted yet.')}</div>`;
        return;
    }

    if (!data || data.length === 0) {
        container.innerHTML = `<div class="wiki-section-empty">${window.escapeHtml(emptyMessage || 'Nothing posted yet.')}</div>`;
        return;
    }

    const rootPath = typeof window.getRootPath === 'function' ? window.getRootPath() : './';

    container.innerHTML = data.map(post => `
        <article class="post-card">
            <a class="post-card-link" href="${rootPath}blog.html?post=${encodeURIComponent(post.slug)}">
                <h3 class="post-card-title">${window.escapeHtml(post.title)}</h3>
            </a>
            <div class="post-card-meta">
                ${post.published_at ? `<span class="post-card-date">${window.escapeHtml(postDate(post.published_at))}</span>` : ''}
                ${post.author_name ? `<span class="post-card-author">by ${window.escapeHtml(post.author_name)}</span>` : ''}
            </div>
            ${post.summary ? `<p class="post-card-summary">${window.escapeHtml(post.summary)}</p>` : ''}
        </article>
    `).join('');
};

/**
 * Renders one full post, resolved by ?post=<slug>.
 * Returns true if a post was found, so the caller can fall back to the list.
 */
window.loadSinglePost = async function(containerId, slug) {
    const container = document.getElementById(containerId);
    if (!container) return false;

    container.innerHTML = `<p class="loading-msg loading-msg-busy">Loading post...</p>`;

    const { data, error } = await fetchPosts({ slug, limit: 1 });

    if (error) {
        console.warn('Post unavailable:', error.message || error);
        // Returning false rather than rendering an error lets blog.html fall
        // through to its list, which shows the friendly empty state.
        return false;
    }

    const post = data && data[0];
    if (!post) return false;

    container.innerHTML = `
        <header class="post-header">
            <h1 class="post-title">${window.escapeHtml(post.title)}</h1>
            <div class="post-meta">
                ${post.published_at ? `<span class="post-card-date">${window.escapeHtml(postDate(post.published_at))}</span>` : ''}
                ${post.author_name ? `<span class="post-card-author">by ${window.escapeHtml(post.author_name)}</span>` : ''}
            </div>
        </header>
    `;

    window.renderPostBody(container, post.content);

    document.title = `${post.title} | Dogslamloop Wiki`;
    return true;
};

// A version's day (MM/DD/YYYY), in the reader's own time as a post's is.
function logDay(text) {
    const [month, day, year] = String(text).split('/').map(Number);
    return new Date(year, month - 1, day);
}

/**
 * Hotfix notes for the Update Log page, each placed among the versions by its day:
 * above a version of the same day, and last when it has none.
 * @watch call it once the versions are drawn: each carries its day as data-log-date
 */
window.loadHotfixPosts = async function(containerId, limit = 20) {
    const container = document.getElementById(containerId);
    if (!container) return;

    const { data, error } = await fetchPosts({ kind: 'hotfix', limit });

    // Hotfixes are supplementary - if they fail, the page's real changelog
    // content is still there, so fail quiet rather than showing an error.
    if (error || !data) return;

    const versions = Array.from(container.querySelectorAll('[data-log-date]'));
    data.forEach(post => {
        const note = document.createElement('details');
        note.className = 'update-log-item hotfix-log-item';
        note.innerHTML = `
            <summary class="update-log-summary">
                <div class="update-log-meta">
                    <span>${window.escapeHtml(postDate(post.published_at))}</span>
                    <span class="update-badge badge-hotfix">hotfix</span>
                    <span class="expand-hint">▼</span>
                </div>
                <h3 class="update-title">${window.escapeHtml(post.title)}</h3>
            </summary>
            <div class="update-log-body"></div>
        `;

        const written = new Date(post.published_at);
        const older = versions.find(version => logDay(version.dataset.logDate) <= written);
        if (older) older.before(note);
        else container.append(note);

        // In the page by now, so the callout and lazy-media wiring can find its elements.
        window.renderPostBody(note.querySelector('.update-log-body'), post.content);
    });
};
