-- Thirteen more badges, given by the database when earned (v1.5, batch 9.1).
--
--   posting     hello-world (a post), regular (10), chatterbox (100): visible posts in
--               page discussions and the Forum; yapper: a Forum thread started on the site
--   community   stylist: a style of theirs is live in the Style Shop; supplier: a file
--               they uploaded to the wiki's media is on a live page; page-expert: made a
--               page expert
--   time        one-year-in: 365 days since the account was made; dedicated and devoted:
--               approved edits on 7 and on 30 different days (UTC)
--   editing     frame-data, combo-page, historian: 10 approved edits with a frame data,
--               a combo or a changelog part (a whole-page save has no parts to tell)
--
-- ONE COUNT, ONE LIST
--
-- badge_counts() counts everything for one person, and award_edit_badges() reads it
-- against one list of thresholds (the VALUES below), so the numbers are written once.
-- my_badge_progress() hands the caller their own counts. The ids, names and numbers
-- are also in window.SITE_BADGES (js/utility/user_badges.js), and
-- tests/user-badges.spec.js reads the latest definitions here against it.
--
-- WHEN THEY ARE GIVEN
--
--   an approval               the author, and whoever uploaded a file it puts on a page
--   a post, a Forum thread    its author
--   a style going live        its author (the author of its Forum thread)
--   made a page expert        them
--   check_my_badges()         the caller, once a day from the site: one-year-in has no
--                             moment that earns it, and this catches anything missed
--
-- Each trigger's problem is a warning, never an error, as on an approval: a post or a
-- style must never fail over a badge. Every badge earned by counting stays once held.

-- =========================================================================
-- 1. What a person has counted up
-- =========================================================================
--
-- Not callable from the site, and not SECURITY DEFINER: it runs with the rights of the
-- function that calls it, which checked its caller.
CREATE OR REPLACE FUNCTION "public"."badge_counts"("target" uuid)
RETURNS jsonb
LANGUAGE "sql" STABLE
SET "search_path" TO 'public'
AS $$
    WITH "mine" AS (
        SELECT pr."page_id", pr."created_at",
               CASE WHEN NOT COALESCE(pr."is_delta", false) THEN '{}'::text[]
                    WHEN pr."target_scope" = 'multi' AND jsonb_typeof(pr."delta_payload") = 'array'
                    THEN ARRAY(SELECT part->>'scope' FROM jsonb_array_elements(pr."delta_payload") part)
                    ELSE ARRAY[pr."target_scope"] END AS "parts"
        FROM "public"."pending_revisions" pr
        WHERE pr."author_id" = "target" AND pr."status" = 'approved'
    ), "on_characters" AS (
        SELECT m."page_id", count(*) AS "edits"
        FROM "mine" m
        JOIN "public"."site_pages" sp ON sp."page_id" = m."page_id" AND sp."category" = 'Characters'
        GROUP BY m."page_id"
    )
    SELECT jsonb_build_object(
        'approved', (SELECT count(*) FROM "mine"),
        'one_character', COALESCE((SELECT max(c."edits") FROM "on_characters" c), 0),
        'characters', (SELECT count(*) FROM "on_characters"),
        'all_characters', (SELECT count(*) FROM "public"."site_pages" sp WHERE sp."category" = 'Characters'),
        'frame_data_edits', (SELECT count(*) FROM "mine" m WHERE m."parts" && ARRAY['move']),
        'combo_edits', (SELECT count(*) FROM "mine" m WHERE m."parts" && ARRAY['comboGroup', 'comboTable', 'comboIntro']),
        'changelog_edits', (SELECT count(*) FROM "mine" m WHERE m."parts" && ARRAY['changelog']),
        'edit_days', (SELECT count(DISTINCT (m."created_at" AT TIME ZONE 'UTC')::date) FROM "mine" m),
        'posts', (SELECT count(*) FROM "public"."page_discussions" pd
                  WHERE pd."author_id" = "target" AND pd."status" = 'visible'),
        'threads', (SELECT count(*) FROM "public"."forum_threads" ft
                    WHERE ft."author_id" = "target" AND ft."source" = 'site' AND ft."status" = 'visible'),
        'days_on_site', COALESCE((SELECT floor(extract(epoch FROM now() - au."created_at") / 86400)::bigint
                                  FROM "auth"."users" au WHERE au."id" = "target"), 0)
    );
