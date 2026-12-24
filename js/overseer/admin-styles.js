/**
 * The Styles queue: shared styles with a stylesheet, waiting for somebody on the review
 * team. Loaded the first time its tab opens.
 * @since v1.4
 * @touches list_styles(), shared_styles, review_style(), checkOwnCss (own_css.js),
 *   adminPrompt and setQueueCount (admin-core.js)
 * @watch a stylesheet here is only ever read as text: it is tried on from its post, which
 *   is a reader's page, never on this one. The answer names the version that was read
 * @see docs/overseer.md
 */
(function () {
    const el = (tag, className, text) => {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined) node.textContent = text;
        return node;
    };
    const host = () => document.getElementById('style-queue-container');
    const empty = text => host().replaceChildren(el('p', 'admin-queue-empty-msg', text));

    function card(style, css) {
        const box = el('div', 'report-card');
        const head = el('div', 'report-card-head');
        const link = el('a', 'report-page', style.title);
        link.href = `forum.html?post=${encodeURIComponent(style.thread_id)}`;
        link.target = '_blank';
        link.rel = 'noopener';
        head.append(link, el('span', 'report-time', `by ${style.author_name || 'Unknown'} · ${(style.css_size / 1024).toFixed(1)} KB`));
        box.append(head, el('p', 'report-meta', 'Open its post to try it on. A bar there puts your own look back.'));

        const { problems, websites } = window.checkOwnCss(css);
        if (problems.length) box.append(el('p', 'admin-error-text', 'The site will not put this style on:'), ...problems.map(p => el('p', 'report-note', p)));
        if (websites.length) box.append(el('p', 'report-note', `It loads pictures from ${websites.join(', ')}. Whoever runs that website can change them after you approve it.`));
        const code = el('textarea', 'editor-input');
        Object.assign(code, { value: css, readOnly: true, rows: 12, spellcheck: false });
        code.setAttribute('aria-label', `The stylesheet of ${style.title}`);
        box.append(code);

        const row = el('div', 'report-card-actions');
        const answer = async (approve, note) => {
            row.querySelectorAll('button').forEach(b => { b.disabled = true; });
            const { data, error } = await window.supabaseClient.rpc('review_style', { p_thread_id: style.thread_id, p_approve: approve, p_note: note, p_updated_at: style.updated_at });
            await window.adminAlert(error ? error.message || 'Could not save that.' : data);
            await window.loadStyleQueue();
        };
        const add = (text, tone, press) => {
            const button = el('button', `btn-sys btn-sys-${tone}`, text);
            button.type = 'button';
            button.addEventListener('click', press);
            row.append(button);
            return button;
        };
        add('APPROVE', 'green', () => answer(true, '')).disabled = problems.length > 0;
        add('REFUSE', 'red', async () => {
            const note = await window.adminPrompt('What should its author fix? They read this.');
            if (note && note.trim()) await answer(false, note.trim());
        });
        box.append(row);
        return box;
    }

    window.loadStyleQueue = async function () {
        if (!host() || !window.supabaseClient) return;
        host().replaceChildren(el('p', 'loading-msg admin-loading-msg loading-msg-busy', 'Loading styles...'));
        const { data, error } = await window.supabaseClient.rpc('list_styles', { p_status: 'waiting', p_limit: 50, p_offset: 0 });
        if (error) return empty(error.code === 'PGRST202' ? 'The style shop arrives with the next release.' : `Could not load the styles: ${error.message}`);
        window.setQueueCount('styles', data.length);
        if (!data.length) return empty('No style is waiting.');
        const { data: sheets, error: unread } = await window.supabaseClient.from('shared_styles').select('thread_id, css').in('thread_id', data.map(s => s.thread_id));
        if (unread) return empty(`Could not load the stylesheets: ${unread.message}`);
        const css = new Map(sheets.map(s => [s.thread_id, s.css || '']));
        host().replaceChildren(...data.map(style => card(style, css.get(style.thread_id) || '')));
    };
})();
