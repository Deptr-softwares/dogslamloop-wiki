-- Keeping pages true (v1.4): when a page last changed, the newest game version for every
-- reader, and reports of a page's issues from anyone.
--
-- 1. page_data.updated_at: when the page's content last changed, stamped by the database
--    on every write, so no writer has to remember it and none can set it. Existing pages
--    start from their newest History snapshot: archive_page_version writes one on every
--    update, stamped with the time of that update.
-- 2. latest_game_version(): the newest game update's version and day. game_updates stays
--    staff-only, since its rows name who added them.
-- 3. Page reports: content_reports takes a page as its target, with reasons of its own.
--    Anyone files one through report_page_issue, signed in or not; reviewers list and
--    close them through list_page_reports and resolve_page_report. Moderators' reports on
--    posts are as they were, and their list and their answer keep to those.


-- =========================================================================
-- 1. WHEN A PAGE LAST CHANGED
-- =========================================================================

ALTER TABLE "public"."page_data" ADD COLUMN IF NOT EXISTS "updated_at" timestamptz;

UPDATE "public"."page_data" AS pd
SET "updated_at" = COALESCE(
    (SELECT max(ph."version_timestamp") FROM "public"."page_history" AS ph WHERE ph."page_id" = pd."page_id"),
    pd."created_at")
WHERE pd."updated_at" IS NULL;

ALTER TABLE "public"."page_data" ALTER COLUMN "updated_at" SET DEFAULT now();

-- Only a change to what readers see moves the date, and a writer's own value is never
-- kept: the date is the database's.
CREATE OR REPLACE FUNCTION "public"."stamp_page_update"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public'
    AS $$
BEGIN
    IF TG_OP = 'INSERT'
       OR NEW.desc_data IS DISTINCT FROM OLD.desc_data
       OR NEW.frame_data IS DISTINCT FROM OLD.frame_data THEN
        NEW.updated_at := now();
    ELSE
        NEW.updated_at := OLD.updated_at;
    END IF;
    RETURN NEW;
END;
$$;

ALTER FUNCTION "public"."stamp_page_update"() OWNER TO "postgres";
REVOKE ALL ON FUNCTION "public"."stamp_page_update"() FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."stamp_page_update"() FROM "anon";
REVOKE ALL ON FUNCTION "public"."stamp_page_update"() FROM "authenticated";

CREATE OR REPLACE TRIGGER "trigger_stamp_page_update"
    BEFORE INSERT OR UPDATE ON "public"."page_data"
    FOR EACH ROW EXECUTE FUNCTION "public"."stamp_page_update"();


-- =========================================================================
-- 2. THE NEWEST GAME VERSION
-- =========================================================================

-- Its version and day only. A definer function, since readers cannot read game_updates.
CREATE OR REPLACE FUNCTION "public"."latest_game_version"()
RETURNS TABLE ("version" text, "released_at" timestamptz)
LANGUAGE "sql" STABLE SECURITY DEFINER
SET "search_path" TO 'public'
AS $$
    SELECT gu."version", gu."released_at"
    FROM public.game_updates AS gu
    WHERE gu."released_at" <= now()
    ORDER BY gu."released_at" DESC, gu."created_at" DESC
    LIMIT 1;
$$;

ALTER FUNCTION "public"."latest_game_version"() OWNER TO "postgres";
REVOKE ALL ON FUNCTION "public"."latest_game_version"() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "public"."latest_game_version"() TO "anon";
GRANT EXECUTE ON FUNCTION "public"."latest_game_version"() TO "authenticated";


-- =========================================================================
-- 3. REPORTS OF A PAGE'S ISSUES
-- =========================================================================

-- A page has no uuid of its own: a page report names its page_id and no target_id.
ALTER TABLE "public"."content_reports" ALTER COLUMN "target_id" DROP NOT NULL;

ALTER TABLE "public"."content_reports" DROP CONSTRAINT IF EXISTS "content_reports_target_check";
ALTER TABLE "public"."content_reports" ADD CONSTRAINT "content_reports_target_check" CHECK (
    ("target_type" = 'page' AND "target_id" IS NULL AND "page_id" IS NOT NULL)
    OR ("target_type" <> 'page' AND "target_id" IS NOT NULL));

ALTER TABLE "public"."content_reports" DROP CONSTRAINT IF EXISTS "content_reports_reason_check";
ALTER TABLE "public"."content_reports" ADD CONSTRAINT "content_reports_reason_check" CHECK ("reason" = ANY (ARRAY[
    'spam'::text, 'harassment'::text, 'off_topic'::text, 'other'::text,
    'outdated'::text, 'wrong'::text, 'broken'::text
]));

