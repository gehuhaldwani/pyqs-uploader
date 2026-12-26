import { describe, expect, test } from 'bun:test';
import { type ArchiveCopy, archiveCopy, type Candidate, groupExams, isBeforeCutoff } from '../src/matching/group';
import {
	addsDate,
	archiveKeys,
	compareDetails,
	describeSameExam,
	examKeys,
	fillDate,
	isSameExam,
	mergeDetails,
	parseLoosely
} from '../src/matching/keys';
import { parseLibraryName } from '../src/matching/library';
import { indexArchive, suggestFolder } from '../src/matching/suggest';
import { missingDetails, type PaperDetails, splitPath, targetPath } from '../src/naming/details';

const lines = async (name: string) => (await Bun.file(new URL(`./fixtures/${name}`, import.meta.url)).text()).trim().split('\n');
const archivePaths = await lines('archive-paths.txt');
const prs = (await lines('open-prs.tsv')).map((line) => {
	const [number, path] = line.split('\t');
	return { number: Number(number), path };
});
const drive = await lines('drive-2026.txt');

const read = (name: string) => parseLoosely(name) as PaperDetails;

function candidate(id: string, name: string, source: Candidate['source'] = 'github_pr', created_at = 1): Candidate {
	return {
		id,
		source,
		source_ref: id,
		source_path: null,
		folder: 'x',
		details: read(name),
		pages: null,
		original_name: name,
		size: 1,
		contributor: null,
		claimed_by: null,
		claimed_until: null,
		created_at
	};
}

describe('the 51 open pull requests', () => {
	const byKey = new Map<string, string[]>();
	for (const path of archivePaths) for (const key of archiveKeys(path)) byKey.set(key, [...(byKey.get(key) ?? []), path]);
	const found = prs.map((pr) => {
		const details = parseLoosely(splitPath(pr.path).name);
		return { ...pr, details, archive: [...new Set((details ? examKeys(details) : []).flatMap((k) => byKey.get(k) ?? []))] };
	});

	test('every name can be read', () => {
		expect(found.filter((f) => !f.details).map((f) => f.path)).toEqual([]);
	});

	test('13 match a paper in the archive', () => {
		expect(found.filter((f) => f.archive.length).length).toBe(13);
	});

	test('names whose code has no letters are flagged', () => {
		const incomplete = found.filter((f) => missingDetails(f.details as PaperDetails).includes('full subject code'));
		expect(incomplete.map((f) => f.number).sort()).toEqual([168, 173, 205, 210]);
	});

	test('repeats of one paper become one group', () => {
		const groups = groupExams(
			found.map((f) => candidate(String(f.number), splitPath(f.path).name)),
			[]
		);
		const sizes = groups.map((g) => g.candidates.length);
		expect(sizes.reduce((a, b) => a + b)).toBe(51);
		const maths = groups.find((g) => g.candidates.some((c) => c.original_name.startsWith('tma101')));
		expect(maths?.candidates).toHaveLength(3);
	});
});

describe('exam keys', () => {
	test('a second code written as a specialization counts', () => {
		expect(examKeys(read('tbl102_TBD102_endsem_2026_nov_11.pdf'))).toEqual(['tbl102|endsem|2026', 'tbd102|endsem|2026']);
		expect(examKeys(read('tbc401_F1_endsem_2026.pdf'))).toEqual(['tbc401|endsem|2026']);
	});

	test('incomplete details have no key', () => {
		expect(examKeys(read('302_endsem_2026_dec.pdf'))).toEqual([]);
	});
});

