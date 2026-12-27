import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { PublishItem } from '@pyqs/core/db/decisions';
import { splitPath } from '@pyqs/core/naming/details';
import { isSafeFolder } from '@pyqs/core/naming/path';
import { isValidPyqName } from '@pyqs/core/naming/scheme';
import type { Api } from './lib/api';
import { removeDetails } from './lib/clean';
import { BOT_LOGIN, PAPERS_BRANCH, papersRepo, setting } from './lib/config';
import { downloadDriveFile } from './lib/drive';
import { fetchRetrying, HttpError, mapLimit } from './lib/fetch';
import { createRepo, GitError, type Repo, type TreeEntry } from './lib/git';
import { editPages } from './lib/pages';
import { pdfProblem } from './lib/pdf';
import { count, runJob } from './lib/run';

const PUSH_TRIES = 3;
const BATCH_LINE = 'Pyqs-Batch: ';
const DECISION_LINE = 'Pyqs-Decision: ';
const AUTHOR = { name: BOT_LOGIN, email: `${BOT_LOGIN}@users.noreply.github.com` };

export type Download = (item: PublishItem) => Promise<Uint8Array>;
/** A file ready to commit, or why it can't be. Papers that only change a name need no file. */
type Prepared = { sha: string } | { problem: string } | null;

/** Checks one decision against the archive as it is now, and applies it to `files`. Returns a problem or null. */
export function applyItem(files: Map<string, TreeEntry>, item: PublishItem, sha: string | null): string | null {
	const target = item.target_path;
	const { folder, name } = splitPath(target);
	if (!isSafeFolder(folder) || folder.split('/').some((s) => s.startsWith('.')) || !/\.pdf$/.test(name) || !isValidPyqName(name.slice(0, -4))) {
		return "This folder or file name can't be used.";
	}

	let blob = sha;
	if (item.action !== 'add') {
		const current = item.archive_path ? files.get(item.archive_path) : undefined;
		if (!item.archive_path || !current) return 'The archive copy is gone.';
		if (current.sha !== item.archive_sha) return 'The archive copy has changed since this was decided.';
		if (item.action === 'use_details') blob = current.sha;
	}
	if (!blob) return 'The file is missing.';

	// Windows and macOS can't keep two names that differ only in case.
	const lowerTarget = target.toLowerCase();
	const parents = folder.split('/').map((_, i, all) => all.slice(0, i + 1).join('/'));
	for (const path of files.keys()) {
		const lower = path.toLowerCase();
		if (lower === lowerTarget && path !== item.archive_path) return 'The archive already has a paper with this name.';
		if (lower.startsWith(`${lowerTarget}/`)) return 'The archive has a folder with this name.';
		for (const parent of parents) {
			if (lower === parent.toLowerCase()) return 'Part of this folder is a file in the archive.';
			if (lower.startsWith(`${parent.toLowerCase()}/`) && !path.startsWith(`${parent}/`)) {
				return `The archive writes this folder as ${path.slice(0, parent.length)}.`;
			}
		}
	}

	if (item.archive_path) files.delete(item.archive_path);
	files.set(target, { mode: '100644', sha: blob });
	return null;
}

/**
 * Applies every decision and returns each one's problem or null.
 * A paper can take a name that another one in the batch gives up, so those that don't fit are tried again after the rest.
 */
export function applyAll(files: Map<string, TreeEntry>, items: PublishItem[], prepared: Prepared[]): (string | null)[] {
	const errors = items.map((_, i): string | null => {
		const file = prepared[i];
		return file && 'problem' in file ? file.problem : null;
	});
	let waiting = items.map((_, i) => i).filter((i) => !errors[i]);
	for (let before = -1; waiting.length && waiting.length !== before; ) {
		before = waiting.length;
		waiting = waiting.filter((i) => {
			const file = prepared[i];
			errors[i] = applyItem(files, items[i], file && 'sha' in file ? file.sha : null);
			return errors[i];
		});
	}
	return errors;
}

