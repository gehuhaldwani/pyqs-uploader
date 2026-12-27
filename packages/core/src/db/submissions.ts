import { randomToken, sha256 } from '../crypto';
import { MAX_FILE_BYTES, MAX_INBOX_BYTES, MAX_UPLOADS_PER_DAY, MAX_UPLOADS_PER_NETWORK_HOUR, TICKET_SECONDS } from '../limits';
import { examKeys } from '../matching/keys';
import { type PaperDetails, toFullDetails } from '../naming/details';
import { buildPyqName } from '../naming/scheme';
import type { PageEdit } from '../pages';
import type { FileStore, SignedUpload } from '../storage';
import { type Database, RequestError, type Source, type SubmissionStatus } from './types';

export interface Contributor {
	name: string;
	course: string;
	batch: number | null;
}

export interface NewUpload {
	folder: string;
	details: PaperDetails;
	size: number;
	contributor: Contributor | null;
	networkHash: string;
}

/** The name an upload is listed under. The student's own file name isn't kept, because it can hold their name or roll number. */
const uploadName = (details: PaperDetails) => {
	const full = toFullDetails(details);
	return `${full ? buildPyqName(full) : 'upload'}.pdf`;
};

const fileKey = (id: string) => `pdf/${id}`;

/** Reserves a place in the inbox and returns a link the browser can upload the PDF to. */
export async function createUpload(
	db: Database,
	store: FileStore,
	input: NewUpload,
	now: number
): Promise<{ id: string; ticket: string; upload: SignedUpload }> {
	if (!Number.isInteger(input.size) || input.size <= 0) throw new RequestError(400, 'This file is empty.');
	if (input.size > MAX_FILE_BYTES) throw new RequestError(413, 'The PDF must be 25 MB or smaller.');

	const id = crypto.randomUUID();
	const ticket = randomToken();
	const upload = await store.signUpload(fileKey(id), input.size, TICKET_SECONDS);
	const [inserted] = await db.batch([
		db
			.prepare(
				`INSERT INTO submissions (id, source, status, folder, details, original_name, size, file_key, contributor,
					ticket_hash, ticket_expires_at, network_hash, created_at, updated_at)
				SELECT ?1, 'upload', 'awaiting_file', ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?11
				WHERE EXISTS (SELECT 1 FROM archive_folders WHERE path = ?2)
				AND (SELECT count(*) FROM submissions WHERE network_hash = ?10 AND created_at > ?11 - 3600) < ?12
				AND (SELECT count(*) FROM submissions WHERE source = 'upload' AND created_at > ?11 - 86400)
				+ (SELECT count(*) FROM abandoned_uploads WHERE created_at > ?11 - 86400) < ?13
				AND (SELECT coalesce(sum(size),0) FROM submissions WHERE file_key IS NOT NULL) + ?5 <= ?14`
			)
			.bind(
				id,
				input.folder,
				JSON.stringify(input.details),
				uploadName(input.details),
				input.size,
				fileKey(id),
				input.contributor ? JSON.stringify(input.contributor) : null,
				await sha256(ticket),
				now + TICKET_SECONDS,
				input.networkHash,
				now,
				MAX_UPLOADS_PER_NETWORK_HOUR,
				MAX_UPLOADS_PER_DAY,
				MAX_INBOX_BYTES
			),
		db
			.prepare(`INSERT INTO submission_keys (submission_id, exam_key)
				SELECT s.id, k.value FROM submissions AS s, json_each(?2) AS k WHERE s.id = ?1`)
			.bind(id, JSON.stringify(examKeys(input.details)))
	]);
	if (!inserted.meta.changes) {
		const counts = await db
			.prepare(`SELECT EXISTS(SELECT 1 FROM archive_folders WHERE path = ?1) AS folder,
				(SELECT count(*) FROM submissions WHERE network_hash = ?2 AND created_at > ?3) AS network`)
			.bind(input.folder, input.networkHash, now - 3600)
			.first<{ folder: number; network: number }>();
		if (!counts?.folder) throw new RequestError(400, "This folder isn't in the archive. Pick another one.");
		if (counts.network >= MAX_UPLOADS_PER_NETWORK_HOUR)
			throw new RequestError(429, 'Too many uploads from this network in the last hour. Try again later.');
		throw new RequestError(503, 'The inbox is full right now. Your details are saved on this device, so try again tomorrow.');
	}
	return { id, ticket, upload };
}

