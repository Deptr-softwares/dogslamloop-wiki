-- Handles and @mentions.
--
-- A person had only a display name: free text, up to 32 characters, not unique,
-- kept in auth metadata. Nothing could point at one person by name. A handle is
-- that name: unique, lowercase, 3 to 20 of a-z, 0-9 and _. A post that writes
-- @<handle> mentions that person, who gets an inbox notice, and the post keeps
-- who it mentioned by account, so a handle changed later never moves an old
-- mention to somebody else.
--
--   1. user_profiles.handle and handle_changed_at. No column grant: only the
--      functions below write them.
--   2. The rules a handle follows: its shape, the words it cannot be, and the one
--      an account gets from its display name.
--   3. Every existing account's handle, from its display name, oldest first.
--   4. my_handle, set_my_handle (once every 30 days), find_handles (the post box's
--      @ list), reset_handle (staff).
--   5. get_public_profiles carries the handle, so the thread's one read does too.
--   6. page_discussions.mentions, worked out by the database from the words.
--   7. One notice function for replies and mentions.


-- =========================================================================
-- 1. THE HANDLE
-- =========================================================================

ALTER TABLE "public"."user_profiles"
    ADD COLUMN IF NOT EXISTS "handle" text,
    ADD COLUMN IF NOT EXISTS "handle_changed_at" timestamptz;

-- Lowercase by the shape itself, so the unique index is unique whatever the case
-- someone types.
ALTER TABLE "public"."user_profiles"
    ADD CONSTRAINT "user_profiles_handle_shape"
    CHECK ("handle" IS NULL OR "handle" ~ '^[a-z0-9_]{3,20}$');

CREATE UNIQUE INDEX IF NOT EXISTS "user_profiles_handle_key"
    ON "public"."user_profiles" ("handle");

COMMENT ON COLUMN "public"."user_profiles"."handle" IS
    'The name a person is @mentioned by. Unique, lowercase. Written only by ensure_handle, set_my_handle and reset_handle; readers have no column grant on it.';
COMMENT ON COLUMN "public"."user_profiles"."handle_changed_at" IS
    'When the person last chose their handle. NULL for one the site made, which can be changed at once.';


-- =========================================================================
-- 2. THE RULES
-- =========================================================================

-- The name readers see: get_public_profiles' rule, never the email.
CREATE OR REPLACE FUNCTION "public"."public_name"("meta" jsonb)
RETURNS text
LANGUAGE "sql" IMMUTABLE
SET "search_path" TO 'public'
AS $$
    SELECT COALESCE(
        NULLIF("meta"->>'display_name', ''),
        NULLIF("meta"->>'full_name', ''),
        NULLIF("meta"->'custom_claims'->>'global_name', ''),
        NULLIF("meta"->>'user_name', ''),
        'Anonymous'
    )::text;
$$;

-- A display name as a handle: lowercase, each run of anything else one
-- underscore, cut to 20. Shorter than 3, or no name at all, is "member".
CREATE OR REPLACE FUNCTION "public"."handle_from_name"("p_name" text)
RETURNS text
LANGUAGE "sql" IMMUTABLE
SET "search_path" TO 'public'
AS $$
    SELECT CASE WHEN char_length(x."s") >= 3 AND "p_name" IS DISTINCT FROM 'Anonymous'
                THEN x."s" ELSE 'member' END
    FROM (
        SELECT btrim(left(btrim(regexp_replace(regexp_replace(lower(COALESCE("p_name", '')),
            '[^a-z0-9_]+', '_', 'g'), '_{2,}', '_', 'g'), '_'), 20), '_') AS "s"
    ) x;
$$;

-- The words no one can take: the role names (the ladder's own, through
-- role_rank), words that read as the site speaking or as everyone, and every
-- character's name, so "@Honored One" is never a person.
CREATE OR REPLACE FUNCTION "public"."handle_is_reserved"("p_handle" text)
RETURNS boolean
LANGUAGE "sql" STABLE
SET "search_path" TO 'public'
AS $$
    SELECT "public"."role_rank"("p_handle") > 0
        OR "p_handle" = ANY (ARRAY['dogslamloop', 'staff', 'moderator', 'mod', 'mods',
                                   'everyone', 'here', 'system', 'anonymous', 'unknown', 'discord'])
        OR EXISTS (
            SELECT 1 FROM "public"."site_pages" sp
            WHERE sp."page_type" = 'character' AND sp."category" = 'Characters'
              AND "public"."handle_from_name"(sp."name") = "p_handle"
        );
