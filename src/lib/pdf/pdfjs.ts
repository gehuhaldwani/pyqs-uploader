import type * as PdfJs from 'pdfjs-dist';

let loading: Promise<typeof PdfJs> | undefined;

/** pdf.js (≈1 MB with its worker) is only fetched once someone actually picks a file. */
export function loadPdfjs(): Promise<typeof PdfJs> {
	loading ??= (async () => {
		const [pdfjs, worker] = await Promise.all([
			import('pdfjs-dist'),
			import('pdfjs-dist/build/pdf.worker.min.mjs?url')
		]);
		pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
		return pdfjs;
	})();
	return loading;
}
