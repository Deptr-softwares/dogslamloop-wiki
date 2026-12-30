-- The screen calls a handle a username, so set_my_handle's refusals do too.
--
-- set_my_handle's refusals are shown to the person as they are, after
-- "username: " in the profile box. 20261230000000 is pushed, so the function is
-- replaced here: its body carried unchanged, with only the words of its five
-- refusals new. The code and the data still say handle (docs/glossary.md).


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
        RAISE EXCEPTION 'Your account cannot change its username.' USING ERRCODE = '42501';
    END IF;

    IF left("wanted", 1) = '@' THEN "wanted" := substr("wanted", 2); END IF;

    IF "wanted" !~ '^[a-z0-9_]{3,20}$' THEN
        RAISE EXCEPTION 'A username is limited to 3 to 20 letters, numbers or underscores.' USING ERRCODE = '22023';
    END IF;

    "current_handle" := "public"."ensure_handle"("caller");
    SELECT up."handle_changed_at" INTO "changed"
    FROM "public"."user_profiles" up WHERE up."user_id" = "caller"
    FOR UPDATE;

    IF "wanted" = "current_handle" THEN
        RETURN jsonb_build_object('handle', "current_handle", 'next_change_at', "changed" + interval '30 days');
    END IF;

    IF "changed" IS NOT NULL AND "changed" > now() - interval '30 days' THEN
        RAISE EXCEPTION 'You can change your own username once every 30 days.' USING ERRCODE = '53400';
    END IF;

    IF "public"."handle_is_reserved"("wanted") THEN
        RAISE EXCEPTION 'That username is reserved by the site.' USING ERRCODE = '22023';
    END IF;

    BEGIN
        UPDATE "public"."user_profiles"
           SET "handle" = "wanted", "handle_changed_at" = now()
         WHERE "user_id" = "caller";
    EXCEPTION WHEN unique_violation THEN
        RAISE EXCEPTION 'That username is taken already, lol.' USING ERRCODE = '23505';
    END;

    RETURN jsonb_build_object('handle', "wanted", 'next_change_at', now() + interval '30 days');
END;
$$;

ALTER FUNCTION "public"."set_my_handle"(text) OWNER TO "postgres";

REVOKE ALL ON FUNCTION "public"."set_my_handle"(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."set_my_handle"(text) FROM "anon";
GRANT EXECUTE ON FUNCTION "public"."set_my_handle"(text) TO "authenticated";
