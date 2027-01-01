/**
 * The Styles queue: shared styles whose stylesheet or pictures wait for somebody on the
 * review team, and the pictures on User pages that wait the same way, one at a time.
 * Loaded the first time its tab opens.
 * @since v1.4
 * @touches list_styles(), shared_styles, review_style(), checkOwnCss (own_css.js),
 *   adminPrompt and setQueueCount (admin-core.js), the discussion-media bucket,
 *   user_page_pictures and review_user_picture(), fetchPublicProfiles and profilePageUrl
 *   (site_account.js)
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
    // A held picture's path, as share_style takes one.
    const PICTURE = /^[0-9a-f-]{36}\/[A-Za-z0-9_-]{1,64}\.(webp|jpg)$/;

    // Each small, opening the full file, every address set as a property.
    function pictures(style) {
        const strip = el('div', 'report-images');
        style.held.filter(path => PICTURE.test(path)).forEach((path, i) => {
            const url = window.supabaseClient.storage.from('discussion-media').getPublicUrl(path).data.publicUrl;
            const link = el('a');
            Object.assign(link, { href: url, target: '_blank', rel: 'noopener' });
            const img = el('img');
            Object.assign(img, { src: url, loading: 'lazy', alt: `Picture ${i + 1} of ${style.title}` });
            link.appendChild(img);
            strip.appendChild(link);
        });
        return strip;
    }

    // Whether its pictures from other websites load here: one a website refuses shows to
    // no reader once the style is approved. The reviewer decides.
    function outsidePictures(addresses) {
        const holder = el('div');
        const line = el('p', 'report-note', 'Checking whether the pictures load or not...');
        holder.append(line);
        window.picturesThatDoNotLoad(addresses).then((failed) => {
            if (!failed.length) {
                line.textContent = addresses.length === 1 ? "This stylesheet's picture loads." : `All ${addresses.length} pictures load.`;
                return;
            }
            line.className = 'admin-error-text';
            line.textContent = addresses.length === 1 ? 'Its picture did not load in this browser:'
                : `${failed.length} of its ${addresses.length} pictures did not load in this browser:`;
            holder.append(...failed.map(address => el('p', 'report-note', address)));
        }).catch((error) => {
            console.error('[Styles] Could not check its pictures:', error);
            line.textContent = 'Could not check whether its pictures load.';
        });
        return holder;
    }

    function card(style, css) {
        const box = el('div', 'report-card');
        const head = el('div', 'report-card-head');
        const link = el('a', 'report-page', style.title);
        link.href = `forum.html?post=${encodeURIComponent(style.thread_id)}`;
        link.target = '_blank';
        link.rel = 'noopener';
        const size = style.status === 'waiting' ? ` · ${(style.css_size / 1024).toFixed(1)} KB` : '';
        head.append(link, el('span', 'report-time', `by ${style.author_name || 'Unknown'}${size}`));
        box.append(head, el('p', 'report-meta', 'Open its post to try it on. A bar there puts your own look back.'));

        // Only what waits is shown: an approved stylesheet is not answered again.
        const { problems, websites, pictures: outside } = style.status === 'waiting' ? window.checkOwnCss(css) : { problems: [], websites: [], pictures: [] };
        if (problems.length) box.append(el('p', 'admin-error-text', 'The site will not put this style on:'), ...problems.map(p => el('p', 'report-note', p)));
        if (websites.length) box.append(el('p', 'report-note', `It loads pictures from ${websites.join(', ')}. Whoever runs that website can change them after you approve it.`), outsidePictures(outside));
        if (style.status === 'waiting') {
            const code = el('textarea', 'editor-input');
            Object.assign(code, { value: css, readOnly: true, rows: 12, spellcheck: false });
            code.setAttribute('aria-label', `The stylesheet of ${style.title}`);
            box.append(code);
        }
        if (Array.isArray(style.held) && style.held.length) box.append(el('p', 'report-meta', 'Pictures:'), pictures(style));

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

    // A picture on somebody's User page, from their own folder, which nobody else sees
    // until it is answered here.
    function pictureCard(picture, person) {
        const name = (person && person.display_name) || 'Unknown';
        const box = el('div', 'report-card');
        const head = el('div', 'report-card-head');
        const page = el('a', 'report-page', `${name}'s User page`);
        page.setAttribute('translate', 'no');
        if (person && person.handle) Object.assign(page, { href: window.profilePageUrl(person.handle), target: '_blank', rel: 'noopener' });
        head.append(page, el('span', 'report-time', new Date(picture.created_at).toLocaleString()));
        box.append(head, pictures({ title: `${name}'s User page`, held: [picture.path] }));
        const row = el('div', 'report-card-actions');
        const answer = async (approve, note) => {
            row.querySelectorAll('button').forEach(b => { b.disabled = true; });
            const { data, error } = await window.supabaseClient.rpc('review_user_picture', { p_user_id: picture.user_id, p_path: picture.path, p_approve: approve, p_note: note });
            await window.adminAlert(error ? error.message || 'Could not save that.' : data);
            await window.loadStyleQueue();
        };
        const add = (text, tone, press) => {
            const button = el('button', `btn-sys btn-sys-${tone}`, text);
            button.type = 'button';
            button.addEventListener('click', press);
            row.append(button);
        };
        add('APPROVE', 'green', () => answer(true, ''));
        add('REFUSE', 'red', async () => {
            const note = await window.adminPrompt('Why not?');
            if (note && note.trim()) await answer(false, note.trim());
        });
        box.append(row);
        return box;
    }

    // The User pages' waiting pictures, oldest first, with whose page each is on, or the
    // words for why they could not be read.
    async function waitingPictures() {
        const { data, error } = await window.supabaseClient.from('user_page_pictures')
            .select('user_id, path, created_at').eq('status', 'held').order('created_at').limit(50);
        if (error) {
            return ['PGRST205', '42P01'].includes(error.code) || /schema cache/i.test(error.message || '')
                ? { cards: [] }
                : { problem: `Could not load the User pages' pictures: ${error.message}`, cards: [] };
        }
        const people = await window.fetchPublicProfiles(data.map(p => p.user_id));
        return { cards: data.map(p => pictureCard(p, people.get(p.user_id))) };
    }

    window.loadStyleQueue = async function () {
        if (!host() || !window.supabaseClient) return;
        host().replaceChildren(el('p', 'loading-msg admin-loading-msg loading-msg-busy', 'Loading styles...'));
        const [{ data, error }, held] = await Promise.all([
            window.supabaseClient.rpc('list_styles', { p_status: 'waiting', p_limit: 50, p_offset: 0 }),
            waitingPictures(),
        ]);
        if (error) return empty(error.code === 'PGRST202' ? 'The style shop arrives with the next release.' : `Could not load the styles: ${error.message}`);
        window.setQueueCount('styles', data.length + held.cards.length);
        const problem = held.problem ? [el('p', 'admin-error-text', held.problem)] : [];
        const pictureList = held.cards.length ? [el('h4', 'report-meta', 'User page pictures'), ...held.cards] : [];
        if (!data.length && !held.cards.length) return host().replaceChildren(...problem, el('p', 'admin-queue-empty-msg', 'No style is waiting.'));
        if (!data.length) return host().replaceChildren(...problem, ...pictureList);
        const { data: sheets, error: unread } = await window.supabaseClient.from('shared_styles').select('thread_id, css').in('thread_id', data.map(s => s.thread_id));
        if (unread) return empty(`Could not load the stylesheets: ${unread.message}`);
        const css = new Map(sheets.map(s => [s.thread_id, s.css || '']));
        host().replaceChildren(...data.map(style => card(style, css.get(style.thread_id) || '')), ...problem, ...pictureList);
    };
})();
