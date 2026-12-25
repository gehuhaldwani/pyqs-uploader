import { expect, test } from 'bun:test';
import { degrees, PDFDocument } from '@cantoo/pdf-lib';
import { editedViewport, type PageEdit } from '@pyqs/core/pages';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { editPages } from '../lib/pages';
import { makePdf } from './helpers';

async function sheet(rotate: number, pages = 1) {
	const pdf = await PDFDocument.create();
	for (let i = 0; i < pages; i++) {
		const page = pdf.addPage([900, 700]);
		page.setCropBox(50, 20, 800, 600);
		page.setRotation(degrees(rotate));
		page.drawText(`page ${i + 1}`, { x: 100, y: 300 });
	}
	return pdf.save();
}

const open = (bytes: Uint8Array) => getDocument({ data: bytes.slice(), verbosity: 0 }).promise;

test('the published page looks like the preview, for every turn and half', async () => {
	for (const rotate of [0, 90, 180, 270]) {
		const bytes = await sheet(rotate);
		const original = await (await open(bytes)).getPage(1);
		for (const turn of [0, 90, 180, 270] as const) {
			for (const half of [null, 'left', 'right', 'top', 'bottom'] as const) {
				const edit: PageEdit = { page: 1, half, turn };
				const preview = editedViewport(original, edit, () => 1);
				const published = (await (await open(await editPages(bytes, [edit]))).getPage(1)).getViewport({ scale: 1 });
				expect([published.width, published.height]).toEqual([preview.width, preview.height]);
				for (const [x, y] of [
					[50, 20],
					[300, 500]
				]) {
					const [a, b] = published.convertToViewportPoint(x, y);
					const [c, d] = preview.viewport.convertToViewportPoint(x, y);
					expect(a).toBeCloseTo(c, 5);
					expect(b).toBeCloseTo(d, 5);
				}
			}
		}
	}
});

test('keeps the chosen pages in the chosen order, and drops the rest', async () => {
	const edits: PageEdit[] = [3, 1].map((page) => ({ page, half: null, turn: 0 }));
	const pdf = await open(await editPages(await sheet(0, 3), edits));
	const texts = await Promise.all(
		[1, 2].map(async (n) => (await (await pdf.getPage(n)).getTextContent()).items.map((i) => ('str' in i ? i.str : '')).join(''))
	);
	expect(pdf.numPages).toBe(2);
	expect(texts).toEqual(['page 3', 'page 1']);
});

test('refuses a page the file does not have', async () => {
	await expect(editPages(await sheet(0), [{ page: 2, half: null, turn: 0 }])).rejects.toThrow('no page 2');
});

test('edits files that leave out the catalog type, as some phone apps do', async () => {
	const text = new TextDecoder().decode(makePdf('phone scan')).replace('/Type /Catalog', ' '.repeat(14));
	const edited = await PDFDocument.load(await editPages(new TextEncoder().encode(text), [{ page: 1, half: null, turn: 90 }]));
	expect(edited.getPages().map((p) => p.getRotation().angle)).toEqual([90]);
});
