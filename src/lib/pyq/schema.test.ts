import { stringify } from 'devalue';
import { superValidate } from 'sveltekit-superforms';
import { zod as zod4 } from 'sveltekit-superforms/adapters/zod4';
import { describe, expect, test } from 'vitest';
import { pyqFilename, pyqSchema, STEP, stepSchemas, type PyqFields } from './schema';

const pdf = (size = 10) =>
	new File([new Uint8Array(size).fill(0x25)], 'scan.pdf', { type: 'application/pdf' });

const valid = (): PyqFields => ({
	folder: 'btech/CSE/sem 4/operating systems',
	file: pdf(),
	confirmed: true,
	subjects: [
		{ code: 'tcs401', specialization: '' },
		{ code: 'tbc401', specialization: 'F1' }
	],
	type: 'sessional',
	no: 2,
	back: false,
	year: 2025,
	month: 3,
	date: 14,
	set: 'A',
	contributor: { name: 'A Student', course: 'BTech', batch: 2027 },
	allowDuplicate: false
});

/** What the superforms client posts with `dataType: 'json'`: devalue JSON + files as separate parts. */
function asJsonFormData(data: PyqFields): FormData {
	const { file, ...rest } = data;
	const fd = new FormData();
	fd.append('__superform_json', stringify({ ...rest, file: undefined }));
	fd.append('__superform_file_file', file);
	return fd;
}

describe('superforms + pyqSchema (spike)', () => {
	test('defaults build without input', async () => {
		const form = await superValidate(zod4(pyqSchema));
		expect(form.valid).toBe(false);
		expect(form.data.subjects).toEqual([{ code: '', specialization: '' }]);
		expect(form.data.confirmed).toBe(false);
		expect(form.data.year).toBe(new Date().getFullYear());
		expect(form.data.no).toBeNull();
	});

	test('nested subjects + File survive the JSON-mode multipart body', async () => {
		const form = await superValidate(asJsonFormData(valid()), zod4(pyqSchema));
		expect(form.errors).toEqual({});
		expect(form.valid).toBe(true);
		expect(form.data.file).toBeInstanceOf(File);
		expect(form.data.file.size).toBe(10);
		expect(form.data.subjects[1]).toEqual({ code: 'tbc401', specialization: 'F1' });
		expect(pyqFilename(form.data)).toBe('tcs401_tbc401_F1_sessional_2_2025_mar_14_setA.pdf');
	});

	test('missing file is an error on `file`', async () => {
		const fd = asJsonFormData(valid());
		fd.delete('__superform_file_file');
		const form = await superValidate(fd, zod4(pyqSchema));
		expect(form.valid).toBe(false);
		expect(form.errors.file).toBeDefined();
	});

	test('oversized and non-PDF files are rejected', async () => {
		const big = { ...valid(), file: new File([new Uint8Array(25 * 1024 * 1024 + 1)], 'x.pdf') };
		expect((await superValidate(asJsonFormData(big), zod4(pyqSchema))).errors.file).toBeDefined();
		const png = { ...valid(), file: new File(['x'], 'x.png', { type: 'image/png' }) };
		expect((await superValidate(asJsonFormData(png), zod4(pyqSchema))).errors.file).toBeDefined();
	});

	test('bad subject codes are errors on the array item', async () => {
		const data = { ...valid(), subjects: [{ code: 'TCS 401', specialization: 'f1' }] };
		const form = await superValidate(asJsonFormData(data), zod4(pyqSchema));
		expect(form.errors.subjects?.[0]?.code).toBeDefined();
		expect(form.errors.subjects?.[0]?.specialization).toBeDefined();
	});

	test('an empty subject code shows one error, not two', async () => {
		const data = { ...valid(), subjects: [{ code: '', specialization: '' }] };
		const form = await superValidate(asJsonFormData(data), zod4(pyqSchema));
		expect(form.errors.subjects?.[0]?.code).toEqual(['Enter the subject code.']);
	});

	test('path traversal in folder is rejected', async () => {
		const form = await superValidate(asJsonFormData({ ...valid(), folder: 'btech/../.github' }), zod4(pyqSchema));
		expect(form.errors.folder).toBeDefined();
	});
});

describe('stepSchemas', () => {
	test('exam step catches impossible dates and date without month', () => {
		const exam = { type: 'midsem', no: null, back: false, year: 2025, set: '' } as const;
		expect(stepSchemas[STEP.exam].safeParse({ ...exam, month: 2, date: 30 }).success).toBe(false);
		expect(stepSchemas[STEP.exam].safeParse({ ...exam, month: null, date: 3 }).success).toBe(false);
		expect(stepSchemas[STEP.exam].safeParse({ ...exam, month: 2, date: 28 }).success).toBe(true);
		expect(stepSchemas[STEP.exam].safeParse({ ...exam, year: new Date().getFullYear() + 1, month: null, date: null }).success).toBe(false);
	});

	test('upload step needs confirmation', () => {
		const upload = { file: pdf(), confirmed: false };
		expect(stepSchemas[STEP.upload].safeParse(upload).success).toBe(false);
		expect(stepSchemas[STEP.upload].safeParse({ ...upload, confirmed: true }).success).toBe(true);
	});

	test('folder step only needs a safe folder', () => {
		expect(stepSchemas[STEP.folder].safeParse({ folder: 'bca/sem 5' }).success).toBe(true);
		expect(stepSchemas[STEP.folder].safeParse({ folder: '' }).success).toBe(false);
		expect(stepSchemas[STEP.folder].safeParse({ folder: 'bca/../.github' }).success).toBe(false);
	});

	test('steps are numbered 1–6 in order', () => {
		expect(Object.values(STEP)).toEqual([1, 2, 3, 4, 5, 6]);
		expect(Object.keys(stepSchemas).map(Number)).toEqual([1, 2, 3, 4, 5, 6]);
	});

	test('credits are optional', () => {
		expect(stepSchemas[STEP.credits].safeParse({ contributor: { name: '', course: '', batch: null } }).success).toBe(true);
	});
});
