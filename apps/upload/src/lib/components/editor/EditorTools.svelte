<script lang="ts" module>
export const HIDE_TOOL = 'hide';
</script>

<script lang="ts">
import { AnnotationLayer, AnnotationMenu, type AnnotationRenderer, useAnnotation } from '@embedpdf/svelte/annotation';
import { useHistory, useHistoryState } from '@embedpdf/svelte/history';
import { useInteraction, useInteractionState } from '@embedpdf/svelte/interaction';
import { usePageEdit } from '@embedpdf/svelte/page-edit';
import { PageView } from '@embedpdf/svelte/page-view';
import { useRedactionState } from '@embedpdf/svelte/redaction';
import { RenderLayer } from '@embedpdf/svelte/render';
import { useDocument, useDocuments, usePageList } from '@embedpdf/svelte/runtime';
import { Stage, useStage, useStageState } from '@embedpdf/svelte/stage';
import ArrowLeftIcon from '@lucide/svelte/icons/arrow-left';
import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
import RedoIcon from '@lucide/svelte/icons/redo-2';
import RotateCwIcon from '@lucide/svelte/icons/rotate-cw';
import SquareIcon from '@lucide/svelte/icons/square';
import TrashIcon from '@lucide/svelte/icons/trash-2';
import UndoIcon from '@lucide/svelte/icons/undo-2';
import { MAX_FILE_BYTES } from '@pyqs/core/limits';
import { Button } from '@pyqs/ui/button';
import { Spinner } from '@pyqs/ui/spinner';
import type { Attachment } from 'svelte/attachments';
import { SvelteSet } from 'svelte/reactivity';
import HiddenArea from './HiddenArea.svelte';

interface Props {
	/** Makes the PDF to upload from the one being edited, which stays as it is. Null when it would be the same. */
	finish: (edited: Uint8Array, changed: boolean) => Promise<Uint8Array | null>;
	/** Called with the new PDF, or null when nothing was changed. */
	onsave: (bytes: Uint8Array | null) => Promise<void>;
	oncancel: () => void;
	/** Reported back so closing can ask first. */
	changed?: boolean;
	saving?: boolean;
}

let { finish, onsave, oncancel, changed = $bindable(false), saving = $bindable(false) }: Props = $props();

const documents = useDocuments();
const document = useDocument();
const pages = usePageList();
const pageEdit = usePageEdit();
const stage = useStage();
const view = useStageState();
const interaction = useInteraction();
const tool = useInteractionState((state) => state.activeToolId);
const annotation = useAnnotation();
const hidden = useRedactionState();
const history = useHistory();
const past = useHistoryState();

const looks: AnnotationRenderer[] = [{ for: ({ subtype }) => subtype === 'redact', component: HiddenArea }];

let busy = $state(false);
let problem = $state<string | null>(null);

const index = $derived(view.currentPageIndex);
const page = $derived(pages.current[index]);
const hiding = $derived(tool.current === HIDE_TOOL);

$effect(() => {
	changed = document.hasUnsavedChanges;
});

async function run(work: () => Promise<unknown>) {
	if (busy) return;
	busy = true;
	problem = null;
	try {
		await work();
	} catch (error) {
		console.error('[editor]', error);
		problem = "That didn't work. Try again.";
	} finally {
		busy = false;
	}
}

const move = (by: -1 | 1) =>
	run(async () => {
		const other = pages.current[index + by];
		if (!page || !other) return;
		const { ref } = page;
		await pageEdit.reorder([ref], by < 0 ? { before: other.ref } : { after: other.ref });
		stage.goToPage(ref);
	});

/** Where a drag with the Hide tool started, and whether its box has been added since. */
let start: { x: number; y: number } | null = null;
let drawing: Promise<boolean> | null = null;

/** A new box takes a moment to reach the document, and Done could be tapped before that. */
function boxDrawn(event: PointerEvent) {
	const dragged = start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 4;
	start = null;
	if (!dragged) return;
	const { promise, resolve } = Promise.withResolvers<boolean>();
	const finished = (added: boolean) => {
		clearTimeout(timer);
		for (const stop of stops) stop();
		if (drawing === promise) drawing = null;
		resolve(added);
	};
	const stops = [annotation.onCreated(() => finished(true)), annotation.onUpdated(() => finished(true))];
	const timer = setTimeout(() => finished(false), 3000);
	drawing = promise;
}

const save = () =>
	run(async () => {
		saving = true;
		try {
			if (drawing && !(await drawing)) {
				problem = "The last box wasn't added. Check the page, then tap Done again.";
				return;
			}
			// This waits for changes on their way to the file, so it comes before asking whether there were any.
			const edited = await documents.download(undefined, { mode: 'rewrite' });
			const bytes = await finish(edited, document.hasUnsavedChanges);
			if (bytes && bytes.byteLength > MAX_FILE_BYTES) problem = 'The edited PDF is larger than 25 MB. Remove a page, or cancel to keep the file as it was.';
			else await onsave(bytes);
		} finally {
			saving = false;
		}
	});

