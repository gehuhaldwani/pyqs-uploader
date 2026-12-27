import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, type PDFObject, PDFRef, PDFStream } from '@cantoo/pdf-lib';
import { rewritePdf } from './pdf';

const name = (text: string) => PDFName.of(text);

/** What apps note about the file itself. Everything else in the document information can name a person. */
const HARMLESS = ['Producer', 'Creator', 'CreationDate', 'ModDate', 'Trapped'];
/** Notes and files pinned to a page. They aren't part of the printed paper. */
const PINNED = ['Text', 'Popup', 'FileAttachment', 'Sound', 'Movie', 'RichMedia'];
/** Bits of an annotation's flags that keep it off the screen. */
const UNSEEN = 1 | 2 | 32;

async function open(bytes: Uint8Array): Promise<PDFDocument> {
	const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
	pdf.getPageCount();
	return pdf;
}

/** Removes a key and says whether it was there. */
const drop = (dict: PDFDict, key: string) => dict.delete(name(key));

function cleanAnnotations(page: PDFDict, pdf: PDFDocument): boolean {
	const annotations = page.lookupMaybe(name('Annots'), PDFArray);
	if (!annotations) return false;
	let changed = false;
	for (let i = annotations.size() - 1; i >= 0; i--) {
		const annotation = pdf.context.lookup(annotations.get(i));
		if (!(annotation instanceof PDFDict)) continue;
		const kind = annotation.lookupMaybe(name('Subtype'), PDFName)?.decodeText() ?? '';
		const flags = annotation.lookup(name('F'));
		if (PINNED.includes(kind) || (flags instanceof PDFNumber && flags.asNumber() & UNSEEN)) {
			annotations.remove(i);
			changed = true;
		} else if (kind !== 'Widget' && kind !== 'Link') {
			// The author and the comment. A text box without its own drawing needs its text to be shown.
			const keys = kind === 'FreeText' ? ['T', 'Subj', 'Popup'] : ['T', 'Subj', 'Popup', 'Contents', 'RC'];
			for (const key of keys) changed = drop(annotation, key) || changed;
		}
	}
	return changed;
}

/** Forgets form fields that no page shows, with what was typed in them. */
function cleanForm(pdf: PDFDocument): boolean {
	const form = pdf.catalog.lookup(name('AcroForm'));
	if (!(form instanceof PDFDict)) return false;
	const shown = new Set<PDFObject | undefined>();
	for (const page of pdf.getPages()) {
		for (const item of page.node.lookupMaybe(name('Annots'), PDFArray)?.asArray() ?? []) shown.add(pdf.context.lookup(item));
	}
	let changed = drop(form, 'XFA');
	const seen = new Set<PDFObject>();
	const prune = (fields: PDFArray) => {
		for (let i = fields.size() - 1; i >= 0; i--) {
			const field = pdf.context.lookup(fields.get(i));
			if (!(field instanceof PDFDict) || seen.has(field)) continue;
			seen.add(field);
			const kids = field.lookup(name('Kids'));
			if (kids instanceof PDFArray) prune(kids);
			if (shown.has(field) || (kids instanceof PDFArray && kids.size())) continue;
			fields.remove(i);
			changed = true;
		}
	};
	const fields = form.lookup(name('Fields'));
	if (fields instanceof PDFArray) prune(fields);
	return changed;
}

/** Leaves out everything the pages don't use any more. pdf-lib would write it to the new file. */
function removeUnused(pdf: PDFDocument): void {
	const { context } = pdf;
	const used = new Set<PDFRef>();
	const waiting: (PDFObject | undefined)[] = [context.trailerInfo.Root, context.trailerInfo.Info];
	while (waiting.length) {
		const item = waiting.pop();
		if (item instanceof PDFRef) {
			if (used.has(item)) continue;
			used.add(item);
			waiting.push(context.lookup(item));
		} else if (item instanceof PDFArray) waiting.push(...item.asArray());
		else if (item instanceof PDFDict) waiting.push(...item.values());
		else if (item instanceof PDFStream) waiting.push(item.dict);
	}
	for (const [ref] of context.enumerateIndirectObjects()) if (!used.has(ref)) context.delete(ref);
}

/**
 * Removes what a PDF says about its sender beyond its visible pages: author, title, attachments, comments and hidden form fields.
 * Returns the same bytes when there is nothing to remove, so most files stay exactly as they were sent.
 */
export async function removeDetails(bytes: Uint8Array): Promise<Uint8Array> {
	const pdf = await open(bytes).catch(async () => open(await rewritePdf(bytes)));
	const { catalog, context } = pdf;
	let changed = false;

	const info = context.lookup(context.trailerInfo.Info);
	if (info instanceof PDFDict) {
		for (const key of info.keys()) if (!HARMLESS.includes(key.decodeText())) changed = info.delete(key) || changed;
	}
	const names = catalog.lookup(name('Names'));
	if (names instanceof PDFDict) changed = drop(names, 'EmbeddedFiles') || changed;
	const owners = [catalog, ...pdf.getPages().map((page) => page.node)];
	for (const owner of owners) for (const key of ['Metadata', 'AF', 'PieceInfo', 'Collection']) changed = drop(owner, key) || changed;
	for (const page of pdf.getPages()) changed = cleanAnnotations(page.node, pdf) || changed;
	changed = cleanForm(pdf) || changed;
	if (!changed) return bytes;

	removeUnused(pdf);
	return pdf.save({ updateFieldAppearances: false });
}
