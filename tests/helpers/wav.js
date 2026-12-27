// A short WAV made here, for a test that plays or measures a sound without reading the
// owner's own files, which they may change at any time. Its loudness rises across it, so
// its waveform is told apart from even bars.

/** A 16-bit mono WAV of a tone, `seconds` long, getting louder from start to end. */
function wav(seconds = 0.5, rate = 8000) {
    const samples = Math.round(seconds * rate);
    const out = Buffer.alloc(44 + samples * 2);
    out.write('RIFF', 0, 'ascii');
    out.writeUInt32LE(36 + samples * 2, 4);
    out.write('WAVE', 8, 'ascii');
    out.write('fmt ', 12, 'ascii');
    out.writeUInt32LE(16, 16);
    out.writeUInt16LE(1, 20);        // PCM
    out.writeUInt16LE(1, 22);        // mono
    out.writeUInt32LE(rate, 24);
    out.writeUInt32LE(rate * 2, 28);
    out.writeUInt16LE(2, 32);
    out.writeUInt16LE(16, 34);
    out.write('data', 36, 'ascii');
    out.writeUInt32LE(samples * 2, 40);
    for (let i = 0; i < samples; i++) {
        const loud = (i + 1) / samples;
        out.writeInt16LE(Math.round(Math.sin(i / rate * 2 * Math.PI * 440) * loud * 30000), 44 + i * 2);
    }
    return out;
}

module.exports = { wav };