/** Pages whose small picture is on screen or close to it. Drawing all of them would be too much for a phone. */
const nearby = new SvelteSet<number>();

function watch(page: number): Attachment<HTMLElement> {
	return (node) => {
		const observer = new IntersectionObserver((entries) => (entries.at(-1)?.isIntersecting ? nearby.add(page) : nearby.delete(page)), {
			root: node.closest('ol'),
			rootMargin: '0px 300px'
		});
		observer.observe(node);
		return () => {
			observer.disconnect();
			nearby.delete(page);
		};
	};
}
</script>

<div class="flex flex-wrap items-center justify-center gap-1 border-b px-3 py-2" role="group" aria-label="Tools for page {index + 1}">
	<Button variant="outline" size="sm" disabled={busy || !page} onclick={() => run(() => pageEdit.rotateBy([page.ref], 90))}>
		<RotateCwIcon /> Rotate
	</Button>
	<Button
		variant={hiding ? 'default' : 'outline'}
		size="sm"
		aria-pressed={hiding}
		disabled={busy}
		onclick={() => interaction.activateTool(hiding ? 'pan' : HIDE_TOOL)}
	>
		<SquareIcon class="fill-current" /> Hide
	</Button>
	<Button variant="outline" size="sm" disabled={busy || pages.current.length < 2} onclick={() => run(() => pageEdit.delete([page.ref]))}>
		<TrashIcon /> Remove<span class="sr-only"> page {index + 1}</span>
	</Button>
	<span class="flex">
		<Button variant="ghost" size="icon-sm" title="Move page earlier" aria-label="Move page {index + 1} earlier" disabled={busy || index === 0} onclick={() => move(-1)}>
			<ArrowLeftIcon />
		</Button>
		<Button
			variant="ghost"
			size="icon-sm"
			title="Move page later"
			aria-label="Move page {index + 1} later"
			disabled={busy || index >= pages.current.length - 1}
			onclick={() => move(1)}
		>
			<ArrowRightIcon />
		</Button>
		<Button variant="ghost" size="icon-sm" title="Undo" aria-label="Undo" disabled={busy || !past.canUndo} onclick={() => run(async () => history.undo())}>
			<UndoIcon />
		</Button>
		<Button variant="ghost" size="icon-sm" title="Redo" aria-label="Redo" disabled={busy || !past.canRedo} onclick={() => run(async () => history.redo())}>
			<RedoIcon />
		</Button>
	</span>
</div>

<p class="text-muted-foreground px-3 py-1.5 text-center text-xs" role="status">
	{#if hiding}
		Drag a box over your name, roll number or anything else that shouldn't be public.
	{:else}
		Page {index + 1} of {pages.current.length}{hidden.pendingCount ? ` · ${hidden.pendingCount} hidden part${hidden.pendingCount === 1 ? '' : 's'}` : ''}
	{/if}
</p>

<div
	class="flex min-h-0 flex-1 flex-col"
	data-pdf-pages
	inert={saving}
	onpointerdowncapture={(event) => (start = hiding ? { x: event.clientX, y: event.clientY } : null)}
	onpointerupcapture={boxDrawn}
>
	<Stage class="bg-muted min-h-0 flex-1">
		<RenderLayer />
		<AnnotationLayer renderers={looks} />
		{#snippet overlay()}
			<AnnotationMenu placement="bottom">
				<Button size="xs" onclick={() => run(() => annotation.selection.delete())}><TrashIcon /> Remove box</Button>
			</AnnotationMenu>
		{/snippet}
	</Stage>
</div>

{#if pages.current.length > 1}
	<ol class="flex shrink-0 gap-2 overflow-x-auto border-t p-3" aria-label="Pages">
		{#each pages.current as item (item.ref.objectNumber)}
			<li class="first:ml-auto last:mr-auto" {@attach watch(item.ref.objectNumber)}>
				<button
					type="button"
					class={[
						'focus-visible:outline-ring flex h-full flex-col items-center justify-end gap-1 rounded-lg border-2 p-1 text-xs font-bold tabular-nums focus-visible:outline-2',
						item.index === index ? 'border-primary' : 'border-transparent'
					]}
					aria-label="Page {item.index + 1}"
					aria-current={item.index === index ? 'page' : undefined}
					onclick={() => stage.goToPage(item.ref)}
				>
					{#if nearby.has(item.ref.objectNumber)}
						<PageView page={item.ref} width={48}><RenderLayer /></PageView>
					{:else}
						<span class="block w-12 bg-white" style:aspect-ratio={item.rotation % 180 ? item.size.height / item.size.width : item.size.width / item.size.height}
						></span>
					{/if}
					{item.index + 1}
				</button>
			</li>
		{/each}
	</ol>
{/if}

<div class="flex flex-wrap items-center justify-end gap-2 border-t p-3">
	{#if problem}<p class="text-destructive mr-auto text-sm" role="alert">{problem}</p>{/if}
	<Button variant="outline" disabled={busy} onclick={oncancel}>Cancel</Button>
	<Button disabled={busy} onclick={save}>
		{#if busy}<Spinner />{/if} Done
	</Button>
</div>
