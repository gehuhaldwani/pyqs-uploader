import { missingDetails, type PaperDetails } from '../naming/details';
import { type ExamType, MONTHS, normalizeSubjectCode, parsePyqName, parseUploadedFilename } from '../naming/scheme';

/** Subject codes in these details. `tbl102_TBD102` holds two, although the scheme reads the second as a specialization. */
export function examCodes(details: Pick<PaperDetails, 'subjects'>): string[] {
	const codes = details.subjects.flatMap(({ code, specialization }) =>
		/^[A-Z]{2,}\d{3}[A-Z]?$/.test(specialization) ? [code, specialization] : [code]
	);
	return [...new Set(codes.map((c) => c.toLowerCase()).filter((c) => /^[a-z]+.*\d/.test(c)))];
}

/** `tcs704|midsem|2026` for each code. Papers that share one are copies of the same exam, or closely related. */
export function examKeys(details: PaperDetails): string[] {
	if (!details.type || !details.year) return [];
	return examCodes(details).map((code) => `${code}|${details.type}|${details.year}`);
}

/** What a file's name in the archive says, or null when it doesn't follow the scheme. */
export function archiveDetails(path: string): PaperDetails | null {
	const name = path.slice(path.lastIndexOf('/') + 1).replace(/\.pdf$/i, '');
	return parsePyqName(name) ?? parseUploadedFilename(name);
}

/** Keys for a file in the archive, from its name. */
export function archiveKeys(path: string): string[] {
	const parsed = archiveDetails(path);
	return parsed ? examKeys(parsed) : [];
}

/** Sessional 1 and sessional 2 share an exam key, but are separate exams. An unknown number could be either. */
export function hasOtherNumber(a: PaperDetails, b: PaperDetails): boolean {
	return a.no !== null && b.no !== null && a.no !== b.no;
}

/** Whether two sets of details can describe the same exam. */
export function describeSameExam(a: PaperDetails, b: PaperDetails): boolean {
	const keys = examKeys(a);
	return !hasOtherNumber(a, b) && examKeys(b).some((key) => keys.includes(key));
}

/** Whether an archive file is a copy of the exam these details describe. */
export function isSameExam(path: string, details: PaperDetails): boolean {
	const parsed = archiveDetails(path);
	return parsed !== null && describeSameExam(parsed, details);
}

const LOOSE_NAME =
	/^(?<codes>.*?)_?(?<type>midsem|endsem|sessional)(?:_(?<no>\d))?(?<back>_back)?_(?<year>20\d\d)(?:_(?<month>[a-z]{3,9}))?(?:_(?<date>\d{1,2}))?(?:_set(?<set>[a-z0-9]+))?$/i;

/** Reads a scheme-like name even when its code has no letters (`302_endsem_2026_dec`). */
export function parseLoosely(filename: string): PaperDetails | null {
	const base = filename.replace(/\.pdf$/i, '');
	const strict = parseUploadedFilename(filename);
	if (strict) return strict;
	const g = LOOSE_NAME.exec(base)?.groups;
	if (!g) return null;
	const month = g.month ? MONTHS.indexOf(g.month.slice(0, 3).toLowerCase() as (typeof MONTHS)[number]) : -1;
	const details: PaperDetails = {
		subjects: g.codes
			.split('_')
			.filter((c) => /\d/.test(c))
			.map((code) => ({ code: normalizeSubjectCode(code), specialization: '' })),
		type: g.type.toLowerCase() as ExamType,
		no: g.no ? Number(g.no) : null,
		back: Boolean(g.back),
		year: Number(g.year),
		month: month >= 0 ? month + 1 : null,
		date: g.date ? Number(g.date) : null,
		set: (g.set ?? '').toUpperCase()
	};
	return missingDetails(details).length < 3 ? details : null;
}

export type DifferenceLevel = 'separate' | 'warning' | 'label' | 'info';
export interface Difference {
	level: DifferenceLevel;
	text: string;
}

const monthName = (m: number) => MONTHS[m - 1].replace(/^./, (c) => c.toUpperCase());
const specs = (d: PaperDetails) =>
	d.subjects
		.map((s) => s.specialization)
		.filter(Boolean)
		.sort()
		.join(', ');

/** How a candidate differs from an archive copy of the same exam. Differences are shown, never acted on. */
export function compareDetails(candidate: PaperDetails, archive: PaperDetails): Difference[] {
	const out: Difference[] = [];
	if (candidate.no !== archive.no) {
		const both = candidate.no !== null && archive.no !== null;
		out.push({ level: both ? 'separate' : 'warning', text: `Number ${candidate.no ?? 'unknown'}, archive has ${archive.no ?? 'none'}` });
	}
	if (candidate.month !== archive.month) {
		if (candidate.month && archive.month) {
			out.push({ level: 'warning', text: `${monthName(candidate.month)}, archive says ${monthName(archive.month)}` });
		} else if (candidate.month) {
			out.push({ level: 'info', text: `Adds the month (${monthName(candidate.month)})` });
		}
	}
	if (candidate.date !== archive.date) {
		if (candidate.date && archive.date) {
			out.push({ level: 'warning', text: `Day ${candidate.date}, archive says ${archive.date}` });
		} else if (candidate.date) {
			out.push({ level: 'info', text: `Adds the day (${candidate.date})` });
		}
	}
	if (candidate.back !== archive.back) out.push({ level: 'label', text: candidate.back ? 'Marked as a back paper' : 'Archive says back paper' });
	if (candidate.set !== archive.set) out.push({ level: 'label', text: `Set ${candidate.set || 'none'}, archive has ${archive.set || 'none'}` });
	if (specs(candidate) !== specs(archive)) {
		out.push({ level: 'label', text: `Specialization ${specs(candidate) || 'none'}, archive has ${specs(archive) || 'none'}` });
	}
	return out;
}

/** Whether the candidate knows a month or day that the archive copy lacks, without contradicting it. */
export function addsDate(candidate: PaperDetails, archive: PaperDetails): boolean {
	if (hasOtherNumber(candidate, archive)) return false;
	if (candidate.month && archive.month && candidate.month !== archive.month) return false;
	if (candidate.date && archive.date) return false;
	return Boolean((candidate.month && !archive.month) || (candidate.date && !archive.date));
}

/** Fills a missing month or day from another copy of the same exam, unless the two disagree. */
export function fillDate(details: PaperDetails, other: PaperDetails): PaperDetails {
	if (!addsDate(other, details)) return details;
	return { ...details, month: details.month ?? other.month, date: details.date ?? other.date };
}

/** The archive copy's details, with gaps filled from the candidate. The candidate's own exam number always stays. */
export function mergeDetails(archive: PaperDetails, candidate: PaperDetails): PaperDetails {
	const sameMonth = !archive.month || !candidate.month || archive.month === candidate.month;
	return {
		...archive,
		no: candidate.no ?? archive.no,
		month: archive.month ?? candidate.month,
		date: archive.date ?? (sameMonth ? candidate.date : null),
		set: archive.set || candidate.set
	};
}
