import { type PaperDetails, splitPath, targetPath } from '../naming/details';
import { parsePyqName } from '../naming/scheme';
import type { PageEdit } from '../pages';
import { updateDetails } from './submissions';
import {
	type Action,
	type Database,
	type DecisionStatus,
	isUniqueError,
	type RejectReason,
	RequestError,
	type Source,
	type SubmissionStatus
} from './types';

export type DecisionInput =
	| { submissionId: string; action: 'reject'; reason: RejectReason }
	| {
			submissionId: string;
			action: Exclude<Action, 'reject'>;
			folder: string | null;
			details: PaperDetails;
			archive?: { path: string; sha: string };
			/** Page changes to make to the submitted file. */
			pages?: PageEdit[] | null;
			/** Other copies of the same exam to turn down as "already have it". */
			rejectOthers?: string[];
	  };

const TAKEN = 'Someone has already decided this paper.';

function rejectStatement(db: Database, ids: string[], reason: RejectReason, by: number, now: number) {
	const rows = ids.map((submission) => ({ id: crypto.randomUUID(), submission }));
	return db
		.prepare(
			`INSERT INTO decisions (id, submission_id, action, reason, status, decided_by, decided_at)
			SELECT r.value ->> 'id', s.id, 'reject', ?2, 'done', ?3, ?4
			FROM json_each(?1) AS r JOIN submissions AS s ON s.id = r.value ->> 'submission' WHERE s.status = 'pending'`
		)
		.bind(JSON.stringify(rows), reason, by, now);
}

const markRejected = (db: Database, ids: string[], now: number) =>
	db
		.prepare(
			`UPDATE submissions SET status = 'rejected', claimed_by = NULL, claimed_until = NULL, updated_at = ?2
			WHERE status = 'pending' AND id IN (SELECT value FROM json_each(?1))`
		)
		.bind(JSON.stringify(ids), now);

/** Records one decision. Conflicts with another maintainer end in a 409 and change nothing. */
export async function decide(db: Database, by: number, input: DecisionInput, now: number): Promise<{ target: string | null }> {
	if (input.action === 'reject') {
		const [inserted] = await db.batch([
			rejectStatement(db, [input.submissionId], input.reason, by, now),
			markRejected(db, [input.submissionId], now)
		]);
		if (!inserted.meta.changes) throw new RequestError(409, TAKEN);
		return { target: null };
	}

	const target = targetPath(input.folder, input.details);
	if (!target.ok) throw new RequestError(400, target.problem);
	const needsArchive = input.action !== 'add';
	if (needsArchive !== Boolean(input.archive)) {
		throw new RequestError(400, needsArchive ? 'Choose the archive paper this is about.' : 'A new paper has no archive copy.');
	}
	if (input.action === 'use_details' && input.archive?.path === target.path) {
		throw new RequestError(400, 'The archive paper already has these details.');
	}

	const { results: files } = await db
		.prepare('SELECT path, blob_sha FROM archive_files WHERE path IN (?1, ?2)')
		.bind(target.path, input.archive?.path ?? target.path)
		.all<{ path: string; blob_sha: string }>();
	if (input.archive) {
		const current = files.find((f) => f.path === input.archive?.path);
		if (current?.blob_sha !== input.archive.sha) throw new RequestError(409, 'The archive copy has changed since you opened it.');
	}
	if (target.path !== input.archive?.path && files.some((f) => f.path === target.path)) {
		throw new RequestError(409, 'The archive already has a paper with this name. Replace that one, or change the details.');
	}

	const id = crypto.randomUUID();
	const others = (input.rejectOthers ?? []).filter((other) => other !== input.submissionId);
	try {
		const [inserted] = await db.batch([
			db
				.prepare(
					`INSERT INTO decisions (id, submission_id, action, archive_path, archive_sha, target_path, status, decided_by, decided_at)
					SELECT ?1, id, ?3, ?4, ?5, ?6, 'ready', ?7, ?8 FROM submissions WHERE id = ?2 AND status = 'pending'`
				)
				.bind(id, input.submissionId, input.action, input.archive?.path ?? null, input.archive?.sha ?? null, target.path, by, now),
			// Later statements only apply when the decision above was recorded.
			db
				.prepare(
					`UPDATE submissions SET status = 'decided', claimed_by = NULL, claimed_until = NULL, updated_at = ?3, pages = ?4
					WHERE id = ?1 AND EXISTS (SELECT 1 FROM decisions WHERE id = ?2)`
				)
				.bind(input.submissionId, id, now, input.pages ? JSON.stringify(input.pages) : null),
			db
				.prepare(
					`INSERT INTO decisions (id, submission_id, action, reason, status, decided_by, decided_at)
					SELECT r.value ->> 'id', s.id, 'reject', 'have_it', 'done', ?2, ?3
					FROM json_each(?1) AS r JOIN submissions AS s ON s.id = r.value ->> 'submission'
					WHERE s.status = 'pending' AND EXISTS (SELECT 1 FROM decisions WHERE id = ?4)`
				)
				.bind(JSON.stringify(others.map((submission) => ({ id: crypto.randomUUID(), submission }))), by, now, id),
			db
				.prepare(
					`UPDATE submissions SET status = 'rejected', claimed_by = NULL, claimed_until = NULL, updated_at = ?2
					WHERE status = 'pending' AND id IN (SELECT value FROM json_each(?1)) AND EXISTS (SELECT 1 FROM decisions WHERE id = ?3)`
				)
				.bind(JSON.stringify(others), now, id)
		]);
		if (!inserted.meta.changes) throw new RequestError(409, TAKEN);
	} catch (error) {
		if (!isUniqueError(error)) throw error;
		throw new RequestError(409, 'Another decision waiting to be published already uses this paper or this file name.');
	}
	return { target: target.path };
}

