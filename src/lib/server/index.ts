import { APP_ID, BASE_BRANCH, PRIVATE_KEY, REPO_NAME, REPO_OWNER } from '$app/env/private';
import { createGitHub, type GitHub } from './github';
import { createTreeCache } from './tree';

export class NotConfiguredError extends Error {
	constructor() {
		super('Uploads are not configured on this server (APP_ID / PRIVATE_KEY missing).');
		this.name = 'NotConfiguredError';
	}
}

let github: GitHub | undefined;

/** Whether the GitHub App secrets are set, i.e. uploads can work at all. */
export function uploadsConfigured(): boolean {
	return Boolean(APP_ID && PRIVATE_KEY);
}

/** The app-wide GitHub client. Throws NotConfiguredError when the App secrets aren't set. */
export function getGitHub(): GitHub {
	if (!APP_ID || !PRIVATE_KEY) throw new NotConfiguredError();
	github ??= createGitHub({
		appId: APP_ID,
		privateKey: PRIVATE_KEY,
		owner: REPO_OWNER,
		repo: REPO_NAME,
		branch: BASE_BRANCH
	});
	return github;
}

export const repoTree = createTreeCache(getGitHub);

export const repoInfo = { owner: REPO_OWNER, repo: REPO_NAME, branch: BASE_BRANCH };
