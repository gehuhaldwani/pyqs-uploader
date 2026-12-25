import { setting } from './config';
import { fetchRetrying } from './fetch';

export interface GitHubClient {
	get<T>(path: string): Promise<T>;
	bytes(path: string): Promise<Uint8Array>;
	send(method: 'POST' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<void>;
}

export function createGitHub(base = setting('GITHUB_API_URL', 'https://api.github.com'), token = process.env.GITHUB_TOKEN): GitHubClient {
	const headers = (accept: string) => ({
		accept,
		'user-agent': 'pyqs-jobs',
		'x-github-api-version': '2022-11-28',
		...(token ? { authorization: `Bearer ${token}` } : {})
	});
	const request = (path: string, init: RequestInit, tries?: number) => fetchRetrying('GitHub', `${base}${path}`, init, tries);

	return {
		get: async <T>(path: string) => (await request(path, { headers: headers('application/vnd.github+json') })).json() as Promise<T>,
		bytes: async (path) => new Uint8Array(await (await request(path, { headers: headers('application/vnd.github.raw+json') })).arrayBuffer()),
		// Sent once, because a repeated comment would show up twice.
		send: async (method, path, body) => {
			await request(path, { method, headers: headers('application/vnd.github+json'), body: body ? JSON.stringify(body) : undefined }, 1);
		}
	};
}