/** Puts a paper back in the queue. */
export async function undo(db: Database, decisionId: string, now: number): Promise<void> {
	const [undone] = await db.batch([
		db
			.prepare(
				`UPDATE decisions SET status = 'undone' WHERE id = ?1 AND (
					status IN ('ready', 'failed')
					OR (status = 'done' AND action = 'reject' AND EXISTS (
						SELECT 1 FROM submissions AS s WHERE s.id = submission_id AND s.status = 'rejected'
							AND (s.source = 'drive' OR s.file_key IS NOT NULL)))
				)`
			)
			.bind(decisionId),
		db
			.prepare(
				`UPDATE submissions SET status = 'pending', updated_at = ?2
				WHERE id = (SELECT submission_id FROM decisions WHERE id = ?1 AND status = 'undone')
					AND status IN ('decided', 'rejected')
					AND NOT EXISTS (SELECT 1 FROM decisions AS d WHERE d.submission_id = submissions.id AND d.status IN ('ready', 'publishing', 'done', 'failed'))`
			)
			.bind(decisionId, now)
	]);
	if (!undone.meta.changes) throw new RequestError(409, "This can't be undone any more.");
}

/** Undoes a decision, and keeps its folder, name and page changes so they can be corrected. */
export async function reopen(db: Database, decisionId: string, now: number): Promise<{ submission: string; archive: string | null }> {
	const row = await db
		.prepare(
			`SELECT d.submission_id, d.archive_path, d.target_path, s.pages FROM decisions AS d JOIN submissions AS s ON s.id = d.submission_id
			WHERE d.id = ? AND d.status IN ('ready', 'failed')`
		)
		.bind(decisionId)
		.first<{ submission_id: string; archive_path: string | null; target_path: string; pages: string | null }>();
	if (!row) throw new RequestError(409, "This can't be edited any more.");
	const { folder, name } = splitPath(row.target_path);
	const details = parsePyqName(name.replace(/\.pdf$/, ''));
	await undo(db, decisionId, now);
	if (details) await updateDetails(db, row.submission_id, { folder, details, pages: row.pages ? JSON.parse(row.pages) : null }, now);
	return { submission: row.submission_id, archive: row.archive_path };
}

/** Queues a failed decision again. */
export async function retry(db: Database, decisionId: string): Promise<void> {
	try {
		const result = await db
			.prepare("UPDATE decisions SET status = 'ready', error = NULL, batch_id = NULL WHERE id = ? AND status = 'failed'")
			.bind(decisionId)
			.run();
		if (!result.meta.changes) throw new RequestError(409, 'This decision is no longer waiting for another try.');
	} catch (error) {
		if (!isUniqueError(error)) throw error;
		throw new RequestError(409, 'Another decision now uses this paper or this file name. Undo this one instead.');
	}
}

