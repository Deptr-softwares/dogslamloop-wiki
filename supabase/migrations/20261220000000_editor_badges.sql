-- Badges for editors, the votes that give some of them, and the Users tab's search
-- (v1.4, batch 9).
--
-- THE BADGES
--
-- user_profiles.badges stays the list of ids a person holds (20261023000000). An id
-- can name a page after a colon, 'specialist:salaryman', for the ones earned on a page.
--
--   given by the database when an edit is approved (award_edit_badges):
--     rank-novice ... rank-virtuoso   1, 10, 50, 100, 250, 500, 1,000 approved edits;
--                                     only the highest is held
--     specialist:<page>               40 approved edits on one character
--     jack-of-all-trades              approved edits on 12 characters
--     first-responder                 an approved edit uploaded within 24 hours of a
--                                     game update in game_updates
--   given by a vote of the review team (badge_votes):
--     boomcat-editor:<page>, star-editor:<page>, certified-editor:<page>, goat
--
-- What an id looks like is the client's catalog, window.SITE_BADGES in
-- js/utility/user_badges.js. The ids, their names and the seven numbers are in both
-- places and must agree (tests/user-badges.spec.js).
--
-- WHO MAY WRITE WHAT
--
-- Nobody writes badges, badge_votes or game_updates directly: the tables carry no
-- write grant, and each RPC below checks its caller. The vote's rules (the score it
-- needs, nobody on their own badge) are checked here, not only by the page's buttons.

-- =========================================================================
-- 1. Which badges a person shows beside their name
-- =========================================================================
--
-- Three at most. NULL means they have not picked, and the site shows the first three.
-- The profile lists every badge that is not hidden.

ALTER TABLE "public"."user_profiles"
    ADD COLUMN IF NOT EXISTS "shown_badges" text[];

ALTER TABLE "public"."user_profiles"
    ADD CONSTRAINT "user_profiles_shown_badges_held"
    CHECK ("shown_badges" <@ "badges" AND "cardinality"("shown_badges") <= 3);

COMMENT ON COLUMN "public"."user_profiles"."badges" IS
    'Badge ids held, in the order they came. Written only by award_edit_badges() and the badge votes; people have no column grant on it.';
COMMENT ON COLUMN "public"."user_profiles"."shown_badges" IS
    'The badges beside their name, three at most. NULL until they pick, and the site then shows the first three.';

-- UPDATE only, for hidden_badges' reason (20261023000000): a new row holds no badges.
GRANT UPDATE ("shown_badges") ON TABLE "public"."user_profiles" TO "authenticated";

-- =========================================================================
-- 2. Game updates
-- =========================================================================

CREATE TABLE IF NOT EXISTS "public"."game_updates" (
    "id" uuid DEFAULT gen_random_uuid() NOT NULL,
    "version" text NOT NULL,
    "released_at" timestamptz NOT NULL,
    "added_by" uuid,
    "created_at" timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT "game_updates_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "game_updates_version_length" CHECK (char_length("version") BETWEEN 1 AND 40),
    CONSTRAINT "game_updates_added_by_fkey" FOREIGN KEY ("added_by")
        REFERENCES "auth"."users"("id") ON DELETE SET NULL
);

ALTER TABLE "public"."game_updates" OWNER TO "postgres";
ALTER TABLE "public"."game_updates" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Staff can read game updates" ON "public"."game_updates"
    FOR SELECT TO "authenticated"
    USING ("public"."is_staff"());

-- Named, because an older project hands every new table to both roles by itself.
REVOKE ALL ON TABLE "public"."game_updates" FROM "anon";
REVOKE ALL ON TABLE "public"."game_updates" FROM "authenticated";
GRANT SELECT ON TABLE "public"."game_updates" TO "authenticated";

COMMENT ON TABLE "public"."game_updates" IS
    'Major game updates and when they came out, for the First Responder badge. Added in the Overseer by an admin or the owner.';

-- =========================================================================
-- 3. Badge votes
-- =========================================================================

