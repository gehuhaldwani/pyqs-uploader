-- Lets the review portal ask only for papers that changed since its last load.
CREATE INDEX submissions_changed ON submissions (updated_at);
-- Keeps the storage limit check on each upload from reading the whole table.
CREATE INDEX submissions_stored ON submissions (file_key, size) WHERE file_key IS NOT NULL;