export interface DecisionRow {
	id: string;
	submission_id: string;
	action: Action;
	archive_path: string | null;
	target_path: string | null;
	reason: RejectReason | null;
	status: DecisionStatus;
	error: string | null;
	batch_id: string | null;
	decided_by: string;
	decided_at: number;
	source: Source;
	source_ref: string | null;
	original_name: string;
	submission_status: SubmissionStatus;
	pages_changed: number;
	can_undo: number;
}

const DECISION_COLUMNS = `d.id, d.submission_id, d.action, d.archive_path, d.target_path, d.reason, d.status, d.error, d.batch_id,
	m.login AS decided_by, d.decided_at, s.source, s.source_ref, s.original_name, s.status AS submission_status,
	(s.pages IS NOT NULL AND d.action IN ('add', 'replace')) AS pages_changed,
	(d.status IN ('ready', 'failed') OR (d.status = 'done' AND d.action = 'reject' AND s.status = 'rejected'
		AND (s.source = 'drive' OR s.file_key IS NOT NULL))) AS can_undo`;
const DECISION_TABLES = `decisions AS d JOIN submissions AS s ON s.id = d.submission_id JOIN maintainers AS m ON m.github_id = d.decided_by`;

export async function listOpenDecisions(db: Database): Promise<DecisionRow[]> {
	const { results } = await db
		.prepare(`SELECT ${DECISION_COLUMNS} FROM ${DECISION_TABLES} WHERE d.status IN ('ready', 'publishing', 'failed') ORDER BY d.target_path`)
		.all<DecisionRow>();
	return results;
}

export interface BatchRow {
	id: string;
	status: 'queued' | 'running' | 'done' | 'failed';
	created_by: string;
	created_at: number;
	finished_at: number | null;
	commit_sha: string | null;
	skip_ci: number;
}

export async function listHistory(db: Database): Promise<{ batches: BatchRow[]; decisions: DecisionRow[] }> {
	const [batches, decisions] = await Promise.all([
		db
			.prepare(
				`SELECT b.id, b.status, m.login AS created_by, b.created_at, b.finished_at, b.commit_sha, b.skip_ci
				FROM batches AS b JOIN maintainers AS m ON m.github_id = b.created_by ORDER BY b.created_at DESC LIMIT 50`
			)
			.all<BatchRow>(),
		db
			.prepare(
				`SELECT ${DECISION_COLUMNS} FROM ${DECISION_TABLES} WHERE d.status IN ('done', 'undone', 'failed') ORDER BY d.decided_at DESC LIMIT 300`
			)
			.all<DecisionRow>()
	]);
	return { batches: batches.results, decisions: decisions.results };
}

/** Collects every ready decision into one batch. With `skipCi`, its commit won't start the papers repo's workflows. */
export async function createBatch(db: Database, by: number, now: number, skipCi = false): Promise<{ id: string; count: number }> {
	const id = crypto.randomUUID();
	try {
		const [batch, decisions] = await db.batch([
			db
				.prepare(
					`INSERT INTO batches (id, status, created_by, created_at, skip_ci)
					SELECT ?1, 'queued', ?2, ?3, ?4 WHERE EXISTS (SELECT 1 FROM decisions WHERE status = 'ready')`
				)
				.bind(id, by, now, skipCi ? 1 : 0),
			db
				.prepare("UPDATE decisions SET status = 'publishing', batch_id = ?1 WHERE status = 'ready' AND EXISTS (SELECT 1 FROM batches WHERE id = ?1)")
				.bind(id)
		]);
		if (!batch.meta.changes) throw new RequestError(409, 'Nothing is ready to publish.');
		return { id, count: decisions.meta.changes };
	} catch (error) {
		if (!isUniqueError(error)) throw error;
		throw new RequestError(409, 'The last batch is still being published.');
	}
}

export interface PublishItem {
	id: string;
	action: Exclude<Action, 'reject'>;
	archive_path: string | null;
	archive_sha: string | null;
	target_path: string;
	source: Source;
	source_ref: string | null;
	file_key: string | null;
	contributor: string | null;
	/** JSON: PageEdit[] */
	pages: string | null;
}

