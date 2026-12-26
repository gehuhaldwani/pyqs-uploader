import type { ClosablePullRequest } from '@pyqs/core/db/jobs';
import { REJECT_REASONS, type RejectReason } from '@pyqs/core/db/types';
import { isBotPullRequest, type PullRequest } from './import-prs';
import { type Api, createApi } from './lib/api';
import { papersRepo } from './lib/config';
import { HttpError } from './lib/fetch';
import { createGitHub, type GitHubClient } from './lib/github';

export function closingComment(paper: ClosablePullRequest): string {
	if (paper.action === 'add' || paper.action === 'replace') return `This paper is now in the archive as \`${paper.target_path}\`. Thank you!`;
	if (paper.action === 'use_details')
		return `The archive already had this paper. Your details were used to name it \`${paper.target_path}\`. Thank you!`;
	const reason = REJECT_REASONS[paper.reason as RejectReason] ?? 'Other';
	return `This paper wasn't added. Reason: ${reason}. Thank you for sending it!`;
}

/** Closes the old pull request of every paper that has been published or turned down. */
export async function closePullRequests(
	api: Pick<Api, 'closablePullRequests' | 'pullRequestClosed'>,
	github: Pick<GitHubClient, 'get' | 'send'>
): Promise<number> {
	const repo = papersRepo();
	const papers = await api.closablePullRequests();
	const failed: string[] = [];
	for (const paper of papers) {
		try {
			const pr = await github.get<PullRequest & { state: string }>(`/repos/${repo}/pulls/${Number(paper.number)}`);

			if (!isBotPullRequest(pr, repo)) throw new Error(`Pull request ${paper.number} isn't from the uploader.`);
			if (pr.state === 'open') {
				await github.send('POST', `/repos/${repo}/issues/${pr.number}/comments`, { body: closingComment(paper) });
				await github.send('PATCH', `/repos/${repo}/pulls/${pr.number}`, { state: 'closed' });
			}
			try {
				await github.send('DELETE', `/repos/${repo}/git/refs/heads/${pr.head.ref}`);
			} catch (error) {
				if (!(error instanceof HttpError && (error.status === 404 || (error.status === 422 && /reference does not exist/i.test(error.message)))))
					throw error;
			}
			await api.pullRequestClosed(paper.id);
		} catch {
			failed.push(paper.number);
		}
	}
	if (failed.length) throw new Error(`Could not finish pull requests ${failed.join(', ')}.`);
	return papers.length;
}

if (import.meta.main) console.log(`Closed ${await closePullRequests(createApi(), createGitHub())} pull requests.`);
