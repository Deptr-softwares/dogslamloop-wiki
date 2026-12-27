// C-5b: a colour a script writes into a page's styles is out of every theme's reach.
// History's revision card drew its author in #fff, white on white under a light theme,
// and the sign-in messages, the inbox, the home page's error lines and the highlighted
// stat drew #ef4444 at under 4.5:1 there. A script styles with a variable
// (var(--red-text)) or a class, the way the stylesheets do (colour-palette.spec.js).
//
// Data that is a colour is not a style, and is not checked: a tier's hue
// ({ color: '#dc2626' }), a new tier's default, a swatch a contributor picks, a colour
// drawn into a canvas. Neither is a see-through black, white or grey (a shadow), or a
// var()'s fallback.
//
// Node only: it reads js/, which is hand-written, so it is not part of the content gate.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');
const { seeThroughGrey } = require('./helpers/colours');

const ROOT = path.join(__dirname, '..');
const files = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(d => {
    const p = path.join(dir, d.name);
    if (d.isDirectory()) return d.name === 'vendor' ? [] : files(p);
    return d.name.endsWith('.js') ? [p] : [];
});

// Kept as written, with the reason.
const KEPT = [
    { file: 'js/utility/site_utils.js', from: 'function showOverrideBanner(',
      reason: 'the local-database warning bar sets its own ground and text, and draws without the stylesheets' },
    { file: 'js/utility/presets.js', from: 'const INSIDE = `', to: '`;',
      reason: 'the try-on bar draws its own colors in a shadow root: a variable reaches in there, and the style on trial could set one to hide the bar' },
];

const LITERAL = String.raw`(#[0-9a-fA-F]{3,8}\b|(?:rgba?|hsla?)\(\s*\d[^)]*\))`;
// A declaration inside a string of CSS: style="color: #ef4444", "border: 1px solid #333".
const IN_CSS = new RegExp(String.raw`(?<![\w-])(?:color|background(?:-color)?|border(?:-[a-z]+)*|outline(?:-color)?|box-shadow|text-shadow|fill|stroke)\s*:\s*([^;'"\x60{}]*?)` + LITERAL, 'g');
// A colour put straight on an element's style: el.style.color = '#ef4444'.
const ON_STYLE = new RegExp(String.raw`\.style\.\w+\s*=\s*['"\x60]\s*()` + LITERAL, 'g');

// Comments blanked, so a comment that quotes an old colour is not a style.
const uncomment = text => text.replace(/\/\*[\s\S]*?\*\//g, m => m.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:'"\x60\\])\/\/[^\n]*/g, (m, lead) => lead + ' '.repeat(m.length - lead.length));

// Where a KEPT entry starts and ends: its `to`, or the next line that closes at column 0.
function keptRanges(rel, text) {
    return KEPT.filter(k => k.file === rel).map(k => {
        const at = text.indexOf(k.from);
        if (at < 0) throw new Error(`${k.file} has no "${k.from}": take it off KEPT`);
        const end = text.indexOf(k.to || '\n}', at + k.from.length);
        if (end < 0) throw new Error(`${k.file} has no "${k.to}" after "${k.from}"`);
        return [at, end];
    });
}

test('no script writes a colour into a page\'s styles: it reads a variable or a class', () => {
    const found = [];
    for (const file of files(path.join(ROOT, 'js'))) {
        const rel = path.relative(ROOT, file).replace(/\\/g, '/');
        const text = uncomment(fs.readFileSync(file, 'utf8'));
        const kept = keptRanges(rel, text);
        for (const re of [IN_CSS, ON_STYLE]) {
            for (const m of text.matchAll(re)) {
                const [, before, literal] = m;
                if (seeThroughGrey(literal)) continue;
                // A var()'s fallback: the variable is what is read.
                const open = before.lastIndexOf('var(');
                if (open >= 0 && !before.slice(open).includes(')')) continue;
                if (kept.some(([a, b]) => m.index >= a && m.index < b)) continue;
                found.push(`${rel}:${text.slice(0, m.index).split('\n').length} ${m[0]}`);
            }
        }
    }
    expect(found, 'write var(--red-text), var(--accent-text) and the like, or a class').toEqual([]);
});
