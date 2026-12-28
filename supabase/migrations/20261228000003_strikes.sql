-- Strikes, counted by the site.
--
-- The Terms give 1 strike for a rejected submission, for breaking the Terms and
-- for breaking the Forum Rules, and 3 at once for a very severe offense. Each one
-- expires 30 days after it is given, and an account with 3 becomes a Viewer.
-- Until now staff counted them by hand from the staff notes.
--
-- A strike is a row of user_strikes, written only through the functions here:
--   * give_strike: review staff for a declined submission, a moderator for a
--     hidden or removed post or Forum post, an admin or the owner by hand (1, or
--     3 for a very severe offense). The person is told, with the count and the
--     day it expires; at the third live strike the owner and the admins are told.
--   * take_back_strike: whoever gave it, or an admin or the owner.
--   * make_viewer / lift_viewer: an admin or the owner. Make only at 3 live
--     strikes and never on a staff account; lift puts back the role the account
--     had, kept in user_roles.role_before_viewer.
-- Nothing changes a role by itself.
--
-- live_strikes() is the one place that says which strikes still count, and the
-- 30 days are the default of expires_at.


-- =========================================================================
-- 1. THE TABLE
-- =========================================================================

CREATE TABLE IF NOT EXISTS "public"."user_strikes" (
    "id" uuid DEFAULT gen_random_uuid() NOT NULL,
    "user_id" uuid NOT NULL,
    -- What it was for: a submission, a post (on a page or in the Forum), a whole
    -- Forum post, or the rules, given by hand.
    "kind" text NOT NULL,
    -- The submission, post or Forum post; none for a strike given by hand.
    "target_id" uuid,
    -- Where, in words, written once when it is given: "a submission to BOOMCAT".
    "given_for" text NOT NULL,
    "reason" text NOT NULL,
    "given_by" uuid,
    "given_by_name" text DEFAULT '' NOT NULL,
    "created_at" timestamptz DEFAULT now() NOT NULL,
    "expires_at" timestamptz DEFAULT (now() + interval '30 days') NOT NULL,
    "taken_back_at" timestamptz,
    "taken_back_by" uuid,
    CONSTRAINT "user_strikes_pkey" PRIMARY KEY ("id"),
    -- Gone with the account when it is anonymized (anonymize_user_by_email
    -- deletes the auth.users row).
    CONSTRAINT "user_strikes_user_id_fkey" FOREIGN KEY ("user_id")
        REFERENCES "auth"."users"("id") ON DELETE CASCADE,
    CONSTRAINT "user_strikes_given_by_fkey" FOREIGN KEY ("given_by")
        REFERENCES "auth"."users"("id") ON DELETE SET NULL,
    CONSTRAINT "user_strikes_taken_back_by_fkey" FOREIGN KEY ("taken_back_by")
        REFERENCES "auth"."users"("id") ON DELETE SET NULL,
    CONSTRAINT "user_strikes_kind_check"
        CHECK ("kind" = ANY (ARRAY['submission'::text, 'post'::text, 'forum_post'::text, 'rules'::text])),
    CONSTRAINT "user_strikes_target_check" CHECK (("kind" = 'rules') = ("target_id" IS NULL))
);

ALTER TABLE "public"."user_strikes" OWNER TO "postgres";
ALTER TABLE "public"."user_strikes" ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS "user_strikes_user_idx"
    ON "public"."user_strikes" ("user_id", "expires_at" DESC);

-- One strike for one submission or post, unless it was taken back. A second click
-- on a slow connection lands here.
CREATE UNIQUE INDEX IF NOT EXISTS "user_strikes_one_per_target"
    ON "public"."user_strikes" ("kind", "target_id")
    WHERE "taken_back_at" IS NULL AND "target_id" IS NOT NULL;

-- A person reads their own; the review team reads everyone's.
CREATE POLICY "Own strikes, and the review team's" ON "public"."user_strikes"
    FOR SELECT TO "authenticated"
    USING (("auth"."uid"() = "user_id") OR "public"."is_staff"());

