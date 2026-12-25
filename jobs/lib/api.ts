import type { ArchiveFileRow, TreeSummary } from '@pyqs/core/db/archive';
import type { BatchResult, PublishItem } from '@pyqs/core/db/decisions';
import type { ClosablePullRequest, Job } from '@pyqs/core/db/jobs';
import type { ImportRow } from '@pyqs/core/db/submissions';
import type { SignedUpload } from '@pyqs/core/storage';
import { setting } from './config';
import { fetchRetrying } from './fetch';

/** The review app's job endpoints. Every one of them is safe to call twice. */
export function createApi(url = setting('REVIEW_URL'), secret = setting('JOB_SECRET')) {
	async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
		const response = await fetchRetrying(`The review app (${method} ${path})`, `${url}/api/jobs/${path}`, {
			method,
			headers: { authorization: `Bearer ${secret}`, 'content-type': 'application/json' },
			body: body === undefined ? undefined : JSON.stringify(body)
		});
		const text = await response.text();
		return (text ? JSON.parse(text) : undefined) as T;
	}

	return {
		startBatch: () => call<{ batch: { id: string; items: PublishItem[] } | null }>('POST', 'batch').then((r) => r.batch),
		finishBatch: (id: string, result: BatchResult) => call<void>('PUT', 'batch', { id, ...result }),
		fileUrl: (key: string) => call<{ url: string }>('GET', `files/${key}`).then((r) => r.url),
		listArchive: () => call<{ path: string; blob_sha: string }[]>('GET', 'archive'),
		changeArchive: (changes: { remove: string[]; save: ArchiveFileRow[] }) => call<void>('POST', 'archive', changes),
		saveTree: (tree: TreeSummary) => call<void>('PUT', 'archive', tree),
		importSubmissions: (source: 'drive' | 'github_pr', rows: ImportRow[]) =>
			call<{ added: number; waiting: { id: string; source_ref: string }[] }>('POST', 'submissions', { source, rows }),
		signImport: (id: string) => call<SignedUpload>('POST', `submissions/${id}/file`),
		completeImport: (id: string) => call<void>('PUT', `submissions/${id}/file`),
		cleanup: () => call<{ files: number; more: boolean }>('POST', 'cleanup'),
		closablePullRequests: () => call<ClosablePullRequest[]>('GET', 'pull-requests'),
		pullRequestClosed: (id: string) => call<void>('POST', 'pull-requests', { id }),
		recordRun: (job: Job, ok: boolean, summary: string) => call<void>('POST', 'runs', { job, ok, summary })
	};
}

export type Api = ReturnType<typeof createApi>;
