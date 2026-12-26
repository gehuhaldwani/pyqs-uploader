import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { getTreeJson } from '@pyqs/core/db/archive';
import { decide } from '@pyqs/core/db/decisions';
import { listQueue } from '@pyqs/core/db/submissions';
import type { PaperDetails } from '@pyqs/core/naming/details';
import { cleanUp } from '../cleanup';
import { closePullRequests } from '../close-prs';
import { importPullRequests, isBotPullRequest, type PullRequest, readContributor } from '../import-prs';
import type { DriveFile } from '../lib/drive';
import { chunk, fetchRetrying, HttpError, mapLimit } from '../lib/fetch';
import { pdfProblem } from '../lib/pdf';
import { isRecentFolder, scanDrive } from '../scan-drive';
import { type GitTree, syncArchive } from '../sync-archive';
import { createDb, localApi, ME, makePdf, memoryStore, NOW, type TestDb } from './helpers';

let db: TestDb;
let store: ReturnType<typeof memoryStore>;
let api: ReturnType<typeof localApi>;
beforeEach(() => {
	db = createDb();
	store = memoryStore();
	api = localApi(db, store);
});

const tree = (...paths: string[]): GitTree => ({
	sha: 'tree',
	truncated: false,
	tree: paths.map((path) => (/\.\w+$/.test(path) ? { path, type: 'blob', sha: `sha-${path}`, size: 5 } : { path, type: 'tree', sha: 'x' }))
});
const syncWith = (value: GitTree) => syncArchive(api, { get: async <T>() => value as T });

describe('sync-archive', () => {
	test('follows additions and removals, and leaves hidden files out', async () => {
		const first = tree('bca', 'bca/end', 'bca/end/tbc101_endsem_2024.pdf', 'bca/index.md', '.github', '.github/x.pdf', 'bca/end/b.PDF');
		expect(await syncWith(first)).toBe('2 papers in the archive. 2 new or changed, 0 removed.');
		expect(JSON.parse((await getTreeJson(db)) ?? '')).toEqual({
			sha: 'tree',
			folders: ['bca', 'bca/end'],
			files: { 'bca/end': ['b.PDF', 'tbc101_endsem_2024.pdf'] }
		});
		expect(await syncWith(first)).toBe('2 papers in the archive. 0 new or changed, 0 removed.');
		expect(await syncWith(tree('bca', 'bca/end', 'bca/end/tbc102_endsem_2024.pdf'))).toBe('1 paper in the archive. 1 new or changed, 2 removed.');
		expect(db.raw.query('SELECT exam_key FROM archive_keys').all()).toEqual([{ exam_key: 'tbc102|endsem|2024' }]);
	});

	test('refuses an incomplete or empty list', async () => {
		await expect(syncWith({ ...tree('a.pdf'), truncated: true })).rejects.toThrow('cut the file list short');
		await expect(syncWith(tree('README.md'))).rejects.toThrow('no papers');
	});
});

const HALDWANI = '1hg13Fqkq6yIq-IwNRcW3EhYeRVyZnX-_';
const BHIMTAL = '1pRpVF6vs7-EFgUBcVXgcxmHswz1MeM7a';
const folder = (id: string, name: string): DriveFile => ({ id, name, mimeType: 'application/vnd.google-apps.folder', createdTime: '' });
const pdf = (id: string, name: string, size = '100'): DriveFile => ({
	id,
	name,
	size,
	mimeType: 'application/pdf',
	createdTime: '2026-05-01T00:00:00Z'
});

describe('scan-drive', () => {
	const opened: string[] = [];
	const drive: Record<string, DriveFile[]> = {
		[HALDWANI]: [folder('f26', '2026'), folder('f23', '2023'), folder('fx', 'Misc')],
		f26: [folder('mca', 'End Sem May-2026')],
		mca: [
			pdf('p1', 'TMC 101 Maths.pdf'),
			pdf('p2', 'scan.pdf', String(30 * 1024 * 1024)),
			{ ...pdf('p3', 'x.docx'), mimeType: 'application/msword' }
		],
		// A folder that links back to its parent must not loop.
		fx: [pdf('p4', 'TBC 101 End Dec 2022.pdf'), pdf('p5', 'TBC 101 Mid 2025.pdf'), pdf('p6', 'TBC 101 End May 2025.pdf'), folder('f26', '2026')],
		[BHIMTAL]: []
	};
	const list = async (id: string) => {
		opened.push(id);
		return drive[id];
	};

	test('adds recent papers once, and never brings back decided ones', async () => {
		await syncWith(tree('mca', 'mca/maths', 'mca/maths/end', 'mca/maths/end/tmc101_endsem_2024.pdf'));
		opened.length = 0;
		expect(await scanDrive(api, list)).toBe('Added 2 papers. Haldwani has 2, Bhimtal has 0 from December 2025 or later.');
		expect(opened).not.toContain('f23');
		expect(opened.filter((id) => id === 'f26')).toHaveLength(1);
		const { submissions } = await listQueue(db);
		const maths = submissions.find((s) => s.source_ref === 'p1');
		expect(maths?.folder).toBe('mca/maths/end');
		expect(maths?.source_path).toBe('Haldwani/2026/End Sem May-2026');
		expect(submissions.find((s) => s.source_ref === 'p2')?.details).toContain('Larger than 25 MB');

		await decide(db, ME, { submissionId: maths?.id ?? '', action: 'reject', reason: 'have_it' }, NOW);
		expect(await scanDrive(api, list)).toStartWith('Added 0 papers.');
		expect((await listQueue(db)).submissions).toHaveLength(1);
	});

	test.each([
		['2026/End Sem', true],
		['Back End Paper_2021- 2022', false],
		['2024-2025', true],
		['MBA', true],
		['2023/May 2026', true]
	])('opens %s: %p', (path, open) => {
		expect(isRecentFolder(path)).toBe(open);
	});
});