CREATE TABLE IF NOT EXISTS "public"."badge_votes" (
    "id" uuid DEFAULT gen_random_uuid() NOT NULL,
    "user_id" uuid NOT NULL,
    -- The whole id, page and all: 'boomcat-editor:salaryman'.
    "badge" text NOT NULL,
    "status" text NOT NULL DEFAULT 'open',
    "supporters" uuid[] NOT NULL DEFAULT '{}',
    "opposers" uuid[] NOT NULL DEFAULT '{}',
    -- [{ author_id, text, at }]. An id, not a name: a deleted account's name goes with it.
    "chat" jsonb NOT NULL DEFAULT '[]'::jsonb,
    "opened_by" uuid,
    "created_at" timestamptz NOT NULL DEFAULT now(),
    "closed_by" uuid,
    "closed_at" timestamptz,
    CONSTRAINT "badge_votes_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "badge_votes_status_check" CHECK ("status" = ANY (ARRAY['open'::text, 'given'::text, 'declined'::text])),
    -- CASCADE: the votes about a person go with their account, and must never stop it
    -- being deleted.
    CONSTRAINT "badge_votes_user_fkey" FOREIGN KEY ("user_id")
        REFERENCES "auth"."users"("id") ON DELETE CASCADE,
    CONSTRAINT "badge_votes_opened_by_fkey" FOREIGN KEY ("opened_by")
        REFERENCES "auth"."users"("id") ON DELETE SET NULL,
    CONSTRAINT "badge_votes_closed_by_fkey" FOREIGN KEY ("closed_by")
        REFERENCES "auth"."users"("id") ON DELETE SET NULL
);

ALTER TABLE "public"."badge_votes" OWNER TO "postgres";

-- One vote at a time on one badge for one person.
CREATE UNIQUE INDEX IF NOT EXISTS "badge_votes_one_open_idx"
    ON "public"."badge_votes" ("user_id", "badge") WHERE ("status" = 'open');

ALTER TABLE "public"."badge_votes" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Staff can read badge votes" ON "public"."badge_votes"
    FOR SELECT TO "authenticated"
    USING ("public"."is_staff"());

REVOKE ALL ON TABLE "public"."badge_votes" FROM "anon";
REVOKE ALL ON TABLE "public"."badge_votes" FROM "authenticated";
GRANT SELECT ON TABLE "public"."badge_votes" TO "authenticated";

COMMENT ON TABLE "public"."badge_votes" IS
    'The review team''s votes on giving somebody a badge. Read by review staff, written only by propose_badge(), vote_on_badge(), post_badge_vote_message(), close_badge_vote().';

-- =========================================================================
-- 4. What the functions below share
-- =========================================================================
--
-- None of these four is callable from the site, and none is SECURITY DEFINER: they run
-- with the rights of the function that calls them, which checked its caller.

-- The rank a number of approved edits earns, NULL for none.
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
        WHEN "approved" >= 10 THEN 'rank-journeyman'
        WHEN "approved" >= 1 THEN 'rank-novice'
    END;
$$;

-- A badge's name as an inbox message says it, with its page: 'Specialist (Salaryman)'.
-- NULL for an id that is not a badge.
CREATE OR REPLACE FUNCTION "public"."badge_name"("badge" text)
RETURNS text
LANGUAGE "sql" STABLE
SET "search_path" TO 'public'
AS $$
    SELECT CASE split_part("badge", ':', 1)
        WHEN 'rank-novice' THEN 'Novice Editor'
        WHEN 'rank-journeyman' THEN 'Journeyman Editor'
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

-- Adds badges to somebody who does not hold them, and tells them in one message.
-- `replaces` is a badge the first of them takes the place of, hidden or picked as that
-- one was: a person who hides their rank still hides it after the next.
CREATE OR REPLACE FUNCTION "public"."give_badges"("target" uuid, "gained" text[], "replaces" text DEFAULT NULL)
RETURNS void
LANGUAGE "plpgsql"
SET "search_path" TO 'public'
AS $$
DECLARE
    "names" text[];
BEGIN
    IF "cardinality"("gained") = 0 THEN
        RETURN;
    END IF;

    INSERT INTO "public"."user_profiles" ("user_id") VALUES ("target") ON CONFLICT ("user_id") DO NOTHING;

    IF "replaces" IS NULL THEN
        UPDATE "public"."user_profiles" up
           SET "badges" = up."badges" || "gained"
         WHERE up."user_id" = "target";
    ELSE
        UPDATE "public"."user_profiles" up
           SET "badges" = array_replace(up."badges", "replaces", "gained"[1]) || "gained"[2:],
               "hidden_badges" = array_replace(up."hidden_badges", "replaces", "gained"[1]),
               "shown_badges" = array_replace(up."shown_badges", "replaces", "gained"[1])
         WHERE up."user_id" = "target";
    END IF;

    SELECT array_agg("public"."badge_name"(g."id") ORDER BY g."n") INTO "names"
    FROM unnest("gained") WITH ORDINALITY AS g("id", "n");

    INSERT INTO "public"."user_notifications" ("user_id", "message")
    VALUES ("target", CASE WHEN "cardinality"("names") = 1
        THEN 'You earned a badge: ' || "names"[1] || '. It is on your profile now.'
        ELSE 'You earned ' || "cardinality"("names") || ' badges: '
            || array_to_string("names"[1:"cardinality"("names") - 1], ', ')
            || ' and ' || "names"["cardinality"("names")] || '. They are on your profile now.'
        END);
