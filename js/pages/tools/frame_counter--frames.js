/**
 * The Frame Counter's frames read as pictures: from a second, unseen copy of the recording,
 * one seek at a time, small and grey, and whether two look alike. A part of
 * frame_counter.js, loaded just before it.
 * @since v1.5
 * @touches showClipFrame (video_player.js); the copy's seeked event and
 *   requestVideoFrameCallback
 * @watch every read seeks the copy, so reads go in turn (inTurn): two seeks at once on
 *   one video land on neither
 * @see docs/frame-counter.md
 */

(function () {
    'use strict';

    // Frames are compared at 160x90 in grey: big enough to see a move, small enough that a
    // recording's compression noise mostly averages away. A pixel counts as changed past
    // LEVEL of 255, and a frame with fewer than SAME_MAX changed looks like the one before.
    const CHECK = { width: 160, height: 90 };
    const LEVEL = 24;
    const SAME_MAX = 8;
    // The longest a read waits for the browser to show the frame it sought.
    const SHOWN_WAIT = 250;

    /**
     * The reader for one copy of a recording.
     * @param {HTMLVideoElement} scanner the unseen copy
     * @param {Map<number, boolean>} same frame -> looks like the one before; the tool's,
     *   cleared when another recording opens
     */
    window.frameCounterFrames = function (scanner, same) {
        // Each seek waits for the one before: two at once on one video land on neither.
        let queue = Promise.resolve();
        const inTurn = (job) => (queue = queue.then(job, job));

        // A seek ends in seeked, and resolves whether it seeked: showClipFrame says when
        // there is no seek, since the copy is on that frame already.
        function seek(v, frame) {
            return new Promise((done) => {
                const seeked = () => done(true);
                v.addEventListener('seeked', seeked, { once: true });
                if (window.showClipFrame(v, frame) === false) {
                    v.removeEventListener('seeked', seeked);
                    done(false);
                }
            });
        }
        // The next frame the browser shows of v, or SHOWN_WAIT when it shows none.
        function frameShown(v) {
            return new Promise((done) => {
                if (!v.requestVideoFrameCallback) { done(); return; }
                const late = setTimeout(done, SHOWN_WAIT);
                v.requestVideoFrameCallback(() => { clearTimeout(late); done(); });
            });
        }
        function samePicture(a, b) {
            for (let i = 0; i < a.data.length; i++) if (a.data[i] !== b.data[i]) return false;
            return true;
        }
        /**
         * The second copy's frame, at a size. Every comparison reads both of its frames
         * from that copy, so the one on screen can be anywhere, even mid-seek.
         * @watch Chromium can end a seek with the picture still on the frame before it,
         *   while the video on screen decodes too. That picture is the one drawn before the
         *   seek, so a picture the same as it is drawn again once the browser shows a frame;
         *   a recording's own repeated frame waits that long too.
         */
        async function frameAt(frame, width, height) {
            if (scanner.readyState < 2) await new Promise(done => scanner.addEventListener('loadeddata', done, { once: true }));
            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            const g = canvas.getContext('2d', { willReadFrequently: true });
            const draw = () => {
                g.drawImage(scanner, 0, 0, width, height);
                return g.getImageData(0, 0, width, height);
            };
            const before = draw();
            if (!(await seek(scanner, frame))) return before;
            const now = draw();
            if (!samePicture(before, now)) return now;
            await frameShown(scanner);
            return draw();
        }
        function grey(image) {
            const d = image.data;
            const out = new Uint8Array(d.length / 4);
            for (let i = 0; i < out.length; i++) out[i] = (d[i * 4] * 3 + d[i * 4 + 1] * 6 + d[i * 4 + 2]) / 10;
            return out;
        }
        const smallGrey = async (frame) => grey(await frameAt(frame, CHECK.width, CHECK.height));
        function changedPixels(a, b, enough = Infinity) {
            let changed = 0;
            for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > LEVEL && ++changed >= enough) break;
            return changed;
        }
        const looksSame = (a, b) => changedPixels(a, b, SAME_MAX) < SAME_MAX;

        /** The frames from `from` to `to` that look like the one before them. */
        function framesLikeTheLast(from, to) {
            return inTurn(async () => {
                const out = [];
                let before = null;
                let beforeFrame = -1;
                for (let f = Math.max(1, from); f <= to; f++) {
                    if (!same.has(f)) {
                        if (beforeFrame !== f - 1) before = await smallGrey(f - 1);
                        const now = await smallGrey(f);
                        same.set(f, looksSame(before, now));
                        before = now;
                        beforeFrame = f;
                    }
                    if (same.get(f)) out.push(f);
                }
                return out;
            });
        }

        return { inTurn, frameAt, smallGrey, changedPixels, looksSame, framesLikeTheLast, LEVEL, SAME_MAX };
    };
})();
