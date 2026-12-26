import { describe, expect, test } from 'bun:test';
import { z } from 'zod';
import { readJobJson, readJson } from '../src/http';
import { type PyqFields, pyqFilename, pyqSchema, STEP, stepSchemas } from '../src/naming/schema';

const pdf = (size = 10) => new File([new Uint8Array(size).fill(0x25)], 'scan.pdf', { type: 'application/pdf' });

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

describe('pyqSchema', () => {
	const errorsAt = (data: unknown, path: string) =>
		(pyqSchema.safeParse(data).error?.issues ?? []).filter((i) => i.path.join('.') === path).map((i) => i.message);

	test('accepts a complete upload and names the file', () => {
		const result = pyqSchema.safeParse(valid());
		expect(result.error).toBeUndefined();
		expect(pyqFilename(valid())).toBe('tcs401_tbc401_F1_sessional_2_2025_mar_14_setA.pdf');
	});

	test('a missing file is an error on `file`', () => {
		expect(errorsAt({ ...valid(), file: undefined }, 'file')).not.toBeEmpty();
	});

	test('oversized and non-PDF files are rejected', () => {
		const big = new File([new Uint8Array(25 * 1024 * 1024 + 1)], 'x.pdf');
		expect(errorsAt({ ...valid(), file: big }, 'file')).not.toBeEmpty();
		const png = new File(['x'], 'x.png', { type: 'image/png' });
		expect(errorsAt({ ...valid(), file: png }, 'file')).not.toBeEmpty();
	});

	test('bad subject codes are errors on the array item', () => {
		const data = { ...valid(), subjects: [{ code: 'TCS 401', specialization: 'f1' }] };
		expect(errorsAt(data, 'subjects.0.code')).not.toBeEmpty();
		expect(errorsAt(data, 'subjects.0.specialization')).not.toBeEmpty();
	});

	test('an empty subject code shows one error, not two', () => {
		const data = { ...valid(), subjects: [{ code: '', specialization: '' }] };
		expect(errorsAt(data, 'subjects.0.code')).toEqual(['Enter the subject code.']);
	});

	test('path traversal in folder is rejected', () => {
		expect(errorsAt({ ...valid(), folder: 'btech/../.github' }, 'folder')).not.toBeEmpty();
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

test('limits subject fields, sets and the whole name', () => {
	for (const subject of [
		{ code: 'a'.repeat(21), specialization: '' },
		{ code: 'abc', specialization: 'X'.repeat(21) }
	]) {
		expect(stepSchemas[STEP.subjects].safeParse({ subjects: [subject] }).success).toBe(false);
	}
	expect(pyqSchema.safeParse({ ...valid(), set: 'A'.repeat(11) }).success).toBe(false);
	expect(pyqSchema.safeParse({ ...valid(), subjects: Array(6).fill({ code: 'a'.repeat(20), specialization: 'X'.repeat(20) }) }).success).toBe(false);
});
test('public requests count actual UTF-8 bytes and jobs can send large trees', async () => {
	const value = '\u00e9'.repeat(40000);
	const request = () => new Request('https://test', { method: 'POST', headers: { 'content-length': '1' }, body: JSON.stringify(value) });
	await expect(readJson(request(), z.string())).rejects.toMatchObject({ status: 413 });
	expect(await readJobJson(request(), z.string())).toBe(value);
});
