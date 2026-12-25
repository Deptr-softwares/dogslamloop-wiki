/**
 * History (history.html): the approved-revision ledger for one page
 * (?page=<page_id>), newest first, one revision per page load (?rev=<id>), or the page
 * as it was for a game version (?version=<version>). A revision approved since
 * approvals were timestamped shows the whole page as it was right after it, what it
 * changed above it, and UNDO THIS EDIT to whoever can submit to the page; an older one
 * shows what it changed, and says so.
 * @since v0.4, changed v1.4
 * @touches approved_revisions, get_page_after_revision, get_page_before_revision,
 *   list_game_versions, get_page_as_of, page_permissions and user_roles, and the live
 *   page's own code: applyDeltaToData, revisionPlace, buildPageSkeleton,
 *   bootCharacterContent, fetchCloudCharacterData (answered with the historical
 *   content), applyCharacterTheme; changeListWriter and drawDeltaChanges
 *   (change_list.js, loaded with an edit's change list)
 * @watch it owns no renderer: a revision is rebuilt into the shape the live
 *   renderers expect and drawn by them, so History cannot drift from the live page.
 *   Revision fields are contributor text, escaped.
 * @see docs/page-data.md
 */

window.historyRevisions = [];
window.currentHistoryIndex = 0;

// What draws an edit's change list, loaded with the first one.
const CHANGE_LIST_FILES = ['js/utility/diff-markers.js', 'js/utility/change_list.js', 'style/change-list.css'];
const REVISION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The page's display name, for the route the live renderers read (see
// drawCharacterPage).
let historyPageName = null;

