-- The Dogslamloop Tier List: one tier list kept by a team, which changes it through
-- its own submissions and votes.
--
-- Every other tier list belongs to one person, who saves straight to it
-- (save_tier_list). This one belongs to nobody. A team of members, some of them
-- Trusted Tier List Maintainers, sends changes to it; each change is voted on by the
-- team and written when its net score reaches +2, or when a maintainer approves it.
-- The team is its own, outside the site's roles.
--
-- 1. tier_lists.kept_by_team, and the team's list, which starts empty.
-- 2. tier_list_team: who is on the team, and who maintains it. The site owner always
--    has a maintainer's powers, listed or not. A banned account has none, listed or
--    not.
-- 3. tier_list_submissions: one per SUBMIT in the tier editor.
-- 4. What the functions below share. None of these is callable from the site.
-- 5. The team: who I am on it, who is on it, finding accounts, adding and removing.
-- 6. The submissions: submit, vote, decide, withdraw.
-- 7. save_tier_list refuses the team's list.
--
-- WHAT A SUBMISSION HOLDS
--
--   base      what each part it changes held when the editor opened it
--   proposed  what each of those parts becomes
--   entries   every character the session moved or re-badged
--
-- The parts are tiers, intro, reasoning, game_version and art_style, and base and
-- proposed name the same ones. base.tiers is the tiers' names and colours as they
-- were ([{ name, color }]); proposed.tiers is the tiers afterwards, each with `from`,
-- the index in base.tiers it was, or null for a new tier. Both are there whenever
-- the submission touches the board.
--
-- An entry is { key, from, to, before, after, note }: the character's key (its page
-- id, or page_id#copy), the index in base.tiers it was in and in proposed.tiers it
-- goes to (null: not on the board), the entry as stored before and as it will be
-- stored after (null: not on the board), and the changelog note, which a move needs.
--
-- Written on top of the list as it is when it applies, a submission changes only its
-- entries: a character it did not touch keeps its place, including one somebody else
-- moved meanwhile. It closes as outdated instead when anything it touches changed
-- since it began: a part, a touched character's place or badge, or the tiers' names,
-- colours and order.


-- =========================================================================
-- 1. THE TEAM'S LIST
-- =========================================================================

ALTER TABLE "public"."tier_lists"
    ADD COLUMN IF NOT EXISTS "kept_by_team" boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN "public"."tier_lists"."kept_by_team" IS
    'The Dogslamloop Tier List, kept by the tier list team through tier_list_submissions. It has no owner and save_tier_list refuses it.';

-- One team list, and it belongs to nobody.
CREATE UNIQUE INDEX IF NOT EXISTS "tier_lists_one_team_list_idx"
    ON "public"."tier_lists" ("kept_by_team") WHERE "kept_by_team";

ALTER TABLE "public"."tier_lists"
    ADD CONSTRAINT "tier_lists_team_list_has_no_owner"
    CHECK (NOT "kept_by_team" OR "owner_id" IS NULL);

-- Unconditional: a slug already taken fails the migration, rather than leaving the
-- site without its list.
INSERT INTO "public"."tier_lists" ("slug", "author_name", "kept_by_team", "status")
VALUES ('dogslamloop', 'Dogslamloop Tier List', true, 'published');


-- =========================================================================
-- 2. THE TEAM
-- =========================================================================

CREATE TABLE IF NOT EXISTS "public"."tier_list_team" (
    "user_id" uuid NOT NULL,
    "is_maintainer" boolean NOT NULL DEFAULT false,
    "added_by" uuid,
    "added_at" timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT "tier_list_team_pkey" PRIMARY KEY ("user_id"),
    CONSTRAINT "tier_list_team_user_fkey" FOREIGN KEY ("user_id")
        REFERENCES "auth"."users"("id") ON DELETE CASCADE,
    CONSTRAINT "tier_list_team_added_by_fkey" FOREIGN KEY ("added_by")
        REFERENCES "auth"."users"("id") ON DELETE SET NULL
);

ALTER TABLE "public"."tier_list_team" OWNER TO "postgres";
ALTER TABLE "public"."tier_list_team" ENABLE ROW LEVEL SECURITY;

-- Read and written only through the functions below. Named, because an older project
-- hands every new table to both roles by itself.
REVOKE ALL ON TABLE "public"."tier_list_team" FROM "anon";
REVOKE ALL ON TABLE "public"."tier_list_team" FROM "authenticated";

COMMENT ON TABLE "public"."tier_list_team" IS
    'The tier list team, which keeps the Dogslamloop Tier List. Read through list_tier_team(), written through set_tier_team_member().';


