-- The site owner is on the tier list team without a row in tier_list_team
-- (set_tier_team_member refuses to write one), so the notices of 20261226000000,
-- which read the table alone, never reached them. Who is on the team is now one
-- function, tier_team_people(), which list_tier_team() and the notices both read,
-- and a banned account is told nothing.
--
-- 20261226000000 is pushed, so its function is replaced here rather than edited.

-- Every listed member, and every site owner, listed or not. is_maintainer is the
-- row's; an owner without a row reads true.
CREATE OR REPLACE FUNCTION "public"."tier_team_people"()
RETURNS TABLE ("user_id" uuid, "is_maintainer" boolean, "added_at" timestamptz)
LANGUAGE "sql"
STABLE
SET "search_path" TO 'public'
AS $$
    SELECT tm."user_id", tm."is_maintainer", tm."added_at" FROM "public"."tier_list_team" tm
    UNION ALL
    SELECT ur."user_id", true, NULL::timestamptz FROM "public"."user_roles" ur
    WHERE "public"."role_rank"(ur."role") >= "public"."role_rank"('owner')
      AND NOT EXISTS (SELECT 1 FROM "public"."tier_list_team" tm WHERE tm."user_id" = ur."user_id");
$$;

ALTER FUNCTION "public"."tier_team_people"() OWNER TO "postgres";
-- Read only inside the SECURITY DEFINER functions below, which run as its owner.
REVOKE ALL ON FUNCTION "public"."tier_team_people"() FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."tier_team_people"() FROM "anon";
REVOKE ALL ON FUNCTION "public"."tier_team_people"() FROM "authenticated";


-- Body carried from 20261225000001, with the team read from tier_team_people().
CREATE OR REPLACE FUNCTION "public"."list_tier_team"()
RETURNS TABLE (
    "user_id" uuid,
    "display_name" text,
    "is_maintainer" boolean,
    "site_owner" boolean,
    "banned" boolean,
    "added_at" timestamptz
)
LANGUAGE "plpgsql"
STABLE
SECURITY DEFINER
SET "search_path" TO 'public'
AS $$
BEGIN
    IF NOT "public"."is_tier_team_member"() THEN
        RAISE EXCEPTION 'Permission denied: only the tier list team may see the team.'
            USING ERRCODE = '42501';
    END IF;

    RETURN QUERY
    WITH "owners" AS (
        SELECT ur."user_id" FROM "public"."user_roles" ur
        WHERE "public"."role_rank"(ur."role") >= "public"."role_rank"('owner')
    )
    SELECT p."user_id",
           COALESCE("public"."public_account_name"(p."user_id"), 'Anonymous'),
           p."is_maintainer" OR p."user_id" IN (SELECT o."user_id" FROM "owners" o),
           p."user_id" IN (SELECT o."user_id" FROM "owners" o),
           COALESCE(ur."role" IS NOT DISTINCT FROM 'viewer', false),
           p."added_at"
    FROM "public"."tier_team_people"() p
    LEFT JOIN "public"."user_roles" ur ON ur."user_id" = p."user_id"
    ORDER BY 4 DESC, 3 DESC, lower(COALESCE("public"."public_account_name"(p."user_id"), ''));
END;
$$;

ALTER FUNCTION "public"."list_tier_team"() OWNER TO "postgres";
REVOKE ALL ON FUNCTION "public"."list_tier_team"() FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."list_tier_team"() FROM "anon";
GRANT EXECUTE ON FUNCTION "public"."list_tier_team"() TO "authenticated";


-- Body carried from 20261226000000, with the new-submission notice sent to the team
-- as tier_team_people() counts it, banned accounts left out.
CREATE OR REPLACE FUNCTION "public"."notify_tier_list_submission"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
    "list_name" text;
    "page" constant text := 'systems/tierlist/index.html';
BEGIN
    SELECT COALESCE(NULLIF(btrim(tl."author_name"), ''), 'the tier list') INTO "list_name"
    FROM "public"."tier_lists" tl WHERE tl."id" = NEW."list_id";

    IF TG_OP = 'INSERT' THEN
        IF NEW."status" = 'open' THEN
            INSERT INTO "public"."user_notifications" ("user_id", "message", "link")
            SELECT p."user_id",
                   NEW."author_name" || ' sent a submission to ' || "list_name" || '.',
                   "page" || '#tier-team-section'
            FROM "public"."tier_team_people"() p
            LEFT JOIN "public"."user_roles" ur ON ur."user_id" = p."user_id"
            WHERE p."user_id" IS DISTINCT FROM NEW."author_id"
              AND ur."role" IS DISTINCT FROM 'viewer';
        END IF;
        RETURN NEW;
    END IF;

    IF OLD."status" IS NOT DISTINCT FROM NEW."status"
       OR NEW."status" NOT IN ('applied', 'rejected', 'outdated')
       OR NEW."author_id" IS NULL
       OR NEW."author_id" IS NOT DISTINCT FROM "auth"."uid"() THEN
        RETURN NEW;
    END IF;

    INSERT INTO "public"."user_notifications" ("user_id", "message", "link")
    VALUES (
        NEW."author_id",
        'Your submission to ' || "list_name" || CASE NEW."status"
            WHEN 'applied' THEN ' was applied.'
            WHEN 'rejected' THEN ' was rejected.'
            ELSE ' closed as outdated: the list changed while it was open.'
        END,
        CASE WHEN NEW."status" = 'applied' THEN "page" ELSE "page" || '#tier-team-section' END
    );
    RETURN NEW;
END;
$$;

ALTER FUNCTION "public"."notify_tier_list_submission"() OWNER TO "postgres";
REVOKE ALL ON FUNCTION "public"."notify_tier_list_submission"() FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."notify_tier_list_submission"() FROM "anon";
REVOKE ALL ON FUNCTION "public"."notify_tier_list_submission"() FROM "authenticated";
