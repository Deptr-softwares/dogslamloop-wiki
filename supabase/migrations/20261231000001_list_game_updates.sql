-- The games page's News lists each game's own updates beside the blog and the site's.
--
-- The Game Updates list (game_updates, 20261220000000) is read by staff only: it holds
-- who added each version, for First Responder. A reader needs two of its fields, the
-- version and the day it came out, so they get those through one function and never
-- the table, whose policy and grants stay as they are.
--
-- SECURITY DEFINER, since the table's only policy is the staff one. It reads and never
-- writes. A version dated later than now is one an admin entered ahead: not out yet,
-- so not news. At most 50, whatever is asked.

CREATE OR REPLACE FUNCTION "public"."list_game_updates"("p_limit" integer DEFAULT 10)
RETURNS TABLE ("version" text, "released_at" timestamptz)
LANGUAGE "sql"
STABLE
SECURITY DEFINER
SET "search_path" TO 'public'
AS $$
    SELECT gu."version", gu."released_at"
    FROM "public"."game_updates" gu
    WHERE gu."released_at" <= now()
    ORDER BY gu."released_at" DESC, gu."id"
    LIMIT LEAST(GREATEST(COALESCE("p_limit", 10), 1), 50);
$$;

ALTER FUNCTION "public"."list_game_updates"(integer) OWNER TO "postgres";

REVOKE ALL ON FUNCTION "public"."list_game_updates"(integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."list_game_updates"(integer) FROM "anon";
REVOKE ALL ON FUNCTION "public"."list_game_updates"(integer) FROM "authenticated";
GRANT EXECUTE ON FUNCTION "public"."list_game_updates"(integer) TO "anon";
GRANT EXECUTE ON FUNCTION "public"."list_game_updates"(integer) TO "authenticated";
