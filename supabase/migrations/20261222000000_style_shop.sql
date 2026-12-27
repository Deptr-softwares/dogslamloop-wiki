-- The style shop (v1.4, batch 12): looks people share, each one a Forum post.
--
-- WHAT A STYLE IS
--
-- A Forum post in a seventh category, Style, with a row in shared_styles: the Site
-- Settings it puts on, and the stylesheet, if it has one. The post is an ordinary post,
-- so its messages, pictures, reports, moderation and copy on Discord come with it. A
-- post with the Style tag that started on Discord has no row here, and so nothing to try.
--
-- WHO MAY DO WHAT
--
-- Settings cannot do harm, so a style without a stylesheet is live at once. One with a
-- stylesheet waits: until a reviewer approves it, its row is readable by its author and
-- the review team alone. A changed stylesheet waits again. The browser checks each
-- stylesheet again before it is put on (checkOwnCss in js/utility/own_css.js), because
-- anybody can call these functions directly.
--
--   1. forum_tags(), the categories, read by everything that checks one.
--   2. shared_styles, written only through functions.
--   3. Posting, changing and reviewing a style.
--   4. Renaming a post, on the wiki and from Discord, with the seventh category.


-- =========================================================================
-- 1. THE CATEGORIES, ONCE
-- =========================================================================
--
-- The same names are the tags on Discord, and are listed in forum.js and
-- discord-relay-core.mjs: tests/discord-relay-core.spec.js checks all three.
CREATE OR REPLACE FUNCTION "public"."forum_tags"() RETURNS text[]
    LANGUAGE "sql" IMMUTABLE
    SET "search_path" TO 'public'
    AS $$
    SELECT ARRAY['Question', 'Guide', 'Discussion', 'Art', 'Game Update', 'Promotion', 'Style'];
$$;

ALTER FUNCTION "public"."forum_tags"() OWNER TO "postgres";
REVOKE ALL ON FUNCTION "public"."forum_tags"() FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."forum_tags"() FROM "anon";
REVOKE ALL ON FUNCTION "public"."forum_tags"() FROM "authenticated";

ALTER TABLE "public"."forum_threads"
    DROP CONSTRAINT IF EXISTS "forum_threads_tag_check";
ALTER TABLE "public"."forum_threads"
    ADD CONSTRAINT "forum_threads_tag_check" CHECK ("tag" = ANY ("public"."forum_tags"()));


-- =========================================================================
-- 2. THE STYLES
-- =========================================================================

CREATE TABLE IF NOT EXISTS "public"."shared_styles" (
    "thread_id" uuid NOT NULL,
    "settings" jsonb DEFAULT '{}'::jsonb NOT NULL,
    "css" text,
    "status" text DEFAULT 'waiting' NOT NULL,
    -- What the reviewer wrote when refusing it, for its author.
    "review_note" text DEFAULT '' NOT NULL,
    "reviewed_by" uuid,
    "created_at" timestamptz DEFAULT now() NOT NULL,
    "updated_at" timestamptz DEFAULT now() NOT NULL,
    CONSTRAINT "shared_styles_pkey" PRIMARY KEY ("thread_id"),
    CONSTRAINT "shared_styles_thread_id_fkey" FOREIGN KEY ("thread_id")
        REFERENCES "public"."forum_threads"("id") ON DELETE CASCADE,
    CONSTRAINT "shared_styles_reviewed_by_fkey" FOREIGN KEY ("reviewed_by")
        REFERENCES "auth"."users"("id") ON DELETE SET NULL,
    CONSTRAINT "shared_styles_status_check" CHECK ("status" = ANY (ARRAY[
        'live'::text, 'waiting'::text, 'refused'::text
    ]))
);

ALTER TABLE "public"."shared_styles" OWNER TO "postgres";
ALTER TABLE "public"."shared_styles" ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS "shared_styles_status_idx"
    ON "public"."shared_styles" ("status", "created_at" DESC);

COMMENT ON TABLE "public"."shared_styles" IS
    'A look shared in the style shop: the Site Settings and stylesheet that come with a Forum post in the Style category.';

