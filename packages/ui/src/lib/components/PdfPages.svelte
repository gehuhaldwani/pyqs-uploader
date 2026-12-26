<script lang="ts" module>
export type PdfStatus = { state: 'idle' } | { state: 'loading' } | { state: 'ready'; pages: number } | { state: 'error'; message: string };
</script>

<script lang="ts">
	import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
	import type { Attachment } from 'svelte/attachments';
	import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { ScrollArea } from '#lib/components/ui/scroll-area/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import { loadPdfOpener } from '#lib/pdf/pdfjs.js';

	interface Props {
		file: File | null | undefined;
		/** Reported back so the parent can block "looks right" for unreadable files. */
		status?: PdfStatus;
	}

	let { file, status = $bindable({ state: 'idle' }) }: Props = $props();

	let doc = $state.raw<PDFDocumentProxy | null>(null);
	/** Height ÷ width of the first page, used to size placeholders before they render. */
	let ratio = $state(Math.SQRT2);

	// Open the PDF whenever the chosen file changes; close the previous one.
	$effect(() => {
		const current = file;
		if (!current) {
			status = { state: 'idle' };
			return;
		}

		let cancelled = false;
		let task: PDFDocumentLoadingTask | undefined;
		status = { state: 'loading' };

		(async () => {
			try {
				const open = await loadPdfOpener();
				const data = new Uint8Array(await current.arrayBuffer());
				if (cancelled) return;
				task = open({ data });
				const opened = await task.promise;
				if (cancelled) return;
				const first = (await opened.getPage(1)).getViewport({ scale: 1 });
				ratio = first.height / first.width;
				doc = opened;
				status = { state: 'ready', pages: opened.numPages };
			} catch (e) {
				if (cancelled) return;
				const name = (e as { name?: string })?.name;
				status = {
					state: 'error',
					message:
						name === 'PasswordException'
							? 'This PDF is password-protected. Save a copy without a password and upload that.'
							: "This PDF couldn't be opened. It may be damaged, so try exporting it again."
				};
			}
		})();

		return () => {
			cancelled = true;
			doc = null;
			// Destroying the loading task also releases the document and its worker resources.
			void task?.destroy();
		};
	});

	/** Renders a page into the canvas the first time it scrolls near the viewport. */
	function renderPage(pdf: PDFDocumentProxy, pageNumber: number): Attachment<HTMLCanvasElement> {
		return (canvas) => {
			let task: RenderTask | undefined;
			const observer = new IntersectionObserver(
				async ([entry]) => {
					if (!entry.isIntersecting) return;
					observer.disconnect();
					try {
						const page = await pdf.getPage(pageNumber);
						const base = page.getViewport({ scale: 1 });
						const scale = (canvas.clientWidth * window.devicePixelRatio) / base.width;
						const viewport = page.getViewport({ scale });
						canvas.width = Math.floor(viewport.width);
						canvas.height = Math.floor(viewport.height);
						task = page.render({ canvas, viewport });
						await task.promise;
						canvas.dataset.rendered = '';
					} catch {
						// Cancelled (file changed) or a single bad page; the placeholder stays.
					}
				},
				{ rootMargin: '300px 0px' }
			);
			observer.observe(canvas);
			return () => {
				observer.disconnect();
				task?.cancel();
			};
		};
	}

	const size = $derived(
		!file
			? ''
			: file.size < 1024 * 1024
				? `${Math.max(1, Math.round(file.size / 1024))} KB`
				: `${(file.size / 1024 / 1024).toFixed(1)} MB`
	);
</script>

{#if status.state === 'loading'}
	<Skeleton class="h-48 w-full rounded-2xl" />
{:else if status.state === 'error'}
	<Alert.Root variant="destructive">
		<CircleAlertIcon />
		<Alert.Title>Can't preview this file</Alert.Title>
		<Alert.Description>{status.message}</Alert.Description>
	</Alert.Root>
{:else if doc}
	{@const pdf = doc}
	<div class="space-y-2">
		<p class="text-muted-foreground text-sm">
			{pdf.numPages} page{pdf.numPages === 1 ? '' : 's'} · {size}. Scroll through and check each one.
		</p>
		<ScrollArea label="Pages" class="bg-muted/60 h-[min(60vh,36rem)] rounded-2xl border">
			<ol class="space-y-4 p-3">
				{#each { length: pdf.numPages } as _, i (i)}
					<li>
						<!-- svelte-ignore a11y_no_interactive_element_to_noninteractive_role (a drawn page is a picture) -->
						<canvas
							{@attach renderPage(pdf, i + 1)}
							width={1000}
							height={Math.round(1000 * ratio)}
							class="shadow-soft w-full rounded-md bg-white not-data-rendered:animate-pulse"
							role="img"
							aria-label="Page {i + 1} of {pdf.numPages}"
						></canvas>
						<p class="scribble mt-1 text-center text-sm" aria-hidden="true">page {i + 1} of {pdf.numPages}</p>
					</li>
				{/each}
			</ol>
		</ScrollArea>
	</div>
{/if}