-- One open report a person on a page. A signed-out reader has no person to count by.
CREATE UNIQUE INDEX IF NOT EXISTS "content_reports_one_open_page_report_idx"
    ON "public"."content_reports" ("page_id", "reporter_id")
    WHERE "target_type" = 'page' AND "status" = 'open' AND "reporter_id" IS NOT NULL;

-- Signed out is allowed. The limits stand in for an account: at most 5 open signed-out
-- reports on a page, and 20 signed-out reports on the whole site in 10 minutes.
CREATE OR REPLACE FUNCTION "public"."report_page_issue"("p_page_id" text, "p_reason" text, "p_note" text)
RETURNS text
LANGUAGE "plpgsql" SECURITY DEFINER
SET "search_path" TO 'public'
AS $$
DECLARE
    caller uuid := auth.uid();
    caller_meta jsonb;
    caller_email text;
    caller_name text := '';
    note text := btrim(COALESCE("p_note", ''));
    waiting int;
BEGIN
    IF caller IS NOT NULL AND "public"."get_my_role"() IS NOT DISTINCT FROM 'viewer' THEN
        RAISE EXCEPTION 'Your account cannot send reports.' USING ERRCODE = '42501';
    END IF;
    IF "p_reason" IS NULL OR NOT ("p_reason" = ANY (ARRAY['outdated', 'wrong', 'broken', 'other'])) THEN
        RAISE EXCEPTION 'Pick what is wrong with the page.' USING ERRCODE = '22023';
    END IF;
    IF note = '' OR char_length(note) > 500 THEN
        RAISE EXCEPTION 'Say what is wrong, in up to 500 characters.' USING ERRCODE = '22023';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.site_pages WHERE page_id = "p_page_id") THEN
        RAISE EXCEPTION 'That page does not exist.' USING ERRCODE = 'P0002';
    END IF;

    IF caller IS NULL THEN
        SELECT count(*) INTO waiting FROM public.content_reports
         WHERE target_type = 'page' AND page_id = "p_page_id" AND status = 'open' AND reporter_id IS NULL;
        IF waiting >= 5 THEN
            RAISE EXCEPTION 'This page has several reports from signed-out readers waiting already. Sign in to send yours.'
                USING ERRCODE = '53400';
        END IF;
        SELECT count(*) INTO waiting FROM public.content_reports
         WHERE target_type = 'page' AND reporter_id IS NULL AND created_at > now() - interval '10 minutes';
        IF waiting >= 20 THEN
            RAISE EXCEPTION 'Many reports came in just now. Try again in a few minutes, or sign in.'
                USING ERRCODE = '53400';
        END IF;
    ELSE
        IF EXISTS (SELECT 1 FROM public.content_reports
                    WHERE target_type = 'page' AND page_id = "p_page_id" AND reporter_id = caller AND status = 'open') THEN
            RAISE EXCEPTION 'Your last report on this page is still waiting for a reviewer.' USING ERRCODE = '53400';
        END IF;
        SELECT email, raw_user_meta_data INTO caller_email, caller_meta FROM auth.users WHERE id = caller;
        caller_name := COALESCE(
            NULLIF(caller_meta->>'display_name', ''),
            NULLIF(caller_meta->>'full_name', ''),
            NULLIF(caller_meta->'custom_claims'->>'global_name', ''),
            NULLIF(caller_meta->>'user_name', ''),
            NULLIF(split_part(COALESCE(caller_email, ''), '@', 1), ''),
            'Unknown'
        );
    END IF;

    INSERT INTO public.content_reports (target_type, target_id, page_id, reporter_id, reporter_name, reason, note)
    VALUES ('page', NULL, "p_page_id", caller, caller_name, "p_reason", note);
    RETURN 'Sent. A reviewer will take a look.';
END;
$$;

