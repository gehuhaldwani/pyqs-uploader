import { EMPTY_DETAILS, type PaperDetails } from '../naming/details';
import { MONTHS, type Subject } from '../naming/scheme';

/**
 * Reads what it can from the library's Google Drive names, such as
 * `MBA 404 FN2 BEHAVIOURAL FINANCE.pdf` in `2026/End Even Sem May-2026/MBA 4th Sem`.
 * It leaves out whatever isn't written down.
 */
export function parseLibraryName(name: string, folderPath: string): PaperDetails {
	const details: PaperDetails = { ...EMPTY_DETAILS, subjects: [] };
	const notes: string[] = [];
	const base = name
		.replace(/\.pdf$/i, '')
		.replace(/[_]+/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();

	details.subjects = findSubjects(base, notes);

	const fromFolder = findMonthYear(folderPath);
	const fromName = findMonthYear(base);
	details.year = fromName.year ?? fromFolder.year;
	details.month = fromName.month ?? fromFolder.month;
	if (fromName.month && fromFolder.month && fromName.month !== fromFolder.month) {
		details.month = null;
		notes.push(`The file name says ${label(fromName.month)}, its folder says ${label(fromFolder.month)}.`);
	}
	if (fromName.year && fromFolder.year && fromName.year !== fromFolder.year) {
		details.year = null;
		notes.push(`The file name says ${fromName.year}, its folder says ${fromFolder.year}.`);
	}

	details.type = findType(base) ?? findType(folderPath);
	details.back = /\bback\b/i.test(`${folderPath} ${base}`);
	details.set = /\bset[\s-]*([A-D])\b/i.exec(base)?.[1].toUpperCase() ?? '';
	if (notes.length) details.notes = notes;
	return details;
}

const label = (month: number) => MONTHS[month - 1].replace(/^./, (c) => c.toUpperCase());

// Words that can sit right before a three-digit number without being a subject code.
const NOT_A_CODE = new Set(['sem', 'set', 'paper', 'unit', 'part', 'and', 'of', 'the', 'code', ...MONTHS, 'sept', 'june', 'july']);

function findSubjects(base: string, notes: string[]): Subject[] {
	const subjects: Subject[] = [];
	const pattern = /(?<![A-Za-z0-9])([A-Za-z]{2,5})[\s-]*(\d{3}|\d{2}X|\dXX)(?!\d)\s*(AC|[A-Z]{1,3}\d)?(?![A-Za-z0-9])/gi;
	for (const match of base.matchAll(pattern)) {
		const letters = match[1].toLowerCase();
		if (NOT_A_CODE.has(letters)) continue;
		if (/x/i.test(match[2])) {
			notes.push(`The code is written as ${match[1].toUpperCase()} ${match[2].toUpperCase()}.`);
			continue;
		}
		const code = letters + match[2];
		if (subjects.some((s) => s.code === code)) continue;
		subjects.push({ code, specialization: (match[3] ?? '').toUpperCase() });
	}
	return subjects.slice(0, 6);
}

function findType(text: string): PaperDetails['type'] {
	// The innermost folder decides, so search from the end.
	for (const part of text.split('/').reverse()) {
		const mid = /\bmid(?![a-z]*dle)/i.test(part.replace(/_/g, ' '));
		const end = /\bend\b/i.test(part.replace(/_/g, ' '));
		if (mid !== end) return mid ? 'midsem' : 'endsem';
	}
	return null;
}

const MONTH_WORD = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*';

function findMonthYear(text: string): { month: number | null; year: number | null } {
	const parts = text.split('/').reverse();
	const clean = parts.map((p) => p.replace(/_/g, ' '));
	const toMonth = (word: string) => MONTHS.indexOf(word.slice(0, 3).toLowerCase() as (typeof MONTHS)[number]) + 1;
	for (const part of clean) {
		const both = new RegExp(`\\b${MONTH_WORD}[\\s.,-]*(20\\d\\d)\\b`, 'i').exec(part);
		if (both) return { month: toMonth(both[1]), year: Number(both[2]) };
	}
	let month: number | null = null;
	let year: number | null = null;
	for (const part of clean) {
		year ??= Number(/(?<!\d)(20\d\d)(?!\d)(?!\s*-\s*20)/.exec(part)?.[1]) || null;
		// `Mid Sep` and `End Dec` name a month. A lone word such as MAY in a title does not.
		const named = new RegExp(`\\b(?:mid|end|sem|semester)\\s+${MONTH_WORD}$`, 'i').exec(part.trim());
		if (named) month ??= toMonth(named[1]);
	}
	return { month, year };
}
