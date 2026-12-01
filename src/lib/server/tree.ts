import type { GitHub, RepoTree } from './github';

const TTL_MS = 10 * 60_000;

/** What `/api/tree` sends to the browser: folders, and file names per folder. */
export interface TreeSummary {
	sha: string;
	folders: string[];
	files: Record<string, string[]>;
}

export function summarizeTree(tree: RepoTree): TreeSummary {
	const files: Record<string, string[]> = {};
	for (const [folder, names] of tree.files) {
		if (folder) files[folder] = [...names.keys()].sort();
	}
	return { sha: tree.sha, folders: [...tree.folders].sort(), files };
}

/**
 * Caches the repo tree in memory for 10 minutes. A Worker isolate lives across many requests,
 * so this saves most GitHub calls; the `/api/tree` response also sets Cache-Control so the
 * browser and Cloudflare's edge reuse it.
 * Concurrent callers share one in-flight request.
 */
export function createTreeCache(github: () => GitHub, now: () => number = Date.now) {
	let cached: { tree: RepoTree; at: number } | undefined;
	let inflight: Promise<RepoTree> | undefined;

	async function get({ fresh = false } = {}): Promise<RepoTree> {
		if (!fresh && cached && now() - cached.at < TTL_MS) return cached.tree;
		inflight ??= github()
			.getTree()
			.then((tree) => {
				cached = { tree, at: now() };
				return tree;
			})
			.finally(() => {
				inflight = undefined;
			});
		return inflight;
	}

	return { get, clear: () => (cached = undefined) };
}
