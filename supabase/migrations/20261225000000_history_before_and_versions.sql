-- History shows what an edit changed, and the page as it was for a game version.
--
-- History draws the page as it was right after an approved edit
-- (get_page_after_revision), and names the part it changed. Readers cannot see
-- what the part said before, and cannot ask for the page as it was for a game
-- version ("as it was for v1.70").
--
-- 1. get_page_before_revision(revision): the page as it was right before an
--    approved edit. Approval writes page_data first, and its snapshot (the page
--    before the write) is taken then, so it is the newest snapshot older than
--    approved_at, which the database stamps after the write.
-- 2. list_game_versions(): each game version and the day it came out, for
--    readers. game_updates is staff-only and also says who added each row.
--    The page as it was for a version is get_page_as_of(page, the next
--    version's day), which readers can already call.


-- =========================================================================
-- 1. THE PAGE AS IT WAS BEFORE AN APPROVED EDIT
-- =========================================================================

-- SECURITY DEFINER because page_history is staff-only. What it returns was live
-- content, readable by everyone at the time, as with get_page_after_revision.
-- NULL for a revision that is not approved, has no approval time, or has no
-- snapshot before it, which history.html reads as "show what it set".
CREATE OR REPLACE FUNCTION "public"."get_page_before_revision"("target_revision_id" uuid)
RETURNS jsonb
LANGUAGE "sql"
STABLE
SECURITY DEFINER
SET "search_path" TO 'public'
AS $$
    SELECT jsonb_build_object('desc_data', "h"."desc_data", 'frame_data', "h"."frame_data", 'source', 'snapshot')
    FROM "public"."pending_revisions" AS "r"
    JOIN "public"."page_history" AS "h"
      ON "h"."page_id" = "r"."page_id"
     AND "h"."version_timestamp" < "r"."approved_at"
    WHERE "r"."id" = "target_revision_id"
      AND "r"."status" = 'approved'
    ORDER BY "h"."version_timestamp" DESC
    LIMIT 1;
$$;

ALTER FUNCTION "public"."get_page_before_revision"(uuid) OWNER TO "postgres";

-- History is a public page, so readers who are not signed in call this too.
REVOKE ALL ON FUNCTION "public"."get_page_before_revision"(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "public"."get_page_before_revision"(uuid) TO "anon";
GRANT EXECUTE ON FUNCTION "public"."get_page_before_revision"(uuid) TO "authenticated";

COMMENT ON FUNCTION "public"."get_page_before_revision"(uuid) IS
    'The page as it was right before an approved revision: the newest page_history snapshot taken before approved_at. NULL for a revision that is not approved, has no approval time, or has no snapshot before it.';


-- =========================================================================
-- 2. THE GAME VERSIONS, FOR READERS
-- =========================================================================

-- Version and day only, one row per version (its first day if it was entered
-- twice), oldest first, none that has not come out yet. A definer function,
-- since readers cannot read game_updates.
CREATE OR REPLACE FUNCTION "public"."list_game_versions"()
RETURNS TABLE ("version" text, "released_at" timestamptz)
LANGUAGE "sql" STABLE SECURITY DEFINER
SET "search_path" TO 'public'
AS $$
    SELECT gu."version", min(gu."released_at") AS "released_at"
    FROM public.game_updates AS gu
    WHERE gu."released_at" <= now()
    GROUP BY gu."version"
    ORDER BY min(gu."released_at") ASC, gu."version" ASC;
$$;

ALTER FUNCTION "public"."list_game_versions"() OWNER TO "postgres";
REVOKE ALL ON FUNCTION "public"."list_game_versions"() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "public"."list_game_versions"() TO "anon";
GRANT EXECUTE ON FUNCTION "public"."list_game_versions"() TO "authenticated";

COMMENT ON FUNCTION "public"."list_game_versions"() IS
    'Every game version that has come out and its first day, oldest first, for the Game version choice on History. Version and day only.';
