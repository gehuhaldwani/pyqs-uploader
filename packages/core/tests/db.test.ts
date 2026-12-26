import { beforeEach, describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { findArchive, listArchive, removeArchiveFiles, saveArchiveFiles, saveTree } from '../src/db/archive';
import {
	createBatch,
	decide,
	finishBatch,
	listHistory,
	listOpenDecisions,
	listRedirects,
	reopen,
	retry,
	startBatch,
	undo
} from '../src/db/decisions';
import { cleanup, listClosablePullRequests } from '../src/db/jobs';
import { addMaintainer, createSession, getSession, removeMaintainer } from '../src/db/maintainers';
import { createSqlite } from '../src/db/sqlite';
import { claim, completeUpload, createUpload, getPublicStatus, importSubmissions, listQueue, updateDetails } from '../src/db/submissions';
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
	originalName: 'scan.pdf',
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
		await createBatch(db, 1, NOW);
		await fails(reopen(db, decision.id, NOW), 409);
		expect(statusOf(id)).toBe('decided');
	});
});

describe('publishing', () => {
	async function publish(results: (ids: string[]) => { id: string; error: string | null }[]) {
		await createBatch(db, 1, NOW);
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
		await createBatch(db, 1, NOW, true);
		expect(await startBatch(db)).toMatchObject({ skip_ci: 1 });
		expect(await startBatch(db)).toMatchObject({ skip_ci: 1 });
		expect((await listHistory(db)).batches[0].skip_ci).toBe(1);
	});

	test('one batch at a time, and nothing to publish is an error', async () => {
		await fails(createBatch(db, 1, NOW), 409);
		await decide(db, 1, add(await addPending()), NOW);
		await createBatch(db, 1, NOW);
		await decide(db, 1, add(await addPending('tcs102_midsem_2026.pdf'), 'tcs102_midsem_2026.pdf'), NOW);
		await fails(createBatch(db, 2, NOW), 409);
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
	expect(await cleanup(db, store, NOW + 60)).toEqual({ files: 1, more: false });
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
