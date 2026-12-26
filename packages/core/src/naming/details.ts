import { z } from 'zod';
import { isSafeFolder } from './path';
import { buildPyqName, daysInMonth, EXAM_TYPES, type ExamType, isValidPyqName, type PyqName } from './scheme';

/** A paper's details as far as they are known. Drive names often leave gaps. */
export interface PaperDetails extends Omit<PyqName, 'type' | 'year'> {
	type: ExamType | null;
	year: number | null;
	/** Things a maintainer should look at, such as a name and a folder that disagree. */
	notes?: string[];
}

export const EMPTY_DETAILS: PaperDetails = {
	subjects: [],
	type: null,
	no: null,
	back: false,
	year: null,
	month: null,
	date: null,
	set: ''
};

export const MAX_CODE = 20;
export const MAX_SET = 10;
export const MAX_FILENAME = 255;
export const paperDetailsSchema = z.object({
	subjects: z.array(z.object({ code: z.string().max(MAX_CODE), specialization: z.string().max(MAX_CODE) })).max(6),
	type: z.enum(EXAM_TYPES).nullable(),
	no: z.number().int().min(0).max(9).nullable(),
	back: z.boolean(),
	year: z.number().int().min(2000).max(2099).nullable(),
	month: z.number().int().min(1).max(12).nullable(),
	date: z.number().int().min(1).max(31).nullable(),
	set: z.string().max(MAX_SET),
	notes: z.array(z.string().max(200)).max(10).optional()
});

export function missingDetails(details: PaperDetails): string[] {
	const missing: string[] = [];
	if (details.subjects.length === 0) missing.push('subject code');
	else if (!details.subjects.every((s) => /^[a-z]/.test(s.code))) missing.push('full subject code');
	if (!details.type) missing.push('exam type');
	if (!details.year) missing.push('year');
	return missing;
}

export function toFullDetails(details: PaperDetails): PyqName | null {
	const { type, year } = details;
	if (!type || !year || details.subjects.length === 0) return null;
	return {
		subjects: details.subjects,
		type,
		no: details.no,
		back: details.back,
		year,
		month: details.month,
		date: details.date,
		set: details.set
	};
}

export type PathResult = { ok: true; path: string } | { ok: false; problem: string };

/** The archive path these details give, or what is still wrong with them. */
export function targetPath(folder: string | null, details: PaperDetails): PathResult {
	const missing = missingDetails(details);
	if (missing.length) return { ok: false, problem: `Missing ${missing.join(' and ')}.` };
	if (!folder) return { ok: false, problem: 'Choose a folder.' };
	if (!isSafeFolder(folder) || folder.split('/').some((s) => s.startsWith('.'))) {
		return { ok: false, problem: "That folder name can't be used." };
	}
	const full = toFullDetails(details);
	if (!full) return { ok: false, problem: 'Some details are missing.' };
	if (full.date !== null && full.month === null) return { ok: false, problem: 'Pick the month for this date.' };
	if (full.date !== null && full.month !== null && full.date > daysInMonth(full.year, full.month)) {
		return { ok: false, problem: "That month doesn't have that day." };
	}
	const name = buildPyqName(full);
	if (name.length + 4 > MAX_FILENAME) return { ok: false, problem: 'The file name is too long. Shorten the subject details.' };
	if (!isValidPyqName(name)) return { ok: false, problem: "These details don't make a valid file name." };
	return { ok: true, path: `${folder}/${name}.pdf` };
}

/** `bca/sem 1/x.pdf` gives the folder `bca/sem 1` and the name `x.pdf`. */
export function splitPath(path: string): { folder: string; name: string } {
	const slash = path.lastIndexOf('/');
	return { folder: slash === -1 ? '' : path.slice(0, slash), name: path.slice(slash + 1) };
}
