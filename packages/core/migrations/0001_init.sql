-- Times are Unix seconds. IDs are random UUIDs.

CREATE TABLE maintainers (
  github_id INTEGER PRIMARY KEY,      -- the numeric id, because logins can change
  login     TEXT NOT NULL,
  active    INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  github_id  INTEGER NOT NULL REFERENCES maintainers (github_id),
  expires_at INTEGER NOT NULL
);

CREATE TABLE submissions (
  id                TEXT PRIMARY KEY,
  source            TEXT NOT NULL CHECK (source IN ('upload', 'github_pr', 'drive')),
  source_ref        TEXT,             -- PR number or Drive file id
  source_path       TEXT,             -- Drive folder path
  status            TEXT NOT NULL CHECK (status IN ('awaiting_file', 'pending', 'decided', 'published', 'rejected')),
  folder            TEXT,             -- suggested folder, NULL if unknown
  details           TEXT NOT NULL,    -- JSON: PaperDetails, possibly partial
  original_name     TEXT NOT NULL,
  size              INTEGER,
  file_key          TEXT,             -- key in the file store, NULL for Drive papers and deleted files
  contributor       TEXT,             -- JSON: name, course, batch
  ticket_hash       TEXT,
  ticket_expires_at INTEGER,
  network_hash      TEXT,             -- keyed hash of the IP, cleared after 24 hours
  claimed_by        INTEGER REFERENCES maintainers (github_id),
  claimed_until     INTEGER,
  source_closed_at  INTEGER,          -- when the old pull request was closed
  created_at        INTEGER NOT NULL,
  updated_at        INTEGER NOT NULL,
  UNIQUE (source, source_ref)
);
CREATE INDEX submissions_status ON submissions (status, created_at);
CREATE INDEX submissions_network ON submissions (network_hash, created_at) WHERE network_hash IS NOT NULL;

CREATE TABLE submission_keys (
  submission_id TEXT NOT NULL REFERENCES submissions (id) ON DELETE CASCADE,
  exam_key      TEXT NOT NULL,
  PRIMARY KEY (exam_key, submission_id)
);
CREATE INDEX submission_keys_submission ON submission_keys (submission_id);

-- A copy of the papers repo's file list, updated after each push to main.
CREATE TABLE archive_files (
  path     TEXT PRIMARY KEY,
  folder   TEXT NOT NULL,
  blob_sha TEXT NOT NULL,
  size     INTEGER NOT NULL
);
CREATE INDEX archive_files_folder ON archive_files (folder);

CREATE TABLE archive_keys (
  path     TEXT NOT NULL REFERENCES archive_files (path) ON DELETE CASCADE,
  exam_key TEXT NOT NULL,
  PRIMARY KEY (exam_key, path)
);
CREATE INDEX archive_keys_path ON archive_keys (path);

CREATE TABLE archive_folders (path TEXT PRIMARY KEY);

-- Ready-made JSON, such as the folder list the uploader's picker loads.
CREATE TABLE documents (
  name       TEXT PRIMARY KEY,
  body       TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE batches (
  id          TEXT PRIMARY KEY,
  status      TEXT NOT NULL CHECK (status IN ('queued', 'running', 'done', 'failed')),
  created_by  INTEGER NOT NULL REFERENCES maintainers (github_id),
  created_at  INTEGER NOT NULL,
  finished_at INTEGER,
  commit_sha  TEXT
);
-- Only one batch can be waiting or running.
CREATE UNIQUE INDEX batches_open ON batches (status IS NOT NULL) WHERE status IN ('queued', 'running');

-- One decision about one submission.
CREATE TABLE decisions (
  id            TEXT PRIMARY KEY,
  submission_id TEXT NOT NULL REFERENCES submissions (id),
  action        TEXT NOT NULL CHECK (action IN ('add', 'replace', 'use_details', 'reject')),
  archive_path  TEXT,                 -- file being replaced or renamed
  archive_sha   TEXT,                 -- its blob when the decision was made
  target_path   TEXT,                 -- final path, NULL for reject
  reason        TEXT,                 -- for reject
  status        TEXT NOT NULL CHECK (status IN ('ready', 'publishing', 'done', 'failed', 'undone')),
  error         TEXT,
  batch_id      TEXT REFERENCES batches (id),
  decided_by    INTEGER NOT NULL REFERENCES maintainers (github_id),
  decided_at    INTEGER NOT NULL
);
CREATE INDEX decisions_status ON decisions (status, decided_at);
CREATE INDEX decisions_batch ON decisions (batch_id);
CREATE INDEX decisions_submission ON decisions (submission_id, decided_at);
-- At most one live decision per submission, per target path and per archive file.
CREATE UNIQUE INDEX decisions_live ON decisions (submission_id) WHERE status IN ('ready', 'publishing', 'done');
CREATE UNIQUE INDEX decisions_target ON decisions (target_path) WHERE status IN ('ready', 'publishing');
CREATE UNIQUE INDEX decisions_archive ON decisions (archive_path) WHERE status IN ('ready', 'publishing');

-- Old address of every renamed paper, so the site can redirect later.
CREATE TABLE redirects (
  old_path   TEXT PRIMARY KEY,
  new_path   TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE job_runs (
  job         TEXT PRIMARY KEY,       -- publish, sync-archive, scan-drive, import-prs, cleanup
  finished_at INTEGER NOT NULL,
  ok          INTEGER NOT NULL,
  summary     TEXT NOT NULL
);