-- =========================================================================
-- 3. THE SUBMISSIONS
-- =========================================================================

CREATE TABLE IF NOT EXISTS "public"."tier_list_submissions" (
    "id" uuid DEFAULT gen_random_uuid() NOT NULL,
    "list_id" uuid NOT NULL,
    "author_id" uuid,
    -- Kept, so the changelog keeps a name when the account goes.
    "author_name" text NOT NULL,
    "created_at" timestamptz NOT NULL DEFAULT now(),
    "status" text NOT NULL DEFAULT 'open',
    "base" jsonb NOT NULL,
    "proposed" jsonb NOT NULL,
    "entries" jsonb NOT NULL DEFAULT '[]'::jsonb,
    "supporters" uuid[] NOT NULL DEFAULT '{}',
    "opposers" uuid[] NOT NULL DEFAULT '{}',
    "closed_at" timestamptz,
    "closed_by" uuid,
    -- A maintainer decided it, not the votes.
    "forced" boolean NOT NULL DEFAULT false,
    -- What had changed, when it closed as outdated: a part's name, or entry:<key>.
    "outdated_part" text,
    CONSTRAINT "tier_list_submissions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "tier_list_submissions_list_fkey" FOREIGN KEY ("list_id")
        REFERENCES "public"."tier_lists"("id") ON DELETE CASCADE,
    CONSTRAINT "tier_list_submissions_author_fkey" FOREIGN KEY ("author_id")
        REFERENCES "auth"."users"("id") ON DELETE SET NULL,
    CONSTRAINT "tier_list_submissions_closed_by_fkey" FOREIGN KEY ("closed_by")
        REFERENCES "auth"."users"("id") ON DELETE SET NULL,
    CONSTRAINT "tier_list_submissions_status_check" CHECK ("status" = ANY (ARRAY[
        'open'::text, 'applied'::text, 'rejected'::text, 'withdrawn'::text, 'outdated'::text
    ]))
);

ALTER TABLE "public"."tier_list_submissions" OWNER TO "postgres";

CREATE INDEX IF NOT EXISTS "tier_list_submissions_list_idx"
    ON "public"."tier_list_submissions" ("list_id", "status", "created_at" DESC);

ALTER TABLE "public"."tier_list_submissions" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "public"."tier_list_submissions" FROM "anon";
REVOKE ALL ON TABLE "public"."tier_list_submissions" FROM "authenticated";
GRANT SELECT ON TABLE "public"."tier_list_submissions" TO "authenticated";

COMMENT ON TABLE "public"."tier_list_submissions" IS
    'The tier list team''s proposed changes to its list. Read by the team, written only by submit_tier_list_change(), vote_tier_list_submission(), decide_tier_list_submission() and withdraw_tier_list_submission().';


-- =========================================================================
-- 4. WHAT THE FUNCTIONS BELOW SHARE
-- =========================================================================
--
-- None of these is callable from the site, and none is SECURITY DEFINER: they run
-- with the rights of the function that calls them, which checked its caller.

-- The name readers see, never the address: get_public_profiles()'s rule.
CREATE OR REPLACE FUNCTION "public"."public_account_name"("account" uuid)
RETURNS text
LANGUAGE "sql"
STABLE
SET "search_path" TO 'public'
AS $$
    SELECT COALESCE(
        NULLIF(au."raw_user_meta_data"->>'display_name', ''),
        NULLIF(au."raw_user_meta_data"->>'full_name', ''),
        NULLIF(au."raw_user_meta_data"->'custom_claims'->>'global_name', ''),
        NULLIF(au."raw_user_meta_data"->>'user_name', ''),
        'Anonymous')::text
    FROM "auth"."users" au
    WHERE au."id" = "account"
$$;

