-- A person's User page: their own page of Blocks, written in the editor and shown first
-- on their profile page at /u/<username>.
--
-- It is a page_data row, page_id 'user:<account id>' and page_type 'user', so the
-- editor's loading, the reader's Block drawing and the version history are the
-- wiki's own. The colon keeps it out of the page registry and the review queue, whose
-- page ids are ^[a-z0-9_-]+$ (pending_revisions_page_id_format). It never goes
-- through review:
--
-- 1. Nobody but the person and staff reads the row itself, so the nightly jobs,
--    which read page_data with the public key, never see one. Readers get it from
--    user_page, which keeps a private profile's page to its person and staff and
--    takes out every picture still waiting for a reviewer.
-- 2. save_my_user_page puts the caller's page live at once: their own page only,
--    never a Viewer's, at most 64 KB, and every picture, clip and sound one in the
--    wiki's media or the caller's own folder of discussion-media, or a YouTube
--    video. A picture from that folder, from someone without the upload permission,
--    waits in user_page_pictures until review_user_picture answers it, as a style's
--    pictures do. Each saved version goes into page_history (archive_page_version),
--    the newest 50 of them.
-- 3. clear_user_page lets staff take a page down, logged in moderation_log like a
--    cleared description. The person can write a new one at once.
-- 4. anonymize_user_by_email removes the account's User page and its versions.


-- =========================================================================
-- 1. WHO READS A USER PAGE'S ROW
-- =========================================================================
--
-- Restrictive, so it narrows "Public Read Live Data" for these rows alone and every
-- other page is read as before. anon may execute is_staff (a policy on page_history
-- reads it as the querying role already).
DROP POLICY IF EXISTS "User pages are their person's and staff's" ON "public"."page_data";

CREATE POLICY "User pages are their person's and staff's" ON "public"."page_data"
    AS RESTRICTIVE
    FOR SELECT
    USING (
        "page_type" IS DISTINCT FROM 'user'
        OR "page_id" = 'user:' || ("auth"."uid"())::text
        OR "public"."is_staff"()
    );


-- =========================================================================
-- 2. PICTURES WAITING FOR A REVIEWER
-- =========================================================================

CREATE TABLE IF NOT EXISTS "public"."user_page_pictures" (
    "user_id" uuid NOT NULL,
    "path" text NOT NULL,
    "status" text NOT NULL DEFAULT 'held',
    "note" text NOT NULL DEFAULT '',
    "created_at" timestamptz NOT NULL DEFAULT now(),
    "reviewed_by" uuid,
    "reviewed_at" timestamptz,
    CONSTRAINT "user_page_pictures_pkey" PRIMARY KEY ("user_id", "path"),
    CONSTRAINT "user_page_pictures_user_id_fkey" FOREIGN KEY ("user_id")
        REFERENCES "auth"."users"("id") ON DELETE CASCADE,
    CONSTRAINT "user_page_pictures_reviewed_by_fkey" FOREIGN KEY ("reviewed_by")
        REFERENCES "auth"."users"("id") ON DELETE SET NULL,
    CONSTRAINT "user_page_pictures_status_check" CHECK ("status" IN ('held', 'live', 'refused')),
    CONSTRAINT "user_page_pictures_path_check" CHECK (
        "path" ~ '^[0-9a-f-]{36}/[A-Za-z0-9_-]{1,64}\.(webp|jpg)$'
        AND split_part("path", '/', 1) = "user_id"::text
    )
);

ALTER TABLE "public"."user_page_pictures" OWNER TO "postgres";
ALTER TABLE "public"."user_page_pictures" ENABLE ROW LEVEL SECURITY;

COMMENT ON TABLE "public"."user_page_pictures" IS
    'Pictures on a User page from its person''s own folder of discussion-media, and whether a reviewer has passed them. Only live ones reach other readers (user_page).';

DROP POLICY IF EXISTS "Their person and the review team read User page pictures" ON "public"."user_page_pictures";

CREATE POLICY "Their person and the review team read User page pictures" ON "public"."user_page_pictures"
    FOR SELECT TO "authenticated"
    USING ("user_id" = "auth"."uid"() OR "public"."is_staff"());