END;
$$;

-- Gives somebody every badge their approved edits have earned and they do not hold yet.
-- Counting again changes nothing, so it can run as often as it likes.
CREATE OR REPLACE FUNCTION "public"."award_edit_badges"("target" uuid)
RETURNS void
LANGUAGE "plpgsql"
SET "search_path" TO 'public'
AS $$
DECLARE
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

    -- Locked before anything is counted, so two approvals at once are counted one after
    -- the other and cannot both give the same badge.
    INSERT INTO "public"."user_profiles" ("user_id") VALUES ("target") ON CONFLICT ("user_id") DO NOTHING;
    SELECT up."badges" INTO "held" FROM "public"."user_profiles" up
    WHERE up."user_id" = "target" FOR UPDATE;

    SELECT "public"."edit_rank"(count(*)) INTO "rank"
    FROM "public"."pending_revisions" pr
    WHERE pr."author_id" = "target" AND pr."status" = 'approved';

    IF "rank" IS NULL THEN
        RETURN;
    END IF;

    WITH "on_characters" AS (
        SELECT pr."page_id", count(*) AS "edits"
        FROM "public"."pending_revisions" pr
        JOIN "public"."site_pages" sp ON sp."page_id" = pr."page_id" AND sp."category" = 'Characters'
        WHERE pr."author_id" = "target" AND pr."status" = 'approved'
        GROUP BY pr."page_id"
    )
    SELECT ARRAY["rank"]
        || ARRAY(SELECT 'specialist:' || c."page_id" FROM "on_characters" c
                 WHERE c."edits" >= 40 ORDER BY c."edits" DESC, c."page_id")
        || CASE WHEN (SELECT count(*) FROM "on_characters") >= 12
                THEN ARRAY['jack-of-all-trades'] ELSE '{}'::text[] END
        || CASE WHEN EXISTS (
                    SELECT 1 FROM "public"."pending_revisions" pr
                    JOIN "public"."game_updates" gu
                      ON pr."created_at" >= gu."released_at"
                     AND pr."created_at" < gu."released_at" + interval '24 hours'
                    WHERE pr."author_id" = "target" AND pr."status" = 'approved')
                THEN ARRAY['first-responder'] ELSE '{}'::text[] END
      INTO "earned";

    SELECT h."id" INTO "old_rank" FROM unnest("held") AS h("id")
    WHERE h."id" LIKE 'rank-%' AND h."id" <> "rank" LIMIT 1;

    PERFORM "public"."give_badges"(
        "target",
        ARRAY(SELECT e."id" FROM unnest("earned") WITH ORDINALITY AS e("id", "n")
              WHERE NOT (e."id" = ANY ("held")) ORDER BY e."n"),
        "old_rank");
END;
$$;

-- Takes a badge off somebody, from all three lists at once: a hidden or picked badge is
-- always one they hold.
CREATE OR REPLACE FUNCTION "public"."drop_badge"("target" uuid, "badge" text)
RETURNS void
LANGUAGE "sql"
SET "search_path" TO 'public'
AS $$
    UPDATE "public"."user_profiles" up
       SET "badges" = array_remove(up."badges", "badge"),
           "hidden_badges" = array_remove(up."hidden_badges", "badge"),
           "shown_badges" = array_remove(up."shown_badges", "badge")
     WHERE up."user_id" = "target";
$$;

ALTER FUNCTION "public"."edit_rank"(bigint) OWNER TO "postgres";
ALTER FUNCTION "public"."badge_name"(text) OWNER TO "postgres";
ALTER FUNCTION "public"."give_badges"(uuid, text[], text) OWNER TO "postgres";
ALTER FUNCTION "public"."award_edit_badges"(uuid) OWNER TO "postgres";
ALTER FUNCTION "public"."drop_badge"(uuid, text) OWNER TO "postgres";

REVOKE ALL ON FUNCTION "public"."edit_rank"(bigint) FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."badge_name"(text) FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."give_badges"(uuid, text[], text) FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."award_edit_badges"(uuid) FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."drop_badge"(uuid, text) FROM PUBLIC, "anon", "authenticated";

-- =========================================================================
-- 5. An approval gives the badges it earns
-- =========================================================================
--
-- SECURITY DEFINER: the reviewer who approves may not write the author's profile.
--
-- A problem here is a warning, never an error. The page is already live by the time the
-- submission is marked approved (js/overseer/admin-actions.js), so failing this write
-- would leave a merged edit sitting in the queue. The next approval counts again.
CREATE OR REPLACE FUNCTION "public"."award_badges_on_approval"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
BEGIN
    BEGIN
        PERFORM "public"."award_edit_badges"(NEW.author_id);
    EXCEPTION WHEN OTHERS THEN
        RAISE WARNING 'Badges not given for revision %: % (%)', NEW.id, SQLERRM, SQLSTATE;
    END;
    RETURN NULL;
