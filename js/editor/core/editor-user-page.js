/**
 * Someone's own User page in the editor, edit.html?type=user&page=user:<account id>: a
 * system page of one tab, which the new editor opens with no tab strip, saved live at
 * once by SAVE in place of Submit, never through the review queue. Loaded by the
 * editor's boot (editor-core.js) for that address alone.
 * @since v1.5
 * @touches save_my_user_page, window.editorUserPage (read by editor-core.js,
 *   editor-drafts.js, editor-media.js and notebook-nav.js), the Submit button,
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
        return true;
    };

    /** SAVE: the whole page to the database, which keeps the version it replaces. */
    window.wireUserPageSave = function (button) {
        const rest = () => {
            button.textContent = 'SAVE';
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
            button.textContent = 'SAVING...';
            const { data: savedAt, error } = await window.supabaseClient.rpc('save_my_user_page', { p_desc: page });
            button.disabled = false;
            if (error) {
                console.error('[Editor] The User page was not saved:', error);
                rest();
                window.editorAlert(error.message || 'Could not save your User page.');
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
            button.textContent = 'SAVED!';
            button.style.backgroundColor = 'var(--green)';
            button.style.color = 'var(--black)';
            setTimeout(rest, 3000);
        });
    };
})();
