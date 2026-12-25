import { degrees, PDFDocument, PDFName } from '@cantoo/pdf-lib';
import { type PageEdit, turnSide } from '@pyqs/core/pages';
import { rewritePdf } from './pdf';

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

	const result = await PDFDocument.create();
	// Copied in one call, so the two halves of a sheet share one image.
	const pages = await result.copyPages(
		original,
		edits.map((e) => e.page - 1)
	);
	for (const [i, page] of pages.entries()) {
		const { half, turn } = edits[i];
		const shown = page.getRotation().angle;
		if (half) {
			const box = page.getCropBox();
			const side = turnSide(half, -shown);
			const width = side === 'left' || side === 'right' ? box.width / 2 : box.width;
			const height = side === 'top' || side === 'bottom' ? box.height / 2 : box.height;
			const x = side === 'right' ? box.x + width : box.x;
			const y = side === 'top' ? box.y + height : box.y;
			page.setMediaBox(x, y, width, height);
			page.setCropBox(x, y, width, height);
			for (const name of ['TrimBox', 'BleedBox', 'ArtBox']) page.node.delete(PDFName.of(name));
		}
		page.setRotation(degrees((((shown + turn) % 360) + 360) % 360));
		result.addPage(page);
	}
	return result.save();
}
