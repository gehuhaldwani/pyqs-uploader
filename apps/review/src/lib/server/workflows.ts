import type { Job } from '@pyqs/core/db/jobs';
import { RequestError } from '@pyqs/core/db/types';
import { createAppJwt, importRsaPrivateKey } from '@pyqs/core/github/jwt';
import { dev } from '$app/env';
import { DEV_JOBS_URL, GITHUB_APP_ID, GITHUB_PRIVATE_KEY, JOBS_REPO } from '$app/env/private';

let token: { value: string; expiresAt: number } | undefined;

async function github<T>(path: string, auth: string, body?: unknown): Promise<T> {
	const response = await fetch(`https://api.github.com${path}`, {
		method: body ? 'POST' : 'GET',
		headers: {
			accept: 'application/vnd.github+json',
			authorization: `Bearer ${auth}`,
			'user-agent': 'pyqs-review',
			'x-github-api-version': '2022-11-28'
		},
		body: body ? JSON.stringify(body) : undefined
	});
	if (!response.ok) {
		console.error('GitHub answered', response.status, path, await response.text());
		throw new RequestError(503, "GitHub didn't start the job. Try again in a minute.");
	}
	return (response.status === 204 ? undefined : await response.json()) as T;
}

/** A token that can only start workflows in the jobs repo. */
async function installationToken(repo: string, appId: string, privateKey: string): Promise<string> {
	if (token && token.expiresAt - 5 * 60_000 > Date.now()) return token.value;
	const jwt = await createAppJwt(appId, await importRsaPrivateKey(privateKey));
	const { id } = await github<{ id: number }>(`/repos/${repo}/installation`, jwt);
	const created = await github<{ token: string; expires_at: string }>(`/app/installations/${id}/access_tokens`, jwt, {
		repositories: [repo.split('/')[1]],
		permissions: { actions: 'write' }
	});
	token = { value: created.token, expiresAt: Date.parse(created.expires_at) };
	return token.value;
}

/** Starts a job in GitHub Actions, or on this machine during development. */
export async function startJob(job: Job): Promise<void> {
	if (dev && DEV_JOBS_URL) {
		const response = await fetch(`${DEV_JOBS_URL}/run/${job}`, { method: 'POST' });
		if (!response.ok) throw new RequestError(503, "The local job runner didn't start the job.");
		return;
	}
	if (!JOBS_REPO || !GITHUB_APP_ID || !GITHUB_PRIVATE_KEY) {
		throw new RequestError(503, "Starting jobs isn't set up on this server.");
	}
	const auth = await installationToken(JOBS_REPO, GITHUB_APP_ID, GITHUB_PRIVATE_KEY);
	await github(`/repos/${JOBS_REPO}/actions/workflows/${job}.yml/dispatches`, auth, { ref: 'main' });
}