END;
$$;

ALTER FUNCTION "public"."award_badges_on_approval"() OWNER TO "postgres";

REVOKE ALL ON FUNCTION "public"."award_badges_on_approval"() FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."award_badges_on_approval"() FROM "anon";
REVOKE ALL ON FUNCTION "public"."award_badges_on_approval"() FROM "authenticated";

DROP TRIGGER IF EXISTS "award_badges_on_approval" ON "public"."pending_revisions";
CREATE TRIGGER "award_badges_on_approval"
    AFTER UPDATE OF "status" ON "public"."pending_revisions"
    FOR EACH ROW
    WHEN (NEW.status = 'approved' AND OLD.status IS DISTINCT FROM 'approved' AND NEW.author_id IS NOT NULL)
    EXECUTE FUNCTION "public"."award_badges_on_approval"();

-- =========================================================================
-- 6. Adding and removing a game update: an admin or the owner
-- =========================================================================

CREATE OR REPLACE FUNCTION "public"."add_game_update"("update_version" text, "update_released_at" timestamptz)
RETURNS uuid
LANGUAGE "plpgsql" SECURITY DEFINER
SET "search_path" TO 'public'
AS $$
DECLARE
    "new_id" uuid;
    "clean_version" text := btrim(COALESCE("update_version", ''));
    "editor" uuid;
BEGIN
    IF "public"."role_rank"("public"."get_my_role"()) < "public"."role_rank"('admin') THEN
        RAISE EXCEPTION 'Permission denied: only an admin or the owner may add a game update.'
            USING ERRCODE = '42501';
    END IF;

    IF char_length("clean_version") NOT BETWEEN 1 AND 40 THEN
        RAISE EXCEPTION 'Give the version a name of 1 to 40 characters.' USING ERRCODE = '22023';
    END IF;
    IF "update_released_at" IS NULL OR "update_released_at" > now() THEN
        RAISE EXCEPTION 'Give the time it came out. It cannot be in the future.' USING ERRCODE = '22023';
    END IF;

    INSERT INTO "public"."game_updates" ("version", "released_at", "added_by")
    VALUES ("clean_version", "update_released_at", "auth"."uid"())
    RETURNING "id" INTO "new_id";

    -- Edits already approved count too, so an older update can be added later.
    FOR "editor" IN
        SELECT DISTINCT pr."author_id" FROM "public"."pending_revisions" pr
        WHERE pr."status" = 'approved' AND pr."author_id" IS NOT NULL
          AND pr."created_at" >= "update_released_at"
          AND pr."created_at" < "update_released_at" + interval '24 hours'
    LOOP
        PERFORM "public"."award_edit_badges"("editor");
    END LOOP;

    RETURN "new_id";
END;
$$;

-- A date entered wrongly gives the badge to the wrong people, so removing the update
-- takes it back from everyone no other update covers.
CREATE OR REPLACE FUNCTION "public"."remove_game_update"("update_id" uuid)
RETURNS void
LANGUAGE "plpgsql" SECURITY DEFINER
SET "search_path" TO 'public'
AS $$
BEGIN
    IF "public"."role_rank"("public"."get_my_role"()) < "public"."role_rank"('admin') THEN
        RAISE EXCEPTION 'Permission denied: only an admin or the owner may remove a game update.'
            USING ERRCODE = '42501';
    END IF;

    DELETE FROM "public"."game_updates" gu WHERE gu."id" = "update_id";

    PERFORM "public"."drop_badge"(up."user_id", 'first-responder')
    FROM "public"."user_profiles" up
    WHERE 'first-responder' = ANY (up."badges")
      AND NOT EXISTS (
          SELECT 1 FROM "public"."pending_revisions" pr
          JOIN "public"."game_updates" gu
            ON pr."created_at" >= gu."released_at"
           AND pr."created_at" < gu."released_at" + interval '24 hours'
          WHERE pr."author_id" = up."user_id" AND pr."status" = 'approved');
END;
$$;

-- =========================================================================
-- 7. The votes: review staff
-- =========================================================================

-- Closes an open vote, and gives the badge when it passed. Not callable from the site.
CREATE OR REPLACE FUNCTION "public"."settle_badge_vote"("vote_id" uuid, "passed" boolean)
RETURNS void
LANGUAGE "plpgsql"
SET "search_path" TO 'public'
AS $$
DECLARE
    "vote" record;
