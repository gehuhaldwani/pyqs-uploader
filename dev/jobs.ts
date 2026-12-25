import { join } from 'node:path';
import type { Job } from '@pyqs/core/db/jobs';
import { jobEnv, ROOT, URLS } from './env';

/** What each GitHub Actions workflow runs. */
const STEPS: Record<Job, string[]> = {
	publish: ['publish', 'sync-archive', 'cleanup'],
	'sync-archive': ['sync-archive'],
	'scan-drive': ['scan-drive'],
	'import-prs': ['import-prs'],
	cleanup: ['cleanup']
};

export async function runLocalJob(job: Job, args: string[] = []): Promise<number> {
	for (const step of STEPS[job]) {
		const child = Bun.spawn([process.execPath, join(ROOT, 'jobs', `${step}.ts`), ...args], {
			cwd: ROOT,
			env: {
				...process.env,
				...jobEnv,
				// Only the import reads the real GitHub. The archive list comes from the local papers repo.
				...(step === 'import-prs' ? {} : { GITHUB_API_URL: `${URLS.services}/github`, GITHUB_TOKEN: '' })
			},
			stdout: 'inherit',
			stderr: 'inherit'
		});
		const code = await child.exited;
		if (code !== 0) return code;
	}
	return 0;
}
