-- Audio in the wiki's media library: the Audio Block plays a file, and an Image Block
-- can carry a sound played when the picture is clicked. wiki-media took pictures and
-- MP4 or WebM video only, so an audio upload was refused by the bucket.
--
-- MP3, M4A (AAC) and OGG (Opus or Vorbis), under each name a browser gives them. Not
-- WebM audio: the video stills job takes every .webm in this bucket for a video.
--
-- Added to the bucket's own list rather than written over it: production's row was
-- made in the dashboard, and its list may hold more than 20260928000000 describes. A
-- bucket with no list already takes everything, and is left alone.
UPDATE "storage"."buckets"
SET "allowed_mime_types" = (
    SELECT array_agg(DISTINCT t."mime" ORDER BY t."mime")
    FROM unnest("allowed_mime_types" || ARRAY[
        'audio/mpeg', 'audio/mp3', 'audio/mp4', 'audio/x-m4a', 'audio/aac', 'audio/ogg', 'audio/opus'
    ]) AS t("mime")
)
WHERE "id" = 'wiki-media' AND "allowed_mime_types" IS NOT NULL;
