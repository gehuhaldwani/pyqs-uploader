import { z } from 'zod';

/** Clockwise, so turning a page by 90 degrees moves each side one place along. */
const SIDES = ['top', 'right', 'bottom', 'left'] as const;
export type Side = (typeof SIDES)[number];
export type Turn = 0 | 90 | 180 | 270;

/** One page of the finished paper. The list's order is the page order, and pages left out are removed. */
export interface PageEdit {
	/** Page number in the original file, from 1. */
	page: number;
	/** The half to keep of a sheet that was split, named as the original file shows it. */
	half: Side | null;
	/** Clockwise turn added to the original page. */
	turn: Turn;
}

export const pageEditsSchema = z
	.array(
		z.object({
			page: z.number().int().min(1).max(5000),
			half: z.enum(SIDES).nullable(),
			turn: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)])
		})
	)
	.min(1, 'Keep at least one page.')
	.max(500);

const addTurns = (a: number, b: number) => ((((a + b) % 360) + 360) % 360) as Turn;

/** Where a side ends up after a clockwise turn. */
export const turnSide = (side: Side, turn: number): Side => SIDES[(SIDES.indexOf(side) + addTurns(turn, 0) / 90) % 4];

export const originalPages = (count: number): PageEdit[] => Array.from({ length: count }, (_, i) => ({ page: i + 1, half: null, turn: 0 }));

/** The list to save, or null when it is the same as the original file. */
export function changedPages(pages: PageEdit[], count: number): PageEdit[] | null {
	const same = pages.length === count && pages.every((p, i) => p.page === i + 1 && p.half === null && p.turn === 0);
	return same ? null : pages;
}

export const turnPage = (edit: PageEdit, by = 90): PageEdit => ({ ...edit, turn: addTurns(edit.turn, by) });

/** Splits a sheet down the middle as it is shown now, left part first. */
export function splitPage(edit: PageEdit): PageEdit[] {
	if (edit.half) return [edit];
	return (['left', 'right'] as const).map((side) => ({ ...edit, half: turnSide(side, -edit.turn) }));
}

/** Width and height of a page after its edit, given the original page as it is shown. */
export function editedSize({ half, turn }: PageEdit, { width, height }: { width: number; height: number }) {
	const w = half === 'left' || half === 'right' ? width / 2 : width;
	const h = half === 'top' || half === 'bottom' ? height / 2 : height;
	return turn % 180 ? { width: h, height: w } : { width: w, height: h };
}

export function movePage(pages: PageEdit[], from: number, to: number): PageEdit[] {
	const moved = pages.filter((_, i) => i !== from);
	moved.splice(to, 0, pages[from]);
	return moved;
}

interface ViewportOptions {
	scale: number;
	rotation: number;
	offsetX?: number;
	offsetY?: number;
}

/** The pdf.js viewport that shows a page the way its edit will look. `scaleFor` gets the edited page's width. */
export function editedViewport<V extends { width: number; height: number }>(
	page: { rotate: number; getViewport(options: ViewportOptions): V },
	edit: PageEdit,
	scaleFor: (width: number) => number
): { viewport: V; width: number; height: number } {
	const rotation = page.rotate + edit.turn;
	const side = edit.half && turnSide(edit.half, edit.turn);
	const { width, height } = editedSize(edit, page.getViewport({ scale: 1, rotation: page.rotate }));
	const scale = scaleFor(width);
	const viewport = page.getViewport({
		scale,
		rotation,
		offsetX: side === 'right' ? -width * scale : 0,
		offsetY: side === 'bottom' ? -height * scale : 0
	});
	return { viewport, width: width * scale, height: height * scale };
}
