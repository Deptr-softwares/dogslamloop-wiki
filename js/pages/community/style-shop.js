/**
 * The style shop: cards of looks to try on, the form that shares one's own, a look by
 * link and by file, and the panel of a Forum post that carries a style.
 * @since v1.4
 * @touches list_styles, shared_styles, style_pictures_held, share_style, update_my_style;
 *   presets.js and own_css.js (window.ownCssLoads; loaded on use through
 *   window.loadPresets), mountDiscussionComposer
 *   (discussions.js), style/own/dusty.css and fan-folks.css (the styles that come with
 *   the site), ?style= in the address, and the clipboard
 * @watch a style's words and settings are a stranger's: words are set as text, and a style
 *   is only ever put on through window.readPreset. A link carries settings only, and a
 *   file is a JSON object marked { dogslamloop: 'style' }
 * @see docs/discussions.md
 */
(function () {
    const PAGE_SIZE = 24;
    const MAX_TITLE = 100;
    const PICTURE = /^[0-9a-f-]{36}\/[A-Za-z0-9_-]{1,64}\.(webp|jpg)$/;
    // Every style here is somebody's post but these, so the shop is never empty. Their
    // pictures are the site's own files.
    const OURS = [
        { title: 'Dusty', author_name: 'Dogslamloop', settings: { look: 'classic', motionOff: true }, css_size: true, thumb: '/medias/images/StyleDusty.webp', file: '/style/own/dusty.css', words: 'Hmmmmm, I wonder what this style references; it could be a W larp.' },
        { title: 'Fan Folks', author_name: 'Dogslamloop', settings: { look: 'classic' }, css_size: true, thumb: '/medias/images/StyleFanFolks.webp', file: '/style/own/fan-folks.css', words: 'Mr. Kigtus certified larp <3.' },
    ];

    const client = () => window.supabaseClient;
    const el = (tag, className, text) => {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined) node.textContent = text;
        return node;
    };
    const button = (text, tone, press) => {
        const node = el('button', `btn-sys btn-sys-${tone}`, text);
        node.type = 'button';
        node.addEventListener('click', press);
        return node;
    };
    const postUrl = id => `forum.html?post=${encodeURIComponent(id)}`;

    // What a style brings, in a few words.
    function contents(settings, cssSize) {
        const { THEMES, FACES } = window.siteSettings;
        const has = key => Object.prototype.hasOwnProperty.call(settings, key);
        const list = [];
        if (settings.look === 'classic') list.push('Classic look');
        if (settings.theme === 'custom') list.push('Own colors');
        else if (has('theme') && THEMES[settings.theme]) list.push(`${THEMES[settings.theme].name} theme`);
        if (['accent', 'background', 'textColor'].some(has)) list.push('Color swatches');
        if (['fontTitle', 'fontLabel', 'fontBody'].some(key => FACES[settings[key]])) list.push('Fonts');
        if (cssSize) list.push(cssSize === true ? 'Stylesheet' : `Stylesheet, ${Math.max(0.1, cssSize / 1024).toFixed(1)} KB`);
        if (['editorTheme', 'editorAccent', 'editorBackground'].some(has)) list.push('Editor colors');
        if (settings.motionOff === true) list.push('No animations');
        return list;
    }

    // A card without a picture: the page, panel, text and accent colors the style brings,
    // or words where only wearing it would tell.
    function colorsOf({ settings }) {
        if (settings.theme === 'custom') return window.isOwnColors(settings.colors) ? settings.colors.split(' ') : [];
        const sheet = settings.theme && window.siteSettings.THEMES[settings.theme] ? window.themeSheet(settings.theme) || '' : '';
        return ['bg-main', 'bg-secondary', 'text-primary', 'accent-blue'].map(role => (new RegExp(`--${role}:\\s*([^;]+);`).exec(sheet) || [])[1]).filter(Boolean);
    }
    function stripes(style) {
        const colors = colorsOf(style);
        const box = el('div', 'style-card-stripes', colors.length ? undefined : 'No picture yet');
        if (colors.length) box.setAttribute('aria-hidden', 'true');
        colors.forEach(color => {
            const stripe = el('span');
            stripe.style.background = color;
            box.appendChild(stripe);
        });
        return box;
    }

    async function cssOf(style) {
        if (style.file) {
            const file = await fetch(style.file, { cache: 'no-cache' });
            if (!file.ok) throw new Error(`answered ${file.status}`);
            return (await file.text()).replace(/\r\n/g, '\n');
        }
        if (!style.css_size) return '';
        const { data, error } = await client().from('shared_styles').select('css').eq('thread_id', style.thread_id).maybeSingle();
        if (error || !data) throw error || new Error('The style is gone.');
        return data.css || '';
    }

    // Checks a style from anywhere and puts it on. One that loads pictures or fonts from
    // another website says which, before anything is loaded from there.
    async function putOn(raw, about, say, refused) {
        const read = window.readPreset(raw);
        if (read.problems.length) return refused(read.problems);
        const loads = window.ownCssLoads(read);
        if (loads && !(await window.siteConfirm(`This style loads ${loads}. That website sees your IP address while you use it.`, { title: 'TRY IT ON?', confirmText: 'TRY IT' }))) return say('');
        const done = window.tryPreset(read.preset, about);
        if (!done) return say('This browser could not keep it: its storage is full or blocked.');
        say('On. Keep it or go back with the bar below.');
        // On first, then what of it this browser cannot show, once its pictures have answered.
        const failed = read.pictures.length ? await window.picturesThatDoNotLoad(read.pictures) : [];
        if (failed.length) {
            const from = [...new Set(failed.map(address => new URL(address).host))].join(', ');
            say(read.pictures.length === 1
                ? `Successfully put the stylesheet on, but its picture did not load. The failed picture is from ${from}. You can go back with the bar below.`
                : `Successfully put the stylesheet on, but ${failed.length} of ${read.pictures.length} pictures did not load. The failed pictures are from ${from}. You can go back with the bar below.`);
        }
    }

    async function tryOn(style, say) {
        say('Getting it ready…');
        let css;
        try {
            css = await cssOf(style);
        } catch (e) {
            console.error('[Styles] Could not load a style:', e);
            return say('Could not load this style. Try again.');
        }
        await putOn({ settings: style.settings, css }, { name: style.title, from: style.thread_id || '' }, say, problems => {
            console.warn('[Styles] Refused:', problems);
            say('This style cannot be used: its stylesheet has something the site does not allow.');
        });
    }

    // A look in an address: its settings as base64url JSON. A stylesheet is too big for one.
    const LINKED = 'style';
    const MAX_FILE = 1024 * 1024;
    function packLook(settings) {
        let text = '';
        new TextEncoder().encode(JSON.stringify({ settings })).forEach(byte => { text += String.fromCharCode(byte); });
        return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    }
    function unpackLook(packed) {
        const text = atob(packed.replace(/-/g, '+').replace(/_/g, '/'));
        return JSON.parse(new TextDecoder().decode(Uint8Array.from(text, c => c.charCodeAt(0))));
    }

    // Only a link's settings are read, and only through readPreset, like any other style.
    async function fromLink(packed, say) {
        let settings = null;
        try {
            ({ settings } = unpackLook(packed));
        } catch (e) { /* not a look: answered below, as one with nothing in it */ }
        await putOn({ settings, css: '' }, { name: '', from: '' }, say, () => say('This link holds no style the site can use.'));
    }

    async function copyLink(press, say) {
        const here = window.presetFromHere();
        const { preset } = window.readPreset({ settings: here.settings, css: '' });
        if (!Object.keys(preset.settings).length) return say(here.css ? 'A link cannot carry a stylesheet. Save a file instead.' : 'There is nothing to share yet. Set up your look in Site settings first.');
        const address = new URL(location.href);
        address.search = '';
        address.hash = '';
        address.searchParams.set(LINKED, packLook(preset.settings));
        say(here.css ? 'Your stylesheet is not in the link: save a file, or share your style here, for that.' : '');
        try {
            await navigator.clipboard.writeText(address.href);
            press.textContent = 'COPIED!';
            setTimeout(() => { press.textContent = 'COPY LINK'; }, 1200);
        } catch (e) {
            // A browser that does not let the page copy: the link to copy by hand.
            await window.sitePrompt('Copy this link:', { title: 'COPY LINK', value: address.href, confirmText: 'DONE' });
        }
    }

    function saveFile(say) {
        const { preset, problems } = window.readPreset(window.presetFromHere());
        if (!preset.css && !Object.keys(preset.settings).length) return say('There is nothing to share yet. Set up your look in Site settings first.');
        if (problems.length) return say(`Your stylesheet cannot be saved as it is: ${problems.join(' ')}`);
        say('');
        const url = URL.createObjectURL(new Blob([JSON.stringify({ dogslamloop: 'style', ...preset }, null, 2)], { type: 'application/json' }));
        const link = el('a');
        link.href = url;
        link.download = 'my-style.json';
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    async function openFile(picked, say) {
        if (picked.size > MAX_FILE) return say(`${picked.name} is too big to be a style.`);
        let raw = null;
        try {
            raw = JSON.parse(await picked.text());
        } catch (e) { /* not JSON: answered below */ }
        if (!raw || raw.dogslamloop !== 'style') return say(`${picked.name} is not a dogslamloop style.`);
        await putOn(raw, { name: picked.name.replace(/\.json$/i, ''), from: '' }, say, problems => say(`${picked.name} cannot be used: ${problems.join(' ')}`));
    }

    function tryButton(style, note) {
        const press = button('TRY IT', 'blue', async () => {
            press.disabled = true;
            await tryOn(style, text => { note.textContent = text; });
            press.disabled = false;
        });
        press.setAttribute('aria-label', `Try ${style.title}`);
        return press;
    }

    // Pictures from somebody without the upload permission wait, and only their author is told.
    const HELD = 'The pictures wait for a reviewer before others see them.';
    const statusWords = style => (style.status === 'waiting' ? 'Waiting for a reviewer, because it has a stylesheet. Others can try it once it is approved.'
        : style.status === 'refused' ? `Not approved. Staff note: ${style.review_note}`
        : Array.isArray(style.held) && style.held.length ? HELD : '');

    function card(style) {
        const box = el('article', 'style-card');
        // A stranger's picture is only ever one uploaded to the wiki.
        const shown = OURS.includes(style) ? style.thumb
            : PICTURE.test(style.picture || '') ? client().storage.from('discussion-media').getPublicUrl(style.picture).data.publicUrl : '';
        if (shown) {
            const picture = el('img', 'style-card-picture');
            picture.src = shown;
            picture.loading = 'lazy';
            picture.alt = `A picture of ${style.title}`;
            box.appendChild(picture);
        } else box.appendChild(stripes(style));

        const name = el('h2', 'style-card-name');
        if (style.thread_id) {
            const link = el('a', null, style.title);
            link.href = postUrl(style.thread_id);
            name.appendChild(link);
        } else name.textContent = style.title;
        box.append(name, el('p', 'style-card-author', `by ${style.author_name || 'Unknown'}`));
        if (style.words) box.appendChild(el('p', 'style-card-words', style.words));
        box.appendChild(el('p', 'style-card-holds', contents(style.settings, style.css_size).join(' · ')));

        const note = el('p', 'style-card-note', statusWords(style));
        note.setAttribute('role', 'status');
        const row = el('div', 'style-card-buttons');
        row.appendChild(tryButton(style, note));
        if (style.thread_id) {
            const replies = Number(style.replies) || 0;
            const talk = el('a', 'btn-sys btn-sys-regular', replies === 1 ? '1 COMMENT' : `${replies} COMMENTS`);
            talk.href = postUrl(style.thread_id);
            row.appendChild(talk);
        }
        box.append(row, note);
        return box;
    }

    // What the form or a change would share: the look on now, or why it cannot be.
    function lookToShare(host) {
        const { preset, problems, websites, fonts } = window.readPreset(window.presetFromHere());
        const size = new Blob([preset.css]).size;
        host.replaceChildren();
        if (!preset.css && !Object.keys(preset.settings).length) {
            host.append(el('p', 'style-share-title', 'There is nothing to share yet'), el('p', 'style-share-hint', 'Set up your look in Site settings first, then share it here.'));
            return null;
        }
        if (problems.length) {
            host.append(el('p', 'style-share-title', 'Your stylesheet cannot be shared as it is'), ...problems.map(p => el('p', 'style-share-hint', p)));
            return null;
        }
        host.append(el('p', 'style-share-title', 'You are sharing the look you have on now'), el('p', 'style-share-holds', contents(preset.settings, size).join(' · ')));
        host.append(el('p', 'style-share-hint', preset.css ? 'A style with a stylesheet waits for a reviewer before others can try it.' : 'Others can try it as soon as you post it.'));
        const loads = window.ownCssLoads({ websites, fonts });
        if (loads) host.append(el('p', 'style-share-hint', `It loads ${loads}, and people are warned before they try it.`));
        return preset;
    }

    // The message box is the Forum's, and only somebody sharing needs it.
    async function shareForm(panel) {
        await Promise.all(['style/discussions.css', 'js/utility/emoji.js', 'js/utility/user_badges.js', 'js/pages/community/mentions.js', 'js/pages/community/discussions.js'].map(window.loadSiteFile));
        const title = el('input', 'editor-input forum-title-input');
        Object.assign(title, { type: 'text', maxLength: MAX_TITLE, placeholder: 'Name of your style' });
        title.setAttribute('aria-label', 'Name of your style');
        const what = el('div', 'style-share-look');
        lookToShare(what);
        // A look changed in Site settings while the form is open is the one it shares.
        document.addEventListener('close', () => lookToShare(what), true);
        const fields = el('div', 'style-share-fields');
        fields.append(title, what);
        await window.mountDiscussionComposer(panel, {
            placeholder: 'Say something about it. The first picture you add is its card…',
            submitLabel: 'SHARE IT',
            leading: [fields],
            anyoneAttaches: true,
            insert: async ({ body, images }) => {
                const name = title.value.trim();
                if (!name) return { error: { message: 'Give your style a name.' } };
                const preset = lookToShare(what);
                if (!preset) return { error: { message: what.firstElementChild.textContent } };
                const { data, error } = await client().rpc('share_style', { p_title: name, p_body: body, p_images: images, p_settings: preset.settings, p_css: preset.css });
                if (error) return { error };
                window.location.href = postUrl(data);
                return { error: null };
            },
        });
        if (!window.discussionViewer().canUploadMedia) fields.appendChild(el('p', 'style-share-hint', HELD));
    }

    /**
     * A page of the shop's cards after the ones in the grid, and LOAD MORE while a page
     * comes back full: every live style, or one person's, with their own waiting ones for
     * them. The profile page draws a person's with it.
     * @since v1.5
     * @param {HTMLElement} grid
     * @param {{ author?: string|null, offset?: number }} [from] author: an account id
     */
    window.drawStyleCards = async function (grid, { author = null, offset = 0 } = {}) {
        // Without an author the call is the shop's own, which a database without p_author answers.
        const { data, error } = await client().rpc('list_styles', { p_status: 'live', p_limit: PAGE_SIZE, p_offset: offset, ...(author ? { p_author: author } : {}) });
        if (error) {
            const missing = error.code === 'PGRST202' || error.code === '42883';
            if (!missing) console.error('[Styles] Could not load the shop:', error);
            grid.after(el('p', 'forum-empty', missing ? 'Sharing styles is not open yet.' : 'Could not load the styles people shared. Try refreshing.'));
            return;
        }
        data.forEach(style => grid.appendChild(card(style)));
        if (data.length < PAGE_SIZE) return;
        const more = button('LOAD MORE', 'regular', () => { more.remove(); window.drawStyleCards(grid, { author, offset: offset + PAGE_SIZE }); });
        more.classList.add('forum-more');
        grid.after(more);
    };

    window.initStyleShop = async function () {
        const root = document.getElementById('style-shop-root');
        if (!root || !client()) return;
        const header = el('header', 'home-main-header forum-header');
        header.appendChild(el('h1', 'home-main-title', 'Style Shop'));
        root.append(header, el('p', 'style-shop-words', 'Wow, are you here for some ... personalization slop? Heh, I could read you like a book.'));
        try {
            await window.loadPresets();
        } catch (e) {
            console.error('[Styles] Could not load the shop:', e);
            root.appendChild(el('p', 'forum-empty', 'Could not load the shop. Try refreshing.'));
            return;
        }

        const panel = el('div', 'forum-new-panel');
        panel.hidden = true;
        const share = button('SHARE MY STYLE', 'blue', async () => {
            panel.hidden = !panel.hidden;
            share.setAttribute('aria-expanded', String(!panel.hidden));
            if (!panel.hidden && !panel.childElementCount) {
                try {
                    await shareForm(panel);
                } catch (e) {
                    console.error('[Styles] Could not open the form:', e);
                    panel.hidden = true;
                    window.showSystemAlert('Could not open the form. Try again.');
                }
            }
            const first = panel.querySelector('.forum-title-input');
            if (!panel.hidden && first) first.focus();
        });
        share.setAttribute('aria-expanded', 'false');

        const note = el('p', 'style-shop-note');
        note.setAttribute('role', 'status');
        const say = text => { note.textContent = text; };
        const file = el('input');
        file.type = 'file';
        file.accept = '.json,application/json';
        file.hidden = true;
        file.setAttribute('aria-label', 'A style file');
        file.addEventListener('change', async () => {
            const [picked] = file.files;
            file.value = '';
            if (picked) await openFile(picked, say);
        });
        const actions = el('div', 'style-shop-actions');
        const copy = button('COPY LINK', 'regular', () => copyLink(copy, say));
        actions.append(copy, button('SAVE A FILE', 'regular', () => saveFile(say)), button('OPEN A FILE', 'regular', () => file.click()), file, share);
        header.appendChild(actions);
        root.appendChild(note);

        // A look sent as a link is tried on once: the address loses it, so a reload or a
        // copy of the address does not try it again.
        const linked = new URLSearchParams(location.search).get(LINKED);
        if (linked !== null) {
            const address = new URL(location.href);
            address.searchParams.delete(LINKED);
            history.replaceState(history.state, '', address);
            await fromLink(linked, say);
        }

        const back = el('p', 'style-shop-back');
        const showBack = () => {
            back.hidden = !window.hasLookBefore() || !!window.styleOnTrial();
        };
        back.append(el('span', null, 'The look you had before your last style is still kept.'), button('PUT IT BACK', 'regular', window.putLookBack));
        document.addEventListener('stylechange', showBack);
        showBack();

        const grid = el('div', 'style-grid');
        OURS.forEach(style => grid.appendChild(card(style)));
        root.append(panel, back, grid);
        await window.drawStyleCards(grid);
    };

    /**
     * The style a Forum post carries: what it holds, TRY IT, and its author's way to put a
     * newer version in.
     * @param {HTMLElement} box
     * @param {{ id: string, title: string, author_id: string }} post
     */
    window.drawPostStyle = async function (box, post) {
        const { data, error } = await client().from('shared_styles').select('thread_id, settings, css, status, review_note').eq('thread_id', post.id).maybeSingle();
        if (error) throw error;
        const viewer = window.discussionViewer();
        const mine = !!viewer.userId && viewer.userId === post.author_id;
        let held = null;
        if (data && mine) {
            const { data: waiting, error: unread } = await client().from('style_pictures_held').select('images').eq('thread_id', post.id).maybeSingle();
            // Only a note hangs on this, so the style is drawn without it.
            if (unread) console.warn('[Styles] Could not read the pictures that wait:', unread);
            else held = waiting && waiting.images;
        }
        if (!data) {
            box.textContent = 'There is no style to try here. It is waiting for a reviewer, or this post was started on Discord.';
            return;
        }
        const style = { ...data, held, title: post.title, css_size: data.css ? new Blob([data.css]).size : 0 };
        const note = el('p', 'style-card-note', statusWords(style));
        note.setAttribute('role', 'status');
        const row = el('div', 'style-card-buttons');
        row.appendChild(tryButton(style, note));
        const shop = el('a', 'btn-sys btn-sys-regular', 'STYLE SHOP');
        shop.href = 'style-shop.html';
        row.appendChild(shop);

        if (mine && !viewer.banned) {
            row.appendChild(button('UPDATE IT', 'green', async () => {
                const what = el('div');
                const preset = lookToShare(what);
                if (!preset) { note.textContent = what.textContent; return; }
                const holds = contents(preset.settings, new Blob([preset.css]).size).join(', ');
                if (!(await window.siteConfirm(`The look you have on now takes the place of this style: ${holds}. A new stylesheet waits for a reviewer again.`, { title: 'UPDATE IT?', confirmText: 'UPDATE IT' }))) return;
                const { error: refused } = await client().rpc('update_my_style', { p_thread_id: post.id, p_settings: preset.settings, p_css: preset.css });
                if (refused) { note.textContent = refused.message || 'Could not update it.'; return; }
                box.replaceChildren();
                await window.drawPostStyle(box, post);
            }));
        }
        box.append(el('p', 'style-card-holds', contents(style.settings, style.css_size).join(' · ')), row, note);
    };
})();
