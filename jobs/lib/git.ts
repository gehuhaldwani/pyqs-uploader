import { join } from 'node:path';

export class GitError extends Error {}

export interface TreeEntry {
	mode: string;
	sha: string;
}

/** A copy of the papers repo without file contents or a working folder, so 1 GB of PDFs is never downloaded. */
export function createRepo(dir: string, remote: string, branch: string, token?: string) {
	const env: Record<string, string> = {
		...(process.env as Record<string, string>),
		GIT_TERMINAL_PROMPT: '0',
		GIT_INDEX_FILE: join(dir, 'publish-index'),
		// Passed through the environment, so the token never appears in a URL or an error message.
		...(token
			? {
					GIT_CONFIG_COUNT: '1',
					GIT_CONFIG_KEY_0: 'http.https://github.com/.extraheader',
					GIT_CONFIG_VALUE_0: `AUTHORIZATION: basic ${Buffer.from(`x-access-token:${token}`).toString('base64')}`
				}
			: {})
	};

	async function run(args: string[], input?: string | Uint8Array, inRepo = true): Promise<string> {
		const child = Bun.spawn(['git', ...(inRepo ? ['--git-dir', dir] : []), ...args], {
			env,
			stdin: input === undefined ? 'ignore' : new Blob([input as BlobPart]),
			stdout: 'pipe',
			stderr: 'pipe'
		});
		const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
		if (code !== 0) throw new GitError(`git ${args[0]} failed: ${err.trim().split('\n').slice(-3).join(' ')}`);
		return out;
	}

	const ref = `refs/heads/${branch}`;

	return {
		clone: () => run(['clone', '--quiet', '--bare', '--filter=blob:none', '--single-branch', '--branch', branch, remote, dir], undefined, false),

		/** The newest commit on the remote branch. */
		async fetch(): Promise<string> {
			await run(['fetch', '--quiet', '--filter=blob:none', remote, `+${ref}:${ref}`]);
			return (await run(['rev-parse', ref])).trim();
		},

		/** The commit whose message has this exact line, with its message. */
		async findCommit(line: string): Promise<{ sha: string; message: string } | null> {
			const out = await run(['log', ref, '--fixed-strings', `--grep=${line}`, '--format=%H%n%B%x00']);
			for (const entry of out.split('\0')) {
				const [sha, ...message] = entry.trim().split('\n');
				if (message.includes(line)) return { sha, message: message.join('\n') };
			}
			return null;
		},

		async listFiles(commit: string): Promise<Map<string, TreeEntry>> {
			const out = await run(['ls-tree', '-r', '-z', commit]);
			const files = new Map<string, TreeEntry>();
			for (const line of out.split('\0').filter(Boolean)) {
				const [info, path] = [line.slice(0, line.indexOf('\t')), line.slice(line.indexOf('\t') + 1)];
				const [mode, , sha] = info.split(' ');
				files.set(path, { mode, sha });
			}
			return files;
		},

		saveBlob: async (bytes: Uint8Array) => (await run(['hash-object', '-w', '--stdin'], bytes)).trim(),

		/** Makes a commit on top of `base`. A null blob removes the file. */
		async commit(base: string, changes: Map<string, string | null>, message: string, author: { name: string; email: string }): Promise<string> {
			await run(['read-tree', base]);
			// Removals go first, so a file can move to a name that differs only in case.
			const lines = [...changes]
				.sort(([, a], [, b]) => Number(a !== null) - Number(b !== null))
				.map(([path, sha]) => (sha === null ? `0 ${'0'.repeat(40)}\t${path}\0` : `100644 ${sha}\t${path}\0`));
			await run(['update-index', '-z', '--index-info'], lines.join(''));
			const tree = (await run(['write-tree', '--missing-ok'])).trim();
			const identity = [`user.name=${author.name}`, `user.email=${author.email}`].flatMap((c) => ['-c', c]);
			return (await run([...identity, 'commit-tree', tree, '-p', base, '-F', '-'], message)).trim();
		},

		/** A normal push, which the remote refuses when the branch has moved. */
		push: (commit: string) => run(['push', '--quiet', remote, `${commit}:${ref}`])
	};
}

export type Repo = ReturnType<typeof createRepo>;