BEGIN
    UPDATE "public"."badge_votes" bv
       SET "status" = CASE WHEN "passed" THEN 'given' ELSE 'declined' END,
           "closed_at" = now(),
           "closed_by" = "auth"."uid"()
     WHERE bv."id" = "vote_id"
    RETURNING bv."user_id", bv."badge" INTO "vote";

    IF "passed" AND NOT EXISTS (
        SELECT 1 FROM "public"."user_profiles" up
        WHERE up."user_id" = "vote"."user_id" AND "vote"."badge" = ANY (up."badges")
    ) THEN
        PERFORM "public"."give_badges"("vote"."user_id", ARRAY["vote"."badge"]);
    END IF;
END;
$$;

-- Opens a vote. Whoever opens it supports it.
CREATE OR REPLACE FUNCTION "public"."propose_badge"("target_user_id" uuid, "badge_id" text, "reason" text DEFAULT '')
RETURNS uuid
LANGUAGE "plpgsql" SECURITY DEFINER
SET "search_path" TO 'public'
AS $$
DECLARE
    "caller" uuid := "auth"."uid"();
    "kind" text := split_part(COALESCE("badge_id", ''), ':', 1);
    "page" text := NULLIF(split_part(COALESCE("badge_id", ''), ':', 2), '');
    "needs" text;
    "clean_reason" text := btrim(COALESCE("reason", ''));
    "new_id" uuid;
BEGIN
    IF NOT "public"."is_staff"() THEN
        RAISE EXCEPTION 'Permission denied: only review staff may propose a badge.'
            USING ERRCODE = '42501';
    END IF;
    IF "target_user_id" IS NOT DISTINCT FROM "caller" THEN
        RAISE EXCEPTION 'You cannot propose a badge for yourself.' USING ERRCODE = '42501';
    END IF;

    -- The page badge an editor badge goes with.
    "needs" := CASE "kind"
        WHEN 'boomcat-editor' THEN 'boomcat'
        WHEN 'star-editor' THEN 'incredible'
        WHEN 'certified-editor' THEN 'certified'
    END;
    IF "needs" IS NULL AND "badge_id" IS DISTINCT FROM 'goat' THEN
        RAISE EXCEPTION 'That badge is not given by a vote.' USING ERRCODE = '22023';
    END IF;
    IF "needs" IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM "public"."page_data" pd
        WHERE pd."page_id" = "page" AND "badge_id" = "kind" || ':' || "page"
          AND pd."desc_data"->'pageBadges'->>'quality' = "needs"
    ) THEN
        RAISE EXCEPTION 'That page does not have the badge this one goes with.' USING ERRCODE = '22023';
    END IF;

    IF NOT EXISTS (SELECT 1 FROM "auth"."users" au WHERE au."id" = "target_user_id") THEN
        RAISE EXCEPTION 'No such account.' USING ERRCODE = 'P0002';
    END IF;
    IF EXISTS (SELECT 1 FROM "public"."user_roles" ur
               WHERE ur."user_id" = "target_user_id" AND ur."role" = 'viewer') THEN
        RAISE EXCEPTION 'This account is banned from contributing.' USING ERRCODE = '22023';
    END IF;
    IF EXISTS (SELECT 1 FROM "public"."user_profiles" up
               WHERE up."user_id" = "target_user_id" AND "badge_id" = ANY (up."badges")) THEN
        RAISE EXCEPTION 'They already have this badge.' USING ERRCODE = '22023';
    END IF;
    IF EXISTS (SELECT 1 FROM "public"."badge_votes" bv
               WHERE bv."user_id" = "target_user_id" AND bv."badge" = "badge_id" AND bv."status" = 'open') THEN
        RAISE EXCEPTION 'A vote on this badge is already open for them.' USING ERRCODE = '22023';
    END IF;
    IF char_length("clean_reason") > 2000 THEN
        RAISE EXCEPTION 'A message is limited to 2000 characters.' USING ERRCODE = '22023';
    END IF;

    INSERT INTO "public"."badge_votes" ("user_id", "badge", "opened_by", "supporters", "chat")
    VALUES ("target_user_id", "badge_id", "caller", ARRAY["caller"],
        CASE WHEN "clean_reason" = '' THEN '[]'::jsonb
             ELSE jsonb_build_array(jsonb_build_object('author_id', "caller", 'text', "clean_reason", 'at', now())) END)
    RETURNING "id" INTO "new_id";

    RETURN "new_id";
END;
$$;

-- 'support', 'oppose', or 'none' to take a vote back. Returns the vote's status: a net
-- score of +2 gives the badge and -2 closes the vote, the scores an ordinary editor's
-- submission needs.
CREATE OR REPLACE FUNCTION "public"."vote_on_badge"("vote_id" uuid, "choice" text)
RETURNS text
LANGUAGE "plpgsql" SECURITY DEFINER
SET "search_path" TO 'public'
AS $$
DECLARE
    "caller" uuid := "auth"."uid"();
    "vote" record;
    "net" integer;
