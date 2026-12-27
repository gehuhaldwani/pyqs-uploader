import { type Drive, driveChecksum } from '../drive';
import { examKeys } from '../matching/keys';
import { type PaperDetails, splitPath, targetPath } from '../naming/details';
import { parsePyqName } from '../naming/scheme';
import type { PageEdit } from '../pages';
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
			/** Checksum of the library file the maintainer looked at. */
			seenMd5?: string;
	  };

const TAKEN = 'Someone has already decided this paper.';
const IN_USE = 'Another decision waiting to be published already uses this paper or this file name.';

const SWAP = 'This name only becomes free when that paper takes this one. Publish the other change first.';

/** SQL for decisions that will give up their archive paper's name with the next publish. */
const MOVES = "archive_path <> target_path AND status = 'ready'";

/** SQL for whether a waiting decision moves the archive paper at `path` away, which frees its name. */
const leaving = (path: string) => `EXISTS (SELECT 1 FROM decisions WHERE archive_path = ${path} AND ${MOVES})`;

/** SQL for whether the papers that make room for each other from `target` on end at `archive`, so none of them could go first. */
const circular = (target: string, archive: string) => `EXISTS (
	WITH RECURSIVE chain (path) AS (
		SELECT target_path FROM decisions WHERE archive_path = ${target} AND ${MOVES}
		UNION SELECT d.target_path FROM chain JOIN decisions AS d ON d.archive_path = chain.path AND d.archive_path <> d.target_path AND d.status = 'ready'
	) SELECT 1 FROM chain WHERE path = ${archive})`;

/** SQL for whether a decision about `archive` (or a new paper) can use the name `target`. */
const available = (target: string, archive: string) => `(${target} IS ${archive} OR NOT EXISTS (SELECT 1 FROM archive_files WHERE path = ${target})
	OR (${leaving(target)} AND NOT ${circular(target, archive)}))`;

/** SQL for whether another decision is waiting for the name that decision `id` frees. */
const needed = (id: string) => `EXISTS (SELECT 1 FROM decisions AS d JOIN decisions AS o ON o.target_path = d.archive_path AND o.id <> d.id
	AND o.status IN ('ready', 'publishing') WHERE d.id = ${id} AND d.archive_path <> d.target_path AND d.status = 'ready')`;

/** Checks that the archive copy is still the one the maintainer saw, and that the new name is free. */
async function checkArchive(db: Database, target: string, archive?: { path: string; sha: string } | null): Promise<void> {
	const { results: files } = await db
		.prepare(
			`SELECT path, blob_sha, (path IS ?2 OR (${leaving('path')} AND NOT ${circular('path', '?2')})) AS free, ${circular('path', '?2')} AS circular,
				EXISTS (SELECT 1 FROM decisions WHERE archive_path = path AND archive_path <> target_path AND status = 'publishing') AS publishing
			FROM archive_files WHERE path IN (?1, ?2)`
		)
		.bind(target, archive?.path ?? null)
		.all<{ path: string; blob_sha: string; free: number; circular: number; publishing: number }>();
	if (archive && files.find((f) => f.path === archive.path)?.blob_sha !== archive.sha) {
		throw new RequestError(409, 'The archive copy has changed since you opened it.');
	}
	const taken = files.find((f) => f.path === target && !f.free);
	if (!taken) return;
	if (taken.publishing) throw new RequestError(409, 'The paper with this name is being renamed right now. Try again in a few minutes.');
	if (taken.circular) throw new RequestError(409, SWAP);
	throw new RequestError(409, 'The archive already has a paper with this name. Rename or replace that one, or change the details.');
}

