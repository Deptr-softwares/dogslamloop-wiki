-- LIFT VIEWER lifts only a Viewer that MAKE VIEWER made, and MAKE VIEWER tells the
-- person.
--
-- 20261228000003 let an admin lift any Viewer, one set in the owner tools too, and
-- the Terms say a Viewer can be made permanent. A Viewer the owner set stays the
-- owner's to change, in the owner tools.
--
-- make_viewer stamps user_roles.made_viewer_at, lift_viewer refuses a Viewer
-- without it (lift_refusal(), which the person's card reads through
-- strike_standing() to offer LIFT VIEWER), and the owner tools' role change
-- (assign_role_by_email) clears it with role_before_viewer, so a Viewer the owner
-- sets later is never lifted on an old stamp. The other writers of user_roles
-- leave the role alone (set_user_capability) or never touch a Viewer
-- (assign_tier_list refuses one).
--
-- 20261228000003 is pushed, so its functions are replaced here. Bodies carried
-- from it, and assign_role_by_email's from 20260904000000; what is new is marked NEW.


ALTER TABLE "public"."user_roles" ADD COLUMN IF NOT EXISTS "made_viewer_at" timestamptz;


-- =========================================================================
-- 1. MAKE VIEWER STAMPS IT
-- =========================================================================

CREATE OR REPLACE FUNCTION "public"."make_viewer"("p_user_id" uuid)
RETURNS void
LANGUAGE "plpgsql" SECURITY DEFINER
SET "search_path" TO 'public'
AS $$
DECLARE
    refusal text;
    last_expiry timestamptz;
BEGIN
    IF "public"."role_rank"("public"."get_my_role"()) < "public"."role_rank"('admin') THEN
        RAISE EXCEPTION 'Permission denied: only an admin or the owner may make someone a Viewer.'
            USING ERRCODE = '42501';
    END IF;

    refusal := "public"."viewer_refusal"("p_user_id");
    IF refusal IS NOT NULL THEN
        RAISE EXCEPTION '%', refusal USING ERRCODE = '22023';
    END IF;

    -- On a row that exists, the role it holds is kept first; its capabilities stay.
    -- NEW: made_viewer_at, so lift_viewer knows this Viewer is one it may lift.
    INSERT INTO "public"."user_roles" ("user_id", "role", "made_viewer_at")
    VALUES ("p_user_id", 'viewer', now())
    ON CONFLICT ("user_id") DO UPDATE
        SET "role_before_viewer" = "user_roles"."role", "role" = 'viewer', "made_viewer_at" = now();

    -- NEW: they are told, with the day their last live strike expires: the Terms let
    -- a Viewer appeal once every strike has. make_viewer only runs at 3 live strikes,
    -- so there is one. The date is the database's (UTC), as a strike's notice is.
    SELECT max(s."expires_at") INTO last_expiry FROM "public"."live_strikes"(ARRAY["p_user_id"]) s;
    INSERT INTO "public"."user_notifications" ("user_id", "message", "link")
    VALUES (
        "p_user_id",
        'Your account is now a Viewer: you can still read the wiki, but cannot submit edits or post. '
            || 'Your last strike expires on ' || to_char(last_expiry AT TIME ZONE 'UTC', 'FMMonth FMDD, YYYY')
            || ', and after that you can appeal on the Discord server.',
        'terms.html#sec-moderation'
    );
END;
$$;