/** Checks the uploaded file and moves the submission into the review queue. Safe to repeat. */
export async function completeUpload(db: Database, store: FileStore, id: string, ticket: string, now: number): Promise<void> {
	const row = await db
		.prepare('SELECT status, size, file_key, ticket_hash, ticket_expires_at FROM submissions WHERE id = ?')
		.bind(id)
		.first<{ status: SubmissionStatus; size: number; file_key: string; ticket_hash: string | null; ticket_expires_at: number }>();
	if (!row?.ticket_hash || row.ticket_hash !== (await sha256(ticket))) throw new RequestError(403, "This upload link isn't valid.");
	if (row.status !== 'awaiting_file') return;
	// The upload link has expired by now, but a slow upload that started in time may still have just finished.
	if (row.ticket_expires_at + TICKET_SECONDS < now) throw new RequestError(410, 'This upload took too long. Send it again.');
	await acceptFile(db, store, id, row, now);
}

async function acceptFile(db: Database, store: FileStore, id: string, row: { size: number; file_key: string }, now: number) {
	const file = await store.inspect(row.file_key);
	if (!file) throw new RequestError(409, "The file hasn't arrived yet. Try again.");
	if (!file.isPdf || file.size !== row.size) {
		throw new RequestError(400, "This file isn't a valid PDF.");
	}
	await db
		.prepare("UPDATE submissions SET status = 'pending', updated_at = ?2 WHERE id = ?1 AND status = 'awaiting_file' AND deleting = 0")
		.bind(id, now)
		.run();
}

export interface ImportRow {
	source_ref: string;
	source_path: string | null;
	folder: string | null;
	details: PaperDetails;
	original_name: string;
	size: number | null;
	contributor: Contributor | null;
	created_at: number;
}

/** Adds papers from Drive or old pull requests. Ones we have seen before, in any state, are left alone. */
export async function importSubmissions(
	db: Database,
	source: Exclude<Source, 'upload'>,
	rows: ImportRow[],
	now: number
): Promise<{ added: number; waiting: { id: string; source_ref: string }[] }> {
	const status: SubmissionStatus = source === 'drive' ? 'pending' : 'awaiting_file';
	const prepared = rows.map((row) => ({ ...row, id: crypto.randomUUID(), keys: examKeys(row.details) }));
	const json = JSON.stringify(prepared);
	const [inserted] = await db.batch([
		db
			.prepare(
				`INSERT INTO submissions (id, source, source_ref, source_path, status, folder, details, original_name, size, file_key,
					contributor, created_at, updated_at)
				SELECT value ->> 'id', ?2, value ->> 'source_ref', value ->> 'source_path', ?3, value ->> 'folder', value -> 'details',
					value ->> 'original_name', value ->> 'size', CASE WHEN ?2 = 'drive' THEN NULL ELSE 'pdf/' || (value ->> 'id') END,
					CASE WHEN json_type(value, '$.contributor') = 'object' THEN value -> 'contributor' END, value ->> 'created_at', ?4
				FROM json_each(?1) WHERE true
				ON CONFLICT (source, source_ref) DO NOTHING`
			)
			.bind(json, source, status, now),
		db
			.prepare(
				`INSERT INTO submission_keys (submission_id, exam_key)
				SELECT s.id, k.value FROM json_each(?1) AS r
				JOIN submissions AS s ON s.id = r.value ->> 'id'
				JOIN json_each(r.value, '$.keys') AS k WHERE true
				ON CONFLICT DO NOTHING`
			)
			.bind(json)
	]);
	const { results: waiting } = await db
		.prepare(
			`SELECT id, source_ref FROM submissions WHERE source = ?1 AND status = 'awaiting_file'
				AND source_ref IN (SELECT value ->> 'source_ref' FROM json_each(?2))`
		)
		.bind(source, json)
		.all<{ id: string; source_ref: string }>();
	return { added: inserted.meta.changes, waiting };
}

export async function signImport(db: Database, store: FileStore, id: string, now = Math.floor(Date.now() / 1000)): Promise<SignedUpload> {
	const row = await db
		.prepare(
			"UPDATE submissions SET updated_at = ?2, ticket_expires_at = ?3 WHERE id = ?1 AND status = 'awaiting_file' AND source = 'github_pr' AND deleting = 0 RETURNING size, file_key"
		)
		.bind(id, now, now + TICKET_SECONDS)
		.first<{ size: number; file_key: string }>();
	if (!row) throw new RequestError(404, 'Nothing is waiting for a file here.');
	return store.signUpload(row.file_key, row.size, TICKET_SECONDS);
}

