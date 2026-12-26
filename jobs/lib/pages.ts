import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { degrees, PDFDocument, PDFName, PDFNumber } from '@cantoo/pdf-lib';
import { createCanvas } from '@napi-rs/canvas';
import { MAX_FILE_BYTES } from '@pyqs/core/limits';
import { type PageEdit, turnSide } from '@pyqs/core/pages';
import { getDocument, type PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { rewritePdf } from './pdf';

const PDFJS = dirname(fileURLToPath(import.meta.resolve('pdfjs-dist/package.json'))).replaceAll('\\', '/');
/** Decoders for JBIG2, fax and JPEG 2000 scans, and stand-in fonts. Without them pdf.js leaves those parts white and reports no error. */
const DECODERS = {
	wasmUrl: `${PDFJS}/wasm/`,
	standardFontDataUrl: `${PDFJS}/standard_fonts/`,
	cMapUrl: `${PDFJS}/cmaps/`,
	iccUrl: `${PDFJS}/iccs/`
};

async function open(bytes: Uint8Array): Promise<PDFDocument> {
	const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
	pdf.getPageCount();
	return pdf;
}

/** Makes a new PDF with the pages a maintainer chose. Pages they removed are not in the new file at all. */
export async function editPages(bytes: Uint8Array, edits: PageEdit[]): Promise<Uint8Array> {
	// Some phone apps write PDFs that viewers forgive and pdf-lib doesn't. pdf.js can write those again properly.
	const original = await open(bytes).catch(async () => open(await rewritePdf(bytes)));
	const count = original.getPageCount();
	const missing = edits.find((e) => e.page > count);
	if (missing) throw new Error(`The file has no page ${missing.page}.`);

	// Other pages can share the dropped sheet's image resources. Never copy those resources into a redacted file.
	const partial = edits.some(
		({ page, half }) => half && !edits.some((other) => other.page === page && (!other.half || other.half === turnSide(half, 180)))
	);
	const boxes = edits.some((e) => e.half) ? await visibleBoxes(bytes, edits) : null;
	if (partial && boxes) return renderPages(bytes, boxes, edits);
	const result = await PDFDocument.create();
	// Copied in one call, so the two halves of a sheet share one image.
	const pages = await result.copyPages(
		original,
		edits.map((e) => e.page - 1)
	);
	for (const [i, page] of pages.entries()) {
		const { half, turn } = edits[i];
		const visible = half ? boxes?.get(edits[i].page) : undefined;
		const shown = visible?.shown ?? page.getRotation().angle;
		if (visible) {
			const { x, y, width, height } = crop(visible, half, shown);
			page.setMediaBox(x, y, width, height);
			page.setCropBox(x, y, width, height);
			for (const name of ['TrimBox', 'BleedBox', 'ArtBox']) page.node.delete(PDFName.of(name));
		}
		page.setRotation(degrees((((shown + turn) % 360) + 360) % 360));
		result.addPage(page);
	}
	return result.save();
}

type Box = { x: number; y: number; width: number; height: number };
type Visible = Box & { shown: number; unit: number };

const read = (bytes: Uint8Array) =>
	getDocument({ ...DECODERS, data: bytes.slice(), verbosity: 0, stopAtErrors: true, canvasMaxAreaInBytes: 32000000 });

/** The part of each page that viewers show. pdf.js decides, as in the preview, because a crop box can reach outside its page. */
async function visibleBoxes(bytes: Uint8Array, edits: PageEdit[]): Promise<Map<number, Visible>> {
	const task = read(bytes);
	try {
		const pdf = await task.promise;
		const boxes = new Map<number, Visible>();
		for (const number of new Set(edits.map((e) => e.page))) {
			const { view, rotate, userUnit } = await pdf.getPage(number);
			boxes.set(number, { x: view[0], y: view[1], width: view[2] - view[0], height: view[3] - view[1], shown: rotate, unit: userUnit });
		}
		return boxes;
	} finally {
		await task.destroy();
	}
}

function crop(box: Box, half: PageEdit['half'], shown: number): Box {
	if (!half) return box;

	const side = turnSide(half, -shown);
	const width = side === 'left' || side === 'right' ? box.width / 2 : box.width;
	const height = side === 'top' || side === 'bottom' ? box.height / 2 : box.height;
	const x = side === 'right' ? box.x + width : box.x;
	const y = side === 'top' ? box.y + height : box.y;

	return { x, y, width, height };
}

const isBlank = (pixels: Uint8ClampedArray) =>
	new Uint32Array(pixels.buffer, pixels.byteOffset, pixels.length / 4).every((pixel) => pixel === 0xffffffff);

async function render(page: PDFPageProxy, box: Box, budget: number) {
	const { width, height, x, y } = box;
	const unit = page.userUnit;
	let scale = Math.min((200 / 72) * unit, Math.sqrt(6500000 / (width * height)), 6000 / Math.max(width, height));
	try {
		for (let attempt = 0; attempt < 5; attempt++) {
			const w = Math.floor(width * scale),
				h = Math.floor(height * scale);
			if (w < 1 || h < 1) break;
			const canvas = createCanvas(w, h);
			const viewport = page.getViewport({
				scale: scale / unit,
				rotation: 0,
				offsetX: (page.view[0] - x) * scale,
				offsetY: (y + height - page.view[3]) * scale
			});
			await page.render({ canvas: canvas as unknown as HTMLCanvasElement, viewport }).promise;
			// A scan that can't be decoded comes out white. Publishing it would lose the paper.
			if (attempt === 0 && isBlank(canvas.getContext('2d').getImageData(0, 0, w, h).data)) throw new Error('A page came out empty.');
			const jpeg = canvas.toBuffer('image/jpeg', attempt === 0 ? 90 : 80);
			canvas.width = 1;
			if (jpeg.length <= budget) return jpeg;
			scale *= Math.min(0.85, Math.sqrt(budget / jpeg.length) * 0.95);
		}
		throw new Error('The edited pages are too large. Keep fewer pages.');
	} finally {
		page.cleanup();
	}
}

async function renderPages(bytes: Uint8Array, boxes: Map<number, Visible>, edits: PageEdit[]) {
	const task = read(bytes);
	try {
		const pdf = await task.promise;
		const result = await PDFDocument.create();
		const images = new Map<string, Awaited<ReturnType<typeof result.embedJpg>>>();
		const key = (e: PageEdit) => `${e.page}/${e.half}`;
		const count = new Set(edits.map(key)).size;
		let remaining = MAX_FILE_BYTES - 1024 * 1024;
		for (const edit of edits) {
			const visible = boxes.get(edit.page);
			if (!visible) throw new Error(`The file has no page ${edit.page}.`);
			const { shown } = visible;
			const box = crop(visible, edit.half, shown);
			let image = images.get(key(edit));
			if (!image) {
				const jpeg = await render(await pdf.getPage(edit.page), box, remaining / (count - images.size));
				remaining -= jpeg.length;
				image = await result.embedJpg(jpeg);
				images.set(key(edit), image);
			}
			const page = result.addPage([box.width, box.height]);
			page.setMediaBox(box.x, box.y, box.width, box.height);
			page.setCropBox(box.x, box.y, box.width, box.height);
			page.drawImage(image, box);
			if (visible.unit !== 1) page.node.set(PDFName.of('UserUnit'), PDFNumber.of(visible.unit));
			page.setRotation(degrees((shown + edit.turn + 360) % 360));
		}
		const output = await result.save();
		if (output.length > MAX_FILE_BYTES) throw new Error('The edited PDF is larger than 25 MB.');
		return output;
	} finally {
		await task.destroy();
	}
}
