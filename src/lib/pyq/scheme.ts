/**
 * The PYQ file naming scheme, kept in step with the pyqs site's `src/lib/pyqs.ts`
 * (gh-pages branch of gehuhaldwani/pyqs):
 *
 *   subject[_SPECIALIZATION]..._type[_number][_back]_year[_month][_date][_setX].pdf
 *
 * This module is pure TypeScript so the client, the server and the tests share it.
 */

export const MONTHS = [
	'jan',
	'feb',
	'mar',
	'apr',
	'may',
	'jun',
	'jul',
	'aug',
	'sep',
	'oct',
	'nov',
	'dec'
] as const;

export type Month = (typeof MONTHS)[number];

export const EXAM_TYPES = ['midsem', 'endsem', 'sessional'] as const;

export type ExamType = (typeof EXAM_TYPES)[number];

export const EXAM_TYPE_LABELS: Record<ExamType, string> = {
	midsem: 'Mid Sem',
	endsem: 'End Sem',
	sessional: 'Sessional'
};

/** Copied verbatim from the site. Takes a file name without `.pdf`. */
export const PYQ_NAME_PATTERN =
	/^(?<subjects>(?:(?:[a-z]+[A-Z0-9]+)_(?:(?:[A-Z0-9]+)_)?)+)(?<type>(?:midsem)|(?:endsem)|(?:sessional))_(?:(?<no>[0-9])_)?(?:(?<back>back)_)?(?<year>20[0-9]{2})(?:_(?<month>(?:jan)|(?:feb)|(?:mar)|(?:apr)|(?:may)|(?:jun)|(?:jul)|(?:aug)|(?:sep)|(?:oct)|(?:nov)|(?:dec)))?(?:_(?<date>[0-9]{1,2}))?(?:_set(?<set>[A-Z0-9]+))?$/;

/** A subject code as the site expects it: lowercase letters, then digits or capitals (tcs101, bjmcVA2). */
export const SUBJECT_CODE_PATTERN = /^[a-z]+[A-Z0-9]+$/;
/** Specialization and set: capitals or digits (F1, ACCA, II, 201). */
export const UPPER_CODE_PATTERN = /^[A-Z0-9]+$/;

export interface Subject {
	code: string;
	/** Empty string when there is none. */
	specialization: string;
}

export interface PyqName {
	subjects: Subject[];
	type: ExamType;
	/** Exam number such as sessional 1 / 2, or null. */
	no: number | null;
	back: boolean;
	year: number;
	/** 1–12, or null when unknown. */
	month: number | null;
	/** Day of month, or null when unknown. */
	date: number | null;
	/** Empty string when there is none. */
	set: string;
}

/** Strict parse, identical to the site's parser (except subject order is kept as written). */
export function parsePyqName(name: string): PyqName | null {
	const groups = PYQ_NAME_PATTERN.exec(name)?.groups;
	if (!groups) return null;

	const subjects = (groups.subjects.match(/[a-z]+[A-Z0-9]+_(?:[A-Z0-9]+_)?/g) ?? []).map(
		(part) => {
			const [code, specialization] = part.split('_');
			return { code, specialization: specialization ?? '' };
		}
	);

	return {
		subjects,
		type: groups.type as ExamType,
		no: groups.no ? Number.parseInt(groups.no, 10) : null,
		back: groups.back !== undefined,
		year: Number.parseInt(groups.year, 10),
		month: groups.month ? MONTHS.indexOf(groups.month as Month) + 1 : null,
		date: groups.date ? Number.parseInt(groups.date, 10) : null,
		set: groups.set ?? ''
	};
}

/** Builds the file name without `.pdf`. The result is not guaranteed valid: check with `isValidPyqName`. */
export function buildPyqName(p: PyqName): string {
	const parts: string[] = [];
	for (const { code, specialization } of p.subjects) {
		parts.push(code);
		if (specialization) parts.push(specialization);
	}
	parts.push(p.type);
	if (p.no !== null) parts.push(String(p.no));
	if (p.back) parts.push('back');
	parts.push(String(p.year));
	if (p.month !== null) parts.push(MONTHS[p.month - 1]);
	if (p.date !== null) parts.push(String(p.date));
	if (p.set) parts.push(`set${p.set}`);
	return parts.join('_');
}