const REPO = 'gehuhaldwani/pyqs';
const BODY = '- Original file name: `Nov 26.pdf`\n\n### Contributor\n\n- Name: `SM`\n- Course: —\n- Batch: `2024`\n';
const pr = (number: number, changes: Partial<PullRequest> = {}): PullRequest & { state: string } => ({
	number,
	body: BODY,
	created_at: '2026-12-18T06:40:51Z',
	user: { login: 'gehu-pyqs-bot[bot]' },
	head: { ref: `pyq-upload/${number}`, repo: { full_name: REPO } },
	state: 'open',
	...changes
});

describe('pull requests', () => {
	const pulls = [pr(1), pr(2, { user: { login: 'someone' } }), pr(3)];
	const calls: string[] = [];
	const github = {
		get: async <T>(path: string) => {
			if (path.includes('/files'))
				return [{ filename: `bca/end/tbc10${/pulls\/(\d)/.exec(path)?.[1]}_endsem_2026.pdf`, sha: 'b', status: 'added' }] as T;
			const one = /pulls\/(\d+)$/.exec(path);
			return (one ? pulls.find((p) => p.number === Number(one[1])) : pulls) as T;
		},
		bytes: async () => makePdf('pr'),
		send: async (method: string, path: string) => void calls.push(`${method} ${path.replace(`/repos/${REPO}`, '')}`)
	};
	let upload: ReturnType<typeof spyOn>;
	beforeEach(() => {
		calls.length = 0;
		upload = spyOn(globalThis, 'fetch').mockImplementation((async (url: string, init: RequestInit) => {
			store.files.set(String(url).replace('memory:', ''), init.body as Uint8Array);
			return new Response();
		}) as unknown as typeof fetch);
	});
	afterEach(() => upload.mockRestore());

	test('imports the bot’s, once, and only reads from GitHub', async () => {
		expect(await importPullRequests(api, github)).toBe('Added 2 pull requests, 0 already here, 1 left alone.');
		expect(await importPullRequests(api, github)).toBe('Added 0 pull requests, 2 already here, 1 left alone.');
		expect(calls).toEqual([]);
		const [first] = (await listQueue(db)).submissions;
		expect(first).toMatchObject({ folder: 'bca/end', original_name: 'Nov 26.pdf' });
		expect(JSON.parse(first.contributor ?? '')).toEqual({ name: 'SM', course: '', batch: 2024 });
	});

	test('closes a pull request after its paper is turned down, then forgets it', async () => {
		await importPullRequests(api, github);
		const paper = (await listQueue(db)).submissions.find((s) => s.source_ref === '1');
		expect(await closePullRequests(api, github)).toBe(0);
		await decide(db, ME, { submissionId: paper?.id ?? '', action: 'reject', reason: 'unreadable' }, NOW);
		expect(await closePullRequests(api, github)).toBe(1);
		expect(calls).toEqual(['POST /issues/1/comments', 'PATCH /pulls/1', 'DELETE /git/refs/heads/pyq-upload/1']);
		expect(await closePullRequests(api, github)).toBe(0);
	});

	test('leaves people’s pull requests and forks alone', () => {
		expect(isBotPullRequest(pr(1), REPO)).toBe(true);
		const older = { user: { login: 'gehu-pages-cms[bot]' }, head: { ref: 'upload-1779025445261', repo: { full_name: REPO } } };
		expect(isBotPullRequest(pr(1, older), REPO)).toBe(true);
		expect(isBotPullRequest(pr(1, { ...older, head: { ...older.head, ref: 'content' } }), REPO)).toBe(false);
		expect(isBotPullRequest(pr(1, { head: { ref: 'main', repo: { full_name: REPO } } }), REPO)).toBe(false);
		expect(isBotPullRequest(pr(1, { head: { ref: 'pyq-upload/1', repo: { full_name: 'x/pyqs' } } }), REPO)).toBe(false);
		expect(isBotPullRequest(pr(1, { head: { ref: 'pyq-upload/1', repo: null } }), REPO)).toBe(false);
	});

	test('reads no contributor as null', () => {
		expect(readContributor('### Contributor\n\n_Not credited._')).toBeNull();
	});
});