$$;

ALTER FUNCTION "public"."badge_counts"(uuid) OWNER TO "postgres";
REVOKE ALL ON FUNCTION "public"."badge_counts"(uuid) FROM PUBLIC, "anon", "authenticated";

-- =========================================================================
-- 2. The names
-- =========================================================================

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
        WHEN 'master-of-all' THEN 'Master of all'
        WHEN 'first-responder' THEN 'First Responder'
        WHEN 'frame-data' THEN 'Frame Data''er'
        WHEN 'combo-page' THEN 'Combo Page (Funny since 2026)'
        WHEN 'historian' THEN 'Historian'
        WHEN 'hello-world' THEN 'Hello World!'
        WHEN 'regular' THEN 'Regular'
        WHEN 'chatterbox' THEN 'Chatterbox'
        WHEN 'yapper' THEN 'Yapper'
        WHEN 'stylist' THEN 'Stylist'
        WHEN 'supplier' THEN 'Supplier'
        WHEN 'page-expert' THEN 'Page Expert'
        WHEN 'one-year-in' THEN 'One Year In'
        WHEN 'dedicated' THEN 'Dedicated'
        WHEN 'devoted' THEN 'Devoted'
        WHEN 'boomcat-editor' THEN 'Boomcat Editor'
        WHEN 'star-editor' THEN 'Star Editor'
        WHEN 'certified-editor' THEN 'Certified Editor'
        WHEN 'goat' THEN 'GOAT'
    END || COALESCE((
        SELECT ' (' || sp."name" || ')' FROM "public"."site_pages" sp
        WHERE sp."page_id" = NULLIF(split_part("badge", ':', 2), '')
    ), '');
$$;

-- =========================================================================
-- 3. Giving every badge a person has counted up
-- =========================================================================
--
-- Kept under its old name, which the approval trigger and add_game_update() call: it
-- gives every badge the database counts for, not only the ones earned by editing.
-- Counting again changes nothing, so it can run as often as it likes.
CREATE OR REPLACE FUNCTION "public"."award_edit_badges"("target" uuid)
RETURNS void
LANGUAGE "plpgsql"
SET "search_path" TO 'public'
AS $$
DECLARE
    "counts" jsonb;
    "rank" text;
    "earned" text[];
    "held" text[];
    "old_rank" text;