-- An entry's key, as window.tierListEntry (js/utility/site_data.js) reads it: a page
-- id, or page_id#copy. NULL for anything that is not an entry.
CREATE OR REPLACE FUNCTION "public"."tier_list_entry_key"("entry" jsonb)
RETURNS text
LANGUAGE "sql"
IMMUTABLE
SET "search_path" TO 'public'
AS $$
    SELECT CASE jsonb_typeof("entry")
        WHEN 'string' THEN NULLIF("entry" #>> '{}', '')
        WHEN 'object' THEN CASE
            WHEN jsonb_typeof("entry"->'id') = 'string' AND ("entry"->>'id') <> '' THEN
                ("entry"->>'id') || CASE
                    WHEN jsonb_typeof("entry"->'copy') = 'string' AND ("entry"->>'copy') ~* '^[a-z0-9]{1,12}$'
                    THEN '#' || ("entry"->>'copy') ELSE '' END
            END
    END
$$;

-- Where each entry is: its tier's index and the entry as stored. A key met twice
-- keeps its first place, as the tier editor reads it.
CREATE OR REPLACE FUNCTION "public"."tier_list_placements"("tiers" jsonb)
RETURNS TABLE ("key" text, "tier_index" integer, "entry" jsonb)
LANGUAGE "sql"
IMMUTABLE
SET "search_path" TO 'public'
AS $$
    SELECT DISTINCT ON (k."key") k."key", (t."n" - 1)::integer, c."entry"
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof("tiers") = 'array' THEN "tiers" ELSE '[]'::jsonb END)
         WITH ORDINALITY AS t("tier", "n")
    CROSS JOIN LATERAL jsonb_array_elements(
         CASE WHEN jsonb_typeof(t."tier"->'characters') = 'array' THEN t."tier"->'characters' ELSE '[]'::jsonb END)
         WITH ORDINALITY AS c("entry", "m")
    CROSS JOIN LATERAL (SELECT "public"."tier_list_entry_key"(c."entry") AS "key") k
    WHERE k."key" IS NOT NULL
    ORDER BY k."key", t."n", c."m"
$$;

-- The tiers' names and colours, in order, without their characters.
CREATE OR REPLACE FUNCTION "public"."tier_list_frames"("tiers" jsonb)
RETURNS jsonb
LANGUAGE "sql"
IMMUTABLE
SET "search_path" TO 'public'
AS $$
    SELECT COALESCE(jsonb_agg(jsonb_build_object('name', t."tier"->'name', 'color', t."tier"->'color') ORDER BY t."n"), '[]'::jsonb)
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof("tiers") = 'array' THEN "tiers" ELSE '[]'::jsonb END)
         WITH ORDINALITY AS t("tier", "n")
$$;

-- Whether an entry moves a character to another tier, which is what needs a note and
-- a changelog row. A badge changed in place is not a move.
CREATE OR REPLACE FUNCTION "public"."tier_list_entry_moves"("entry" jsonb, "proposed_tiers" jsonb)
RETURNS boolean
LANGUAGE "sql"
IMMUTABLE
SET "search_path" TO 'public'
AS $$
    SELECT CASE
        WHEN ("entry"->>'from') IS NULL THEN ("entry"->>'to') IS NOT NULL
        WHEN ("entry"->>'to') IS NULL THEN true
        ELSE ("proposed_tiers"->(("entry"->>'to')::integer)->>'from') IS DISTINCT FROM ("entry"->>'from')
    END
$$;

