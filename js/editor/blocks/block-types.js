/**
 * Every Block type, in the Add Block menu's order: its name on screen, its menu
 * group, what a new one holds, and the one page it is kept to, if any ('user': every
 * User page). The Add Block menu, each Block's type dropdown and its delete question
 * read this list.
 * How a type is drawn is BLOCK_RENDERERS (page_render.js) and how a change in it
 * is marked is BLOCK_DIFFS (diff-markers.js): tests/block-types.spec.js fails
 * when either lacks a type named here.
 * @since v0.4, as part of editor.js
 * @touches spawnBlockWithAuthor, blockOfferedHere, blockTypeLabel and the Add
 *   Block menu (editor-blocks.js)
 * @watch a type's key is stored in every page that uses it: never rename one. A
 *   new type starts here, and the test names each part it still lacks.
 * @see docs/block-editor.md
 */
window.BLOCK_TYPES = Object.freeze({
    heading: { label: 'Heading', group: 'Text & Media', template: { content: 'New Heading', align: 'left', size: 'h3' } },
    paragraph: { label: 'Paragraph', group: 'Text & Media', template: { content: 'Write your strategy here...', align: 'left' } },
    table: { label: 'Table', group: 'Text & Media', template: { headers: ['Stat', 'Value'], rows: [['Damage', '10'], ['Startup', '5f']], align: 'center', author: '' } },
    list: { label: 'List', group: 'Text & Media', template: { items: ['List item 1', 'List item 2'], align: 'left', author: '', boxed: false } },
    // `sound`: a file played when a reader clicks the picture.
    image: { label: 'Image', group: 'Text & Media', template: { src: '', alt: 'Image description', caption: '', align: 'center', width: '75%', sound: '' } },
    video: { label: 'Video', group: 'Text & Media', template: { src: '', align: 'center', width: '75%', controls: false, caption: '' } },
    // `peaks` (the waveform's bars, 0 to 100) and `duration` (seconds) are worked out by
    // the editor from the file when its address is set (measureAudioBlock).
    audio: { label: 'Audio', group: 'Text & Media', template: { src: '', caption: '', align: 'center', width: '75%', peaks: [], duration: 0 } },
    youtube: { label: 'YouTube', group: 'Text & Media', template: { videoId: '', align: 'center', width: '75%', caption: '' } },
    callout: { label: 'Callout', group: 'Components', template: { intent: 'info', title: 'Note', content: 'Important detail here', align: 'center' } },
    combo: { label: 'Combo', group: 'Components', template: { sequence: ['M1', 'M1', 'Skill'], damage: '0', align: 'left', note: '', author: '' } },
    accordion: { label: 'Accordion', group: 'Components', template: { title: 'Collapsible Section', content: [{ type: 'paragraph', content: ['Hidden text...'] }], align: 'center', author: '' } },
    // Stored as theorybox. It nests Blocks in `content`, like an accordion, so it
    // can hold its own clips and write-up; one combo until Multiple Sections is on.
    theorybox: { label: 'Combo Card', group: 'Components', template: { title: 'New Combo', oneliner: '', difficulty: '', practicality: '', sequence: [], damage: '', video: '', content: [], anchor: '', align: 'left', author: '', multiSections: false, sections: [] } },
    // `{ title, content }` per section, comboGroups' own shape, so the diff and the
    // renderer read it without a new container shape.
    sectionedbox: { label: 'Section Box', group: 'Components', template: { title: 'New Section Box', intro: [], sections: [{ title: 'Section 1', content: [] }], align: 'left', author: '' } },
    divider: { label: 'Divider', group: 'Components', template: { style: 'diamond', padding: 'normal' } },
    author: { label: 'Author', group: 'Components', template: { author: '' } },
    // Which of the site's colour grids to draw. The colours are never stored.
    colorswatches: { label: 'Color Swatches', group: 'Components', onlyOn: 'color_codes', template: { set: 'characters' } },
    // One person on the Collaborators page, a Card or a Thanks line. The home page's
    // Credits list is built from these.
    collaborator: { label: 'Collaborator', group: 'Components', onlyOn: 'collaborators', template: { kind: 'card', name: 'New Collaborator', role: '', badge: 'badge-general', avatar: '', description: '', links: [] } },
    // Its person's own standing, drawn from their account: each row shown while its tick
    // is on. Only on a User page ('user'), where the page names the person.
    profile: { label: 'Profile', group: 'Components', onlyOn: 'user', template: { role: true, rank: true, badges: true, expert: true, joined: true, edits: true } },
});