BEGIN
    -- A viewer is soft-banned, the line the profile's own policies draw.
    IF EXISTS (SELECT 1 FROM "public"."user_roles" ur
               WHERE ur."user_id" = "target" AND ur."role" = 'viewer') THEN
        RETURN;
    END IF;

    -- Locked before anything is counted, so two at once are counted one after the other
    -- and cannot both give the same badge.
    INSERT INTO "public"."user_profiles" ("user_id") VALUES ("target") ON CONFLICT ("user_id") DO NOTHING;
    SELECT up."badges" INTO "held" FROM "public"."user_profiles" up
    WHERE up."user_id" = "target" FOR UPDATE;

    "counts" := "public"."badge_counts"("target");
    "rank" := "public"."edit_rank"(("counts"->>'approved')::bigint);

    SELECT ARRAY_REMOVE(ARRAY["rank"], NULL)
        || ARRAY(SELECT 'specialist:' || c."page_id" FROM (
                     SELECT pr."page_id", count(*) AS "edits"
                     FROM "public"."pending_revisions" pr
                     JOIN "public"."site_pages" sp ON sp."page_id" = pr."page_id" AND sp."category" = 'Characters'
                     WHERE pr."author_id" = "target" AND pr."status" = 'approved'
                     GROUP BY pr."page_id") c
                 WHERE c."edits" >= 40 ORDER BY c."edits" DESC, c."page_id")
        -- Each counted badge and the number that earns it.
        || ARRAY(SELECT g."id" FROM (VALUES
                     (1, 'jack-of-all-trades', 'characters', 12),
                     (2, 'frame-data', 'frame_data_edits', 10),
                     (3, 'combo-page', 'combo_edits', 10),
                     (4, 'historian', 'changelog_edits', 10),
                     (5, 'hello-world', 'posts', 1),
                     (6, 'regular', 'posts', 10),
                     (7, 'chatterbox', 'posts', 100),
                     (8, 'yapper', 'threads', 1),
                     (9, 'dedicated', 'edit_days', 7),
                     (10, 'devoted', 'edit_days', 30),
                     (11, 'one-year-in', 'days_on_site', 365)
                 ) AS g("n", "id", "count", "goal")
                 WHERE ("counts"->>g."count")::bigint >= g."goal" ORDER BY g."n")
        || CASE WHEN ("counts"->>'all_characters')::bigint > 0
                 AND ("counts"->>'characters')::bigint >= ("counts"->>'all_characters')::bigint
                THEN ARRAY['master-of-all'] ELSE '{}'::text[] END
        || CASE WHEN EXISTS (
                    SELECT 1 FROM "public"."pending_revisions" pr
                    JOIN "public"."game_updates" gu
                      ON pr."created_at" >= gu."released_at"
                     AND pr."created_at" < gu."released_at" + interval '24 hours'
                    WHERE pr."author_id" = "target" AND pr."status" = 'approved')
                THEN ARRAY['first-responder'] ELSE '{}'::text[] END
        || CASE WHEN EXISTS (
                    SELECT 1 FROM "public"."shared_styles" ss
                    JOIN "public"."forum_threads" ft ON ft."id" = ss."thread_id"
                    WHERE ft."author_id" = "target" AND ss."status" = 'live')
                THEN ARRAY['stylist'] ELSE '{}'::text[] END
        -- The one count that reads every page, so not again once held.
        || CASE WHEN NOT ('supplier' = ANY (COALESCE("held", '{}'))) AND EXISTS (
                    SELECT 1 FROM "public"."media_uploads" mu
                    WHERE mu."uploaded_by" = "target"
                      AND EXISTS (SELECT 1 FROM "public"."page_data" live
                                  WHERE strpos(COALESCE(live."desc_data"::text, '') || COALESCE(live."frame_data"::text, ''), mu."path") > 0))
                THEN ARRAY['supplier'] ELSE '{}'::text[] END
        || CASE WHEN EXISTS (SELECT 1 FROM "public"."page_experts" pe WHERE pe."user_id" = "target")
                THEN ARRAY['page-expert'] ELSE '{}'::text[] END
      INTO "earned";

    -- The rank is first, so give_badges() puts it where the old one was.
    SELECT h."id" INTO "old_rank" FROM unnest("held") AS h("id")
    WHERE "rank" IS NOT NULL AND h."id" LIKE 'rank-%' AND h."id" <> "rank" LIMIT 1;

    PERFORM "public"."give_badges"(
        "target",
        ARRAY(SELECT e."id" FROM unnest("earned") WITH ORDINALITY AS e("id", "n")
              WHERE NOT (e."id" = ANY ("held")) ORDER BY e."n"),
        "old_rank");
END;
$$;

REVOKE ALL ON FUNCTION "public"."badge_name"(text) FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."award_edit_badges"(uuid) FROM PUBLIC, "anon", "authenticated";

-- =========================================================================
-- 4. The moments that give them
-- =========================================================================
--
-- SECURITY DEFINER: the person acting may not write the profile of the one who earns.

-- An approval: its author, and whoever uploaded a file it puts on a page.
CREATE OR REPLACE FUNCTION "public"."award_badges_on_approval"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
    "uploader" uuid;
    "changed" text := COALESCE(NEW.desc_data::text, '') || COALESCE(NEW.frame_data::text, '') || COALESCE(NEW.delta_payload::text, '');