BEGIN
    IF NOT "public"."is_staff"() THEN
        RAISE EXCEPTION 'Permission denied: only review staff may vote on a badge.'
            USING ERRCODE = '42501';
    END IF;
    IF "choice" IS NULL OR NOT ("choice" = ANY (ARRAY['support', 'oppose', 'none'])) THEN
        RAISE EXCEPTION 'No such vote.' USING ERRCODE = '22023';
    END IF;

    -- Locked, so two votes at once are counted one after the other.
    SELECT bv."user_id", bv."status" INTO "vote"
    FROM "public"."badge_votes" bv WHERE bv."id" = "vote_id" FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'No such vote.' USING ERRCODE = 'P0002';
    END IF;
    IF "vote"."user_id" IS NOT DISTINCT FROM "caller" THEN
        RAISE EXCEPTION 'You cannot vote on your own badge.' USING ERRCODE = '42501';
    END IF;
    IF "vote"."status" <> 'open' THEN
        RAISE EXCEPTION 'This vote is closed.' USING ERRCODE = '22023';
    END IF;

    UPDATE "public"."badge_votes" bv
       SET "supporters" = array_remove(bv."supporters", "caller")
               || CASE WHEN "choice" = 'support' THEN ARRAY["caller"] ELSE '{}'::uuid[] END,
           "opposers" = array_remove(bv."opposers", "caller")
               || CASE WHEN "choice" = 'oppose' THEN ARRAY["caller"] ELSE '{}'::uuid[] END
     WHERE bv."id" = "vote_id"
    RETURNING "cardinality"(bv."supporters") - "cardinality"(bv."opposers") INTO "net";

    IF "net" >= 2 OR "net" <= -2 THEN
        PERFORM "public"."settle_badge_vote"("vote_id", "net" >= 2);
    END IF;

    RETURN (SELECT bv."status" FROM "public"."badge_votes" bv WHERE bv."id" = "vote_id");
END;
$$;

-- An admin or the owner gives or declines without waiting for the score.
CREATE OR REPLACE FUNCTION "public"."close_badge_vote"("vote_id" uuid, "give" boolean)
RETURNS void
LANGUAGE "plpgsql" SECURITY DEFINER
SET "search_path" TO 'public'
AS $$
DECLARE
    "vote" record;
BEGIN
    IF "public"."role_rank"("public"."get_my_role"()) < "public"."role_rank"('admin') THEN
        RAISE EXCEPTION 'Permission denied: only an admin or the owner may close a badge vote.'
            USING ERRCODE = '42501';
    END IF;

    SELECT bv."user_id", bv."status" INTO "vote"
    FROM "public"."badge_votes" bv WHERE bv."id" = "vote_id" FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'No such vote.' USING ERRCODE = 'P0002';
    END IF;
    IF "vote"."user_id" IS NOT DISTINCT FROM "auth"."uid"() THEN
        RAISE EXCEPTION 'You cannot decide on your own badge.' USING ERRCODE = '42501';
    END IF;
    IF "vote"."status" <> 'open' THEN
        RAISE EXCEPTION 'This vote is closed.' USING ERRCODE = '22023';
    END IF;

    PERFORM "public"."settle_badge_vote"("vote_id", COALESCE("give", false));
END;
$$;

CREATE OR REPLACE FUNCTION "public"."post_badge_vote_message"("vote_id" uuid, "message_text" text)
RETURNS void
LANGUAGE "plpgsql" SECURITY DEFINER
SET "search_path" TO 'public'
AS $$
DECLARE
    "clean_text" text := btrim(COALESCE("message_text", ''));
BEGIN
    IF NOT "public"."is_staff"() THEN
        RAISE EXCEPTION 'Permission denied: only review staff may post here.'
            USING ERRCODE = '42501';
    END IF;
    IF char_length("clean_text") NOT BETWEEN 1 AND 2000 THEN
        RAISE EXCEPTION 'A message is 1 to 2000 characters.' USING ERRCODE = '22023';
    END IF;

    -- Appended in SQL, so two messages at once both land.
    UPDATE "public"."badge_votes" bv
       SET "chat" = bv."chat" || jsonb_build_array(jsonb_build_object(
               'author_id', "auth"."uid"(), 'text', "clean_text", 'at', now()))
     WHERE bv."id" = "vote_id" AND bv."status" = 'open';
    IF NOT FOUND THEN
        RAISE EXCEPTION 'This vote is closed.' USING ERRCODE = '22023';
    END IF;
END;
$$;

