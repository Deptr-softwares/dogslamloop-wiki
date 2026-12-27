/**
 * What a reader's own stylesheet cannot know or do by itself: which way the page is
 * scrolled, which sections are on screen, and a navigation that opens over the page.
 * Loaded by the script in every page's head, and only while a stylesheet is in use.
 * @since v1.4
 * @touches html[data-hooks], html[data-scroll], --section-now on <html>, .is-in-view and
 *   aria-current on the contents' links, and the left sidebar's .collapsed
 * @watch a stylesheet reads these names (style/own/): one that changes breaks stylesheets
 *   readers wrote. The starter file lists them (tests/style-hooks.spec.js)
 * @see docs/looks.md
 */
(function () {
    const html = document.documentElement;
    const asks = name => getComputedStyle(html).getPropertyValue(name).trim();

    // --- Scrolling: html[data-scroll] is "top", "down" or "up" ---

    // Less than a thumb's wobble keeps the last answer.
    const TURN = 12;
    let last = window.scrollY;
    function direction() {
        const y = window.scrollY;
        if (y < 80) html.dataset.scroll = 'top';
        else if (Math.abs(y - last) < TURN) return;
        else html.dataset.scroll = y > last ? 'down' : 'up';
        last = y;
    }

    // --- The contents: .is-in-view on each link whose section is on screen ---

    const links = () => [...document.querySelectorAll('#dynamic-toc a[href^="#"]')];
    function sections() {
        const list = links().map(link => ({ link, heading: document.getElementById(link.getAttribute('href').slice(1)) }))
            .filter(({ heading }) => heading && heading.getClientRects().length)
            .map(({ link, heading }) => ({ link, top: heading.getBoundingClientRect().top }));
        // A section runs to the next heading; the line under the top is where reading is.
        const line = window.innerHeight * 0.15;
        const seen = new Set(list.filter(({ top }, i) => top < window.innerHeight * 0.9 && (i + 1 === list.length || list[i + 1].top > line)).map(s => s.link));
        let now = null;
        links().forEach(link => {
            const on = seen.has(link);
            link.classList.toggle('is-in-view', on);
            if (on && !now) {
                now = link;
                link.setAttribute('aria-current', 'location');
            } else link.removeAttribute('aria-current');
        });
        // The first one's name, as a CSS string: content: var(--section-now, "Contents").
        const name = now ? now.textContent.trim().replace(/\s+/g, ' ') : '';
        if (name) html.style.setProperty('--section-now', `"${name.replace(/["\\]/g, mark => `\\${mark}`)}"`);
        else html.style.removeProperty('--section-now');
    }

    let queued = false;
    function look() {
        if (queued) return;
        queued = true;
        requestAnimationFrame(() => {
            queued = false;
            direction();
            sections();
        });
    }

    // --- The navigation: --site-navigation: popup starts it folded and opens it over the
    // page, every group open, until a click outside it or Escape ---

    function navigation(ready) {
        const bar = document.getElementById('master-sidebar');
        const button = document.getElementById('btn-sidebar-collapse');
        if (!bar || !button) return ready();
        // The page says aria-expanded once it has wired the button: a press before that
        // does nothing, and this file can arrive first.
        if (!button.hasAttribute('aria-expanded')) {
            new MutationObserver((_, wired) => { wired.disconnect(); navigation(ready); }).observe(button, { attributeFilter: ['aria-expanded'] });
            return;
        }
        // On a narrow screen the navigation is a drawer, which has no folded state.
        const wide = window.matchMedia('(min-width: 1024px)');
        const isOpen = () => !bar.classList.contains('collapsed');
        // Through its own button, which keeps its name and state true.
        const fold = on => { if (isOpen() === on) button.click(); };
        const openGroups = () => bar.querySelectorAll('.sidebar-group-header[aria-expanded="false"]').forEach(header => header.click());
        // Only where the answer changes, so a menu somebody opened stays open: the
        // stylesheet picked, changed or switched off, or the window made narrow.
        let popup = false;
        const settle = () => {
            const asked = wide.matches && asks('--site-navigation') === 'popup';
            if (asked === popup) return;
            popup = asked;
            fold(popup);
            if (popup) openGroups();
        };
        settle();
        ready();
        wide.addEventListener('change', settle);
        new MutationObserver(settle).observe(document.head, { childList: true, subtree: true, characterData: true });
        const nav = document.getElementById('global-sidebar-nav');
        if (nav) new MutationObserver(() => { if (popup) openGroups(); }).observe(nav, { childList: true });
        document.addEventListener('pointerdown', e => { if (popup && !bar.contains(e.target)) fold(true); });
        document.addEventListener('keydown', e => {
            if (e.key !== 'Escape' || !popup || !isOpen()) return;
            fold(true);
            button.focus();
        });
    }

    function start() {
        direction();
        sections();
        window.addEventListener('scroll', look, { passive: true });
        // The window resized, and pictures and text that arrive later.
        new ResizeObserver(look).observe(document.body);
        // The contents are written again for every tab.
        const contents = document.getElementById('dynamic-toc');
        if (contents) new MutationObserver(look).observe(contents, { childList: true });
        // Last: a stylesheet may wait for it before it trusts the sidebar's state.
        navigation(() => { html.dataset.hooks = 'on'; });
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
    else start();
})();