BEGIN
    BEGIN
        PERFORM "public"."award_edit_badges"(NEW.author_id);
        FOR "uploader" IN
            SELECT DISTINCT mu."uploaded_by" FROM "public"."media_uploads" mu
            WHERE mu."uploaded_by" IS NOT NULL AND mu."uploaded_by" IS DISTINCT FROM NEW.author_id
              AND strpos("changed", mu."path") > 0
        LOOP
            PERFORM "public"."award_edit_badges"("uploader");
        END LOOP;
    EXCEPTION WHEN OTHERS THEN
        RAISE WARNING 'Badges not given for revision %: % (%)', NEW.id, SQLERRM, SQLSTATE;
    END;
    RETURN NULL;
END;
$$;

-- A post or a Forum thread: its author. Both tables name them author_id.
CREATE OR REPLACE FUNCTION "public"."award_badges_to_author"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
BEGIN
    BEGIN
        PERFORM "public"."award_edit_badges"(NEW.author_id);
    EXCEPTION WHEN OTHERS THEN
        RAISE WARNING 'Badges not given for % %: % (%)', TG_TABLE_NAME, NEW.id, SQLERRM, SQLSTATE;
    END;
    RETURN NULL;
END;
$$;

-- A style going live: the author of its Forum thread.
CREATE OR REPLACE FUNCTION "public"."award_badges_on_style"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
BEGIN
    BEGIN
        PERFORM "public"."award_edit_badges"(ft."author_id")
        FROM "public"."forum_threads" ft
        WHERE ft."id" = NEW.thread_id AND ft."author_id" IS NOT NULL;
    EXCEPTION WHEN OTHERS THEN
        RAISE WARNING 'Badges not given for style %: % (%)', NEW.id, SQLERRM, SQLSTATE;
    END;
    RETURN NULL;
END;
$$;

-- Made a page expert: them.
CREATE OR REPLACE FUNCTION "public"."award_badges_on_expert"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
BEGIN
    BEGIN
        PERFORM "public"."award_edit_badges"(NEW.user_id);
    EXCEPTION WHEN OTHERS THEN
        RAISE WARNING 'Badges not given for page expert %: % (%)', NEW.user_id, SQLERRM, SQLSTATE;
    END;
    RETURN NULL;
END;
$$;

ALTER FUNCTION "public"."award_badges_to_author"() OWNER TO "postgres";
ALTER FUNCTION "public"."award_badges_on_style"() OWNER TO "postgres";
ALTER FUNCTION "public"."award_badges_on_expert"() OWNER TO "postgres";

REVOKE ALL ON FUNCTION "public"."award_badges_on_approval"() FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."award_badges_on_approval"() FROM "anon";
REVOKE ALL ON FUNCTION "public"."award_badges_on_approval"() FROM "authenticated";
REVOKE ALL ON FUNCTION "public"."award_badges_to_author"() FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."award_badges_to_author"() FROM "anon";
REVOKE ALL ON FUNCTION "public"."award_badges_to_author"() FROM "authenticated";
REVOKE ALL ON FUNCTION "public"."award_badges_on_style"() FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."award_badges_on_style"() FROM "anon";
REVOKE ALL ON FUNCTION "public"."award_badges_on_style"() FROM "authenticated";
REVOKE ALL ON FUNCTION "public"."award_badges_on_expert"() FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."award_badges_on_expert"() FROM "anon";
REVOKE ALL ON FUNCTION "public"."award_badges_on_expert"() FROM "authenticated";

DROP TRIGGER IF EXISTS "award_badges_on_post" ON "public"."page_discussions";
CREATE TRIGGER "award_badges_on_post"
    AFTER INSERT ON "public"."page_discussions"
    FOR EACH ROW
    WHEN (NEW.author_id IS NOT NULL AND NEW.status = 'visible')
    EXECUTE FUNCTION "public"."award_badges_to_author"();

DROP TRIGGER IF EXISTS "award_badges_on_thread" ON "public"."forum_threads";
CREATE TRIGGER "award_badges_on_thread"
    AFTER INSERT ON "public"."forum_threads"
    FOR EACH ROW
    WHEN (NEW.author_id IS NOT NULL AND NEW.source = 'site' AND NEW.status = 'visible')
    EXECUTE FUNCTION "public"."award_badges_to_author"();

