import { expect, test } from 'bun:test';
import type { ExamGroup } from '@pyqs/core/matching/group';
import { PILE_NAMES, pileOf, viewGroups } from '../src/lib/filters';

const group = (sources: string[], rest: Partial<ExamGroup> = {}) =>
	({
		id: sources.join(),
		candidates: sources.map((source) => ({
			source,
			original_name: 'x.pdf',
			folder: null,
			source_path: null,
			details: { subjects: [{ code: 'tcs101' }] }
		})),
		archive: [],
		missing: [],
		...rest
	}) as unknown as ExamGroup;
const copy = [{ path: 'a.pdf' }] as ExamGroup['archive'];

test('each exam goes to the pile for the decision it needs', () => {
	expect(pileOf(group(['drive']))).toBe('new');
	expect(pileOf(group(['drive'], { archive: copy }))).toBe('have');
	expect(pileOf(group(['drive'], { archive: copy, missing: ['year'] }))).toBe('details');
	expect(pileOf(group(['drive', 'upload'], { archive: copy }))).toBe('students');
	expect(pileOf(group(['github_pr'], { missing: ['year'] }))).toBe('students');
});

test('the piles together hold every exam once', () => {
	const all = [group(['drive']), group(['upload']), group(['drive'], { archive: copy }), group(['drive'], { missing: ['year'] })];
	expect(PILE_NAMES.flatMap((pile) => viewGroups(all, { pile, search: '' }))).toHaveLength(all.length);
	expect(viewGroups(all, { pile: 'all', search: 'TCS101 x.pdf' })).toHaveLength(all.length);
	expect(viewGroups(all, { pile: 'all', search: 'tma' })).toHaveLength(0);
});
