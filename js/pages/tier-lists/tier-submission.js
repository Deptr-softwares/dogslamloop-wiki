/**
 * What the tier editor and the team's tools both read in a submission to the team's
 * list: whether an entry moves its character, the order a tier gets when the
 * submission sets none, and a part named in words. The tier editor page loads it with
 * its tags; tier-team.js loads it on use.
 * @since v1.4
 * @touches tier_list_entry_moves(), apply_tier_list_submission() and
 *   tier_submission_clash() in the database, which say the same and must agree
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
 * The keys a tier of the team's list holds once a submission that sets no order for it
 * applies: the characters of the tier it was, in their order, without the ones the
 * submission moves out and with each it re-badges in its place, then each it moves in,
 * in the entries' order. The tier editor sends an order only when its board differs.
 * @param {string[]} wasKeys the keys of the tier it was, in order ([] for a new tier)
 * @param {?number} from the index of the tier it was, or null
 * @param {Object[]} entries the submission's entries
 * @param {number} at the tier's index afterwards
 * @watch apply_tier_list_submission() in the database does the same: the two must agree
 */
window.tierDefaultOrder = function (wasKeys, from, entries, at) {
    const here = new Set(entries.filter(e => e.to === at).map(e => e.key));
    const touched = new Set(entries.map(e => e.key));
    const kept = wasKeys.filter(key => !touched.has(key) || here.has(key));
    const added = entries.filter(e => e.to === at && (e.from === null || e.from === undefined || e.from !== from));
    return kept.concat(added.map(e => e.key));
};

/**
 * A part of the team's list as a sentence names it, from the part a submission
 * closed or was refused over (tier_submission_clash() in the database): 'intro',
 * 'reasoning', 'tiers', 'game_version', 'art_style', 'entry:<key>', or
 * 'order:<tier name>'. Null for anything else.
 * @param {Function} nameOfKey a character's name from its entry key
 */
window.tierPartWords = function (part, nameOfKey) {
    const text = String(part || '');
    if (/^entry:./.test(text)) return `${nameOfKey(text.slice(6))}'s place`;
    if (/^order:./.test(text)) return `the order in ${text.slice(6)}`;
    return ({
        intro: 'the introduction',
        reasoning: 'the reasoning',
        tiers: 'the tiers',
        game_version: 'the game version',
        art_style: 'the character art',
    })[text] || null;
};
