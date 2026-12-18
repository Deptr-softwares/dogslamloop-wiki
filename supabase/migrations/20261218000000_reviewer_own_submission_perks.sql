-- v1.4: two Staff Perks for Reviewers, both off until the owner turns them on in
-- owner.html's Staff Perks panel.
--
--   reviewer_self_vote:  a Reviewer may SUPPORT or OPPOSE their own submission.
--   reviewer_self_merge: a Reviewer may MERGE TO LIVE their own submission once its
--                        net score reaches what it needs, their own vote counted
--                        when reviewer_self_vote is on.
--
-- The Overseer's buttons read them, and nothing here enforces them. The rule
-- against voting on or merging one's own submission has only ever been the
-- Overseer's: "Staff can manage queue" lets review staff update any
-- pending_revisions row, and review staff write page_data directly.
--
-- site_settings keeps its policies (anyone reads, the owner writes) and its
-- table grants, which cover new columns.

ALTER TABLE "public"."site_settings"
    ADD COLUMN IF NOT EXISTS "reviewer_self_vote" boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS "reviewer_self_merge" boolean NOT NULL DEFAULT false;