DROP TRIGGER IF EXISTS "award_badges_on_style" ON "public"."shared_styles";
CREATE TRIGGER "award_badges_on_style"
    AFTER INSERT OR UPDATE OF "status" ON "public"."shared_styles"
    FOR EACH ROW
    WHEN (NEW.status = 'live')
    EXECUTE FUNCTION "public"."award_badges_on_style"();

DROP TRIGGER IF EXISTS "award_badges_on_expert" ON "public"."page_experts";
CREATE TRIGGER "award_badges_on_expert"
    AFTER INSERT ON "public"."page_experts"
    FOR EACH ROW
    EXECUTE FUNCTION "public"."award_badges_on_expert"();

-- =========================================================================
-- 5. The site asks: the caller's own
-- =========================================================================

-- Once a day for whoever is signed in (site_account.js).
CREATE OR REPLACE FUNCTION "public"."check_my_badges"()
RETURNS void
LANGUAGE "plpgsql" SECURITY DEFINER
SET "search_path" TO 'public'
AS $$
BEGIN
    IF "auth"."uid"() IS NULL THEN
        RAISE EXCEPTION 'Permission denied: sign in to be given badges.' USING ERRCODE = '42501';
    END IF;
    PERFORM "public"."award_edit_badges"("auth"."uid"());
END;
$$;

-- SECURITY DEFINER now: the days since an account was made are in auth.users. It hands
-- out the caller's own counts only.
CREATE OR REPLACE FUNCTION "public"."my_badge_progress"()
RETURNS jsonb
LANGUAGE "plpgsql" STABLE SECURITY DEFINER
SET "search_path" TO 'public'
AS $$
BEGIN
    IF "auth"."uid"() IS NULL THEN
        RAISE EXCEPTION 'Permission denied: sign in to see your badges.' USING ERRCODE = '42501';
    END IF;
    IF "public"."get_my_role"() IS NOT DISTINCT FROM 'viewer' THEN
        RETURN NULL;
    END IF;
    RETURN "public"."badge_counts"("auth"."uid"());
END;
$$;

ALTER FUNCTION "public"."check_my_badges"() OWNER TO "postgres";
ALTER FUNCTION "public"."my_badge_progress"() OWNER TO "postgres";

REVOKE ALL ON FUNCTION "public"."check_my_badges"() FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."check_my_badges"() FROM "anon";
GRANT EXECUTE ON FUNCTION "public"."check_my_badges"() TO "authenticated";

REVOKE ALL ON FUNCTION "public"."my_badge_progress"() FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."my_badge_progress"() FROM "anon";
GRANT EXECUTE ON FUNCTION "public"."my_badge_progress"() TO "authenticated";

-- =========================================================================
-- 6. What everyone has already done
-- =========================================================================
--
-- Everyone with an approved edit, a visible post, a Forum thread, a live style, a page
-- they are expert of or an upload is counted, with one inbox message naming what they
-- got. A preview has none of these, so this loop does nothing there.
DO $$
DECLARE
    "person" uuid;
BEGIN
    FOR "person" IN
        SELECT pr."author_id" FROM "public"."pending_revisions" pr WHERE pr."status" = 'approved' AND pr."author_id" IS NOT NULL
        UNION SELECT pd."author_id" FROM "public"."page_discussions" pd WHERE pd."status" = 'visible' AND pd."author_id" IS NOT NULL
        UNION SELECT ft."author_id" FROM "public"."forum_threads" ft WHERE ft."source" = 'site' AND ft."author_id" IS NOT NULL
        UNION SELECT pe."user_id" FROM "public"."page_experts" pe
        UNION SELECT mu."uploaded_by" FROM "public"."media_uploads" mu WHERE mu."uploaded_by" IS NOT NULL
    LOOP
        PERFORM "public"."award_edit_badges"("person");
    END LOOP;
END $$;