export function isValidPyqName(name: string): boolean {
	return PYQ_NAME_PATTERN.test(name);
}

/** `tcs101`, `TCS101`, ` Tcs 101 ` → `tcs101`. Mixed codes such as `bjmcVA2` are kept as typed. */
export function normalizeSubjectCode(input: string): string {
	const s = input.replace(/\s+/g, '');
	if (SUBJECT_CODE_PATTERN.test(s)) return s;
	return /^[a-zA-Z]+[0-9]+$/.test(s) ? s.toLowerCase() : s;
}

/** Specializations and sets are uppercase. */
export function normalizeUpperCode(input: string): string {
	return input.replace(/\s+/g, '').toUpperCase();
}

const TYPE_TOKEN = /^(midsem|endsem|sessional)$/i;
const SUBJECT_TOKEN = /^[a-zA-Z]+[0-9][a-zA-Z0-9]*$|^[a-z]+[A-Z0-9]+$/;

/**
 * Forgiving parse for prefilling the form from whatever name a student's file has
 * (`TCS101_Midsem_2023.PDF`, `tcs101-endsem-2024-dec.pdf`). Returns null when it can't
 * make sense of it. The result is normalized, so `buildPyqName` produces a valid name
 * for anything this accepts.
 */
export function parseUploadedFilename(filename: string): PyqName | null {
	const base = filename.replace(/\.pdf$/i, '').trim();
	const strict = parsePyqName(base);
	if (strict) return normalizePyqName(strict);

	const tokens = base.split(/[_\-\s]+/).filter(Boolean);
	const typeIndex = tokens.findIndex((t) => TYPE_TOKEN.test(t));
	if (typeIndex < 1) return null;

	// Subjects: a subject-looking token starts a subject; a short token after it is its specialization.
	const subjects: Subject[] = [];
	for (const token of tokens.slice(0, typeIndex)) {
		const last = subjects.at(-1);
		const looksLikeSubject = SUBJECT_TOKEN.test(token) && token.length >= 4;
		if (looksLikeSubject || !last) {
			if (!SUBJECT_TOKEN.test(token)) return null;
			subjects.push({ code: normalizeSubjectCode(token), specialization: '' });
		} else if (!last.specialization && /^[a-zA-Z0-9]+$/.test(token)) {
			last.specialization = normalizeUpperCode(token);
		} else {
			return null;
		}
	}

	const rest = tokens.slice(typeIndex + 1);
	let i = 0;
	const result: PyqName = {
		subjects,
		type: tokens[typeIndex].toLowerCase() as ExamType,
		no: null,
		back: false,
		year: 0,
		month: null,
		date: null,
		set: ''
	};

	if (/^[0-9]$/.test(rest[i] ?? '')) result.no = Number(rest[i++]);
	if (/^back$/i.test(rest[i] ?? '')) {
		result.back = true;
		i++;
	}
	if (!/^20[0-9]{2}$/.test(rest[i] ?? '')) return null;
	result.year = Number(rest[i++]);

	const month = MONTHS.indexOf((rest[i] ?? '').slice(0, 3).toLowerCase() as Month);
	if (month >= 0 && /^[a-z]+$/i.test(rest[i])) {
		result.month = month + 1;
		i++;
	}
	if (/^[0-9]{1,2}$/.test(rest[i] ?? '')) result.date = Number(rest[i++]);
	const set = /^set([a-zA-Z0-9]+)$/i.exec(rest[i] ?? '');
	if (set) {
		result.set = normalizeUpperCode(set[1]);
		i++;
	}
	if (i !== rest.length) return null;

	return isValidPyqName(buildPyqName(result)) ? result : null;
}

function normalizePyqName(p: PyqName): PyqName {
	return {
		...p,
		subjects: p.subjects.map((s) => ({
			code: normalizeSubjectCode(s.code),
			specialization: normalizeUpperCode(s.specialization)
		})),
		set: normalizeUpperCode(p.set)
	};
}

export function daysInMonth(year: number, month: number): number {
	return new Date(Date.UTC(year, month, 0)).getUTCDate();
}