-- A style goes away with its post: one a moderator hid or removed is read by the
-- review team alone.
CREATE POLICY "Anyone can read live styles" ON "public"."shared_styles"
    FOR SELECT USING (
        "public"."is_staff"()
        OR EXISTS (
            SELECT 1 FROM "public"."forum_threads" ft
            WHERE ft."id" = "shared_styles"."thread_id"
              AND ft."status" = 'visible'
              AND ("shared_styles"."status" = 'live' OR ft."author_id" = "auth"."uid"())
        )
    );

-- No write policy: the functions below are the only way in. Who reviewed a style is
-- kept and not shown.
REVOKE ALL ON TABLE "public"."shared_styles" FROM "anon";
REVOKE ALL ON TABLE "public"."shared_styles" FROM "authenticated";
GRANT SELECT ("thread_id", "settings", "css", "status", "review_note", "created_at", "updated_at")
    ON TABLE "public"."shared_styles" TO "anon";
GRANT SELECT ("thread_id", "settings", "css", "status", "review_note", "created_at", "updated_at")
    ON TABLE "public"."shared_styles" TO "authenticated";

-- What a style may hold, and whether it waits, decided in one place for a new style and a
-- changed one. The settings' names and values are the site's to know (window.readPreset in
-- js/utility/presets.js drops any it does not): here they only have to be small and flat,
-- so a new setting needs no migration.
CREATE OR REPLACE FUNCTION "public"."keep_shared_style"() RETURNS trigger
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
BEGIN
    NEW.css := NULLIF(btrim(COALESCE(NEW.css, ''), E' \t\r\n'), '');

    -- A review changes the status alone.
    IF TG_OP = 'UPDATE' AND NEW.settings = OLD.settings AND NEW.css IS NOT DISTINCT FROM OLD.css THEN
        RETURN NEW;
    END IF;

    IF jsonb_typeof(NEW.settings) IS DISTINCT FROM 'object'
       OR octet_length(NEW.settings::text) > 2000 THEN
        RAISE EXCEPTION 'That is not a style.' USING ERRCODE = '22023';
    END IF;

    IF EXISTS (
        SELECT 1 FROM jsonb_each(NEW.settings) AS s
        WHERE s.key !~ '^[A-Za-z]{1,30}$'
           OR jsonb_typeof(s.value) NOT IN ('string', 'boolean')
    ) THEN
        RAISE EXCEPTION 'That is not a style.' USING ERRCODE = '22023';
    END IF;

    IF octet_length(COALESCE(NEW.css, '')) > 102400 THEN
        RAISE EXCEPTION 'A stylesheet can hold 100 KB.' USING ERRCODE = '22023';
    END IF;

    IF NEW.css IS NULL AND NEW.settings = '{}'::jsonb THEN
        RAISE EXCEPTION 'This style changes nothing yet.' USING ERRCODE = '22023';
    END IF;

    -- An approved stylesheet stays approved while only the settings around it change.
    IF NEW.css IS NULL
       OR (TG_OP = 'UPDATE' AND OLD.status = 'live' AND NEW.css IS NOT DISTINCT FROM OLD.css) THEN
        NEW.status := 'live';
    ELSE
        NEW.status := 'waiting';
        NEW.reviewed_by := NULL;
    END IF;
    NEW.review_note := '';
    NEW.updated_at := clock_timestamp();

    RETURN NEW;
END;
$$;

ALTER FUNCTION "public"."keep_shared_style"() OWNER TO "postgres";
REVOKE ALL ON FUNCTION "public"."keep_shared_style"() FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."keep_shared_style"() FROM "anon";
REVOKE ALL ON FUNCTION "public"."keep_shared_style"() FROM "authenticated";

CREATE OR REPLACE TRIGGER "trigger_keep_shared_style"
    BEFORE INSERT OR UPDATE ON "public"."shared_styles"
    FOR EACH ROW EXECUTE FUNCTION "public"."keep_shared_style"();


-- =========================================================================
-- 3. POSTING, CHANGING AND REVIEWING A STYLE
-- =========================================================================

