-- An archive paper can be renamed on its own, so a decision no longer needs a submission. SQLite can only drop NOT NULL by rebuilding the table.
CREATE TABLE decisions_new (
  id            TEXT PRIMARY KEY,
  submission_id TEXT REFERENCES submissions (id), -- NULL when only an archive paper is renamed
  action        TEXT NOT NULL CHECK (action IN ('add', 'replace', 'use_details', 'reject')),
  archive_path  TEXT,                 -- file being replaced or renamed
  archive_sha   TEXT,                 -- its blob when the decision was made
  target_path   TEXT,                 -- final path, NULL for reject
  reason        TEXT,                 -- for reject
  status        TEXT NOT NULL CHECK (status IN ('ready', 'publishing', 'done', 'failed', 'undone')),
  error         TEXT,
  batch_id      TEXT REFERENCES batches (id),
  decided_by    INTEGER NOT NULL REFERENCES maintainers (github_id),
  decided_at    INTEGER NOT NULL,
  drive_md5     TEXT,
  CHECK (submission_id IS NOT NULL OR action = 'use_details')
);
INSERT INTO decisions_new (id, submission_id, action, archive_path, archive_sha, target_path, reason, status, error, batch_id, decided_by, decided_at, drive_md5)
  SELECT id, submission_id, action, archive_path, archive_sha, target_path, reason, status, error, batch_id, decided_by, decided_at, drive_md5 FROM decisions;
DROP TABLE decisions;
ALTER TABLE decisions_new RENAME TO decisions;

CREATE INDEX decisions_status ON decisions (status, decided_at);
CREATE INDEX decisions_batch ON decisions (batch_id);
CREATE INDEX decisions_submission ON decisions (submission_id, decided_at);
CREATE UNIQUE INDEX decisions_live ON decisions (submission_id) WHERE status IN ('ready', 'publishing', 'done');
CREATE UNIQUE INDEX decisions_target ON decisions (target_path) WHERE status IN ('ready', 'publishing');
CREATE UNIQUE INDEX decisions_archive ON decisions (archive_path) WHERE status IN ('ready', 'publishing');
CREATE INDEX history_order ON decisions (decided_at DESC, id DESC) WHERE status IN ('done', 'undone', 'failed');
CREATE INDEX decisions_moved ON decisions (archive_path) WHERE status = 'done' AND archive_path <> target_path;