-- No write policy: save_my_user_page, review_user_picture and clear_user_page are the
-- only way in.
REVOKE ALL ON TABLE "public"."user_page_pictures" FROM "anon";
REVOKE ALL ON TABLE "public"."user_page_pictures" FROM "authenticated";
GRANT SELECT ON TABLE "public"."user_page_pictures" TO "authenticated";


-- =========================================================================
-- 3. WHAT A PAGE POINTS A READER'S BROWSER AT
-- =========================================================================

-- Every string kept under a key a Block keeps a picture, a clip or a sound in, at any
-- depth: an image's src and sound, a video's and an audio's src, a Combo Card's video,
-- a collaborator's avatar, a page icon's src. An array under such a key counts too.
CREATE OR REPLACE FUNCTION "public"."user_page_media"("p_desc" jsonb)
RETURNS SETOF text
LANGUAGE "sql" IMMUTABLE
SET "search_path" TO 'public'
AS $$
    WITH RECURSIVE "node"("key", "value") AS (
        SELECT NULL::text, "p_desc"
        UNION ALL
        SELECT "child"."key", "child"."value"
        FROM "node", LATERAL (
            SELECT e."key", e."value"
            FROM jsonb_each(CASE WHEN jsonb_typeof("node"."value") = 'object' THEN "node"."value" END) e
            UNION ALL
            SELECT "node"."key", a."value"
            FROM jsonb_array_elements(CASE WHEN jsonb_typeof("node"."value") = 'array' THEN "node"."value" END) a
        ) "child"("key", "value")
    )
    SELECT "value" #>> '{}'
    FROM "node"
    WHERE "key" IN ('src', 'sound', 'video', 'avatar')
      AND jsonb_typeof("value") = 'string';
$$;

