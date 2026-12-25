/** Settings come from the environment: secrets in GitHub Actions, or `dev/env.ts` on this machine. */
export function setting(name: string, fallback?: string): string {
	const value = process.env[name] || fallback;
	if (!value) throw new Error(`${name} isn't set.`);
	return value;
}

export const PAPERS_BRANCH = 'main';
export const papersRepo = () => setting('PAPERS_REPO', 'gehuhaldwani/pyqs');
export const BOT_LOGIN = 'gehu-pyqs-bot[bot]';

/** The bots that opened one pull request per paper, with the branches they used. */
export const UPLOAD_BOTS: Record<string, RegExp> = {
	[BOT_LOGIN]: /^pyq-upload\//,
	'gehu-pages-cms[bot]': /^upload-\d+$/
};