-- Takes back a badge a vote gave. The ones earned by editing come from the edits, so
-- they are not taken back here.
CREATE OR REPLACE FUNCTION "public"."take_back_badge"("target_user_id" uuid, "badge_id" text)
RETURNS void
LANGUAGE "plpgsql" SECURITY DEFINER
SET "search_path" TO 'public'
AS $$
BEGIN
    IF "public"."role_rank"("public"."get_my_role"()) < "public"."role_rank"('admin') THEN
        RAISE EXCEPTION 'Permission denied: only an admin or the owner may take a badge back.'
            USING ERRCODE = '42501';
    END IF;
    IF "badge_id" IS NULL OR NOT (split_part("badge_id", ':', 1)
            = ANY (ARRAY['goat', 'boomcat-editor', 'star-editor', 'certified-editor'])) THEN
        RAISE EXCEPTION 'Only a badge given by a vote can be taken back.' USING ERRCODE = '22023';
    END IF;

    PERFORM "public"."drop_badge"("target_user_id", "badge_id");
END;
$$;

-- =========================================================================
-- 8. Looking an account up: review staff, by display name
-- =========================================================================
--
-- The owner's search_users() returns addresses and matches on them. This one does
-- neither: it matches the name readers see and returns nothing the address could be
-- told from, so typing a whole address finds nobody.
CREATE OR REPLACE FUNCTION "public"."find_users"("search_query" text)
RETURNS TABLE (
    "user_id" uuid,
    "display_name" text,
    "role" text,
    "joined_at" timestamptz,
    "approved" bigint,
    "declined" bigint,
    "waiting" bigint
)
LANGUAGE "plpgsql" STABLE SECURITY DEFINER
SET "search_path" TO 'public'
AS $$
DECLARE
    "needle" text := lower(btrim(COALESCE("search_query", '')));
BEGIN
    IF NOT "public"."is_staff"() THEN
        RAISE EXCEPTION 'Permission denied: only review staff may search accounts.'
            USING ERRCODE = '42501';
    END IF;
    IF char_length("needle") < 2 THEN
        RETURN;
    END IF;

    RETURN QUERY
    WITH "named" AS (
        -- get_public_profiles()'s name, which ends at 'Anonymous' and never at the address.
        SELECT au."id", au."created_at", COALESCE(
            NULLIF(au."raw_user_meta_data"->>'display_name', ''),
            NULLIF(au."raw_user_meta_data"->>'full_name', ''),
            NULLIF(au."raw_user_meta_data"->'custom_claims'->>'global_name', ''),
            NULLIF(au."raw_user_meta_data"->>'user_name', ''),
            'Anonymous')::text AS "name"
        FROM "auth"."users" au
    ), "found" AS (
        SELECT n.* FROM "named" n WHERE position("needle" IN lower(n."name")) > 0
    )
    SELECT f."id", f."name", ur."role", f."created_at",
           count(pr."id") FILTER (WHERE pr."status" = 'approved'),
           count(pr."id") FILTER (WHERE pr."status" = 'rejected'),
           count(pr."id") FILTER (WHERE pr."status" = ANY (ARRAY['pending', 'ticket_open']))
    FROM "found" f
    LEFT JOIN "public"."user_roles" ur ON ur."user_id" = f."id"
    LEFT JOIN "public"."pending_revisions" pr ON pr."author_id" = f."id"
    GROUP BY f."id", f."name", ur."role", f."created_at"
    -- The exact name first, then the ones that start with it, then who edits most.
    ORDER BY (lower(f."name") = "needle") DESC, (position("needle" IN lower(f."name")) = 1) DESC,
             5 DESC, f."created_at"
    LIMIT 25;
END;
$$;

ALTER FUNCTION "public"."add_game_update"(text, timestamptz) OWNER TO "postgres";
ALTER FUNCTION "public"."remove_game_update"(uuid) OWNER TO "postgres";
ALTER FUNCTION "public"."settle_badge_vote"(uuid, boolean) OWNER TO "postgres";
ALTER FUNCTION "public"."propose_badge"(uuid, text, text) OWNER TO "postgres";
ALTER FUNCTION "public"."vote_on_badge"(uuid, text) OWNER TO "postgres";
ALTER FUNCTION "public"."close_badge_vote"(uuid, boolean) OWNER TO "postgres";
ALTER FUNCTION "public"."post_badge_vote_message"(uuid, text) OWNER TO "postgres";
ALTER FUNCTION "public"."take_back_badge"(uuid, text) OWNER TO "postgres";
ALTER FUNCTION "public"."find_users"(text) OWNER TO "postgres";