REVOKE ALL ON TABLE "public"."user_strikes" FROM "anon";
REVOKE ALL ON TABLE "public"."user_strikes" FROM "authenticated";
GRANT SELECT ON TABLE "public"."user_strikes" TO "authenticated";

-- The role a Viewer had before make_viewer, so lift_viewer can put it back. NULL
-- for an account that had no role.
ALTER TABLE "public"."user_roles" ADD COLUMN IF NOT EXISTS "role_before_viewer" text;


-- =========================================================================
-- 2. WHAT STILL COUNTS
-- =========================================================================

-- The strikes that count, soonest to expire first. The caller's own rights decide
-- what they see: their own, or everyone's for the review team.
CREATE OR REPLACE FUNCTION "public"."live_strikes"("p_user_ids" uuid[])
RETURNS SETOF "public"."user_strikes"
LANGUAGE "sql" STABLE
SET "search_path" TO 'public'
AS $$
    SELECT s.*
    FROM "public"."user_strikes" s
    WHERE s."user_id" = ANY ("p_user_ids"[1:200])
      AND s."taken_back_at" IS NULL
      AND s."expires_at" > now()
    ORDER BY s."expires_at", s."created_at";
$$;

ALTER FUNCTION "public"."live_strikes"(uuid[]) OWNER TO "postgres";
REVOKE ALL ON FUNCTION "public"."live_strikes"(uuid[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."live_strikes"(uuid[]) FROM "anon";
GRANT EXECUTE ON FUNCTION "public"."live_strikes"(uuid[]) TO "authenticated";

-- Read only inside the SECURITY DEFINER functions below, which run as its owner.
CREATE OR REPLACE FUNCTION "public"."live_strike_count"("p_user_id" uuid)
RETURNS integer
LANGUAGE "sql" STABLE
SET "search_path" TO 'public'
AS $$
    SELECT count(*)::integer FROM "public"."live_strikes"(ARRAY["p_user_id"]);
$$;

ALTER FUNCTION "public"."live_strike_count"(uuid) OWNER TO "postgres";
REVOKE ALL ON FUNCTION "public"."live_strike_count"(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."live_strike_count"(uuid) FROM "anon";
REVOKE ALL ON FUNCTION "public"."live_strike_count"(uuid) FROM "authenticated";

-- Why an account cannot be made a Viewer now, or NULL when it can. make_viewer
-- refuses with it, and the person's card offers MAKE VIEWER only when it is NULL.
-- A staff role or a staff capability is the owner tools' to change. Read only
-- inside the SECURITY DEFINER functions below.
CREATE OR REPLACE FUNCTION "public"."viewer_refusal"("p_user_id" uuid)
RETURNS text
LANGUAGE "sql" STABLE
SET "search_path" TO 'public'
AS $$
    SELECT CASE
        WHEN NOT EXISTS (SELECT 1 FROM "auth"."users" au WHERE au."id" = "p_user_id")
            THEN 'That account no longer exists.'
        WHEN ur."role" = 'viewer'
            THEN 'They are a Viewer already.'
        WHEN "public"."role_rank"(ur."role") >= "public"."role_rank"('reviewer')
             OR COALESCE(ur."can_moderate", false) OR COALESCE(ur."can_delete_media", false)
            THEN 'A staff account''s role is changed in the owner tools.'
        WHEN "public"."live_strike_count"("p_user_id") < 3
            THEN 'Only an account with 3 live strikes can be made a Viewer.'
    END
    FROM (SELECT 1) AS "one"
    LEFT JOIN "public"."user_roles" ur ON ur."user_id" = "p_user_id";
$$;

ALTER FUNCTION "public"."viewer_refusal"(uuid) OWNER TO "postgres";
REVOKE ALL ON FUNCTION "public"."viewer_refusal"(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."viewer_refusal"(uuid) FROM "anon";
REVOKE ALL ON FUNCTION "public"."viewer_refusal"(uuid) FROM "authenticated";

-- A Forum post's title for the words of a strike, from the log once a removal has
-- blanked it. Read only inside give_strike.
CREATE OR REPLACE FUNCTION "public"."forum_post_title"("p_thread_id" uuid)
RETURNS text
LANGUAGE "sql" STABLE
SET "search_path" TO 'public'
AS $$
    SELECT COALESCE(
        (SELECT NULLIF(ft."title", '') FROM "public"."forum_threads" ft WHERE ft."id" = "p_thread_id"),
        (SELECT ml."snapshot" FROM "public"."moderation_log" ml
          WHERE ml."target_id" = "p_thread_id" AND ml."target_type" = 'forum_thread'
            AND COALESCE(ml."snapshot", '') <> ''
          ORDER BY ml."created_at" DESC
          LIMIT 1)
    );
$$;

ALTER FUNCTION "public"."forum_post_title"(uuid) OWNER TO "postgres";
REVOKE ALL ON FUNCTION "public"."forum_post_title"(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."forum_post_title"(uuid) FROM "anon";
REVOKE ALL ON FUNCTION "public"."forum_post_title"(uuid) FROM "authenticated";

-- What the person's card needs that review staff cannot read themselves: the
-- account's role, a Viewer included, and why it cannot be made a Viewer.
CREATE OR REPLACE FUNCTION "public"."strike_standing"("p_user_id" uuid)
RETURNS TABLE ("account_role" text, "make_viewer_refusal" text)
LANGUAGE "plpgsql" STABLE SECURITY DEFINER
SET "search_path" TO 'public'
AS $$
BEGIN
    IF NOT "public"."is_staff"() THEN
        RAISE EXCEPTION 'Permission denied: only review staff may read an account''s standing.'
            USING ERRCODE = '42501';
    END IF;

    RETURN QUERY
    SELECT (SELECT ur."role" FROM "public"."user_roles" ur WHERE ur."user_id" = "p_user_id"),
           "public"."viewer_refusal"("p_user_id");
END;
$$;

ALTER FUNCTION "public"."strike_standing"(uuid) OWNER TO "postgres";
REVOKE ALL ON FUNCTION "public"."strike_standing"(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."strike_standing"(uuid) FROM "anon";
GRANT EXECUTE ON FUNCTION "public"."strike_standing"(uuid) TO "authenticated";


-- =========================================================================
-- 3. GIVING ONE
-- =========================================================================

-- p_kind 'submission', 'post' or 'forum_post' names its target, and the strike
-- goes to the target's author. 'rules' names the person (p_user_id) and may count
-- 3. Returns their live strikes after it.
CREATE OR REPLACE FUNCTION "public"."give_strike"(
    "p_kind" text,
    "p_target_id" uuid DEFAULT NULL,
    "p_user_id" uuid DEFAULT NULL,
    "p_reason" text DEFAULT NULL,
    "p_count" integer DEFAULT 1
) RETURNS integer
LANGUAGE "plpgsql" SECURITY DEFINER
SET "search_path" TO 'public'
AS $$
DECLARE
    struck uuid;
    found_status text;
    found_page text;
    found_name text;
    forum_title text;
    what text;
    note text := btrim(COALESCE("p_reason", ''));
    before_count integer;
    after_count integer;
    expiry timestamptz;
    refusal text;
BEGIN
    IF "p_kind" = 'submission' THEN
        IF NOT "public"."is_staff"() THEN
            RAISE EXCEPTION 'Permission denied: only review staff may count a declined submission as a strike.'
                USING ERRCODE = '42501';
        END IF;
        SELECT pr."author_id", pr."status", pr."page_id", pr."author_name"
          INTO struck, found_status, found_page, found_name
          FROM "public"."pending_revisions" pr WHERE pr."id" = "p_target_id";
        IF NOT FOUND THEN
            RAISE EXCEPTION 'That submission no longer exists.' USING ERRCODE = 'P0002';
        END IF;
        IF found_status IS DISTINCT FROM 'rejected' THEN
            RAISE EXCEPTION 'Only a declined submission can count as a strike.' USING ERRCODE = '22023';
        END IF;
        -- A Staff Merge of several people's edits is filed under the staff member
        -- who merged them, so its author is not the person who wrote it.
        IF found_name LIKE 'Staff Merge (%'
           AND "public"."role_rank"((SELECT ur."role" FROM "public"."user_roles" ur WHERE ur."user_id" = struck))
               >= "public"."role_rank"('reviewer') THEN
            RAISE EXCEPTION 'A Staff Merge does not count as a strike.' USING ERRCODE = '22023';
        END IF;
        what := 'a submission to ' || upper(found_page);

    ELSIF "p_kind" = 'post' THEN
        IF NOT "public"."can_moderate"() THEN
            RAISE EXCEPTION 'Permission denied: only a moderator may count a post as a strike.'
                USING ERRCODE = '42501';
        END IF;
        SELECT pd."author_id", pd."status", pd."page_id"
          INTO struck, found_status, found_page
          FROM "public"."page_discussions" pd WHERE pd."id" = "p_target_id";
        IF NOT FOUND THEN
            RAISE EXCEPTION 'That post no longer exists.' USING ERRCODE = 'P0002';
        END IF;
        IF found_status IS DISTINCT FROM 'hidden' AND found_status IS DISTINCT FROM 'removed_by_staff' THEN
            RAISE EXCEPTION 'Only a hidden or removed post can count as a strike.' USING ERRCODE = '22023';
        END IF;
        -- Matched as text, as moderate_discussion_post does: a failed cast would
        -- raise.
        IF found_page LIKE 'forum:%' THEN
            SELECT "public"."forum_post_title"(ft."id") INTO forum_title
              FROM "public"."forum_threads" ft WHERE ft."id"::text = substring(found_page FROM 7);
            what := CASE WHEN forum_title IS NULL THEN 'a post in the Forum'
                         ELSE 'a post in the forum post "' || forum_title || '"' END;
        ELSE
            what := 'a post on ' || upper(found_page);
        END IF;

    ELSIF "p_kind" = 'forum_post' THEN
        IF NOT "public"."can_moderate"() THEN
            RAISE EXCEPTION 'Permission denied: only a moderator may count a forum post as a strike.'
                USING ERRCODE = '42501';
        END IF;
        SELECT ft."author_id", ft."status" INTO struck, found_status
          FROM "public"."forum_threads" ft WHERE ft."id" = "p_target_id";
        IF NOT FOUND THEN
            RAISE EXCEPTION 'That forum post no longer exists.' USING ERRCODE = 'P0002';
        END IF;
        IF found_status IS DISTINCT FROM 'hidden' AND found_status IS DISTINCT FROM 'removed' THEN
            RAISE EXCEPTION 'Only a hidden or removed forum post can count as a strike.' USING ERRCODE = '22023';
        END IF;
        forum_title := "public"."forum_post_title"("p_target_id");
        what := CASE WHEN forum_title IS NULL THEN 'a forum post'
                     ELSE 'the forum post "' || forum_title || '"' END;

    ELSIF "p_kind" = 'rules' THEN
        IF "public"."role_rank"("public"."get_my_role"()) < "public"."role_rank"('admin') THEN
            RAISE EXCEPTION 'Permission denied: only an admin or the owner may give a strike by hand.'
                USING ERRCODE = '42501';
        END IF;
        SELECT au."id" INTO struck FROM "auth"."users" au WHERE au."id" = "p_user_id";
        IF struck IS NULL THEN
            RAISE EXCEPTION 'That account no longer exists.' USING ERRCODE = 'P0002';
        END IF;
        what := 'breaking the rules';

    ELSE
        RAISE EXCEPTION 'Unknown kind of strike: %', "p_kind" USING ERRCODE = '22023';
    END IF;

    IF "p_kind" <> 'rules' AND "p_user_id" IS NOT NULL THEN
        RAISE EXCEPTION 'A strike for a submission or a post goes to its author.' USING ERRCODE = '22023';
    END IF;
    IF "p_count" IS DISTINCT FROM 1 AND ("p_kind" <> 'rules' OR "p_count" IS DISTINCT FROM 3) THEN
        RAISE EXCEPTION 'A strike counts 1, or 3 at once by hand for a very severe offense.' USING ERRCODE = '22023';
    END IF;
    -- A post copied from Discord by someone with no wiki account, or an anonymized
    -- author.
    IF struck IS NULL THEN
        RAISE EXCEPTION 'This has no wiki account to give a strike to.' USING ERRCODE = '22023';
    END IF;
    IF struck IS NOT DISTINCT FROM auth.uid() THEN
        RAISE EXCEPTION 'You cannot give yourself a strike.' USING ERRCODE = '22023';
    END IF;
    IF note = '' THEN
        RAISE EXCEPTION 'A reason is required.' USING ERRCODE = '22023';
    END IF;
    IF "p_kind" <> 'rules' AND EXISTS (
        SELECT 1 FROM "public"."user_strikes" s
        WHERE s."kind" = "p_kind" AND s."target_id" = "p_target_id" AND s."taken_back_at" IS NULL
    ) THEN
        RAISE EXCEPTION 'That already counts as a strike.' USING ERRCODE = '22023';
    END IF;

    before_count := "public"."live_strike_count"(struck);

    FOR i IN 1.."p_count" LOOP
        INSERT INTO "public"."user_strikes"
            ("user_id", "kind", "target_id", "given_for", "reason", "given_by", "given_by_name")
        VALUES
            (struck, "p_kind", "p_target_id", what, note, auth.uid(),
             COALESCE("public"."public_account_name"(auth.uid()), 'Staff'))
        RETURNING "expires_at" INTO expiry;
    END LOOP;

    after_count := "public"."live_strike_count"(struck);

    -- A submission's and a post's reason reached them already, with the decline or
    -- the moderation.
    INSERT INTO "public"."user_notifications" ("user_id", "message", "link")
    VALUES (
        struck,
        'You got ' || CASE WHEN "p_count" = 1 THEN 'a strike' ELSE "p_count" || ' strikes' END
            || ' (' || after_count || ' of 3) for ' || what || '. '
            || CASE WHEN "p_count" = 1 THEN 'It expires' ELSE 'They expire' END
            || ' on ' || to_char(expiry AT TIME ZONE 'UTC', 'FMMonth FMDD, YYYY') || '.'
            || CASE WHEN "p_kind" = 'rules' THEN ' Staff Note: "' || note || '"' ELSE '' END,
        'submissions.html'
    );

    IF before_count < 3 AND after_count >= 3 THEN
        refusal := "public"."viewer_refusal"(struck);
        INSERT INTO "public"."user_notifications" ("user_id", "message", "link")
        SELECT ur."user_id",
               COALESCE("public"."public_account_name"(struck), 'Someone') || ' has ' || after_count || ' strikes.'
                   || CASE WHEN refusal IS NULL
                           THEN ' You can make them a Viewer from their card in the Overseer.' ELSE '' END,
               'overseer.html'
        FROM "public"."user_roles" ur
        WHERE "public"."role_rank"(ur."role") >= "public"."role_rank"('admin')
          AND ur."user_id" IS DISTINCT FROM auth.uid()
          AND ur."user_id" IS DISTINCT FROM struck;
    END IF;

    RETURN after_count;
END;
$$;

ALTER FUNCTION "public"."give_strike"(text, uuid, uuid, text, integer) OWNER TO "postgres";
REVOKE ALL ON FUNCTION "public"."give_strike"(text, uuid, uuid, text, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."give_strike"(text, uuid, uuid, text, integer) FROM "anon";
GRANT EXECUTE ON FUNCTION "public"."give_strike"(text, uuid, uuid, text, integer) TO "authenticated";


-- =========================================================================
-- 4. TAKING ONE BACK
-- =========================================================================

-- Kept, marked taken back, so the card can still say who gave it.
CREATE OR REPLACE FUNCTION "public"."take_back_strike"("p_strike_id" uuid)
RETURNS void
LANGUAGE "plpgsql" SECURITY DEFINER
SET "search_path" TO 'public'
AS $$
DECLARE
    strike record;
BEGIN
    IF NOT ("public"."is_staff"() OR "public"."can_moderate"()) THEN
        RAISE EXCEPTION 'Permission denied: you cannot take a strike back.' USING ERRCODE = '42501';
    END IF;

    SELECT s."id", s."given_by", s."taken_back_at" INTO strike
      FROM "public"."user_strikes" s WHERE s."id" = "p_strike_id";
    IF strike."id" IS NULL THEN
        RAISE EXCEPTION 'That strike no longer exists.' USING ERRCODE = 'P0002';
    END IF;

    IF NOT COALESCE(
        "public"."role_rank"("public"."get_my_role"()) >= "public"."role_rank"('admin')
            OR strike."given_by" = auth.uid(),
        false
    ) THEN
        RAISE EXCEPTION 'Permission denied: only whoever gave it, an admin or the owner may take it back.'
            USING ERRCODE = '42501';
    END IF;

    IF strike."taken_back_at" IS NOT NULL THEN
        RAISE EXCEPTION 'That strike was taken back already.' USING ERRCODE = '22023';
    END IF;

    UPDATE "public"."user_strikes"
    SET "taken_back_at" = now(), "taken_back_by" = auth.uid()
    WHERE "id" = "p_strike_id";
END;
$$;

ALTER FUNCTION "public"."take_back_strike"(uuid) OWNER TO "postgres";
REVOKE ALL ON FUNCTION "public"."take_back_strike"(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."take_back_strike"(uuid) FROM "anon";
GRANT EXECUTE ON FUNCTION "public"."take_back_strike"(uuid) TO "authenticated";


-- =========================================================================
-- 5. MAKING SOMEONE A VIEWER, AND LIFTING IT
-- =========================================================================

CREATE OR REPLACE FUNCTION "public"."make_viewer"("p_user_id" uuid)
RETURNS void
LANGUAGE "plpgsql" SECURITY DEFINER
SET "search_path" TO 'public'
AS $$
DECLARE
    refusal text;
BEGIN
    IF "public"."role_rank"("public"."get_my_role"()) < "public"."role_rank"('admin') THEN
        RAISE EXCEPTION 'Permission denied: only an admin or the owner may make someone a Viewer.'
            USING ERRCODE = '42501';
    END IF;

    refusal := "public"."viewer_refusal"("p_user_id");
    IF refusal IS NOT NULL THEN
        RAISE EXCEPTION '%', refusal USING ERRCODE = '22023';
    END IF;

    -- On a row that exists, the role it holds is kept first; its capabilities stay.
    INSERT INTO "public"."user_roles" ("user_id", "role")
    VALUES ("p_user_id", 'viewer')
    ON CONFLICT ("user_id") DO UPDATE
        SET "role_before_viewer" = "user_roles"."role", "role" = 'viewer';
END;
$$;

ALTER FUNCTION "public"."make_viewer"(uuid) OWNER TO "postgres";
REVOKE ALL ON FUNCTION "public"."make_viewer"(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."make_viewer"(uuid) FROM "anon";
GRANT EXECUTE ON FUNCTION "public"."make_viewer"(uuid) TO "authenticated";

CREATE OR REPLACE FUNCTION "public"."lift_viewer"("p_user_id" uuid)
RETURNS void
LANGUAGE "plpgsql" SECURITY DEFINER
SET "search_path" TO 'public'
AS $$
DECLARE
    held record;
BEGIN
    IF "public"."role_rank"("public"."get_my_role"()) < "public"."role_rank"('admin') THEN
        RAISE EXCEPTION 'Permission denied: only an admin or the owner may lift a Viewer.'
            USING ERRCODE = '42501';
    END IF;

    SELECT ur."role", ur."role_before_viewer",
           (ur."bypass_cooldown" OR ur."can_moderate" OR ur."can_delete_media" OR ur."can_upload_media") AS "has_extras"
      INTO held
      FROM "public"."user_roles" ur WHERE ur."user_id" = "p_user_id";
    IF held."role" IS DISTINCT FROM 'viewer' THEN
        RAISE EXCEPTION 'They are not a Viewer.' USING ERRCODE = '22023';
    END IF;

    -- An account that had no role and no capabilities had no row, so it goes again.
    IF held."role_before_viewer" IS NULL AND NOT held."has_extras" THEN
        DELETE FROM "public"."user_roles" WHERE "user_id" = "p_user_id";
    ELSE
        UPDATE "public"."user_roles"
        SET "role" = "role_before_viewer", "role_before_viewer" = NULL
        WHERE "user_id" = "p_user_id";
    END IF;
END;
$$;

ALTER FUNCTION "public"."lift_viewer"(uuid) OWNER TO "postgres";
REVOKE ALL ON FUNCTION "public"."lift_viewer"(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."lift_viewer"(uuid) FROM "anon";
GRANT EXECUTE ON FUNCTION "public"."lift_viewer"(uuid) TO "authenticated";


-- =========================================================================
-- 6. THE REPORT LIST SAYS WHOSE POST IT IS
-- =========================================================================

-- The Reports queue offers the strike tick only on a post with a wiki account
-- behind it, so its list carries the account: post_author_id, last. A new column
-- changes the return type, so the function is dropped and made again. Body carried
-- from 20261224000000.
DROP FUNCTION IF EXISTS "public"."list_content_reports"(text);

CREATE FUNCTION "public"."list_content_reports"("p_status" text DEFAULT 'open')
RETURNS TABLE (
    "id" uuid,
    "created_at" timestamptz,
    "target_id" uuid,
    "page_id" text,
    "reporter_name" text,
    "reason" text,
    "note" text,
    "status" text,
    "post_body" text,
    "post_status" text,
    "post_author" text,
    "report_count" bigint,
    "post_images" text[],
    "post_author_id" uuid
)
LANGUAGE "plpgsql" SECURITY DEFINER
SET "search_path" TO 'public'
AS $$
BEGIN
    IF NOT "public"."can_moderate"() THEN
        RAISE EXCEPTION 'Permission denied: you cannot read reports.'
            USING ERRCODE = '42501';
    END IF;

    RETURN QUERY
    SELECT r.id, r.created_at, r.target_id, r.page_id, r.reporter_name,
           r.reason, r.note, r.status,
           d.body, d.status, d.author_name,
           (SELECT count(*) FROM public.content_reports o WHERE o.target_id = r.target_id),
           d.images,
           d.author_id
    FROM public.content_reports r
    LEFT JOIN public.page_discussions d ON d.id = r.target_id
    WHERE r.target_type <> 'page' AND ("p_status" = 'all' OR r.status = "p_status")
    ORDER BY r.created_at DESC
    LIMIT 200;
END;
$$;

ALTER FUNCTION "public"."list_content_reports"(text) OWNER TO "postgres";
REVOKE ALL ON FUNCTION "public"."list_content_reports"(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."list_content_reports"(text) FROM "anon";
GRANT EXECUTE ON FUNCTION "public"."list_content_reports"(text) TO "authenticated";
