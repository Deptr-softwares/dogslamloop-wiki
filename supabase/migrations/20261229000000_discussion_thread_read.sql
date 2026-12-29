-- A discussion thread in one read.
--
-- A thread was read in three trips, one after the other: a page of its top-level
-- posts, then their replies, then the authors' public profiles and the page's
-- experts. Far from the database each trip is most of the wait, so the thread was
-- the last part of a character page to finish. get_discussion_thread returns all of
-- it at once.
--
-- SECURITY INVOKER, the default: the reader's own row level security decides which
-- posts they get, exactly as the table read did, so a moderator's page and count
-- include hidden posts and nobody else's do. The profiles and the experts come
-- through get_public_profiles and get_page_experts, the functions the page called
-- before, which anon can execute.
--
-- The page size is the caller's: p_offset and p_limit are the table read's range.
-- The order is the table read's too: created_at, then id, so two posts with one
-- timestamp never swap places between pages.

CREATE OR REPLACE FUNCTION "public"."get_discussion_thread"(
    "p_page_id" text,
    "p_offset" integer,
    "p_limit" integer,
    "p_oldest_first" boolean
)
RETURNS jsonb
LANGUAGE "sql" STABLE
SET "search_path" TO 'public'
AS $$
    WITH "ranked" AS (
        SELECT
            d."id",
            d."author_id",
            to_jsonb(d) AS "post",
            row_number() OVER (ORDER BY
                CASE WHEN "p_oldest_first" THEN d."created_at" END ASC,
                CASE WHEN "p_oldest_first" THEN d."id" END ASC,
                d."created_at" DESC,
                d."id" DESC
            ) AS "n"
        FROM "public"."page_discussions" d
        WHERE d."page_id" = "p_page_id" AND d."parent_id" IS NULL
    ),
    "shown" AS (
        SELECT "id", "author_id", "post", "n"
        FROM "ranked"
        WHERE "n" > GREATEST("p_offset", 0)
          AND "n" <= GREATEST("p_offset", 0)::bigint + GREATEST("p_limit", 0)
    ),
    "replies" AS (
        SELECT r."id", r."author_id", r."created_at", to_jsonb(r) AS "post"
        FROM "public"."page_discussions" r
        WHERE r."parent_id" IN (SELECT "id" FROM "shown")
    ),
    "authors" AS (
        SELECT ARRAY(
            SELECT DISTINCT a."author_id"
            FROM (
                SELECT "author_id" FROM "shown"
                UNION ALL
                SELECT "author_id" FROM "replies"
            ) a
            WHERE a."author_id" IS NOT NULL
        ) AS "ids"
    )
    SELECT jsonb_build_object(
        'count', (SELECT count(*) FROM "ranked"),
        'posts', COALESCE((SELECT jsonb_agg(s."post" ORDER BY s."n") FROM "shown" s), '[]'::jsonb),
        'replies', COALESCE((SELECT jsonb_agg(x."post" ORDER BY x."created_at", x."id") FROM "replies" x), '[]'::jsonb),
        'profiles', COALESCE((
            SELECT jsonb_agg(to_jsonb(p))
            FROM "authors", "public"."get_public_profiles"("authors"."ids") p
        ), '[]'::jsonb),
        'experts', to_jsonb(ARRAY(
            SELECT e."user_id" FROM "public"."get_page_experts"("p_page_id") e
        ))
    );
$$;

ALTER FUNCTION "public"."get_discussion_thread"(text, integer, integer, boolean) OWNER TO "postgres";

REVOKE ALL ON FUNCTION "public"."get_discussion_thread"(text, integer, integer, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "public"."get_discussion_thread"(text, integer, integer, boolean) TO "anon";
GRANT EXECUTE ON FUNCTION "public"."get_discussion_thread"(text, integer, integer, boolean) TO "authenticated";
