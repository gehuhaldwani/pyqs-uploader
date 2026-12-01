import { defineEnvVars } from '@sveltejs/kit/env';

const optional = (value: string | undefined) => value || undefined;

export const variables = defineEnvVars({
	REPO_OWNER: { description: 'Owner of the PYQ repo, e.g. gehuhaldwani' },
	REPO_NAME: { description: 'PYQ repo name: `pyqs` in production, `dummy` for testing' },
	BASE_BRANCH: { description: 'Branch PRs target and the folder tree is read from' },
	// Secrets. Optional so the app still starts (and the UI can be worked on) without them;
	// the server reports "uploads aren't configured" when they're missing.
	APP_ID: { schema: optional, description: 'GitHub App ID' },
	PRIVATE_KEY: {
		schema: optional,
		description: 'GitHub App private key PEM (PKCS#1 as downloaded from GitHub, or PKCS#8). `\n` escapes are allowed.'
	}
});
