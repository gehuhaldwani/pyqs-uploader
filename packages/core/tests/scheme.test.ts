import { describe, expect, test } from 'bun:test';
import { buildPyqName, isValidPyqName, normalizeSubjectCode, type PyqName, parsePyqName, parseUploadedFilename } from '../src/naming/scheme';
import { REAL_NAMES } from './fixtures/names';

const base: PyqName = {
	subjects: [{ code: 'tcs101', specialization: '' }],
	type: 'midsem',
	no: null,
	back: false,
	year: 2023,
	month: null,
	date: null,
	set: ''
};

describe('parsePyqName / buildPyqName', () => {
	test.each(REAL_NAMES)('round-trips real name %s', (name) => {
		const parsed = parsePyqName(name);
		expect(parsed).not.toBeNull();
		expect(buildPyqName(parsed as PyqName)).toBe(name);
	});

	test('rejects names the site skips', () => {
		for (const name of ['26bsh102_midsem_2026_sep', 'tee_midsem_2026_sep', 'mcs143_midem_2026_sep']) {
			expect(parsePyqName(name)).toBeNull();
		}
	});

	test('builds the documented examples', () => {
		expect(buildPyqName(base)).toBe('tcs101_midsem_2023');
		expect(buildPyqName({ ...base, type: 'endsem', back: true, month: 6, set: 'A' })).toBe('tcs101_endsem_back_2023_jun_setA');
		expect(
			buildPyqName({
				...base,
				subjects: [{ code: 'bba101', specialization: 'F1' }],
				month: 4
			})
		).toBe('bba101_F1_midsem_2023_apr');
		expect(
			buildPyqName({
				...base,
				subjects: [
					{ code: 'bp105', specialization: 'T' },
					{ code: 'bp106', specialization: '' }
				],
				type: 'sessional',
				no: 2,
				year: 2025,
				month: 11,
				date: 5
			})
		).toBe('bp105_T_bp106_sessional_2_2025_nov_5');
	});

	test('built names with bad parts are invalid', () => {
		expect(isValidPyqName(buildPyqName({ ...base, subjects: [{ code: 'TCS101', specialization: '' }] }))).toBe(false);
		expect(isValidPyqName(buildPyqName({ ...base, subjects: [] }))).toBe(false);
		expect(isValidPyqName(buildPyqName({ ...base, year: 1999 }))).toBe(false);
		expect(isValidPyqName(buildPyqName({ ...base, set: 'a' }))).toBe(false);
	});
});

describe('normalizeSubjectCode', () => {
	test('lowercases letters+digits codes, keeps mixed codes', () => {
		expect(normalizeSubjectCode(' TCS 101 ')).toBe('tcs101');
		expect(normalizeSubjectCode('Bp105')).toBe('bp105');
		expect(normalizeSubjectCode('bjmcVA2')).toBe('bjmcVA2');
	});
});

describe('parseUploadedFilename', () => {
	test.each(REAL_NAMES)('accepts real name %s.pdf', (name) => {
		const parsed = parseUploadedFilename(`${name}.pdf`);
		expect(parsed).not.toBeNull();
		expect(isValidPyqName(buildPyqName(parsed as PyqName))).toBe(true);
	});

	test.each([
		['TCS101_Midsem_2023.PDF', 'tcs101_midsem_2023'],
		['tcs101-endsem-back-2024-December-setb.pdf', 'tcs101_endsem_back_2024_dec_setB'],
		['BBA504 m1 endsem 2023 jan.pdf', 'bba504_M1_endsem_2023_jan'],
		['bp203_t_sessional_1_2025_mar.pdf', 'bp203_T_sessional_1_2025_mar'],
		['tbc101_tbi101_midsem_2022_nov_14.pdf', 'tbc101_tbi101_midsem_2022_nov_14']
	])('normalizes %s', (input, expected) => {
		expect(buildPyqName(parseUploadedFilename(input) as PyqName)).toBe(expected);
	});

	test.each(['scan_0001.pdf', 'IMG-20240101.pdf', 'tcs 604 (4).pdf', 'midsem_2023.pdf', 'tcs101_midsem.pdf'])('gives up on %s', (input) => {
		expect(parseUploadedFilename(input)).toBeNull();
	});
});
