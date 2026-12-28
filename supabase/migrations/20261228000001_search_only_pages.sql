-- A page that readers reach by search or by a link, and that no list of pages shows:
-- the left menu, the Main Dashboard and the Systems Hub. For staff pages and pages the
-- site itself uses, which crowd the dashboards. Unlike an archived page, it stays live:
-- its address, its search results and the links to it all work.
--
-- Defaults to false, so every existing page keeps its place in the lists. No backfill.
--
-- No new policy and no new grant. site_pages already lets everyone read and only the
-- owner write, and a new column does not change who may read or write it.

ALTER TABLE "public"."site_pages"
    ADD COLUMN IF NOT EXISTS "is_search_only" boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN "public"."site_pages"."is_search_only" IS
    'Left out of every list of pages (the left menu, the dashboards); still live, searchable and linkable.';
