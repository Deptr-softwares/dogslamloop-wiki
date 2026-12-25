-- The order of the characters inside each tier of the team's list.
--
-- A submission to the team's list carried no order within a tier: applying it put
-- every character it moved in at the end of its tier, and a character it re-badged in
-- place went to the end too. Now each tier's order is a part of its own:
--
--   proposed.tiers[i].order  the tier's keys in their new order, sent when that is not
--                            the order applying would give anyway
--   base.tiers[j].order      the keys of the tier it was (j is proposed.tiers[i].from),
--                            as the editor opened it
--
-- A submission with an order closes as outdated when that tier's order changed since
-- it began, which a move into or out of the tier also does. One without keeps the
-- tier's characters in their order, each it re-badges in its place, then each it moves
-- in, in its entries' order.
--
-- 1. tier_list_tier_order: one tier's keys, in order.
-- 2. tier_submission_clash: 'order:<the tier's name>' when such an order changed.
-- 3. apply_tier_list_submission: writes the order, and keeps a re-badged character in
--    its place.
-- 4. submit_tier_list_change: an order names each character its tier will hold, once.


-- =========================================================================
-- 1. ONE TIER'S ORDER
-- =========================================================================

-- The keys in one tier, in order. A key met twice keeps its first place, as
-- tier_list_placements() and the tier editor read it.
CREATE OR REPLACE FUNCTION "public"."tier_list_tier_order"("tiers" jsonb, "which" integer)
RETURNS jsonb
LANGUAGE "sql"
IMMUTABLE
SET "search_path" TO 'public'
AS $$
    SELECT COALESCE(jsonb_agg(to_jsonb(p."key") ORDER BY p."m"), '[]'::jsonb)
    FROM (
        SELECT DISTINCT ON (k."key") k."key", t."n", c."m"
        FROM jsonb_array_elements(CASE WHEN jsonb_typeof("tiers") = 'array' THEN "tiers" ELSE '[]'::jsonb END)
             WITH ORDINALITY AS t("tier", "n")
        CROSS JOIN LATERAL jsonb_array_elements(
             CASE WHEN jsonb_typeof(t."tier"->'characters') = 'array' THEN t."tier"->'characters' ELSE '[]'::jsonb END)
             WITH ORDINALITY AS c("entry", "m")
        CROSS JOIN LATERAL (SELECT "public"."tier_list_entry_key"(c."entry") AS "key") k
        WHERE k."key" IS NOT NULL
        ORDER BY k."key", t."n", c."m"
    ) p
    WHERE p."n" - 1 = "which"
$$;

ALTER FUNCTION "public"."tier_list_tier_order"(jsonb, integer) OWNER TO "postgres";
REVOKE ALL ON FUNCTION "public"."tier_list_tier_order"(jsonb, integer) FROM PUBLIC, "anon", "authenticated";


-- =========================================================================
-- 2. WHAT CHANGED SINCE A SUBMISSION BEGAN
-- =========================================================================

