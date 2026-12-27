import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, setDefaultTimeout, test } from 'bun:test';
import { cpSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { PDFDocument } from '@cantoo/pdf-lib';
import { createBatch, decide, listOpenDecisions, listRedirects, type PublishItem, renameArchive } from '@pyqs/core/db/decisions';
import { importSubmissions } from '@pyqs/core/db/submissions';
import { parseLoosely } from '@pyqs/core/matching/keys';
import { type PaperDetails, splitPath } from '@pyqs/core/naming/details';
import type { PageEdit } from '@pyqs/core/pages';
import { HttpError } from '../lib/fetch';
import { createRepo } from '../lib/git';
import { applyItem, cleanName, commitMessage, publish } from '../publish';
import { createDb, git, localApi, ME, makePdf, memoryStore, NOW, type TestDb, tempDir } from './helpers';

setDefaultTimeout(30_000);

const OLD = 'bca/sem 1/maths/end/tbc101_endsem_2024.pdf';
const OTHER = 'bca/sem 1/maths/end/tbc102_endsem_2024_dec.pdf';

let dir: ReturnType<typeof tempDir>;
let remote: string;
let work: string;
let db: TestDb;
let runs: number;

async function writeAndPush(files: Record<string, Uint8Array | string>, message: string) {
	for (const [path, content] of Object.entries(files)) {
		mkdirSync(dirname(join(work, path)), { recursive: true });
		writeFileSync(join(work, path), content);
	}
	await git(work, 'add', '-A');
	await git(work, 'commit', '-qm', message);
	await git(work, 'push', '-q', 'origin', 'HEAD:main');
}

const blobOf = (path: string) => git(remote, 'rev-parse', `main:${path}`);
const filesOnMain = async () => (await git(remote, '-c', 'core.quotepath=false', 'ls-tree', '-r', '--name-only', 'main')).split('\n');

let ref = 0;
/** Puts a Drive paper in the queue and decides it. */
async function decided(
	action: 'add' | 'replace' | 'use_details',
	target: string,
	options: { archive?: string; contributor?: string; pages?: PageEdit[] } = {}
): Promise<string> {
	const { folder, name } = splitPath(target);
	const details = parseLoosely(name) as PaperDetails;
	const source_ref = `ref-${ref++}`;
	const contributor = options.contributor ? { name: options.contributor, course: '', batch: null } : null;
	const row = { source_ref, source_path: null, folder, details, original_name: name, size: 1, contributor, created_at: NOW };
	await importSubmissions(db, 'drive', [row], NOW);
	const { id } = db.raw.query('SELECT id FROM submissions WHERE source_ref = ?').get(source_ref) as { id: string };
	const archive = options.archive ? { path: options.archive, sha: await blobOf(options.archive) } : undefined;
	await decide(db, ME, { submissionId: id, action, folder, details, archive, pages: options.pages }, NOW);
	return source_ref;
}

const run = (options: Partial<Parameters<typeof publish>[0]> = {}) =>
	publish({
		api: localApi(db, memoryStore()),
		repo: createRepo(join(dir.path, `job-${runs++}.git`), pathToFileURL(remote).href, 'main'),
		download: async (item) => makePdf(`new ${item.source_ref}`),
		log: () => {},
		...options
	});

const statuses = () => db.raw.query('SELECT target_path, status, error FROM decisions ORDER BY target_path').all();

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

describe('publish', () => {
	let template: ReturnType<typeof tempDir>;
	let blobs: { path: string; sha: string }[];

	// Starting Git is slow on Windows, so the repo is made once and copied for each test.
	beforeAll(async () => {
		template = tempDir();
		dir = template;
		remote = join(dir.path, 'remote.git');
		work = join(dir.path, 'work');
		await git(dir.path, 'init', '-q', '--bare', '-b', 'main', remote);
		await git(remote, 'config', 'uploadpack.allowFilter', 'true');
		await git(remote, 'config', 'uploadpack.allowAnySHA1InWant', 'true');
		await git(dir.path, 'clone', '-q', remote, work);
		await git(work, 'remote', 'set-url', 'origin', '../remote.git');
		await writeAndPush({ [OLD]: makePdf('old'), [OTHER]: makePdf('other'), 'README.md': 'hello' }, 'first');
		blobs = await Promise.all([OLD, OTHER].map(async (path) => ({ path, sha: await blobOf(path) })));
	}, 30_000);
	afterAll(() => template.remove());

	beforeEach(() => {
		dir = tempDir();
		cpSync(template.path, dir.path, { recursive: true });
		remote = join(dir.path, 'remote.git');
		work = join(dir.path, 'work');
		runs = 0;
		db = createDb();
		for (const { path, sha } of blobs) {
			db.raw.run('INSERT INTO archive_files (path, folder, blob_sha, size) VALUES (?, ?, ?, 1)', [path, splitPath(path).folder, sha]);
		}
	});
	afterEach(() => dir.remove());

	test("an upload is published without its sender's details, and a library paper as it is", async () => {
		const pdf = await PDFDocument.create();
		pdf.addPage();
		pdf.setAuthor('A Student');
		const sent = await pdf.save();
		const target = (n: number) => `bca/sem 1/maths/end/tbc10${n}_endsem_2023.pdf`;
		const upload = await decided('add', target(3));
		await decided('add', target(4));
		db.raw.run("UPDATE submissions SET source = 'upload', source_ref = NULL WHERE source_ref = ?", [upload]);
		await publishAll(db, ME, NOW);
		await run({ download: async () => sent });
		const published = async (path: string) => {
			const child = Bun.spawn(['git', 'cat-file', 'blob', `main:${path}`], { cwd: remote });
			return PDFDocument.load(await new Response(child.stdout).arrayBuffer(), { updateMetadata: false });
		};
		expect((await published(target(3))).getAuthor()).toBeUndefined();
		expect((await published(target(4))).getAuthor()).toBe('A Student');
	});

	test('checks original Drive bytes before editing and fails only the changed paper', async () => {
		const target = 'bca/tbc106_endsem_2026.pdf';
		const ref = await decided('add', target, { pages: [{ page: 1, half: null, turn: 90 }] });
		await decided('replace', OTHER, { archive: OTHER });
		db.raw.run('UPDATE decisions SET drive_md5=CASE WHEN target_path=? THEN ? ELSE ? END', [
			target,
			new Bun.CryptoHasher('md5').update(makePdf(`new ${ref}`)).digest('hex'),
			'0'.repeat(32)
		]);
		await publishAll(db, ME, NOW);
		await run();
		expect(await filesOnMain()).toContain(target);
		expect((await listOpenDecisions(db))[0].error).toContain('library changed');
	});
	test('adds, replaces and renames in one commit', async () => {
		const added = 'bca/sem 1/new folder/end/tbc103_endsem_2026_dec.pdf';
		const renamed = OLD.replace('2024', '2024_dec_12');
		await decided('add', added, { contributor: 'A Student' });
		await decided('use_details', renamed, { archive: OLD });
		await decided('replace', OTHER, { archive: OTHER });
		const [oldBlob, otherBlob] = [await blobOf(OLD), await blobOf(OTHER)];
		await publishAll(db, ME, NOW);

		expect(await run()).toBe('Published 3 papers.');
		expect(await filesOnMain()).toEqual(['README.md', renamed, OTHER, added].sort());
		expect(await blobOf(renamed)).toBe(oldBlob);
		expect(await blobOf(OTHER)).not.toBe(otherBlob);
		expect(await git(remote, 'rev-list', '--count', 'main')).toBe('2');
		const message = await git(remote, 'log', '-1', '--format=%an%n%B', 'main');
		expect(message).toStartWith('gehu-pyqs-bot[bot]\nAdd 1 paper, replace 1 file, rename 1 paper\n');
		expect(message).toContain('Thanks to A Student.');
		expect(message).not.toContain('skip ci');
		expect(statuses().every((s) => (s as { status: string }).status === 'done')).toBe(true);
		expect(await listRedirects(db)).toEqual([{ old_path: OLD, new_path: renamed }]);
		expect(await git(remote, 'fsck', '--full')).not.toContain('error');
	});

	test('a new paper takes the name that a renamed archive paper gives up', async () => {
		const [oldBlob, otherBlob] = [await blobOf(OLD), await blobOf(OTHER)];
		const rename = (path: string, sha: string, name: string) =>
			renameArchive(db, ME, { archive: { path, sha }, folder: splitPath(path).folder, details: parseLoosely(name) as PaperDetails }, NOW);
		// Both orders: the new name sorts before one old name and after the other.
		const later = await rename(OLD, oldBlob, 'tbc101_endsem_2024_dec.pdf');
		const earlier = await rename(OTHER, otherBlob, 'tbc102_endsem_1_2024_dec.pdf');
		await decided('add', OLD);
		await decided('add', OTHER);
		await publishAll(db, ME, NOW);
		expect(await run()).toBe('Published 4 papers.');
		expect(await blobOf(later.target)).toBe(oldBlob);
		expect(await blobOf(earlier.target)).toBe(otherBlob);
		expect(await blobOf(OLD)).not.toBe(oldBlob);
		expect(await blobOf(OTHER)).not.toBe(otherBlob);
		expect(await git(remote, 'log', '-1', '--format=%s', 'main')).toBe('Add 2 papers, rename 2 papers');
		expect(await listRedirects(db)).toEqual([]);
	});

	test('marks the commit when CI should be skipped', async () => {
		await decided('add', 'bca/sem 1/maths/end/tbc106_endsem_2026_dec.pdf');
		await publishAll(db, ME, NOW, true);
		expect(await run()).toBe('Published 1 paper.');
		expect(await git(remote, 'log', '-1', '--format=%s', 'main')).toBe('Add 1 paper [skip ci]');
	});

	test('publishes the page changes, and fails only the paper whose changes are impossible', async () => {
		const good = 'bca/sem 1/maths/end/tbc104_endsem_2026_dec.pdf';
		const pages: PageEdit[] = [{ page: 1, half: 'left', turn: 90 }];
		await decided('add', good, { pages });
		await decided('add', 'bca/sem 1/maths/end/tbc105_endsem_2026_dec.pdf', { pages: [{ page: 2, half: null, turn: 0 }] });
		await decided('use_details', OLD.replace('2024', '2024_dec_12'), { archive: OLD, pages });
		const oldBlob = await blobOf(OLD);
		await publishAll(db, ME, NOW);
		expect(await run()).toBe('Published 2 papers, 1 failed.');
		expect(await blobOf(OLD.replace('2024', '2024_dec_12'))).toBe(oldBlob);
		expect(statuses()).toContainEqual({
			target_path: 'bca/sem 1/maths/end/tbc105_endsem_2026_dec.pdf',
			status: 'failed',
			error: "The page changes couldn't be made. The file has no page 2."
		});
		await git(work, 'pull', '-q', 'origin', 'main');
		const published = await PDFDocument.load(await Bun.file(join(work, good)).bytes());
		expect(published.getPages().map((p) => [p.getRotation().angle, p.getWidth(), p.getHeight()])).toEqual([[90, 297.5, 842]]);
	});

	test('does nothing without a batch', async () => {
		expect(await run()).toBe('Nothing to publish.');
	});

	test('starts over when main moves before the push', async () => {
		await decided('add', 'bca/sem 1/maths/end/tbc104_endsem_2026_dec.pdf');
		await publishAll(db, ME, NOW);
		let moved = false;
		let downloads = 0;
		const result = await run({
			download: async () => {
				downloads++;
				return makePdf('x');
			},
			beforePush: async () => {
				if (moved) return;
				moved = true;
				await writeAndPush({ 'bca/index.md': 'someone else' }, 'other work');
			}
		});
		expect(result).toBe('Published 1 paper.');
		expect(downloads).toBe(1);
		expect(await filesOnMain()).toContain('bca/index.md');
		expect(await git(remote, 'rev-list', '--count', 'main')).toBe('3');
	});

	test('gives up after three refused pushes and can run again', async () => {
		await decided('add', 'bca/sem 1/maths/end/tbc104_endsem_2026_dec.pdf');
		await publishAll(db, ME, NOW);
		let n = 0;
		await expect(run({ beforePush: () => writeAndPush({ 'busy.md': String(n++) }, 'busy') })).rejects.toThrow('git push failed');
		expect(n).toBe(3);
		expect((await listOpenDecisions(db))[0].status).toBe('publishing');
		expect(await run()).toBe('Published 1 paper.');
	});

	test('fails only the paper whose archive copy changed', async () => {
		await decided('replace', OLD, { archive: OLD });
		await decided('add', 'bca/sem 1/maths/end/tbc104_endsem_2026_dec.pdf');
		await publishAll(db, ME, NOW);
		await writeAndPush({ [OLD]: makePdf('changed by hand') }, 'by hand');
		const blob = await blobOf(OLD);
		expect(await run()).toBe('Published 1 paper, 1 failed.');
		expect(await blobOf(OLD)).toBe(blob);
		expect(statuses()).toContainEqual({ target_path: OLD, status: 'failed', error: 'The archive copy has changed since this was decided.' });
	});

	test('a run that died after pushing is not published twice', async () => {
		const bad = await decided('add', 'bca/sem 1/maths/end/tbc105_endsem_2026_dec.pdf');
		await decided('add', 'bca/sem 1/maths/end/tbc104_endsem_2026_dec.pdf');
		await publishAll(db, ME, NOW);
		const api = localApi(db, memoryStore());
		const download = async (item: PublishItem) => (item.source_ref === bad ? new TextEncoder().encode('nope') : makePdf('ok'));
		const died = run({ download, api: { ...api, finishBatch: () => Promise.reject(new Error('killed')) } });
		await expect(died).rejects.toThrow('killed');
		const head = await git(remote, 'rev-parse', 'main');

		expect(await run({ download })).toBe('An earlier run had already published 1 paper.');
		expect(await git(remote, 'rev-parse', 'main')).toBe(head);
		expect(statuses().map((s) => (s as { status: string }).status)).toEqual(['done', 'failed']);
		expect(db.raw.query('SELECT status, commit_sha FROM batches').get()).toEqual({ status: 'done', commit_sha: head });
	});

	test('makes no commit when every paper fails', async () => {
		await decided('add', 'bca/sem 1/maths/end/tbc104_endsem_2026_dec.pdf');
		await publishAll(db, ME, NOW);
		const download = () => Promise.reject(new HttpError(404, 'gone'));
		expect(await run({ download })).toBe('Published 0 papers, 1 failed.');
		expect(await git(remote, 'rev-list', '--count', 'main')).toBe('1');
	});

	test('keeps the batch when the file store is down', async () => {
		await decided('add', 'bca/sem 1/maths/end/tbc104_endsem_2026_dec.pdf');
		await publishAll(db, ME, NOW);
		await expect(run({ download: () => Promise.reject(new HttpError(500, 'down')) })).rejects.toThrow('down');
		expect(await run()).toBe('Published 1 paper.');
	});

	test('a dry run changes nothing', async () => {
		await decided('add', 'bca/sem 1/maths/end/tbc104_endsem_2026_dec.pdf');
		await publishAll(db, ME, NOW);
		expect(await run({ dryRun: true })).toBe('Dry run: 1 paper would be published, 0 would fail.');
		expect(await git(remote, 'rev-list', '--count', 'main')).toBe('1');
		expect(await run()).toBe('Published 1 paper.');
	});

	test('never downloads file contents from the archive', async () => {
		await decided('use_details', OLD.replace('2024', '2024_dec_12'), { archive: OLD });
		await publishAll(db, ME, NOW);
		const blob = await blobOf(OLD);
		await run();
		const missing = await git(join(dir.path, 'job-0.git'), 'rev-list', '--objects', '--missing=print', 'main');
		expect(missing).toContain(`?${blob}`);
	});
});

const item = (changes: Partial<PublishItem>): PublishItem => ({
	id: 'd1',
	action: 'add',
	archive_path: null,
	archive_sha: null,
	target_path: 'bca/sem 1/end/tbc101_endsem_2026.pdf',
	source: 'upload',
	source_ref: null,
	file_key: 'pdf/x',
	contributor: null,
	pages: null,
	...changes
});

describe('applyItem', () => {
	const files = () =>
		new Map([
			['bca/sem 1/end/tbc101_endsem_2025.pdf', { mode: '100644', sha: 'aaa' }],
			['bca/notes', { mode: '100644', sha: 'bbb' }]
		]);

	test.each([
		['../x/tbc101_endsem_2026.pdf', "can't be used"],
		['.github/workflows/tbc101_endsem_2026.pdf', "can't be used"],
		['bca/.git/tbc101_endsem_2026.pdf', "can't be used"],
		['bca/sem 1/end/evil.pdf', "can't be used"],
		['bca/sem 1/end/tbc101_endsem_2026.yml', "can't be used"],
		['tbc101_endsem_2026.pdf', "can't be used"],
		['bca/sem 1/end/tbc101_endsem_2025.pdf', 'already has a paper'],
		['bca/notes/tbc101_endsem_2026.pdf', 'is a file'],
		['BCA/sem 1/end/tbc101_endsem_2026.pdf', 'writes this folder as bca'],
		['bca/Sem 1/end/tbc101_endsem_2026.pdf', 'writes this folder as bca/sem 1']
	])('refuses %s', (target_path, problem) => {
		const before = files();
		expect(applyItem(before, item({ target_path }), 'new')).toContain(problem);
		expect(before).toEqual(files());
	});

	test('two papers in one batch cannot take the same name', () => {
		const map = files();
		expect(applyItem(map, item({}), 'one')).toBeNull();
		expect(applyItem(map, item({}), 'two')).toContain('already has a paper');
	});
});

describe('commit message', () => {
	test.each([
		['A\nPyqs-Decision: other', 'A Pyqs-Decision other'],
		['@everyone #12 <script>', 'everyone 12 script'],
		['श्रेया O’Neil', 'श्रेया O Neil'],
		['Closes #1', 'Closes 1'],
		['Me [skip ci]', 'Me skip ci'],
		['   ', null]
	])('cleans the name %p', (name, clean) => {
		expect(cleanName(JSON.stringify({ name }))).toBe(clean);
	});

	test('credits each person once', () => {
		const by = (id: string, name: string) => item({ id, contributor: JSON.stringify({ name }) });
		const text = commitMessage('b1', [by('1', 'Zed'), by('2', 'Amy'), by('3', 'Zed')]);
		expect(text).toContain('Thanks to Amy, Zed.');
		expect(text).toEndWith('Pyqs-Batch: b1\nPyqs-Decision: 1\nPyqs-Decision: 2\nPyqs-Decision: 3\n');
	});
});