$$;

-- The first free handle from a base: the base, then base_2, base_3 and on, cut
-- so the number fits in 20.
CREATE OR REPLACE FUNCTION "public"."free_handle"("p_base" text)
RETURNS text
LANGUAGE "plpgsql" STABLE
SET "search_path" TO 'public'
AS $$
DECLARE
    "candidate" text := "p_base";
    "n" integer := 1;
BEGIN
    WHILE "public"."handle_is_reserved"("candidate") OR EXISTS (
        SELECT 1 FROM "public"."user_profiles" up WHERE up."handle" = "candidate"
    ) LOOP
        "n" := "n" + 1;
        "candidate" := rtrim(left("p_base", 20 - char_length('_' || "n")), '_') || '_' || "n";
    END LOOP;
    RETURN "candidate";
END;
$$;

-- An account's handle, made from its display name the first time it is asked
-- for. Called by the functions and the trigger below, which run as the owner.
CREATE OR REPLACE FUNCTION "public"."ensure_handle"("p_user_id" uuid)
RETURNS text
LANGUAGE "plpgsql"
SET "search_path" TO 'public'
AS $$
DECLARE
    "picked" text;
    "meta" jsonb;
BEGIN
    IF "p_user_id" IS NULL THEN RETURN NULL; END IF;

    SELECT up."handle" INTO "picked" FROM "public"."user_profiles" up WHERE up."user_id" = "p_user_id";
    IF "picked" IS NOT NULL THEN RETURN "picked"; END IF;

    SELECT au."raw_user_meta_data" INTO "meta" FROM "auth"."users" au WHERE au."id" = "p_user_id";
    IF NOT FOUND THEN RETURN NULL; END IF;

    LOOP
        "picked" := "public"."free_handle"("public"."handle_from_name"("public"."public_name"("meta")));
        BEGIN
            INSERT INTO "public"."user_profiles" ("user_id", "handle")
            VALUES ("p_user_id", "picked")
            ON CONFLICT ("user_id") DO UPDATE SET "handle" = EXCLUDED."handle"
                WHERE "user_profiles"."handle" IS NULL;
            SELECT up."handle" INTO "picked" FROM "public"."user_profiles" up WHERE up."user_id" = "p_user_id";
            RETURN "picked";
        EXCEPTION WHEN unique_violation THEN
            -- Another account took it between the check and the write: the next one.
            NULL;
        END;
    END LOOP;
END;
$$;

ALTER FUNCTION "public"."public_name"(jsonb) OWNER TO "postgres";
ALTER FUNCTION "public"."handle_from_name"(text) OWNER TO "postgres";
ALTER FUNCTION "public"."handle_is_reserved"(text) OWNER TO "postgres";
ALTER FUNCTION "public"."free_handle"(text) OWNER TO "postgres";
ALTER FUNCTION "public"."ensure_handle"(uuid) OWNER TO "postgres";

