-- Lost edits (v1.4): a submission records which version of the page it started from, so
-- that approving it can tell a part somebody else changed meanwhile from a part nobody
-- touched. Before this, approval wrote each part over the live page whatever had happened
-- to it since, and a second edit to one part undid the first.
--
-- 1. pending_revisions.based_on: the page's updated_at when the editor opened it. It is the
--    author's own claim: a wrong one can only hide a clash from the check, and a reviewer
--    still reviews the edit. NULL on everything sent before, which is checked as before.
-- 2. get_page_as_of(page, time): the page as it was at a time, read from History the way
--    get_page_after_revision reads it. The editor uses it to restore an old draft without
--    undoing what was approved since, and approval to see what changed since an edit began.
-- 3. Page reports: their messages in the owner's wording, and Missing content as a reason.


-- =========================================================================
-- 1. WHERE AN EDIT STARTED
-- =========================================================================

ALTER TABLE "public"."pending_revisions" ADD COLUMN IF NOT EXISTS "based_on" timestamptz;


-- =========================================================================
-- 2. THE PAGE AS IT WAS AT A TIME
-- =========================================================================

-- archive_page_version keeps the content each update replaced, stamped with that update's
-- time, and stamp_page_update gives the live row the same time. So what was live at p_at is
-- the first snapshot taken after p_at, or the live page if nothing changed since.
-- SECURITY DEFINER because page_history is staff-only. What it returns was live content,
-- readable by everyone at the time, as with get_page_after_revision. NULL for no time, or a
-- page with no row.
CREATE OR REPLACE FUNCTION "public"."get_page_as_of"("p_page_id" text, "p_at" timestamptz)
RETURNS jsonb
LANGUAGE "sql" STABLE SECURITY DEFINER
SET "search_path" TO 'public'
AS $$
    SELECT CASE
        WHEN "p_at" IS NULL OR "p"."page_id" IS NULL THEN NULL
        ELSE COALESCE(
            (SELECT jsonb_build_object('desc_data', "h"."desc_data", 'frame_data', "h"."frame_data", 'source', 'snapshot')
               FROM "public"."page_history" AS "h"
              WHERE "h"."page_id" = "p_page_id" AND "h"."version_timestamp" > "p_at"
              ORDER BY "h"."version_timestamp" ASC
              LIMIT 1),
            jsonb_build_object('desc_data', "p"."desc_data", 'frame_data', "p"."frame_data", 'source', 'live'))
    END
    FROM (SELECT 1) AS "one"
    LEFT JOIN "public"."page_data" AS "p" ON "p"."page_id" = "p_page_id";
$$;

ALTER FUNCTION "public"."get_page_as_of"(text, timestamptz) OWNER TO "postgres";
REVOKE ALL ON FUNCTION "public"."get_page_as_of"(text, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "public"."get_page_as_of"(text, timestamptz) TO "anon";
GRANT EXECUTE ON FUNCTION "public"."get_page_as_of"(text, timestamptz) TO "authenticated";

COMMENT ON FUNCTION "public"."get_page_as_of"(text, timestamptz) IS
    'The page as it was at a time: the first page_history snapshot taken after it, or the live page if there is none. NULL for no time or a page with no row.';


-- =========================================================================
-- 3. PAGE REPORTS: THE WORDING, AND MISSING CONTENT
-- =========================================================================

ALTER TABLE "public"."content_reports" DROP CONSTRAINT IF EXISTS "content_reports_reason_check";
ALTER TABLE "public"."content_reports" ADD CONSTRAINT "content_reports_reason_check" CHECK ("reason" = ANY (ARRAY[
    'spam'::text, 'harassment'::text, 'off_topic'::text, 'other'::text,
    'outdated'::text, 'wrong'::text, 'broken'::text, 'missing'::text
]));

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
    IF "p_reason" IS NULL OR NOT ("p_reason" = ANY (ARRAY['outdated', 'wrong', 'broken', 'missing', 'other'])) THEN
        RAISE EXCEPTION 'Pick what is wrong with the page.' USING ERRCODE = '22023';
    END IF;
    IF note = '' OR char_length(note) > 500 THEN
        RAISE EXCEPTION 'Say what is wrong. 500-character limit.' USING ERRCODE = '22023';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.site_pages WHERE page_id = "p_page_id") THEN
        RAISE EXCEPTION 'That page does not exist.' USING ERRCODE = 'P0002';
    END IF;

    IF caller IS NULL THEN
        SELECT count(*) INTO waiting FROM public.content_reports
         WHERE target_type = 'page' AND page_id = "p_page_id" AND status = 'open' AND reporter_id IS NULL;
        IF waiting >= 5 THEN
            RAISE EXCEPTION 'This page has received too many anonymous reports already. Please sign in to send yours.'
                USING ERRCODE = '53400';
        END IF;
        SELECT count(*) INTO waiting FROM public.content_reports
         WHERE target_type = 'page' AND reporter_id IS NULL AND created_at > now() - interval '10 minutes';
        IF waiting >= 20 THEN
            RAISE EXCEPTION 'A lot of reports just came in. Please wait for a few minutes, or try signing in and reporting instead.'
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
        RAISE EXCEPTION 'Report is either closed or has disappeared.' USING ERRCODE = 'P0002';
    END IF;
    RETURN CASE WHEN "p_status" = 'actioned' THEN 'Report done.' ELSE 'Report dismissed.' END;
END;
$$;

ALTER FUNCTION "public"."resolve_page_report"(uuid, text) OWNER TO "postgres";
REVOKE ALL ON FUNCTION "public"."resolve_page_report"(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."resolve_page_report"(uuid, text) FROM "anon";
GRANT EXECUTE ON FUNCTION "public"."resolve_page_report"(uuid, text) TO "authenticated";
