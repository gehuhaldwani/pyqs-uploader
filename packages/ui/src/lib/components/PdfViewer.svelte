<script lang="ts" module>
/** Shared by viewers whose pages should move together. */
export class ScrollSync {
	/** How far down the pages are, from 0 to 1. */
	share = $state(0);
	source: symbol | null = null;
}
</script>

<script lang="ts">
	import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
	import { untrack } from 'svelte';
	import type { Attachment } from 'svelte/attachments';
	import {
		changedPages,
		editedSize,
		editedViewport,
		movePage,
		originalPages,
		type PageEdit,
		splitPage,
		turnPage
	} from '@pyqs/core/pages';
	import ArrowLeftIcon from '@lucide/svelte/icons/arrow-left';
	import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
	import ColumnsIcon from '@lucide/svelte/icons/columns-2';
	import RotateCwIcon from '@lucide/svelte/icons/rotate-cw';
	import TrashIcon from '@lucide/svelte/icons/trash-2';
	import ZoomInIcon from '@lucide/svelte/icons/zoom-in';
	import ZoomOutIcon from '@lucide/svelte/icons/zoom-out';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import { loadPdfOpener } from '#lib/pdf/pdfjs.js';

	interface Props {
		/** Finds the PDF's address. Called again when it changes. */
		source: () => Promise<string>;
		/** Told the address once that PDF is open, and null while there is none. */
		onopened?: (url: string | null) => void;
		label: string;
		sync?: ScrollSync;
		/** Shows the page tools. Changes are described in `pages`, and the file itself stays as it is. */
		editable?: boolean;
		pages?: PageEdit[] | null;
		class?: string;
	}

	let { source, onopened, label, sync, editable = false, pages = $bindable(null), class: className = '' }: Props = $props();

	const me = Symbol('viewer');
	let pdf = $state.raw<PDFDocumentProxy | null>(null);
	let sizes = $state.raw<{ width: number; height: number }[]>([]);
	let problem = $state<string | null>(null);
	let zoom = $state(1);
	let turn = $state(0);
	let attempt = $state(0);
	let editing = $state(false);
	let scroller = $state<HTMLElement | null>(null);

	$effect(() => {
		const getSource = source;
		void attempt;
		let cancelled = false;
		let task: PDFDocumentLoadingTask | undefined;
		pdf = null;
		untrack(() => onopened?.(null));
		problem = null;
		turn = 0;
		editing = false;

		(async () => {
			try {
				const [open, url] = await Promise.all([loadPdfOpener(), getSource()]);
				if (cancelled) return;
				task = open({ url });
				const opened = await task.promise;
				const pages = await Promise.all(Array.from({ length: opened.numPages }, (_, i) => opened.getPage(i + 1)));
				if (cancelled) return;
				sizes = pages.map((page) => page.getViewport({ scale: 1 }));
				pdf = opened;
				onopened?.(url);
			} catch (e) {
				if (!cancelled) problem = e instanceof Error ? e.message : 'This PDF could not be opened.';
			}
		})();

		return () => {
			cancelled = true;
			void task?.destroy();
		};
	});

	const shown = $derived(pages ?? originalPages(sizes.length));
	const setPages = (next: PageEdit[]) => (pages = changedPages(next, sizes.length));
	const change = (index: number, next: PageEdit[]) => setPages(shown.toSpliced(index, 1, ...next));

	/** The size a page is shown at, with the turn for viewing included. */
	const sizeOf = (edit: PageEdit) => editedSize(turnPage(edit, turn), sizes[edit.page - 1] ?? { width: 1, height: Math.SQRT2 });
	const canSplit = (edit: PageEdit) => {
		const { width, height } = sizeOf(edit);
		return !edit.half && width > height;
	};

	/** Draws a page once it is near the visible area. */
	function drawPage(doc: PDFDocumentProxy, edit: PageEdit, scaleTo: number, viewTurn: number): Attachment<HTMLCanvasElement> {
		return (canvas) => {
			let task: RenderTask | undefined;
			const observer = new IntersectionObserver(
				async ([entry]) => {
					if (!entry.isIntersecting) return;
					observer.disconnect();
					try {
						const page = await doc.getPage(edit.page);
						const pixels = Math.min(canvas.clientWidth * window.devicePixelRatio, 2400);
						const { viewport, width, height } = editedViewport(page, turnPage(edit, viewTurn), (w) => pixels / w);
						canvas.width = Math.floor(width);
						canvas.height = Math.floor(height);
						task = page.render({ canvas, viewport });
						await task.promise;
						canvas.dataset.rendered = String(scaleTo);
					} catch {
						// Cancelled because the paper, zoom or rotation changed.
					}
				},
				{ root: scroller, rootMargin: '400px 0px' }
			);
			observer.observe(canvas);
			return () => {
				observer.disconnect();
				task?.cancel();
			};
		};
	}

	function onscroll() {
		if (!sync || !scroller) return;
		// Moving because of the other viewer must not move that one back.
		if (sync.source !== null && sync.source !== me) return;
		const room = scroller.scrollHeight - scroller.clientHeight;
		sync.source = me;
		sync.share = room > 0 ? scroller.scrollTop / room : 0;
	}

	$effect(() => {
		if (!sync || !scroller) return;
		const share = sync.share;
		if (sync.source === me) return;
		scroller.scrollTop = share * (scroller.scrollHeight - scroller.clientHeight);
	});

	const takeControl = () => {
		if (sync) sync.source = me;
	};
