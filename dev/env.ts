import { join } from 'node:path';

/** Everything the local setup shares. Nothing here is secret: it only works on this machine. */
export const ROOT = join(import.meta.dir, '..');
export const LOCAL = join(ROOT, '.local');
export const PAPERS = join(LOCAL, 'papers.git');
export const STATE = join(LOCAL, 'state');

export const PORTS = { upload: 5173, review: 5174, services: 5175 };
export const URLS = {
	upload: `http://localhost:${PORTS.upload}`,
	review: `http://localhost:${PORTS.review}`,
	services: `http://localhost:${PORTS.services}`
};

const storage = {
	STORAGE_URL: `${URLS.services}/inbox`,
	STORAGE_ACCESS_KEY_ID: 'local',
	STORAGE_SECRET_ACCESS_KEY: 'local-secret'
};

export const appEnv = {
	upload: {
		...storage,
		NETWORK_SECRET: 'local-network-secret',
		// Cloudflare's published test keys, which always pass.
		TURNSTILE_SITE_KEY: '1x00000000000000000000AA',
		TURNSTILE_SECRET: '1x0000000000000000000000000000000AA'
	},
	review: {
		...storage,
		JOB_SECRET: 'local-job-secret',
		// Made up. It only lets the e2e test check where signing in sends the browser.
		GITHUB_CLIENT_ID: 'local-client-id',
		// The real key stays in this process. `dev/services.ts` adds it to requests.
		DRIVE_API_KEY: process.env.DRIVE_API_KEY ? 'local' : '',
		DRIVE_URL: `${URLS.services}/drive`,
		ARCHIVE_URL: `${URLS.services}/papers`,
		DEV_JOBS_URL: URLS.services
	}
};

export const jobEnv = {
	REVIEW_URL: URLS.review,
	JOB_SECRET: appEnv.review.JOB_SECRET,
	PAPERS_REMOTE: Bun.pathToFileURL(PAPERS).href
};
