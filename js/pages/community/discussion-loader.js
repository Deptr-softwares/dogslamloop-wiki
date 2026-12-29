/**
 * Loads a page's discussion as the reader nears it: the thread's scripts, and on a page
 * whose stylesheets leave it out, its stylesheet. Loaded by the pages that have a thread
 * below their content, a character page and the Tier List page.
 * @since v1.4
 * @touches #discussion-section, loadSiteFile (site_utils.js), initPageDiscussions
 *   (discussions.js, loaded here)
 * @watch anything that must run at load (a jump button's count) belongs to the page, not
 *   to discussions.js, which may not have loaded yet
 * @see docs/discussions.md
 */
(function () {
    'use strict';

    const DISCUSSION_FILES = ['js/utility/emoji.js', 'js/utility/user_badges.js', 'js/pages/community/mentions.js', 'js/pages/community/discussions.js'];
    const POST_LINK = /^#post-[A-Za-z0-9-]{1,64}$/;

    /**
     * Loads a page's thread into #discussion-section when the reader is about a screen
     * from it, or at once for a link to a post. A hidden section never comes near, so a
     * thread shown on only some of a page's views loads on the first one that shows it.
     * @since v1.3, in page_boot.js
     * @param {Object} [opts] initPageDiscussions' options, plus `stylesheet: true` on a page
     *   whose stylesheets do not include the thread's
     * @watch the error state keeps `heading` under its title, as the thread does
     */
    window.loadDiscussionNear = function (pageId, { stylesheet = false, ...thread } = {}) {
        const section = document.getElementById('discussion-section');
        if (!section || !pageId) return;

        let started = false;
        const onHash = () => { if (POST_LINK.test(window.location.hash)) start(); };
        function start() {
            if (started) return;
            started = true;
            window.removeEventListener('hashchange', onHash);
            // The scripts in order, since each reads the one before; the stylesheet beside them.
            const scripts = DISCUSSION_FILES.reduce((loaded, file) => loaded.then(() => window.loadSiteFile(file)), Promise.resolve());
            Promise.all([scripts, stylesheet && window.loadSiteFile('style/discussions.css')])
                .then(() => window.initPageDiscussions(pageId, thread))
                .catch(error => {
                    console.error('[Discussion] Could not load the thread:', error);
                    const title = document.createElement('h2');
                    title.className = 'section-title discussion-title';
                    title.textContent = thread.title || 'Discussion';
                    const message = document.createElement('p');
                    message.className = 'discussion-error';
                    message.textContent = 'Could not load the discussion. Try refreshing.';
                    section.replaceChildren(...[title, thread.heading, message].filter(Boolean));
                });
        }

        if (POST_LINK.test(window.location.hash) || !('IntersectionObserver' in window)) {
            start();
            return;
        }
        window.addEventListener('hashchange', onHash);
        const near = new IntersectionObserver(entries => {
            if (!entries.some(entry => entry.isIntersecting)) return;
            near.disconnect();
            start();
        }, { rootMargin: '100% 0px' });
        near.observe(section);
    };
})();
