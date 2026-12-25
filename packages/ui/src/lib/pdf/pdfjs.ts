import type * as PdfJs from 'pdfjs-dist';

type Source = { data: Uint8Array } | { url: string };

let loading: Promise<(source: Source) => PdfJs.PDFDocumentLoadingTask> | undefined;

// Decoders for JBIG2 and JPEG 2000 scans, and stand-ins for fonts a PDF doesn't include. Each is fetched only when needed.
const files = import.meta.glob<string>(
	['../../../../../node_modules/pdfjs-dist/wasm/*.wasm', '../../../../../node_modules/pdfjs-dist/standard_fonts/*.{pfb,ttf}'],
	{ query: '?url', import: 'default' }
);
const byName = new Map(Object.entries(files).map(([path, load]) => [path.slice(path.lastIndexOf('/') + 1), load]));

class BundledFiles {
	async fetch({ filename }: { filename: string }): Promise<Uint8Array> {
		const url = await byName.get(filename)?.();
		const response = url ? await fetch(url) : null;
		if (!response?.ok) throw new Error(`${filename} isn't available.`);
		return new Uint8Array(await response.arrayBuffer());
	}
}

/** Loads pdf.js (about 1 MB with its worker) the first time a PDF is shown. */
export function loadPdfOpener() {
	loading ??= (async () => {
		const [pdfjs, worker] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]);
		pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
		return (source: Source) => pdfjs.getDocument({ ...source, BinaryDataFactory: BundledFiles, useWorkerFetch: false });
	})();
	return loading;
}
