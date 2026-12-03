// A see-through black, white or grey (rgba(0, 0, 0, 0.4), hsla(0, 0%, 100%, 0.5)): a
// shadow, a backdrop or a glow, the same on every theme, so a sheet or a script may
// write one as it is (colour-palette.spec.js, script-colours.spec.js).
function seeThroughGrey(literal) {
    const v = literal.toLowerCase().replace(/\s+/g, '');
    let m = v.match(/^rgba\((\d+),(\d+),(\d+),([\d.]+)\)$/);
    if (m) return +m[4] < 1 && m[1] === m[2] && m[2] === m[3];
    m = v.match(/^hsla\([\d.]+,0%,[\d.]+%,([\d.]+)\)$/);
    return !!m && +m[1] < 1;
}

module.exports = { seeThroughGrey };