describe('grouping', () => {
	const file = (path: string): ArchiveCopy => archiveCopy({ path, blob_sha: 'a', size: 1 });
	const match = (submission_id: string, path: string) => ({ submission_id, path, blob_sha: 'a', size: 1 });

	test('sessional 1 and 2 stay apart', () => {
		const groups = groupExams([candidate('a', 'bp105_sessional_1_2026.pdf'), candidate('b', 'bp105_sessional_2_2026.pdf')], []);
		expect(groups).toHaveLength(2);
	});

	test('mid sem 1 and 2 stay apart, and neither takes the date of the other', () => {
		const [one, two] = ['tcs101_midsem_1_2026_sep_3.pdf', 'tcs101_midsem_2_2026.pdf'];
		expect(groupExams([candidate('a', one), candidate('b', two)], [])).toHaveLength(2);
		expect(fillDate(read(two), read(one))).toEqual(read(two));
	});

	test('a sessional 2 paper is never matched with sessional 1', () => {
		const one = 'b pharm/sem 1/bp101_T_sessional_1_2025_sep.pdf';
		const two = 'b pharm/sem 1/bp101_T_sessional_2_2025_oct.pdf';
		for (const name of ['bp101_T_sessional_2_2025_oct.pdf', 'bp101_T_sessional_2_2025.pdf']) {
			const [group] = groupExams([candidate('a', name)], [match('a', one), match('a', two)]);
			expect(group.archive.map((a) => a.path)).toEqual([two]);
			expect(mergeDetails(group.archive[0].details as PaperDetails, read(name)).no).toBe(2);
		}
		const [fresh] = groupExams([candidate('a', 'bp101_T_sessional_2_2025_oct.pdf')], [match('a', one)]);
		expect(fresh).toMatchObject({ archive: [], suggestion: 'add' });
		const [unknown] = groupExams([candidate('a', 'bp101_T_sessional_2025.pdf')], [match('a', one), match('a', two)]);
		expect(unknown.archive).toHaveLength(2);
		expect(isSameExam(one, read('bp101_T_sessional_2_2025_oct.pdf'))).toBe(false);
		expect(describeSameExam(read('bp101_sessional_1_2025.pdf'), read('bp101_sessional_2_2025.pdf'))).toBe(false);
		expect(mergeDetails(read('bp101_sessional_1_2025.pdf'), read('bp101_sessional_2_2025.pdf')).no).toBe(2);
	});

	test('the archive copy from the same month comes first', () => {
		const copies = ['sep', 'nov'].map((m) => match('a', `x/bp104_T_sessional_1_2025_${m}.pdf`));
		const [group] = groupExams([candidate('a', 'bp104_T_sessional_1_2025_sep.pdf')], copies);
		expect(group.archive[0].path).toEndWith('sep.pdf');
	});

	test('a paper with two codes joins both exams', () => {
		const groups = groupExams(
			[candidate('a', 'tbc302_midsem_2026.pdf'), candidate('b', 'tbd302_midsem_2026.pdf'), candidate('c', 'tbc302_tbd302_midsem_2026.pdf')],
			[]
		);
		expect(groups).toHaveLength(1);
	});

	test('library scans come first', () => {
		const [group] = groupExams([candidate('a', 'tcs101_midsem_2026_sep_3.pdf'), candidate('b', 'tcs101_midsem_2026_sep.pdf', 'drive', 9)], []);
		expect(group.candidates[0].id).toBe('b');
	});

	test('suggests using the date when only the archive lacks it', () => {
		const path = 'x/tcs704_midsem_2026_sep.pdf';
		expect(groupExams([candidate('a', 'tcs704_midsem_2026_sep_28.pdf')], [match('a', path)])[0].suggestion).toBe('use_details');
		expect(groupExams([candidate('a', 'tcs704_midsem_2026_sep.pdf')], [match('a', path)])[0].suggestion).toBe('compare');
		expect(groupExams([candidate('a', 'tcs704_midsem_2026_sep.pdf')], [])[0].suggestion).toBe('add');
		expect(groupExams([candidate('a', '302_endsem_2026.pdf')], [])[0].suggestion).toBe('fill_in');
	});

	test('differences and merged details', () => {
		const archive = file('x/tcs704_midsem_2026_sep.pdf').details as PaperDetails;
		const dated = read('tcs704_midsem_2026_sep_28.pdf');
		const other = read('tcs704_midsem_back_2026_oct_3.pdf');
		expect(addsDate(dated, archive)).toBe(true);
		expect(addsDate(other, archive)).toBe(false);
		expect(compareDetails(other, archive).map((d) => d.level)).toEqual(['warning', 'info', 'label']);
		expect(mergeDetails(archive, dated)).toMatchObject({ month: 9, date: 28 });
		expect(mergeDetails(archive, other)).toMatchObject({ month: 9, date: null });
	});
});

describe('target paths', () => {
	test('explain what is missing', () => {
		expect(targetPath('bca/sem 1', read('tcs101_midsem_2026_sep.pdf'))).toEqual({ ok: true, path: 'bca/sem 1/tcs101_midsem_2026_sep.pdf' });
		expect(targetPath('bca', read('302_endsem_2026_dec.pdf'))).toEqual({ ok: false, problem: 'Missing full subject code.' });
		for (const folder of [null, '', '../x', '.github/workflows', 'a//b', 'a/.git']) {
			expect(targetPath(folder, read('tcs101_midsem_2026_sep.pdf')).ok).toBe(false);
		}
	});
});

