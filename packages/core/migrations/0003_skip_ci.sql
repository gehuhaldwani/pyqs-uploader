-- 1 when the commit tells GitHub not to run the papers repo's workflows, so the site waits for the next publish.
ALTER TABLE batches ADD COLUMN skip_ci INTEGER NOT NULL DEFAULT 0;
