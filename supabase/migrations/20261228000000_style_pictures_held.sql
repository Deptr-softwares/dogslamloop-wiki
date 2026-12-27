-- Pictures with a shared style, from anyone signed in. Only Trusted Editors and up, or an
-- account with the upload tick, could attach a picture to a post, so most styles in the
-- shop were cards of four colors.
--
-- Anyone signed in and not banned may now upload into their own folder of
-- discussion-media, at most 8 files a day without the permission. share_style keeps such
-- pictures out of the post: they wait in style_pictures_held, which only their author
-- and the review team can read, until review_style puts them in the opening message.
-- Every other post still needs the permission: enforce_discussion_shape is unchanged.


-- =========================================================================
-- 1. HELD PICTURES
-- =========================================================================

CREATE TABLE IF NOT EXISTS "public"."style_pictures_held" (
    "thread_id" uuid NOT NULL,
    "images" text[] NOT NULL,
    "created_at" timestamptz DEFAULT now() NOT NULL,
    CONSTRAINT "style_pictures_held_pkey" PRIMARY KEY ("thread_id"),
    CONSTRAINT "style_pictures_held_thread_id_fkey" FOREIGN KEY ("thread_id")
        REFERENCES "public"."shared_styles"("thread_id") ON DELETE CASCADE,
    CONSTRAINT "style_pictures_held_images_check" CHECK (
        cardinality("images") BETWEEN 1 AND 4
        AND array_position("images", NULL) IS NULL
    )
);

ALTER TABLE "public"."style_pictures_held" OWNER TO "postgres";
ALTER TABLE "public"."style_pictures_held" ENABLE ROW LEVEL SECURITY;

COMMENT ON TABLE "public"."style_pictures_held" IS
    'Pictures shared with a style by someone without the upload permission, waiting for the review team. Paths in discussion-media.';

-- A path here is a public file's address, so nobody else may read it before a reviewer
-- has seen the picture.
CREATE POLICY "Authors and the review team read held pictures" ON "public"."style_pictures_held"
    FOR SELECT USING (
        "public"."is_staff"()
        OR EXISTS (
            SELECT 1 FROM "public"."forum_threads" ft
            WHERE ft."id" = "style_pictures_held"."thread_id"
              AND ft."author_id" = "auth"."uid"()
        )
    );

-- No write policy: share_style and review_style are the only way in. anon is granted
-- SELECT because list_styles, which anon calls, is the caller's own query and names this
-- table; the policy gives anon no row.
REVOKE ALL ON TABLE "public"."style_pictures_held" FROM "anon";
REVOKE ALL ON TABLE "public"."style_pictures_held" FROM "authenticated";
GRANT SELECT ON TABLE "public"."style_pictures_held" TO "anon";
GRANT SELECT ON TABLE "public"."style_pictures_held" TO "authenticated";


-- =========================================================================
-- 2. UPLOADS WITHOUT THE PERMISSION
-- =========================================================================

-- The caller's own files in discussion-media from the last day. Not a definer: the
-- caller's own "Discussion List Own" policy already shows them their folder.
CREATE OR REPLACE FUNCTION "public"."discussion_uploads_today"() RETURNS integer
    LANGUAGE "sql" STABLE
    SET "search_path" TO 'public'
    AS $$
    SELECT count(*)::integer
    FROM "storage"."objects" o
    WHERE o."bucket_id" = 'discussion-media'
      AND ("storage"."foldername"(o."name"))[1] = ("auth"."uid"())::text
      AND o."created_at" > now() - interval '1 day';
$$;

ALTER FUNCTION "public"."discussion_uploads_today"() OWNER TO "postgres";
REVOKE ALL ON FUNCTION "public"."discussion_uploads_today"() FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."discussion_uploads_today"() FROM "anon";
GRANT EXECUTE ON FUNCTION "public"."discussion_uploads_today"() TO "authenticated";

-- Beside "Discussion Upload", which still lets the permission upload without a count.
-- Policies are OR'd, so this only adds the capped way in. viewer is a ban, tested by name
-- (CLAUDE.md, Roles).
DROP POLICY IF EXISTS "Discussion Upload Few A Day" ON "storage"."objects";

CREATE POLICY "Discussion Upload Few A Day" ON "storage"."objects"
    FOR INSERT TO "authenticated"
    WITH CHECK (
        "bucket_id" = 'discussion-media'::text
        AND array_length("storage"."foldername"("name"), 1) = 1
        AND ("storage"."foldername"("name"))[1] = ("auth"."uid"())::text
        AND "public"."get_my_role"() IS DISTINCT FROM 'viewer'
        AND "public"."discussion_uploads_today"() < 8
    );


-- =========================================================================
-- 3. SHARING, REVIEWING AND LISTING
-- =========================================================================