export interface Batch {
	id: string;
	skip_ci: number;
	items: PublishItem[];
}

/** The batch to publish now, including one that an earlier run left unfinished. */
export async function startBatch(db: Database): Promise<Batch | null> {
	const batch = await db.prepare("SELECT id, skip_ci FROM batches WHERE status IN ('queued', 'running')").first<Omit<Batch, 'items'>>();
	if (!batch) return null;
	await db.prepare("UPDATE batches SET status = 'running' WHERE id = ?").bind(batch.id).run();
	const { results } = await db
		.prepare(
			`SELECT d.id, d.action, d.archive_path, d.archive_sha, d.target_path, s.source, s.source_ref, s.file_key, s.contributor, s.pages
			FROM decisions AS d JOIN submissions AS s ON s.id = d.submission_id
			WHERE d.batch_id = ? AND d.status = 'publishing' ORDER BY d.target_path`
		)
		.bind(batch.id)
		.all<PublishItem>();
	return { ...batch, items: results };
}

export interface BatchResult {
	commit: string | null;
	results: { id: string; error: string | null }[];
}

/** Stores how publishing went. Decisions the job didn't mention count as failed. Safe to repeat. */
export async function finishBatch(db: Database, id: string, result: BatchResult, now: number): Promise<void> {
	const results = JSON.stringify(result.results.map((r) => ({ id: r.id, ok: r.error === null ? 1 : 0, error: r.error })));
	const published = "SELECT id FROM decisions WHERE batch_id = ?1 AND status = 'done'";
	await db.batch([
		db
			.prepare(
				`UPDATE decisions SET
					status = CASE WHEN EXISTS (SELECT 1 FROM json_each(?2) AS r WHERE r.value ->> 'id' = decisions.id AND r.value ->> 'ok') THEN 'done' ELSE 'failed' END,
					error = COALESCE((SELECT r.value ->> 'error' FROM json_each(?2) AS r WHERE r.value ->> 'id' = decisions.id),
						CASE WHEN EXISTS (SELECT 1 FROM json_each(?2) AS r WHERE r.value ->> 'id' = decisions.id) THEN NULL ELSE 'The publish job stopped early.' END)
				WHERE batch_id = ?1 AND status = 'publishing'`
			)
			.bind(id, results),
		db
			.prepare(
				`UPDATE submissions SET status = 'published', updated_at = ?2 WHERE status = 'decided' AND id IN (SELECT submission_id FROM decisions WHERE id IN (${published}))`
			)
			.bind(id, now),
		// Point older redirects at the newest name, then add this batch's.
		db
			.prepare(
				`UPDATE redirects SET new_path = (SELECT d.target_path FROM decisions AS d WHERE d.batch_id = ?1 AND d.status = 'done' AND d.archive_path = redirects.new_path)
				WHERE new_path IN (SELECT archive_path FROM decisions WHERE batch_id = ?1 AND status = 'done' AND archive_path <> target_path)`
			)
			.bind(id),
		db
			.prepare(
				`INSERT OR REPLACE INTO redirects (old_path, new_path, created_at)
				SELECT archive_path, target_path, ?2 FROM decisions WHERE batch_id = ?1 AND status = 'done' AND archive_path <> target_path`
			)
			.bind(id, now),
		// A path that exists again must not redirect.
		db.prepare("DELETE FROM redirects WHERE old_path IN (SELECT target_path FROM decisions WHERE batch_id = ? AND status = 'done')").bind(id),
		db
			.prepare(
				`UPDATE batches SET commit_sha = ?2, finished_at = ?3,
					status = CASE WHEN EXISTS (SELECT 1 FROM decisions WHERE batch_id = ?1 AND status = 'done') THEN 'done' ELSE 'failed' END
				WHERE id = ?1 AND status IN ('queued', 'running')`
			)
			.bind(id, result.commit, now)
	]);
}

export async function listRedirects(db: Database): Promise<{ old_path: string; new_path: string }[]> {
	return (await db.prepare('SELECT old_path, new_path FROM redirects ORDER BY old_path').all<{ old_path: string; new_path: string }>()).results;
}
