import { encodeRepoPath } from '#lib/pyq/path.js';
import { createAppJwt, importRsaPrivateKey } from './jwt';

const API = 'https://api.github.com';

export interface GitHubConfig {
	appId: string;
	privateKey: string;
	owner: string;
	repo: string;
	branch: string;
	/** Injected in tests. */
	fetch?: typeof fetch;
	/** Injected in tests. */
	now?: () => number;
}

export class GitHubError extends Error {
	constructor(
		message: string,
		readonly status: number,
		readonly step: string
	) {
		super(message);
		this.name = 'GitHubError';
	}
}

/** A file in the repo: folder → file name → blob sha. */
export interface RepoTree {
	sha: string;
	folders: Set<string>;
	files: Map<string, Map<string, string>>;
	truncated: boolean;
}

export interface UploadRequest {
	folder: string;
	filename: string;
	content: Uint8Array;
	/** Blob sha of a file already at that path, to overwrite it (duplicate upload). */
	existingSha?: string;
	title: string;
	body: string;
	commitMessage: string;
}

/** base64 without Node's Buffer; chunked so 25 MB doesn't blow the argument limit. */
export function toBase64(bytes: Uint8Array): string {
	const native = (bytes as Uint8Array & { toBase64?: () => string }).toBase64;
	if (typeof native === 'function') return native.call(bytes);
	let binary = '';
	const chunk = 0x8000;
	for (let i = 0; i < bytes.length; i += chunk) {
		binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
	}
	return btoa(binary);
}

export function uploadBranchName(now: number, random: string = crypto.randomUUID()): string {
	const d = new Date(now).toISOString().slice(0, 10).replace(/-/g, '');
	return `pyq-upload/${d}-${random.slice(0, 8)}`;
}

export function createGitHub(config: GitHubConfig) {
	const doFetch = config.fetch ?? fetch;
	const now = config.now ?? Date.now;
	const repoUrl = `${API}/repos/${config.owner}/${config.repo}`;

	let keyPromise: Promise<CryptoKey> | undefined;
	let token: { value: string; expiresAt: number } | undefined;

	async function call<T>(
		step: string,
		url: string,
		init: RequestInit & { auth: string; okStatuses?: number[] }
	): Promise<T> {
		const { auth, okStatuses, ...rest } = init;
		const response = await doFetch(url, {
			...rest,
			headers: {
				Accept: 'application/vnd.github+json',
				Authorization: `Bearer ${auth}`,
				'User-Agent': 'pyqs-uploader',
				'X-GitHub-Api-Version': '2022-11-28',
				...(rest.body ? { 'Content-Type': 'application/json' } : {})
			}
		});
		if (!response.ok && !okStatuses?.includes(response.status)) {
			let detail = '';
			try {
				detail = ((await response.json()) as { message?: string }).message ?? '';
			} catch {
				/* not JSON */
			}
			throw new GitHubError(
				`GitHub ${step} failed (${response.status})${detail ? `: ${detail}` : ''}`,
				response.status,
				step
			);
		}
		return (response.status === 204 ? undefined : await response.json()) as T;
	}

	/** Installation token for the repo, cached until 5 minutes before it expires. */
	async function installationToken(): Promise<string> {
		if (token && token.expiresAt - 5 * 60_000 > now()) return token.value;

		keyPromise ??= importRsaPrivateKey(config.privateKey);
		const jwt = await createAppJwt(config.appId, await keyPromise, now());

		const installation = await call<{ id: number }>('installation lookup', `${repoUrl}/installation`, {
			auth: jwt
		});
		const result = await call<{ token: string; expires_at: string }>(
			'token exchange',
			`${API}/app/installations/${installation.id}/access_tokens`,
			{
				method: 'POST',
				auth: jwt,
				body: JSON.stringify({
					repositories: [config.repo],
					permissions: { contents: 'write', pull_requests: 'write' }
				})
			}
		);
		token = { value: result.token, expiresAt: Date.parse(result.expires_at) };
		return token.value;
	}

	async function getTree(): Promise<RepoTree> {
		const auth = await installationToken();
		const data = await call<{
			sha: string;
			truncated: boolean;
			tree: { path: string; type: 'blob' | 'tree' | 'commit'; sha: string }[];
		}>('tree read', `${repoUrl}/git/trees/${encodeURIComponent(config.branch)}?recursive=1`, { auth });

		const folders = new Set<string>();
		const files = new Map<string, Map<string, string>>();
		for (const entry of data.tree) {
			// Skip dot-folders (.github) and anything inside them.
			if (entry.path.split('/').some((s) => s.startsWith('.'))) continue;
			if (entry.type === 'tree') {
				folders.add(entry.path);
			} else if (entry.type === 'blob') {
				const slash = entry.path.lastIndexOf('/');
				const folder = slash === -1 ? '' : entry.path.slice(0, slash);
				const name = entry.path.slice(slash + 1);
				let names = files.get(folder);
				if (!names) files.set(folder, (names = new Map()));
				names.set(name, entry.sha);
			}
		}
		if (data.truncated) console.warn('[github] repo tree was truncated; some folders are missing');
		return { sha: data.sha, folders, files, truncated: data.truncated };
	}

	/** Branch → file → PR. Deletes the branch again if a later step fails. Returns the PR URL. */
	async function createUploadPR(upload: UploadRequest): Promise<{ url: string; branch: string }> {
		const auth = await installationToken();
		const ref = await call<{ object: { sha: string } }>(
			'base branch read',
			`${repoUrl}/git/ref/heads/${encodeURIComponent(config.branch)}`,
			{ auth }
		);

		const branch = uploadBranchName(now());
		await call('branch create', `${repoUrl}/git/refs`, {
			method: 'POST',
			auth,
			body: JSON.stringify({ ref: `refs/heads/${branch}`, sha: ref.object.sha })
		});

		try {
			await call('file upload', `${repoUrl}/contents/${encodeRepoPath(`${upload.folder}/${upload.filename}`)}`, {
				method: 'PUT',
				auth,
				body: JSON.stringify({
					message: upload.commitMessage,
					content: toBase64(upload.content),
					branch,
					...(upload.existingSha ? { sha: upload.existingSha } : {})
				})
			});

			const pr = await call<{ html_url: string }>('pull request create', `${repoUrl}/pulls`, {
				method: 'POST',
				auth,
				body: JSON.stringify({
					title: upload.title,
					head: branch,
					base: config.branch,
					body: upload.body
				})
			});
			return { url: pr.html_url, branch };
		} catch (error) {
			try {
				await call('branch cleanup', `${repoUrl}/git/refs/heads/${encodeRepoPath(branch)}`, {
					method: 'DELETE',
					auth,
					okStatuses: [404, 422]
				});
			} catch (cleanupError) {
				console.error('[github] could not delete branch', branch, cleanupError);
			}
			throw error;
		}
	}

	return { getTree, createUploadPR, installationToken };
}

export type GitHub = ReturnType<typeof createGitHub>;