-- What has changed on the list since a submission began, or NULL when nothing it
-- touches has: 'intro', 'reasoning', 'game_version', 'art_style', 'tiers' (the tiers'
-- names, colours or order, or a character placed meanwhile in a tier it removes), or
-- 'entry:<key>' (that character's place or badge).
CREATE OR REPLACE FUNCTION "public"."tier_submission_clash"("target_list" uuid, "base" jsonb, "proposed" jsonb, "entries" jsonb)
RETURNS text
LANGUAGE "plpgsql"
STABLE
SET "search_path" TO 'public'
AS $$
DECLARE
    "cur" record;
    "e" jsonb;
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

    RETURN NULL;
END;
$$;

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

        -- Each tier afterwards: the characters its earlier self holds now that this
        -- submission does not touch, in their order, then the ones it puts there.
        SELECT COALESCE(jsonb_agg(jsonb_build_object(
                'name', f."frame"->'name',
                'color', f."frame"->'color',
                'characters',
                COALESCE((
                    SELECT jsonb_agg(c."entry" ORDER BY c."m")
                    FROM jsonb_array_elements(CASE
                        WHEN jsonb_typeof("cur"."tiers"->((f."frame"->>'from')::integer)->'characters') = 'array'
                        THEN "cur"."tiers"->((f."frame"->>'from')::integer)->'characters'
                        ELSE '[]'::jsonb END) WITH ORDINALITY AS c("entry", "m")
                    WHERE NOT (COALESCE("public"."tier_list_entry_key"(c."entry"), '') = ANY ("touched"))
                ), '[]'::jsonb)
                || COALESCE((
                    SELECT jsonb_agg(x."item"->'after' ORDER BY x."k")
                    FROM jsonb_array_elements("s"."entries") WITH ORDINALITY AS x("item", "k")
                    WHERE (x."item"->>'to')::integer = (f."n" - 1)::integer
                ), '[]'::jsonb)
            ) ORDER BY f."n"), '[]'::jsonb)
        INTO "new_tiers"
        FROM jsonb_array_elements("s"."proposed"->'tiers') WITH ORDINALITY AS f("frame", "n");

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

ALTER FUNCTION "public"."public_account_name"(uuid) OWNER TO "postgres";
ALTER FUNCTION "public"."tier_list_entry_key"(jsonb) OWNER TO "postgres";
ALTER FUNCTION "public"."tier_list_placements"(jsonb) OWNER TO "postgres";
ALTER FUNCTION "public"."tier_list_frames"(jsonb) OWNER TO "postgres";
ALTER FUNCTION "public"."tier_list_entry_moves"(jsonb, jsonb) OWNER TO "postgres";
ALTER FUNCTION "public"."tier_submission_clash"(uuid, jsonb, jsonb, jsonb) OWNER TO "postgres";
ALTER FUNCTION "public"."apply_tier_list_submission"(uuid, uuid) OWNER TO "postgres";

REVOKE ALL ON FUNCTION "public"."public_account_name"(uuid) FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."tier_list_entry_key"(jsonb) FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."tier_list_placements"(jsonb) FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."tier_list_frames"(jsonb) FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."tier_list_entry_moves"(jsonb, jsonb) FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."tier_submission_clash"(uuid, jsonb, jsonb, jsonb) FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."apply_tier_list_submission"(uuid, uuid) FROM PUBLIC, "anon", "authenticated";


-- =========================================================================
-- 5. THE TEAM
-- =========================================================================

-- 'maintainer', 'member', or NULL for somebody not on the team. SECURITY DEFINER
-- because tier_list_team has no grant.
CREATE OR REPLACE FUNCTION "public"."my_tier_team_role"()
RETURNS text
LANGUAGE "plpgsql"
STABLE
SECURITY DEFINER
SET "search_path" TO 'public'
AS $$
DECLARE
    "maintains" boolean;
BEGIN
    IF "auth"."uid"() IS NULL THEN
        RAISE EXCEPTION 'You must be signed in.' USING ERRCODE = '42501';
    END IF;
    IF "public"."get_my_role"() IS NOT DISTINCT FROM 'viewer' THEN
        RETURN NULL;
    END IF;
    IF "public"."is_owner"() THEN
        RETURN 'maintainer';
    END IF;

    SELECT tm."is_maintainer" INTO "maintains"
    FROM "public"."tier_list_team" tm WHERE tm."user_id" = "auth"."uid"();
    IF NOT FOUND THEN
        RETURN NULL;
    END IF;
    RETURN CASE WHEN "maintains" THEN 'maintainer' ELSE 'member' END;
END;
$$;

CREATE OR REPLACE FUNCTION "public"."is_tier_team_member"()
RETURNS boolean
LANGUAGE "sql"
STABLE
SET "search_path" TO 'public'
AS $$
    SELECT COALESCE("public"."my_tier_team_role"() IS NOT NULL, false)
$$;

CREATE OR REPLACE FUNCTION "public"."is_tier_maintainer"()
RETURNS boolean
LANGUAGE "sql"
STABLE
SET "search_path" TO 'public'
AS $$
    SELECT COALESCE("public"."my_tier_team_role"() = 'maintainer', false)
$$;

CREATE POLICY "The tier list team reads its submissions" ON "public"."tier_list_submissions"
    FOR SELECT TO "authenticated"
    USING ("public"."is_tier_team_member"());

-- The team, for its members: everyone on it, and every site owner, who is always a
-- maintainer. A banned member stays listed, so a maintainer can see and remove them.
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
    ), "people" AS (
        SELECT tm."user_id", tm."is_maintainer", tm."added_at" FROM "public"."tier_list_team" tm
        UNION ALL
        SELECT o."user_id", true, NULL::timestamptz FROM "owners" o
        WHERE NOT EXISTS (SELECT 1 FROM "public"."tier_list_team" tm WHERE tm."user_id" = o."user_id")
    )
    SELECT p."user_id",
           COALESCE("public"."public_account_name"(p."user_id"), 'Anonymous'),
           p."is_maintainer" OR p."user_id" IN (SELECT o."user_id" FROM "owners" o),
           p."user_id" IN (SELECT o."user_id" FROM "owners" o),
           COALESCE(ur."role" IS NOT DISTINCT FROM 'viewer', false),
           p."added_at"
    FROM "people" p
    LEFT JOIN "public"."user_roles" ur ON ur."user_id" = p."user_id"
    ORDER BY 4 DESC, 3 DESC, lower(COALESCE("public"."public_account_name"(p."user_id"), ''));
