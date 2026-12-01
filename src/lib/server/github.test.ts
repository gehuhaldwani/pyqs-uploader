import { generateKeyPairSync } from 'node:crypto';
import { describe, expect, test, vi } from 'vitest';
import { createGitHub, GitHubError, toBase64, uploadBranchName } from './github';
import { createTreeCache } from './tree';

const { privateKey } = generateKeyPairSync('rsa', {
	modulusLength: 2048,
	publicKeyEncoding: { type: 'spki', format: 'pem' },
	privateKeyEncoding: { type: 'pkcs1', format: 'pem' }
});

type Route = { method: string; url: RegExp; status?: number; body?: unknown };

/** A fetch mock that answers from a route table and records every call. */
function mockGitHub(routes: Route[]) {
	const calls: { method: string; url: string; body?: any; auth?: string }[] = [];
	const fetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
		const method = init?.method ?? 'GET';
		const href = String(url);
		const headers = init?.headers as Record<string, string>;
		calls.push({
			method,
			url: href,
			body: init?.body ? JSON.parse(String(init.body)) : undefined,
			auth: headers?.Authorization
		});
		const route = routes.find((r) => r.method === method && r.url.test(href));
		if (!route) return new Response(JSON.stringify({ message: 'Not Found' }), { status: 404 });
		const status = route.status ?? 200;
		return new Response(status === 204 ? null : JSON.stringify(route.body ?? {}), { status });
	});
	return { fetch: fetch as unknown as typeof globalThis.fetch, calls };
}

const auth: Route[] = [
	{ method: 'GET', url: /\/repos\/o\/r\/installation$/, body: { id: 77 } },
	{
		method: 'POST',
		url: /\/app\/installations\/77\/access_tokens$/,
		status: 201,
		body: { token: 'ghs_token', expires_at: '2030-01-01T00:00:00Z' }
	}
];

const config = (fetch: typeof globalThis.fetch) => ({
	appId: '1',
	privateKey,
	owner: 'o',
	repo: 'r',
	branch: 'main',
	fetch,
	now: () => Date.parse('2026-12-01T10:00:00Z')
});

const upload = {
	folder: 'btech/CSE/sem 4/os',
	filename: 'tcs401_midsem_2025.pdf',
	content: new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]),
	title: 'T',
	body: 'B',
	commitMessage: 'M'
};