-- Body carried from 20261222000000, with the pictures held when the caller may not attach
-- them. Their paths follow enforce_discussion_shape's rule for a post's images.
CREATE OR REPLACE FUNCTION "public"."share_style"(
    "p_title" text, "p_body" text, "p_images" text[], "p_settings" jsonb, "p_css" text
)
RETURNS uuid
LANGUAGE "plpgsql" SECURITY DEFINER
SET "search_path" TO 'public'
AS $$
DECLARE
    new_id uuid;
    pictures text[] := COALESCE("p_images", '{}'::text[]);
    held boolean := false;
BEGIN
    IF "auth"."uid"() IS NULL THEN
        RAISE EXCEPTION 'You must be signed in to share a style.' USING ERRCODE = '42501';
    END IF;

    IF cardinality(pictures) > 0 AND NOT "public"."can_upload_media"() THEN
        IF cardinality(pictures) > 4 OR EXISTS (
            SELECT 1 FROM unnest(pictures) AS img
            WHERE img IS NULL
               OR img !~ ('^' || "auth"."uid"()::text || '/[A-Za-z0-9_-]{1,64}\.(webp|jpg)$')
        ) THEN
            RAISE EXCEPTION 'An attached image must be one you uploaded to this thread''s storage.'
                USING ERRCODE = '22023';
        END IF;

        -- The post goes up without its pictures, so it needs words to be a post at all.
        IF btrim(COALESCE("p_body", '')) = '' THEN
            RAISE EXCEPTION 'Say something about your style too: its pictures wait for a reviewer.'
                USING ERRCODE = '22023';
        END IF;
        held := true;
    END IF;

    new_id := public.create_forum_post("p_title", 'Style', "p_body",
        CASE WHEN held THEN '{}'::text[] ELSE pictures END);

    INSERT INTO public.shared_styles (thread_id, settings, css)
    VALUES (new_id, COALESCE("p_settings", '{}'::jsonb), "p_css");

    IF held THEN
        INSERT INTO public.style_pictures_held (thread_id, images) VALUES (new_id, pictures);
    END IF;

    RETURN new_id;
END;
$$;

