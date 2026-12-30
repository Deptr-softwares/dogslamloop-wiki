-- A person's profile page, dogslamloop.com/u/<username>.
--
-- 404.html draws it, since GitHub Pages serves that file for any address with no
-- file behind it, and everything it shows is read signed out:
--
-- 1. user_by_handle: the account behind a username, and nothing more. Its own
--    function because user_profiles cannot be read with the public key; the rest
--    of the person comes through get_public_profiles, as in the profile box.
-- 2. list_user_posts: a page of one person's posts, newest first, each with the
--    name and address of the page or Forum post it is on. Only posts anyone can
--    read there: visible, on a live page or in a visible Forum post. A hidden post
--    is left out for moderators too, who read it in its thread. A post copied from
--    Discord has no account (page_discussions_source_check), so none is listed.
--    SECURITY INVOKER, the default: the reader's own row level security applies,
--    as get_discussion_thread's does.
-- 3. list_styles takes an optional author, so the page shows a person's Style
--    Shop cards by the shop's own rule of who sees which style.


-- =========================================================================
-- 1. THE ACCOUNT BEHIND A USERNAME
-- =========================================================================
--
-- Usernames are lowercase by their CHECK, so any case finds one, and an @ typed
-- before it is not part of it.
CREATE OR REPLACE FUNCTION "public"."user_by_handle"("p_handle" text)
RETURNS uuid
LANGUAGE "sql" STABLE SECURITY DEFINER
SET "search_path" TO 'public'
AS $$
    SELECT up."user_id"
    FROM "public"."user_profiles" up
    WHERE up."handle" = lower(ltrim(btrim(COALESCE("p_handle", '')), '@'));
$$;

ALTER FUNCTION "public"."user_by_handle"(text) OWNER TO "postgres";
REVOKE ALL ON FUNCTION "public"."user_by_handle"(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "public"."user_by_handle"(text) TO "anon";
GRANT EXECUTE ON FUNCTION "public"."user_by_handle"(text) TO "authenticated";


-- =========================================================================
-- 2. A PERSON'S POSTS
-- =========================================================================
--
-- The address is the one a reply notice links to (notify_discussion_post), and
-- the page adds the post's own #post-<id>. A Forum post's id is compared as text,
-- so a page_id that is not a uuid after 'forum:' finds nothing instead of
-- raising. The words are cut to what a list shows.
CREATE OR REPLACE FUNCTION "public"."list_user_posts"("p_user_id" uuid, "p_limit" integer, "p_offset" integer)
RETURNS TABLE (
    "id" uuid, "place" text, "url" text, "body" text, "pictures" integer, "created_at" timestamptz
)
LANGUAGE "sql" STABLE
SET "search_path" TO 'public'
AS $$
    SELECT p."id",
           COALESCE(ft."title", sp."name"),
           CASE WHEN ft."id" IS NOT NULL THEN 'forum.html?post=' || ft."id"::text ELSE sp."url" END,
           left(p."body", 300),
           cardinality(p."images"),
           p."created_at"
    FROM "public"."page_discussions" p
    LEFT JOIN "public"."forum_threads" ft
        ON p."page_id" LIKE 'forum:%'
       AND ft."id"::text = substring(p."page_id" FROM 7)
       AND ft."status" = 'visible'
    LEFT JOIN "public"."site_pages" sp
        ON sp."page_id" = p."page_id"
       AND sp."status" = 'live'
    WHERE p."author_id" = "p_user_id"
      AND p."status" = 'visible'
      AND (ft."id" IS NOT NULL OR sp."page_id" IS NOT NULL)
    ORDER BY p."created_at" DESC, p."id" DESC
    LIMIT GREATEST(1, LEAST(COALESCE("p_limit", 20), 50))
    OFFSET GREATEST(0, COALESCE("p_offset", 0));
$$;

ALTER FUNCTION "public"."list_user_posts"(uuid, integer, integer) OWNER TO "postgres";
REVOKE ALL ON FUNCTION "public"."list_user_posts"(uuid, integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "public"."list_user_posts"(uuid, integer, integer) TO "anon";
GRANT EXECUTE ON FUNCTION "public"."list_user_posts"(uuid, integer, integer) TO "authenticated";


-- =========================================================================
-- 3. ONE PERSON'S STYLES
-- =========================================================================
--
-- Body and grants carried from 20261228000000, with p_author last and NULL by
-- default, so the shop's calls without it read as before. Dropped first: a new
-- argument would otherwise make a second function beside the old one.
DROP FUNCTION IF EXISTS "public"."list_styles"(text, integer, integer);

CREATE FUNCTION "public"."list_styles"("p_status" text, "p_limit" integer, "p_offset" integer, "p_author" uuid DEFAULT NULL)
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
    WHERE (CASE WHEN "p_status" = 'waiting' THEN st.status = 'waiting' OR h.thread_id IS NOT NULL
                ELSE st.status = 'live' OR ft.author_id = auth.uid() END)
      AND ("p_author" IS NULL OR ft.author_id = "p_author")
    ORDER BY st.created_at DESC, st.thread_id
    LIMIT GREATEST(1, LEAST(COALESCE("p_limit", 24), 50))
    OFFSET GREATEST(0, COALESCE("p_offset", 0));
$$;

ALTER FUNCTION "public"."list_styles"(text, integer, integer, uuid) OWNER TO "postgres";
REVOKE ALL ON FUNCTION "public"."list_styles"(text, integer, integer, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "public"."list_styles"(text, integer, integer, uuid) TO "anon";
GRANT EXECUTE ON FUNCTION "public"."list_styles"(text, integer, integer, uuid) TO "authenticated";