describe('library Drive names', () => {
	const cases: [string, string, Partial<PaperDetails>][] = [
		[
			'MBA 404 FN2 BEHAVIOURAL FINANCE.pdf',
			'2026/End Even Sem May-2026/MBA 4th Sem',
			{ subjects: [{ code: 'mba404', specialization: 'FN2' }], type: 'endsem', year: 2026, month: 5 }
		],
		[
			'TBD 402, TBC 411 FUNDAMENTALS OF DATA ANALYTICS.pdf',
			'2026/End Even Sem May-2026/BCA 4th Sem',
			{
				subjects: [
					{ code: 'tbd402', specialization: '' },
					{ code: 'tbc411', specialization: '' }
				]
			}
		],
		[
			'TBC 302 TBD 302 TBI 302 DBMS.pdf',
			'2026/Mid Odd Semester Sep-2026/BCA 3rd Sem',
			{ subjects: ['tbc302', 'tbd302', 'tbi302'].map((code) => ({ code, specialization: '' })), type: 'midsem', month: 9 }
		],
		[
			'BCH 202AC Management Accounting.pdf',
			'2026/Mid Even Sem Feb-2026/BCOM 2nd Sem',
			{ subjects: [{ code: 'bch202', specialization: 'AC' }], month: 2 }
		],
		['BBA-102 BUSINESS COMMUNICATION-I.pdf', '2026/Mid Odd Semester Sep-2026/BBA 1st Sem', { subjects: [{ code: 'bba102', specialization: '' }] }],
		['XBC 501 (SET-B) CAREER SKILLS, VERBAL ABILITY.pdf', '2026/Mid Odd Semester Sep-2026/BCA 5th Sem', { set: 'B' }],
		['MBA 201 Human Resource Management.pdf', '2026/MBA Trimester 2nd Sem Feb. 2026', { type: null, month: 2, year: 2026 }],
		['TCS 801 X.pdf', '2025/End_Dec', { type: 'endsem', month: 12, year: 2025 }]
	];
	test.each(cases)('%s', (name, folder, expected) => {
		expect(parseLibraryName(name, folder)).toMatchObject(expected as Record<string, unknown>);
	});

	test('a name and folder that disagree leave the month open', () => {
		const details = parseLibraryName('TBC 604 MAY 2026 MOBILE COMMUNICATION.pdf', '2026/Mid Even Sem Feb-2026/BCA 6th Sem');
		expect(details.month).toBeNull();
		expect(details.notes).toHaveLength(1);
	});

	test('names without a code go to the maintainer', () => {
		for (const name of ['BBA DSE M4 RURAL MARKETING.pdf', 'BCH 20X BUSINESS FINANCE.pdf', 'MBA DM1 CONTENT CREATION.pdf']) {
			expect(missingDetails(parseLibraryName(name, '2026/End Even Sem May-2026/X'))).toEqual(['subject code']);
		}
	});

	test('most 2026 papers have a code and all have a year', () => {
		const parsed = drive.map((path) => {
			const { folder, name } = splitPath(path);
			return parseLibraryName(name, folder);
		});
		expect(parsed.filter((d) => d.subjects.length).length / parsed.length).toBeGreaterThan(0.88);
		expect(parsed.filter((d) => d.year === null)).toHaveLength(0);
	});
});

test('folders are suggested from papers with the same code', () => {
	const index = indexArchive([
		'bca/os/mid/tbc203_midsem_2024.pdf',
		'bca/os/mid/tbc203_midsem_2025.pdf',
		'bca/os/end/tbc203_endsem_2025.pdf',
		'x/mid/tcs1_midsem_2024.pdf'
	]);
	expect(suggestFolder(index, read('tbc203_midsem_2026.pdf'))).toBe('bca/os/mid');
	expect(suggestFolder(index, read('tbc203_endsem_2026.pdf'))).toBe('bca/os/end');
	expect(suggestFolder(index, read('tcs1_endsem_2026.pdf'))).toBe('x/end');
	expect(suggestFolder(index, read('tcs999_endsem_2026.pdf'))).toBeNull();
});

test.each([
	[2024, 12, 'endsem', true],
	[2025, 11, 'endsem', true],
	[2025, 12, 'endsem', false],
	[2025, null, 'midsem', true],
	[2025, null, 'endsem', false],
	[2026, 1, 'midsem', false],
	[null, null, null, false]
] as const)('%p month %p %p is before December 2025: %p', (year, month, type, before) => {
	expect(isBeforeCutoff({ subjects: [], type, no: null, back: false, year, month, date: null, set: '' })).toBe(before);
});

test('a library scan takes its missing date from another copy, unless they disagree', () => {
	const library = read('thu101_midsem_2026_sep');
	expect(fillDate(library, read('thu101_midsem_2026_sep_26'))).toEqual({ ...library, date: 26 });
	expect(fillDate(library, read('thu101_midsem_2026_oct_2'))).toBe(library);
	expect(fillDate(read('thu101_midsem_2026'), read('thu101_midsem_2026_sep_26'))).toMatchObject({ month: 9, date: 26 });
});

test('finds the archive copies of an exam whatever folder they are in', () => {
	const { details } = archiveCopy({ path: 'a/bch401_endsem_2023.pdf', blob_sha: '', size: 1 });
	if (!details) throw new Error('The name was not read.');
	expect(isSameExam('bcom h/sem 4/digital marketing/bch401_endsem_2023_jun.pdf', details)).toBe(true);
	expect(isSameExam('bcom h/sem 4/digital marketing/bch401_endsem_2024_jun.pdf', details)).toBe(false);
	expect(isSameExam('bcom h/sem 4/digital marketing/bch401_midsem_2023.pdf', details)).toBe(false);
});
