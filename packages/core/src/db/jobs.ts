import { ABANDONED_UPLOAD_SECONDS, MAX_INBOX_BYTES, NETWORK_HASH_SECONDS, REJECTED_FILE_SECONDS } from '../limits';
import type { FileStore } from '../storage';
import type { Database } from './types';

export const JOBS = ['publish', 'sync-archive', 'scan-drive', 'import-prs', 'cleanup'] as const;
export type Job = (typeof JOBS)[number];

export async function recordRun(db: Database, job: Job, ok: boolean, summary: string, now: number): Promise<void> {
	await db
		.prepare('INSERT OR REPLACE INTO job_runs (job, finished_at, ok, summary) VALUES (?, ?, ?, ?)')
		.bind(job, now, ok ? 1 : 0, summary.slice(0, 500))
		.run();
}

export interface JobRun {
	job: Job;
	finished_at: number;
	ok: number;
	summary: string;
}

export async function listRuns(db: Database): Promise<JobRun[]> {
	return (await db.prepare('SELECT job, finished_at, ok, summary FROM job_runs ORDER BY job').all<JobRun>()).results;
}

export async function getOverview(db: Database) {
	const [runs, storage] = await Promise.all([
		listRuns(db),
		db
			.prepare('SELECT COUNT(*) AS files, COALESCE(SUM(size), 0) AS bytes FROM submissions WHERE file_key IS NOT NULL')
			.first<{ files: number; bytes: number }>()
	]);
	return { runs, storage: { files: storage?.files ?? 0, bytes: storage?.bytes ?? 0, limit: MAX_INBOX_BYTES } };
}

/** Each deleted file is a request, and a Worker on the free plan may make 50. */
const FILES_PER_CALL = 30;

/** Deletes files and rows that are no longer needed. Call it again while `more` is true. */
export async function cleanup(db: Database, store: FileStore, now: number): Promise<{ files: number; more: boolean }> {
	const { results } = await db
		.prepare(
			`UPDATE submissions SET deleting = 1 WHERE id IN (
				SELECT id FROM submissions WHERE file_key IS NOT NULL AND coalesce(ticket_expires_at,0) < ?4 AND (
				status = 'published'
				OR (status = 'rejected' AND updated_at < ?1)
				OR (status = 'awaiting_file' AND updated_at < ?2)
			) LIMIT ?3) RETURNING id,file_key`
		)
		.bind(now - REJECTED_FILE_SECONDS, now - ABANDONED_UPLOAD_SECONDS, FILES_PER_CALL, now)
		.all<{ id: string; file_key: string }>();
	await Promise.all(results.map((row) => store.remove(row.file_key)));
	const ids = JSON.stringify(results.map((r) => r.id));
	await db.batch([
		db.prepare('DELETE FROM abandoned_uploads WHERE created_at <= ?').bind(now - 86400),
		db
			.prepare(
				"INSERT INTO abandoned_uploads SELECT created_at FROM submissions WHERE source = 'upload' AND status = 'awaiting_file' AND id IN (SELECT value FROM json_each(?)) AND created_at > ?"
			)
			.bind(ids, now - 86400),
		db.prepare("DELETE FROM submissions WHERE status = 'awaiting_file' AND id IN (SELECT value FROM json_each(?))").bind(ids),
		db.prepare('UPDATE submissions SET file_key = NULL WHERE id IN (SELECT value FROM json_each(?))').bind(ids),
		db.prepare('UPDATE submissions SET network_hash = NULL WHERE network_hash IS NOT NULL AND created_at < ?').bind(now - NETWORK_HASH_SECONDS),
		db.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(now)
	]);
	return { files: results.length, more: results.length === FILES_PER_CALL };
}

export interface ClosablePullRequest {
	id: string;
	number: string;
	action: string;
	reason: string | null;
	target_path: string | null;
}

/** Old pull requests whose paper has been published or turned down. */
export async function listClosablePullRequests(db: Database): Promise<ClosablePullRequest[]> {
	const { results } = await db
		.prepare(
			`SELECT s.id, s.source_ref AS number, d.action, d.reason, d.target_path
			FROM submissions AS s JOIN decisions AS d ON d.submission_id = s.id AND d.status = 'done'
			WHERE s.source = 'github_pr' AND s.source_closed_at IS NULL AND s.status IN ('published', 'rejected')`
		)
		.all<ClosablePullRequest>();
	return results;
}

export async function markPullRequestClosed(db: Database, id: string, now: number): Promise<void> {
	await db.prepare("UPDATE submissions SET source_closed_at = ? WHERE id = ? AND source = 'github_pr'").bind(now, id).run();
}
