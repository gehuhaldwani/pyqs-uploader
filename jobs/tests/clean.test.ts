import { describe, expect, test } from 'bun:test';
import { inflateSync } from 'node:zlib';
import { PDFDocument, PDFName, PDFString } from '@cantoo/pdf-lib';
import { removeDetails } from '../lib/clean';
import { pdfProblem } from '../lib/pdf';
import { makePdf } from './helpers';

/** Everything in a PDF as text, with its compressed parts unpacked and its strings decoded. */
function contents(bytes: Uint8Array): string {
	let raw = Buffer.from(bytes).toString('latin1');
	for (const [, data] of raw.matchAll(/stream\r?\n([\s\S]*?)endstream/g)) {
		try {
			raw += inflateSync(Buffer.from(data, 'latin1')).toString('latin1');
		} catch {
			// Not compressed, so it is there already.
		}
	}
	const strings = [...raw.matchAll(/<([0-9a-fA-F]+)>/g)].map(([, hex]) => Buffer.from(hex, 'hex').toString('latin1').replaceAll('\0', ''));
	return raw + strings.join('\n');
}

async function personal(): Promise<PDFDocument> {
	const pdf = await PDFDocument.create();
	const page = pdf.addPage([595, 842]);
	page.drawText('Question one', { x: 60, y: 600 });
	pdf.setAuthor('SecretAuthor');
	pdf.setTitle('SecretTitle');
	await pdf.attach(Buffer.from('SecretAttachment'), 'SecretFile.txt', { mimeType: 'text/plain' });
	const xmp = pdf.context.stream('<x:xmpmeta xmlns:x="adobe:ns:meta/">SecretXmp</x:xmpmeta>', { Type: 'Metadata', Subtype: 'XML' });
	pdf.catalog.set(PDFName.of('Metadata'), pdf.context.register(xmp));
	const hidden = pdf.getForm().createTextField('SecretField');
	hidden.setText('SecretValue');
	hidden.addToPage(page, { x: 60, y: 60, width: 200, height: 20, hidden: true });
	const shown = pdf.getForm().createTextField('marks');
	shown.setText('VisibleValue');
	shown.addToPage(page, { x: 60, y: 90, width: 200, height: 20 });
	const note = { Type: 'Annot', Subtype: 'Text', Rect: [400, 700, 420, 720], T: PDFString.of('SecretReader'), Contents: PDFString.of('SecretNote') };
	page.node.Annots()?.push(pdf.context.register(pdf.context.obj(note)));
	const mark = { ...note, Subtype: 'Square', Contents: PDFString.of('SecretComment') };
	page.node.Annots()?.push(pdf.context.register(pdf.context.obj(mark)));
	return pdf;
}

describe('removing the details of a sender', () => {
	test('leaves nothing but what the pages show', async () => {
		const before = await (await personal()).save();
		expect(contents(before)).toContain('SecretAttachment');
		const after = await removeDetails(before);
		expect(await pdfProblem(after)).toBeNull();
		const text = contents(after);
		expect(text.match(/Secret\w+/g)).toBeNull();
		expect(text).toContain('Question one');
		expect(text).toContain('VisibleValue');
		const pdf = await PDFDocument.load(after);
		expect(pdf.getPage(0).node.Annots()?.size()).toBe(2);
	});

	test('keeps a file without such details exactly as it was sent', async () => {
		const plain = makePdf('plain');
		expect(await removeDetails(plain)).toBe(plain);
		const pdf = await PDFDocument.create();
		pdf.addPage();
		pdf.setProducer('A scanner app');
		const scanned = await pdf.save();
		expect(await removeDetails(scanned)).toBe(scanned);
	});
});
