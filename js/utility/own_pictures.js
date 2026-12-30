/**
 * A picture someone puts in their own folder of discussion-media, from the post box or
 * from their User page in the editor: shrunk on its long side and re-encoded in the
 * browser to what the bucket takes, and named at random. Loaded on use.
 * @since v1.5
 * @touches the discussion-media bucket's file_size_limit and allowed_mime_types, which
 *   the edge, the size and the two types here mirror
 * @watch a path made from newPictureName is the one enforce_discussion_shape,
 *   share_style and save_my_user_page accept: <account id>/<letters, digits, - and _>.webp
 *   or .jpg
 * @see docs/discussions.md
 */
(function () {
    const MAX_EDGE = 1600;
    const MAX_BYTES = 1024 * 1024;

    // WebP where the browser can encode it, JPEG where not (Safari, so every browser on
    // iOS, returns a PNG when asked for WebP). Probed once with a 1px WebP.
    let webpEncodes = null;

    function canvasToBlob(canvas, type, quality) {
        return new Promise(resolve => canvas.toBlob(resolve, type, quality));
    }

    async function canEncodeWebp() {
        if (webpEncodes !== null) return webpEncodes;
        const probe = document.createElement('canvas');
        probe.width = probe.height = 1;
        const blob = await canvasToBlob(probe, 'image/webp', 0.8);
        webpEncodes = !!blob && blob.type === 'image/webp';
        return webpEncodes;
    }

    /**
     * The picture as the bucket takes it: { blob, ext, previewUrl }.
     * @throws {Error} with words for the person, for a file that is not a picture or
     *   stays too large
     */
    window.shrinkOwnPicture = async function (file) {
        let bitmap;
        try {
            bitmap = await createImageBitmap(file);
        } catch (e) {
            throw new Error('That image could not be read. PNG, JPEG and WebP all work.');
        }

        const type = (await canEncodeWebp()) ? 'image/webp' : 'image/jpeg';
        const ext = type === 'image/webp' ? 'webp' : 'jpg';
        let scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));

        // Quality first, then size: a sharp smaller image beats a blotchy big
        // one, but most images fit at the first quality and never get here.
        for (let attempt = 0; attempt < 5; attempt++) {
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.round(bitmap.width * scale));
            canvas.height = Math.max(1, Math.round(bitmap.height * scale));
            const ctx = canvas.getContext('2d');
            // JPEG has no transparency, and a transparent pixel would otherwise
            // come out black by accident rather than on purpose.
            if (type === 'image/jpeg') {
                ctx.fillStyle = '#000';
                ctx.fillRect(0, 0, canvas.width, canvas.height);
            }
            ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

            for (const quality of [0.85, 0.72, 0.6]) {
                const blob = await canvasToBlob(canvas, type, quality);
                if (blob && blob.type === type && blob.size <= MAX_BYTES) {
                    if (bitmap.close) bitmap.close();
                    return { blob, ext, previewUrl: URL.createObjectURL(blob) };
                }
            }
            scale *= 0.75;
        }
        if (bitmap.close) bitmap.close();
        throw new Error('That image is too large, even after shrinking it.');
    };

    // Random, so two uploads can never collide and a name says nothing about its
    // poster or content.
    window.newPictureName = function () {
        if (window.crypto && typeof window.crypto.randomUUID === 'function') return window.crypto.randomUUID();
        return Date.now().toString(36) + Math.random().toString(36).slice(2, 12);
    };
})();
