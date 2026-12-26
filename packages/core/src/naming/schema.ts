import { z } from 'zod';
import { MAX_FILE_BYTES } from '../limits';
import { MAX_CODE, MAX_FILENAME, MAX_SET } from './details';
import { isSafeFolder } from './path';
import { buildPyqName, daysInMonth, EXAM_TYPES, isValidPyqName, type PyqName, SUBJECT_CODE_PATTERN, UPPER_CODE_PATTERN } from './scheme';

export const MAX_FILE_SIZE = MAX_FILE_BYTES;
export const MIN_YEAR = 2000;
const currentYear = () => new Date().getFullYear();

const subjectSchema = z.object({
	code: z
		.string()
		.trim()
		.min(1, { error: 'Enter the subject code.', abort: true })
		.max(MAX_CODE, 'Use at most 20 characters for the subject code.')
		.regex(SUBJECT_CODE_PATTERN, 'Use the code as printed, e.g. tcs101 or bjmcVA2.'),
	specialization: z
		.string()
		.trim()
		.max(MAX_CODE, 'Use at most 20 characters for the specialization.')
		.regex(UPPER_CODE_PATTERN, 'Capital letters or digits only, e.g. F1, M2, ACCA.')
		.or(z.literal(''))
});

/** Every field of the wizard, without cross-field checks (so steps can `.pick()` from it). */
export const pyqFields = z.object({
	// Folder step
	folder: z.string().refine(isSafeFolder, 'Pick the folder this paper belongs in.'),

	// Upload step
	file: z
		.instanceof(File, { message: 'Choose a PDF to upload.' })
		.refine((f) => f.size > 0, 'This file is empty.')
		.refine((f) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf'), 'Only PDF files can be uploaded.')
		.refine((f) => f.size <= MAX_FILE_SIZE, 'The PDF must be 25 MB or smaller.'),
	confirmed: z.boolean().refine((v) => v, 'Check the pages, then confirm.'),

	// Subjects step
	subjects: z
		.array(subjectSchema)
		.min(1, 'Add at least one subject.')
		.max(6, 'At most 6 subjects.')
		.default([{ code: '', specialization: '' }]),

	// Exam step
	type: z.enum(EXAM_TYPES),
	no: z
		.number({ error: 'Enter a single digit, e.g. 1 or 2.' })
		.int('Enter a single digit, e.g. 1 or 2.')
		.min(1, 'Enter a single digit, e.g. 1 or 2.')
		.max(9, 'Enter a single digit, e.g. 1 or 2.')
		.nullable(),
	back: z.boolean(),
	year: z
		.number({ error: 'Enter the year, e.g. 2024.' })
		.int('Enter the year, e.g. 2024.')
		.min(MIN_YEAR, `Papers from ${MIN_YEAR} onwards only.`)
		.max(2099, 'Enter the year, e.g. 2024.')
		.default(currentYear),
	month: z.number().int().min(1).max(12).nullable(),
	// The upper bound depends on the month; checkDate() handles it.
	date: z.number({ error: 'Enter the day of the month.' }).int('Enter the day of the month.').min(1, 'Enter the day of the month.').nullable(),
	set: z
		.string()
		.trim()
		.max(MAX_SET, 'Use at most 10 characters for the set.')
		.regex(UPPER_CODE_PATTERN, 'Capital letters or digits only, e.g. A or B.')
		.or(z.literal('')),

	// Credits step (optional)
	contributor: z.object({
		name: z.string().trim().max(80),
		course: z.string().trim().max(40),
		batch: z
			.number({ error: 'Enter your passout year, e.g. 2027.' })
			.int('Enter your passout year, e.g. 2027.')
			.min(MIN_YEAR, 'Enter your passout year, e.g. 2027.')
			.max(2100, 'Enter your passout year, e.g. 2027.')
			.nullable()
	}),

	// Review step
	allowDuplicate: z.boolean()
});

export type PyqFields = z.infer<typeof pyqFields>;

type ExamFields = Pick<PyqFields, 'year' | 'month' | 'date'>;

function checkDate(data: ExamFields, ctx: z.RefinementCtx) {
	if (data.year > currentYear()) {
		ctx.addIssue({ code: 'custom', path: ['year'], message: "That year hasn't happened yet." });
	}
	if (data.date !== null) {
		if (data.month === null) {
			ctx.addIssue({ code: 'custom', path: ['month'], message: 'Pick the month for this date.' });
		} else if (data.date > daysInMonth(data.year, data.month)) {
			// Also catches 32+.
			ctx.addIssue({ code: 'custom', path: ['date'], message: "That month doesn't have that day." });
		}
	}
}

export function toPyqName(data: Pick<PyqFields, 'subjects' | 'type' | 'no' | 'back' | 'year' | 'month' | 'date' | 'set'>): PyqName {
	return {
		subjects: data.subjects,
		type: data.type,
		no: data.no,
		back: data.back,
		year: data.year,
		month: data.month,
		date: data.date,
		set: data.set
	};
}

/** File name including `.pdf`. */
export function pyqFilename(data: Parameters<typeof toPyqName>[0]): string {
	return `${buildPyqName(toPyqName(data))}.pdf`;
}

/** The full schema used for the final submit, on the client and the server. */
export const pyqSchema = pyqFields.superRefine((data, ctx) => {
	checkDate(data, ctx);
	if (pyqFilename(data).length > MAX_FILENAME)
		ctx.addIssue({ code: 'custom', path: ['subjects'], message: 'The file name is too long. Shorten the subject details.' });
	else if (!isValidPyqName(buildPyqName(toPyqName(data)))) {
		ctx.addIssue({
			code: 'custom',
			path: ['subjects'],
			message: "These details don't make a valid file name. Check the subject codes."
		});
	}
});

/** What the browser sends before the file itself. */
export const submissionSchema = pyqFields
	.omit({ file: true, confirmed: true, allowDuplicate: true })
	.extend({
		originalName: z.string().min(1).max(300),
		size: z.number().int().positive(),
		turnstile: z.string().max(4000)
	})
	.superRefine((data, ctx) => {
		checkDate(data, ctx);
		if (pyqFilename(data).length > MAX_FILENAME)
			ctx.addIssue({ code: 'custom', path: ['subjects'], message: 'The file name is too long. Shorten the subject details.' });
		else if (!isValidPyqName(buildPyqName(toPyqName(data)))) {
			ctx.addIssue({ code: 'custom', path: ['subjects'], message: "These details don't make a valid file name." });
		}
	});

export type SubmissionInput = z.infer<typeof submissionSchema>;

/** Wizard steps by name. Use these instead of bare numbers so reordering stays a one-line change. */
export const STEP = {
	folder: 1,
	upload: 2,
	subjects: 3,
	exam: 4,
	credits: 5,
	review: 6
} as const;

/** Fields checked before leaving each step. */
export const stepSchemas = {
	[STEP.folder]: pyqFields.pick({ folder: true }),
	[STEP.upload]: pyqFields.pick({ file: true, confirmed: true }),
	[STEP.subjects]: pyqFields.pick({ subjects: true }),
	[STEP.exam]: pyqFields.pick({ type: true, no: true, back: true, year: true, month: true, date: true, set: true }).superRefine(checkDate),
	[STEP.credits]: pyqFields.pick({ contributor: true }),
	[STEP.review]: pyqSchema
} as const;

export type Step = keyof typeof stepSchemas;
export const FIRST_STEP: Step = STEP.folder;
export const LAST_STEP: Step = STEP.review;
/** All steps in order. */
export const STEP_NUMBERS = Object.values(STEP) as Step[];

export const STEPS: { step: Step; title: string }[] = [
	{ step: STEP.folder, title: 'Folder' },
	{ step: STEP.upload, title: 'Upload' },
	{ step: STEP.subjects, title: 'Subject' },
	{ step: STEP.exam, title: 'Exam' },
	{ step: STEP.credits, title: 'Credits' },
	{ step: STEP.review, title: 'Review' }
];
