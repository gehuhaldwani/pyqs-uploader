import { expect, test } from 'bun:test';
import { changedPages, editedSize, movePage, originalPages, pageEditsSchema, splitPage, turnPage, turnSide } from '../src/pages';

const [one, two, three] = originalPages(3);

test('an unchanged list is not saved', () => {
	expect(changedPages([one, two, three], 3)).toBeNull();
	expect(changedPages([one, two], 3)).toEqual([one, two]);
	expect(changedPages([two, one, three], 3)).toEqual([two, one, three]);
	const around = [1, 2, 3, 4].reduce((page) => turnPage(page), one);
	expect(changedPages([around, two, three], 3)).toBeNull();
});

test('sides move clockwise with a turn', () => {
	expect(turnSide('left', 90)).toBe('top');
	expect(turnSide('top', -90)).toBe('left');
	expect(turnSide('bottom', 180)).toBe('top');
});

test('a sheet splits into left and right as it is shown', () => {
	expect(splitPage(one).map((p) => p.half)).toEqual(['left', 'right']);
	for (const turn of [0, 90, 180, 270] as const) {
		const halves = splitPage({ ...one, turn });
		expect(halves.map((p) => p.half && turnSide(p.half, turn))).toEqual(['left', 'right']);
	}
	const [left] = splitPage(one);
	expect(splitPage(left)).toEqual([left]);
	expect(editedSize(turnPage(left), { width: 800, height: 600 })).toEqual({ width: 600, height: 400 });
});

test('pages move without changing the others', () => {
	expect(movePage([one, two, three], 2, 0)).toEqual([three, one, two]);
	expect(movePage([one, two, three], 0, 1)).toEqual([two, one, three]);
});

test('refuses lists that make no sense', () => {
	expect(pageEditsSchema.safeParse([]).success).toBe(false);
	expect(pageEditsSchema.safeParse([{ page: 0, half: null, turn: 0 }]).success).toBe(false);
	expect(pageEditsSchema.safeParse([{ page: 1, half: null, turn: 45 }]).success).toBe(false);
	expect(pageEditsSchema.safeParse([{ page: 1, half: 'left', turn: 270 }]).success).toBe(true);
});
