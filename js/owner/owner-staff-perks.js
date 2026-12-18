/**
 * Staff Perks: switches for staff, each a column of the one site_settings row.
 * Switches rather than constants, so each can be turned off without a migration.
 * @since v0.12, changed v1.4
 * @touches site_settings (staff_bypass_submission_cooldown, reviewer_self_vote,
 *   reviewer_self_merge), contentNotDeployedMessage (owner.js)
 * @watch the cooldown is enforced by the database: check_revision_rate_limit()
 *   reads its column on every submission, and the editor reads it only to choose
 *   its message. The two Reviewer perks are read by the Overseer's buttons only
 *   (admin-core.js).
 * @see docs/owner-tools.md
 */

const STAFF_PERKS = [
    {
        box: 'perk-cooldown-bypass',
        column: 'staff_bypass_submission_cooldown',
        on: 'Saved. Staff can submit without waiting; everyone else still waits 3 minutes.',
        off: 'Saved. The 3-minute cooldown now applies to everyone, staff included.',
    },
    {
        box: 'perk-reviewer-self-vote',
        column: 'reviewer_self_vote',
        on: 'Saved. Reviewers can vote on their own submissions the next time they open the Overseer.',
        off: 'Saved. Reviewers can no longer vote on their own submissions once they reopen the Overseer.',
    },
    {
        box: 'perk-reviewer-self-merge',
        column: 'reviewer_self_merge',
        on: 'Saved. Reviewers can merge their own submissions once they have the votes, the next time they open the Overseer.',
        off: 'Saved. Reviewers can no longer merge their own submissions once they reopen the Overseer.',
    },
];

async function loadStaffPerks() {
    const results = document.getElementById('staff-perks-results');
    if (!results) return;
    const perks = STAFF_PERKS.filter(p => document.getElementById(p.box));

    // Every column, so a database still without one of them loads the rest.
    const { data, error } = await window.supabaseClient
        .from('site_settings').select('*').maybeSingle();

    if (error) {
        perks.forEach(p => { document.getElementById(p.box).disabled = true; });
        results.innerHTML = contentNotDeployedMessage(error, 'Staff perk');
        return;
    }

    let missing = 0;
    perks.forEach(p => {
        const box = document.getElementById(p.box);
        // No row is off, as the trigger's own COALESCE reads it. A row without the
        // column is a database the migration has not reached yet.
        const absent = !!data && !(p.column in data);
        box.disabled = absent;
        box.checked = data?.[p.column] === true;
        if (absent) missing++;
    });
    results.innerHTML = missing
        ? '<p class="admin-error-text">Some perks are not live yet: they arrive with the next release.</p>'
        : '';
}

async function saveStaffPerk(column, enabled) {
    const perk = STAFF_PERKS.find(p => p.column === column);
    const results = document.getElementById('staff-perks-results');
    if (!perk || !results) return;
    const box = document.getElementById(perk.box);

    results.innerHTML = `<p class="loading-msg loading-msg-busy">Saving...</p>`;

    // An upsert, so a missing row is made rather than silently matching nothing.
    // Only this column, so the others keep what they hold.
    const { error } = await window.supabaseClient
        .from('site_settings')
        .upsert([{ id: true, [column]: enabled, updated_at: new Date().toISOString() }], { onConflict: 'id' });

    if (error) {
        // Back to what the database holds, so nobody believes a perk is off when it is on.
        if (box) box.checked = !enabled;
        results.innerHTML = `<p class="admin-error-text">Could not save: ${window.escapeHtml(error.message)}</p>`;
        return;
    }

    results.innerHTML = '<span class="owner-success-text"></span>';
    results.firstChild.textContent = enabled ? perk.on : perk.off;
}

document.addEventListener('DOMContentLoaded', () => {
    STAFF_PERKS.forEach(p => {
        const box = document.getElementById(p.box);
        if (box) box.addEventListener('change', () => saveStaffPerk(p.column, box.checked));
    });
});

window.loadStaffPerks = loadStaffPerks;
window.saveStaffPerk = saveStaffPerk;
