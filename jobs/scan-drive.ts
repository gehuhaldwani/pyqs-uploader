import type { ImportRow } from '@pyqs/core/db/submissions';
import { MAX_FILE_BYTES } from '@pyqs/core/limits';
import { isBeforeCutoff } from '@pyqs/core/matching/group';
import { parseLibraryName } from '@pyqs/core/matching/library';
import { type ArchiveIndex, indexArchive, suggestFolder } from '@pyqs/core/matching/suggest';
import type { Api } from './lib/api';
import { type DrivePdf, type ListFolder, listDriveFolder, walkDrive } from './lib/drive';
import { chunk } from './lib/fetch';
import { count, runJob } from './lib/run';

/** The library's public folders, as linked from the site's About page. */
const LIBRARIES = [
	{ campus: 'Haldwani', id: '1hg13Fqkq6yIq-IwNRcW3EhYeRVyZnX-_' },
	{ campus: 'Bhimtal', id: '1pRpVF6vs7-EFgUBcVXgcxmHswz1MeM7a' }
];
const FIRST_YEAR = 2025;

/** Skips folders whose names only mention earlier years. */
export function isRecentFolder(path: string): boolean {
	const years = [...path.matchAll(/(?<!\d)20\d\d(?!\d)/g)].map((m) => Number(m[0]));
	return years.length === 0 || Math.max(...years) >= FIRST_YEAR;
}

/** Null for papers from before the December 2025 exams. */
export function toRow(campus: string, pdf: DrivePdf, archive: ArchiveIndex): ImportRow | null {
	const details = parseLibraryName(pdf.name, pdf.folder);
	if (isBeforeCutoff(details)) return null;
	const size = pdf.size ? Number(pdf.size) : null;
	if (size && size > MAX_FILE_BYTES) details.notes = [...(details.notes ?? []), 'Larger than 25 MB, so it has to be compressed first.'];
	return {
		source_ref: pdf.id,
		source_path: [campus, pdf.folder].filter(Boolean).join('/').slice(0, 500),
		folder: suggestFolder(archive, details),
		details,
		original_name: pdf.name.slice(0, 300),
		size,
		contributor: null,
		created_at: Math.floor(Date.parse(pdf.createdTime) / 1000)
	};
}

export async function scanDrive(api: Pick<Api, 'listArchive' | 'importSubmissions'>, list: ListFolder): Promise<string> {
	const archive = indexArchive((await api.listArchive()).map((f) => f.path));
	const found = await Promise.all(
		LIBRARIES.map(async ({ campus, id }) => {
			const pdfs = await walkDrive(list, id, isRecentFolder);
			return { campus, rows: pdfs.map((pdf) => toRow(campus, pdf, archive)).filter((row) => row !== null) };
		})
	);
	const rows = found.flatMap((f) => f.rows);
	let added = 0;
	for (const part of chunk(rows, 100)) added += (await api.importSubmissions('drive', part)).added;
	return `Added ${count(added, 'paper')}. ${found.map((f) => `${f.campus} has ${f.rows.length}`).join(', ')} from December 2025 or later.`;
}

if (import.meta.main) await runJob('scan-drive', (api) => scanDrive(api, listDriveFolder));