// "../../medias/..." becomes "medias/...", since History sits at the root.
const cleanPaths = (obj) => {
    if (typeof obj === 'string') return obj.replace(/\.\.\/\.\.\//g, '');
    if (Array.isArray(obj)) return obj.map(cleanPaths);
    if (typeof obj === 'object' && obj !== null) {
        const newObj = {};
        for (let key in obj) newObj[key] = cleanPaths(obj[key]);
        return newObj;
    }
    return obj;
};

document.addEventListener('DOMContentLoaded', async () => {
    if (window.initSidebarToggle) window.initSidebarToggle();
    if (window.initMobileNav) window.initMobileNav();
    if (window.buildGlobalSidebarMenu) window.buildGlobalSidebarMenu('global-sidebar-nav');
    if (window.initAuthDock) window.initAuthDock();

    const urlParams = new URLSearchParams(window.location.search);
    const pageId = urlParams.get('page');
    
    if (!pageId) {
        document.getElementById('history-meta-card').innerHTML = `<div class="empty-tab-msg">No page specified in URL.</div>`;
        return;
    }

    // The page itself, not the last thing seen: each revision looked at is a page load, so
    // a step back in the browser's history is the revision before.
    window.primePageUrlIndex().then(() => {
        document.getElementById('history-back').href = window.buildPageUrl(pageId);
    });

    let exactCharName = pageId.split('_').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
    if (window.CHARACTER_COLORS) {
        const foundKey = Object.keys(window.CHARACTER_COLORS).find(k => k.toLowerCase() === pageId.replace(/_/g, ' ').toLowerCase());
        if (foundKey) exactCharName = foundKey;
    }

    // The title is the character's name first, so the theme finds it; "HISTORY" comes
    // after.
    const titleEl = document.getElementById('history-page-title');
    titleEl.textContent = exactCharName; 
    
    if (typeof window.applyCharacterTheme === 'function') {
        window.applyCharacterTheme();
    }
    
    titleEl.textContent = `${exactCharName} HISTORY`;
    historyPageName = exactCharName;

    if (!window.supabaseClient) {
        document.getElementById('history-meta-card').innerHTML = `<div class="empty-tab-msg">Database disconnected. Cannot fetch ledger.</div>`;
        return;
    }

    // Asked beside the ledger, so the choice costs no wait of its own.
    const versionsRead = Promise.resolve(window.supabaseClient.rpc('list_game_versions')).catch(error => ({ data: null, error }));

    const { data: revs, error } = await window.supabaseClient
        .from('approved_revisions')
        .select('*')
        .eq('page_id', pageId)
        .order('created_at', { ascending: false });

    // A refused read is not an empty history: it is shown as an error.
    if (error) {
        document.getElementById('history-meta-card').innerHTML = `<div class="empty-tab-msg">Failed to load this page's history: ${window.escapeHtml(error.message)}</div>`;
        return;
    }

    if (!revs || revs.length === 0) {
        document.getElementById('history-meta-card').innerHTML = `<div class="empty-tab-msg" style="border: 1px dashed var(--grey-33); padding: 3rem;">No history recorded for this page yet.</div>`;
        return;
    }

    window.historyRevisions = revs;

    const version = urlParams.get('version');
    const versions = versionsRead.then(answer => versionsSince(answer, revs));
    versions.then(list => drawVersionPick(pageId, list, version));
    if (version) {
        renderGameVersion(pageId, await versions, version);
        return;
    }

    // One revision per page load, picked by ?rev=<id>: the live renderers draw into
    // fixed ids and keep caches, so a second revision would draw over the first.
    const wanted = urlParams.get('rev');
    const found = wanted ? revs.findIndex(r => r.id === wanted) : 0;
    window.currentHistoryIndex = found >= 0 ? found : 0;
    window.renderRevision(window.currentHistoryIndex);
});

window.renderRevision = async function(index) {
    const rev = window.historyRevisions[index];
    const total = window.historyRevisions.length;
    const dateStr = new Date(rev.created_at).toLocaleString();
    const qa = rev.qa_metadata || {};
    const reviewer = qa.reviewed_by || 'Legacy System';

    // A system page's tab names come from its data: filled in again once that is known.
    const place = window.revisionPlace(rev);

    const metaCard = document.getElementById('history-meta-card');
    metaCard.innerHTML = `
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 1rem; background: var(--bg-main); padding: 0.5rem 1rem; border: 1px solid var(--border-color); border-radius: 4px;">
            ${historyStep(index - 1, '◀ NEWER')}
            <span style="font-family: var(--text-mono); font-size: 0.85rem; color: var(--text-white);">Version ${total - index} of ${total}</span>
            ${historyStep(index + 1, 'OLDER ▶')}
        </div>
        
        <div class="wiki-section" style="border-left: 4px solid var(--accent-blue); padding: 1.5rem; background: var(--bg-secondary); border-radius: 4px; box-shadow: 4px 4px 0px var(--manga-shadow);">
            <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 1rem; padding-bottom: 1rem; border-bottom: 1px dashed var(--border-color); flex-wrap: wrap; gap: 1rem;">
                <div>
                    <h3 style="margin: 0; color: var(--text-white); font-family: var(--font-label), sans-serif; font-size: 1.2rem;">Changed: <span class="history-place">${window.escapeHtml(place)}</span></h3>
                    <div style="font-size: 0.75rem; color: var(--accent-text); font-family: var(--text-mono); margin-top: 0.25rem;">${dateStr}</div>
                    <div class="history-revision-id" style="font-size: 0.7rem; color: var(--text-muted); font-family: var(--text-mono); margin-top: 0.25rem;">Revision #${window.escapeHtml(rev.id.substring(0,8).toUpperCase())}</div>
                </div>
                <div class="history-people" style="text-align: right; font-size: 0.75rem; font-family: var(--text-mono); color: var(--text-muted);">
                    <div style="margin-bottom: 0.25rem;">Author: <strong style="color: var(--text-white); font-size: 0.85rem;">${window.escapeHtml(rev.author_name)}</strong></div>
                    <div>Approved By: <strong style="color: var(--green-text); font-size: 0.85rem;">${window.escapeHtml(reviewer)}</strong></div>
                </div>
            </div>

            <div style="font-size: 0.85rem; color: var(--grey-d1); line-height: 1.6; font-family: var(--text-mono);">
                <strong style="color: var(--text-white); text-transform: uppercase;">Public Changelog:</strong><br>
                ${window.escapeHtml(qa.changelog || 'No notes provided.').replace(/\n/g, '<br>')}
            </div>
        </div>
    `;

    // The page's kind from the page list, not the revision's page_type (the
    // submitter's word): it picks the renderer below.
    window.currentEditorPageType = (await window.registeredPageType(rev.page_id)) || 'character';
    window.activePreviewCharId = rev.page_id;
    markUndo(rev, metaCard);
    if (rev.approved_at) offerUndo(rev, metaCard);

    const mainArea = document.getElementById('history-content-area');
    mainArea.innerHTML = `<p class="loading-msg loading-msg-busy">Loading this version...</p>`;
    const changesRead = changesBefore(rev);

    if (window.currentEditorPageType === 'tierlist') {
        let tierDesc = rev.desc_data || {};
        if (rev.is_delta) tierDesc = window.applyDeltaToData({}, {}, rev.target_scope, rev.target_key, rev.delta_payload).newDesc;
        await drawChanges(rev, await changesRead, mainArea);
        await drawTierListVersion(tierDesc, mainArea);
        return;
    }

    // The whole page as it was right after this revision, from the snapshots the
    // database keeps of every live change. One approved before approvals were
    // timestamped has only its delta, and the page says so. A full overwrite is a whole
    // page already.
    const [whole, before] = await Promise.all([wholePageAfter(rev), changesRead]);
    await drawChanges(rev, before, mainArea);
    const partial = !whole && rev.is_delta;

    let renderDesc;
    let renderFrame;
    if (whole) {
        renderDesc = whole.desc_data || {};
        renderFrame = whole.frame_data || {};
    } else if (rev.is_delta) {
        const res = window.applyDeltaToData({}, {}, rev.target_scope, rev.target_key, rev.delta_payload);
        renderDesc = res.newDesc;
        renderFrame = res.newFrame;
    } else {
        renderDesc = rev.desc_data || {};
        renderFrame = rev.frame_data || {};
    }
    if (window.currentEditorPageType === 'system') metaCard.querySelector('.history-place').textContent = window.revisionPlace(rev, renderDesc);
    await drawPageVersion(rev.page_id, renderDesc, renderFrame, partial);
};

// A tier list as one version had it. tierlist.js reads its data from
// currentEditorDescData, as it always has here.
async function drawTierListVersion(tierDesc, mainArea) {
    window.currentEditorDescData = cleanPaths(tierDesc);

    // loadTierList finds its containers by fixed ids, so they are built straight into
    // History's own container.
    mainArea.innerHTML = `
        <nav id="tier-tabs-container" class="character-nav" style="display: flex; flex-wrap: wrap; gap: 0.5rem; margin-bottom: 1.5rem; padding-bottom: 1.5rem; border-bottom: 2px solid var(--accent-blue); align-items: center;">
            <p class="loading-msg loading-msg-busy" style="margin:0;">Loading tabs...</p>
        </nav>
        <div class="tier-list-container" id="tier-list-ui">
            <p class="loading-msg loading-msg-busy">Loading tier list data...</p>
        </div>
        <h2 class="section-title mb-4" style="text-transform: uppercase; margin-top: 2rem;">Reasoning & Changelogs</h2>
        <div id="changelog-container" style="display: flex; flex-direction: column; gap: 1rem;"></div>
    `;

    if (typeof window.loadTierList === 'function') {
        await window.loadTierList();
    } else {
        mainArea.innerHTML = '<div class="empty-tab-msg">Tier list renderer failed to load.</div>';
    }
}

// One version of a page, drawn by the live page's own code. `partial`: an old revision's
// delta alone, which leaves out what it did not touch.
async function drawPageVersion(pageId, renderDesc, renderFrame, partial) {
    const mainArea = document.getElementById('history-content-area');
    servePageAs(pageId, cleanPaths(renderDesc), cleanPaths(renderFrame));

    mainArea.innerHTML = '';
    if (partial) mainArea.appendChild(partialNote());
    await drawVersionMarks(renderDesc, mainArea);

    if (window.currentEditorPageType === 'system') {
        const tabs = renderDesc.tabs || [];
        if (tabs.length === 0) {
            mainArea.innerHTML = '<div class="empty-tab-msg">No readable content found in this payload.</div>';
            return;
        }

        // Read by format_tags.js for the page's own colour words.
        window.PAGE_ROUTE = { pageId, pageType: 'system', title: historyPageName };

        // page_render.js builds a system page's tabs itself.
        if (typeof window.loadPageDescriptions === 'function') {
            await window.loadPageDescriptions(pageId, 'system');

            // Its tab strip moves into History's container.
            const sysNav = document.getElementById('system-dynamic-nav');
            if (sysNav) {
                sysNav.style.marginTop = '0'; // Remove top margin to sit flush under the history card
                mainArea.appendChild(sysNav);
            }

            // And its tab panels.
            document.querySelectorAll('main.main-content-area > .tab-content').forEach(tab => {
                if (tab.parentElement !== mainArea) {
                    mainArea.appendChild(tab);
                }
            });
        }
    } else {
        await drawCharacterPage(pageId, mainArea);
    }

    if (partial) {
        await quiet(mainArea);
        leaveOutWhatItDidNotTouch(mainArea);
        pruneAgainAfterEachStateSwitch(mainArea);
    }

    setTimeout(() => { if (typeof window.refreshTOC === 'function') window.refreshTOC(); }, 300);
}

// The page right before an edit, read with what draws its change list. Null for an edit
// with no approval time, or one sent as a whole page.
function changesBefore(rev) {
    if (!rev.approved_at || !rev.is_delta || !window.supabaseClient) return Promise.resolve(null);
    const page = Promise.resolve(window.supabaseClient.rpc('get_page_before_revision', { target_revision_id: rev.id }));
    return Promise.all([page, ...CHANGE_LIST_FILES.map(window.loadSiteFile)])
        .then(([{ data, error }]) => (error ? { error } : data && { page: data }), error => ({ error }));
}

// What the edit changed, part by part, above the page: the Overseer's own list, laid
// against the page right before it.
async function drawChanges(rev, before, mainArea) {
    if (!before) return;
    const section = document.createElement('section');
    section.id = 'history-changes';
    mainArea.before(section);
    try {
        if (before.error) throw before.error;
        section.innerHTML = '<h2 class="section-title diff-view-title">CHANGE LIST</h2>';
        const out = window.changeListWriter(section);
        window.drawDeltaChanges(out, rev, { desc: before.page.desc_data || {}, frame: before.page.frame_data || {} }, window.currentEditorPageType);
        out.finish();
    } catch (e) {
        console.error('[History] Could not draw what this edit changed:', e);
        section.replaceChildren(historyNote('history-changes-error', `(${e.message || e})\nCould not load what this edit changed.`));
    }
}

// The versions a reader can pick, oldest first: each still current when the page's first
// edit here was made, and every one after. None when the lookup fails, which leaves the
// choice out and says so in the console.
function versionsSince({ data, error }, revs) {
    if (error || !Array.isArray(data)) {
        if (error) console.warn('[History] Could not read the game versions, so there is no Game version choice.', error.message);
        return [];
    }
    const first = Math.min(...revs.map(r => Date.parse(r.created_at)));
    return data.filter((v, i) => i === data.length - 1 || Date.parse(data[i + 1].released_at) > first);
}

// The Game version choice, newest first, over the card. Picking one is a page load, as a
// revision is.
function drawVersionPick(pageId, versions, current) {
    if (!versions.length) return;
    const pick = document.createElement('div');
    pick.className = 'history-version-pick';
    pick.style.cssText = 'display: flex; align-items: center; gap: 0.75rem; margin-bottom: 1rem; font-family: var(--text-mono); font-size: 0.85rem;';
    const label = document.createElement('label');
    label.htmlFor = 'history-version';
    label.textContent = 'Game version';
    const select = document.createElement('select');
    select.id = 'history-version';
    select.className = 'filter-select editor-select';
    select.append(new Option('Every edit', ''), ...[...versions].reverse().map(v => new Option(v.version, v.version)));
    select.value = versions.some(v => v.version === current) ? current : '';
    select.addEventListener('change', () => {
        const next = new URLSearchParams({ page: pageId });
        if (select.value) next.set('version', select.value);
        window.location.href = `history.html?${next}`;
    });
    pick.append(label, select);
    document.getElementById('history-meta-card').before(pick);
    if (typeof window.initializeMangaSelects === 'function') window.initializeMangaSelects();
}

// The page as it was for a game version: what was live the day the next one came out, or
// the live page for the newest.
async function renderGameVersion(pageId, versions, wanted) {
    const metaCard = document.getElementById('history-meta-card');
    const mainArea = document.getElementById('history-content-area');
    const at = versions.findIndex(v => v.version === wanted);
    const next = versions[at + 1];
    const day = (iso) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

    const card = document.createElement('div');
    card.className = 'wiki-section';
    card.style.cssText = 'border-left: 4px solid var(--accent-blue); padding: 1.5rem; background: var(--bg-secondary); border-radius: 4px; box-shadow: 4px 4px 0px var(--manga-shadow);';
    const title = document.createElement('h3');
    title.style.cssText = 'margin: 0; color: var(--text-white); font-family: var(--font-label), sans-serif; font-size: 1.2rem;';
    card.appendChild(title);
    metaCard.replaceChildren(card);
    mainArea.replaceChildren();
    if (at < 0) {
        title.textContent = `There is no game version named ${wanted}.`;
        return;
    }
    title.textContent = next ? `As it was for ${wanted}` : `As it is now, for ${wanted}`;
    if (next) {
        const until = document.createElement('div');
        until.style.cssText = 'font-size: 0.75rem; color: var(--accent-text); font-family: var(--text-mono); margin-top: 0.25rem;';
        until.textContent = `Until ${day(next.released_at)}, when ${next.version} came out`;
        card.appendChild(until);
    }

    window.currentEditorPageType = (await window.registeredPageType(pageId)) || 'character';
    window.activePreviewCharId = pageId;
    mainArea.innerHTML = `<p class="loading-msg loading-msg-busy">Loading this version...</p>`;
    let page;
    if (next) {
        const { data, error } = await window.supabaseClient.rpc('get_page_as_of', { p_page_id: pageId, p_at: next.released_at });
        if (error || !data) {
            mainArea.replaceChildren(historyNote('history-version-error', error ? `(${error.message})\nCould not load this version.` : 'This page has no version from then.'));
            return;
        }
        page = { desc: data.desc_data || {}, frame: data.frame_data || {} };
    } else {
        const live = await window.fetchCloudCharacterData(pageId);
        page = { desc: (live && live.desc_data) || {}, frame: (live && live.frame_data) || {} };
    }
    if (window.currentEditorPageType === 'tierlist') await drawTierListVersion(page.desc, mainArea);
    else await drawPageVersion(pageId, page.desc, page.frame, false);
}

// An undo says which edit it undoes, linked when that edit is in this ledger. Only an
// edit's id is shown: the mark is the submitter's.
function markUndo(rev, metaCard) {
    const undoOf = (rev.qa_metadata || {}).undo_of;
    if (typeof undoOf !== 'string' || !REVISION_ID.test(undoOf)) return;
    const line = document.createElement('div');
    line.className = 'history-undo-of';
    line.style.cssText = 'font-size: 0.7rem; color: var(--text-muted); font-family: var(--text-mono); margin-top: 0.25rem;';
    const name = `Revision #${undoOf.slice(0, 8).toUpperCase()}`;
    if (window.historyRevisions.some(r => r.id === undoOf)) {
        const link = document.createElement('a');
        link.href = `history.html?page=${encodeURIComponent(rev.page_id)}&rev=${encodeURIComponent(undoOf)}`;
        link.textContent = name;
        line.append('Undo of ', link);
    } else {
        line.append(`Undo of ${name}`);
    }
    metaCard.querySelector('.history-revision-id').after(line);
}

// UNDO THIS EDIT, once it is known the reader can submit here. The editor puts the
// edit's parts back (?undo=) on the tab its first part is on.
async function offerUndo(rev, metaCard) {
    try {
        if (!(await canSubmitHere(rev.page_id))) return;
    } catch (e) {
        console.warn('[History] Could not tell whether this account can submit here, so UNDO THIS EDIT is left out.', e);
        return;
    }
    const pageType = window.currentEditorPageType;
    const params = new URLSearchParams({ page: rev.page_id, type: pageType });
    const first = window.submissionEdits(rev)[0];
    const place = first && window.unwrapModeDelta(first.scope, first.key);
    const tab = pageType === 'character' && place ? window.scopeTab(place.scope, place.key) : null;
    if (tab) params.set('tab', tab);
    params.set('undo', rev.id);
    const button = document.createElement('a');
    button.id = 'history-undo';
    button.className = 'btn-sys btn-sys-regular';
    button.style.cssText = 'display: inline-block; margin-top: 0.75rem;';
    button.href = `edit.html?${params}`;
    button.textContent = 'UNDO THIS EDIT';
    metaCard.querySelector('.history-people').appendChild(button);
}

// The editor's rule for who may submit to a page: signed in, not banned, the page not
// locked, and the role the page asks for. The database decides at Submit.
async function canSubmitHere(pageId) {
    const { data: { session } } = await window.supabaseClient.auth.getSession();
    if (!session) return false;
    const nav = await window.fetchNavigationData();
    const entry = nav && Object.values(nav).flat().find(e => e.cms_config && e.cms_config.pageId === pageId);
    if (entry && entry.cms_config.editRole === 'locked') return false;
    const [permission, role] = await Promise.all([
        window.supabaseClient.from('page_permissions').select('required_role').eq('page_id', pageId).maybeSingle(),
        window.supabaseClient.from('user_roles').select('role').eq('user_id', session.user.id).maybeSingle(),
    ]);
    const failed = permission.error || role.error;
    if (failed) throw new Error(failed.message);
    const roleName = role.data ? role.data.role : null;
    if (roleName === 'viewer') return false;
    const required = window.pageRequiredRole(permission.data);
    return !required || window.roleMeets(roleName, required);
}

// The link to another revision of this page, or a disabled button at either
// end. A link rather than an in-place redraw: see the boot above.
function historyStep(index, label) {
    const target = window.historyRevisions[index];
    if (!target) return `<button class="btn-sys btn-sys-regular" disabled>${label}</button>`;
    const pageId = new URLSearchParams(window.location.search).get('page');
    const href = `history.html?page=${encodeURIComponent(pageId)}&rev=${encodeURIComponent(target.id)}`;
    return `<a class="btn-sys btn-sys-regular" href="${window.escapeHtml(href)}">${label}</a>`;
}

// NULL means a revision from before approvals were timestamped; a database without
// the function gives the same answer.
async function wholePageAfter(rev) {
    if (!rev.approved_at || !window.supabaseClient) return null;
    const { data, error } = await window.supabaseClient.rpc('get_page_after_revision', { target_revision_id: rev.id });
    if (error) {
        console.warn('[History] Could not load the whole page for this revision; showing what it changed instead.', error.message);
        return null;
    }
    return data || null;
}

// Every renderer reads a page through fetchCloudCharacterData, so answering it for
// this page with the historical content draws a past version with the live page's
// own code. The rest of the row (optional tabs) is today's: page_history keeps
// content only.
function servePageAs(pageId, desc, frame) {
    const fetchLive = window.fetchCloudCharacterData;
    window.fetchCloudCharacterData = async function(id) {
        const live = await fetchLive(id);
        if (id !== pageId) return live;
        window.rememberPageConfig(pageId, desc);
        // A delta that edits a state carries its content in modeData but not
        // frame_data.modes, the list of states, so the state bar would never show and the
        // edit would be invisible: a version missing it borrows today's. A whole snapshot
        // has its own.
        const liveModes = live && live.frame_data && live.frame_data.modes;
        const withModes = !frame.modes && frame.modeData && liveModes ? { ...frame, modes: liveModes } : frame;
        return { ...(live || { page_id: pageId }), desc_data: desc, frame_data: withModes };
    };
    window.cachedMasterFrameData = {};
}

// The banners and badges that version had. The owner's banners are ticks on the page today,
// which no version keeps, so they are left out.
async function drawVersionMarks(desc, mainArea) {
    if (!desc.pageBanners && !desc.pageBadges) return;
    await window.loadSiteFile('js/pages/core/page_banners.js');
    const banners = document.createElement('div');
    banners.id = 'character-alerts-container';
    banners.className = 'character-alerts-container';
    mainArea.appendChild(banners);
    window.drawPageMarks(desc);
    if (!banners.children.length) banners.remove();
    const badges = window.pageBadgesEl(desc.pageBadges);
    if (badges) mainArea.appendChild(badges);
}

// The live page's own markup (js/pages/core/page_router.js) and boot steps
// (bootCharacterContent, js/pages/core/page_boot.js). Left out: what belongs to the page
// today rather than to that version (the discussion and its button, the way home), the
// title, which history.html's header already says, and the banners' place, since
// drawVersionMarks has drawn those.
async function drawCharacterPage(pageId, mainArea) {
    // window.PAGE_ROUTE as the live page has it: switchCharacterMode returns
    // without one, and format_tags.js reads it for the page's colour
    // words and to leave the character's own name unlinked. Set after load,
    // so page_router.js and page_boot.js, which act on it at load, never see it.
    const route = { pageId, pageType: 'character', title: historyPageName };
    window.PAGE_ROUTE = route;
    const skeleton = document.createElement('template');
    skeleton.innerHTML = window.buildPageSkeleton(route, './');
    const main = skeleton.content.querySelector('main');
    main.querySelectorAll('.back-home-wrapper, #discussion-section, #btn-jump-discussion, #character-alerts-container, .character-title')
        .forEach(node => node.remove());
    mainArea.append(...main.childNodes);
    await window.bootCharacterContent(route);
}

const PARTIAL_NOTE = 'This is an old edit with a different data structure, so the site can only show what was changed within it instead of a full page.';

function partialNote() {
    return historyNote('history-partial-note', PARTIAL_NOTE);
}

// A line History says about what it shows, each line of `text` on its own.
function historyNote(className, text) {
    const note = document.createElement('p');
    note.className = className;
    note.style.cssText = 'color: var(--text-muted); font-family: var(--text-mono); font-size: 0.85rem; border: 1px dashed var(--border-color); padding: 0.75rem 1rem; margin-bottom: 1.5rem;';
    text.split('\n').forEach((line, i) => { if (i) note.append(document.createElement('br')); note.append(line); });
    return note;
}

// An old revision is drawn from its delta alone, so every section it did not
// touch renders as "not written yet". That is false: it was written, this
// edit just did not change it. So those are left out, then any section left
// with only its heading, then any tab left with nothing in it.
function leaveOutWhatItDidNotTouch(area) {
    area.querySelectorAll('.empty-tab-msg, .wiki-section-empty').forEach(node => node.remove());

    // Empty means nothing but the renderer's own titles for the section or
    // card. A Heading Block (.wiki-block-heading) is content: a Starter Guide
    // topic or an extra can be one heading and nothing else.
    const isEmpty = (el) => {
        if (el.querySelector('img, video, iframe, table, canvas')) return false;
        const copy = el.cloneNode(true);
        copy.querySelectorAll('.strategy-title, .section-title, .card-header-title').forEach(h => h.remove());
        return copy.textContent.trim() === '';
    };
    area.querySelectorAll('.wiki-section').forEach(section => { if (isEmpty(section)) section.remove(); });

    // Marked, so a state switch can bring back these and only these: a tab
    // hidden for its own reasons (a character without Techs) stays hidden.
    const buttons = [...area.querySelectorAll('.character-nav button[id^="nav-"]')];
    buttons.forEach(btn => {
        const panel = document.getElementById(`tab-${btn.id.slice(4)}`);
        if (panel && isEmpty(panel) && !btn.classList.contains('hidden')) {
            btn.classList.add('hidden');
            btn.dataset.historyPruned = 'true';
            panel.classList.add('hidden');
        }
    });

    // If the tab on show was one of them, show the first one left.
    const left = buttons.filter(btn => !btn.classList.contains('hidden'));
    if (left.length && !left.some(btn => btn.classList.contains('active'))) left[0].click();
}

// A state switch redraws every tab for that state, so the placeholders come
// back and a tab pruned for one state may hold the edit in the next (a
// revision that changed only an Ultimate). The pruned tabs return before the
// switch, and the pruning runs again once the redraw has gone quiet.
function pruneAgainAfterEachStateSwitch(area) {
    const switchMode = window.switchCharacterMode;
    if (typeof switchMode !== 'function') return;
    window.switchCharacterMode = async function(modeId) {
        area.querySelectorAll('[data-history-pruned]').forEach(btn => {
            btn.classList.remove('hidden');
            delete btn.dataset.historyPruned;
        });
        await switchMode(modeId);
        await quiet(area);
        leaveOutWhatItDidNotTouch(area);
    };
}

// Resolves once nothing inside el has changed for a moment. The renderers
// write in several passes (descriptions add move strategies 300ms late), so
// "the boot promise resolved" is not "the page is drawn".
function quiet(el, ms = 250) {
    return new Promise(resolve => {
        let timer;
        const done = () => { observer.disconnect(); resolve(); };
        const observer = new MutationObserver(() => { clearTimeout(timer); timer = setTimeout(done, ms); });
        observer.observe(el, { childList: true, subtree: true, characterData: true });
        timer = setTimeout(done, ms);
    });
}
