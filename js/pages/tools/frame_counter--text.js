/**
 * The Frame Counter's table as text and back: for a spreadsheet (tab-separated, and as
 * HTML for a document), for Discord (lined up in a code block), and the passes read back
 * out of either, with the box they are pasted into. A part of frame_counter.js, loaded
 * just before it; it reads no page state, only the table it is given.
 * @since v1.5
 * @touches escapeHtml, openDialog (site_utils.js); FRAME_COLOR_LABELS (site_lookups.js)
 * @watch ADD OTHERS' PASSES reads what COPY TABLE and COPY FOR DISCORD write, and the frozen
 *   tables in tests/frame-counter.spec.js are what someone pasted before: a change to
 *   either layout is a change to the reader
 * @see docs/frame-counter.md
 */

(function () {
    'use strict';

    // A table, as the tool hands it over:
    //   groups  [{ name, labels }]: each track's name over its columns' words, Gap first
    //           on every track after the move's
    //   rows    [{ lead: [pass, recording, frames], counts: [[...] a group], drops }]
    //   mode, ratio  [[...] a group]
    //   notes   lines under it (the frame advantage)
    const LEAD = ['Pass', 'Recording', 'Frames'];
    const DROPS = 'Frame drops';
    const GAP = 'Gap';
    const MODE = 'Mode';
    const RATIO = 'Mode\'s ratio';

    // A cell keeps to one line; in Discord's copy a bar or a backtick would also end it.
    const oneLine = (text) => String(text).replace(/[\t\r\n]+/g, ' ').trim();
    const plain = (text) => oneLine(text).replace(/\|/g, '/').replace(/`/g, '\'');
    const pad = (text, width) => text + ' '.repeat(Math.max(0, width - text.length));

    // The table as rows of cells, the way a spreadsheet lays it out.
    function grid(table) {
        const blank = (n) => Array(n).fill('');
        return [
            [...LEAD, ...table.groups.flatMap(g => [g.name, ...blank(g.labels.length - 1)]), DROPS],
            [...blank(LEAD.length), ...table.groups.flatMap(g => g.labels), ''],
            ...table.rows.map(r => [...r.lead, ...r.counts.flat(), r.drops]),
            [MODE, '', '', ...table.mode.flat(), ''],
            [RATIO, '', '', ...table.ratio.flat(), ''],
            ...(table.notes.length ? [[], ...table.notes.map(n => [n])] : []),
        ].map(row => row.map(oneLine));
    }

    const tsv = (table) => grid(table).map(row => row.join('\t')).join('\n');
    const html = (table) => `<table>${grid(table).map(row => `<tr>${row.map(c => `<td>${window.escapeHtml(c)}</td>`).join('')}</tr>`).join('')}</table>`;

    // Lined up, a bar between the tracks, so it reads in Discord and can be read back.
    function discord(table) {
        const rows = table.rows.map(r => ({ ...r, lead: r.lead.map(plain), drops: plain(r.drops) }));
        const leadWidths = LEAD.map((word, i) => Math.max(word.length, ...rows.map(r => r.lead[i].length)));
        const leadSpan = leadWidths.reduce((a, b) => a + b, 0) + 2 * (LEAD.length - 1);
        const leadCells = (cells) => cells.map((c, i) => pad(c, leadWidths[i])).join('  ');
        const widths = table.groups.map((g, t) => {
            const w = g.labels.map((label, k) => Math.max(label.length, table.mode[t][k].length, table.ratio[t][k].length,
                ...rows.map(r => String(r.counts[t][k]).length)));
            const span = w.reduce((a, b) => a + b, 0) + 2 * (w.length - 1);
            const name = plain(g.name).length;
            if (name > span) w[w.length - 1] += name - span;
            return w;
        });
        const spanOf = (t) => widths[t].reduce((a, b) => a + b, 0) + 2 * (widths[t].length - 1);
        const cells = (t, list) => list.map((c, k) => pad(String(c), widths[t][k])).join('  ');
        const line = (lead, groups, drops) => [lead, ...groups, drops].join(' | ').trimEnd();
        const each = (fn) => table.groups.map((g, t) => fn(g, t));
        const lines = [
            line(leadCells(LEAD), each((g, t) => pad(plain(g.name), spanOf(t))), DROPS),
            line(pad('', leadSpan), each((g, t) => cells(t, g.labels)), ''),
            ...rows.map(r => line(leadCells(r.lead), each((g, t) => cells(t, r.counts[t])), r.drops)),
            line(pad(MODE, leadSpan), each((g, t) => cells(t, table.mode[t])), ''),
            line(pad(RATIO, leadSpan), each((g, t) => cells(t, table.ratio[t])), ''),
        ];
        return ['```', ...lines, ...(table.notes.length ? ['', ...table.notes] : []), '```'].join('\n');
    }

    const PASTE = 'Paste a table from COPY TABLE or COPY FOR DISCORD.';
    const NOT_A_TABLE = 'That is not a table from COPY TABLE or COPY FOR DISCORD.';

    // Its tracks' names and words, and each pass's recording and counts, as written.
    function layoutOf(lines) {
        if (lines.some(l => l.includes('\t'))) {
            const rows = lines.map(l => l.split('\t'));
            const h = rows.findIndex(r => r[0].trim() === LEAD[0]);
            if (h < 0 || !rows[h + 1]) return null;
            const head = rows[h].map(c => c.trim());
            const words = rows[h + 1].map(c => c.trim());
            let end = head.indexOf(DROPS, LEAD.length);
            if (end < 0) end = Math.max(head.length, words.length);
            const starts = [];
            for (let i = LEAD.length; i < end; i++) if (head[i]) starts.push(i);
            if (starts[0] !== LEAD.length) return null;
            const groups = starts.map((from, t) => ({ name: head[from], from, to: starts[t + 1] || end }))
                .map(g => ({ ...g, labels: words.slice(g.from, g.to) }));
            const passes = rows.slice(h + 2).filter(r => /^\d+$/.test(r[0].trim()))
                .map(r => ({ name: (r[1] || '').trim(), counts: groups.map(g => r.slice(g.from, g.to).map(c => c.trim())) }));
            return { groups, passes };
        }
        const rows = lines.map(l => l.split('|'));
        const h = rows.findIndex(r => r.length >= 3 && r[0].trim().startsWith(LEAD[0]));
        if (h < 0 || !rows[h + 1] || rows[h + 1].length !== rows[h].length) return null;
        const size = rows[h].length;
        const groups = rows[h].slice(1, -1).map((name, t) => ({ name: name.trim(), labels: rows[h + 1][t + 1].trim().split(/\s{2,}/).filter(Boolean) }));
        const passes = [];
        for (const r of rows.slice(h + 2)) {
            const lead = r.length === size && r[0].trim().match(/^(\d+)\s+(.*?)\s+(\d+ to \d+|-)$/);
            if (lead) passes.push({ name: lead[2].trim(), counts: r.slice(1, -1).map(c => c.trim().split(/\s+/)) });
        }
        return { groups, passes };
    }

    /**
     * A pasted table's tracks, by the Skill Card's phase types, and its passes: { tracks:
     * [{ name, phases }], passes: [{ name, counts }] }, the counts as the tool keeps them
     * (each track after the move's with its gap first), or { problem }.
     */
    function read(text) {
        const lines = String(text || '').split(/\r?\n/).filter(l => !/^\s*```/.test(l));
        const layout = layoutOf(lines);
        if (!layout || !layout.groups.length) return { problem: NOT_A_TABLE };
        const types = new Map(Object.entries(window.FRAME_COLOR_LABELS || {}).map(([type, label]) => [label, type]));
        const tracks = [];
        for (const [t, g] of layout.groups.entries()) {
            const labels = t > 0 ? g.labels.slice(1) : g.labels;
            if ((t > 0 && g.labels[0] !== GAP) || !labels.length) return { problem: NOT_A_TABLE };
            const unknown = labels.find(label => !types.has(label));
            if (unknown !== undefined) return { problem: `"${unknown}" is not a phase the Frame Counter knows.` };
            tracks.push({ name: g.name, phases: labels.map(label => types.get(label)) });
        }
        // Its shape only: whether each count is a whole number of frames is the tool's to
        // say, as it says of every pass it keeps.
        const sized = (counts) => counts.length === layout.groups.length && counts.every((c, t) => c.length === layout.groups[t].labels.length);
        if (!layout.passes.length) return { problem: 'That table has no passes.' };
        if (!layout.passes.every(p => sized(p.counts))) return { problem: NOT_A_TABLE };
        return { tracks, passes: layout.passes.map(p => ({ name: p.name, counts: p.counts.map(c => c.map(n => (/^\d+$/.test(n) ? Number(n) : NaN))) })) };
    }

    // The box a table is pasted into. take(text) answers a problem to show, or nothing
    // once the passes are in; the box stays open on a problem, with the text kept.
    let box = null;
    let taking = null;
    function ask(take) {
        taking = take;
        if (!box) {
            box = document.createElement('dialog');
            box.className = 'site-dialog dialog-md fc-theirs-dialog';
            box.setAttribute('aria-labelledby', 'fc-theirs-title');
            box.innerHTML = `
                <div class="dialog-header"><h3 id="fc-theirs-title">ADD OTHERS' PASSES</h3></div>
                <div class="dialog-body">
                    <p class="fc-theirs-line"></p>
                    <textarea class="editor-input fc-theirs-text" rows="8" aria-label="Their table" spellcheck="false"></textarea>
                    <p class="fc-theirs-note" role="alert"></p>
                </div>
                <div class="dialog-footer">
                    <button type="button" class="btn-sys btn-sys-regular" data-dialog-close>CANCEL</button>
                    <button type="button" class="btn-sys btn-sys-blue fc-theirs-add">ADD</button>
                </div>`;
            box.querySelector('.fc-theirs-line').textContent = PASTE;
            box.querySelector('.fc-theirs-add').addEventListener('click', () => {
                const problem = taking(box.querySelector('.fc-theirs-text').value);
                box.querySelector('.fc-theirs-note').textContent = problem || '';
                if (!problem) box.close();
            });
            document.body.appendChild(box);
        }
        box.querySelector('.fc-theirs-text').value = '';
        box.querySelector('.fc-theirs-note').textContent = '';
        // Not closed by a click outside: it holds what was pasted.
        window.openDialog(box);
        box.querySelector('.fc-theirs-text').focus();
    }

    window.frameCounterText = { tsv, html, discord, read, ask };
})();