-- Body carried from 20261004000002; the only change is where the categories are read.
CREATE OR REPLACE FUNCTION "public"."create_forum_post"(
    "p_title" text, "p_tag" text, "p_body" text, "p_images" text[]
)
RETURNS uuid
LANGUAGE "plpgsql" SECURITY DEFINER
SET "search_path" TO 'public'
AS $$
DECLARE
    new_id uuid;
    opener_name text;
    clean_title text := btrim(COALESCE("p_title", ''));
BEGIN
    IF "auth"."uid"() IS NULL THEN
        RAISE EXCEPTION 'You must be signed in to post.' USING ERRCODE = '42501';
    END IF;

    -- viewer is a ban, tested by name (CLAUDE.md, Roles).
    IF "public"."get_my_role"() IS NOT DISTINCT FROM 'viewer' THEN
        RAISE EXCEPTION 'Your account cannot post.' USING ERRCODE = '42501';
    END IF;

    IF char_length(clean_title) < 1 OR char_length(clean_title) > 100 OR clean_title ~ '[\r\n]' THEN
        RAISE EXCEPTION 'A post needs a title of up to 100 characters, on one line.' USING ERRCODE = '22023';
    END IF;

    IF "p_tag" IS NULL OR NOT ("p_tag" = ANY ("public"."forum_tags"())) THEN
        RAISE EXCEPTION 'Pick a category for the post.' USING ERRCODE = '22023';
    END IF;

    -- A forum post also opens a Discord post, so a burst costs twice.
    IF EXISTS (
        SELECT 1 FROM public.forum_threads
        WHERE author_id = "auth"."uid"()
          AND created_at > now() - interval '2 minutes'
    ) THEN
        RAISE EXCEPTION 'Slow down - you can start a new post once every 2 minutes.'
            USING ERRCODE = '53400';
    END IF;

    INSERT INTO public.forum_threads (title, tag, author_id)
    VALUES (clean_title, "p_tag", "auth"."uid"())
    RETURNING id INTO new_id;

    INSERT INTO public.page_discussions (page_id, body, images)
    VALUES ('forum:' || new_id::text, COALESCE("p_body", ''), COALESCE("p_images", '{}'::text[]))
    RETURNING author_name INTO opener_name;

    UPDATE public.forum_threads SET author_name = opener_name WHERE id = new_id;

    RETURN new_id;
END;
$$;