describe('cleanup', () => {
	test('deletes published and old rejected files, and keeps the rest', async () => {
		const add = (id: string, status: string, updated: number) => {
			store.files.set(`pdf/${id}`, makePdf(id));
			db.raw.run(
				`INSERT INTO submissions (id, source, status, details, original_name, file_key, created_at, updated_at)
				VALUES (?, 'upload', ?, '{}', 'x', ?, ?, ?)`,
				[id, status, `pdf/${id}`, updated, updated]
			);
		};
		const day = 86_400;
		add('published', 'published', NOW);
		add('rejected-old', 'rejected', NOW - 31 * day);
		add('rejected-new', 'rejected', NOW - day);
		add('abandoned', 'awaiting_file', NOW - 2 * 3600);
		add('uploading', 'awaiting_file', NOW - 60);
		add('pending', 'pending', NOW - 400 * day);
		for (let i = 0; i < 40; i++) add(`more-${i}`, 'published', NOW);
		expect(await cleanUp(api)).toBe('Deleted 43 files.');
		expect([...store.files.keys()].sort()).toEqual(['pdf/pending', 'pdf/rejected-new', 'pdf/uploading']);
	});
});

describe('helpers', () => {
	test('pdfProblem', async () => {
		expect(await pdfProblem(makePdf('ok'))).toBeNull();
		expect(await pdfProblem(new Uint8Array())).toContain('empty');
		expect(await pdfProblem(new TextEncoder().encode('<html>'))).toContain("isn't a PDF");
		expect(await pdfProblem(new TextEncoder().encode('%PDF-1.4 and then nothing'))).toContain('damaged');
	});

	test('mapLimit keeps order and its limit', async () => {
		let active = 0;
		let most = 0;
		const out = await mapLimit([5, 1, 3, 2], 2, async (n) => {
			most = Math.max(most, ++active);
			await Bun.sleep(n);
			active--;
			return n * 2;
		});
		expect(out).toEqual([10, 2, 6, 4]);
		expect(most).toBe(2);
		expect(chunk([1, 2, 3], 2)).toEqual([[1, 2], [3]]);
	});

	test('fetchRetrying repeats server errors, but not refusals', async () => {
		let hits = 0;
		using server = Bun.serve({
			port: 0,
			fetch: (request) => {
				hits++;
				if (request.url.endsWith('/no')) return Response.json({ message: 'nope' }, { status: 403 });
				return hits < 2 ? new Response('', { status: 500 }) : new Response('fine');
			}
		});
		expect(await (await fetchRetrying('Test', `${server.url}ok`)).text()).toBe('fine');
		hits = 0;
		await expect(fetchRetrying('Test', `${server.url}no`)).rejects.toThrow('Test answered 403: nope');
		expect(hits).toBe(1);
	});
});

test('details survive the trip through the import', async () => {
	const details: PaperDetails = { subjects: [], type: null, no: null, back: false, year: null, month: null, date: null, set: '' };
	const row = { source_ref: 'r', source_path: null, folder: null, details, original_name: 'x', size: null, contributor: null, created_at: 1 };
	await api.importSubmissions('drive', [row]);
	expect(JSON.parse((await listQueue(db)).submissions[0].details)).toEqual(details);
});

test('a failed branch delete retries without a comment and other PRs still close', async () => {
	const done: string[] = [];
	const papers = ['1', '3'].map((id) => ({ id, number: id, action: 'reject', reason: 'other', target_path: null }));
	const api = {
		closablePullRequests: async () => papers.filter((p) => !done.includes(p.id)),
		pullRequestClosed: async (id: string) => {
			done.push(id);
		}
	};
	const closed = new Set<number>();
	const calls: string[] = [];
	const github = {
		get: async <T>(path: string) => {
			const n = Number(path.split('/').pop());
			return { ...pr(n), state: closed.has(n) ? 'closed' : 'open' } as T;
		},
		send: async (method: string, path: string) => {
			calls.push(method);
			if (method === 'PATCH') closed.add(Number(path.split('/').pop()));
			if (method === 'DELETE' && path.endsWith('/1')) throw new HttpError(done.length ? 404 : 500, 'missing');
		}
	};
	await expect(closePullRequests(api, github)).rejects.toThrow('1');
	expect(done).toEqual(['3']);
	await closePullRequests(api, github);
	expect(done).toEqual(['3', '1']);
	expect(calls).toEqual(['POST', 'PATCH', 'DELETE', 'POST', 'PATCH', 'DELETE', 'DELETE']);
});
test('publish and scheduled sync use the same serialized archive workflow', async () => {
	const workflow = (name: string) => Bun.file(new URL(`../../.github/workflows/${name}.yml`, import.meta.url)).text();
	const publish = await workflow('publish');
	expect(publish).toContain('uses: ./.github/workflows/sync-archive.yml');
	expect(publish).not.toContain('bun jobs/sync-archive.ts');
	expect(publish).toContain('group: publish');
	const sync = await workflow('sync-archive');
	expect(sync).toContain('workflow_call:');
	expect(sync).toContain('group: sync-archive');
});