ALTER FUNCTION "public"."share_style"(text, text, text[], jsonb, text) OWNER TO "postgres";
REVOKE ALL ON FUNCTION "public"."share_style"(text, text, text[], jsonb, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."share_style"(text, text, text[], jsonb, text) FROM "anon";
GRANT EXECUTE ON FUNCTION "public"."share_style"(text, text, text[], jsonb, text) TO "authenticated";

-- Body carried from 20261222000000. A style waits for its stylesheet, its pictures, or
-- both, and one answer covers what waits. Refused pictures leave a style with no
-- stylesheet live: only the stylesheet decides whether others can try it.
CREATE OR REPLACE FUNCTION "public"."review_style"(
    "p_thread_id" uuid, "p_approve" boolean, "p_note" text, "p_updated_at" timestamptz
)
RETURNS text
LANGUAGE "plpgsql" SECURITY DEFINER
SET "search_path" TO 'public'
AS $$
DECLARE
    target record;
    pictures text[];
    note text := left(btrim(COALESCE("p_note", '')), 500);
BEGIN
    IF NOT "public"."is_staff"() THEN
        RAISE EXCEPTION 'Permission denied: only the review team can review a style.'
            USING ERRCODE = '42501';
    END IF;

    IF "p_approve" IS NULL THEN
        RAISE EXCEPTION 'Approve it or refuse it.' USING ERRCODE = '22023';
    END IF;

    SELECT ft.author_id, ft.title, ft.status AS post_status, st.status, st.updated_at INTO target
    FROM public.shared_styles st
    JOIN public.forum_threads ft ON ft.id = st.thread_id
    WHERE st.thread_id = "p_thread_id"
    FOR UPDATE OF st;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'That style no longer exists.' USING ERRCODE = 'P0002';
    END IF;

    IF target.author_id IS NOT DISTINCT FROM "auth"."uid"()
       AND "public"."role_rank"("public"."get_my_role"()) < "public"."role_rank"('admin') THEN
        RAISE EXCEPTION 'Someone else has to review your own style.' USING ERRCODE = '42501';
    END IF;

    SELECT h.images INTO pictures
    FROM public.style_pictures_held h
    WHERE h.thread_id = "p_thread_id"
    FOR UPDATE;

    IF (target.status IS DISTINCT FROM 'waiting' AND pictures IS NULL)
       OR target.post_status IS DISTINCT FROM 'visible' THEN
        RAISE EXCEPTION 'That style is not waiting for a review.' USING ERRCODE = '22023';
    END IF;

    IF target.updated_at IS DISTINCT FROM "p_updated_at" THEN
        RAISE EXCEPTION 'Its author changed this style since you opened it. Load it again.'
            USING ERRCODE = '22023';
    END IF;

    IF NOT "p_approve" AND note = '' THEN
        RAISE EXCEPTION 'Say why, so its author can fix it.' USING ERRCODE = '22023';
    END IF;

    IF target.status = 'waiting' THEN
        UPDATE public.shared_styles
        SET status = CASE WHEN "p_approve" THEN 'live' ELSE 'refused' END,
            review_note = CASE WHEN "p_approve" THEN '' ELSE note END,
            reviewed_by = "auth"."uid"()
        WHERE thread_id = "p_thread_id";
    END IF;

    IF pictures IS NOT NULL THEN
        -- Into the opening message, whose first picture is the card's, while it is up.
        IF "p_approve" THEN
            UPDATE public.page_discussions
            SET images = pictures
            WHERE id = (
                SELECT p.id FROM public.page_discussions p
                WHERE p.page_id = 'forum:' || "p_thread_id"::text AND p.parent_id IS NULL
                ORDER BY p.created_at, p.id
                LIMIT 1
            )
              AND status = 'visible';
        END IF;
        DELETE FROM public.style_pictures_held WHERE thread_id = "p_thread_id";
    END IF;

    IF target.author_id IS NOT NULL AND target.author_id IS DISTINCT FROM "auth"."uid"() THEN
        INSERT INTO public.user_notifications (user_id, message, link)
        VALUES (
            target.author_id,
            CASE WHEN target.status = 'waiting'
                 THEN 'Your style "' || target.title || '" was '
                      || CASE WHEN "p_approve" THEN 'approved: anyone can try it now.'
                              ELSE 'refused. Staff Note: "' || note || '"' END
                 ELSE 'The pictures of your style "' || target.title || '" were '
                      || CASE WHEN "p_approve" THEN 'approved: anyone can see them now.'
                              ELSE 'refused. Staff Note: "' || note || '"' END
            END,
            'forum.html?post=' || "p_thread_id"::text
        );
    END IF;

    RETURN CASE WHEN "p_approve" THEN 'Style approved.' ELSE 'Style refused.' END;
END;
$$;

ALTER FUNCTION "public"."review_style"(uuid, boolean, text, timestamptz) OWNER TO "postgres";
REVOKE ALL ON FUNCTION "public"."review_style"(uuid, boolean, text, timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."review_style"(uuid, boolean, text, timestamptz) FROM "anon";
GRANT EXECUTE ON FUNCTION "public"."review_style"(uuid, boolean, text, timestamptz) TO "authenticated";

-- Body carried from 20261222000000, with the held pictures the caller may read, and a
-- style whose pictures wait in the queue. Dropped first: its columns change.
DROP FUNCTION IF EXISTS "public"."list_styles"(text, integer, integer);

CREATE FUNCTION "public"."list_styles"("p_status" text, "p_limit" integer, "p_offset" integer)
RETURNS TABLE (
    "thread_id" uuid, "title" text, "author_name" text, "is_mine" boolean, "settings" jsonb,
    "css_size" integer, "status" text, "review_note" text, "picture" text, "replies" integer,
    "updated_at" timestamptz, "held" text[]
)
LANGUAGE "sql" STABLE
SET "search_path" TO 'public'
AS $$
    SELECT st.thread_id, ft.title, ft.author_name, COALESCE(ft.author_id = auth.uid(), false),
           st.settings, octet_length(st.css), st.status, st.review_note, op.images[1],
           GREATEST(0, ft.post_count - 1), st.updated_at, h.images
    FROM public.shared_styles st
    JOIN public.forum_threads ft ON ft.id = st.thread_id AND ft.status = 'visible'
    LEFT JOIN LATERAL (
        SELECT CASE WHEN p.status = 'visible' THEN p.images END AS images
        FROM public.page_discussions p
        WHERE p.page_id = 'forum:' || ft.id::text AND p.parent_id IS NULL
        ORDER BY p.created_at, p.id
        LIMIT 1
    ) op ON true
    LEFT JOIN public.style_pictures_held h ON h.thread_id = st.thread_id
    WHERE CASE WHEN "p_status" = 'waiting' THEN st.status = 'waiting' OR h.thread_id IS NOT NULL
               ELSE st.status = 'live' OR ft.author_id = auth.uid() END
    ORDER BY st.created_at DESC, st.thread_id
    LIMIT GREATEST(1, LEAST(COALESCE("p_limit", 24), 50))
    OFFSET GREATEST(0, COALESCE("p_offset", 0));
$$;

ALTER FUNCTION "public"."list_styles"(text, integer, integer) OWNER TO "postgres";
REVOKE ALL ON FUNCTION "public"."list_styles"(text, integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "public"."list_styles"(text, integer, integer) TO "anon";
GRANT EXECUTE ON FUNCTION "public"."list_styles"(text, integer, integer) TO "authenticated";
