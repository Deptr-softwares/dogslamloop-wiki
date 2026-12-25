-- Drafts kept with the account (v1.4, batch 16): the editor's auto-save and Save, so a
-- draft follows its editor to another device and survives clearing the browser.
--
-- WHAT A ROW HOLDS
--
-- One row per account, page and kind ('auto' for the auto-save, 'saved' for Save). The
-- body is what the editor changed against the version of the page the draft began from
-- (the deltas Submit would send, and that version's updated_at), with the tab, move and
-- state it was on. Never the whole page: restoring lays the changes on the live page.
-- 512 KB of JSON at most.
--
-- WHO MAY DO WHAT
--
-- A draft is its writer's alone: no policy lets staff read one. Signed out has nothing
-- here. The columns a person can write are the page, the kind, the page's type and the
-- body, and only the body and the type once the row exists, so a draft cannot be handed
-- to another account or moved to another page. Its version and its time are the
-- database's. Only pages in site_pages can have one, so an account holds two a page at
-- most, and a page removed from the registry takes its drafts with it.
--
-- TWO DEVICES
--
-- version goes up by one with every change. The editor saves with
-- `WHERE page_id = ... AND kind = ... AND version = <the one it read>`, so a save from a
-- device that has not seen the last change touches no row, and the editor asks which to
-- keep.

CREATE TABLE IF NOT EXISTS "public"."editor_drafts" (
    "id" uuid DEFAULT gen_random_uuid() NOT NULL,
    "user_id" uuid DEFAULT "auth"."uid"() NOT NULL,
    "page_id" text NOT NULL,
    "kind" text NOT NULL,
    "page_type" text DEFAULT 'character' NOT NULL,
    "body" jsonb NOT NULL,
    "version" integer DEFAULT 1 NOT NULL,
    "saved_at" timestamptz DEFAULT now() NOT NULL,
    CONSTRAINT "editor_drafts_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "editor_drafts_one_per_kind" UNIQUE ("user_id", "page_id", "kind"),
    CONSTRAINT "editor_drafts_kind" CHECK ("kind" IN ('auto', 'saved')),
    CONSTRAINT "editor_drafts_page_type_length" CHECK (char_length("page_type") BETWEEN 1 AND 20),
    CONSTRAINT "editor_drafts_body_object" CHECK (jsonb_typeof("body") = 'object'),
    CONSTRAINT "editor_drafts_body_size" CHECK (octet_length("body"::text) <= 524288),
    CONSTRAINT "editor_drafts_user_id_fkey" FOREIGN KEY ("user_id")
        REFERENCES "auth"."users"("id") ON DELETE CASCADE,
    CONSTRAINT "editor_drafts_page_id_fkey" FOREIGN KEY ("page_id")
        REFERENCES "public"."site_pages"("page_id") ON DELETE CASCADE
);

ALTER TABLE "public"."editor_drafts" OWNER TO "postgres";
ALTER TABLE "public"."editor_drafts" ENABLE ROW LEVEL SECURITY;

COMMENT ON TABLE "public"."editor_drafts" IS
    'The editor''s drafts kept with the account: one auto-save and one Save a page, what was changed and where it began. Read and written by their writer alone.';

CREATE POLICY "People can read their own drafts" ON "public"."editor_drafts"
    FOR SELECT TO "authenticated"
    USING ("user_id" = "auth"."uid"());

CREATE POLICY "People can write drafts of their own" ON "public"."editor_drafts"
    FOR INSERT TO "authenticated"
    WITH CHECK ("user_id" = "auth"."uid"());

CREATE POLICY "People can change their own drafts" ON "public"."editor_drafts"
    FOR UPDATE TO "authenticated"
    USING ("user_id" = "auth"."uid"())
    WITH CHECK ("user_id" = "auth"."uid"());

CREATE POLICY "People can delete their own drafts" ON "public"."editor_drafts"
    FOR DELETE TO "authenticated"
    USING ("user_id" = "auth"."uid"());

-- Named, because an older project hands every new table to both roles by itself.
REVOKE ALL ON TABLE "public"."editor_drafts" FROM "anon";
REVOKE ALL ON TABLE "public"."editor_drafts" FROM "authenticated";
GRANT SELECT, DELETE ON TABLE "public"."editor_drafts" TO "authenticated";
GRANT INSERT ("page_id", "kind", "page_type", "body") ON TABLE "public"."editor_drafts" TO "authenticated";
GRANT UPDATE ("page_type", "body") ON TABLE "public"."editor_drafts" TO "authenticated";

-- =========================================================================
-- The version and the time
-- =========================================================================

CREATE OR REPLACE FUNCTION "public"."keep_editor_drafts"() RETURNS trigger
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public'
    AS $$
BEGIN
    NEW."saved_at" := now();
    IF TG_OP = 'UPDATE' THEN
        NEW."version" := OLD."version" + 1;
    ELSE
        NEW."version" := 1;
    END IF;
    RETURN NEW;
END;
$$;

ALTER FUNCTION "public"."keep_editor_drafts"() OWNER TO "postgres";
-- A trigger needs no grant, and a function is open to everyone until it is closed.
REVOKE ALL ON FUNCTION "public"."keep_editor_drafts"() FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."keep_editor_drafts"() FROM "anon";
REVOKE ALL ON FUNCTION "public"."keep_editor_drafts"() FROM "authenticated";

CREATE TRIGGER "keep_editor_drafts"
    BEFORE INSERT OR UPDATE ON "public"."editor_drafts"
    FOR EACH ROW EXECUTE FUNCTION "public"."keep_editor_drafts"();
