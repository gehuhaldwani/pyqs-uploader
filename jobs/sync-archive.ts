import type { ArchiveFileRow, TreeSummary } from '@pyqs/core/db/archive';
import { archiveKeys } from '@pyqs/core/matching/keys';
import { splitPath } from '@pyqs/core/naming/details';
import type { Api } from './lib/api';
import { PAPERS_BRANCH, papersRepo } from './lib/config';
import { chunk } from './lib/fetch';
import { createGitHub, type GitHubClient } from './lib/github';
import { count, runJob } from './lib/run';

export interface GitTree {
	sha: string;
	truncated: boolean;
	tree: { path: string; type: string; sha: string; size?: number }[];
}

const isHidden = (path: string) => path.split('/').some((s) => s.startsWith('.'));

/** The archive's papers, and the folder list for the uploader's picker. */
export function readTree(tree: GitTree): { files: ArchiveFileRow[]; summary: TreeSummary } {
	const files: ArchiveFileRow[] = [];
	const names: Record<string, string[]> = {};
	for (const entry of tree.tree) {
		if (entry.type !== 'blob' || isHidden(entry.path) || !/\.pdf$/i.test(entry.path)) continue;
		files.push({ path: entry.path, blob_sha: entry.sha, size: entry.size ?? 0, keys: archiveKeys(entry.path) });
		const { folder, name } = splitPath(entry.path);
		if (folder) {
			names[folder] ??= [];
			names[folder].push(name);
		}
	}
	const folders = tree.tree.filter((e) => e.type === 'tree' && !isHidden(e.path)).map((e) => e.path);
	for (const list of Object.values(names)) list.sort();
	return { files, summary: { sha: tree.sha, folders: folders.sort(), files: names } };
}

export async function syncArchive(api: Pick<Api, 'listArchive' | 'changeArchive' | 'saveTree'>, github: Pick<GitHubClient, 'get'>): Promise<string> {
	const tree = await github.get<GitTree>(`/repos/${papersRepo()}/git/trees/${PAPERS_BRANCH}?recursive=1`);
	if (tree.truncated) throw new Error('GitHub cut the file list short.');
	const { files, summary } = readTree(tree);
	if (!files.length) throw new Error('GitHub listed no papers.');

	const known = new Map((await api.listArchive()).map((f) => [f.path, f.blob_sha]));
	const save = files.filter((f) => known.get(f.path) !== f.blob_sha);
	const current = new Set(files.map((f) => f.path));
	const remove = [...known.keys()].filter((path) => !current.has(path));
	for (const part of chunk(remove, 200)) await api.changeArchive({ remove: part, save: [] });
	for (const part of chunk(save, 200)) await api.changeArchive({ remove: [], save: part });
	await api.saveTree(summary);
	return `${count(files.length, 'paper')} in the archive. ${save.length} new or changed, ${remove.length} removed.`;
}

if (import.meta.main) await runJob('sync-archive', (api) => syncArchive(api, createGitHub()));
