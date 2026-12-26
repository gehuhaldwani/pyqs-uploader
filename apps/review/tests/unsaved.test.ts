import { expect, test } from 'bun:test';
import { EMPTY_DETAILS } from '@pyqs/core/naming/details';
import { createUnsaved, editKey, type UnsavedForm } from '../src/lib/unsaved';

const form = (candidateId: string, folder: string): UnsavedForm => ({ candidateId, archivePath: null, details: EMPTY_DETAILS, folder });
const turned = [{ page: 1, half: null, turn: 90 as const }];

function memoryStore() {
	const kept = new Map<string, string>();
	return { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value) };
}

test('corrections are kept for each paper until they are cleared', () => {
	const store = memoryStore();
	const unsaved = createUnsaved(() => store);
	unsaved.set('one', form('one', 'bca'), {}, []);
	unsaved.set('two', form('two', 'mca'), {}, []);
	unsaved.set('one', form('one', 'btech'), {}, []);
	expect(createUnsaved(() => store).get(['one']).form?.folder).toBe('btech');
	unsaved.set('one', null, {}, []);
	expect(unsaved.get(['one']).form).toBeNull();
	expect(unsaved.get(['two']).form?.folder).toBe('mca');
});

test('corrections are found after a better copy joins the exam, and page changes after one leaves', () => {
	const store = memoryStore();
	const unsaved = createUnsaved(() => store);
	unsaved.set('a', form('a', 'bca'), { a: turned, b: turned }, ['a', 'b']);
	expect(unsaved.get(['library', 'a', 'b']).form?.folder).toBe('bca');
	expect(unsaved.get(['b'])).toEqual({ key: null, form: null, pages: { b: turned } });
});

test('a paper opened with Edit starts from what was approved, and leaves other corrections alone', () => {
	const store = memoryStore();
	const unsaved = createUnsaved(() => store);
	const copies = ['edited', 'other'];
	const key = editKey('edited');
	unsaved.set('visit', form('other', 'bca'), {}, copies);
	expect(unsaved.get(copies, key).form).toBeNull();
	unsaved.set(key, form('edited', 'mca'), {}, copies);
	expect(unsaved.get(copies, key).form?.folder).toBe('mca');
	expect(unsaved.get(['other']).form?.folder).toBe('bca');
	unsaved.forget(['edited']);
	expect(unsaved.get(copies, key).form).toBeNull();
	expect(unsaved.get(['other']).form?.folder).toBe('bca');
});

test('corrections follow the chosen copy when the exam splits up', () => {
	const store = memoryStore();
	const unsaved = createUnsaved(() => store);
	unsaved.set('visit', form('a', 'bca'), {}, ['a', 'b']);
	unsaved.set('visit', form('b', 'mca'), {}, ['a', 'b']);
	expect(unsaved.get(['a'])).toEqual({ key: null, form: null, pages: {} });
	// Opening the other paper on its own writes nothing about this one.
	unsaved.set('another visit', null, {}, ['a']);
	expect(unsaved.get(['b']).form?.folder).toBe('mca');
});

test('two papers corrected before they became one exam both keep their corrections', () => {
	const store = memoryStore();
	const unsaved = createUnsaved(() => store);
	unsaved.set('a', form('a', 'bca'), {}, []);
	unsaved.set('b', form('b', 'mca'), {}, []);
	const both = ['a', 'b'];
	const shown = unsaved.get(both);
	expect([shown.key, shown.form?.folder]).toEqual(['b', 'mca']);
	// The screen writes what it shows again, also after switching to the other copy.
	unsaved.set('b', form('a', 'btech'), {}, both);
	unsaved.set('b', null, {}, both);
	expect(unsaved.get(both).form?.folder).toBe('bca');
	unsaved.set('b', form('a', 'btech'), {}, both);
	unsaved.forget(['a']);
	expect(unsaved.get(both).form).toBeNull();
});

test('only the newest corrections are kept, and unreadable ones are ignored', () => {
	let text = 'not json';
	const setItem = (_: string, value: string) => {
		text = value;
	};
	const unsaved = createUnsaved(() => ({ getItem: () => text, setItem }));
	expect(unsaved.get(['x']).form).toBeNull();
	for (let i = 0; i < 60; i++) unsaved.set(`g${i}`, form(`g${i}`, 'bca'), {}, []);
	expect(unsaved.get(['g0']).form).toBeNull();
	expect(unsaved.get(['g59']).form).not.toBeNull();
});

test('a browser that blocks storage still opens papers and keeps corrections until a reload', () => {
	const unsaved = createUnsaved(() => {
		throw new DOMException('blocked', 'SecurityError');
	});
	expect(unsaved.get(['a'])).toEqual({ key: null, form: null, pages: {} });
	unsaved.set('a', form('a', 'bca'), {}, []);
	expect(unsaved.get(['a']).form?.folder).toBe('bca');
});
