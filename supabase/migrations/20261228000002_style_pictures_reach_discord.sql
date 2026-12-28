-- Approved style pictures reach the post's copy on Discord. review_style put them in
-- the opening message without marking it edited, and the relay copies a site post's
-- change to Discord only when its edited_at moves, so Discord kept the card's picture
-- alone. The opening message's copy is recorded like any other post's, so an edit
-- reaches it the same way.
--
-- Body carried from 20261228000000 with one change: approving held pictures stamps
-- edited_at. Refusing them changes nothing in the post. The site marks the opening
-- message as edited.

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
        -- Stamped as an edit, so the relay edits its copy on Discord too.
        IF "p_approve" THEN
            UPDATE public.page_discussions
            SET images = pictures, edited_at = now()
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
