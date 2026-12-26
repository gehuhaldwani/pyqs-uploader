import { missingDetails, type PaperDetails } from '../naming/details';
import type { PageEdit } from '../pages';
import { addsDate, archiveDetails, compareDetails, examKeys, hasOtherNumber } from './keys';

export interface Candidate {
	id: string;
	source: 'upload' | 'github_pr' | 'drive';
	source_ref: string | null;
	source_path: string | null;
	folder: string | null;
	details: PaperDetails;
	pages: PageEdit[] | null;
	original_name: string;
	size: number | null;
	contributor: { name: string; course: string; batch: number | null } | null;
	claimed_by: number | null;
	claimed_until: number | null;
	created_at: number;
}

export interface ArchiveCopy {
	path: string;
	blob_sha: string;
	size: number;
	details: PaperDetails | null;
}

export type Suggestion = 'add' | 'use_details' | 'compare' | 'fill_in';

export interface ExamGroup {
	/** The first candidate's id, which is stable while it is waiting. */
	id: string;
	candidates: Candidate[];
	archive: ArchiveCopy[];
	missing: string[];
	suggestion: Suggestion;
	created_at: number;
}

export function archiveCopy(file: { path: string; blob_sha: string; size: number }): ArchiveCopy {
	return { ...file, details: archiveDetails(file.path) };
}

const SOURCE_ORDER = { drive: 0, upload: 1, github_pr: 2 };

/** Library scans first, then papers with the most exact date, then the oldest. */
function byPreference(a: Candidate, b: Candidate): number {
	const exact = (c: Candidate) => (c.details.date ? 2 : c.details.month ? 1 : 0);
	const library = (c: Candidate) => (c.source === 'drive' ? 0 : 1);
	return (
		library(a) - library(b) ||
		exact(b) - exact(a) ||
		a.created_at - b.created_at ||
		SOURCE_ORDER[a.source] - SOURCE_ORDER[b.source] ||
		a.id.localeCompare(b.id)
	);
}

/** Before the December 2025 exams. An end sem paper from 2025 without a month could be from December, so it counts as new. */
export function isBeforeCutoff({ year, month, type }: PaperDetails): boolean {
	if (!year || year > 2025) return false;
	return year < 2025 || (month ? month < 12 : type === 'midsem');
}

/** Puts candidates that share an exam key into one group, along with the archive copies that match. */
export function groupExams(candidates: Candidate[], matches: { submission_id: string; path: string; blob_sha: string; size: number }[]): ExamGroup[] {
	const parent = new Map<string, string>();
	const find = (x: string): string => {
		let root = x;
		while (parent.get(root) !== root) root = parent.get(root) ?? root;
		parent.set(x, root);
		return root;
	};
	for (const c of candidates) parent.set(c.id, c.id);
	const firstWithKey = new Map<string, string>();
	for (const c of candidates) {
		// Sessional 1 and sessional 2 are separate exams, and so are mid sem 1 and mid sem 2.
		for (const key of examKeys(c.details).map((k) => `${k}|${c.details.no ?? ''}`)) {
			const other = firstWithKey.get(key);
			if (other) parent.set(find(c.id), find(other));
			else firstWithKey.set(key, c.id);
		}
	}

	const groups = new Map<string, Candidate[]>();
	for (const c of candidates) {
		const root = find(c.id);
		groups.set(root, [...(groups.get(root) ?? []), c]);
	}
	const archiveBySubmission = new Map<string, typeof matches>();
	for (const m of matches) archiveBySubmission.set(m.submission_id, [...(archiveBySubmission.get(m.submission_id) ?? []), m]);

	return [...groups.values()].map((members) => {
		const sorted = members.sort(byPreference);
		const files = new Map(
			sorted.flatMap((c) => archiveBySubmission.get(c.id) ?? []).map((m) => [m.path, { path: m.path, blob_sha: m.blob_sha, size: m.size }])
		);
		const first = sorted[0];
		// The closest copy comes first, because the review screen starts by comparing with it.
		const conflicts = (a: ArchiveCopy) => (a.details ? compareDetails(first.details, a.details).filter((d) => d.level === 'warning').length : 9);
		const archive = [...files.values()]
			.map(archiveCopy)
			.filter(({ details }) => !details || sorted.some((c) => !hasOtherNumber(c.details, details)))
			.sort((a, b) => conflicts(a) - conflicts(b) || a.path.localeCompare(b.path));
		const missing = missingDetails(first.details);
		const dated = archive.some((a) => a.details && sorted.some((c) => addsDate(c.details, a.details as PaperDetails)));
		return {
			id: first.id,
			candidates: sorted,
			archive,
			missing,
			suggestion: missing.length ? 'fill_in' : !archive.length ? 'add' : dated ? 'use_details' : 'compare',
			created_at: Math.min(...sorted.map((c) => c.created_at))
		};
	});
}
