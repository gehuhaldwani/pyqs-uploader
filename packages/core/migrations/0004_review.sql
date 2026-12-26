ALTER TABLE decisions ADD COLUMN drive_md5 TEXT;
ALTER TABLE submissions ADD COLUMN deleting INTEGER NOT NULL DEFAULT 0;
CREATE INDEX history_order ON decisions (decided_at DESC, id DESC) WHERE status IN ('done', 'undone', 'failed');
CREATE INDEX upload_times ON submissions (created_at) WHERE source = 'upload';
CREATE TABLE abandoned_uploads (created_at INTEGER NOT NULL);