export async function completeImport(db: Database, store: FileStore, id: string, now: number): Promise<void> {
	const row = await db
		.prepare("SELECT size, file_key FROM submissions WHERE id = ? AND status = 'awaiting_file' AND source = 'github_pr' AND deleting = 0")
		.bind(id)
		.first<{ size: number; file_key: string }>();
	if (!row) throw new RequestError(404, 'Nothing is waiting for a file here.');
	await acceptFile(db, store, id, row, now);
}

export interface QueueRow {
	id: string;
	source: Source;
	source_ref: string | null;
	source_path: string | null;
	folder: string | null;
	details: string;
	/** JSON: PageEdit[], or null when the file is used as it is. */
	pages: string | null;
	original_name: string;
	size: number | null;
	contributor: string | null;
	claimed_by: number | null;
	claimed_until: number | null;
	created_at: number;
}

export interface MatchRow {
	submission_id: string;
	path: string;
	blob_sha: string;
	size: number;
}

export interface QueuePage {
	submissions: QueueRow[];
	matches: MatchRow[];
	/** Pass this as `after` to get the next page, or null on the last one. */
	next: string | null;
}

/** Reads waiting papers and their archive matches. `ids` is a query that lists their ids. */
async function readPapers(db: Database, ids: string, ...values: (string | number)[]): Promise<Omit<QueuePage, 'next'>> {
	const [submissions, matches] = await Promise.all([
		db
			.prepare(
				`SELECT id, source, source_ref, source_path, folder, details, pages, original_name, size, contributor, claimed_by, claimed_until, created_at
				FROM submissions WHERE id IN (${ids}) AND status = 'pending' ORDER BY id`
			)
			.bind(...values)
			.all<QueueRow>(),
		db
			.prepare(
				`SELECT DISTINCT k.submission_id, f.path, f.blob_sha, f.size
				FROM submission_keys AS k
				JOIN archive_keys AS a ON a.exam_key = k.exam_key
				JOIN archive_files AS f ON f.path = a.path
				WHERE k.submission_id IN (${ids})`
			)
			.bind(...values)
			.all<MatchRow>()
	]);
	return { submissions: submissions.results, matches: matches.results };
}

/**
 * Papers waiting for review, with the archive papers that share an exam key.
 * It comes in pages, because a whole queue of library papers takes too much CPU time for one free request.
 */
export async function listQueue(db: Database, after = '', limit = 300): Promise<QueuePage> {
	const page = "SELECT id FROM submissions WHERE status = 'pending' AND id > ?1 ORDER BY id LIMIT ?2";
	const { submissions, matches } = await readPapers(db, page, after, limit);
	return { submissions, matches, next: submissions.length === limit ? submissions[submissions.length - 1].id : null };
}

export interface QueueChanges extends Omit<QueuePage, 'next'> {
	/** Papers that changed and aren't waiting any more. */
	gone: string[];
}

/** Papers that changed since a load, or null when there are so many that loading the whole queue is better. */
export async function listQueueChanges(db: Database, since: number, limit = 300): Promise<QueueChanges | null> {
	const { results } = await db
		.prepare('SELECT id FROM submissions WHERE updated_at >= ?1 LIMIT ?2')
		.bind(since, limit + 1)
		.all<{ id: string }>();
	if (results.length > limit) return null;
	const ids = results.map((r) => r.id);
	if (!ids.length) return { submissions: [], matches: [], gone: [] };
	const papers = await readPapers(db, 'SELECT value FROM json_each(?1)', JSON.stringify(ids));
	const waiting = new Set(papers.submissions.map((s) => s.id));
	return { ...papers, matches: papers.matches.filter((m) => waiting.has(m.submission_id)), gone: ids.filter((id) => !waiting.has(id)) };
}

export async function updateDetails(
	db: Database,
	id: string,
	input: { folder: string | null; details: PaperDetails; pages?: PageEdit[] | null },
	now: number
): Promise<void> {
	const [updated] = await db.batch([
		db
			.prepare("UPDATE submissions SET folder = ?2, details = ?3, updated_at = ?4, pages = ?5 WHERE id = ?1 AND status = 'pending'")
			.bind(id, input.folder, JSON.stringify(input.details), now, input.pages ? JSON.stringify(input.pages) : null),
		db.prepare("DELETE FROM submission_keys WHERE submission_id = (SELECT id FROM submissions WHERE id = ? AND status = 'pending')").bind(id),
		db
			.prepare(
				`INSERT INTO submission_keys (submission_id, exam_key)
				SELECT s.id, k.value FROM submissions AS s, json_each(?2) AS k WHERE s.id = ?1 AND s.status = 'pending'`
			)
			.bind(id, JSON.stringify(examKeys(input.details)))
	]);
	if (!updated.meta.changes) throw new RequestError(409, 'Someone has already decided this paper.');
}