/** Records one decision. Conflicts with another maintainer end in a 409 and change nothing. */
export async function decide(
	db: Database,
	by: number,
	input: DecisionInput,
	now: number,
	drive?: Drive
): Promise<{ id: string; target: string | null; rejected: string[] }> {
	const id = crypto.randomUUID();
	if (input.action === 'reject') {
		const [inserted] = await db.batch([
			db
				.prepare(`INSERT INTO decisions (id, submission_id, action, reason, status, decided_by, decided_at)
				SELECT ?1, id, 'reject', ?3, 'done', ?4, ?5 FROM submissions WHERE id = ?2 AND status = 'pending'`)
				.bind(id, input.submissionId, input.reason, by, now),
			db
				.prepare(`UPDATE submissions SET status = 'rejected', claimed_by = NULL, claimed_until = NULL, updated_at = ?2
				WHERE id = ?1 AND status = 'pending'`)
				.bind(input.submissionId, now)
		]);
		if (!inserted.meta.changes) throw new RequestError(409, TAKEN);
		return { id, target: null, rejected: [] };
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

	await checkArchive(db, target.path, input.archive);

	let checksum: string | null = null;
	if (drive?.key && input.action !== 'use_details') {
		const source = await db
			.prepare("SELECT source_ref FROM submissions WHERE id = ? AND source = 'drive' AND status = 'pending'")
			.bind(input.submissionId)
			.first<{ source_ref: string }>();
		if (source) {
			checksum = await driveChecksum(drive, source.source_ref);
			if (checksum !== input.seenMd5) {
				throw new RequestError(409, 'The library changed this file since you opened it. Look at it again before you decide.');
			}
		}
	}
	const rejects = JSON.stringify(
		(input.rejectOthers ?? []).filter((other) => other !== input.submissionId).map((submission) => ({ id: crypto.randomUUID(), submission }))
	);
	try {
		const [inserted] = await db.batch([
			db
				.prepare(
					`INSERT INTO decisions (id, submission_id, action, archive_path, archive_sha, target_path, status, decided_by, decided_at, drive_md5)
					SELECT ?1, id, ?3, ?4, ?5, ?6, 'ready', ?7, ?8, ?9 FROM submissions WHERE id = ?2 AND status = 'pending'
				AND (?10 = 0 OR source <> 'drive' OR ?9 IS NOT NULL)
				AND (?4 IS NULL OR EXISTS (SELECT 1 FROM archive_files WHERE path = ?4 AND blob_sha = ?5))
				AND ${available('?6', '?4')}`
				)
				.bind(
					id,
					input.submissionId,
					input.action,
					input.archive?.path ?? null,
					input.archive?.sha ?? null,
					target.path,
					by,
					now,
					checksum,
					drive?.key && input.action !== 'use_details' ? 1 : 0
				),
			// Later statements only apply when the decision above was recorded.
			db
				.prepare(
					`UPDATE submissions SET status = 'decided', claimed_by = NULL, claimed_until = NULL, updated_at = ?3, pages = ?4
					WHERE id = ?1 AND EXISTS (SELECT 1 FROM decisions WHERE id = ?2)`
				)
				.bind(input.submissionId, id, now, input.pages ? JSON.stringify(input.pages) : null),
			// Someone may have corrected another copy to a different exam since the list was made, so its details are checked here again.
			db
				.prepare(
					`INSERT INTO decisions (id, submission_id, action, reason, status, decided_by, decided_at)
					SELECT r.value ->> 'id', s.id, 'reject', 'have_it', 'done', ?2, ?3
					FROM json_each(?1) AS r JOIN submissions AS s ON s.id = r.value ->> 'submission'
					WHERE s.status = 'pending' AND EXISTS (SELECT 1 FROM decisions WHERE id = ?4)
						AND EXISTS (SELECT 1 FROM submission_keys AS k WHERE k.submission_id = s.id AND k.exam_key IN (SELECT value FROM json_each(?5)))
						AND (?6 IS NULL OR s.details ->> 'no' IS NULL OR s.details ->> 'no' = ?6)`
				)
				.bind(rejects, by, now, id, JSON.stringify(examKeys(input.details)), input.details.no),
			db
				.prepare(
					`UPDATE submissions SET status = 'rejected', claimed_by = NULL, claimed_until = NULL, updated_at = ?2
					WHERE status = 'pending' AND id IN (
						SELECT d.submission_id FROM json_each(?1) AS r JOIN decisions AS d ON d.id = r.value ->> 'id'
					)`
				)
				.bind(rejects, now)
		]);
		if (!inserted.meta.changes) throw new RequestError(409, TAKEN);
		const { results } = await db
			.prepare("SELECT submission_id FROM decisions WHERE id IN (SELECT value ->> 'id' FROM json_each(?))")
			.bind(rejects)
			.all<{ submission_id: string }>();
		return { id, target: target.path, rejected: results.map((r) => r.submission_id) };
	} catch (error) {
		if (!isUniqueError(error)) throw error;
		throw new RequestError(409, IN_USE);
	}
}

export interface RenameInput {
	archive: { path: string; sha: string };
	folder: string;
	details: PaperDetails;
}

/** Queues a new name or folder for an archive paper. A waiting paper can then take the old name. */
export async function renameArchive(
	db: Database,
	by: number,
	{ archive, folder, details }: RenameInput,
	now: number
): Promise<{ id: string; target: string }> {
	const target = targetPath(folder, details);
	if (!target.ok) throw new RequestError(400, target.problem);
	if (target.path === archive.path) throw new RequestError(400, 'The archive paper already has this name.');
	await checkArchive(db, target.path, archive);
	const id = crypto.randomUUID();
	try {
		const inserted = await db
			.prepare(
				`INSERT INTO decisions (id, action, archive_path, archive_sha, target_path, status, decided_by, decided_at)
				SELECT ?1, 'use_details', path, blob_sha, ?4, 'ready', ?5, ?6 FROM archive_files WHERE path = ?2 AND blob_sha = ?3
					AND ${available('?4', '?2')}`
			)
			.bind(id, archive.path, archive.sha, target.path, by, now)
			.run();
		if (!inserted.meta.changes) throw new RequestError(409, 'The archive has changed since you opened it.');
		return { id, target: target.path };
	} catch (error) {
		if (!isUniqueError(error)) throw error;
		throw new RequestError(409, IN_USE);
	}
}

export interface OpenRename {
	id: string;
	from: string;
	to: string;
	/** 1 when it was asked for on its own, not by using a waiting paper's details. */
	alone: number;
}

/** Archive papers that get another name with the next publish. */
export async function listRenames(db: Database): Promise<OpenRename[]> {
	const { results } = await db
		.prepare(
			`SELECT id, archive_path AS "from", target_path AS "to", submission_id IS NULL AS alone FROM decisions
			WHERE status IN ('ready', 'publishing') AND archive_path <> target_path`
		)
		.all<OpenRename>();
	return results;
}

/** Explains why a decision couldn't be taken back. */
async function refuse(db: Database, decisionId: string, message: string): Promise<never> {
	const row = await db
		.prepare(`SELECT ${needed('?1')} AS needed`)
		.bind(decisionId)
		.first<{ needed: number }>();
	throw new RequestError(409, row?.needed ? 'Another paper waiting to be published takes the old name. Undo that one first.' : message);
}

/** Puts a paper back in the queue, or drops the rename of an archive paper. */
export async function undo(db: Database, decisionId: string, now: number): Promise<void> {
	const [undone] = await db.batch([
		db
			.prepare(
				`UPDATE decisions SET status = 'undone' WHERE id = ?1 AND NOT ${needed('?1')} AND (
					status IN ('ready', 'failed')
					OR (status = 'done' AND action = 'reject' AND EXISTS (
						SELECT 1 FROM submissions AS s WHERE s.id = submission_id AND s.status = 'rejected'
							AND (s.source = 'drive' OR (s.file_key IS NOT NULL AND s.deleting = 0))))
				)`
			)
			.bind(decisionId),
		db
			.prepare(
				`UPDATE submissions SET status = 'pending', pages = NULL, updated_at = ?2
				WHERE id = (SELECT submission_id FROM decisions WHERE id = ?1 AND status = 'undone')
					AND status IN ('decided', 'rejected')
					AND NOT EXISTS (SELECT 1 FROM decisions AS d WHERE d.submission_id = submissions.id AND d.status IN ('ready', 'publishing', 'done', 'failed'))`
			)
			.bind(decisionId, now)
	]);
	if (!undone.meta.changes) await refuse(db, decisionId, "This can't be undone any more.");
}

/** Undoes a decision, and keeps its folder, name and page changes so they can be corrected. */
export async function reopen(db: Database, decisionId: string, now: number): Promise<{ submission: string; archive: string | null }> {
	const row = await db
		.prepare(
			`SELECT d.submission_id, d.archive_path, d.target_path FROM decisions AS d
			WHERE d.id = ? AND d.status IN ('ready', 'failed')`
		)
		.bind(decisionId)
		.first<{ submission_id: string | null; archive_path: string | null; target_path: string }>();
	if (!row) throw new RequestError(409, "This can't be edited any more.");
	if (!row.submission_id) throw new RequestError(409, 'Undo this rename and make it again.');
	const { folder, name } = splitPath(row.target_path);
	const details = parsePyqName(name.replace(/\.pdf$/, ''));
	if (!details) throw new RequestError(409, "This paper's name can't be edited.");
	const open = `id = ?1 AND status IN ('ready', 'failed') AND NOT ${needed('?1')}`;
	const editable = `SELECT submission_id FROM decisions WHERE ${open}`;
	const [updated] = await db.batch([
		db
			.prepare(`UPDATE submissions SET status = 'pending', folder = ?2, details = ?3, updated_at = ?4 WHERE id IN (${editable})`)
			.bind(decisionId, folder, JSON.stringify(details), now),
		db.prepare(`DELETE FROM submission_keys WHERE submission_id IN (${editable})`).bind(decisionId),
		db
			.prepare(`INSERT INTO submission_keys (submission_id, exam_key) SELECT submission_id, value FROM (${editable}), json_each(?2)`)
			.bind(decisionId, JSON.stringify(examKeys(details))),
		db.prepare(`UPDATE decisions SET status = 'undone' WHERE ${open}`).bind(decisionId)
	]);
	if (!updated.meta.changes) await refuse(db, decisionId, "This can't be edited any more.");
	return { submission: row.submission_id, archive: row.archive_path };
}

/** Queues a failed decision again, if the archive still allows it. */
export async function retry(db: Database, decisionId: string): Promise<void> {
	const row = await db
		.prepare("SELECT archive_path, archive_sha, target_path FROM decisions WHERE id = ? AND status = 'failed'")
		.bind(decisionId)
		.first<{ archive_path: string | null; archive_sha: string | null; target_path: string }>();
	if (!row) throw new RequestError(409, 'This decision is no longer waiting for another try.');
	const { archive_path: path, archive_sha: sha, target_path: target } = row;
	await checkArchive(db, target, path !== null && sha !== null ? { path, sha } : null);
	try {
		const result = await db
			.prepare(
				`UPDATE decisions SET status = 'ready', error = NULL, batch_id = NULL WHERE id = ?1 AND status = 'failed'
				AND (?3 IS NULL OR EXISTS (SELECT 1 FROM archive_files WHERE path = ?3 AND blob_sha = ?4))
				AND ${available('?2', '?3')}`
			)
			.bind(decisionId, target, path, sha)
			.run();
		if (!result.meta.changes) throw new RequestError(409, 'The archive has changed in the meantime. Try again.');
	} catch (error) {
		if (!isUniqueError(error)) throw error;
		throw new RequestError(409, 'Another decision now uses this paper or this file name. Undo this one instead.');
	}
}

export interface DecisionRow {
	id: string;
	/** Null when only an archive paper is renamed, and then the fields about the submission are too. */
	submission_id: string | null;
	action: Action;
	archive_path: string | null;
	target_path: string | null;
	reason: RejectReason | null;
	status: DecisionStatus;
	error: string | null;
	batch_id: string | null;
	decided_by: string;
	decided_at: number;
	source: Source | null;
	source_ref: string | null;
	original_name: string | null;
	submission_status: SubmissionStatus | null;
	pages_changed: number;
	can_undo: number;
}

const DECISION_COLUMNS = `d.id, d.submission_id, d.action, d.archive_path, d.target_path, d.reason, d.status, d.error, d.batch_id,
	m.login AS decided_by, d.decided_at, s.source, s.source_ref, s.original_name, s.status AS submission_status,
	(s.pages IS NOT NULL AND d.action IN ('add', 'replace')) AS pages_changed,
	(d.status IN ('ready', 'failed') OR (d.status = 'done' AND d.action = 'reject' AND s.status = 'rejected'
		AND (s.source = 'drive' OR (s.file_key IS NOT NULL AND s.deleting = 0)))) AS can_undo`;
const DECISION_TABLES = `decisions AS d LEFT JOIN submissions AS s ON s.id = d.submission_id JOIN maintainers AS m ON m.github_id = d.decided_by`;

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

export async function listHistory(
	db: Database,
	before: string | null = null
): Promise<{ batches: BatchRow[]; decisions: DecisionRow[]; next: string | null }> {
	const cursor = before?.match(/^(\d{1,15})_([a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})$/);
	if (before !== null && !cursor) throw new RequestError(400, 'This history link is invalid.');
	const query = db.prepare(`SELECT ${DECISION_COLUMNS} FROM ${DECISION_TABLES} WHERE d.status IN ('done', 'undone', 'failed')
				${cursor ? 'AND (d.decided_at, d.id) < (?1,?2)' : ''} ORDER BY d.decided_at DESC, d.id DESC LIMIT 201`);
	const { results } = await (cursor ? query.bind(Number(cursor[1]), cursor[2]) : query).all<DecisionRow>();
	const decisions = results.slice(0, 200);
	const last = decisions[199];
	const { results: batches } = await db
		.prepare(`SELECT b.id, b.status, m.login AS created_by, b.created_at, b.finished_at, b.commit_sha, b.skip_ci
				FROM batches AS b JOIN maintainers AS m ON m.github_id = b.created_by
				WHERE b.id IN (SELECT value FROM json_each(?1) UNION SELECT id FROM (SELECT id FROM batches ORDER BY created_at DESC, id DESC LIMIT ?2))
				ORDER BY b.created_at DESC, b.id DESC`)
		.bind(JSON.stringify([...new Set(decisions.map((d) => d.batch_id).filter(Boolean))]), cursor ? 0 : 50)
		.all<BatchRow>();
	return { batches, decisions, next: results.length > 200 ? `${last.decided_at}_${last.id}` : null };
}

/**
 * Collects the listed decisions into one batch, or none if one of them isn't ready any more,
 * or if a listed paper and the one that takes its old name wouldn't be published together.
 * With `skipCi`, its commit won't start the papers repo's workflows.
 */
export async function createBatch(
	db: Database,
	by: number,
	decisionIds: string[],
	now: number,
	skipCi = false
): Promise<{ id: string; count: number }> {
	if (!decisionIds.length) throw new RequestError(409, 'Nothing is ready to publish.');
	const wanted = JSON.stringify([...new Set(decisionIds)]);
	try {
		const id = crypto.randomUUID();
		const [batch, decisions] = await db.batch([
			db
				.prepare(
					`INSERT INTO batches (id, status, created_by, created_at, skip_ci)
					SELECT ?1, 'queued', ?2, ?3, ?4
					WHERE NOT EXISTS (SELECT 1 FROM json_each(?5) AS w LEFT JOIN decisions AS d ON d.id = w.value WHERE d.status IS NOT 'ready')
					AND NOT EXISTS (
						SELECT 1 FROM decisions AS m JOIN decisions AS t ON t.target_path = m.archive_path AND t.id <> m.id AND t.status = 'ready'
						WHERE m.status = 'ready' AND m.archive_path <> m.target_path
							AND (m.id IN (SELECT value FROM json_each(?5))) <> (t.id IN (SELECT value FROM json_each(?5)))
					)`
				)
				.bind(id, by, now, skipCi ? 1 : 0, wanted),
			db
				.prepare(
					`UPDATE decisions SET status = 'publishing', batch_id = ?1
					WHERE id IN (SELECT value FROM json_each(?2)) AND EXISTS (SELECT 1 FROM batches WHERE id = ?1)`
				)
				.bind(id, wanted)
		]);
		if (!batch.meta.changes) throw new RequestError(409, 'The list has changed since you opened it. Check it and publish again.');
		return { id, count: decisions.meta.changes };
	} catch (error) {
		if (!isUniqueError(error)) throw error;
		throw new RequestError(409, 'The last batch is still being published.');
	}
}

export interface PublishItem {
	drive_md5?: string | null;
	id: string;
	action: Exclude<Action, 'reject'>;
	archive_path: string | null;
	archive_sha: string | null;
	target_path: string;
	source: Source | null;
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
			`SELECT d.id, d.action, d.archive_path, d.archive_sha,d.drive_md5, d.target_path, s.source, s.source_ref, s.file_key, s.contributor, s.pages
			FROM decisions AS d LEFT JOIN submissions AS s ON s.id = d.submission_id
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
	const results = JSON.stringify(result.results);
	const published = "SELECT id FROM decisions WHERE batch_id = ?1 AND status = 'done'";
	await db.batch([
		db
			.prepare(
				`WITH reported AS MATERIALIZED (
				SELECT d.id, r.value FROM json_each(?2) AS r CROSS JOIN decisions AS d
				WHERE d.id = r.value ->> 'id' AND d.batch_id = ?1 AND d.status = 'publishing'
				)
				UPDATE decisions SET status = CASE WHEN r.value ->> 'error' IS NULL THEN 'done' ELSE 'failed' END,
				error = r.value ->> 'error' FROM reported AS r WHERE decisions.id = r.id`
			)
			.bind(id, results),
		db
			.prepare("UPDATE decisions SET status = 'failed', error = 'The publish job stopped early.' WHERE batch_id = ? AND status = 'publishing'")
			.bind(id),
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
