import { error, json } from '@sveltejs/kit';
import { dev } from '$app/env';
import { GitHubError } from '#lib/server/github.js';
import { NotConfiguredError, repoTree } from '#lib/server/index.js';
import { summarizeTree } from '#lib/server/tree.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ setHeaders }) => {
	try {
		const tree = await repoTree.get();
		setHeaders({ 'Cache-Control': 'public, max-age=300, s-maxage=600' });
		return json(summarizeTree(tree));
	} catch (e) {
		if (e instanceof NotConfiguredError) {
			if (dev) {
				// Local development without App secrets: serve a slice of the real tree.
				const { SAMPLE_TREE } = await import('#lib/server/sample-tree.js');
				return json(SAMPLE_TREE, { headers: { 'X-Sample-Tree': '1' } });
			}
			error(503, e.message);
		}
		if (e instanceof GitHubError) {
			console.error('[api/tree]', e);
			error(502, "Couldn't read the PYQ folders from GitHub. Try again in a minute.");
		}
		throw e;
	}
};