/** Marks papers as being looked at. Without `takeOver`, papers someone else is reviewing are left alone. */
export async function claim(
	db: Database,
	ids: string[],
	maintainer: number,
	until: number,
	now: number,
	takeOver: boolean
): Promise<{ claimed: number }> {
	const result = await db
		.prepare(
			`UPDATE submissions SET claimed_by = ?2, claimed_until = ?3, updated_at = ?4
			WHERE id IN (SELECT value FROM json_each(?1)) AND status = 'pending'
				AND (?5 OR claimed_by IS NULL OR claimed_by = ?2 OR claimed_until < ?4)`
		)
		.bind(JSON.stringify(ids), maintainer, until, now, takeOver ? 1 : 0)
		.run();
	return { claimed: result.meta.changes };
}

export async function getFileKey(db: Database, id: string): Promise<string> {
	const row = await db.prepare('SELECT file_key FROM submissions WHERE id = ?').bind(id).first<{ file_key: string | null }>();
	if (!row?.file_key) throw new RequestError(404, 'This file is no longer stored.');
	return row.file_key;
}

export async function getDriveId(db: Database, id: string): Promise<string> {
	const row = await db
		.prepare("SELECT source_ref FROM submissions WHERE id = ? AND source = 'drive'")
		.bind(id)
		.first<{ source_ref: string | null }>();
	if (!row?.source_ref) throw new RequestError(404, "This paper isn't from the library Drive.");
	return row.source_ref;
}

export interface PublicStatus {
	state: 'received' | 'approved' | 'added' | 'have_it' | 'not_added';
	folder: string | null;
	filename: string | null;
	reason: string | null;
}

/** Where a paper published as `path` is now. Its old name may belong to another paper since. */
async function currentPath(db: Database, path: string, published: number): Promise<string> {
	let place = { path, at: published };
	for (;;) {
		const next = await db
			.prepare(
				`SELECT d.target_path AS path, b.finished_at AS at FROM decisions AS d JOIN batches AS b ON b.id = d.batch_id
				WHERE d.archive_path = ?1 AND d.archive_path <> d.target_path AND d.status = 'done' AND b.finished_at > ?2
				ORDER BY b.finished_at LIMIT 1`
			)
			.bind(place.path, place.at)
			.first<{ path: string; at: number }>();
		if (!next) return place.path;
		place = next;
	}
}

/** What a student sees at the private link for their upload. */
export async function getPublicStatus(db: Database, id: string): Promise<PublicStatus | null> {
	const row = await db
		.prepare(
			`SELECT s.status, s.folder, d.action, d.reason, d.target_path, b.finished_at
			FROM submissions AS s
			LEFT JOIN decisions AS d ON d.submission_id = s.id AND d.status IN ('ready', 'publishing', 'done')
			LEFT JOIN batches AS b ON b.id = d.batch_id
			WHERE s.id = ? AND s.source = 'upload' AND s.status <> 'awaiting_file'`
		)
		.bind(id)
		.first<{
			status: SubmissionStatus;
			folder: string | null;
			action: string | null;
			reason: string | null;
			target_path: string | null;
			finished_at: number | null;
		}>();
	if (!row) return null;
	const published = row.status === 'published' && row.target_path !== null && row.finished_at !== null;
	const target = published ? await currentPath(db, row.target_path as string, row.finished_at as number) : row.target_path;
	const base = {
		folder: target ? target.slice(0, target.lastIndexOf('/')) : row.folder,
		filename: target ? target.slice(target.lastIndexOf('/') + 1) : null,
		reason: null
	};
	if (row.status === 'published') return { ...base, state: row.action === 'use_details' ? 'have_it' : 'added' };
	if (row.status === 'rejected') {
		return row.reason === 'have_it' ? { ...base, state: 'have_it' } : { ...base, state: 'not_added', reason: row.reason };
	}
	return { ...base, state: row.status === 'decided' ? 'approved' : 'received' };
}
