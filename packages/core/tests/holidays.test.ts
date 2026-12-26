import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { dateWarning } from '../src/naming/holidays';
import { parsePyqName } from '../src/naming/scheme';

const on = (year: number | null, month: number | null, date: number | null) => dateWarning({ year, month, date });

describe('dateWarning', () => {
	test.each([
		[2023, 6, 18, '18 Jun 2023 is a Sunday.'],
		[2026, 5, 24, '24 May 2026 is a Sunday.'],
		[2026, 3, 4, '4 Mar 2026 is a public holiday (Holi).'],
		[2025, 10, 20, '20 Oct 2025 is a public holiday (Diwali).'],
		[2026, 11, 8, '8 Nov 2026 is a public holiday (Diwali).'],
		[2019, 8, 15, '15 Aug 2019 is a public holiday (Independence Day).'],
		[2040, 1, 26, '26 Jan 2040 is a public holiday (Republic Day).']
	])('warns about %p-%p-%p', (year, month, date, text) => {
		expect(on(year, month, date)).toBe(text);
	});

	test('says nothing about working days, unknown days and days that do not exist', () => {
		expect(on(2026, 5, 22)).toBeNull();
		expect(on(2026, 5, null)).toBeNull();
		expect(on(2026, null, 24)).toBeNull();
		expect(on(null, 5, 24)).toBeNull();
		expect(on(2026, 2, 31)).toBeNull();
	});

	test('rarely fires for papers already in the archive', () => {
		const paths = readFileSync(new URL('./fixtures/archive-paths.txt', import.meta.url), 'utf8').split(/\r?\n/);
		const names = paths.map((p) => parsePyqName(p.replace(/^.*\//, '').replace(/\.pdf$/, ''))).filter((n) => n?.date);
		const warnings = names.map((n) => n && dateWarning(n)).filter(Boolean);
		expect(names.length).toBeGreaterThan(100);
		expect(warnings.filter((w) => w?.includes('holiday'))).toEqual([]);
		expect(warnings.length).toBeLessThan(5);
	});
});
