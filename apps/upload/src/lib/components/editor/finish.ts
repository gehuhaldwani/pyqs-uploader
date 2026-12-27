import type { LocalEngine } from '@embedpdf/engine';

/**
 * Makes the PDF to upload from the edited one: the pages as they look, without anything under a box.
 * It works on a copy, so nothing is lost in the editor when this fails. Returns null when there was nothing to do.
 */
export async function finishPdf(engine: LocalEngine, edited: Uint8Array, changed: boolean): Promise<Uint8Array | null> {
	const copy = await engine.open({ kind: 'bytes', bytes: edited });
	try {
		const pages = (await copy.pages.list()).pages.map((page) => page.ref);
		// Boxes that were already in the file count too, because the editor shows them as hidden.
		const { results } = await copy.redaction.apply({ pages });
		if (!changed && results.every((result) => result.status === 'unchanged')) return null;
		await copy.metadata.update({ title: null });
		// New pages leave attachments, comments, hidden form fields and the author behind.
		return await copy.pages.extract(pages, { flatten: { usage: 'display' } });
	} finally {
		await copy.close();
	}
}
