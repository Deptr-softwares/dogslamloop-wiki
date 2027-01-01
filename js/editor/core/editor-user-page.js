/**
 * Someone's own User page in the editor, edit.html?type=user&page=user:<account id>: a
 * system page of one tab, which the new editor opens with no tab strip, saved live at
 * once by PUBLISH in place of Submit, never through the review queue. Without the upload
 * permission, its pictures go into one's own folder of discussion-media. Loaded by the
 * editor's boot (editor-core.js) for that address alone.
 * @since v1.5
 * @touches save_my_user_page, window.userPagePerson (a Profile Block's person,
 *   page_render.js), window.editorUserPage (read by editor-core.js,
 *   editor-drafts.js, editor-media.js and notebook-nav.js), window.userPageMedia (the
 *   Media Library's own folder, editor-media.js), one's own folder of discussion-media
 *   and own_pictures.js, the Submit button,
 *   window.editorMasterDescData, originalCloudDescData and editorBasedOn, the page's
 *   draft in this browser (wiki_draft_<page>), triggerManualSync, editorSound
 * @watch the database decides whose page it is and what it may hold: this only says so
 *   before anything is written, and shows the database's own words when it refuses
 * @see docs/notebook-editor.md
 */
(function () {
    'use strict';

    // Its one tab, as a new page has it, and as one taken down by staff opens again.
    window.userPageStart = () => ({
        tabs: [{ tabId: 'user-page', tabLabel: 'User page', sections: [{ sectionTitle: '', layout: 'full', blocks: [] }] }],
    });

    /**
     * Whether the address is the signed-in person's own User page. Sets
     * window.editorUserPage when it is, and says why not in the header when it is not.
     */
    window.openUserPage = function (pageIdRaw, titleEl, subTitleEl) {
        const userId = window.currentGlobalUserId;
        const refuse = (words) => {
            titleEl.textContent = words;
            subTitleEl.textContent = '';
            const button = document.getElementById('submit-payload-btn');
            if (button) button.disabled = true;
            return false;
        };
        if (!userId) {
            if (typeof window.openAuthModal === 'function') window.openAuthModal();
            return refuse('Sign in to edit your User page.');
        }
        if (String(pageIdRaw).toLowerCase() !== `user:${userId}`) return refuse('This is not your User page.');
        window.editorUserPage = { userId };
        // Whose standing a Profile Block in the preview draws (page_render.js).
        window.userPagePerson = userId;
        return true;
    };

    const OWN_BUCKET = 'discussion-media';

    /**
     * The Media Library's own folder on a User page, without the upload permission
     * (editor-media.js): its words, one's own pictures as rows of the library, newest
     * first, and an upload into the folder, shrunk as a post's picture is, returning
     * { name, url } or { error } as uploadWikiMedia does.
     * @touches shrinkOwnPicture and newPictureName (own_pictures.js, loaded here), the
     *   "Discussion Upload Few A Day" policy, which refuses past 8 a day and for a Viewer
     */
    window.userPageMedia = {
        words: 'Your account doesn\'t have upload permission, so you can only upload 8 pictures per day and they would need to be approved by reviewers before anyone can view them.',

        async list() {
            const { data: { session } } = await window.supabaseClient.auth.getSession();
            if (!session) return [];
            const { data, error } = await window.supabaseClient.storage.from(OWN_BUCKET)
                .list(session.user.id, { limit: 100, sortBy: { column: 'created_at', order: 'desc' } });
            if (error) {
                console.warn('[Media] Could not list your own pictures:', error.message);
                return [];
            }
            return (data || []).filter(f => f.name && !f.name.startsWith('.'))
                .map(f => ({ ...f, name: `${session.user.id}/${f.name}`, bucket: OWN_BUCKET }));
        },

        async upload(file, onStatus = () => {}) {
            if (!/^image\//.test(file.type || '')) return { error: 'You have your own folder for pictures, this and that.' };
            const { data: { session } } = await window.supabaseClient.auth.getSession();
            if (!session) return { error: 'Sign in to upload.' };
            onStatus('Shrinking...');
            let picture;
            try {
                await window.loadSiteFile('js/utility/own_pictures.js');
                picture = await window.shrinkOwnPicture(file);
            } catch (err) {
                return { error: err.message || String(err) };
            }
            URL.revokeObjectURL(picture.previewUrl);
            const name = `${session.user.id}/${window.newPictureName()}.${picture.ext}`;
            onStatus('Uploading to Cloud...');
            const { error } = await window.supabaseClient.storage.from(OWN_BUCKET)
                .upload(name, picture.blob, { contentType: picture.blob.type, cacheControl: '31536000' });
            if (error && /row-level security|unauthori[sz]ed|\b403\b/i.test(`${error.message} ${error.statusCode || ''}`)) {
                return { error: 'That is all the pictures you can upload today.' };
            }
            if (error) return { error: 'Upload failed: ' + error.message };
            return { name, url: window.supabaseClient.storage.from(OWN_BUCKET).getPublicUrl(name).data.publicUrl };
        },
    };

    /** PUBLISH: the whole page to the database, which keeps the version it replaces. */
    window.wireUserPageSave = function (button) {
        const rest = () => {
            button.textContent = 'PUBLISH';
            button.style.backgroundColor = '';
            button.style.color = '';
        };
        rest();
        button.addEventListener('click', async () => {
            if (!window.supabaseClient) { window.editorAlert('Database connection is offline!'); return; }
            const { data: { session } } = await window.supabaseClient.auth.getSession();
            if (!session) { window.openAuthModal(); return; }
            if (typeof window.triggerManualSync === 'function') await window.triggerManualSync();

            const page = window.editorMasterDescData || window.currentEditorDescData;
            button.disabled = true;
            button.textContent = 'PUBLISHING...';
            const { data: savedAt, error } = await window.supabaseClient.rpc('save_my_user_page', { p_desc: page });
            button.disabled = false;
            if (error) {
                console.error('[Editor] The User page was not saved:', error);
                rest();
                window.editorAlert(error.message || 'Could not publish your User page.');
                return;
            }

            // What is live now is what every later change is measured against (VIEW DIFF reads
            // the master first).
            window.originalCloudDescData = JSON.parse(JSON.stringify(page));
            window.originalCloudMasterDesc = window.originalCloudDescData;
            window.editorBasedOn = savedAt;
            try {
                window.localStorage.removeItem(`wiki_draft_${window.currentEditorCharId}`);
            } catch (e) {
                // Blocked storage keeps no draft to remove.
            }
            window.editorSound?.('sent');
            button.textContent = 'PUBLISHED!';
            button.style.backgroundColor = 'var(--green)';
            button.style.color = 'var(--black)';
            setTimeout(rest, 3000);
        });
    };
})();
