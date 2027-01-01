-- Seven badges found on the site, earned in the browser (v1.5, batch 9.2).
--
--   hidden      boom (Boomcat's picture on the Main Dashboard), spooky-season (the
--               Shadow theme with the orange accent), lost (a page that is not there),
--               slow-motion (a clip at 0.25x), konami-code (the Konami Code on the Main
--               Dashboard). The badges page shows ??? until one is theirs.
--   visiting    full-roster (every character page), tourist (every page in the
--               sidebar), counted in the browser against the sidebar as it is then.
--
-- The site finds them and claims them through claim_badge(), which gives only these
-- seven, to a signed-in account that is not a Viewer. Anyone could call it for all
-- seven without doing anything: the owner's call, "Fine, they are for fun". Which
-- pages someone opened never leaves the browser; only the badge reaches the account.
-- The ids and names are also in window.SITE_BADGES (js/utility/user_badges.js).

CREATE OR REPLACE FUNCTION "public"."badge_name"("badge" text)
RETURNS text
LANGUAGE "sql" STABLE
SET "search_path" TO 'public'
AS $$
    SELECT CASE split_part("badge", ':', 1)
        WHEN 'rank-novice' THEN 'Novice Editor'
        WHEN 'rank-apprentice' THEN 'Apprentice Editor'
        WHEN 'rank-journeyman' THEN 'Journeyman Editor'
        WHEN 'rank-adept' THEN 'Adept Editor'
        WHEN 'rank-experienced' THEN 'Experienced Editor'
        WHEN 'rank-senior' THEN 'Senior Editor'
        WHEN 'rank-master' THEN 'Master Editor'
        WHEN 'rank-grandmaster' THEN 'Grandmaster Editor'
        WHEN 'rank-virtuoso' THEN 'Virtuoso'
        WHEN 'specialist' THEN 'Specialist'
        WHEN 'jack-of-all-trades' THEN 'Jack of all Trades'
        WHEN 'master-of-all' THEN 'Master of all'
        WHEN 'first-responder' THEN 'First Responder'
        WHEN 'frame-data' THEN 'Frame Data''er'
        WHEN 'combo-page' THEN 'Combo Page (Funny since 2026)'
        WHEN 'historian' THEN 'Historian'
        WHEN 'hello-world' THEN 'Hello World!'
        WHEN 'regular' THEN 'Regular'
        WHEN 'chatterbox' THEN 'Chatterbox'
        WHEN 'yapper' THEN 'Yapper'
        WHEN 'stylist' THEN 'Stylist'
        WHEN 'supplier' THEN 'Supplier'
        WHEN 'page-expert' THEN 'Page Expert'
        WHEN 'one-year-in' THEN 'One Year In'
        WHEN 'dedicated' THEN 'Dedicated'
        WHEN 'devoted' THEN 'Devoted'
        WHEN 'boom' THEN 'Boom!'
        WHEN 'spooky-season' THEN 'Spooky Season'
        WHEN 'lost' THEN 'Lost'
        WHEN 'slow-motion' THEN 'Slow Motion'
        WHEN 'konami-code' THEN 'Konami Code'
        WHEN 'full-roster' THEN 'Full Roster'
        WHEN 'tourist' THEN 'Tourist'
        WHEN 'boomcat-editor' THEN 'Boomcat Editor'
        WHEN 'star-editor' THEN 'Star Editor'
        WHEN 'certified-editor' THEN 'Certified Editor'
        WHEN 'goat' THEN 'GOAT'
    END || COALESCE((
        SELECT ' (' || sp."name" || ')' FROM "public"."site_pages" sp
        WHERE sp."page_id" = NULLIF(split_part("badge", ':', 2), '')
    ), '');
$$;

REVOKE ALL ON FUNCTION "public"."badge_name"(text) FROM PUBLIC, "anon", "authenticated";

-- Gives the caller one of the seven. Returns its name, or NULL when they hold it
-- already, so the site says so only the first time.
CREATE OR REPLACE FUNCTION "public"."claim_badge"("badge_id" text)
RETURNS text
LANGUAGE "plpgsql" SECURITY DEFINER
SET "search_path" TO 'public'
AS $$
DECLARE
    "caller" uuid := "auth"."uid"();
BEGIN
    IF "caller" IS NULL THEN
        RAISE EXCEPTION 'Permission denied: sign in to earn a badge.' USING ERRCODE = '42501';
    END IF;
    IF "public"."get_my_role"() IS NOT DISTINCT FROM 'viewer' THEN
        RAISE EXCEPTION 'Permission denied: this account cannot earn badges.' USING ERRCODE = '42501';
    END IF;
    IF "badge_id" IS NULL OR NOT ("badge_id" = ANY (ARRAY[
            'boom', 'spooky-season', 'lost', 'slow-motion', 'konami-code', 'full-roster', 'tourist'])) THEN
        RAISE EXCEPTION 'That badge is not one the site finds.' USING ERRCODE = '22023';
    END IF;

    -- Locked, so two claims at once cannot both give it.
    INSERT INTO "public"."user_profiles" ("user_id") VALUES ("caller") ON CONFLICT ("user_id") DO NOTHING;
    PERFORM 1 FROM "public"."user_profiles" up WHERE up."user_id" = "caller" FOR UPDATE;
    IF EXISTS (SELECT 1 FROM "public"."user_profiles" up
               WHERE up."user_id" = "caller" AND "badge_id" = ANY (up."badges")) THEN
        RETURN NULL;
    END IF;

    PERFORM "public"."give_badges"("caller", ARRAY["badge_id"]);
    RETURN "public"."badge_name"("badge_id");
END;
$$;

ALTER FUNCTION "public"."claim_badge"(text) OWNER TO "postgres";

REVOKE ALL ON FUNCTION "public"."claim_badge"(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."claim_badge"(text) FROM "anon";
GRANT EXECUTE ON FUNCTION "public"."claim_badge"(text) TO "authenticated";
