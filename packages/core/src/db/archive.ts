import type { Database } from './types';

export interface ArchiveFileRow {
	path: string;
	blob_sha: string;
	size: number;
	keys: string[];
}

export async function listArchive(db: Database): Promise<{ path: string; blob_sha: string }[]> {
	return (await db.prepare('SELECT path, blob_sha FROM archive_files').all<{ path: string; blob_sha: string }>()).results;
}

export async function removeArchiveFiles(db: Database, paths: string[]): Promise<void> {
	const json = JSON.stringify(paths);
	await db.batch([
		db.prepare('DELETE FROM archive_keys WHERE path IN (SELECT value FROM json_each(?))').bind(json),
		db.prepare('DELETE FROM archive_files WHERE path IN (SELECT value FROM json_each(?))').bind(json)
	]);
}

export async function saveArchiveFiles(db: Database, files: ArchiveFileRow[]): Promise<void> {
	const json = JSON.stringify(files.map((f) => ({ ...f, folder: f.path.includes('/') ? f.path.slice(0, f.path.lastIndexOf('/')) : '' })));
	await db.batch([
		db.prepare("DELETE FROM archive_keys WHERE path IN (SELECT value ->> 'path' FROM json_each(?))").bind(json),
		db
			.prepare(
				`INSERT INTO archive_files (path, folder, blob_sha, size)
				SELECT value ->> 'path', value ->> 'folder', value ->> 'blob_sha', value ->> 'size' FROM json_each(?) WHERE true
				ON CONFLICT (path) DO UPDATE SET blob_sha = excluded.blob_sha, size = excluded.size`
			)
			.bind(json),
		db
			.prepare(
				`INSERT INTO archive_keys (path, exam_key)
				SELECT f.value ->> 'path', k.value FROM json_each(?) AS f JOIN json_each(f.value, '$.keys') AS k WHERE true
				ON CONFLICT DO NOTHING`
			)
			.bind(json)
	]);
}

/** What the uploader's folder picker loads: folders, and file names per folder. */
export interface TreeSummary {
	sha: string;
	folders: string[];
	files: Record<string, string[]>;
}

export async function saveTree(db: Database, tree: TreeSummary, now: number): Promise<void> {
	const folders = JSON.stringify(tree.folders);
	await db.batch([
		db.prepare('DELETE FROM archive_folders WHERE path NOT IN (SELECT value FROM json_each(?))').bind(folders),
		db.prepare('INSERT INTO archive_folders (path) SELECT value FROM json_each(?) WHERE true ON CONFLICT DO NOTHING').bind(folders),
		db.prepare("INSERT OR REPLACE INTO documents (name, body, updated_at) VALUES ('archive-tree', ?, ?)").bind(JSON.stringify(tree), now)
	]);
}

export async function getTreeJson(db: Database): Promise<string | null> {
	return (await db.prepare("SELECT body FROM documents WHERE name = 'archive-tree'").first<{ body: string }>())?.body ?? null;
}

/** When the archive list was last updated, or 0 before the first time. */
export async function getArchiveTime(db: Database): Promise<number> {
	return (await db.prepare("SELECT updated_at FROM documents WHERE name = 'archive-tree'").first<{ updated_at: number }>())?.updated_at ?? 0;
}

/** Archive papers for a subject code, or in a folder, to compare a candidate against by eye. */
export async function findArchive(db: Database, by: { code: string } | { folder: string }) {
	const query =
		'code' in by
			? db
					.prepare(
						`SELECT DISTINCT f.path, f.blob_sha, f.size FROM archive_keys AS k JOIN archive_files AS f ON f.path = k.path
						WHERE k.exam_key >= ?1 || '|' AND k.exam_key < ?1 || '}' ORDER BY f.path LIMIT 100`
					)
					.bind(by.code)
			: db.prepare('SELECT path, blob_sha, size FROM archive_files WHERE folder = ? ORDER BY path LIMIT 100').bind(by.folder);
	return (await query.all<{ path: string; blob_sha: string; size: number }>()).results;
}