ALTER FUNCTION "public"."user_page_media"(jsonb) OWNER TO "postgres";
REVOKE ALL ON FUNCTION "public"."user_page_media"(jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."user_page_media"(jsonb) FROM "anon";
REVOKE ALL ON FUNCTION "public"."user_page_media"(jsonb) FROM "authenticated";

-- The page with every string that names one of these paths emptied, so a picture
-- nobody has passed never reaches another reader's browser, wherever on the page its
-- address was put.
CREATE OR REPLACE FUNCTION "public"."user_page_without"("p_value" jsonb, "p_hidden" text[])
RETURNS jsonb
LANGUAGE "plpgsql" IMMUTABLE
SET "search_path" TO 'public'
AS $$
BEGIN
    CASE jsonb_typeof("p_value")
        WHEN 'object' THEN
            RETURN (SELECT COALESCE(jsonb_object_agg(e."key", "public"."user_page_without"(e."value", "p_hidden")), '{}'::jsonb)
                    FROM jsonb_each("p_value") e);
        WHEN 'array' THEN
            RETURN (SELECT COALESCE(jsonb_agg("public"."user_page_without"(a."value", "p_hidden") ORDER BY a."n"), '[]'::jsonb)
                    FROM jsonb_array_elements("p_value") WITH ORDINALITY a("value", "n"));
        WHEN 'string' THEN
            IF EXISTS (SELECT 1 FROM unnest("p_hidden") h WHERE strpos("p_value" #>> '{}', h) > 0) THEN
                RETURN '""'::jsonb;
            END IF;
            RETURN "p_value";
        ELSE
            RETURN "p_value";
    END CASE;
END;
$$;

ALTER FUNCTION "public"."user_page_without"(jsonb, text[]) OWNER TO "postgres";
REVOKE ALL ON FUNCTION "public"."user_page_without"(jsonb, text[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."user_page_without"(jsonb, text[]) FROM "anon";
REVOKE ALL ON FUNCTION "public"."user_page_without"(jsonb, text[]) FROM "authenticated";


-- =========================================================================
-- 4. SAVING ONE'S OWN
-- =========================================================================

CREATE OR REPLACE FUNCTION "public"."save_my_user_page"("p_desc" jsonb)
RETURNS timestamptz
LANGUAGE "plpgsql" SECURITY DEFINER
SET "search_path" TO 'public'
AS $$
DECLARE
    "me" uuid := "auth"."uid"();
    "page" text;
    "allowed" text;
    "own" text[];
    "person" text;
    "saved" timestamptz;
BEGIN
    IF "me" IS NULL THEN
        RAISE EXCEPTION 'You must be signed in to save your User page.' USING ERRCODE = '42501';
    END IF;

    -- viewer is a ban, tested by name (CLAUDE.md, Roles).
    IF "public"."get_my_role"() IS NOT DISTINCT FROM 'viewer' THEN
        RAISE EXCEPTION 'Your account cannot save a User page right now.' USING ERRCODE = '42501';
    END IF;

    IF "p_desc" IS NULL OR jsonb_typeof("p_desc") IS DISTINCT FROM 'object' THEN
        RAISE EXCEPTION 'A User page is one object of tabs.' USING ERRCODE = '22023';
    END IF;

    IF octet_length("p_desc"::text) > 65536 THEN
        RAISE EXCEPTION 'A User page holds at most 64 KB.' USING ERRCODE = '22023';
    END IF;

    -- A file name with no folder in it, in the wiki's media; one of the caller's own in
    -- discussion-media; or a YouTube address. The host is not this database's to know:
    -- the profile page draws every storage address from the site's own.
    "allowed" := '^(https?://[^/?#[:space:]]+/storage/v1/object/public/'
        || '(wiki-media/[^/?#[:space:]]+|discussion-media/' || "me"::text || '/[A-Za-z0-9_-]{1,64}\.(webp|jpg))'
        || '|https://(www\.|m\.)?(youtube\.com|youtu\.be)/[^[:space:]]*)$';

    IF EXISTS (
        SELECT 1 FROM "public"."user_page_media"("p_desc") m
        WHERE m <> '' AND m !~ "allowed"
    ) THEN
        RAISE EXCEPTION 'A picture, clip or sound on a User page has to be uploaded to the wiki.'
            USING ERRCODE = '22023';
    END IF;

    "page" := 'user:' || "me"::text;

    SELECT COALESCE(
        NULLIF(au."raw_user_meta_data"->>'display_name', ''),
        NULLIF(au."raw_user_meta_data"->>'full_name', ''),
        'Member'
    ) INTO "person"
    FROM "auth"."users" au WHERE au."id" = "me";

    INSERT INTO "public"."page_data" ("page_id", "page_type", "desc_data", "last_editor_name")
    VALUES ("page", 'user', "p_desc", COALESCE("person", 'Member'))
    ON CONFLICT ("page_id") DO UPDATE
        SET "desc_data" = EXCLUDED."desc_data",
            "last_editor_name" = EXCLUDED."last_editor_name"
        WHERE "page_data"."page_type" = 'user'
    RETURNING "updated_at" INTO "saved";

    IF "saved" IS NULL THEN
        RAISE EXCEPTION 'That page is not a User page.' USING ERRCODE = '42501';
    END IF;

    -- The caller's own pictures on the page, as paths in discussion-media.
    SELECT COALESCE(array_agg(DISTINCT substring(m FROM '/discussion-media/(.*)$')), '{}'::text[])
    INTO "own"
    FROM "public"."user_page_media"("p_desc") m
    WHERE m ~ '/storage/v1/object/public/discussion-media/';

    -- With the upload permission they are live, a held one included; without it each new
    -- one waits. A refused one stays refused.
    INSERT INTO "public"."user_page_pictures" ("user_id", "path", "status")
    SELECT "me", p, CASE WHEN "public"."can_upload_media"() THEN 'live' ELSE 'held' END
    FROM unnest("own") p
    ON CONFLICT ("user_id", "path") DO UPDATE
        SET "status" = 'live'
        WHERE "user_page_pictures"."status" = 'held' AND EXCLUDED."status" = 'live';

    -- A picture taken off the page no longer waits for anyone.
    DELETE FROM "public"."user_page_pictures"
    WHERE "user_id" = "me" AND "status" = 'held' AND NOT ("path" = ANY ("own"));

    DELETE FROM "public"."page_history"
    WHERE "page_id" = "page"
      AND "id" NOT IN (
          SELECT h."id" FROM "public"."page_history" h
          WHERE h."page_id" = "page"
          ORDER BY h."version_timestamp" DESC, h."id" DESC
          LIMIT 50
      );

    RETURN "saved";
END;
$$;

ALTER FUNCTION "public"."save_my_user_page"(jsonb) OWNER TO "postgres";
REVOKE ALL ON FUNCTION "public"."save_my_user_page"(jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."save_my_user_page"(jsonb) FROM "anon";
GRANT EXECUTE ON FUNCTION "public"."save_my_user_page"(jsonb) TO "authenticated";


-- =========================================================================
-- 5. READING ONE
-- =========================================================================
--
-- { desc, held, refused, updated_at }, or NULL for nobody's page and for a private
-- profile's, to anyone but its person and staff. held and refused name the pictures
-- that wait or were turned down, for those two alone; everyone else gets the page
-- without them.
CREATE OR REPLACE FUNCTION "public"."user_page"("p_user_id" uuid)
RETURNS jsonb
LANGUAGE "plpgsql" STABLE SECURITY DEFINER
SET "search_path" TO 'public'
AS $$
DECLARE
    "row" record;
    "sees_all" boolean;
    "held" text[];
    "refused" text[];
BEGIN
    SELECT pd."desc_data", pd."updated_at" INTO "row"
    FROM "public"."page_data" pd
    WHERE pd."page_id" = 'user:' || "p_user_id"::text
      AND pd."page_type" = 'user';

    IF NOT FOUND THEN
        RETURN NULL;
    END IF;

    "sees_all" := "p_user_id" IS NOT DISTINCT FROM "auth"."uid"() OR "public"."is_staff"();

    IF NOT "sees_all" AND EXISTS (
        SELECT 1 FROM "public"."user_profiles" up
        WHERE up."user_id" = "p_user_id" AND up."is_private" IS TRUE
    ) THEN
        RETURN NULL;
    END IF;

    SELECT COALESCE(array_agg(p."path") FILTER (WHERE p."status" = 'held'), '{}'::text[]),
           COALESCE(array_agg(p."path") FILTER (WHERE p."status" = 'refused'), '{}'::text[])
    INTO "held", "refused"
    FROM "public"."user_page_pictures" p
    WHERE p."user_id" = "p_user_id" AND p."status" <> 'live';

    IF "sees_all" THEN
        RETURN jsonb_build_object('desc', COALESCE("row"."desc_data", '{}'::jsonb),
            'held', to_jsonb("held"), 'refused', to_jsonb("refused"), 'updated_at', "row"."updated_at");
    END IF;

    RETURN jsonb_build_object(
        'desc', CASE WHEN cardinality("held") + cardinality("refused") = 0
                     THEN COALESCE("row"."desc_data", '{}'::jsonb)
                     ELSE "public"."user_page_without"(COALESCE("row"."desc_data", '{}'::jsonb),
                          ARRAY(SELECT 'discussion-media/' || x FROM unnest("held" || "refused") x))
                END,
        'held', '[]'::jsonb, 'refused', '[]'::jsonb, 'updated_at', "row"."updated_at");
END;
$$;

ALTER FUNCTION "public"."user_page"(uuid) OWNER TO "postgres";
REVOKE ALL ON FUNCTION "public"."user_page"(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "public"."user_page"(uuid) TO "anon";
GRANT EXECUTE ON FUNCTION "public"."user_page"(uuid) TO "authenticated";


-- =========================================================================
-- 6. A REVIEWER'S ANSWER, AND TAKING ONE DOWN
-- =========================================================================

CREATE OR REPLACE FUNCTION "public"."review_user_picture"(
    "p_user_id" uuid, "p_path" text, "p_approve" boolean, "p_note" text
)
RETURNS text
LANGUAGE "plpgsql" SECURITY DEFINER
SET "search_path" TO 'public'
AS $$
DECLARE
    "current" text;
    "staff_note" text := left(btrim(COALESCE("p_note", '')), 500);
BEGIN
    IF NOT "public"."is_staff"() THEN
        RAISE EXCEPTION 'Permission denied: only the review team can review a picture.'
            USING ERRCODE = '42501';
    END IF;

    IF "p_approve" IS NULL THEN
        RAISE EXCEPTION 'Approve it or refuse it.' USING ERRCODE = '22023';
    END IF;

    IF "p_user_id" IS NOT DISTINCT FROM "auth"."uid"()
       AND "public"."role_rank"("public"."get_my_role"()) < "public"."role_rank"('admin') THEN
        RAISE EXCEPTION 'Someone else has to review your own picture.' USING ERRCODE = '42501';
    END IF;

    SELECT p."status" INTO "current"
    FROM "public"."user_page_pictures" p
    WHERE p."user_id" = "p_user_id" AND p."path" = "p_path"
    FOR UPDATE;

    IF "current" IS DISTINCT FROM 'held' THEN
        RAISE EXCEPTION 'That picture is not waiting for a review.' USING ERRCODE = '22023';
    END IF;

    IF NOT "p_approve" AND "staff_note" = '' THEN
        RAISE EXCEPTION 'Say why, so its person can fix it.' USING ERRCODE = '22023';
    END IF;

    UPDATE "public"."user_page_pictures"
    SET "status" = CASE WHEN "p_approve" THEN 'live' ELSE 'refused' END,
        "note" = CASE WHEN "p_approve" THEN '' ELSE "staff_note" END,
        "reviewed_by" = "auth"."uid"(),
        "reviewed_at" = now()
    WHERE "user_id" = "p_user_id" AND "path" = "p_path";

    IF "p_user_id" IS DISTINCT FROM "auth"."uid"() THEN
        INSERT INTO "public"."user_notifications" ("user_id", "message", "link")
        VALUES (
            "p_user_id",
            CASE WHEN "p_approve"
                 THEN 'A picture on your User page was approved: anyone can see it now.'
                 ELSE 'A picture on your User page was refused. Staff Note: "' || "staff_note" || '"' END,
            (SELECT 'u/' || up."handle" FROM "public"."user_profiles" up
             WHERE up."user_id" = "p_user_id" AND up."handle" IS NOT NULL)
        );
    END IF;

    RETURN CASE WHEN "p_approve" THEN 'Approved.' ELSE 'Refused.' END;
END;
$$;

ALTER FUNCTION "public"."review_user_picture"(uuid, text, boolean, text) OWNER TO "postgres";
REVOKE ALL ON FUNCTION "public"."review_user_picture"(uuid, text, boolean, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."review_user_picture"(uuid, text, boolean, text) FROM "anon";
GRANT EXECUTE ON FUNCTION "public"."review_user_picture"(uuid, text, boolean, text) TO "authenticated";

-- The version taken down goes into page_history (archive_page_version) and its words
-- into the log, as clear_profile_text's do.
CREATE OR REPLACE FUNCTION "public"."clear_user_page"("target_user_id" uuid, "reason" text DEFAULT NULL::text)
RETURNS void
LANGUAGE "plpgsql" SECURITY DEFINER
SET "search_path" TO 'public'
AS $$
DECLARE
    "old_page" jsonb;
    "mod_name" text;
BEGIN
    IF NOT "public"."is_staff"() THEN
        RAISE EXCEPTION 'Permission denied: only staff can take a User page down.'
            USING ERRCODE = '42501';
    END IF;

    SELECT pd."desc_data" INTO "old_page"
    FROM "public"."page_data" pd
    WHERE pd."page_id" = 'user:' || "target_user_id"::text AND pd."page_type" = 'user'
    FOR UPDATE;

    IF "old_page" IS NULL OR "old_page" = '{}'::jsonb THEN
        RAISE EXCEPTION 'That person has no User page.' USING ERRCODE = 'P0002';
    END IF;

    SELECT COALESCE(
        NULLIF(au."raw_user_meta_data"->>'display_name', ''),
        NULLIF(au."raw_user_meta_data"->>'full_name', ''),
        'Staff'
    ) INTO "mod_name"
    FROM "auth"."users" au WHERE au."id" = "auth"."uid"();

    UPDATE "public"."page_data"
    SET "desc_data" = '{}'::jsonb, "last_editor_name" = COALESCE("mod_name", 'Staff')
    WHERE "page_id" = 'user:' || "target_user_id"::text;

    DELETE FROM "public"."user_page_pictures"
    WHERE "user_id" = "target_user_id" AND "status" = 'held';

    -- 'remove' with target_type telling it apart, as clear_profile_text does, so the
    -- action CHECK stays as shipped.
    INSERT INTO "public"."moderation_log"
        ("action", "target_type", "target_id", "moderator_id", "moderator_name",
         "reason", "snapshot", "snapshot_images")
    VALUES
        ('remove', 'user_page', "target_user_id", "auth"."uid"(),
         COALESCE("mod_name", 'Staff'), "reason", "old_page"::text,
         ARRAY(SELECT m FROM "public"."user_page_media"("old_page") m WHERE m <> ''));
END;
$$;

ALTER FUNCTION "public"."clear_user_page"(uuid, text) OWNER TO "postgres";
REVOKE ALL ON FUNCTION "public"."clear_user_page"(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."clear_user_page"(uuid, text) FROM "anon";
GRANT EXECUTE ON FUNCTION "public"."clear_user_page"(uuid, text) TO "authenticated";


-- =========================================================================
-- 7. AN ANONYMIZED ACCOUNT'S USER PAGE GOES WITH IT
-- =========================================================================
--
-- Body carried from 20261004000002 as it stands, with the User page and its versions
-- removed before the account. Its pictures' rows go with the account (ON DELETE
-- CASCADE).
CREATE OR REPLACE FUNCTION "public"."anonymize_user_by_email"("target_email" text)
RETURNS text
LANGUAGE "plpgsql" SECURITY DEFINER
SET "search_path" TO 'public'
AS $$
DECLARE
    target_user_id UUID;
    revisions_kept INT := 0;
    posts_kept INT := 0;
BEGIN
    IF NOT "public"."is_owner"() THEN
        RAISE EXCEPTION 'Permission denied: only the owner may anonymize an account.'
            USING ERRCODE = '42501';
    END IF;

    SELECT id INTO target_user_id FROM auth.users WHERE email = target_email;

    IF target_user_id IS NULL THEN
        RETURN 'Error: User with this email not found.';
    END IF;

    IF (SELECT role FROM public.user_roles WHERE user_id = target_user_id) = 'owner'
       AND (SELECT count(*) FROM public.user_roles WHERE role = 'owner') <= 1 THEN
        RAISE EXCEPTION 'Refusing to anonymize the only remaining admin.'
            USING ERRCODE = '42501';
    END IF;

    UPDATE public.pending_revisions
    SET author_id = NULL,
        author_name = 'Deleted user'
    WHERE author_id = target_user_id;

    GET DIAGNOSTICS revisions_kept = ROW_COUNT;

    UPDATE public.page_discussions
    SET author_id = NULL,
        author_name = 'Deleted user'
    WHERE author_id = target_user_id;

    GET DIAGNOSTICS posts_kept = ROW_COUNT;

    UPDATE public.forum_threads
    SET author_id = NULL,
        author_name = 'Deleted user'
    WHERE author_id = target_user_id;

    DELETE FROM public.user_notifications WHERE user_id = target_user_id;

    UPDATE public.page_data
    SET last_editor_name = 'Deleted user'
    WHERE last_editor_name = (SELECT email FROM auth.users WHERE id = target_user_id);

    DELETE FROM public.page_data WHERE page_id = 'user:' || target_user_id::text;
    DELETE FROM public.page_history WHERE page_id = 'user:' || target_user_id::text;

    DELETE FROM public.user_roles WHERE user_id = target_user_id;

    DELETE FROM auth.users WHERE id = target_user_id;

    RETURN 'Anonymized ' || target_email || '. ' || revisions_kept ||
           ' revision(s) and ' || posts_kept ||
           ' post(s) kept and re-attributed to "Deleted user".';
END;
$$;

ALTER FUNCTION "public"."anonymize_user_by_email"(text) OWNER TO "postgres";
REVOKE ALL ON FUNCTION "public"."anonymize_user_by_email"(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."anonymize_user_by_email"(text) FROM "anon";
GRANT EXECUTE ON FUNCTION "public"."anonymize_user_by_email"(text) TO "authenticated";
