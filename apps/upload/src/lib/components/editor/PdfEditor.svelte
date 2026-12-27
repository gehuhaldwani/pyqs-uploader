<script lang="ts" module>
import { type LocalEngine, localEngine } from '@embedpdf/engine';
import { annotationPlugin } from '@embedpdf/svelte/annotation';
import { historyPlugin } from '@embedpdf/svelte/history';
import { interactionPlugin } from '@embedpdf/svelte/interaction';
import { pageEditPlugin } from '@embedpdf/svelte/page-edit';
import { redactionPlugin } from '@embedpdf/svelte/redaction';
import { renderPlugin } from '@embedpdf/svelte/render';
import { DocumentGate, Viewer } from '@embedpdf/svelte/runtime';
import { stagePlugin } from '@embedpdf/svelte/stage';
import { HIDE_TOOL } from './EditorTools.svelte';

const plugins = [
	// One page at a time, so it's always clear which page the buttons change.
	stagePlugin({ flow: 'paged', zoom: { mode: 'fit-page' }, padding: 16 }),
	renderPlugin(),
	interactionPlugin({ defaultTool: 'pan' }),
	// The library's own redact tool also selects text. This one always draws a box.
	annotationPlugin({ tools: [{ id: HIDE_TOOL, extends: 'redact', enables: ['annotation-draw', 'annotation-edit'] }] }),
	redactionPlugin(),
	pageEditPlugin(),
	historyPlugin()
];
</script>

<script lang="ts">
import { Button } from '@pyqs/ui/button';
import * as Dialog from '@pyqs/ui/dialog';
import { Spinner } from '@pyqs/ui/spinner';
import { onMount } from 'svelte';
import { goto } from '$app/navigation';
import { page } from '$app/state';
import EditorTools from './EditorTools.svelte';
import { finishPdf } from './finish.js';

interface Props {
	file: File;
	/** The editor closes once this is done. */
	onsave: (file: File) => Promise<void>;
	onclose: () => void;
}

let { file, onsave, onclose }: Props = $props();

let changed = $state(false);
let asking = $state(false);

const source = async () => ({ kind: 'bytes' as const, bytes: new Uint8Array(await file.arrayBuffer()) });

let saving = $state(false);
/** Set while the browser goes back because the editor is closing, or forward because it stays open. */
let leaving = false;
let returning = false;

let engine: LocalEngine;
const start = () => {
	engine = localEngine();
	return engine;
};

// The editor gets its own history entry, so a phone's Back button closes it and not the step behind it.
onMount(() => {
	void goto('', { state: { ...page.state }, shallow: true });
});

function onpopstate() {
	if (returning) {
		returning = false;
	} else if (leaving || !(changed || saving)) {
		onclose();
	} else {
		returning = true;
		history.forward();
		asking = !saving;
	}
}

/** Drops the editor's history entry, which closes it. */
function leave() {
	if (leaving) return;
	leaving = true;
	history.back();
}

function close() {
	if (saving) return;
	if (changed) asking = true;
	else leave();
}

async function save(bytes: Uint8Array | null) {
	if (bytes) await onsave(new File([bytes as Uint8Array<ArrayBuffer>], file.name, { type: 'application/pdf' }));
	leave();
}
</script>

<svelte:window {onpopstate} />

{#snippet waiting()}
	<div class="text-muted-foreground flex flex-1 items-center justify-center gap-2 text-sm" role="status"><Spinner /> Opening the editor…</div>
{/snippet}

{#snippet failed()}
	<div class="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center text-sm" role="alert">
		<p>This PDF couldn't be opened for editing. You can still upload it as it is.</p>
		<Button variant="outline" onclick={leave}>Close</Button>
	</div>
{/snippet}

<Dialog.Root bind:open={() => true, (open) => !open && close()}>
	<Dialog.Content
		showCloseButton={false}
		class="top-0 left-0 flex h-dvh w-full max-w-none translate-x-0 translate-y-0 flex-col gap-0 rounded-none p-0 ring-0 sm:max-w-none"
	>
		<Dialog.Header class="sr-only">
			<Dialog.Title>Edit PDF</Dialog.Title>
			<Dialog.Description>Rotate, move or remove pages, and hide parts that shouldn't be public.</Dialog.Description>
		</Dialog.Header>
		<Viewer engine={start} {plugins} initialDocuments={[{ source, name: file.name }]} accent="var(--primary)" fallback={waiting} error={failed}>
			<DocumentGate fallback={waiting} error={failed} locked={failed}>
				<EditorTools bind:changed bind:saving finish={(edited, different) => finishPdf(engine, edited, different)} onsave={save} oncancel={close} />
			</DocumentGate>
		</Viewer>
	</Dialog.Content>
</Dialog.Root>

<Dialog.Root bind:open={asking}>
	<Dialog.Content showCloseButton={false}>
		<Dialog.Header>
			<Dialog.Title>Discard your changes?</Dialog.Title>
			<Dialog.Description>The PDF stays as it was before you opened the editor.</Dialog.Description>
		</Dialog.Header>
		<Dialog.Footer>
			<Button variant="outline" onclick={() => (asking = false)}>Keep editing</Button>
			<Button onclick={leave}>Discard</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
