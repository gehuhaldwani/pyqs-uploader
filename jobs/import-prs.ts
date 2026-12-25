import type { Contributor, ImportRow } from '@pyqs/core/db/submissions';
import { parseLoosely } from '@pyqs/core/matching/keys';
import { EMPTY_DETAILS, splitPath } from '@pyqs/core/naming/details';
import type { Api } from './lib/api';
import { papersRepo, UPLOAD_BOTS } from './lib/config';
import { mapLimit } from './lib/fetch';
import { createGitHub, type GitHubClient } from './lib/github';
import { count, runJob } from './lib/run';

export interface PullRequest {
	number: number;
	body: string | null;
	created_at: string;
	user: { login: string };
	head: { ref: string; repo: { full_name: string } | null };
}

/** Only pull requests the old uploader opened. Ones from people are left alone. */
export function isBotPullRequest(pr: PullRequest, repo: string): boolean {
	return Boolean(UPLOAD_BOTS[pr.user.login]?.test(pr.head.ref)) && pr.head.repo?.full_name === repo;
}

const field = (body: string, name: string) => new RegExp(`^- ${name}: \`(.+)\`\\s*$`, 'm').exec(body)?.[1].trim() ?? '';

export function readContributor(body: string): Contributor | null {
	const [name, course, batch] = ['Name', 'Course', 'Batch'].map((f) => field(body, f));
	if (!name && !course && !batch) return null;
	return { name: name.slice(0, 80), course: course.slice(0, 40), batch: /^\d{4}$/.test(batch) ? Number(batch) : null };
}

export function toRow(pr: PullRequest, path: string, size: number): ImportRow {
	const { folder, name } = splitPath(path);
	const body = pr.body ?? '';
	return {
		source_ref: String(pr.number),
		source_path: null,
		folder: folder || null,
		details: parseLoosely(name) ?? { ...EMPTY_DETAILS, notes: [`The pull request names it ${name}.`.slice(0, 200)] },
		original_name: (field(body, 'Original file name') || field(body, 'Original') || name).slice(0, 300),
		size,
		contributor: readContributor(body),
		created_at: Math.floor(Date.parse(pr.created_at) / 1000)
	};
}

/** Copies open pull requests into the inbox. It only reads from GitHub. */
export async function importPullRequests(
	api: Pick<Api, 'importSubmissions' | 'signImport' | 'completeImport'>,
	github: Pick<GitHubClient, 'get' | 'bytes'>
): Promise<string> {
	const repo = papersRepo();
	const open: PullRequest[] = [];
	for (let page = 1; ; page++) {
		const list = await github.get<PullRequest[]>(`/repos/${repo}/pulls?state=open&sort=created&direction=asc&per_page=100&page=${page}`);
		open.push(...list);
		if (list.length < 100) break;
	}
	const ours = open.filter((pr) => isBotPullRequest(pr, repo));

	const results = await mapLimit(ours, 4, async (pr) => {
		const files = await github.get<{ filename: string; sha: string; status: string }[]>(`/repos/${repo}/pulls/${pr.number}/files`);
		const [file] = files;
		if (files.length !== 1 || !/\.pdf$/i.test(file.filename) || file.status === 'removed') return 'skipped';
		const bytes = await github.bytes(`/repos/${repo}/git/blobs/${file.sha}`);
		const { added, waiting } = await api.importSubmissions('github_pr', [toRow(pr, file.filename, bytes.length)]);
		if (!waiting.length) return 'known';
		const [{ id }] = waiting;
		const upload = await api.signImport(id);
		const sent = await fetch(upload.url, { method: 'PUT', headers: upload.headers, body: bytes as BodyInit });
		// 412 means an earlier run already sent the file.
		if (!sent.ok && sent.status !== 412) throw new Error(`The file store answered ${sent.status} for pull request ${pr.number}.`);
		await api.completeImport(id);
		return added ? 'added' : 'finished';
	});
	const total = (state: string) => results.filter((r) => r === state).length;
	const skipped = total('skipped') + open.length - ours.length;
	return `Added ${count(total('added') + total('finished'), 'pull request')}, ${total('known')} already here, ${skipped} left alone.`;
}

if (import.meta.main) await runJob('import-prs', (api) => importPullRequests(api, createGitHub()));
