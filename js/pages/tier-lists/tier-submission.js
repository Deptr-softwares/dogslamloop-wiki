/**
 * What the tier editor and the team's tools both read in a submission to the team's
 * list: whether an entry moves its character, and a part named in words. The tier
 * editor page loads it with its tags; tier-team.js loads it on use.
 * @since v1.4
 * @touches tier_list_entry_moves() and tier_submission_clash() in the database, which
 *   say the same and must agree
 * @see docs/tier-lists.md
 */

/**
 * Whether one of a team submission's entries moves its character to another tier,
 * which is what needs a note and a changelog row. A badge changed in place is no
 * move. `from` indexes the tiers as they were, `to` the tiers afterwards, each of
 * which names the tier it was in `from` (null for a new one).
 * @watch tier_list_entry_moves() in the database says the same: the two must agree
 */
window.tierEntryMoves = function (entry, proposedTiers) {
    const from = entry.from === undefined ? null : entry.from;
    const to = entry.to === undefined ? null : entry.to;
    if (from === null) return to !== null;
    if (to === null) return true;
    const target = (proposedTiers || [])[to];
    return !target || (target.from === undefined ? null : target.from) !== from;
};

/**
 * A part of the team's list as a sentence names it, from the part a submission
 * closed or was refused over (tier_submission_clash() in the database): 'intro',
 * 'reasoning', 'tiers', 'game_version', 'art_style', or 'entry:<key>'. Null for
 * anything else.
 * @param {Function} nameOfKey a character's name from its entry key
 */
window.tierPartWords = function (part, nameOfKey) {
    const text = String(part || '');
    if (/^entry:./.test(text)) return `${nameOfKey(text.slice(6))}'s place`;
    return ({
        intro: 'the introduction',
        reasoning: 'the reasoning',
        tiers: 'the tiers',
        game_version: 'the game version',
        art_style: 'the character art',
    })[text] || null;
};