ALTER FUNCTION "public"."report_page_issue"(text, text, text) OWNER TO "postgres";
REVOKE ALL ON FUNCTION "public"."report_page_issue"(text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "public"."report_page_issue"(text, text, text) TO "anon";
GRANT EXECUTE ON FUNCTION "public"."report_page_issue"(text, text, text) TO "authenticated";

-- The review team's queue of page reports, newest first, with the page's name and address.
CREATE OR REPLACE FUNCTION "public"."list_page_reports"("p_status" text DEFAULT 'open')
RETURNS TABLE (
    "id" uuid, "created_at" timestamptz, "page_id" text, "page_name" text, "page_url" text,
    "reporter_name" text, "signed_in" boolean, "reason" text, "note" text, "status" text
)
LANGUAGE "plpgsql" SECURITY DEFINER
SET "search_path" TO 'public'
AS $$
BEGIN
    IF NOT "public"."is_staff"() THEN
        RAISE EXCEPTION 'Permission denied: only the review team reads page reports.' USING ERRCODE = '42501';
    END IF;
    RETURN QUERY
    SELECT r.id, r.created_at, r.page_id, sp.name, sp.url, r.reporter_name,
           (r.reporter_id IS NOT NULL OR r.reporter_name <> ''), r.reason, r.note, r.status
    FROM public.content_reports AS r
    LEFT JOIN public.site_pages AS sp ON sp.page_id = r.page_id
    WHERE r.target_type = 'page' AND ("p_status" = 'all' OR r.status = "p_status")
    ORDER BY r.created_at DESC
    LIMIT 200;
END;
$$;

ALTER FUNCTION "public"."list_page_reports"(text) OWNER TO "postgres";
REVOKE ALL ON FUNCTION "public"."list_page_reports"(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."list_page_reports"(text) FROM "anon";
GRANT EXECUTE ON FUNCTION "public"."list_page_reports"(text) TO "authenticated";

CREATE OR REPLACE FUNCTION "public"."resolve_page_report"("p_report_id" uuid, "p_status" text)
RETURNS text
LANGUAGE "plpgsql" SECURITY DEFINER
SET "search_path" TO 'public'
AS $$
BEGIN
    IF NOT "public"."is_staff"() THEN
        RAISE EXCEPTION 'Permission denied: only the review team closes page reports.' USING ERRCODE = '42501';
    END IF;
    IF "p_status" IS DISTINCT FROM 'actioned' AND "p_status" IS DISTINCT FROM 'dismissed' THEN
        RAISE EXCEPTION 'A report is closed as actioned or dismissed.' USING ERRCODE = '22023';
    END IF;
    UPDATE public.content_reports
       SET status = "p_status", resolved_at = now(), resolved_by = auth.uid()
     WHERE id = "p_report_id" AND target_type = 'page' AND status = 'open';
    IF NOT FOUND THEN
        RAISE EXCEPTION 'That report is closed already, or gone.' USING ERRCODE = 'P0002';
    END IF;
    RETURN CASE WHEN "p_status" = 'actioned' THEN 'Report done.' ELSE 'Report dismissed.' END;
END;
$$;

ALTER FUNCTION "public"."resolve_page_report"(uuid, text) OWNER TO "postgres";
REVOKE ALL ON FUNCTION "public"."resolve_page_report"(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."resolve_page_report"(uuid, text) FROM "anon";
GRANT EXECUTE ON FUNCTION "public"."resolve_page_report"(uuid, text) TO "authenticated";

-- The moderators' list and answer, as they were, kept to reports on posts.
CREATE OR REPLACE FUNCTION "public"."list_content_reports"("p_status" text DEFAULT 'open')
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
    "post_images" text[]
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
           d.images
    FROM public.content_reports r
    LEFT JOIN public.page_discussions d ON d.id = r.target_id
    WHERE r.target_type <> 'page' AND ("p_status" = 'all' OR r.status = "p_status")
    ORDER BY r.created_at DESC
    LIMIT 200;
END;
$$;

CREATE OR REPLACE FUNCTION "public"."resolve_content_report"(
    "p_report_id" uuid,
    "p_status" text,
    "p_note" text DEFAULT NULL
) RETURNS text
LANGUAGE "plpgsql" SECURITY DEFINER
SET "search_path" TO 'public'
AS $$
BEGIN
    IF NOT "public"."can_moderate"() THEN
        RAISE EXCEPTION 'Permission denied: you cannot resolve reports.'
            USING ERRCODE = '42501';
    END IF;
    IF "p_status" IS DISTINCT FROM 'actioned' AND "p_status" IS DISTINCT FROM 'dismissed' THEN
        RAISE EXCEPTION 'A report is resolved as actioned or dismissed, not %.', "p_status"
            USING ERRCODE = '22023';
    END IF;
    UPDATE public.content_reports
    SET status = "p_status",
        resolved_at = now(),
        resolved_by = auth.uid(),
        resolution_note = NULLIF(btrim(COALESCE("p_note", '')), '')
    WHERE id = "p_report_id" AND target_type <> 'page';
    IF NOT FOUND THEN
        RAISE EXCEPTION 'That report no longer exists.' USING ERRCODE = 'P0002';
    END IF;
    RETURN 'Report ' || "p_status" || '.';
END;
$$;

REVOKE ALL ON FUNCTION "public"."list_content_reports"(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."list_content_reports"(text) FROM "anon";
GRANT EXECUTE ON FUNCTION "public"."list_content_reports"(text) TO "authenticated";
REVOKE ALL ON FUNCTION "public"."resolve_content_report"(uuid, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."resolve_content_report"(uuid, text, text) FROM "anon";
GRANT EXECUTE ON FUNCTION "public"."resolve_content_report"(uuid, text, text) TO "authenticated";
