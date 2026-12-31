-- The badges page (badges.html), and two more edit ranks (v1.5, batch 9).
--
-- THE RANKS
--
-- Two steps join the ladder, at 5 and 25 approved edits, so it reads 1, 5, 10, 25,
-- 50, 100, 250, 500, 1,000: rank-apprentice and rank-adept. edit_rank() and
-- badge_name() are made again with them; the ids, names and numbers are also in
-- window.SITE_BADGES (js/utility/user_badges.js), and tests/user-badges.spec.js
-- reads the latest definition here against it. Every editor is counted again at the
-- end, so the rank each holds is the one their edits earn today. Only the highest is
-- held, and award_edit_badges() puts the new rank where the old one was: hidden, or
-- beside the name, as that one was.
--
-- THE PAGE
--
--   badge_holders()       anyone: how many accounts hold each badge. A badge its holder
--                         hid is not counted, so the count never says more than the
--                         profiles do.
--   my_badge_progress()   signed in: the caller's own counts toward the badges that
--                         count, NULL for a viewer, who earns none.
--
-- Both only read.

-- =========================================================================
-- 1. Two more ranks
-- =========================================================================

CREATE OR REPLACE FUNCTION "public"."edit_rank"("approved" bigint)
RETURNS text
LANGUAGE "sql" IMMUTABLE
SET "search_path" TO 'public'
AS $$
    SELECT CASE
        WHEN "approved" >= 1000 THEN 'rank-virtuoso'
        WHEN "approved" >= 500 THEN 'rank-grandmaster'
        WHEN "approved" >= 250 THEN 'rank-master'
        WHEN "approved" >= 100 THEN 'rank-senior'
        WHEN "approved" >= 50 THEN 'rank-experienced'
        WHEN "approved" >= 25 THEN 'rank-adept'
        WHEN "approved" >= 10 THEN 'rank-journeyman'
        WHEN "approved" >= 5 THEN 'rank-apprentice'
        WHEN "approved" >= 1 THEN 'rank-novice'
    END;
$$;

CREATE OR REPLACE FUNCTION "public"."badge_name"("badge" text)
RETURNS text
LANGUAGE "sql" STABLE
SET "search_path" TO 'public'
AS $$
    SELECT CASE split_part("badge", ':', 1)
        WHEN 'rank-novice' THEN 'Novice Editor'
        WHEN 'rank-apprentice' THEN 'Apprentice Editor'
        WHEN 'rank-journeyman' THEN 'Journeyman Editor'
        WHEN 'rank-adept' THEN 'Adept Editor'
        WHEN 'rank-experienced' THEN 'Experienced Editor'
        WHEN 'rank-senior' THEN 'Senior Editor'
        WHEN 'rank-master' THEN 'Master Editor'
        WHEN 'rank-grandmaster' THEN 'Grandmaster Editor'
        WHEN 'rank-virtuoso' THEN 'Virtuoso'
        WHEN 'specialist' THEN 'Specialist'
        WHEN 'jack-of-all-trades' THEN 'Jack of all Trades'
        WHEN 'first-responder' THEN 'First Responder'
        WHEN 'boomcat-editor' THEN 'Boomcat Editor'
        WHEN 'star-editor' THEN 'Star Editor'
        WHEN 'certified-editor' THEN 'Certified Editor'
        WHEN 'goat' THEN 'GOAT'
    END || COALESCE((
        SELECT ' (' || sp."name" || ')' FROM "public"."site_pages" sp
        WHERE sp."page_id" = NULLIF(split_part("badge", ':', 2), '')
    ), '');
$$;

-- Made again, so stated again: neither is callable from the site.
REVOKE ALL ON FUNCTION "public"."edit_rank"(bigint) FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."badge_name"(text) FROM PUBLIC, "anon", "authenticated";