/** Contributor names are typed by strangers and end up in a public commit, so keep only harmless characters. */
export function cleanName(contributor: string | null): string | null {
	if (!contributor) return null;
	const name = String((JSON.parse(contributor) as { name?: string }).name ?? '')
		.normalize('NFKC')
		.replace(/[^\p{L}\p{M}\p{N} .'-]+/gu, ' ')
		.replace(/\s+/g, ' ')
		.trim()
		.slice(0, 60);
	return name || null;
}

export function commitMessage(batchId: string, items: PublishItem[], skipCi = false): string {
	const of = (action: PublishItem['action']) => items.filter((i) => i.action === action).length;
	const parts = [
		of('add') ? `add ${count(of('add'), 'paper')}` : null,
		of('replace') ? `replace ${count(of('replace'), 'file')}` : null,
		of('use_details') ? `rename ${count(of('use_details'), 'paper')}` : null
	].filter(Boolean);
	const title = parts.join(', ').replace(/^./, (c) => c.toUpperCase());
	const names = [...new Set(items.map((i) => cleanName(i.contributor)).filter((n) => n !== null))].sort();
	const lines = items.map((i) => {
		if (i.action === 'add') return `- Add ${i.target_path}`;
		const from = i.archive_path === i.target_path ? '' : `${i.archive_path} -> `;
		return `- ${i.action === 'replace' ? 'Replace' : 'Rename'} ${from}${i.target_path}`;
	});
	return [
		// GitHub starts no push workflows for a commit with this text.
		skipCi ? `${title} [skip ci]` : title,
		'',
		...lines,
		'',
		...(names.length ? [`Thanks to ${names.join(', ')}.`, ''] : []),
		`${BATCH_LINE}${batchId}`,
		...items.map((i) => `${DECISION_LINE}${i.id}`),
		''
	].join('\n');
}

interface PublishOptions {
	api: Pick<Api, 'startBatch' | 'finishBatch'>;
	repo: Repo;
	download: Download;
	dryRun?: boolean;
	log?: (text: string) => void;
	/** For tests: called right before each push. */
	beforePush?: () => Promise<void>;
}

/** Publishes the waiting batch as one commit. Running it again after a crash never publishes twice. */
export async function publish({ api, repo, download, dryRun, log = console.log, beforePush }: PublishOptions): Promise<string> {
	const batch = await api.startBatch();
	if (!batch) return 'Nothing to publish.';
	log(`Batch ${batch.id} has ${count(batch.items.length, 'decision')}.`);
	await repo.clone();

	let prepared: Prepared[] | undefined;
	for (let attempt = 1; ; attempt++) {
		const base = await repo.fetch();

		const earlier = await repo.findCommit(`${BATCH_LINE}${batch.id}`);
		if (earlier) {
			const published = new Set(earlier.message.split('\n').flatMap((l) => (l.startsWith(DECISION_LINE) ? [l.slice(DECISION_LINE.length)] : [])));
			const results = batch.items.map(({ id }) => ({
				id,
				error: published.has(id) ? null : 'This paper was left out when the batch was published. Try again to see why.'
			}));
			if (!dryRun) await api.finishBatch(batch.id, { commit: earlier.sha, results });
			return `An earlier run had already published ${count(published.size, 'paper')}.`;
		}

		prepared ??= await mapLimit(batch.items, 4, (item) => prepare(repo, item, download));

		const before = await repo.listFiles(base);
		const files = new Map(before);
		const errors = applyAll(files, batch.items, prepared);
		const results = batch.items.map(({ id }, i) => ({ id, error: errors[i] }));
		const done = batch.items.filter((_, i) => !errors[i]);
		for (const { id, error } of results) if (error) log(`Decision ${id}: ${error}`);
		const failed = results.length - done.length;
		const summary = `Published ${count(done.length, 'paper')}${failed ? `, ${failed} failed` : ''}.`;

		if (!done.length) {
			if (!dryRun) await api.finishBatch(batch.id, { commit: null, results });
			return summary;
		}

		const changes = new Map<string, string | null>();
		for (const path of before.keys()) if (!files.has(path)) changes.set(path, null);
		for (const [path, { sha }] of files) if (before.get(path)?.sha !== sha) changes.set(path, sha);
		const commit = await repo.commit(base, changes, commitMessage(batch.id, done, batch.skip_ci === 1), AUTHOR);
		if (dryRun) return `Dry run: ${count(done.length, 'paper')} would be published, ${failed} would fail.`;

		await beforePush?.();
		try {
			await repo.push(commit);
		} catch (error) {
			// Someone else may have pushed first. Start over from the newest commit.
			if (!(error instanceof GitError) || attempt >= PUSH_TRIES) throw error;
			log(`Push ${attempt} was refused. Trying again.`);
			continue;
		}
		await api.finishBatch(batch.id, { commit, results });
		return summary;
	}
}

async function prepare(repo: Repo, item: PublishItem, download: Download): Promise<Prepared> {
	if (item.action === 'use_details') return null;
	let bytes: Uint8Array;
	try {
		bytes = await download(item);
		if (item.drive_md5 && new Bun.CryptoHasher('md5').update(bytes).digest('hex') !== item.drive_md5)
			return { problem: 'The library changed this file after it was approved. Undo and look at it again.' };
	} catch (error) {
		// A missing file is this paper's problem. Anything else stops the run, so the batch can be tried again.
		if (error instanceof HttpError && (error.status === 404 || error.status === 403)) return { problem: "The file couldn't be downloaded." };
		throw error;
	}
	let problem = await pdfProblem(bytes);
	if (!problem && item.pages) {
		try {
			bytes = await editPages(bytes, JSON.parse(item.pages));
		} catch (error) {
			return { problem: `The page changes couldn't be made. ${error instanceof Error ? error.message : ''}`.trim().slice(0, 300) };
		}
		problem = await pdfProblem(bytes);
	}
	if (!problem && item.source === 'upload') {
		try {
			bytes = await removeDetails(bytes);
		} catch {
			return { problem: "The sender's details in this PDF couldn't be removed. Ask for another copy, or make page changes to rewrite it." };
		}
		problem = await pdfProblem(bytes);
	}
	return problem ? { problem } : { sha: await repo.saveBlob(bytes) };
}

if (import.meta.main) {
	const dir = await mkdtemp(join(tmpdir(), 'pyqs-publish-'));
	try {
		await runJob('publish', (api) => {
			const remote = setting('PAPERS_REMOTE', `https://github.com/${papersRepo()}.git`);
			return publish({
				api,
				repo: createRepo(join(dir, 'papers.git'), remote, PAPERS_BRANCH, process.env.GITHUB_TOKEN),
				dryRun: process.argv.includes('--dry-run'),
				download: async (item) => {
					if (item.source === 'drive') return downloadDriveFile(item.source_ref ?? '');
					if (!item.file_key) throw new HttpError(404, 'This paper has no stored file.');
					const response = await fetchRetrying('The file store', await api.fileUrl(item.file_key));
					return new Uint8Array(await response.arrayBuffer());
				}
			});
		});
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
}
