import { defineEnvVars } from '@sveltejs/kit/env';

const optional = (value: string | undefined) => value || undefined;

export const variables = defineEnvVars({
	STORAGE_URL: { schema: optional, description: 'Address of the private bucket, such as https://pyqs-inbox.t3.storage.dev' },
	STORAGE_ACCESS_KEY_ID: { schema: optional, description: 'Access key for that bucket' },
	STORAGE_SECRET_ACCESS_KEY: { schema: optional, description: 'Secret for that access key' },
	JOB_SECRET: { schema: optional, description: 'Shared with GitHub Actions for /api/jobs' },
	GITHUB_CLIENT_ID: { schema: optional, description: 'Client id of the PYQ Review GitHub App' },
	GITHUB_CLIENT_SECRET: { schema: optional, description: 'Client secret of that app' },
	GITHUB_APP_ID: { schema: optional, description: 'App id, used to start workflows' },
	GITHUB_PRIVATE_KEY: { schema: optional, description: 'Private key of that app (PEM, `\\n` escapes allowed)' },
	JOBS_REPO: { schema: optional, description: 'Repo with the workflows, such as gehuhaldwani/pyqs-apps' },
	ARCHIVE_URL: {
		schema: (value: string | undefined) => value || 'https://raw.githubusercontent.com/gehuhaldwani/pyqs/main',
		description: 'Where published PDFs are read from'
	},
	DRIVE_API_KEY: { schema: optional, description: "Google Drive API key, for showing library papers. Without it they open in Google's viewer" },
	DRIVE_URL: {
		schema: (value: string | undefined) => value || 'https://www.googleapis.com/drive/v3/files',
		description: 'Where library papers are read from'
	},
	DEV_JOBS_URL: { schema: optional, description: 'Local development only: runs jobs on this machine' }
});
