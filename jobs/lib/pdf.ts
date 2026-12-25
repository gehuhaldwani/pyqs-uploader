import { MAX_FILE_BYTES } from '@pyqs/core/limits';
import { getDocument, VerbosityLevel } from 'pdfjs-dist/legacy/build/pdf.mjs';

/** Why this file can't be published, or null when it is a readable PDF. */
export async function pdfProblem(bytes: Uint8Array): Promise<string | null> {
	if (bytes.length === 0) return 'The file is empty.';
	if (bytes.length > MAX_FILE_BYTES) return 'The PDF is larger than 25 MB.';
	if (!new TextDecoder('latin1').decode(bytes.subarray(0, 1024)).includes('%PDF-')) return "The file isn't a PDF.";
	// pdf.js takes over the buffer it is given, so hand it a copy.
	const task = getDocument({ data: bytes.slice(), verbosity: VerbosityLevel.ERRORS });
	try {
		const pdf = await task.promise;
		await pdf.getPage(1);
		return null;
	} catch (error) {
		const locked = error instanceof Error && error.name === 'PasswordException';
		return locked ? 'The PDF needs a password.' : "The PDF is damaged and can't be opened.";
	} finally {
		await task.destroy();
	}
}

/** The same pages in a freshly written file. */
export async function rewritePdf(bytes: Uint8Array): Promise<Uint8Array> {
	const task = getDocument({ data: bytes.slice(), verbosity: VerbosityLevel.ERRORS });
	try {
		return await (await task.promise).extractPages([{ document: null }]);
	} finally {
		await task.destroy();
	}
}
