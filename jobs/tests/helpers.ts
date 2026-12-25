import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { listArchive, removeArchiveFiles, saveArchiveFiles, saveTree } from '@pyqs/core/db/archive';
import { finishBatch, startBatch } from '@pyqs/core/db/decisions';
import { cleanup, listClosablePullRequests, markPullRequestClosed } from '@pyqs/core/db/jobs';
import { createSqlite } from '@pyqs/core/db/sqlite';
import { completeImport, importSubmissions, signImport } from '@pyqs/core/db/submissions';
import type { FileStore } from '@pyqs/core/storage';
import type { Api } from '../lib/api';

// Tests must not depend on this machine's Git settings, such as commit signing.
process.env.GIT_CONFIG_GLOBAL = join(tmpdir(), 'pyqs-no-such-gitconfig');
process.env.GIT_CONFIG_NOSYSTEM = '1';

export const NOW = 1_800_000_000;
export const ME = 1;

const folder = new URL('../../packages/core/migrations/', import.meta.url);
const migrations = readdirSync(folder)
	.sort()
	.map((f) => readFileSync(new URL(f, folder), 'utf8'));

export function createDb() {
	const db = createSqlite(...migrations);
	db.raw.run("INSERT INTO maintainers (github_id, login) VALUES (1, 'one'), (2, 'two')");
	return db;
}
export type TestDb = ReturnType<typeof createDb>;

export function memoryStore(): FileStore & { files: Map<string, Uint8Array> } {
	const files = new Map<string, Uint8Array>();
	return {
		files,
		signUpload: async (key) => ({ url: `memory:${key}`, headers: {} }),
		signDownload: async (key) => `memory:${key}`,
		inspect: async (key) => {
			const file = files.get(key);
			return file ? { size: file.length, isPdf: new TextDecoder('latin1').decode(file.subarray(0, 1024)).includes('%PDF-') } : null;
		},
		remove: async (key) => void files.delete(key)
	};
}

/** The review app's job endpoints, without the HTTP in between. */
export function localApi(db: TestDb, store: FileStore): Api {
	return {
		startBatch: () => startBatch(db),
		finishBatch: (id, result) => finishBatch(db, id, result, NOW),
		fileUrl: async (key) => key,
		listArchive: () => listArchive(db),
		changeArchive: async ({ remove, save }) => {
			await removeArchiveFiles(db, remove);
			await saveArchiveFiles(db, save);
		},
		saveTree: (tree) => saveTree(db, tree, NOW),
		importSubmissions: (source, rows) => importSubmissions(db, source, rows, NOW),
		signImport: (id) => signImport(db, store, id),
		completeImport: (id) => completeImport(db, store, id, NOW),
		cleanup: () => cleanup(db, store, NOW),
		closablePullRequests: () => listClosablePullRequests(db),
		pullRequestClosed: (id) => markPullRequestClosed(db, id, NOW),
		recordRun: async () => {}
	};
}

/** A small, valid one-page PDF. The text makes each one different. */
export function makePdf(text: string): Uint8Array {
	const content = `BT /F1 24 Tf 40 700 Td (${text}) Tj ET`;
	const objects = [
		'<< /Type /Catalog /Pages 2 0 R >>',
		'<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
		'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
		`<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
		'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'
	];
	let out = '%PDF-1.4\n';
	const offsets = objects.map((body, i) => {
		const offset = out.length;
		out += `${i + 1} 0 obj\n${body}\nendobj\n`;
		return offset;
	});
	const start = out.length;
	out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
	out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`;
	return new TextEncoder().encode(out);
}

export function tempDir() {
	const path = mkdtempSync(join(tmpdir(), 'pyqs-test-'));
	return { path, remove: () => rmSync(path, { recursive: true, force: true, maxRetries: 3 }) };
}

export async function git(cwd: string, ...args: string[]): Promise<string> {
	const child = Bun.spawn(['git', '-c', 'user.name=T', '-c', 'user.email=t@example.com', '-c', 'core.autocrlf=false', ...args], {
		cwd,
		env: process.env,
		stdout: 'pipe',
		stderr: 'pipe'
	});
	const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
	if (code !== 0) throw new Error(`git ${args[0]}: ${err}`);
	return out.trim();
}
