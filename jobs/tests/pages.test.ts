import { expect, test } from 'bun:test';
import {
	concatTransformationMatrix,
	degrees,
	drawObject,
	PDFDocument,
	PDFName,
	PDFNumber,
	popGraphicsState,
	pushGraphicsState,
	rgb
} from '@cantoo/pdf-lib';
import { createCanvas } from '@napi-rs/canvas';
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
		// Marks every half, because empty pages are refused.
		page.drawRectangle({ x: 60, y: 30, width: 780, height: 580, borderWidth: 2 });
	}
	return pdf.save();
}

const open = (bytes: Uint8Array) => getDocument({ data: bytes.slice(), verbosity: 0 }).promise;

// It draws 64 half pages, which takes a while on a slow machine.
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
}, 30_000);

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

test('a kept half has the size and position of the preview when the page uses a larger unit', async () => {
	const source = await PDFDocument.load(await sheet(90));
	source.getPage(0).node.set(PDFName.of('UserUnit'), PDFNumber.of(2));
	const bytes = await source.save();
	const edit: PageEdit = { page: 1, half: 'left', turn: 0 };
	const preview = editedViewport(await (await open(bytes)).getPage(1), edit, () => 1);
	const published = (await (await open(await editPages(bytes, [edit]))).getPage(1)).getViewport({ scale: 1 });
	expect([published.width, published.height]).toEqual([preview.width, preview.height]);
	expect(published.convertToViewportPoint(100, 100)).toEqual(preview.viewport.convertToViewportPoint(100, 100));
});

test('a crop box that reaches outside the page cannot bring back the discarded half', async () => {
	// Left, bottom, width and height of the crop box, and the part of the 200 by 100 page that viewers show.
	const cases = [
		{ box: [0, 0, 300, 100], shown: [0, 0, 200, 100] },
		{ box: [-100, -50, 300, 150], shown: [0, 0, 200, 100] },
		{ box: [50, 0, 400, 100], shown: [50, 0, 150, 100] },
		{ box: [500, 500, 100, 100], shown: [0, 0, 200, 100] }
	];
	for (const { box, shown } of cases) {
		const source = await PDFDocument.create();
		const page = source.addPage([200, 100]);
		const middle = shown[0] + shown[2] / 2;
		page.drawRectangle({ x: 0, y: 0, width: middle, height: 100, color: rgb(0, 0, 1) });
		page.drawRectangle({ x: middle, y: 0, width: 200 - middle, height: 100, color: rgb(1, 0, 0) });
		page.setCropBox(box[0], box[1], box[2], box[3]);
		const bytes = await source.save();
		const keep = (half: 'left' | 'right'): PageEdit => ({ page: 1, half, turn: 0 });

		const published = await (await open(await editPages(bytes, [keep('left')]))).getPage(1);
		expect(published.view).toEqual([shown[0], shown[1], middle, shown[1] + shown[3]]);
		const viewport = published.getViewport({ scale: 1 });
		const canvas = createCanvas(viewport.width, viewport.height);
		await published.render({ canvas: canvas as unknown as HTMLCanvasElement, viewport }).promise;
		const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width - 2, canvas.height);
		let red = 0;
		for (let i = 0; i < data.length; i += 4) if (data[i] > 100 && data[i + 2] < 150) red++;
		expect(red).toBe(0);

		const both = await open(await editPages(bytes, [keep('left'), keep('right')]));
		expect((await both.getPage(2)).view).toEqual([middle, shown[1], shown[0] + shown[2], shown[1] + shown[3]]);
	}
});

test('resetting the page boxes cannot recover text or pixels from a discarded half', async () => {
	const source = await PDFDocument.create();
	const sheet = source.addPage([200, 100]);
	const scan = createCanvas(200, 100);
	const ctx = scan.getContext('2d');
	ctx.fillStyle = 'blue';
	ctx.fillRect(0, 0, 100, 100);
	ctx.fillStyle = 'red';
	ctx.fillRect(100, 0, 100, 100);
	sheet.drawImage(await source.embedPng(scan.toBuffer('image/png')), { x: 0, y: 0, width: 200, height: 100 });
	sheet.drawText('private', { x: 110, y: 40, size: 12 });
	sheet.setRotation(degrees(90));
	const result = await PDFDocument.load(
		await editPages(await source.save(), [
			{ page: 1, half: 'top', turn: 0 },
			{ page: 1, half: 'top', turn: 90 }
		])
	);
	for (const page of result.getPages()) {
		page.setRotation(degrees(0));
		page.setMediaBox(0, 0, 200, 100);
		page.setCropBox(0, 0, 200, 100);
	}
	const pdf = await open(await result.save());
	for (const n of [1, 2]) {
		const page = await pdf.getPage(n);
		expect((await page.getTextContent()).items).toHaveLength(0);
		const canvas = createCanvas(200, 100);
		await page.render({ canvas: canvas as unknown as HTMLCanvasElement, viewport: page.getViewport({ scale: 1 }) }).promise;
		const context = canvas.getContext('2d');
		expect(context.getImageData(50, 50, 1, 1).data[0]).toBeLessThan(10);
		expect(context.getImageData(150, 50, 1, 1).data[2]).toBe(255);
	}
});

/** A page covered by one black fax image, the kind office scanners make. */
async function faxSheet() {
	const pdf = await PDFDocument.create();
	const page = pdf.addPage([400, 200]);
	// Every row is "0 white, 8 black" in fax codes.
	const bits = '00110101000101'.repeat(8);
	const fax = Uint8Array.from(bits.match(/.{1,8}/g) ?? [], (byte) => Number.parseInt(byte.padEnd(8, '0'), 2));
	const image = pdf.context.stream(fax, {
		Type: 'XObject',
		Subtype: 'Image',
		Width: 8,
		Height: 8,
		BitsPerComponent: 1,
		ColorSpace: 'DeviceGray',
		Filter: 'CCITTFaxDecode',
		DecodeParms: { K: 0, Columns: 8, Rows: 8, EndOfBlock: false }
	});
	const name = page.node.newXObject('Fax', pdf.context.register(image));
	page.pushOperators(pushGraphicsState(), concatTransformationMatrix(400, 0, 0, 200, 0, 0), drawObject(name), popGraphicsState());
	return pdf.save();
}

test('a fax scan is still there after half of its sheet is dropped', async () => {
	const pdf = await open(await editPages(await faxSheet(), [{ page: 1, half: 'left', turn: 0 }]));
	const page = await pdf.getPage(1);
	const canvas = createCanvas(200, 200);
	await page.render({ canvas: canvas as unknown as HTMLCanvasElement, viewport: page.getViewport({ scale: 1 }) }).promise;
	expect(canvas.getContext('2d').getImageData(100, 100, 1, 1).data[0]).toBeLessThan(20);
});

test('refuses to publish a page that comes out empty', async () => {
	const pdf = await PDFDocument.create();
	pdf.addPage([400, 200]);
	await expect(editPages(await pdf.save(), [{ page: 1, half: 'left', turn: 0 }])).rejects.toThrow('came out empty');
});