-- =========================================================================
-- 2. How many hold each badge: anyone
-- =========================================================================
--
-- SECURITY DEFINER: a profile row is readable by its own account only. What leaves
-- is a count per kind of badge, 'specialist' for every 'specialist:<page>', counting
-- each account once.
CREATE OR REPLACE FUNCTION "public"."badge_holders"()
RETURNS TABLE ("badge" text, "holders" bigint)
LANGUAGE "sql" STABLE SECURITY DEFINER
SET "search_path" TO 'public'
AS $$
    SELECT split_part(held."id", ':', 1), count(DISTINCT up."user_id")
    FROM "public"."user_profiles" up
    CROSS JOIN LATERAL unnest(up."badges") AS held("id")
    WHERE NOT (held."id" = ANY (COALESCE(up."hidden_badges", '{}')))
    GROUP BY split_part(held."id", ':', 1);
$$;

ALTER FUNCTION "public"."badge_holders"() OWNER TO "postgres";

REVOKE ALL ON FUNCTION "public"."badge_holders"() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "public"."badge_holders"() TO "anon";
GRANT EXECUTE ON FUNCTION "public"."badge_holders"() TO "authenticated";

-- =========================================================================
-- 3. How far the caller is: signed in
-- =========================================================================
--
-- Runs as the caller: "Authors can view own revisions" lets them read their own
-- submissions, and the WHERE keeps it to theirs for staff too. The counts are
-- award_edit_badges()'s:
--   approved        approved edits (the ranks)
--   one_character   the most approved edits on one character (Specialist)
--   characters      characters with an approved edit (Jack of all Trades)
CREATE OR REPLACE FUNCTION "public"."my_badge_progress"()
RETURNS jsonb
LANGUAGE "sql" STABLE
SET "search_path" TO 'public'
AS $$
    SELECT CASE
        WHEN "auth"."uid"() IS NULL THEN NULL
        WHEN "public"."get_my_role"() IS NOT DISTINCT FROM 'viewer' THEN NULL
        ELSE jsonb_build_object(
            'approved', (
                SELECT count(*) FROM "public"."pending_revisions" pr
                WHERE pr."author_id" = "auth"."uid"() AND pr."status" = 'approved'),
            'one_character', COALESCE((
                SELECT max(c."edits") FROM (
                    SELECT count(*) AS "edits"
                    FROM "public"."pending_revisions" pr
                    JOIN "public"."site_pages" sp ON sp."page_id" = pr."page_id" AND sp."category" = 'Characters'
                    WHERE pr."author_id" = "auth"."uid"() AND pr."status" = 'approved'
                    GROUP BY pr."page_id") c), 0),
            'characters', (
                SELECT count(DISTINCT pr."page_id")
                FROM "public"."pending_revisions" pr
                JOIN "public"."site_pages" sp ON sp."page_id" = pr."page_id" AND sp."category" = 'Characters'
                WHERE pr."author_id" = "auth"."uid"() AND pr."status" = 'approved'))
    END;
$$;

ALTER FUNCTION "public"."my_badge_progress"() OWNER TO "postgres";

REVOKE ALL ON FUNCTION "public"."my_badge_progress"() FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."my_badge_progress"() FROM "anon";
GRANT EXECUTE ON FUNCTION "public"."my_badge_progress"() TO "authenticated";

-- =========================================================================
-- 4. The edits already approved
-- =========================================================================
--
-- Each editor gets the rank their edits earn on the new ladder, in place of the one
-- they held, and one inbox message naming it. Someone whose rank did not change gets
-- nothing. A preview has no submissions, so this loop does nothing there.
DO $$
DECLARE
    "editor" uuid;
BEGIN
    FOR "editor" IN
        SELECT DISTINCT pr."author_id" FROM "public"."pending_revisions" pr
        WHERE pr."status" = 'approved' AND pr."author_id" IS NOT NULL
    LOOP
        PERFORM "public"."award_edit_badges"("editor");
    END LOOP;
END $$;