</script>

<section class="flex min-h-0 flex-col {className}" aria-label={label}>
	<div class="flex items-center justify-between gap-2 pb-2">
		<p class="text-muted-foreground text-xs" aria-live="polite">
			{pdf ? `${shown.length} page${shown.length === 1 ? '' : 's'}${pages ? ', changed' : ''}` : ''}
		</p>
		<div class="flex gap-1">
			<Button variant="ghost" size="icon-xs" aria-label="Zoom out" disabled={zoom <= 0.5} onclick={() => (zoom -= 0.25)}>
				<ZoomOutIcon />
			</Button>
			<Button variant="ghost" size="icon-xs" aria-label="Zoom in" disabled={zoom >= 3} onclick={() => (zoom += 0.25)}>
				<ZoomInIcon />
			</Button>
			{#if editable}
				<Button variant={editing ? 'default' : 'outline'} size="xs" aria-pressed={editing} disabled={!pdf} onclick={() => (editing = !editing)}>
					{editing ? 'Done' : 'Edit pages'}
				</Button>
			{:else}
				<Button variant="ghost" size="icon-xs" aria-label="Rotate" onclick={() => (turn = (turn + 90) % 360)}>
					<RotateCwIcon />
				</Button>
			{/if}
		</div>
	</div>
	{#if editing}
		<div class="flex flex-wrap gap-1 pb-2">
			<Button variant="outline" size="xs" onclick={() => setPages(shown.map((p) => turnPage(p)))}><RotateCwIcon /> Rotate all</Button>
			<Button variant="outline" size="xs" disabled={!shown.some(canSplit)} onclick={() => setPages(shown.flatMap((p) => (canSplit(p) ? splitPage(p) : [p])))}>
				<ColumnsIcon /> Split all
			</Button>
			<Button variant="ghost" size="xs" disabled={!pages} onclick={() => (pages = null)}>Undo all</Button>
		</div>
	{/if}
	<!-- svelte-ignore a11y_no_noninteractive_tabindex (keyboard users need to scroll the pages) -->
	<div
		bind:this={scroller}
		class="bg-muted/60 focus-visible:outline-ring min-h-0 flex-1 overflow-auto rounded-2xl border p-3 focus-visible:outline-2"
		role="region"
		aria-label="{label} pages"
		tabindex="0"
		{onscroll}
		onpointerenter={takeControl}
		onfocus={takeControl}
	>
		{#if problem}
			<div class="flex h-full flex-col items-center justify-center gap-3 p-6 text-center text-sm">
				<p class="text-destructive">Couldn't open this PDF. {problem}</p>
				<Button size="sm" variant="outline" onclick={() => attempt++}>Try again</Button>
			</div>
		{:else if !pdf}
			<div class="text-muted-foreground flex h-full items-center justify-center gap-2 p-6 text-sm"><Spinner /> Loading…</div>
		{:else}
			{@const doc = pdf}
			<ol class={editing ? 'mx-auto grid grid-cols-2 items-start gap-3' : 'mx-auto space-y-3'} style:width="{zoom * 100}%">
				{#each shown as edit, i (`${edit.page}-${edit.half}`)}
					{@const size = sizeOf(edit)}
					<li>
						<!-- svelte-ignore a11y_no_interactive_element_to_noninteractive_role (a drawn page is a picture) -->
						<canvas
							{@attach drawPage(doc, edit, editing ? zoom / 2 : zoom, turn)}
							class="shadow-soft w-full rounded-md bg-white"
							style:aspect-ratio={`${size.width} / ${size.height}`}
							role="img"
							aria-label="Page {i + 1} of {shown.length}"
						></canvas>
						{#if editing}
							<div class="flex flex-wrap items-center justify-center gap-0.5 pt-1" role="group" aria-label="Page {i + 1} tools">
								<Button variant="ghost" size="icon-xs" title="Move earlier" aria-label="Move page {i + 1} earlier" disabled={i === 0} onclick={() => setPages(movePage(shown, i, i - 1))}>
									<ArrowLeftIcon />
								</Button>
								<span class="min-w-5 text-center text-xs font-bold tabular-nums">{i + 1}</span>
								<Button variant="ghost" size="icon-xs" title="Move later" aria-label="Move page {i + 1} later" disabled={i === shown.length - 1} onclick={() => setPages(movePage(shown, i, i + 1))}>
									<ArrowRightIcon />
								</Button>
								<Button variant="ghost" size="icon-xs" title="Rotate" aria-label="Rotate page {i + 1}" onclick={() => change(i, [turnPage(edit)])}>
									<RotateCwIcon />
								</Button>
								<Button variant="ghost" size="icon-xs" title="Split into two pages" aria-label="Split page {i + 1}" disabled={!canSplit(edit)} onclick={() => change(i, splitPage(edit))}>
									<ColumnsIcon />
								</Button>
								<Button variant="ghost" size="icon-xs" title="Remove" aria-label="Remove page {i + 1}" disabled={shown.length === 1} onclick={() => change(i, [])}>
									<TrashIcon />
								</Button>
							</div>
						{/if}
					</li>
				{/each}
			</ol>
		{/if}
	</div>
</section>
