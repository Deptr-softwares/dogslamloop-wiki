/**
 * A reader's own stylesheet: the part of the Custom tab that takes one, and what it may
 * hold. Loaded the first time the tab opens.
 * @since v1.4
 * @touches localStorage (dsl_own_css, the text window.applySiteSettings puts in every
 *   page but the staff ones), sessionStorage (dsl_own_css_off, set by ?safe=1 in an
 *   address), the ownCss and ownCssName settings, style/own/
 * @watch checkOwnCss is the only gate: what it lets through is drawn as it is written.
 *   A sheet may come from a stranger, so a new way for CSS to load an address, or to
 *   read the page, is a new case there (tests/own-css.spec.js)
 * @see docs/looks.md
 */
(function () {
    const KEY = 'dsl_own_css';
    const OFF = 'dsl_own_css_off';
    // Drafts are kept in the same storage, which a browser caps at about 5 MB.
    const MAX_BYTES = 100 * 1024;
    // What an attribute may be matched to beside a picture from another website: the
    // page's own state and kind, never a value somebody typed or an account's id.
    const STATE = /^(class|id|type|role|open|hidden|lang|dir|aria-[\w-]+|data-(theme|accent|background|text-color))$/;

    /**
     * The pieces of a stylesheet that can load something or read the page, each with its
     * line: strings, addresses, @rules and attribute matches, comments left out and
     * escapes read as the browser reads them. It has to split a broken sheet exactly
     * where the browser does: text the browser reads as a rule and this as part of a
     * string is an address nobody saw.
     */
    function piecesOf(source) {
        const css = source.replace(/\r\n?|\f/g, '\n');
        const pieces = [];
        let at = 0;
        let line = 1;
        const step = (n = 1) => { for (let i = 0; i < n; i++) if (css[at++] === '\n') line++; };
        // One character, an escape undone: "\75 rl(" is "url(".
        const character = () => {
            if (css[at] !== '\\') { const c = css[at]; step(); return c; }
            const hex = /^\\([0-9a-f]{1,6})\s?/i.exec(css.slice(at, at + 9));
            if (hex) {
                step(hex[0].length);
                const code = parseInt(hex[1], 16);
                return code && code <= 0x10ffff ? String.fromCodePoint(code) : '\ufffd';
            }
            const c = css[at + 1] === '\n' ? '' : css[at + 1] || '';
            step(2);
            return c;
        };
        // To the end of a string or an address. A string nobody closed ends with its line.
        const until = end => {
            let text = '';
            while (at < css.length && css[at] !== end && (end === ')' || css[at] !== '\n')) text += character();
            if (css[at] === end) step();
            return text;
        };
        const inWord = () => /[-\w]|[^\x00-\x7f]/.test(css[at] || '') || (css[at] === '\\' && at + 1 < css.length && css[at + 1] !== '\n');
        const word = () => { let text = ''; while (inWord()) text += character(); return text; };
        const space = () => { while (/\s/.test(css[at] || '')) step(); };
        while (at < css.length) {
            const from = line;
            const c = css[at];
            if (css.startsWith('/*', at)) {
                const end = css.indexOf('*/', at + 2);
                step((end < 0 ? css.length : end + 2) - at);
            } else if (c === '"' || c === "'") {
                step();
                pieces.push({ kind: 'address', text: until(c), line: from });
            } else if (c === '[') {
                step();
                space();
                let name = '';
                while (at < css.length && !/[\s=~|^$*\]]/.test(css[at])) name += character();
                space();
                if (/[=~|^$*]/.test(css[at] || '')) pieces.push({ kind: 'match', text: name.toLowerCase(), line: from });
            } else if (c === '{' || c === '}') {
                pieces.push({ kind: c, line: from });
                step();
            } else if (c === '@') {
                step();
                pieces.push({ kind: 'rule', text: word().toLowerCase(), line: from });
            } else if (c === '#') {
                // A color or an id, and never the name of a function after it.
                step();
                word();
            } else if (inWord()) {
                const name = word().toLowerCase();
                if (css[at] !== '(') continue;
                if (name === 'attr') pieces.push({ kind: 'match', text: 'attr()', line: from });
                if (name !== 'url') continue;
                step();
                space();
                if (css[at] !== '"' && css[at] !== "'") pieces.push({ kind: 'address', text: until(')').trim(), line: from });
            } else step();
        }
        return pieces;
    }

    // The website an address loads from, when it is neither this one nor the wiki's
    // storage; '' for everything else, a word in quotes included. Two backslashes are a
    // network folder to a browser on Windows, and two slashes everywhere else; a file:
    // address is read without its scheme, since Firefox leaves the computer's name out.
    function otherWebsite(address) {
        try {
            const url = new URL(address.replace(/[\t\n\r]/g, '').replace(/\\/g, '/').replace(/^\s*file:/i, ''), document.baseURI);
            const ours = [window.location.host, new URL(SUPABASE_URL).host];
            return /^(https?|ftp|wss?):$/.test(url.protocol) && !ours.includes(url.host) ? url.host : '';
        } catch (e) {
            return '';
        }
    }

    /**
     * What keeps a stylesheet from being used, and the websites its pictures come from.
     * @param {string} css
     * @returns {{ problems: string[], websites: string[] }}
     */
    window.checkOwnCss = function (css) {
        const problems = [];
        const bytes = new Blob([css]).size;
        if (bytes > MAX_BYTES) problems.push(`It is ${Math.ceil(bytes / 1024)} KB, and ${MAX_BYTES / 1024} KB is the most.`);
        let rules = 0;
        try {
            const sheet = new CSSStyleSheet();
            sheet.replaceSync(css);
            rules = sheet.cssRules.length;
        } catch (e) { /* counted as none */ }
        const pieces = piecesOf(css);
        const has = name => pieces.some(p => p.kind === 'rule' && p.text === name);
        if (!rules && !has('import')) problems.push('There is no CSS rule in it.');

        const websites = new Set();
        let font = 0; // the braces open since an @font-face, its own included
        let pending = false;
        for (const { kind, text, line } of pieces) {
            if (kind === 'rule') {
                if (text === 'import') problems.push(`Line ${line}: @import loads another stylesheet, which is not allowed. Paste its rules here instead.`);
                pending = text === 'font-face';
            } else if (kind === '{') {
                if (pending || font) font++;
                pending = false;
            } else if (kind === '}') {
                if (font) font--;
            } else if (kind === 'address' && otherWebsite(text)) {
                if (font) problems.push(`Line ${line}: a font from another website (${otherWebsite(text)}) is not allowed.`);
                else websites.add(otherWebsite(text));
            }
        }
        // Together these could spell out parts of a page in the addresses a sheet asks
        // another website for.
        if (websites.size) {
            for (const { kind, text, line } of pieces) {
                if (kind === 'match' && !STATE.test(text)) problems.push(`Line ${line}: a stylesheet with pictures from other websites cannot read ${text === 'attr()' ? text : `[${text}]`}, since it could send that to them.`);
                if (kind === 'rule' && text === 'font-face') problems.push(`Line ${line}: a stylesheet with pictures from other websites cannot bring a font too, since together they could send text from the page to them.`);
            }
        }
        return { problems, websites: [...websites] };
    };

    const make = (tag, attrs = {}, text = '') => {
        const el = document.createElement(tag);
        Object.entries(attrs).forEach(([name, value]) => el.setAttribute(name, value));
        if (text) el.textContent = text;
        return el;
    };
    const button = (text, tone = 'regular') => make('button', { type: 'button', class: `btn-sys btn-sys-${tone}` }, text);
    const size = css => `${(new Blob([css]).size / 1024).toFixed(1)} KB`;
    const kept = () => { try { return localStorage.getItem(KEY) || ''; } catch (e) { return ''; } };
    const offForVisit = () => { try { return sessionStorage.getItem(OFF) === '1'; } catch (e) { return false; } };

    /**
     * Fills the Custom tab's stylesheet part: a tick, the text, and the buttons.
     * @param {HTMLFieldSetElement} host
     */
    window.buildOwnCss = function (host) {
        const { get, set } = window.siteSettings;
        const tick = make('input', { type: 'checkbox', id: 'site-setting-own-css' });
        const label = make('label', { class: 'site-setting', for: tick.id });
        const words = make('span', { class: 'site-setting-text' });
        words.append(make('span', { class: 'site-setting-name' }, 'Use my own stylesheet'), make('span', { class: 'site-setting-hint' }, 'CSS that only you see, over any look and theme. Use one from somebody else only if you trust it.'));
        label.append(tick, words);

        const field = make('textarea', { class: 'editor-input site-setting-css', 'aria-label': 'Your CSS', spellcheck: 'false', autocapitalize: 'off', rows: '9', placeholder: ':root { --accent-blue: hotpink; }\n.wiki-section { border-radius: 12px; }' });
        const file = make('input', { type: 'file', accept: '.css,text/css', hidden: '', 'aria-label': 'A CSS file' });
        const [save, upload, download, dusty, remove] = [button('SAVE', 'green'), button('UPLOAD A FILE', 'blue'), button('DOWNLOAD'), button('TRY DUSTY', 'purple'), button('REMOVE', 'red')];
        dusty.setAttribute('data-tip', 'A ready-made style, in the spirit of other fighting game wikis');
        const starter = make('a', { class: 'btn-sys btn-sys-regular', href: '/style/own/starter.css', download: 'my-stylesheet.css' }, 'STARTER FILE');
        const row = make('div', { class: 'site-setting-buttons' });
        row.append(save, upload, download, remove, starter, dusty);
        const note = make('p', { class: 'site-setting-hint site-setting-note', role: 'status' });
        const wrong = make('ul', { class: 'site-setting-problems' });
        const alert = make('div', { role: 'alert' });
        alert.append(wrong);
        host.append(label, field, file, row, alert, note);

        const say = (text, problems = []) => {
            note.textContent = text;
            wrong.replaceChildren(...problems.map(p => make('li', {}, p)));
        };
        const show = () => {
            const css = kept();
            tick.checked = get('ownCss') && !!css && !offForVisit();
            tick.disabled = !css;
            [download, remove].forEach(b => { b.disabled = !css && !field.value; });
        };
        const inUse = css => {
            const { websites } = window.checkOwnCss(css);
            const from = websites.length ? ` It loads pictures from ${websites.join(', ')}: that website sees your IP address, and the Main Dashboard does not show them.` : '';
            return `${get('ownCssName') || 'Your stylesheet'}, ${size(css)}.${from}`;
        };
        // Kept only when nothing is wrong with it: the one before stays in use until then.
        function use(css, name) {
            const { problems } = window.checkOwnCss(css);
            if (problems.length) return say('Not saved. The text stays here for you to fix.', problems);
            try {
                localStorage.setItem(KEY, css);
                sessionStorage.removeItem(OFF);
            } catch (e) {
                return say('', ['This browser could not keep it: its storage is full or blocked.']);
            }
            set('ownCssName', name.slice(0, 60));
            set('ownCss', true);
            show();
            say(`Saved and in use: ${inUse(css)}`);
        }

        tick.addEventListener('change', () => {
            try { sessionStorage.removeItem(OFF); } catch (e) { /* it was never off */ }
            set('ownCss', tick.checked);
            say(tick.checked ? `In use: ${inUse(kept())}` : 'Off. It is still kept here.');
        });
        field.addEventListener('input', () => { say('Not saved yet.'); show(); });
        save.addEventListener('click', () => use(field.value, get('ownCssName')));
        upload.addEventListener('click', () => file.click());
        file.addEventListener('change', async () => {
            const [picked] = file.files;
            file.value = '';
            if (!picked) return;
            // Read no more than a sheet may hold: anything longer is refused by its size.
            if (picked.size > MAX_BYTES * 10) return say('', [`${picked.name} is ${Math.ceil(picked.size / 1024)} KB, and ${MAX_BYTES / 1024} KB is the most.`]);
            field.value = await picked.text();
            use(field.value, picked.name);
        });
        download.addEventListener('click', () => {
            const url = URL.createObjectURL(new Blob([field.value], { type: 'text/css' }));
            make('a', { href: url, download: get('ownCssName') || 'my-stylesheet.css' }).click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
        });
        dusty.addEventListener('click', async () => {
            let css = '';
            try {
                const file = await fetch('/style/own/dusty.css', { cache: 'no-cache' });
                if (!file.ok) throw new Error(`answered ${file.status}`);
                css = (await file.text()).replace(/\r\n/g, '\n');
            } catch (e) {
                console.error('[Settings] Could not load Dusty:', e);
                return say('', ['Dusty could not load. Check your connection and try again.']);
            }
            const taken = field.value.trim() && field.value !== css;
            if (taken && !(await window.siteConfirm('Dusty takes the place of the stylesheet you have here. Download yours first if you want to keep it.', { title: 'REPLACE IT?', confirmText: 'USE DUSTY' }))) return;
            field.value = css;
            use(css, 'dusty.css');
        });
        remove.addEventListener('click', async () => {
            if (!(await window.siteConfirm('Your stylesheet goes from this device. Download it first if you want to keep it.', { title: 'REMOVE IT?', confirmText: 'REMOVE' }))) return;
            try { localStorage.removeItem(KEY); } catch (e) { /* nothing was kept */ }
            set('ownCss', false);
            set('ownCssName', '');
            field.value = '';
            show();
            say('Removed.');
        });

        field.value = kept();
        show();
        if (field.value) say(offForVisit() ? 'Off for this visit, because the address had ?safe=1 in it. Tick the box to use it again.' : get('ownCss') ? `In use: ${inUse(field.value)}` : 'Off. It is still kept here.');
    };
})();