REVOKE ALL ON FUNCTION "public"."public_name"(jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."public_name"(jsonb) FROM "anon";
REVOKE ALL ON FUNCTION "public"."public_name"(jsonb) FROM "authenticated";
REVOKE ALL ON FUNCTION "public"."handle_from_name"(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."handle_from_name"(text) FROM "anon";
REVOKE ALL ON FUNCTION "public"."handle_from_name"(text) FROM "authenticated";
REVOKE ALL ON FUNCTION "public"."handle_is_reserved"(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."handle_is_reserved"(text) FROM "anon";
REVOKE ALL ON FUNCTION "public"."handle_is_reserved"(text) FROM "authenticated";
REVOKE ALL ON FUNCTION "public"."free_handle"(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."free_handle"(text) FROM "anon";
REVOKE ALL ON FUNCTION "public"."free_handle"(text) FROM "authenticated";
REVOKE ALL ON FUNCTION "public"."ensure_handle"(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."ensure_handle"(uuid) FROM "anon";
REVOKE ALL ON FUNCTION "public"."ensure_handle"(uuid) FROM "authenticated";


-- =========================================================================
-- 3. EVERY EXISTING ACCOUNT
-- =========================================================================

-- Oldest first, so the person who has been here longest keeps the plain name.
DO $$
DECLARE
    "account" record;
BEGIN
    FOR "account" IN SELECT au."id" FROM "auth"."users" au ORDER BY au."created_at", au."id" LOOP
        PERFORM "public"."ensure_handle"("account"."id");
    END LOOP;
END;
$$;


-- =========================================================================
-- 4. READING, CHOOSING AND FINDING A HANDLE
-- =========================================================================

-- The signed-in person's handle, made now if they have none yet, and when they
-- may change it next.
CREATE OR REPLACE FUNCTION "public"."my_handle"()
RETURNS jsonb
LANGUAGE "plpgsql" SECURITY DEFINER
SET "search_path" TO 'public'
AS $$
DECLARE
    "caller" uuid := "auth"."uid"();
    "current_handle" text;
    "changed" timestamptz;
BEGIN
    IF "caller" IS NULL THEN
        RAISE EXCEPTION 'You must be signed in.' USING ERRCODE = '42501';
    END IF;

    "current_handle" := "public"."ensure_handle"("caller");
    SELECT up."handle_changed_at" INTO "changed" FROM "public"."user_profiles" up WHERE up."user_id" = "caller";

    RETURN jsonb_build_object(
        'handle', "current_handle",
        'next_change_at', "changed" + interval '30 days'
    );
END;
$$;

-- Choose a handle. Once every 30 days; a handle the site made can be changed at
-- once. Never by a viewer, whose ban covers what renders beside their name.
CREATE OR REPLACE FUNCTION "public"."set_my_handle"("p_handle" text)
RETURNS jsonb
LANGUAGE "plpgsql" SECURITY DEFINER
SET "search_path" TO 'public'
AS $$
DECLARE
    "caller" uuid := "auth"."uid"();
    "wanted" text := lower(btrim(COALESCE("p_handle", '')));
    "current_handle" text;
    "changed" timestamptz;
BEGIN
    IF "caller" IS NULL THEN
        RAISE EXCEPTION 'You must be signed in.' USING ERRCODE = '42501';
    END IF;

    -- viewer is a ban, tested by name (CLAUDE.md, Roles).
    IF "public"."get_my_role"() IS NOT DISTINCT FROM 'viewer' THEN
        RAISE EXCEPTION 'Your account cannot change its handle.' USING ERRCODE = '42501';
    END IF;

    IF left("wanted", 1) = '@' THEN "wanted" := substr("wanted", 2); END IF;

    IF "wanted" !~ '^[a-z0-9_]{3,20}$' THEN
        RAISE EXCEPTION 'A handle is 3 to 20 letters, numbers or underscores.' USING ERRCODE = '22023';
    END IF;

    "current_handle" := "public"."ensure_handle"("caller");
    SELECT up."handle_changed_at" INTO "changed"
    FROM "public"."user_profiles" up WHERE up."user_id" = "caller"
    FOR UPDATE;

    IF "wanted" = "current_handle" THEN
        RETURN jsonb_build_object('handle', "current_handle", 'next_change_at', "changed" + interval '30 days');
    END IF;

    IF "changed" IS NOT NULL AND "changed" > now() - interval '30 days' THEN
        RAISE EXCEPTION 'You can change your handle once every 30 days.' USING ERRCODE = '53400';
    END IF;

    IF "public"."handle_is_reserved"("wanted") THEN
        RAISE EXCEPTION 'That handle is reserved.' USING ERRCODE = '22023';
    END IF;

    BEGIN
        UPDATE "public"."user_profiles"
           SET "handle" = "wanted", "handle_changed_at" = now()
         WHERE "user_id" = "caller";
    EXCEPTION WHEN unique_violation THEN
        RAISE EXCEPTION 'That handle is taken.' USING ERRCODE = '23505';
    END;

    RETURN jsonb_build_object('handle', "wanted", 'next_change_at', now() + interval '30 days');
END;
$$;

-- The post box's @ list: people whose handle starts with what was typed, or whose
-- name has it in it. The handle and the public name only, 8 at most.
CREATE OR REPLACE FUNCTION "public"."find_handles"("p_query" text)
RETURNS TABLE ("user_id" uuid, "handle" text, "display_name" text)
LANGUAGE "plpgsql" STABLE SECURITY DEFINER
SET "search_path" TO 'public'
AS $$
#variable_conflict use_column
DECLARE
    "needle" text := lower(btrim(COALESCE("p_query", '')));
BEGIN
    IF "auth"."uid"() IS NULL THEN
        RAISE EXCEPTION 'You must be signed in.' USING ERRCODE = '42501';
    END IF;

    IF left("needle", 1) = '@' THEN "needle" := substr("needle", 2); END IF;
    IF "needle" = '' OR char_length("needle") > 32 THEN RETURN; END IF;

    RETURN QUERY
        SELECT up."user_id", up."handle", "public"."public_name"(au."raw_user_meta_data")
        FROM "public"."user_profiles" up
        JOIN "auth"."users" au ON au."id" = up."user_id"
        WHERE up."handle" IS NOT NULL
          AND (starts_with(up."handle", "needle")
               OR position("needle" IN lower("public"."public_name"(au."raw_user_meta_data"))) > 0)
        ORDER BY starts_with(up."handle", "needle") DESC, up."handle"
        LIMIT 8;
END;
$$;

-- Staff take down a handle the way clear_profile_text takes down a bio: it
-- becomes member, or member_<n> when that is taken, and the person may choose
-- another at once.
CREATE OR REPLACE FUNCTION "public"."reset_handle"("target_user_id" uuid, "reason" text DEFAULT NULL)
RETURNS text
LANGUAGE "plpgsql" SECURITY DEFINER
SET "search_path" TO 'public'
AS $$
DECLARE
    "old_handle" text;
    "new_handle" text;
    "mod_name" text;
BEGIN
    IF NOT "public"."is_staff"() THEN
        RAISE EXCEPTION 'Permission denied: only staff can reset a handle.' USING ERRCODE = '42501';
    END IF;

    SELECT up."handle" INTO "old_handle" FROM "public"."user_profiles" up WHERE up."user_id" = "target_user_id";
    IF "old_handle" IS NULL THEN
        RAISE EXCEPTION 'That account has no handle.' USING ERRCODE = 'P0002';
    END IF;

    "new_handle" := "public"."free_handle"('member');
    UPDATE "public"."user_profiles"
       SET "handle" = "new_handle", "handle_changed_at" = NULL
     WHERE "user_id" = "target_user_id";

    SELECT "public"."public_name"(au."raw_user_meta_data") INTO "mod_name"
    FROM "auth"."users" au WHERE au."id" = "auth"."uid"();

    INSERT INTO "public"."moderation_log"
        ("action", "target_type", "target_id", "moderator_id", "moderator_name", "reason", "snapshot")
    VALUES
        ('remove', 'user_handle', "target_user_id", "auth"."uid"(), COALESCE("mod_name", 'Staff'),
         "reason", "old_handle");

    RETURN "new_handle";
END;
$$;

ALTER FUNCTION "public"."my_handle"() OWNER TO "postgres";
ALTER FUNCTION "public"."set_my_handle"(text) OWNER TO "postgres";
ALTER FUNCTION "public"."find_handles"(text) OWNER TO "postgres";
ALTER FUNCTION "public"."reset_handle"(uuid, text) OWNER TO "postgres";

REVOKE ALL ON FUNCTION "public"."my_handle"() FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."my_handle"() FROM "anon";
GRANT EXECUTE ON FUNCTION "public"."my_handle"() TO "authenticated";

REVOKE ALL ON FUNCTION "public"."set_my_handle"(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."set_my_handle"(text) FROM "anon";
GRANT EXECUTE ON FUNCTION "public"."set_my_handle"(text) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."find_handles"(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."find_handles"(text) FROM "anon";
GRANT EXECUTE ON FUNCTION "public"."find_handles"(text) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."reset_handle"(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."reset_handle"(uuid, text) FROM "anon";
GRANT EXECUTE ON FUNCTION "public"."reset_handle"(uuid, text) TO "authenticated";


-- =========================================================================
-- 5. THE PUBLIC PROFILE CARRIES THE HANDLE
-- =========================================================================
--
-- A new output column changes the function's type, so it is dropped and made
-- again with 20261220000000's body and grants plus the handle, last.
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
    "shown_badges" text[],
    "handle" text
)
LANGUAGE "sql" STABLE SECURITY DEFINER
SET "search_path" TO 'public'
AS $$
    SELECT
        au."id",
        "public"."public_name"(au."raw_user_meta_data"),
        -- Never the email, never the email prefix, and the bio only when it is public.
        CASE WHEN COALESCE(up."is_private", false) THEN NULL ELSE up."bio" END,
        up."flair",
        COALESCE(up."is_private", false),
        CASE WHEN ur."role" IS DISTINCT FROM 'viewer' THEN ur."role" END,
        au."created_at",
        ARRAY(
            SELECT held.id
            FROM unnest(COALESCE(up."badges", '{}')) WITH ORDINALITY AS held(id, n)
            WHERE NOT (held.id = ANY (COALESCE(up."hidden_badges", '{}')))
            ORDER BY held.n
        ),
        CASE WHEN up."shown_badges" IS NOT NULL THEN ARRAY(
            SELECT picked.id
            FROM unnest(up."shown_badges") WITH ORDINALITY AS picked(id, n)
            WHERE NOT (picked.id = ANY (COALESCE(up."hidden_badges", '{}')))
            ORDER BY picked.n
        ) END,
        up."handle"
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
-- 6. WHO A POST MENTIONS
-- =========================================================================

ALTER TABLE "public"."page_discussions"
    ADD COLUMN IF NOT EXISTS "mentions" jsonb NOT NULL DEFAULT '[]'::jsonb;

COMMENT ON COLUMN "public"."page_discussions"."mentions" IS
    'Who the words @mention, in the order written: [{"handle", "user_id"}]. Worked out by resolve_discussion_mentions when the words are written; whatever a client sends is replaced.';

-- The words' @handles, each found once, kept with the account it meant when it
-- was written. An edit keeps the account for a handle the post already had, so a
-- renamed or reused handle never moves a mention. A character's name comes out
-- first, so "@Honored One" never reads as somebody called honored. A post copied
-- from Discord mentions nobody here: its @names are Discord's.
CREATE OR REPLACE FUNCTION "public"."resolve_discussion_mentions"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
    "words" text;
    "character_name" text;
    "token" text;
    "seen" text[] := '{}';
    "person" uuid;
    "picked" jsonb := '[]'::jsonb;
BEGIN
    IF TG_OP = 'UPDATE' AND NEW.body IS NOT DISTINCT FROM OLD.body THEN
        NEW.mentions := OLD.mentions;
        RETURN NEW;
    END IF;

    IF NEW.source IS DISTINCT FROM 'site' THEN
        NEW.mentions := '[]'::jsonb;
        RETURN NEW;
    END IF;

    -- Whoever posts can be mentioned back.
    IF TG_OP = 'INSERT' THEN PERFORM "public"."ensure_handle"(NEW.author_id); END IF;

    "words" := COALESCE(NEW.body, '');
    FOR "character_name" IN
        SELECT sp."name" FROM "public"."site_pages" sp
        WHERE sp."page_type" = 'character' AND sp."category" = 'Characters'
        ORDER BY char_length(sp."name") DESC
    LOOP
        "words" := regexp_replace("words",
            '@' || regexp_replace("character_name", '([^A-Za-z0-9 ])', '\\\1', 'g') || '(?![A-Za-z0-9_])',
            ' ', 'gi');
    END LOOP;

    FOR "token" IN
        SELECT lower(m.hit[1])
        FROM regexp_matches("words", '(?<![A-Za-z0-9_])@([A-Za-z0-9_]{3,20})(?![A-Za-z0-9_])', 'g')
             WITH ORDINALITY AS m(hit, n)
        ORDER BY m.n
    LOOP
        IF "token" = ANY ("seen") THEN CONTINUE; END IF;
        "seen" := "seen" || "token";

        "person" := NULL;
        IF TG_OP = 'UPDATE' THEN
            SELECT (kept.entry->>'user_id')::uuid INTO "person"
            FROM jsonb_array_elements(OLD.mentions) AS kept(entry)
            WHERE kept.entry->>'handle' = "token"
            LIMIT 1;
        END IF;
        IF "person" IS NULL THEN
            SELECT up."user_id" INTO "person" FROM "public"."user_profiles" up WHERE up."handle" = "token";
        END IF;

        IF "person" IS NOT NULL THEN
            "picked" := "picked" || jsonb_build_array(jsonb_build_object('handle', "token", 'user_id', "person"));
        END IF;
    END LOOP;

    NEW.mentions := "picked";
    RETURN NEW;
END;
$$;

ALTER FUNCTION "public"."resolve_discussion_mentions"() OWNER TO "postgres";
REVOKE ALL ON FUNCTION "public"."resolve_discussion_mentions"() FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."resolve_discussion_mentions"() FROM "anon";
REVOKE ALL ON FUNCTION "public"."resolve_discussion_mentions"() FROM "authenticated";

-- After trigger_enforce_discussion_shape, which settles the source and the
-- author, and before trigger_zz_discussion_rate_limit: BEFORE triggers run in
-- name order.
DROP TRIGGER IF EXISTS "trigger_resolve_discussion_mentions" ON "public"."page_discussions";
CREATE TRIGGER "trigger_resolve_discussion_mentions"
    BEFORE INSERT OR UPDATE ON "public"."page_discussions"
    FOR EACH ROW EXECUTE FUNCTION "public"."resolve_discussion_mentions"();


-- =========================================================================
-- 7. NOTICES FOR REPLIES AND MENTIONS
-- =========================================================================
--
-- The reply notices are notify_discussion_reply's (20261004000003), unchanged.
-- A mention tells each person the words newly mention, up to 10 a post or an
-- edit, and nobody twice: not the author, and not a person the reply notice
-- already told.
CREATE OR REPLACE FUNCTION "public"."notify_discussion_post"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
    parent_author uuid;
    answered_author uuid;
    page_url text;
    thread_title text;
    link text;
    where_said text;
    told uuid[] := '{}';
    before jsonb := '[]'::jsonb;
    person uuid;
    sent integer := 0;
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF NEW.mentions IS NOT DISTINCT FROM OLD.mentions THEN RETURN NEW; END IF;
        before := OLD.mentions;
    END IF;

    IF NEW.parent_id IS NULL AND jsonb_array_length(NEW.mentions) = 0 THEN RETURN NEW; END IF;

    IF NEW.author_id IS NOT NULL THEN told := told || NEW.author_id; END IF;

    IF NEW.page_id LIKE 'forum:%' THEN
        SELECT title INTO thread_title
        FROM public.forum_threads WHERE id = substring(NEW.page_id FROM 7)::uuid;
        link := 'forum.html?post=' || substring(NEW.page_id FROM 7) || '#post-' || COALESCE(NEW.parent_id, NEW.id);
        where_said := 'in the forum: ' || COALESCE(NULLIF(thread_title, ''), 'a post') || '.';
    ELSE
        SELECT url INTO page_url FROM public.site_pages WHERE page_id = NEW.page_id;
        link := COALESCE(page_url, 'index.html') || '#post-' || COALESCE(NEW.parent_id, NEW.id);
        where_said := 'on ' || upper(NEW.page_id) || '.';
    END IF;

    IF TG_OP = 'INSERT' AND NEW.parent_id IS NOT NULL THEN
        SELECT author_id INTO parent_author
        FROM public.page_discussions WHERE id = NEW.parent_id;

        IF NEW.reply_to IS NOT NULL THEN
            SELECT author_id INTO answered_author
            FROM public.page_discussions WHERE id = NEW.reply_to;
        END IF;

        IF answered_author IS NOT NULL AND answered_author IS DISTINCT FROM NEW.author_id THEN
            INSERT INTO public.user_notifications (user_id, message, link)
            VALUES (answered_author, NEW.author_name || ' replied to you ' || where_said, link);
            told := told || answered_author;
        END IF;

        IF parent_author IS NOT NULL
           AND parent_author IS DISTINCT FROM NEW.author_id
           AND parent_author IS DISTINCT FROM answered_author THEN
            INSERT INTO public.user_notifications (user_id, message, link)
            VALUES (parent_author, NEW.author_name || ' replied to your post ' || where_said, link);
            told := told || parent_author;
        END IF;
    END IF;

    FOR person IN
        SELECT (e.entry->>'user_id')::uuid
        FROM jsonb_array_elements(NEW.mentions) WITH ORDINALITY AS e(entry, n)
        WHERE NOT (before @> jsonb_build_array(jsonb_build_object('user_id', e.entry->>'user_id')))
        ORDER BY e.n
    LOOP
        EXIT WHEN sent >= 10;
        IF person = ANY (told) THEN CONTINUE; END IF;
        INSERT INTO public.user_notifications (user_id, message, link)
        VALUES (person, NEW.author_name || ' mentioned you ' || where_said, link);
        told := told || person;
        sent := sent + 1;
    END LOOP;

    RETURN NEW;
END;
$$;

ALTER FUNCTION "public"."notify_discussion_post"() OWNER TO "postgres";
REVOKE ALL ON FUNCTION "public"."notify_discussion_post"() FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."notify_discussion_post"() FROM "anon";
REVOKE ALL ON FUNCTION "public"."notify_discussion_post"() FROM "authenticated";

DROP TRIGGER IF EXISTS "trigger_notify_discussion_reply" ON "public"."page_discussions";
DROP FUNCTION IF EXISTS "public"."notify_discussion_reply"();

CREATE TRIGGER "trigger_notify_discussion_post"
    AFTER INSERT OR UPDATE OF "body" ON "public"."page_discussions"
    FOR EACH ROW EXECUTE FUNCTION "public"."notify_discussion_post"();
