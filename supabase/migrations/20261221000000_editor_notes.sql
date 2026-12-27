-- The editor's notepad: plain notes an editor keeps with their account (v1.4, batch 10).
--
-- WHO MAY DO WHAT
--
-- A note is its writer's alone: no policy lets staff read one. Signed out has nothing
-- here. The columns a person can write are the title and the text, so a note cannot be
-- handed to another account, and its version is the database's.
--
-- TWO TABS
--
-- version goes up by one with every change. The editor saves with
-- `WHERE id = ... AND version = <the one it read>`, so a save from a tab that has not seen
-- the last change touches no row, and the editor keeps that text as a note of its own.

CREATE TABLE IF NOT EXISTS "public"."editor_notes" (
    "id" uuid DEFAULT gen_random_uuid() NOT NULL,
    "user_id" uuid DEFAULT "auth"."uid"() NOT NULL,
    "title" text DEFAULT '' NOT NULL,
    "body" text DEFAULT '' NOT NULL,
    "version" integer DEFAULT 1 NOT NULL,
    "created_at" timestamptz DEFAULT now() NOT NULL,
    CONSTRAINT "editor_notes_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "editor_notes_title_length" CHECK (char_length("title") <= 80),
    CONSTRAINT "editor_notes_body_length" CHECK (char_length("body") <= 20000),
    CONSTRAINT "editor_notes_user_id_fkey" FOREIGN KEY ("user_id")
        REFERENCES "auth"."users"("id") ON DELETE CASCADE
);

ALTER TABLE "public"."editor_notes" OWNER TO "postgres";
ALTER TABLE "public"."editor_notes" ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS "editor_notes_user_id_idx" ON "public"."editor_notes" ("user_id", "created_at");

COMMENT ON TABLE "public"."editor_notes" IS
    'The notes an editor keeps in the editor''s notepad. Read and written by their writer alone, 30 at most each.';

CREATE POLICY "People can read their own notes" ON "public"."editor_notes"
    FOR SELECT TO "authenticated"
    USING ("user_id" = "auth"."uid"());

CREATE POLICY "People can write notes of their own" ON "public"."editor_notes"
    FOR INSERT TO "authenticated"
    WITH CHECK ("user_id" = "auth"."uid"());

CREATE POLICY "People can change their own notes" ON "public"."editor_notes"
    FOR UPDATE TO "authenticated"
    USING ("user_id" = "auth"."uid"())
    WITH CHECK ("user_id" = "auth"."uid"());

CREATE POLICY "People can delete their own notes" ON "public"."editor_notes"
    FOR DELETE TO "authenticated"
    USING ("user_id" = "auth"."uid"());

-- Named, because an older project hands every new table to both roles by itself.
REVOKE ALL ON TABLE "public"."editor_notes" FROM "anon";
REVOKE ALL ON TABLE "public"."editor_notes" FROM "authenticated";
GRANT SELECT, DELETE ON TABLE "public"."editor_notes" TO "authenticated";
GRANT INSERT ("title", "body") ON TABLE "public"."editor_notes" TO "authenticated";
GRANT UPDATE ("title", "body") ON TABLE "public"."editor_notes" TO "authenticated";

-- =========================================================================
-- The version, and 30 notes at most
-- =========================================================================
--
-- SECURITY DEFINER so the count sees every note of the account whatever its policies
-- say. The lock is the account's own: two notes made at one moment are counted one after
-- the other, so neither can slip past the thirtieth.

CREATE OR REPLACE FUNCTION "public"."keep_editor_notes"() RETURNS trigger
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
BEGIN
    IF TG_OP = 'UPDATE' THEN
        NEW."version" := OLD."version" + 1;
        RETURN NEW;
    END IF;

    PERFORM pg_advisory_xact_lock(hashtextextended('editor_notes:' || NEW."user_id"::text, 0));
    IF (SELECT count(*) FROM "public"."editor_notes" WHERE "user_id" = NEW."user_id") >= 30 THEN
        RAISE EXCEPTION 'You can keep 30 notes at most. Delete one first.' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;

ALTER FUNCTION "public"."keep_editor_notes"() OWNER TO "postgres";
-- A trigger needs no grant, and a function is open to everyone until it is closed.
REVOKE ALL ON FUNCTION "public"."keep_editor_notes"() FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."keep_editor_notes"() FROM "anon";
REVOKE ALL ON FUNCTION "public"."keep_editor_notes"() FROM "authenticated";

CREATE TRIGGER "keep_editor_notes"
    BEFORE INSERT OR UPDATE ON "public"."editor_notes"
    FOR EACH ROW EXECUTE FUNCTION "public"."keep_editor_notes"();