REVOKE ALL ON FUNCTION "public"."settle_badge_vote"(uuid, boolean) FROM PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."add_game_update"(text, timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."add_game_update"(text, timestamptz) FROM "anon";
GRANT EXECUTE ON FUNCTION "public"."add_game_update"(text, timestamptz) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."remove_game_update"(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."remove_game_update"(uuid) FROM "anon";
GRANT EXECUTE ON FUNCTION "public"."remove_game_update"(uuid) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."propose_badge"(uuid, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."propose_badge"(uuid, text, text) FROM "anon";
GRANT EXECUTE ON FUNCTION "public"."propose_badge"(uuid, text, text) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."vote_on_badge"(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."vote_on_badge"(uuid, text) FROM "anon";
GRANT EXECUTE ON FUNCTION "public"."vote_on_badge"(uuid, text) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."close_badge_vote"(uuid, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."close_badge_vote"(uuid, boolean) FROM "anon";
GRANT EXECUTE ON FUNCTION "public"."close_badge_vote"(uuid, boolean) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."post_badge_vote_message"(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."post_badge_vote_message"(uuid, text) FROM "anon";
GRANT EXECUTE ON FUNCTION "public"."post_badge_vote_message"(uuid, text) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."take_back_badge"(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."take_back_badge"(uuid, text) FROM "anon";
GRANT EXECUTE ON FUNCTION "public"."take_back_badge"(uuid, text) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."find_users"(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."find_users"(text) FROM "anon";
GRANT EXECUTE ON FUNCTION "public"."find_users"(text) TO "authenticated";

-- =========================================================================
-- 9. The public profile says which badges go beside the name
-- =========================================================================
--
-- A new output column changes the function's type, so it is dropped and made again with
-- 20261023000000's body and grants plus the column.
DROP FUNCTION IF EXISTS "public"."get_public_profiles"(uuid[]);

CREATE FUNCTION "public"."get_public_profiles"("target_user_ids" uuid[])
RETURNS TABLE (
    "user_id" uuid,
    "display_name" text,
    "bio" text,
    "flair" text,
    "is_private" boolean,
    "standing" text,
    "joined_at" timestamptz,
    "badges" text[],
    "shown_badges" text[]
)
LANGUAGE "sql" STABLE SECURITY DEFINER
SET "search_path" TO 'public'
AS $$
    SELECT
        au."id",
        COALESCE(
            NULLIF(au."raw_user_meta_data"->>'display_name', ''),
            NULLIF(au."raw_user_meta_data"->>'full_name', ''),
            NULLIF(au."raw_user_meta_data"->'custom_claims'->>'global_name', ''),
            NULLIF(au."raw_user_meta_data"->>'user_name', ''),
            'Anonymous'
        )::text,
        -- Never the email, never the email prefix, and the bio only when it is public.
        CASE WHEN COALESCE(up."is_private", false) THEN NULL ELSE up."bio" END,
        up."flair",
        COALESCE(up."is_private", false),
        CASE WHEN ur."role" IS DISTINCT FROM 'viewer' THEN ur."role" END,
        au."created_at",
        -- The badges they show, in the order they earned them. A hidden one
        -- never leaves the database, the same way a private bio does not.
        ARRAY(
            SELECT held.id
            FROM unnest(COALESCE(up."badges", '{}')) WITH ORDINALITY AS held(id, n)
            WHERE NOT (held.id = ANY (COALESCE(up."hidden_badges", '{}')))
            ORDER BY held.n
        ),
        -- The ones beside their name, NULL until they pick. Never a hidden one.
        CASE WHEN up."shown_badges" IS NOT NULL THEN ARRAY(
            SELECT picked.id
            FROM unnest(up."shown_badges") WITH ORDINALITY AS picked(id, n)
            WHERE NOT (picked.id = ANY (COALESCE(up."hidden_badges", '{}')))
            ORDER BY picked.n
        ) END
    FROM "auth"."users" au
    LEFT JOIN "public"."user_profiles" up ON up."user_id" = au."id"
    LEFT JOIN "public"."user_roles"    ur ON ur."user_id" = au."id"
    WHERE au."id" = ANY("target_user_ids"[1:200]);
$$;

ALTER FUNCTION "public"."get_public_profiles"(uuid[]) OWNER TO "postgres";

REVOKE ALL ON FUNCTION "public"."get_public_profiles"(uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "public"."get_public_profiles"(uuid[]) TO "anon";
GRANT EXECUTE ON FUNCTION "public"."get_public_profiles"(uuid[]) TO "authenticated";

-- =========================================================================
-- 10. Claiming a Halloween 2026 badge ended on November 8
-- =========================================================================
--
-- claim_badge() has refused every call since, and the site no longer makes one. The
-- badges people hold stay where they are.
DROP FUNCTION IF EXISTS "public"."claim_badge"(text);

-- =========================================================================
-- 11. The edits already approved
-- =========================================================================
--
-- Each author gets what they have earned so far, and one inbox message naming it all.
-- A preview has no submissions, so this loop does nothing there.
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