-- What has changed on the list since a submission began, or NULL when nothing it
-- touches has: 'intro', 'reasoning', 'game_version', 'art_style', 'tiers' (the tiers'
-- names, colours or order, or a character placed meanwhile in a tier it removes),
-- 'entry:<key>' (that character's place or badge), or 'order:<name>' (the order in
-- a tier it sets the order of, by the tier's name as the submission began).
CREATE OR REPLACE FUNCTION "public"."tier_submission_clash"("target_list" uuid, "base" jsonb, "proposed" jsonb, "entries" jsonb)
RETURNS text
LANGUAGE "plpgsql"
STABLE
SET "search_path" TO 'public'
AS $$
DECLARE
    "cur" record;
    "e" jsonb;
    "sets" jsonb;
    "here" record;
    "touched" text[];
BEGIN
    SELECT tl."tiers", tl."intro", tl."reasoning", tl."game_version", tl."art_style" INTO "cur"
    FROM "public"."tier_lists" tl WHERE tl."id" = "target_list";

    IF "base" ? 'intro' AND "cur"."intro" IS DISTINCT FROM "base"->'intro' THEN RETURN 'intro'; END IF;
    IF "base" ? 'reasoning' AND "cur"."reasoning" IS DISTINCT FROM "base"->'reasoning' THEN RETURN 'reasoning'; END IF;
    IF "base" ? 'game_version' AND "cur"."game_version" IS DISTINCT FROM COALESCE("base"->>'game_version', '') THEN
        RETURN 'game_version';
    END IF;
    IF "base" ? 'art_style' AND "cur"."art_style" IS DISTINCT FROM COALESCE("base"->>'art_style', 'portrait') THEN
        RETURN 'art_style';
    END IF;
    IF NOT ("base" ? 'tiers') THEN RETURN NULL; END IF;

    IF "public"."tier_list_frames"("cur"."tiers") IS DISTINCT FROM "public"."tier_list_frames"("base"->'tiers') THEN
        RETURN 'tiers';
    END IF;

    "touched" := ARRAY(SELECT x->>'key' FROM jsonb_array_elements(COALESCE("entries", '[]'::jsonb)) x);

    FOR "e" IN SELECT * FROM jsonb_array_elements(COALESCE("entries", '[]'::jsonb)) LOOP
        SELECT p."tier_index", p."entry" INTO "here"
        FROM "public"."tier_list_placements"("cur"."tiers") p WHERE p."key" = "e"->>'key';
        IF "here"."tier_index" IS DISTINCT FROM ("e"->>'from')::integer
           OR "here"."entry" IS DISTINCT FROM NULLIF("e"->'before', 'null'::jsonb) THEN
            RETURN 'entry:' || ("e"->>'key');
        END IF;
    END LOOP;

    -- A tier it removes may hold only the characters it moves out.
    IF EXISTS (
        SELECT 1 FROM "public"."tier_list_placements"("cur"."tiers") p
        WHERE NOT (p."key" = ANY ("touched"))
          AND NOT EXISTS (
              SELECT 1 FROM jsonb_array_elements("proposed"->'tiers') f
              WHERE (f->>'from')::integer = p."tier_index")
    ) THEN
        RETURN 'tiers';
    END IF;

    -- A tier it sets the order of holds what it held when the submission began, in
    -- that order.
    FOR "sets" IN SELECT * FROM jsonb_array_elements("proposed"->'tiers') LOOP
        IF jsonb_typeof("sets"->'order') = 'array' AND jsonb_typeof("sets"->'from') = 'number'
           AND "public"."tier_list_tier_order"("cur"."tiers", ("sets"->>'from')::integer)
               IS DISTINCT FROM ("base"->'tiers'->(("sets"->>'from')::integer)->'order') THEN
            RETURN 'order:' || ("base"->'tiers'->(("sets"->>'from')::integer)->>'name');
        END IF;
    END LOOP;

    RETURN NULL;
END;
$$;


-- =========================================================================
-- 3. APPLYING A SUBMISSION
-- =========================================================================

-- Writes a submission onto the list, or closes it as outdated when anything it
-- touches changed since it began. Then closes, as outdated, every other open
-- submission that this one has made outdated. Returns the submission's status.
CREATE OR REPLACE FUNCTION "public"."apply_tier_list_submission"("submission_id" uuid, "closer" uuid)
RETURNS text
LANGUAGE "plpgsql"
SET "search_path" TO 'public'
AS $$
DECLARE
    "s" record;
    "cur" record;
    "clash" text;
    "touched" text[];
    "new_tiers" jsonb;
    "f" record;
    "was" jsonb;
    "placed" jsonb;
    "chars" jsonb;
    "e" jsonb;
BEGIN
    SELECT * INTO "s" FROM "public"."tier_list_submissions" ts WHERE ts."id" = "submission_id" FOR UPDATE;
    -- Locked, so two submissions applying at once are written one after the other.
    SELECT * INTO "cur" FROM "public"."tier_lists" tl WHERE tl."id" = "s"."list_id" FOR UPDATE;

    "clash" := "public"."tier_submission_clash"("s"."list_id", "s"."base", "s"."proposed", "s"."entries");
    IF "clash" IS NOT NULL THEN
        UPDATE "public"."tier_list_submissions" ts
           SET "status" = 'outdated', "outdated_part" = "clash", "closed_at" = now()
         WHERE ts."id" = "s"."id";
        RETURN 'outdated';
    END IF;

    IF "s"."base" ? 'tiers' THEN
        "touched" := ARRAY(SELECT x->>'key' FROM jsonb_array_elements("s"."entries") x);
        "new_tiers" := '[]'::jsonb;

        FOR "f" IN
            SELECT x."frame", (x."n" - 1)::integer AS "at"
            FROM jsonb_array_elements("s"."proposed"->'tiers') WITH ORDINALITY AS x("frame", "n")
            ORDER BY x."n"
        LOOP
            -- The characters of the tier it was, as the list holds them now.
            "was" := CASE
                WHEN jsonb_typeof("f"."frame"->'from') = 'number'
                     AND jsonb_typeof("cur"."tiers"->(("f"."frame"->>'from')::integer)->'characters') = 'array'
                THEN "cur"."tiers"->(("f"."frame"->>'from')::integer)->'characters'
                ELSE '[]'::jsonb END;
            -- Each character this submission puts in this tier, by key, as it puts it.
            SELECT COALESCE(jsonb_object_agg(x->>'key', x->'after'), '{}'::jsonb) INTO "placed"
            FROM jsonb_array_elements("s"."entries") x
            WHERE (x->>'to')::integer = "f"."at";

            IF jsonb_typeof("f"."frame"->'order') = 'array' THEN
                SELECT COALESCE(jsonb_agg(v."entry" ORDER BY o."q"), '[]'::jsonb) INTO "chars"
                FROM jsonb_array_elements_text("f"."frame"->'order') WITH ORDINALITY AS o("key", "q")
                CROSS JOIN LATERAL (SELECT COALESCE(
                    "placed"->o."key",
                    (SELECT c."entry" FROM jsonb_array_elements("was") AS c("entry")
                      WHERE "public"."tier_list_entry_key"(c."entry") = o."key" LIMIT 1)) AS "entry") v
                WHERE v."entry" IS NOT NULL;
            ELSE
                SELECT COALESCE(jsonb_agg(COALESCE("placed"->k."key", c."entry") ORDER BY c."m"), '[]'::jsonb) INTO "chars"
                FROM jsonb_array_elements("was") WITH ORDINALITY AS c("entry", "m")
                CROSS JOIN LATERAL (SELECT COALESCE("public"."tier_list_entry_key"(c."entry"), '') AS "key") k
                WHERE NOT (k."key" = ANY ("touched")) OR "placed" ? k."key";

                "chars" := "chars" || COALESCE((
                    SELECT jsonb_agg(x."item"->'after' ORDER BY x."k")
                    FROM jsonb_array_elements("s"."entries") WITH ORDINALITY AS x("item", "k")
                    WHERE (x."item"->>'to')::integer = "f"."at"
                      AND ((x."item"->>'from') IS NULL OR (x."item"->>'from') IS DISTINCT FROM ("f"."frame"->>'from'))
                ), '[]'::jsonb);
            END IF;

            "new_tiers" := "new_tiers" || jsonb_build_array(jsonb_build_object(
                'name', "f"."frame"->'name',
                'color', "f"."frame"->'color',
                'characters', "chars"));
        END LOOP;

        FOR "e" IN SELECT * FROM jsonb_array_elements("s"."entries") LOOP
            IF "public"."tier_list_entry_moves"("e", "s"."proposed"->'tiers') THEN
                INSERT INTO "public"."tier_list_changes"
                    ("list_id", "character_id", "from_tier", "to_tier", "note", "author_name")
                VALUES (
                    "s"."list_id",
                    "e"->>'key',
                    "s"."base"->'tiers'->(("e"->>'from')::integer)->>'name',
                    "s"."proposed"->'tiers'->(("e"->>'to')::integer)->>'name',
                    btrim("e"->>'note'),
                    "s"."author_name"
                );
            END IF;
        END LOOP;
    END IF;

    UPDATE "public"."tier_lists" tl
       SET "tiers" = CASE WHEN "s"."base" ? 'tiers' THEN "new_tiers" ELSE tl."tiers" END,
           "intro" = CASE WHEN "s"."proposed" ? 'intro' THEN "s"."proposed"->'intro' ELSE tl."intro" END,
           "reasoning" = CASE WHEN "s"."proposed" ? 'reasoning' THEN "s"."proposed"->'reasoning' ELSE tl."reasoning" END,
           "game_version" = CASE WHEN "s"."proposed" ? 'game_version' THEN "s"."proposed"->>'game_version' ELSE tl."game_version" END,
           "art_style" = CASE WHEN "s"."proposed" ? 'art_style' THEN "s"."proposed"->>'art_style' ELSE tl."art_style" END,
           "updated_at" = now()
     WHERE tl."id" = "s"."list_id";

    UPDATE "public"."tier_list_submissions" ts
       SET "status" = 'applied', "closed_at" = now(), "closed_by" = "closer"
     WHERE ts."id" = "s"."id";

    UPDATE "public"."tier_list_submissions" ts
       SET "status" = 'outdated',
           "outdated_part" = "public"."tier_submission_clash"(ts."list_id", ts."base", ts."proposed", ts."entries"),
           "closed_at" = now()
     WHERE ts."list_id" = "s"."list_id" AND ts."status" = 'open' AND ts."id" <> "s"."id"
       AND "public"."tier_submission_clash"(ts."list_id", ts."base", ts."proposed", ts."entries") IS NOT NULL;

    RETURN 'applied';
END;
$$;

ALTER FUNCTION "public"."tier_submission_clash"(uuid, jsonb, jsonb, jsonb) OWNER TO "postgres";
ALTER FUNCTION "public"."apply_tier_list_submission"(uuid, uuid) OWNER TO "postgres";
REVOKE ALL ON FUNCTION "public"."tier_submission_clash"(uuid, jsonb, jsonb, jsonb) FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."apply_tier_list_submission"(uuid, uuid) FROM PUBLIC, "anon", "authenticated";


-- =========================================================================
-- 4. A SUBMISSION'S ORDER, CHECKED AS IT ARRIVES
-- =========================================================================

-- One SUBMIT in the tier editor. Refused when anything it touches changed since the
-- editor opened the list (the error's detail names it, as tier_submission_clash
-- does), so the editor reloads first. Its author supports it.
CREATE OR REPLACE FUNCTION "public"."submit_tier_list_change"(
    "target_list_id" uuid,
    "base" jsonb,
    "proposed" jsonb,
    "entries" jsonb DEFAULT '[]'::jsonb
) RETURNS uuid
LANGUAGE "plpgsql"
SECURITY DEFINER
SET "search_path" TO 'public'
AS $$
DECLARE
    "caller" uuid := "auth"."uid"();
    "team_list" boolean;
    "items" jsonb := COALESCE("entries", '[]'::jsonb);
    "frame" jsonb;
    "e" jsonb;
    "o" record;
    "was_order" jsonb;
    "base_count" integer;
    "proposed_count" integer;
    "clash" text;
    "new_id" uuid;
BEGIN
    IF NOT "public"."is_tier_team_member"() THEN
        RAISE EXCEPTION 'Permission denied: only the tier list team may submit to its list.'
            USING ERRCODE = '42501';
    END IF;

    SELECT tl."kept_by_team" INTO "team_list" FROM "public"."tier_lists" tl WHERE tl."id" = "target_list_id";
    IF NOT FOUND THEN
        RAISE EXCEPTION 'That tier list does not exist.' USING ERRCODE = 'P0002';
    END IF;
    IF NOT "team_list" THEN
        RAISE EXCEPTION 'Only the team''s list takes submissions.' USING ERRCODE = '22023';
    END IF;

    IF jsonb_typeof("base") IS DISTINCT FROM 'object' OR jsonb_typeof("proposed") IS DISTINCT FROM 'object'
       OR jsonb_typeof("items") IS DISTINCT FROM 'array' THEN
        RAISE EXCEPTION 'A submission is a base, a proposal and its entries.' USING ERRCODE = '22023';
    END IF;
    IF "base" = '{}'::jsonb THEN
        RAISE EXCEPTION 'There is nothing to submit.' USING ERRCODE = '22023';
    END IF;
    IF ARRAY(SELECT k FROM jsonb_object_keys("base") k ORDER BY k)
       IS DISTINCT FROM ARRAY(SELECT k FROM jsonb_object_keys("proposed") k ORDER BY k) THEN
        RAISE EXCEPTION 'The base and the proposal must name the same parts.' USING ERRCODE = '22023';
    END IF;
    IF EXISTS (SELECT 1 FROM jsonb_object_keys("base") k
               WHERE NOT (k = ANY (ARRAY['tiers', 'intro', 'reasoning', 'game_version', 'art_style']))) THEN
        RAISE EXCEPTION 'A submission changes tiers, intro, reasoning, game_version or art_style.' USING ERRCODE = '22023';
    END IF;
    IF octet_length("proposed"::text) + octet_length("items"::text) > 400000 THEN
        RAISE EXCEPTION 'That submission is too large.' USING ERRCODE = '22001';
    END IF;

    IF "proposed" ? 'intro' AND jsonb_typeof("proposed"->'intro') IS DISTINCT FROM 'array' THEN
        RAISE EXCEPTION 'The introduction must be a list of Blocks.' USING ERRCODE = '22023';
    END IF;
    IF "proposed" ? 'reasoning' AND jsonb_typeof("proposed"->'reasoning') IS DISTINCT FROM 'array' THEN
        RAISE EXCEPTION 'The reasoning must be a list of Blocks.' USING ERRCODE = '22023';
    END IF;
    IF "proposed" ? 'game_version' AND (jsonb_typeof("proposed"->'game_version') IS DISTINCT FROM 'string'
        OR char_length("proposed"->>'game_version') > 60) THEN
        RAISE EXCEPTION 'That game version is too long.' USING ERRCODE = '22001';
    END IF;
    IF "proposed" ? 'art_style' AND COALESCE("proposed"->>'art_style', '') NOT IN ('portrait', 'icon') THEN
        RAISE EXCEPTION 'Art style must be portrait or icon.' USING ERRCODE = '22023';
    END IF;

    IF jsonb_array_length("items") > 0 AND NOT ("base" ? 'tiers') THEN
        RAISE EXCEPTION 'Moving a character changes the tiers.' USING ERRCODE = '22023';
    END IF;

    IF "base" ? 'tiers' THEN
        IF jsonb_typeof("base"->'tiers') IS DISTINCT FROM 'array'
           OR jsonb_typeof("proposed"->'tiers') IS DISTINCT FROM 'array' THEN
            RAISE EXCEPTION 'Tiers must be an array.' USING ERRCODE = '22023';
        END IF;
        "base_count" := jsonb_array_length("base"->'tiers');
        "proposed_count" := jsonb_array_length("proposed"->'tiers');
        IF "proposed_count" > 30 THEN
            RAISE EXCEPTION 'A list holds at most 30 tiers.' USING ERRCODE = '22023';
        END IF;

        FOR "frame" IN SELECT * FROM jsonb_array_elements("proposed"->'tiers') LOOP
            IF jsonb_typeof("frame"->'name') IS DISTINCT FROM 'string'
               OR char_length(btrim("frame"->>'name')) NOT BETWEEN 1 AND 24 THEN
                RAISE EXCEPTION 'Every tier needs a name of 1 to 24 characters.' USING ERRCODE = '22023';
            END IF;
            IF COALESCE("frame"->>'color', '') !~* '^#([0-9a-f]{3}|[0-9a-f]{6})$' THEN
                RAISE EXCEPTION 'A tier''s colour must be a hex colour.' USING ERRCODE = '22023';
            END IF;
            IF COALESCE(jsonb_typeof("frame"->'from'), 'null') <> 'null' AND (
                jsonb_typeof("frame"->'from') <> 'number' OR ("frame"->>'from') !~ '^[0-9]+$'
                OR ("frame"->>'from')::integer >= "base_count") THEN
                RAISE EXCEPTION 'A tier''s from must be the index of a tier it was, or null.' USING ERRCODE = '22023';
            END IF;
        END LOOP;
        IF (SELECT count(DISTINCT lower(btrim(f->>'name'))) FROM jsonb_array_elements("proposed"->'tiers') f) < "proposed_count" THEN
            RAISE EXCEPTION 'Two tiers have the same name.' USING ERRCODE = '22023';
        END IF;
        IF (SELECT count(f->>'from') - count(DISTINCT f->>'from') FROM jsonb_array_elements("proposed"->'tiers') f) > 0 THEN
            RAISE EXCEPTION 'A tier can become only one tier.' USING ERRCODE = '22023';
        END IF;

        IF jsonb_array_length("items") > 300 THEN
            RAISE EXCEPTION 'A submission moves at most 300 characters.' USING ERRCODE = '22023';
        END IF;
        IF (SELECT count(DISTINCT x->>'key') FROM jsonb_array_elements("items") x) < jsonb_array_length("items") THEN
            RAISE EXCEPTION 'A character appears twice in one submission.' USING ERRCODE = '22023';
        END IF;

        FOR "e" IN SELECT * FROM jsonb_array_elements("items") LOOP
            IF jsonb_typeof("e"->'key') IS DISTINCT FROM 'string' OR ("e"->>'key') = '' THEN
                RAISE EXCEPTION 'Every entry needs its key.' USING ERRCODE = '22023';
            END IF;
            IF COALESCE(jsonb_typeof("e"->'from'), 'null') <> 'null' AND (
                jsonb_typeof("e"->'from') <> 'number' OR ("e"->>'from') !~ '^[0-9]+$'
                OR ("e"->>'from')::integer >= "base_count") THEN
                RAISE EXCEPTION 'An entry''s from must be the index of a tier, or null.' USING ERRCODE = '22023';
            END IF;
            IF COALESCE(jsonb_typeof("e"->'to'), 'null') <> 'null' AND (
                jsonb_typeof("e"->'to') <> 'number' OR ("e"->>'to') !~ '^[0-9]+$'
                OR ("e"->>'to')::integer >= "proposed_count") THEN
                RAISE EXCEPTION 'An entry''s to must be the index of a tier, or null.' USING ERRCODE = '22023';
            END IF;
            IF ("e"->>'from') IS NULL AND ("e"->>'to') IS NULL THEN
                RAISE EXCEPTION 'An entry must be on the board before or after.' USING ERRCODE = '22023';
            END IF;
            IF ((("e"->>'from') IS NULL) IS DISTINCT FROM (NULLIF("e"->'before', 'null'::jsonb) IS NULL))
               OR ((("e"->>'to') IS NULL) IS DISTINCT FROM (NULLIF("e"->'after', 'null'::jsonb) IS NULL)) THEN
                RAISE EXCEPTION 'An entry has a before when it has a from, and an after when it has a to.' USING ERRCODE = '22023';
            END IF;
            IF (("e"->>'from') IS NOT NULL AND "public"."tier_list_entry_key"("e"->'before') IS DISTINCT FROM "e"->>'key')
               OR (("e"->>'to') IS NOT NULL AND "public"."tier_list_entry_key"("e"->'after') IS DISTINCT FROM "e"->>'key') THEN
                RAISE EXCEPTION 'An entry''s before and after must be the character it names.' USING ERRCODE = '22023';
            END IF;
            IF "public"."tier_list_entry_moves"("e", "proposed"->'tiers') THEN
                IF char_length(btrim(COALESCE("e"->>'note', ''))) < 3 OR char_length("e"->>'note') > 500 THEN
                    RAISE EXCEPTION 'Every character moved needs a note of 3 to 500 characters.' USING ERRCODE = '22023';
                END IF;
                IF ("base"->'tiers'->(("e"->>'from')::integer)->>'name')
                   IS NOT DISTINCT FROM ("proposed"->'tiers'->(("e"->>'to')::integer)->>'name') THEN
                    RAISE EXCEPTION 'A move between two tiers of the same name cannot be logged.' USING ERRCODE = '22023';
                END IF;
            END IF;
        END LOOP;

        -- An order names each character the tier will hold, once: those of the tier it
        -- was that the submission leaves there, and those the submission puts there.
        FOR "o" IN
            SELECT x."frame", (x."n" - 1)::integer AS "at"
            FROM jsonb_array_elements("proposed"->'tiers') WITH ORDINALITY AS x("frame", "n")
        LOOP
            CONTINUE WHEN COALESCE(jsonb_typeof("o"."frame"->'order'), 'null') = 'null';
            IF jsonb_typeof("o"."frame"->'order') <> 'array'
               OR EXISTS (SELECT 1 FROM jsonb_array_elements("o"."frame"->'order') AS k("v") WHERE jsonb_typeof(k."v") <> 'string') THEN
                RAISE EXCEPTION 'A tier''s order is a list of its characters.' USING ERRCODE = '22023';
            END IF;
            "was_order" := CASE WHEN jsonb_typeof("o"."frame"->'from') = 'number'
                THEN "base"->'tiers'->(("o"."frame"->>'from')::integer)->'order' END;
            IF jsonb_typeof("o"."frame"->'from') = 'number' AND (
                jsonb_typeof("was_order") IS DISTINCT FROM 'array'
                OR EXISTS (SELECT 1 FROM jsonb_array_elements("was_order") AS k("v") WHERE jsonb_typeof(k."v") <> 'string')) THEN
                RAISE EXCEPTION 'A tier''s new order needs its order as it was.' USING ERRCODE = '22023';
            END IF;
            IF ARRAY(SELECT k."v" FROM jsonb_array_elements_text("o"."frame"->'order') AS k("v") ORDER BY k."v")
               IS DISTINCT FROM ARRAY(
                   SELECT w."v" FROM jsonb_array_elements_text(COALESCE("was_order", '[]'::jsonb)) AS w("v")
                   WHERE NOT (w."v" = ANY (ARRAY(SELECT x->>'key' FROM jsonb_array_elements("items") x)))
                   UNION ALL
                   SELECT x->>'key' FROM jsonb_array_elements("items") x WHERE (x->>'to')::integer = "o"."at"
                   ORDER BY 1) THEN
                RAISE EXCEPTION 'A tier''s order must name each character it holds, once.' USING ERRCODE = '22023';
            END IF;
        END LOOP;
    END IF;

    "clash" := "public"."tier_submission_clash"("target_list_id", "base", "proposed", "items");
    IF "clash" IS NOT NULL THEN
        RAISE EXCEPTION 'Part of the list changed since you opened it.' USING DETAIL = "clash";
    END IF;

    INSERT INTO "public"."tier_list_submissions"
        ("list_id", "author_id", "author_name", "base", "proposed", "entries", "supporters")
    VALUES ("target_list_id", "caller", COALESCE("public"."public_account_name"("caller"), 'Anonymous'),
            "base", "proposed", "items", ARRAY["caller"])
    RETURNING "id" INTO "new_id";

    RETURN "new_id";
END;
$$;

ALTER FUNCTION "public"."submit_tier_list_change"(uuid, jsonb, jsonb, jsonb) OWNER TO "postgres";
REVOKE ALL ON FUNCTION "public"."submit_tier_list_change"(uuid, jsonb, jsonb, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."submit_tier_list_change"(uuid, jsonb, jsonb, jsonb) FROM "anon";
GRANT EXECUTE ON FUNCTION "public"."submit_tier_list_change"(uuid, jsonb, jsonb, jsonb) TO "authenticated";