END;
$$;

-- Accounts a maintainer may add, by the name readers see, never by address, as
-- find_users() does for review staff. A banned account is not offered.
CREATE OR REPLACE FUNCTION "public"."find_tier_team_candidates"("search_query" text)
RETURNS TABLE (
    "user_id" uuid,
    "display_name" text,
    "on_team" boolean
)
LANGUAGE "plpgsql"
STABLE
SECURITY DEFINER
SET "search_path" TO 'public'
AS $$
DECLARE
    "needle" text := lower(btrim(COALESCE("search_query", '')));
BEGIN
    IF NOT "public"."is_tier_maintainer"() THEN
        RAISE EXCEPTION 'Permission denied: only a Trusted Tier List Maintainer may look accounts up.'
            USING ERRCODE = '42501';
    END IF;
    IF char_length("needle") < 2 THEN
        RETURN;
    END IF;

    RETURN QUERY
    WITH "named" AS (
        SELECT au."id", "public"."public_account_name"(au."id") AS "name"
        FROM "auth"."users" au
    )
    SELECT n."id", n."name",
           EXISTS (SELECT 1 FROM "public"."tier_list_team" tm WHERE tm."user_id" = n."id")
    FROM "named" n
    LEFT JOIN "public"."user_roles" ur ON ur."user_id" = n."id"
    WHERE position("needle" IN lower(n."name")) > 0
      AND ur."role" IS DISTINCT FROM 'viewer'
    ORDER BY (lower(n."name") = "needle") DESC, (position("needle" IN lower(n."name")) = 1) DESC, lower(n."name")
    LIMIT 10;
END;
$$;

-- Puts somebody on the team as a member or a maintainer, or takes them off it
-- ('none'). A maintainer's job. A site owner is always a maintainer, so they are
-- neither added nor taken off.
CREATE OR REPLACE FUNCTION "public"."set_tier_team_member"("target_user_id" uuid, "team_role" text)
RETURNS void
LANGUAGE "plpgsql"
SECURITY DEFINER
SET "search_path" TO 'public'
AS $$
BEGIN
    IF NOT "public"."is_tier_maintainer"() THEN
        RAISE EXCEPTION 'Permission denied: only a Trusted Tier List Maintainer may change the team.'
            USING ERRCODE = '42501';
    END IF;
    IF "team_role" IS NULL OR NOT ("team_role" = ANY (ARRAY['member', 'maintainer', 'none'])) THEN
        RAISE EXCEPTION 'A team role is member, maintainer or none.' USING ERRCODE = '22023';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM "auth"."users" au WHERE au."id" = "target_user_id") THEN
        RAISE EXCEPTION 'No such account.' USING ERRCODE = 'P0002';
    END IF;
    IF EXISTS (SELECT 1 FROM "public"."user_roles" ur
               WHERE ur."user_id" = "target_user_id"
                 AND "public"."role_rank"(ur."role") >= "public"."role_rank"('owner')) THEN
        RAISE EXCEPTION 'The site owner is always a maintainer.' USING ERRCODE = '22023';
    END IF;

    IF "team_role" = 'none' THEN
        DELETE FROM "public"."tier_list_team" tm WHERE tm."user_id" = "target_user_id";
        RETURN;
    END IF;

    IF EXISTS (SELECT 1 FROM "public"."user_roles" ur
               WHERE ur."user_id" = "target_user_id" AND ur."role" = 'viewer') THEN
        RAISE EXCEPTION 'This account is banned from contributing.' USING ERRCODE = '22023';
    END IF;

    INSERT INTO "public"."tier_list_team" ("user_id", "is_maintainer", "added_by")
    VALUES ("target_user_id", "team_role" = 'maintainer', "auth"."uid"())
    ON CONFLICT ("user_id") DO UPDATE SET "is_maintainer" = EXCLUDED."is_maintainer";
END;
$$;

ALTER FUNCTION "public"."my_tier_team_role"() OWNER TO "postgres";
ALTER FUNCTION "public"."is_tier_team_member"() OWNER TO "postgres";
ALTER FUNCTION "public"."is_tier_maintainer"() OWNER TO "postgres";
ALTER FUNCTION "public"."list_tier_team"() OWNER TO "postgres";
ALTER FUNCTION "public"."find_tier_team_candidates"(text) OWNER TO "postgres";
ALTER FUNCTION "public"."set_tier_team_member"(uuid, text) OWNER TO "postgres";

-- Granted to signed-in accounts, which the submissions policy runs as.
REVOKE ALL ON FUNCTION "public"."my_tier_team_role"() FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."my_tier_team_role"() FROM "anon";
GRANT EXECUTE ON FUNCTION "public"."my_tier_team_role"() TO "authenticated";