ALTER FUNCTION "public"."make_viewer"(uuid) OWNER TO "postgres";
REVOKE ALL ON FUNCTION "public"."make_viewer"(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."make_viewer"(uuid) FROM "anon";
GRANT EXECUTE ON FUNCTION "public"."make_viewer"(uuid) TO "authenticated";


-- =========================================================================
-- 2. LIFT VIEWER ONLY WHAT IT MADE
-- =========================================================================

-- NEW: why a Viewer cannot be lifted now, or NULL when they can. lift_viewer
-- refuses with it, and the card offers LIFT VIEWER only when it is NULL. Read only
-- inside the SECURITY DEFINER functions below.
CREATE OR REPLACE FUNCTION "public"."lift_refusal"("p_user_id" uuid)
RETURNS text
LANGUAGE "sql" STABLE
SET "search_path" TO 'public'
AS $$
    SELECT CASE
        WHEN ur."role" IS DISTINCT FROM 'viewer'
            THEN 'They are not a Viewer.'
        WHEN ur."made_viewer_at" IS NULL
            THEN 'This Viewer was set in the owner tools, and is changed there.'
    END
    FROM (SELECT 1) AS "one"
    LEFT JOIN "public"."user_roles" ur ON ur."user_id" = "p_user_id";
$$;

ALTER FUNCTION "public"."lift_refusal"(uuid) OWNER TO "postgres";
REVOKE ALL ON FUNCTION "public"."lift_refusal"(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."lift_refusal"(uuid) FROM "anon";
REVOKE ALL ON FUNCTION "public"."lift_refusal"(uuid) FROM "authenticated";

CREATE OR REPLACE FUNCTION "public"."lift_viewer"("p_user_id" uuid)
RETURNS void
LANGUAGE "plpgsql" SECURITY DEFINER
SET "search_path" TO 'public'
AS $$
DECLARE
    held record;
    refusal text;
BEGIN
    IF "public"."role_rank"("public"."get_my_role"()) < "public"."role_rank"('admin') THEN
        RAISE EXCEPTION 'Permission denied: only an admin or the owner may lift a Viewer.'
            USING ERRCODE = '42501';
    END IF;

    -- NEW: lift_refusal() in place of the role check alone.
    refusal := "public"."lift_refusal"("p_user_id");
    IF refusal IS NOT NULL THEN
        RAISE EXCEPTION '%', refusal USING ERRCODE = '22023';
    END IF;

    SELECT ur."role", ur."role_before_viewer",
           (ur."bypass_cooldown" OR ur."can_moderate" OR ur."can_delete_media" OR ur."can_upload_media") AS "has_extras"
      INTO held
      FROM "public"."user_roles" ur WHERE ur."user_id" = "p_user_id";

    -- An account that had no role and no capabilities had no row, so it goes again.
    IF held."role_before_viewer" IS NULL AND NOT held."has_extras" THEN
        DELETE FROM "public"."user_roles" WHERE "user_id" = "p_user_id";
    ELSE
        -- NEW: made_viewer_at cleared with the role it stood for.
        UPDATE "public"."user_roles"
        SET "role" = "role_before_viewer", "role_before_viewer" = NULL, "made_viewer_at" = NULL
        WHERE "user_id" = "p_user_id";
    END IF;
END;
$$;

ALTER FUNCTION "public"."lift_viewer"(uuid) OWNER TO "postgres";
REVOKE ALL ON FUNCTION "public"."lift_viewer"(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."lift_viewer"(uuid) FROM "anon";
GRANT EXECUTE ON FUNCTION "public"."lift_viewer"(uuid) TO "authenticated";


-- =========================================================================
-- 3. THE CARD READS IT
-- =========================================================================

-- NEW: lift_viewer_refusal, last. A new column changes the return type, so the
-- function is dropped and made again.
DROP FUNCTION IF EXISTS "public"."strike_standing"(uuid);

CREATE FUNCTION "public"."strike_standing"("p_user_id" uuid)
RETURNS TABLE ("account_role" text, "make_viewer_refusal" text, "lift_viewer_refusal" text)
LANGUAGE "plpgsql" STABLE SECURITY DEFINER
SET "search_path" TO 'public'
AS $$
BEGIN
    IF NOT "public"."is_staff"() THEN
        RAISE EXCEPTION 'Permission denied: only review staff may read an account''s standing.'
            USING ERRCODE = '42501';
    END IF;

    RETURN QUERY
    SELECT (SELECT ur."role" FROM "public"."user_roles" ur WHERE ur."user_id" = "p_user_id"),
           "public"."viewer_refusal"("p_user_id"),
           "public"."lift_refusal"("p_user_id");
END;
$$;

ALTER FUNCTION "public"."strike_standing"(uuid) OWNER TO "postgres";
REVOKE ALL ON FUNCTION "public"."strike_standing"(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."strike_standing"(uuid) FROM "anon";
GRANT EXECUTE ON FUNCTION "public"."strike_standing"(uuid) TO "authenticated";


-- =========================================================================
-- 4. THE OWNER TOOLS' ROLE CHANGE CLEARS IT
-- =========================================================================

CREATE OR REPLACE FUNCTION "public"."assign_role_by_email"("target_email" "text", "assigned_role" "text") RETURNS "text"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
    target_user_id UUID;
BEGIN
    IF NOT "public"."is_owner"() THEN
        RAISE EXCEPTION 'Permission denied: only the owner may assign roles.'
            USING ERRCODE = '42501';
    END IF;

    SELECT id INTO target_user_id FROM auth.users WHERE email = target_email;

    IF target_user_id IS NULL THEN
        RETURN 'Error: User with this email not found.';
    END IF;

    -- Revoking is the one case where the row should go. Capabilities are
    -- extras on top of a role; with no role there is nothing to extend, and
    -- leaving them behind would silently re-arm the moment a role came back.
    IF assigned_role IS NULL THEN
        DELETE FROM public.user_roles WHERE user_id = target_user_id;
        RETURN 'Successfully REVOKED all roles from ' || target_email;
    END IF;

    -- NEW: the owner's role is the account's now, so what MAKE VIEWER kept goes.
    INSERT INTO public.user_roles (user_id, role)
    VALUES (target_user_id, assigned_role)
    ON CONFLICT ("user_id") DO UPDATE
        SET "role" = EXCLUDED."role", "role_before_viewer" = NULL, "made_viewer_at" = NULL;

    RETURN 'Successfully SET the role of ' || target_email || ' to ' || upper(assigned_role);
END;
$$;

ALTER FUNCTION "public"."assign_role_by_email"("text", "text") OWNER TO "postgres";
REVOKE ALL ON FUNCTION "public"."assign_role_by_email"("text", "text") FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."assign_role_by_email"("text", "text") FROM "anon";
GRANT EXECUTE ON FUNCTION "public"."assign_role_by_email"("text", "text") TO "authenticated";
