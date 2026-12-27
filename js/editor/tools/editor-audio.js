/**
 * An Audio Block's waveform and length, worked out in the editor from its file. Loaded the
 * first time an Audio Block is given an address (editor-blocks.js).
 * @since v1.4
 * @touches the Web Audio API, a Block's peaks and duration
 * @see docs/block-editor.md
 */
(function () {
    'use strict';

    const AUDIO_BARS = 48;

    /**
     * An Audio Block's waveform and length, worked out once from its file when its address
     * is set, so a reader's page draws them without downloading it: `peaks`, 48 bars from 0
     * to 100, the loudest at 100, and `duration` in seconds.
     * @since v1.4
     * @returns {Promise<boolean>} whether they were measured
     * @watch a file that cannot be fetched or decoded leaves no bars, which the page draws
     *   even. The address may change while it decodes, and then nothing is written.
     */
    window.measureAudioBlock = async function (block) {
        const src = String(block.src || '').trim();
        block.peaks = [];
        block.duration = 0;
        if (!src) return false;
        try {
            const response = await fetch(new URL(src, document.baseURI));
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const decoder = new OfflineAudioContext(1, 1, 44100);
            const buffer = await decoder.decodeAudioData(await response.arrayBuffer());
            const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));
            const per = Math.max(1, Math.floor(buffer.length / AUDIO_BARS));
            const loudest = Array.from({ length: AUDIO_BARS }, (_, bar) => {
                let peak = 0;
                for (let i = bar * per; i < Math.min(buffer.length, (bar + 1) * per); i++) {
                    for (const data of channels) peak = Math.max(peak, Math.abs(data[i]));
                }
                return peak;
            });
            const top = Math.max(...loudest) || 1;
            if (String(block.src || '').trim() !== src) return false;
            block.peaks = loudest.map(p => Math.round(p / top * 100));
            block.duration = Math.round(buffer.duration * 10) / 10;
            return true;
        } catch (err) {
            console.warn('[Audio] Could not measure the file:', err.message);
            return false;
        }
    };
})();
