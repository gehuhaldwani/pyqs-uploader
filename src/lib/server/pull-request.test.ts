import { describe, expect, test } from 'vitest';
import type { PyqFields } from '#lib/pyq/schema.js';
import { buildPullRequest } from './pull-request';

const data: PyqFields = {
	folder: 'b pharma/sem 2/biochemistry',
	file: new File([new Uint8Array(1024 * 1024)], 'scan.pdf'),
	confirmed: true,
	subjects: [{ code: 'bp203', specialization: 'T' }],
	type: 'sessional',
	no: 1,
	back: false,
	year: 2025,
	month: 3,
	date: null,
	set: '',
	contributor: { name: 'Robert`); drop\nnewline', course: '', batch: null },
	allowDuplicate: false
};

describe('buildPullRequest', () => {
	test('title, commit message and details', () => {
		const pr = buildPullRequest(data, 'bp203_T_sessional_1_2025_mar.pdf', 'IMG_0001.pdf');
		expect(pr.title).toBe('[PYQ Uploader] b pharma/sem 2/biochemistry/bp203_T_sessional_1_2025_mar.pdf');
		expect(pr.commitMessage).toBe('[PYQ Uploader] Add b pharma/sem 2/biochemistry/bp203_T_sessional_1_2025_mar.pdf');
		expect(pr.body).toContain('| Subjects | `bp203 (T)` |');
		expect(pr.body).toContain('| Exam | `Sessional 1` |');
		expect(pr.body).toContain('| Date | `mar 2025` |');
		expect(pr.body).toContain('- Size: 1.00 MB');
		expect(pr.body).not.toContain('[!WARNING]');
	});

	test('user text cannot break out of inline code', () => {
		const { body } = buildPullRequest(data, 'x.pdf', 'a`b.pdf');
		expect(body).toContain('- Name: `Robert ); drop newline`');
		expect(body).toContain('- Original file name: `a b.pdf`');
	});

	test('uncredited uploads and duplicates', () => {
		const anon = { ...data, contributor: { name: '', course: '', batch: null }, allowDuplicate: true };
		const { body } = buildPullRequest(anon, 'x.pdf', 'x.pdf');
		expect(body).toContain('_Not credited._');
		expect(body).toContain('[!WARNING]');
	});
});