REVOKE ALL ON FUNCTION "public"."is_tier_team_member"() FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."is_tier_team_member"() FROM "anon";
GRANT EXECUTE ON FUNCTION "public"."is_tier_team_member"() TO "authenticated";

REVOKE ALL ON FUNCTION "public"."is_tier_maintainer"() FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."is_tier_maintainer"() FROM "anon";
GRANT EXECUTE ON FUNCTION "public"."is_tier_maintainer"() TO "authenticated";

REVOKE ALL ON FUNCTION "public"."list_tier_team"() FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."list_tier_team"() FROM "anon";
GRANT EXECUTE ON FUNCTION "public"."list_tier_team"() TO "authenticated";

REVOKE ALL ON FUNCTION "public"."find_tier_team_candidates"(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."find_tier_team_candidates"(text) FROM "anon";
GRANT EXECUTE ON FUNCTION "public"."find_tier_team_candidates"(text) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."set_tier_team_member"(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."set_tier_team_member"(uuid, text) FROM "anon";
GRANT EXECUTE ON FUNCTION "public"."set_tier_team_member"(uuid, text) TO "authenticated";


-- =========================================================================
-- 6. THE SUBMISSIONS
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

-- 'support', 'oppose', or 'none' to take a vote back. A net score of +2 applies the
-- submission and -2 closes it, the scores an ordinary editor's submission needs.
-- Returns its status.
CREATE OR REPLACE FUNCTION "public"."vote_tier_list_submission"("submission_id" uuid, "choice" text)
RETURNS text
LANGUAGE "plpgsql"
SECURITY DEFINER
SET "search_path" TO 'public'
AS $$
DECLARE
    "caller" uuid := "auth"."uid"();
    "s" record;
    "net" integer;
BEGIN
    IF NOT "public"."is_tier_team_member"() THEN
        RAISE EXCEPTION 'Permission denied: only the tier list team may vote.' USING ERRCODE = '42501';
    END IF;
    IF "choice" IS NULL OR NOT ("choice" = ANY (ARRAY['support', 'oppose', 'none'])) THEN
        RAISE EXCEPTION 'No such vote.' USING ERRCODE = '22023';
    END IF;

    -- Locked, so two votes at once are counted one after the other.
    SELECT ts."author_id", ts."status" INTO "s"
    FROM "public"."tier_list_submissions" ts WHERE ts."id" = "submission_id" FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'No such submission.' USING ERRCODE = 'P0002';
    END IF;
    IF "s"."author_id" IS NOT DISTINCT FROM "caller" THEN
        RAISE EXCEPTION 'You cannot vote on your own submission.' USING ERRCODE = '42501';
    END IF;
    IF "s"."status" <> 'open' THEN
        RAISE EXCEPTION 'This submission is closed.' USING ERRCODE = '22023';
    END IF;

    UPDATE "public"."tier_list_submissions" ts
       SET "supporters" = array_remove(ts."supporters", "caller")
               || CASE WHEN "choice" = 'support' THEN ARRAY["caller"] ELSE '{}'::uuid[] END,
           "opposers" = array_remove(ts."opposers", "caller")
               || CASE WHEN "choice" = 'oppose' THEN ARRAY["caller"] ELSE '{}'::uuid[] END
     WHERE ts."id" = "submission_id"
    RETURNING "cardinality"(ts."supporters") - "cardinality"(ts."opposers") INTO "net";

    IF "net" >= 2 THEN
        RETURN "public"."apply_tier_list_submission"("submission_id", "caller");
    ELSIF "net" <= -2 THEN
        UPDATE "public"."tier_list_submissions" ts
           SET "status" = 'rejected', "closed_at" = now(), "closed_by" = "caller"
         WHERE ts."id" = "submission_id";
        RETURN 'rejected';
    END IF;
    RETURN 'open';
END;
$$;

-- A maintainer approves or rejects without waiting for the votes, their own
-- submission included. Returns its status: an approval of an outdated one closes it
-- as outdated.
CREATE OR REPLACE FUNCTION "public"."decide_tier_list_submission"("submission_id" uuid, "approve" boolean)
RETURNS text
LANGUAGE "plpgsql"
SECURITY DEFINER
SET "search_path" TO 'public'
AS $$
DECLARE
    "s" record;
BEGIN
    IF NOT "public"."is_tier_maintainer"() THEN
        RAISE EXCEPTION 'Permission denied: only a Trusted Tier List Maintainer may decide a submission.'
            USING ERRCODE = '42501';
    END IF;

    SELECT ts."status" INTO "s"
    FROM "public"."tier_list_submissions" ts WHERE ts."id" = "submission_id" FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'No such submission.' USING ERRCODE = 'P0002';
    END IF;
    IF "s"."status" <> 'open' THEN
        RAISE EXCEPTION 'This submission is closed.' USING ERRCODE = '22023';
    END IF;

    UPDATE "public"."tier_list_submissions" ts SET "forced" = true WHERE ts."id" = "submission_id";

    IF COALESCE("approve", false) THEN
        RETURN "public"."apply_tier_list_submission"("submission_id", "auth"."uid"());
    END IF;
    UPDATE "public"."tier_list_submissions" ts
       SET "status" = 'rejected', "closed_at" = now(), "closed_by" = "auth"."uid"()
     WHERE ts."id" = "submission_id";
    RETURN 'rejected';
END;
$$;

-- Its author takes an open submission back.
CREATE OR REPLACE FUNCTION "public"."withdraw_tier_list_submission"("submission_id" uuid)
RETURNS void
LANGUAGE "plpgsql"
SECURITY DEFINER
SET "search_path" TO 'public'
AS $$
DECLARE
    "s" record;
BEGIN
    IF "auth"."uid"() IS NULL THEN
        RAISE EXCEPTION 'You must be signed in.' USING ERRCODE = '42501';
    END IF;

    SELECT ts."author_id", ts."status" INTO "s"
    FROM "public"."tier_list_submissions" ts WHERE ts."id" = "submission_id" FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'No such submission.' USING ERRCODE = 'P0002';
    END IF;
    IF "s"."author_id" IS DISTINCT FROM "auth"."uid"() THEN
        RAISE EXCEPTION 'Permission denied: only its author may withdraw a submission.' USING ERRCODE = '42501';
    END IF;
    IF "s"."status" <> 'open' THEN
        RAISE EXCEPTION 'This submission is closed.' USING ERRCODE = '22023';
    END IF;

    UPDATE "public"."tier_list_submissions" ts
       SET "status" = 'withdrawn', "closed_at" = now(), "closed_by" = "auth"."uid"()
     WHERE ts."id" = "submission_id";
END;
$$;

ALTER FUNCTION "public"."submit_tier_list_change"(uuid, jsonb, jsonb, jsonb) OWNER TO "postgres";
ALTER FUNCTION "public"."vote_tier_list_submission"(uuid, text) OWNER TO "postgres";
ALTER FUNCTION "public"."decide_tier_list_submission"(uuid, boolean) OWNER TO "postgres";
ALTER FUNCTION "public"."withdraw_tier_list_submission"(uuid) OWNER TO "postgres";

REVOKE ALL ON FUNCTION "public"."submit_tier_list_change"(uuid, jsonb, jsonb, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."submit_tier_list_change"(uuid, jsonb, jsonb, jsonb) FROM "anon";
GRANT EXECUTE ON FUNCTION "public"."submit_tier_list_change"(uuid, jsonb, jsonb, jsonb) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."vote_tier_list_submission"(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."vote_tier_list_submission"(uuid, text) FROM "anon";
GRANT EXECUTE ON FUNCTION "public"."vote_tier_list_submission"(uuid, text) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."decide_tier_list_submission"(uuid, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."decide_tier_list_submission"(uuid, boolean) FROM "anon";
GRANT EXECUTE ON FUNCTION "public"."decide_tier_list_submission"(uuid, boolean) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."withdraw_tier_list_submission"(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."withdraw_tier_list_submission"(uuid) FROM "anon";
GRANT EXECUTE ON FUNCTION "public"."withdraw_tier_list_submission"(uuid) TO "authenticated";


-- =========================================================================
-- 7. save_tier_list REFUSES THE TEAM'S LIST
-- =========================================================================
--
-- Body carried verbatim from 20260909000000_tier_list_art_style.sql, the current
-- definition, with one check added after the list is found: the team's list changes
-- only through its submissions, so its changelog always went through the team.

CREATE OR REPLACE FUNCTION "public"."save_tier_list"(
    "p_list_id" uuid,
    "p_tiers" jsonb,
    "p_reasoning" jsonb DEFAULT NULL,
    "p_changes" jsonb DEFAULT '[]'::jsonb,
    "p_intro" jsonb DEFAULT NULL,
    "p_game_version" text DEFAULT NULL,
    "p_art_style" text DEFAULT NULL
) RETURNS text
LANGUAGE "plpgsql" SECURITY DEFINER
SET "search_path" TO 'public'
AS $$
DECLARE
    target record;
    actor_name text;
    change jsonb;
    moved int := 0;
BEGIN
    IF "auth"."uid"() IS NULL THEN
        RAISE EXCEPTION 'You must be signed in.' USING ERRCODE = '42501';
    END IF;

    SELECT id, owner_id, author_name, kept_by_team INTO target
      FROM public.tier_lists WHERE id = "p_list_id";

    IF target.id IS NULL THEN
        RAISE EXCEPTION 'That tier list does not exist.' USING ERRCODE = 'P0002';
    END IF;

    IF target.kept_by_team THEN
        RAISE EXCEPTION 'The team''s list changes through its submissions.' USING ERRCODE = '42501';
    END IF;

    -- The per-row check, restated because SECURITY DEFINER bypasses the policy
    -- that would otherwise enforce it. The game version travels through here
    -- for the same reason the introduction does: it is that person's claim,
    -- and nobody else may stamp a patch number onto their list.
    IF NOT (
        (target.owner_id IS NOT NULL AND target.owner_id = "auth"."uid"())
        OR "public"."is_owner"()
    ) THEN
        RAISE EXCEPTION 'This is not your tier list.' USING ERRCODE = '42501';
    END IF;

    IF jsonb_typeof("p_tiers") IS DISTINCT FROM 'array' THEN
        RAISE EXCEPTION 'Tiers must be an array.' USING ERRCODE = '22023';
    END IF;

    -- Bounded here rather than only in the editor, because the editor's cap is
    -- client-side and this endpoint is reachable directly. Generous: it holds
    -- anything shaped like a patch name and refuses anything shaped like an
    -- essay pasted into the wrong field.
    IF "p_game_version" IS NOT NULL AND char_length("p_game_version") > 60 THEN
        RAISE EXCEPTION 'That game version is too long.' USING ERRCODE = '22001';
    END IF;

    -- Named rather than left to the CHECK constraint. Both refuse it, but the
    -- constraint raises 23514 with the table's name in it, which tells a
    -- contributor who mistyped nothing they can act on.
    IF "p_art_style" IS NOT NULL AND "p_art_style" NOT IN ('portrait', 'icon') THEN
        RAISE EXCEPTION 'Art style must be portrait or icon.' USING ERRCODE = '22023';
    END IF;

    SELECT COALESCE(
        NULLIF(raw_user_meta_data->>'display_name', ''),
        NULLIF(raw_user_meta_data->>'full_name', ''),
        NULLIF(split_part(COALESCE(email, ''), '@', 1), ''),
        'Unknown'
    ) INTO actor_name
    FROM auth.users WHERE id = auth.uid();

    FOR change IN SELECT * FROM jsonb_array_elements(COALESCE("p_changes", '[]'::jsonb))
    LOOP
        INSERT INTO public.tier_list_changes
            (list_id, character_id, from_tier, to_tier, note, author_name)
        VALUES (
            "p_list_id",
            change->>'character_id',
            NULLIF(change->>'from_tier', ''),
            NULLIF(change->>'to_tier', ''),
            COALESCE(change->>'note', ''),
            actor_name
        );
        moved := moved + 1;
    END LOOP;

    -- COALESCE, matching reasoning and intro: a caller that omits the field
    -- leaves it alone rather than blanking it. An author who genuinely wants
    -- to clear the version sends an empty string, which is not NULL and does
    -- overwrite. art_style has no meaningful empty value - it is one of two
    -- words - so omitting it is the only way to leave it alone.
    UPDATE public.tier_lists
       SET tiers = "p_tiers",
           reasoning = COALESCE("p_reasoning", reasoning),
           intro = COALESCE("p_intro", intro),
           game_version = COALESCE("p_game_version", game_version),
           art_style = COALESCE("p_art_style", art_style),
           updated_at = now()
     WHERE id = "p_list_id";

    RETURN format('Saved. %s change%s recorded.', moved, CASE WHEN moved = 1 THEN '' ELSE 's' END);
END;
$$;

ALTER FUNCTION "public"."save_tier_list"(uuid, jsonb, jsonb, jsonb, jsonb, text, text) OWNER TO "postgres";
REVOKE ALL ON FUNCTION "public"."save_tier_list"(uuid, jsonb, jsonb, jsonb, jsonb, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."save_tier_list"(uuid, jsonb, jsonb, jsonb, jsonb, text, text) FROM "anon";
GRANT EXECUTE ON FUNCTION "public"."save_tier_list"(uuid, jsonb, jsonb, jsonb, jsonb, text, text) TO "authenticated";
