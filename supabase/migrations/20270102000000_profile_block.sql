-- The Profile Block on a User page draws its person's real standing from the account:
-- role, editor rank, badges, Expert of, the month they joined and how many of their
-- edits were approved. All but the last already come through get_public_profiles and
-- get_user_expert_pages. The count did not: pending_revisions is the review team's to
-- read, so nobody else could count anybody's approved edits.
--
-- user_page_edit_count gives that one number, counted as the editor ranks count it
-- (badge_counts), and only where its person chose to show it:
--   - to the person and to staff, always (the editor's preview of their own page);
--   - to anyone else, when their User page holds a Profile Block whose Edits row is
--     ticked, and their profile is not private (user_page's own rule: a private
--     profile's User page is its person's and staff's).
-- Everyone else gets NULL, as for an account that does not exist.

CREATE OR REPLACE FUNCTION "public"."user_page_edit_count"("p_user_id" uuid)
RETURNS bigint
LANGUAGE "plpgsql" STABLE SECURITY DEFINER
SET "search_path" TO 'public'
AS $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM "auth"."users" au WHERE au."id" = "p_user_id") THEN
        RETURN NULL;
    END IF;

    IF NOT ("p_user_id" IS NOT DISTINCT FROM "auth"."uid"() OR COALESCE("public"."is_staff"(), false)) THEN
        -- A Block anywhere on the page, folders and accordions included; an Edits row
        -- that was never written counts as ticked, as a new Block has it.
        IF NOT EXISTS (
            SELECT 1 FROM "public"."page_data" pd
            WHERE pd."page_id" = 'user:' || "p_user_id"::text
              AND pd."page_type" = 'user'
              AND jsonb_path_exists(pd."desc_data", 'lax $.** ? (@.type == "profile" && !(@.edits == false))')
        ) THEN
            RETURN NULL;
        END IF;
        IF EXISTS (
            SELECT 1 FROM "public"."user_profiles" up
            WHERE up."user_id" = "p_user_id" AND up."is_private" IS TRUE
        ) THEN
            RETURN NULL;
        END IF;
    END IF;

    RETURN ("public"."badge_counts"("p_user_id")->>'approved')::bigint;
END;
$$;

ALTER FUNCTION "public"."user_page_edit_count"(uuid) OWNER TO "postgres";

REVOKE ALL ON FUNCTION "public"."user_page_edit_count"(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."user_page_edit_count"(uuid) FROM "anon";
-- A User page is read signed out as well as in.
GRANT EXECUTE ON FUNCTION "public"."user_page_edit_count"(uuid) TO "anon";
GRANT EXECUTE ON FUNCTION "public"."user_page_edit_count"(uuid) TO "authenticated";
