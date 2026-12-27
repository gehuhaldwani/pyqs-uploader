import { beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { findArchive, getArchiveTime, listArchive, removeArchiveFiles, saveArchiveFiles, saveTree } from '../src/db/archive';
import {
	createBatch,
	decide,
	finishBatch,
	listHistory,
	listOpenDecisions,
	listRedirects,
	listRenames,
	renameArchive,
	reopen,
	retry,
	startBatch,
	undo
} from '../src/db/decisions';
import { cleanup, listClosablePullRequests } from '../src/db/jobs';
import { addMaintainer, createSession, getSession, removeMaintainer } from '../src/db/maintainers';
import { createSqlite } from '../src/db/sqlite';
import {
	claim,
	completeUpload,
	createUpload,
	getPublicStatus,
	importSubmissions,
	listQueue,
	listQueueChanges,
	updateDetails
} from '../src/db/submissions';
import { MAX_FILE_BYTES, MAX_INBOX_BYTES, MAX_UPLOADS_PER_NETWORK_HOUR } from '../src/limits';
import { archiveKeys, parseLoosely } from '../src/matching/keys';
import type { PaperDetails } from '../src/naming/details';
import type { FileStore } from '../src/storage';

const folder = new URL('../migrations/', import.meta.url);
const migrations = readdirSync(folder)
	.sort()
	.map((f) => readFileSync(new URL(f, folder), 'utf8'));
const details = (name: string) => parseLoosely(name) as PaperDetails;
const NOW = 1_800_000_000;
const FOLDER = 'bca/sem 1';

let db: ReturnType<typeof createSqlite>;
let files: Map<string, { size: number; isPdf: boolean }>;
const store: FileStore = {
	signUpload: async (key) => ({ url: `https://store/${key}`, headers: {} }),
	signDownload: async (key) => `https://store/${key}`,
	inspect: async (key) => files.get(key) ?? null,
	remove: async (key) => void files.delete(key)
};

const row = <T>(sql: string, ...args: string[]) => db.raw.query(sql).get(...args) as T;
const statusOf = (id: string) => row<{ status: string }>('SELECT status FROM submissions WHERE id = ?', id)?.status;

async function addArchive(...paths: string[]) {
	await saveArchiveFiles(
		db,
		paths.map((path) => ({ path, blob_sha: `sha-${path}`, size: 10, keys: archiveKeys(path) }))
	);
}

const input = (name = 'tcs101_midsem_2026_sep_3.pdf', extra = {}) => ({
	folder: FOLDER,
	details: details(name),
	size: 100,
	contributor: { name: 'A', course: 'BCA', batch: 2027 },
	networkHash: 'net',
	...extra
});

async function addPending(name?: string, extra = {}) {
	const { id, ticket } = await createUpload(db, store, input(name, extra), NOW);
	files.set(`pdf/${id}`, { size: 100, isPdf: true });
	await completeUpload(db, store, id, ticket, NOW);
	return id;
}

const add = (id: string, name = 'tcs101_midsem_2026_sep_3.pdf', extra = {}) =>
	({ submissionId: id, action: 'add', folder: FOLDER, details: details(name), ...extra }) as const;

beforeEach(async () => {
	db = createSqlite(...migrations);
	files = new Map();
	await addMaintainer(db, { github_id: 1, login: 'one' });
	await addMaintainer(db, { github_id: 2, login: 'two' });
	await saveTree(db, { sha: 'x', folders: ['bca', FOLDER], files: {} }, NOW);
});

/** Publishes everything that is ready, as pressing Publish on an up-to-date list does. */
const publishAll = async (to: typeof db, by: number, now: number, skipCi = false) => {
	const ready = (await listOpenDecisions(to)).filter((d) => d.status === 'ready');
	return createBatch(
		to,
		by,
		ready.map((d) => d.id),
		now,
		skipCi
	);
};

const status = (code: number) => expect.objectContaining({ status: code });
const fails = async (promise: Promise<unknown>, code: number) => {
	const error = await promise.then(
		() => null,
		(e) => e
	);
	expect(error).toEqual(status(code));
};

describe('uploads', () => {
	test('a finished upload reaches the queue and can be completed twice', async () => {
		const { id, ticket } = await createUpload(db, store, input(), NOW);
		expect((await listQueue(db)).submissions).toHaveLength(0);
		await fails(completeUpload(db, store, id, ticket, NOW), 409);
		files.set(`pdf/${id}`, { size: 100, isPdf: true });
		await completeUpload(db, store, id, ticket, NOW);
		await completeUpload(db, store, id, ticket, NOW);
		expect((await listQueue(db)).submissions.map((s) => s.id)).toEqual([id]);
		expect(await getPublicStatus(db, id)).toMatchObject({ state: 'received' });
	});

	test('wrong tickets, late tickets and bad files are refused', async () => {
		const a = await createUpload(db, store, input(), NOW);
		await fails(completeUpload(db, store, a.id, 'nope', NOW), 403);
		await fails(completeUpload(db, store, a.id, a.ticket, NOW + 3600), 410);
		files.set(`pdf/${a.id}`, { size: 99, isPdf: true });
		await fails(completeUpload(db, store, a.id, a.ticket, NOW), 400);
		await fails(completeUpload(db, store, a.id, a.ticket, NOW), 400);
		expect(files.size).toBe(1);
		expect(statusOf(a.id)).toBe('awaiting_file');
		expect(await cleanup(db, store, NOW + 600)).toEqual({ files: 0, more: false });
		await cleanup(db, store, NOW + 3601);
		expect(files.size).toBe(0);
		expect(statusOf(a.id)).toBeUndefined();
		const b = await createUpload(db, store, input(), NOW);
		files.set(`pdf/${b.id}`, { size: 100, isPdf: false });
		await fails(completeUpload(db, store, b.id, b.ticket, NOW), 400);
	});

	test('limits', async () => {
		await fails(createUpload(db, store, input(undefined, { size: MAX_FILE_BYTES + 1 }), NOW), 413);
		await fails(createUpload(db, store, input(undefined, { size: 0 }), NOW), 400);
		await fails(createUpload(db, store, input(undefined, { folder: 'nope' }), NOW), 400);
		for (let i = 0; i < MAX_UPLOADS_PER_NETWORK_HOUR; i++) await createUpload(db, store, input(), NOW);
		await fails(createUpload(db, store, input(), NOW), 429);
		await createUpload(db, store, input(undefined, { networkHash: 'other' }), NOW);
		db.raw.run('UPDATE submissions SET size = ?', [MAX_INBOX_BYTES]);
		await fails(createUpload(db, store, input(undefined, { networkHash: 'other' }), NOW), 503);
	});
});

describe('decisions', () => {
	test('two maintainers deciding the same paper: one wins', async () => {
		const id = await addPending();
		const results = await Promise.allSettled([
			decide(db, 1, add(id), NOW),
			decide(db, 2, { submissionId: id, action: 'reject', reason: 'other' }, NOW)
		]);
		expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
		expect(row<{ n: number }>('SELECT COUNT(*) AS n FROM decisions').n).toBe(1);
	});

	test('two copies cannot both take one name, and the loser is unchanged', async () => {
		const [a, b, c] = [await addPending(), await addPending(), await addPending()];
		await decide(db, 1, add(a), NOW);
		await fails(decide(db, 2, add(b, undefined, { rejectOthers: [c] }), NOW), 409);
		expect([statusOf(b), statusOf(c)]).toEqual(['pending', 'pending']);
	});

	test('a losing decision does not reject the other copies', async () => {
		const [a, b] = [await addPending(), await addPending()];
		await decide(db, 1, { submissionId: a, action: 'reject', reason: 'other' }, NOW);
		await fails(decide(db, 2, add(a, undefined, { rejectOthers: [b] }), NOW), 409);
		expect(statusOf(b)).toBe('pending');
	});

	test('one archive file cannot be used by two decisions', async () => {
		const path = `${FOLDER}/tcs101_midsem_2026_sep.pdf`;
		await addArchive(path);
		const archive = { path, sha: `sha-${path}` };
		const [a, b] = [await addPending(), await addPending()];
		await decide(db, 1, { ...add(a), action: 'use_details', archive }, NOW);
		await fails(decide(db, 1, { ...add(b, 'tcs101_midsem_2026_sep_4.pdf'), action: 'replace', archive }, NOW), 409);
	});

	test('archive checks', async () => {
		const path = `${FOLDER}/tcs101_midsem_2026_sep_3.pdf`;
		await addArchive(path);
		const id = await addPending();
		await fails(decide(db, 1, add(id), NOW), 409);
		await fails(decide(db, 1, { ...add(id), action: 'replace', archive: { path, sha: 'old' } }, NOW), 409);
		await fails(decide(db, 1, { ...add(id), action: 'use_details', archive: { path, sha: `sha-${path}` } }, NOW), 400);
		await fails(decide(db, 1, { ...add(id), action: 'replace' }, NOW), 400);
		await decide(db, 1, { ...add(id), action: 'replace', archive: { path, sha: `sha-${path}` } }, NOW);
	});

	test('a copy that was corrected to another exam is not rejected along', async () => {
		const names = [
			'tcs101_midsem_2026_sep_3.pdf',
			'tcs999_midsem_2026_sep_3.pdf',
			'tcs101_midsem_2_2026_sep_3.pdf',
			'tcs101_midsem_1_2026_sep_3.pdf'
		];
		const [a, same, otherCode, otherNumber] = [await addPending(), await addPending(), await addPending(), await addPending()];
		await updateDetails(db, otherCode, { folder: FOLDER, details: details(names[1]) }, NOW);
		await updateDetails(db, otherNumber, { folder: FOLDER, details: details(names[2]) }, NOW);
		const decided = await decide(db, 1, add(a, names[3], { rejectOthers: [same, otherCode, otherNumber] }), NOW);
		expect(decided.rejected).toEqual([same]);
		expect([a, same, otherCode, otherNumber].map(statusOf)).toEqual(['decided', 'rejected', 'pending', 'pending']);
	});

	test('only the papers on the confirmed list are published', async () => {
		const [a, b] = [await addPending(), await addPending()];
		const first = await decide(db, 1, add(a), NOW);
		const later = await decide(db, 2, add(b, 'tcs102_midsem_2026_sep_3.pdf'), NOW);
		await undo(db, first.id, NOW);
		await fails(createBatch(db, 1, [first.id, later.id], NOW), 409);
		await fails(createBatch(db, 1, ['unknown'], NOW), 409);
		await fails(createBatch(db, 1, [], NOW), 409);
		const again = await decide(db, 1, add(a), NOW);
		expect((await createBatch(db, 1, [again.id], NOW)).count).toBe(1);
		expect((await listOpenDecisions(db)).find((d) => d.id === later.id)?.status).toBe('ready');
	});

	test('choosing one copy rejects the others, and undo brings papers back', async () => {
		const [a, b] = [await addPending(), await addPending()];
		await decide(db, 1, add(a, undefined, { rejectOthers: [a, b] }), NOW);
		expect([statusOf(a), statusOf(b)]).toEqual(['decided', 'rejected']);
		const [ready] = await listOpenDecisions(db);
		await undo(db, ready.id, NOW);
		await fails(undo(db, ready.id, NOW), 409);
		const rejected = (await listHistory(db)).decisions.find((d) => d.action === 'reject');
		await undo(db, rejected?.id as string, NOW);
		expect([statusOf(a), statusOf(b)]).toEqual(['pending', 'pending']);
		await decide(db, 2, add(a), NOW);
	});
});

describe('renaming an archive paper', () => {
	const path = `${FOLDER}/tcs101_midsem_2026_sep_3.pdf`;
	const archive = { path, sha: `sha-${path}` };
	const rename = (name: string) => renameArchive(db, 1, { archive, folder: FOLDER, details: details(name) }, NOW);

	test('frees its name for a waiting paper, and both are published together', async () => {
		await addArchive(path);
		const id = await addPending();
		await fails(decide(db, 1, add(id), NOW), 409);
		const renamed = await rename('tcs101_midsem_1_2026_sep_3.pdf');
		expect(await listRenames(db)).toEqual([{ id: renamed.id, from: path, to: renamed.target, alone: 1 }]);
		const added = await decide(db, 1, add(id), NOW);
		expect(added.target).toBe(path);

		// The waiting paper needs the old name, so the rename has to stay.
		await fails(undo(db, renamed.id, NOW), 409);
		await fails(reopen(db, renamed.id, NOW), 409);
		expect((await listOpenDecisions(db)).map((d) => [d.id, d.source]).sort()).toEqual(
			[
				[added.id, 'upload'],
				[renamed.id, null]
			].sort()
		);

		await publishAll(db, 1, NOW);
		const batch = await startBatch(db);
		expect(batch?.items).toHaveLength(2);
		const results = batch?.items.map((i) => ({ id: i.id, error: null })) ?? [];
		await finishBatch(db, batch?.id as string, { commit: 'abc', results }, NOW);
		expect(statusOf(id)).toBe('published');
		expect((await listHistory(db)).decisions).toHaveLength(2);
		// The old name belongs to another paper now, so it must not redirect.
		expect(await listRedirects(db)).toEqual([]);
	});

	test('can be undone, and refuses names that are taken or unchanged', async () => {
		const other = `${FOLDER}/tcs101_midsem_2_2026_sep_3.pdf`;
		await addArchive(path, other);
		await fails(rename('tcs101_midsem_2026_sep_3.pdf'), 400);
		await fails(rename('tcs101_midsem_2_2026_sep_3.pdf'), 409);
		await fails(renameArchive(db, 1, { archive: { path, sha: 'old' }, folder: FOLDER, details: details('tcs101_midsem_1_2026.pdf') }, NOW), 409);
		const first = await rename('tcs101_midsem_1_2026_sep_3.pdf');
		await fails(rename('tcs101_midsem_3_2026_sep_3.pdf'), 409);
		await undo(db, first.id, NOW);
		expect(await listRenames(db)).toEqual([]);
		await fails(decide(db, 1, add(await addPending()), NOW), 409);
	});

	test('the migration keeps the decisions there were', () => {
		const old = createSqlite(...migrations.slice(0, 6));
		old.raw.exec(`INSERT INTO maintainers VALUES (1, 'a', 1);
			INSERT INTO submissions (id, source, status, details, original_name, created_at, updated_at) VALUES ('s', 'upload', 'decided', '{}', 'x', 1, 1);
			INSERT INTO batches (id, status, created_by, created_at) VALUES ('b', 'done', 1, 1);
			INSERT INTO decisions VALUES ('d', 's', 'replace', 'a.pdf', 'sha', 'b.pdf', 'other', 'done', 'e', 'b', 1, 5, 'md5')`);
		const all = () => old.raw.query('SELECT * FROM decisions').all();
		const indexes = () => old.raw.query("SELECT name, sql FROM sqlite_master WHERE type = 'index' AND tbl_name = 'decisions' ORDER BY name").all();
		const before = { rows: all(), indexes: indexes() };
		old.raw.exec(migrations[6]);
		const added = indexes().filter((i) => (i as { name: string }).name !== 'decisions_moved');
		expect({ rows: all(), indexes: added }).toEqual(before);
	});

	const B = 'tcs101_midsem_1_2026_sep_3.pdf';
	const C = 'tcs101_midsem_2_2026_sep_3.pdf';
	const move = (from: string, to: string) =>
		renameArchive(db, 1, { archive: { path: `${FOLDER}/${from}`, sha: `sha-${FOLDER}/${from}` }, folder: FOLDER, details: details(to) }, NOW);
	/** Publishes what is ready, with the given error for every decision. */
	const finish = async (now: number, error: string | null = null) => {
		await publishAll(db, 1, now);
		const batch = await startBatch(db);
		await finishBatch(db, batch?.id as string, { commit: 'abc', results: batch?.items.map((i) => ({ id: i.id, error })) ?? [] }, now);
	};
	/** Runs `other` just before the statements that change something, as a second maintainer might. */
	const interrupted = (other: () => Promise<unknown>): typeof db => ({
		...db,
		prepare: db.prepare.bind(db),
		batch: async (statements) => {
			await other();
			return db.batch(statements);
		}
	});

	test('stays when someone takes its old name while it is being undone or edited', async () => {
		await addArchive(path);
		const [id, own] = [await addPending(), await addPending(B)];
		const first = await rename(B);
		await fails(
			undo(
				interrupted(() => decide(db, 1, add(id), NOW)),
				first.id,
				NOW
			),
			409
		);
		expect(await listRenames(db)).toHaveLength(1);

		await undo(db, row<{ id: string }>("SELECT id FROM decisions WHERE action = 'add'").id, NOW);
		await undo(db, first.id, NOW);
		const used = await decide(db, 1, { ...add(own, B), action: 'use_details', archive }, NOW);
		await fails(
			reopen(
				interrupted(() => decide(db, 1, add(id), NOW)),
				used.id,
				NOW
			),
			409
		);
		expect(statusOf(own)).toBe('decided');
		expect(await listRenames(db)).toHaveLength(1);
	});

	test('is published together with the paper that takes its name, or not at all', async () => {
		await addArchive(path);
		const id = await addPending();
		const renamed = await rename(B);
		const added = await decide(db, 1, add(id), NOW);
		await fails(createBatch(db, 1, [renamed.id], NOW), 409);
		await fails(createBatch(db, 1, [added.id], NOW), 409);
		expect((await createBatch(db, 1, [renamed.id, added.id], NOW)).count).toBe(2);
	});

	test("doesn't free its name for new decisions once publishing has started", async () => {
		await addArchive(path);
		const id = await addPending();
		await rename(B);
		await publishAll(db, 1, NOW);
		await fails(decide(db, 1, add(id), NOW), 409);
		expect(statusOf(id)).toBe('pending');
	});

	test('chains are published whole, and circles are refused', async () => {
		await addArchive(path, `${FOLDER}/${B}`);
		const last = await move(B, C);
		const first = await rename(B);
		await fails(createBatch(db, 1, [first.id], NOW), 409);
		await fails(undo(db, last.id, NOW), 409);
		// The archive gets a paper with the last name, which then asks for the first one.
		await addArchive(`${FOLDER}/${C}`);
		await fails(move(C, 'tcs101_midsem_2026_sep_3.pdf'), 409);
	});

	test('is only tried again while the archive allows it', async () => {
		await addArchive(path);
		const { id } = await rename(B);
		await finish(NOW, 'The push failed.');
		await addArchive(`${FOLDER}/${B}`);
		await fails(retry(db, id), 409);
		await removeArchiveFiles(db, [`${FOLDER}/${B}`]);
		await saveArchiveFiles(db, [{ path, blob_sha: 'other', size: 10, keys: archiveKeys(path) }]);
		await fails(retry(db, id), 409);
		await addArchive(path);
		await retry(db, id);
		expect(await listRenames(db)).toHaveLength(1);
	});

	test('that failed can be undone whatever replaced it', async () => {
		await addArchive(path);
		const { id } = await rename(B);
		await finish(NOW, 'The push failed.');
		await rename(C);
		await decide(db, 1, add(await addPending()), NOW);
		await undo(db, id, NOW);
		expect(await listRenames(db)).toHaveLength(1);
	});

	test("a student's page follows their paper to its new name", async () => {
		const mine = await addPending();
		await decide(db, 1, add(mine), NOW);
		await finish(NOW);
		await addArchive(path);
		const other = await addPending();
		await rename(B);
		await decide(db, 1, add(other), NOW);
		await finish(NOW + 10);
		expect((await getPublicStatus(db, mine))?.filename).toBe(B);
		expect((await getPublicStatus(db, other))?.filename).toBe('tcs101_midsem_2026_sep_3.pdf');
		const plan = db.raw
			.query(
				"EXPLAIN QUERY PLAN SELECT target_path FROM decisions AS d WHERE d.archive_path = ?1 AND d.archive_path <> d.target_path AND d.status = 'done'"
			)
			.all('x') as { detail: string }[];
		expect(plan[0].detail).toContain('decisions_moved');
	});
});

describe('the queue', () => {
	test('lists an upload under a name made from its details', async () => {
		const id = await addPending('tcs101_midsem_2026_sep_3.pdf');
		expect(row<{ original_name: string }>('SELECT original_name FROM submissions WHERE id = ?', id).original_name).toBe(
			'tcs101_midsem_2026_sep_3.pdf'
		);
	});

	test('each page reads only its own papers', () => {
		const plan = db.raw
			.query("EXPLAIN QUERY PLAN SELECT id FROM submissions WHERE status = 'pending' AND id > ?1 ORDER BY id LIMIT ?2")
			.all('', 300) as { detail: string }[];
		expect(plan.map((step) => step.detail)).toEqual(['SEARCH submissions USING COVERING INDEX submissions_queue (status=? AND id>?)']);
	});

	const planOf = (sql: string) => (db.raw.query(`EXPLAIN QUERY PLAN ${sql}`).all() as { detail: string }[]).map((step) => step.detail);

	test('finding changes and adding up stored files read only the rows they need', () => {
		expect(planOf('SELECT id FROM submissions WHERE updated_at >= 5 LIMIT 301')).toEqual([
			'SEARCH submissions USING INDEX submissions_changed (updated_at>?)'
		]);
		expect(planOf('SELECT coalesce(sum(size),0) FROM submissions WHERE file_key IS NOT NULL')).toEqual([
			'SEARCH submissions USING COVERING INDEX submissions_stored (file_key>?)'
		]);
	});

	test('changes hold every kind of update since a load, and nothing older', async () => {
		const later = NOW + 100;
		const [, corrected, rejected, approved, claimed, undone] = await Promise.all(
			[1, 2, 3, 4, 5, 6].map((n) => addPending(`tcs10${n}_midsem_2026.pdf`))
		);
		await decide(db, 1, { submissionId: undone, action: 'reject', reason: 'other' }, NOW);
		const { id: decision } = row<{ id: string }>('SELECT id FROM decisions');
		await addArchive(`${FOLDER}/tcs109_midsem_2026.pdf`);
		expect(await listQueueChanges(db, later)).toEqual({ submissions: [], matches: [], gone: [] });

		await updateDetails(db, corrected, { folder: FOLDER, details: details('tcs109_midsem_2026.pdf') }, later);
		await decide(db, 1, { submissionId: rejected, action: 'reject', reason: 'other' }, later);
		await decide(db, 1, add(approved, 'tcs104_midsem_2026.pdf'), later);
		await claim(db, [claimed], 2, later + 600, later, false);
		await undo(db, decision, later);
		const changes = await listQueueChanges(db, later);
		expect(changes?.submissions.map((s) => s.id).sort()).toEqual([corrected, claimed, undone].sort());
		expect(changes?.submissions.find((s) => s.id === claimed)).toMatchObject({ claimed_by: 2 });
		expect(changes?.matches.map((m) => [m.submission_id, m.path])).toEqual([[corrected, `${FOLDER}/tcs109_midsem_2026.pdf`]]);
		expect(changes?.gone.sort()).toEqual([rejected, approved].sort());
	});

	test('too many changes ask for a whole load', async () => {
		for (const n of [1, 2, 3]) await addPending(`tcs10${n}_midsem_2026.pdf`);
		expect(await listQueueChanges(db, NOW, 2)).toBeNull();
		expect((await listQueueChanges(db, NOW, 3))?.submissions).toHaveLength(3);
	});

	test('an updated archive list has a new time', async () => {
		expect(await getArchiveTime(db)).toBe(NOW);
		await saveTree(db, { sha: 'y', folders: ['bca', FOLDER], files: {} }, NOW + 5);
		expect(await getArchiveTime(db)).toBe(NOW + 5);
	});
});

describe('editing a decision', () => {
	const queued = async (id: string) => (await listQueue(db)).submissions.find((s) => s.id === id);

	test('puts the paper back with the details, folder and pages it was decided with', async () => {
		const id = await addPending();
		const pages = [{ page: 1, half: null, turn: 90 as const }];
		await decide(db, 1, add(id, 'tcs102_endsem_back_2026_dec_7_setA.pdf', { folder: 'bca', pages }), NOW);
		const [decision] = await listOpenDecisions(db);
		expect(await reopen(db, decision.id, NOW)).toEqual({ submission: id, archive: null });
		const row = await queued(id);
		expect(row?.folder).toBe('bca');
		expect(JSON.parse(row?.pages ?? '')).toEqual(pages);
		expect(JSON.parse(row?.details ?? '')).toMatchObject({
			subjects: [{ code: 'tcs102' }],
			type: 'endsem',
			back: true,
			month: 12,
			date: 7,
			set: 'A'
		});
		expect(await listOpenDecisions(db)).toEqual([]);
		await fails(reopen(db, decision.id, NOW), 409);
	});

	test('a paper that is being published stays as it is', async () => {
		const id = await addPending();
		await decide(db, 1, add(id), NOW);
		const [decision] = await listOpenDecisions(db);
		await publishAll(db, 1, NOW);
		await fails(reopen(db, decision.id, NOW), 409);
		expect(statusOf(id)).toBe('decided');
	});
});

describe('publishing', () => {
	async function publish(results: (ids: string[]) => { id: string; error: string | null }[]) {
		await publishAll(db, 1, NOW);
		const batch = await startBatch(db);
		if (!batch) throw new Error('no batch');
		await finishBatch(db, batch.id, { commit: 'abc', results: results(batch.items.map((i) => i.id)) }, NOW);
		return batch;
	}

	test('marks papers published, records renames, and finishing twice changes nothing', async () => {
		const path = `${FOLDER}/tcs101_midsem_2026_sep.pdf`;
		await addArchive(path);
		const id = await addPending();
		await decide(db, 1, { ...add(id), action: 'use_details', archive: { path, sha: `sha-${path}` } }, NOW);
		const batch = await publish((ids) => ids.map((i) => ({ id: i, error: null })));
		await finishBatch(db, batch.id, { commit: 'zzz', results: [] }, NOW);
		expect(statusOf(id)).toBe('published');
		expect(await listRedirects(db)).toEqual([{ old_path: path, new_path: `${FOLDER}/tcs101_midsem_2026_sep_3.pdf` }]);
		expect((await listHistory(db)).batches[0]).toMatchObject({ status: 'done', commit_sha: 'abc' });
		expect(await getPublicStatus(db, id)).toMatchObject({ state: 'have_it', filename: 'tcs101_midsem_2026_sep_3.pdf' });
		expect(await startBatch(db)).toBeNull();
	});

	test('a batch keeps the choice to skip CI, also when its job starts again', async () => {
		await decide(db, 1, add(await addPending()), NOW);
		await publishAll(db, 1, NOW, true);
		expect(await startBatch(db)).toMatchObject({ skip_ci: 1 });
		expect(await startBatch(db)).toMatchObject({ skip_ci: 1 });
		expect((await listHistory(db)).batches[0].skip_ci).toBe(1);
	});

	test('one batch at a time, and nothing to publish is an error', async () => {
		await fails(publishAll(db, 1, NOW), 409);
		await decide(db, 1, add(await addPending()), NOW);
		await publishAll(db, 1, NOW);
		await decide(db, 1, add(await addPending('tcs102_midsem_2026.pdf'), 'tcs102_midsem_2026.pdf'), NOW);
		await fails(publishAll(db, 2, NOW), 409);
		expect((await listOpenDecisions(db)).map((d) => d.status).sort()).toEqual(['publishing', 'ready']);
	});

	test('a failed paper can be tried again or undone', async () => {
		const id = await addPending();
		await decide(db, 1, add(id), NOW);
		await publish((ids) => ids.map((i) => ({ id: i, error: 'Broken PDF' })));
		const [failed] = await listOpenDecisions(db);
		expect(failed).toMatchObject({ status: 'failed', error: 'Broken PDF' });
		expect(statusOf(id)).toBe('decided');
		await retry(db, failed.id);
		await publish(() => []);
		const [again] = await listOpenDecisions(db);
		expect(again.error).toBe('The publish job stopped early.');
		await undo(db, again.id, NOW);
		expect(statusOf(id)).toBe('pending');
	});
});

describe('imports', () => {
	const paper = (ref: string, name: string) => ({
		source_ref: ref,
		source_path: '2026',
		folder: null,
		details: details(name),
		original_name: name,
		size: 100,
		contributor: null,
		created_at: NOW
	});

	test('a second scan adds nothing, even after a decision', async () => {
		const rows = [paper('d1', 'tcs101_midsem_2026.pdf'), paper('d2', 'tcs102_midsem_2026.pdf')];
		expect((await importSubmissions(db, 'drive', rows, NOW)).added).toBe(2);
		const { submissions } = await listQueue(db);
		await decide(db, 1, { submissionId: submissions[0].id, action: 'reject', reason: 'have_it' }, NOW);
		expect((await importSubmissions(db, 'drive', rows, NOW)).added).toBe(0);
		expect((await listQueue(db)).submissions).toHaveLength(1);
	});

	test('pull requests wait for their file, and close after a decision', async () => {
		const { waiting } = await importSubmissions(db, 'github_pr', [paper('242', 'tcs101_midsem_2026.pdf')], NOW);
		expect(waiting).toHaveLength(1);
		expect((await importSubmissions(db, 'github_pr', [paper('242', 'tcs101_midsem_2026.pdf')], NOW)).waiting).toEqual(waiting);
		db.raw.run("UPDATE submissions SET status = 'pending'");
		await decide(db, 1, { submissionId: waiting[0].id, action: 'reject', reason: 'have_it' }, NOW);
		expect(await listClosablePullRequests(db)).toMatchObject([{ number: '242', action: 'reject' }]);
	});

	test('many rows fit in one call', async () => {
		const rows = Array.from({ length: 500 }, (_, i) => paper(`d${i}`, `tcs${100 + i}_midsem_2026.pdf`));
		expect((await importSubmissions(db, 'drive', rows, NOW)).added).toBe(500);
	});
});

test('the queue shows matching archive papers, and follows changed details', async () => {
	await addArchive(`${FOLDER}/tcs101_midsem_2026_sep.pdf`, `${FOLDER}/tcs101_midsem_2025_sep.pdf`, `${FOLDER}/tcs1011_midsem_2026.pdf`);
	const id = await addPending();
	expect((await listQueue(db)).matches.map((m) => m.path)).toEqual([`${FOLDER}/tcs101_midsem_2026_sep.pdf`]);
	expect(await findArchive(db, { code: 'tcs101' })).toHaveLength(2);
	expect(await findArchive(db, { folder: FOLDER })).toHaveLength(3);
	await updateDetails(db, id, { folder: FOLDER, details: details('tcs999_midsem_2026.pdf') }, NOW);
	expect((await listQueue(db)).matches).toEqual([]);
	await decide(db, 1, { submissionId: id, action: 'reject', reason: 'other' }, NOW);
	await fails(updateDetails(db, id, { folder: FOLDER, details: details('tcs101_midsem_2026.pdf') }, NOW), 409);
});

test('claims hold until they expire or someone takes over', async () => {
	const id = await addPending();
	expect(await claim(db, [id], 1, NOW + 600, NOW, false)).toEqual({ claimed: 1 });
	expect(await claim(db, [id], 2, NOW + 600, NOW, false)).toEqual({ claimed: 0 });
	expect(await claim(db, [id], 2, NOW + 600, NOW, true)).toEqual({ claimed: 1 });
	expect(await claim(db, [id], 1, NOW + 9999, NOW + 700, false)).toEqual({ claimed: 1 });
});

test('sessions need an active maintainer and expire', async () => {
	expect(await createSession(db, { id: 99, login: 'stranger' }, NOW)).toBeNull();
	const token = (await createSession(db, { id: 2, login: 'renamed' }, NOW)) as string;
	expect(await getSession(db, token, NOW)).toEqual({ github_id: 2, login: 'renamed' });
	expect(await getSession(db, token, NOW + 8 * 86400)).toBeNull();
	await fails(removeMaintainer(db, 2, 2), 400);
	await removeMaintainer(db, 2, 1);
	expect(await getSession(db, token, NOW)).toBeNull();
});

test('cleanup removes published, abandoned and old rejected files only', async () => {
	const [waiting, published, rejected] = [await addPending(), await addPending('tcs102_midsem_2026.pdf'), await addPending('tcs103_midsem_2026.pdf')];
	const abandoned = (await createUpload(db, store, input('tcs104_midsem_2026.pdf'), NOW)).id;
	db.raw.run("UPDATE submissions SET status = 'published' WHERE id = ?", [published]);
	await decide(db, 1, { submissionId: rejected, action: 'reject', reason: 'other' }, NOW);
	expect(await cleanup(db, store, NOW + 60)).toEqual({ files: 0, more: false });
	expect(await cleanup(db, store, NOW + 601)).toEqual({ files: 1, more: false });
	await cleanup(db, store, NOW + 31 * 86400);
	expect([...files.keys()]).toEqual([`pdf/${waiting}`]);
	expect(statusOf(abandoned)).toBeUndefined();
	const reject = (await listHistory(db)).decisions[0];
	expect(reject.can_undo).toBe(0);
	await fails(undo(db, reject.id, NOW), 409);
});

test('archive sync', async () => {
	await addArchive('a/tcs101_midsem_2026.pdf', 'a/tcs102_midsem_2026.pdf');
	await removeArchiveFiles(db, ['a/tcs101_midsem_2026.pdf']);
	await saveArchiveFiles(db, [{ path: 'a/tcs102_midsem_2026.pdf', blob_sha: 'new', size: 5, keys: ['tcs102|midsem|2026'] }]);
	expect(await listArchive(db)).toEqual([{ path: 'a/tcs102_midsem_2026.pdf', blob_sha: 'new' }]);
	await saveTree(db, { sha: 'y', folders: ['a'], files: {} }, NOW);
	expect(row<{ n: number }>('SELECT COUNT(*) AS n FROM archive_folders').n).toBe(1);
});

test('the queue comes in pages that together hold everything once', async () => {
	const db = createSqlite(...migrations);
	const details: PaperDetails = { subjects: [], type: null, no: null, back: false, year: null, month: null, date: null, set: '' };
	const rows = Array.from({ length: 7 }, (_, i) => ({
		source_ref: `r${i}`,
		source_path: null,
		folder: null,
		details,
		original_name: 'x.pdf',
		size: null,
		contributor: null,
		created_at: i
	}));
	await importSubmissions(db, 'drive', rows, 1);
	const seen: string[] = [];
	let pages = 0;
	for (let next: string | null = ''; next !== null; pages++) {
		const page = await listQueue(db, next, 3);
		seen.push(...page.submissions.map((s) => s.source_ref ?? ''));
		next = page.next;
	}
	expect(pages).toBe(3);
	expect(seen.sort()).toEqual(rows.map((r) => r.source_ref));
});

test('parallel reservations enforce the network, daily and byte limits', async () => {
	const reserve = (networkHash: string) => createUpload(db, store, input(undefined, { networkHash }), NOW);
	const attempts = await Promise.allSettled(Array.from({ length: 60 }, () => reserve('same')));
	expect(attempts.filter((a) => a.status === 'fulfilled')).toHaveLength(30);
	expect(attempts.filter((a) => a.status === 'rejected' && a.reason.status === 429)).toHaveLength(30);
	expect(row('SELECT count(*) AS n FROM submission_keys')).toEqual({ n: 30 });
	db.raw.run('UPDATE submissions SET size=? WHERE id=(SELECT id FROM submissions LIMIT 1)', [MAX_INBOX_BYTES - 3000]);
	expect((await Promise.allSettled([reserve('b'), reserve('c')])).filter((a) => a.status === 'fulfilled')).toHaveLength(1);
	await cleanup(db, store, NOW + 3601);
	db.raw.run('WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<269) INSERT INTO abandoned_uploads SELECT ? FROM n', [NOW]);
	await fails(createUpload(db, store, input(), NOW + 3602), 503);
});

test('undo clears page edits and returns the original name, edit rolls back on a key failure', async () => {
	const submission = await addPending();
	const { id, target } = await decide(
		db,
		1,
		add(submission, 'tcs999_midsem_2026.pdf', { folder: 'bca', pages: [{ page: 1, half: 'left', turn: 0 }] }),
		NOW
	);
	expect(target).toBe('bca/tcs999_midsem_2026.pdf');
	db.raw.exec("CREATE TRIGGER fail_keys BEFORE INSERT ON submission_keys BEGIN SELECT RAISE(ABORT,'key failure'); END;");
	await expect(reopen(db, id, NOW)).rejects.toThrow('key failure');
	expect(statusOf(submission)).toBe('decided');
	await undo(db, id, NOW);
	expect((await listQueue(db)).submissions[0]).toMatchObject({ folder: FOLDER, pages: null, details: JSON.stringify(input().details) });
});

test('cleanup claims a rejection before storage and retries after failure', async () => {
	const submissionId = await addPending();
	const { id, target } = await decide(db, 1, { submissionId, action: 'reject', reason: 'other' }, NOW);
	expect(target).toBeNull();
	const later = NOW + 31 * 86400;
	await expect(
		cleanup(
			db,
			{
				...store,
				remove: async () => {
					await fails(undo(db, id, later), 409);
					throw new Error('offline');
				}
			},
			later
		)
	).rejects.toThrow('offline');
	expect((await listHistory(db)).decisions[0].can_undo).toBe(0);
	expect(files.size).toBe(1);
	await cleanup(db, store, later);
	expect(files.size).toBe(0);
});

test('maintainers cannot remove each other simultaneously', async () => {
	const results = await Promise.allSettled([removeMaintainer(db, 1, 2), removeMaintainer(db, 2, 1)]);
	expect(results.filter((r) => r.status === 'rejected' && r.reason.status === 409)).toHaveLength(1);
	expect(row('SELECT sum(active) AS n FROM maintainers')).toEqual({ n: 1 });
});

test('history breaks ties by id and includes old batches', async () => {
	const submission = await addPending();
	for (let i = 0; i < 305; i++) {
		const { id } = await decide(db, 1, add(submission), NOW);
		await undo(db, id, NOW);
	}
	db.raw.run(
		"WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<55) INSERT INTO batches(id,status,created_at,created_by) SELECT i,'done',i,1 FROM n"
	);
	db.raw.run("UPDATE decisions SET batch_id='1'");
	const first = await listHistory(db);
	expect(first.decisions).toHaveLength(200);
	expect(first.batches).toHaveLength(51);
	const second = await listHistory(db, first.next);
	expect(second.batches.map((b) => b.id)).toEqual(['1']);
	expect(second.next).toBeNull();
	const ids = [...first.decisions, ...second.decisions].map((d) => d.id);
	expect(ids).toEqual([...new Set(ids)].sort().reverse());
	expect(ids).toHaveLength(305);
	await fails(listHistory(db, 'bogus'), 400);
});

test('an old PR gets an hour from import', async () => {
	const result = await importSubmissions(
		db,
		'github_pr',
		[
			{
				source_ref: '1',
				source_path: null,
				folder: FOLDER,
				details: input().details,
				original_name: 'x',
				size: 100,
				contributor: null,
				created_at: 1
			}
		],
		NOW
	);
	await cleanup(db, store, NOW + 10);
	expect(statusOf(result.waiting[0].id)).toBe('awaiting_file');
});

test('Drive approval requires a checksum when configured', async () => {
	const id = await addPending();
	db.raw.run("UPDATE submissions SET source='drive',source_ref='abc'");
	const config = { url: 'https://drive.test', key: 'test' };
	const mock = spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 503 }));
	try {
		await fails(decide(db, 1, add(id), NOW, config), 503);
		expect(statusOf(id)).toBe('pending');
		mock.mockResolvedValue(Response.json({ md5Checksum: 'a'.repeat(32) }));
		// Not looked at, or changed by the library since it was opened.
		for (const seenMd5 of [undefined, 'b'.repeat(32)]) {
			mock.mockResolvedValue(Response.json({ md5Checksum: 'a'.repeat(32) }));
			await fails(decide(db, 1, add(id, undefined, { seenMd5 }), NOW, config), 409);
			expect(statusOf(id)).toBe('pending');
		}
		mock.mockResolvedValue(Response.json({ md5Checksum: 'a'.repeat(32) }));
		await decide(db, 1, add(id, undefined, { seenMd5: 'a'.repeat(32) }), NOW, config);
		expect(mock).toHaveBeenCalledTimes(4);
		await publishAll(db, 1, NOW);
		expect((await startBatch(db))?.items[0].drive_md5).toBe('a'.repeat(32));
	} finally {
		mock.mockRestore();
	}
});

test('finishBatch scans the result array once even with missing decisions', async () => {
	await decide(db, 1, add(await addPending()), NOW);
	const batch = await publishAll(db, 1, NOW);
	const prepare = spyOn(db, 'prepare');
	await finishBatch(db, batch.id, { commit: null, results: [] }, NOW);
	expect(
		prepare.mock.calls
			.flat()
			.join(' ')
			.match(/json_each/g)
	).toHaveLength(1);
	expect((await listOpenDecisions(db))[0].error).toBe('The publish job stopped early.');
});
