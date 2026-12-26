-- Inbox notices for the tier list team's submissions.
--
-- Nobody was told about a submission: members found a new one only by opening the
-- Tier List page, and its author never heard how it ended. A submission changes
-- state in five places (applied, the outdated cascade inside the apply, a vote at
-- -2, a force reject, a withdrawal), so the notices come from one trigger on the
-- table rather than from each of them.
--
-- - A new submission tells every team member but its author.
-- - Applied, rejected or outdated tells its author, unless they closed it
--   themselves. A withdrawal tells nobody.
--
-- The trigger function is SECURITY DEFINER because the team table is readable by
-- no role but its owner.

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
            SELECT t."user_id",
                   NEW."author_name" || ' sent a submission to ' || "list_name" || '.',
                   "page" || '#tier-team-section'
            FROM "public"."tier_list_team" t
            WHERE t."user_id" IS DISTINCT FROM NEW."author_id";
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

CREATE OR REPLACE TRIGGER "trigger_notify_tier_list_submission"
    AFTER INSERT OR UPDATE OF "status" ON "public"."tier_list_submissions"
    FOR EACH ROW EXECUTE FUNCTION "public"."notify_tier_list_submission"();