ALTER FUNCTION "public"."create_forum_post"(text, text, text, text[]) OWNER TO "postgres";
REVOKE ALL ON FUNCTION "public"."create_forum_post"(text, text, text, text[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."create_forum_post"(text, text, text, text[]) FROM "anon";
GRANT EXECUTE ON FUNCTION "public"."create_forum_post"(text, text, text, text[]) TO "authenticated";

-- The post and its style together, so neither is ever there alone. create_forum_post
-- says who may post, how often, and what a title and a message may be.
CREATE OR REPLACE FUNCTION "public"."share_style"(
    "p_title" text, "p_body" text, "p_images" text[], "p_settings" jsonb, "p_css" text
)
RETURNS uuid
LANGUAGE "plpgsql" SECURITY DEFINER
SET "search_path" TO 'public'
AS $$
DECLARE
    new_id uuid;
BEGIN
    IF "auth"."uid"() IS NULL THEN
        RAISE EXCEPTION 'You must be signed in to share a style.' USING ERRCODE = '42501';
    END IF;

    new_id := public.create_forum_post("p_title", 'Style', "p_body", "p_images");

    INSERT INTO public.shared_styles (thread_id, settings, css)
    VALUES (new_id, COALESCE("p_settings", '{}'::jsonb), "p_css");

    RETURN new_id;
END;
$$;

ALTER FUNCTION "public"."share_style"(text, text, text[], jsonb, text) OWNER TO "postgres";
REVOKE ALL ON FUNCTION "public"."share_style"(text, text, text[], jsonb, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."share_style"(text, text, text[], jsonb, text) FROM "anon";
GRANT EXECUTE ON FUNCTION "public"."share_style"(text, text, text[], jsonb, text) TO "authenticated";

-- Its author puts a new version in the post. Returns the style's status, so the page can
-- say whether it waits.
CREATE OR REPLACE FUNCTION "public"."update_my_style"(
    "p_thread_id" uuid, "p_settings" jsonb, "p_css" text
)
RETURNS text
LANGUAGE "plpgsql" SECURITY DEFINER
SET "search_path" TO 'public'
AS $$
DECLARE
    target record;
    new_status text;
BEGIN
    IF "auth"."uid"() IS NULL THEN
        RAISE EXCEPTION 'You must be signed in.' USING ERRCODE = '42501';
    END IF;

    IF "public"."get_my_role"() IS NOT DISTINCT FROM 'viewer' THEN
        RAISE EXCEPTION 'Your account cannot share styles.' USING ERRCODE = '42501';
    END IF;

    SELECT ft.author_id, ft.status AS post_status, st.updated_at INTO target
    FROM public.shared_styles st
    JOIN public.forum_threads ft ON ft.id = st.thread_id
    WHERE st.thread_id = "p_thread_id"
    FOR UPDATE OF st;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'That style no longer exists.' USING ERRCODE = 'P0002';
    END IF;

    IF target.author_id IS DISTINCT FROM "auth"."uid"() THEN
        RAISE EXCEPTION 'You can only change a style you shared.' USING ERRCODE = '42501';
    END IF;

    IF target.post_status IS DISTINCT FROM 'visible' THEN
        RAISE EXCEPTION 'That forum post is closed.' USING ERRCODE = '22023';
    END IF;

    IF target.updated_at > now() - interval '1 minute' THEN
        RAISE EXCEPTION 'Slow down - you can change a style once a minute.' USING ERRCODE = '53400';
    END IF;

    UPDATE public.shared_styles
    SET settings = COALESCE("p_settings", '{}'::jsonb), css = "p_css"
    WHERE thread_id = "p_thread_id"
    RETURNING status INTO new_status;

    RETURN new_status;
END;
$$;

ALTER FUNCTION "public"."update_my_style"(uuid, jsonb, text) OWNER TO "postgres";
REVOKE ALL ON FUNCTION "public"."update_my_style"(uuid, jsonb, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."update_my_style"(uuid, jsonb, text) FROM "anon";
GRANT EXECUTE ON FUNCTION "public"."update_my_style"(uuid, jsonb, text) TO "authenticated";

-- One reviewer's answer is enough. They name the version they read: one changed since is
-- refused, so nobody can swap the stylesheet between the reading and the answer.
CREATE OR REPLACE FUNCTION "public"."review_style"(
    "p_thread_id" uuid, "p_approve" boolean, "p_note" text, "p_updated_at" timestamptz
)
RETURNS text
LANGUAGE "plpgsql" SECURITY DEFINER
SET "search_path" TO 'public'
AS $$
DECLARE
    target record;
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

    IF target.status IS DISTINCT FROM 'waiting' OR target.post_status IS DISTINCT FROM 'visible' THEN
        RAISE EXCEPTION 'That style is not waiting for a review.' USING ERRCODE = '22023';
    END IF;

    IF target.updated_at IS DISTINCT FROM "p_updated_at" THEN
        RAISE EXCEPTION 'Its author changed this style since you opened it. Load it again.'
            USING ERRCODE = '22023';
    END IF;

    IF NOT "p_approve" AND note = '' THEN
        RAISE EXCEPTION 'Say why, so its author can fix it.' USING ERRCODE = '22023';
    END IF;

    UPDATE public.shared_styles
    SET status = CASE WHEN "p_approve" THEN 'live' ELSE 'refused' END,
        review_note = CASE WHEN "p_approve" THEN '' ELSE note END,
        reviewed_by = "auth"."uid"()
    WHERE thread_id = "p_thread_id";

    IF target.author_id IS NOT NULL AND target.author_id IS DISTINCT FROM "auth"."uid"() THEN
        INSERT INTO public.user_notifications (user_id, message, link)
        VALUES (
            target.author_id,
            'Your style "' || target.title || '" was '
                || CASE WHEN "p_approve" THEN 'approved: anyone can try it now.'
                        ELSE 'refused. Staff Note: "' || note || '"' END,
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


-- The shop's cards, and the review team's queue, newest first. The caller's own policies
-- decide what comes back: this adds no right, so it is not a definer function. 'live' is
-- what anybody can try, with the caller's own styles that are not; 'waiting' is the queue.
-- The stylesheet itself is read when somebody tries the style. A card's picture is the
-- opening message's first, and goes when a moderator takes that message down.
CREATE OR REPLACE FUNCTION "public"."list_styles"("p_status" text, "p_limit" integer, "p_offset" integer)
RETURNS TABLE (
    "thread_id" uuid, "title" text, "author_name" text, "is_mine" boolean, "settings" jsonb,
    "css_size" integer, "status" text, "review_note" text, "picture" text, "replies" integer,
    "updated_at" timestamptz
)
LANGUAGE "sql" STABLE
SET "search_path" TO 'public'
AS $$
    SELECT st.thread_id, ft.title, ft.author_name, COALESCE(ft.author_id = auth.uid(), false),
           st.settings, octet_length(st.css), st.status, st.review_note, op.images[1],
           GREATEST(0, ft.post_count - 1), st.updated_at
    FROM public.shared_styles st
    JOIN public.forum_threads ft ON ft.id = st.thread_id AND ft.status = 'visible'
    LEFT JOIN LATERAL (
        SELECT CASE WHEN p.status = 'visible' THEN p.images END AS images
        FROM public.page_discussions p
        WHERE p.page_id = 'forum:' || ft.id::text AND p.parent_id IS NULL
        ORDER BY p.created_at, p.id
        LIMIT 1
    ) op ON true
    WHERE CASE WHEN "p_status" = 'waiting' THEN st.status = 'waiting'
               ELSE st.status = 'live' OR ft.author_id = auth.uid() END
    ORDER BY st.created_at DESC, st.thread_id
    LIMIT GREATEST(1, LEAST(COALESCE("p_limit", 24), 50))
    OFFSET GREATEST(0, COALESCE("p_offset", 0));
$$;

ALTER FUNCTION "public"."list_styles"(text, integer, integer) OWNER TO "postgres";
REVOKE ALL ON FUNCTION "public"."list_styles"(text, integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "public"."list_styles"(text, integer, integer) TO "anon";
GRANT EXECUTE ON FUNCTION "public"."list_styles"(text, integer, integer) TO "authenticated";


-- =========================================================================
-- 4. RENAMING, WITH THE SEVENTH CATEGORY
-- =========================================================================

-- Body carried from 20261004000003, with the rule for a post that carries a style.
CREATE OR REPLACE FUNCTION "public"."edit_my_forum_post"("p_thread_id" uuid, "p_title" text, "p_tag" text)
RETURNS timestamptz
LANGUAGE "plpgsql" SECURITY DEFINER
SET "search_path" TO 'public'
AS $$
DECLARE
    target record;
    clean_title text := btrim(COALESCE("p_title", ''));
    stamp timestamptz := now();
BEGIN
    IF "auth"."uid"() IS NULL THEN
        RAISE EXCEPTION 'You must be signed in.' USING ERRCODE = '42501';
    END IF;

    IF "public"."get_my_role"() IS NOT DISTINCT FROM 'viewer' THEN
        RAISE EXCEPTION 'Your account cannot edit posts.' USING ERRCODE = '42501';
    END IF;

    SELECT id, author_id, source, status, title, tag, edited_at INTO target
    FROM public.forum_threads WHERE id = "p_thread_id"
    FOR UPDATE;

    IF target.id IS NULL THEN
        RAISE EXCEPTION 'That forum post no longer exists.' USING ERRCODE = 'P0002';
    END IF;

    IF target.source IS DISTINCT FROM 'site' OR target.author_id IS DISTINCT FROM "auth"."uid"() THEN
        RAISE EXCEPTION 'You can only edit a post you started.' USING ERRCODE = '42501';
    END IF;

    IF target.status IS DISTINCT FROM 'visible' THEN
        RAISE EXCEPTION 'That forum post is closed.' USING ERRCODE = '22023';
    END IF;

    IF char_length(clean_title) < 1 OR char_length(clean_title) > 100 OR clean_title ~ '[\r\n]' THEN
        RAISE EXCEPTION 'A post needs a title of up to 100 characters, on one line.' USING ERRCODE = '22023';
    END IF;

    -- A post that carries a style stays in its category, where the shop's readers look.
    IF "p_tag" IS NULL OR NOT ("p_tag" = ANY ("public"."forum_tags"()))
       OR ("p_tag" <> 'Style' AND EXISTS (SELECT 1 FROM public.shared_styles WHERE thread_id = target.id)) THEN
        RAISE EXCEPTION 'Pick a category for the post.' USING ERRCODE = '22023';
    END IF;

    IF clean_title = target.title AND "p_tag" = target.tag THEN
        RETURN target.edited_at;
    END IF;

    IF target.edited_at > stamp - interval '5 minutes' THEN
        RAISE EXCEPTION 'Slow down - you can rename a post once every 5 minutes.'
            USING ERRCODE = '53400';
    END IF;

    INSERT INTO public.forum_thread_edits (thread_id, title, tag, edited_at, edited_by)
    VALUES (target.id, target.title, target.tag, stamp, "auth"."uid"());

    UPDATE public.forum_threads
    SET title = clean_title, tag = "p_tag", edited_at = stamp
    WHERE id = target.id;

    RETURN stamp;
END;
$$;

ALTER FUNCTION "public"."edit_my_forum_post"(uuid, text, text) OWNER TO "postgres";
REVOKE ALL ON FUNCTION "public"."edit_my_forum_post"(uuid, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."edit_my_forum_post"(uuid, text, text) FROM "anon";
GRANT EXECUTE ON FUNCTION "public"."edit_my_forum_post"(uuid, text, text) TO "authenticated";

-- Body carried from 20261004000003, with the same rule: a tag changed on Discord leaves a
-- post that carries a style where it is.
CREATE OR REPLACE FUNCTION "public"."discord_relay_forum_rename"(
    "p_discord_thread_id" text, "p_title" text, "p_tag" text
)
RETURNS void
LANGUAGE "plpgsql" SECURITY DEFINER
SET "search_path" TO 'public'
AS $$
DECLARE
    clean_title text := left(btrim(regexp_replace(COALESCE("p_title", ''), '[\r\n]+', ' ', 'g')), 100);
    target record;
    new_title text;
    new_tag text;
BEGIN
    IF "auth"."role"() IS DISTINCT FROM 'service_role' THEN
        RAISE EXCEPTION 'Permission denied: the relay only.' USING ERRCODE = '42501';
    END IF;

    SELECT ft.id, ft.title, ft.tag INTO target
    FROM public.forum_threads ft
    JOIN public.discord_threads dt ON dt.site_key = 'forum:' || ft.id::text
    WHERE dt.discord_thread_id = "p_discord_thread_id"
      AND ft.status = 'visible'
      AND (ft.edited_at IS NULL OR ft.edited_at IS NOT DISTINCT FROM dt.renamed_edit_at)
    FOR UPDATE OF ft;

    IF target.id IS NULL THEN
        RETURN;
    END IF;

    new_title := CASE WHEN clean_title <> '' THEN clean_title ELSE target.title END;
    new_tag := CASE WHEN "p_tag" = ANY ("public"."forum_tags"())
                     AND NOT EXISTS (SELECT 1 FROM public.shared_styles WHERE thread_id = target.id)
                    THEN "p_tag" ELSE target.tag END;

    IF new_title = target.title AND new_tag = target.tag THEN
        RETURN;
    END IF;

    INSERT INTO public.forum_thread_edits (thread_id, title, tag, edited_at, edited_by)
    VALUES (target.id, target.title, target.tag, now(), NULL);

    UPDATE public.forum_threads SET title = new_title, tag = new_tag
    WHERE id = target.id;
END;
$$;

ALTER FUNCTION "public"."discord_relay_forum_rename"(text, text, text) OWNER TO "postgres";
REVOKE ALL ON FUNCTION "public"."discord_relay_forum_rename"(text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."discord_relay_forum_rename"(text, text, text) FROM "anon";
REVOKE ALL ON FUNCTION "public"."discord_relay_forum_rename"(text, text, text) FROM "authenticated";
GRANT EXECUTE ON FUNCTION "public"."discord_relay_forum_rename"(text, text, text) TO "service_role";

-- Body carried from 20261004000002; the only change is where the categories are read.
CREATE OR REPLACE FUNCTION "public"."discord_relay_take_forum"(
    "p_discord_thread_id" text, "p_title" text, "p_tag" text,
    "p_author_discord_id" text, "p_author_name" text, "p_author_handle" text,
    "p_body" text, "p_images" text[]
)
RETURNS uuid
LANGUAGE "plpgsql" SECURITY DEFINER
SET "search_path" TO 'public'
AS $$
DECLARE
    new_id uuid;
    clean_title text := left(btrim(regexp_replace(COALESCE("p_title", ''), '[\r\n]+', ' ', 'g')), 100);
BEGIN
    IF "auth"."role"() IS DISTINCT FROM 'service_role' THEN
        RAISE EXCEPTION 'Permission denied: the relay only.' USING ERRCODE = '42501';
    END IF;

    IF EXISTS (SELECT 1 FROM public.discord_threads WHERE discord_thread_id = "p_discord_thread_id") THEN
        RETURN NULL;
    END IF;

    IF EXISTS (
        SELECT 1
        FROM auth.identities i
        JOIN public.user_roles ur ON ur.user_id = i.user_id
        WHERE i.provider = 'discord'
          AND i.provider_id = "p_author_discord_id"
          AND ur.role = 'viewer'
    ) THEN
        RETURN NULL;
    END IF;

    INSERT INTO public.forum_threads
        (title, tag, source, discord_author_id, discord_author_handle, author_name)
    VALUES
        (COALESCE(NULLIF(clean_title, ''), 'Untitled'),
         CASE WHEN "p_tag" = ANY ("public"."forum_tags"())
              THEN "p_tag" ELSE 'Discussion' END,
         'discord', "p_author_discord_id", NULLIF(left("p_author_handle", 32), ''),
         left(COALESCE(NULLIF(btrim("p_author_name"), ''), 'Discord member'), 80))
    RETURNING id INTO new_id;

    -- Linked from the moment the post was started on Discord, which its id
    -- records (a snowflake's top bits are milliseconds since 2015). Linked
    -- from now, a reply written in the seconds before this run would be older
    -- than the link, and skipped.
    INSERT INTO public.discord_threads (site_key, channel, discord_thread_id, last_message_id, linked_at)
    VALUES ('forum:' || new_id::text, 'forum', "p_discord_thread_id", "p_discord_thread_id",
            to_timestamp((floor("p_discord_thread_id"::numeric / 4194304) + 1420070400000) / 1000.0));

    PERFORM public.discord_relay_take(
        "p_discord_thread_id", "p_discord_thread_id",
        "p_author_discord_id", "p_author_name", "p_author_handle",
        "p_body", "p_images", NULL
    );

    RETURN new_id;
END;
$$;

ALTER FUNCTION "public"."discord_relay_take_forum"(text, text, text, text, text, text, text, text[]) OWNER TO "postgres";
REVOKE ALL ON FUNCTION "public"."discord_relay_take_forum"(text, text, text, text, text, text, text, text[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."discord_relay_take_forum"(text, text, text, text, text, text, text, text[]) FROM "anon";
REVOKE ALL ON FUNCTION "public"."discord_relay_take_forum"(text, text, text, text, text, text, text, text[]) FROM "authenticated";
GRANT EXECUTE ON FUNCTION "public"."discord_relay_take_forum"(text, text, text, text, text, text, text, text[]) TO "service_role";