describe('createGitHub', () => {
	test('auth: installation lookup → scoped token, then reuses the token', async () => {
		const { fetch, calls } = mockGitHub([
			...auth,
			{ method: 'GET', url: /git\/trees\/main\?recursive=1$/, body: { sha: 's', truncated: false, tree: [] } }
		]);
		const gh = createGitHub(config(fetch));
		await gh.getTree();
		await gh.getTree();

		expect(calls.filter((c) => c.url.endsWith('/installation'))).toHaveLength(1);
		expect(calls[0].auth).toMatch(/^Bearer ey/); // the app JWT
		expect(calls[1].body).toEqual({
			repositories: ['r'],
			permissions: { contents: 'write', pull_requests: 'write' }
		});
		expect(calls.at(-1)!.auth).toBe('Bearer ghs_token');
	});

	test('getTree groups files by folder and skips dot-folders', async () => {
		const { fetch } = mockGitHub([
			...auth,
			{
				method: 'GET',
				url: /git\/trees/,
				body: {
					sha: 'abc',
					truncated: false,
					tree: [
						{ path: '.github', type: 'tree', sha: '1' },
						{ path: '.github/workflows/x.yml', type: 'blob', sha: '2' },
						{ path: 'README.md', type: 'blob', sha: '3' },
						{ path: 'bca', type: 'tree', sha: '4' },
						{ path: 'bca/sem 5', type: 'tree', sha: '5' },
						{ path: 'bca/sem 5/tbc501_midsem_2025.pdf', type: 'blob', sha: '6' }
					]
				}
			}
		]);
		const tree = await createGitHub(config(fetch)).getTree();
		expect([...tree.folders]).toEqual(['bca', 'bca/sem 5']);
		expect(tree.files.get('bca/sem 5')?.get('tbc501_midsem_2025.pdf')).toBe('6');
		expect(tree.files.has('.github/workflows')).toBe(false);
	});

	test('createUploadPR: branch → PUT (segment-encoded path, base64) → PR', async () => {
		const { fetch, calls } = mockGitHub([
			...auth,
			{ method: 'GET', url: /git\/ref\/heads\/main$/, body: { object: { sha: 'base' } } },
			{ method: 'POST', url: /git\/refs$/, status: 201 },
			{ method: 'PUT', url: /\/contents\//, status: 201 },
			{ method: 'POST', url: /\/pulls$/, status: 201, body: { html_url: 'https://github.com/o/r/pull/9' } }
		]);
		const result = await createGitHub(config(fetch)).createUploadPR(upload);

		expect(result.url).toBe('https://github.com/o/r/pull/9');
		const [branchCall, putCall, prCall] = calls.slice(3);
		expect(branchCall.body).toEqual({ ref: `refs/heads/${result.branch}`, sha: 'base' });
		expect(result.branch).toMatch(/^pyq-upload\/20261201-[0-9a-f]{8}$/);
		expect(putCall.url).toBe(
			'https://api.github.com/repos/o/r/contents/btech/CSE/sem%204/os/tcs401_midsem_2025.pdf'
		);
		expect(putCall.body).toEqual({ message: 'M', content: 'JVBERi0=', branch: result.branch });
		expect(prCall.body).toEqual({ title: 'T', head: result.branch, base: 'main', body: 'B' });
	});

	test('createUploadPR passes the existing sha when replacing a file', async () => {
		const { fetch, calls } = mockGitHub([
			...auth,
			{ method: 'GET', url: /git\/ref\/heads\/main$/, body: { object: { sha: 'base' } } },
			{ method: 'POST', url: /git\/refs$/, status: 201 },
			{ method: 'PUT', url: /\/contents\//, status: 200 },
			{ method: 'POST', url: /\/pulls$/, status: 201, body: { html_url: 'u' } }
		]);
		await createGitHub(config(fetch)).createUploadPR({ ...upload, existingSha: 'old' });
		expect(calls.find((c) => c.method === 'PUT')!.body.sha).toBe('old');
	});

	test('a failed upload deletes the branch and never opens a PR', async () => {
		const { fetch, calls } = mockGitHub([
			...auth,
			{ method: 'GET', url: /git\/ref\/heads\/main$/, body: { object: { sha: 'base' } } },
			{ method: 'POST', url: /git\/refs$/, status: 201 },
			{ method: 'PUT', url: /\/contents\//, status: 422, body: { message: 'Invalid request' } },
			{ method: 'DELETE', url: /git\/refs\/heads\/pyq-upload\//, status: 204 }
		]);
		const error = await createGitHub(config(fetch))
			.createUploadPR(upload)
			.catch((e) => e);

		expect(error).toBeInstanceOf(GitHubError);
		expect(error.step).toBe('file upload');
		expect(error.message).toContain('Invalid request');
		expect(calls.some((c) => c.url.endsWith('/pulls'))).toBe(false);
		expect(calls.at(-1)!.method).toBe('DELETE');
		expect(calls.at(-1)!.url).toMatch(/git\/refs\/heads\/pyq-upload\/20261201-/);
	});

	test('a failed branch create stops before uploading', async () => {
		const { fetch, calls } = mockGitHub([
			...auth,
			{ method: 'GET', url: /git\/ref\/heads\/main$/, body: { object: { sha: 'base' } } },
			{ method: 'POST', url: /git\/refs$/, status: 403, body: { message: 'Resource not accessible' } }
		]);
		await expect(createGitHub(config(fetch)).createUploadPR(upload)).rejects.toThrow(/branch create failed \(403\)/);
		expect(calls.some((c) => c.method === 'PUT')).toBe(false);
	});
});

describe('helpers', () => {
	test('toBase64 handles large inputs', () => {
		const big = new Uint8Array(200_000).map((_, i) => i % 256);
		expect(atob(toBase64(big)).length).toBe(200_000);
		expect(toBase64(new Uint8Array([104, 105]))).toBe('aGk=');
	});

	test('uploadBranchName', () => {
		expect(uploadBranchName(Date.parse('2026-03-04T00:00:00Z'), 'abcdef12-3456')).toBe('pyq-upload/20260304-abcdef12');
	});
});

describe('createTreeCache', () => {
	test('caches for 10 minutes and shares in-flight requests', async () => {
		let t = 0;
		const getTree = vi.fn(async () => ({ sha: String(t), folders: new Set<string>(), files: new Map(), truncated: false }));
		const cache = createTreeCache(() => ({ getTree }) as any, () => t);

		await Promise.all([cache.get(), cache.get()]);
		expect(getTree).toHaveBeenCalledTimes(1);
		t = 9 * 60_000;
		await cache.get();
		expect(getTree).toHaveBeenCalledTimes(1);
		t = 11 * 60_000;
		await cache.get();
		expect(getTree).toHaveBeenCalledTimes(2);
		await cache.get({ fresh: true });
		expect(getTree).toHaveBeenCalledTimes(3);
	});
});
