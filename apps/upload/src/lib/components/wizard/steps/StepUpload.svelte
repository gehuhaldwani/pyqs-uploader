<script lang="ts">
import FileUpIcon from '@lucide/svelte/icons/file-up';
import PencilIcon from '@lucide/svelte/icons/pencil';
import WandIcon from '@lucide/svelte/icons/wand-sparkles';
import { buildPyqName, parseUploadedFilename } from '@pyqs/core/naming/scheme';
import { Button, buttonVariants } from '@pyqs/ui/button';
import { Checkbox } from '@pyqs/ui/checkbox';
import Doodle from '@pyqs/ui/doodle';
import * as Field from '@pyqs/ui/field';
import * as Form from '@pyqs/ui/form';
import PdfPages, { type PdfStatus } from '@pyqs/ui/pdf-pages';
import { Spinner } from '@pyqs/ui/spinner';
import { cn } from '@pyqs/ui/utils';
import type { Component, ComponentProps } from 'svelte';
import { fileProxy } from 'sveltekit-superforms';
import type PdfEditor from '#lib/components/editor/PdfEditor.svelte';
import { getWizard } from '#lib/wizard/wizard.svelte.js';

const wizard = getWizard();
const form = wizard.form;
const { form: formData } = form;
const file = fileProxy(form, 'file');

let dragging = $state(false);
let preview = $state<PdfStatus>({ state: 'idle' });

/** The editor is about 3 MB, so it's only loaded when someone opens it. */
let Editor = $state.raw<Component<ComponentProps<typeof PdfEditor>> | null>(null);
let opening = $state(false);
let editing = $state(false);
let editorProblem = $state<string | null>(null);
/** The file as it was chosen, and what the editor made of it. */
let edit = $state.raw<{ original: File; edited: File } | null>(null);

const chosen = $derived($formData.file);
const original = $derived(edit && edit.edited === chosen ? edit.original : null);
/** What the uploaded file's own name says, if it follows (or nearly follows) the scheme. */
const fromName = $derived.by(() => {
	const parsed = chosen ? parseUploadedFilename(chosen.name) : null;
	return parsed ? `${buildPyqName(parsed)}.pdf` : null;
});
/** The details match the file name (filled in automatically, or typed the same). */
const matchesName = $derived(fromName !== null && fromName === wizard.filename.name);

function useFile(next: File) {
	$formData.file = next;
	$formData.confirmed = false;
}

async function openEditor() {
	// Left out of the server build, where it would count towards the Worker's size limit.
	if (import.meta.env.SSR) return;
	opening = true;
	editorProblem = null;
	try {
		Editor ??= (await import('#lib/components/editor/PdfEditor.svelte')).default;
		editing = true;
	} catch {
		editorProblem = "The editor didn't load. Check your connection and try again.";
	} finally {
		opening = false;
	}
}

async function onEdited(edited: File) {
	edit = { original: original ?? chosen, edited };
	useFile(edited);
	// Autosave waits a moment, and a reload before that would bring back what was just hidden.
	await wizard.saveDraftNow();
}

function onFileChosen() {
	edit = null;
	$formData.confirmed = false;
	const picked = $file?.[0];
	if (picked) wizard.prefillFromFilename(picked.name);
}

function onDrop(event: DragEvent) {
	event.preventDefault();
	dragging = false;
	const dropped = event.dataTransfer?.files;
	if (dropped?.length) {
		$file = dropped;
		onFileChosen();
	}
}
</script>

<Field.Group>
	<Form.Field {form} name="file">
		<Form.Control>
			{#snippet children({ props })}
				<Form.Label>Question paper (PDF)</Form.Label>
				<!-- Same dashed board card as the site's "Got a paper we're missing?" box. -->
				<label
					class={cn(
						'border-field bg-card/70 flex cursor-pointer flex-col items-center gap-3 rounded-3xl border-2 border-dashed p-6 text-center transition-[background-color,border-color,translate] sm:flex-row sm:text-left',
						'focus-within:outline-ring hover:bg-muted/60 focus-within:outline-2 focus-within:outline-offset-2',
						dragging && 'border-primary bg-sticky-blue/40 -translate-y-0.5'
					)}
					ondragover={(e) => {
						e.preventDefault();
						dragging = true;
					}}
					ondragleave={() => (dragging = false)}
					ondrop={onDrop}
				>
					<Doodle name="papers" class="text-foreground size-16 shrink-0 -rotate-3" />
					<span class="min-w-0 flex-1">
						{#if chosen}
							<span class="block font-bold break-words">{chosen.name}</span>
							<span class="text-muted-foreground block text-sm">Tap to choose a different file</span>
						{:else}
							<span class="block text-lg font-bold">Tap to choose a PDF</span>
							<span class="text-muted-foreground block text-sm">or drop it here · up to 25 MB</span>
						{/if}
					</span>
					<span class={buttonVariants({ variant: chosen ? 'outline' : 'default', size: 'sm' })} aria-hidden="true">
						<FileUpIcon />
						{chosen ? 'Change' : 'Choose file'}
					</span>
					<input
						{...props}
						type="file"
						accept=".pdf,application/pdf"
						class="sr-only"
						bind:files={$file}
						onchange={onFileChosen}
					/>
				</label>
			{/snippet}
		</Form.Control>
		{#if matchesName}
			<Form.Description>Details filled in from the file name. Check them in the next steps.</Form.Description>
		{:else if fromName && chosen}
			<Button
				type="button"
				variant="ghost"
				size="sm"
				class="self-start"
				onclick={() => wizard.prefillFromFilename(chosen.name, { force: true })}
			>
				<WandIcon />
				Fill in details from “{chosen.name}”
			</Button>
		{/if}
		<Form.FieldErrors />
	</Form.Field>

	<p class="text-muted-foreground text-sm">
		Papers on the site are public, so cover your name and roll number before you scan, or hide them here with Edit PDF.
	</p>

	{#if chosen && preview.state === 'ready'}
		<div class="flex flex-wrap items-center gap-2">
			<Button variant="outline" size="sm" disabled={opening} onclick={openEditor}>
				{#if opening}<Spinner />{:else}<PencilIcon />{/if}
				Edit PDF
			</Button>
			{#if original}
				<Button variant="ghost" size="sm" onclick={() => useFile(original)}>Go back to the original</Button>
			{/if}
			{#if editorProblem}<p class="text-destructive text-sm" role="alert">{editorProblem}</p>{/if}
		</div>
	{/if}

	<PdfPages file={chosen} bind:status={preview} />

	<Form.Field {form} name="confirmed">
		<div class="flex items-start gap-2">
			<Form.Control>
				{#snippet children({ props })}
					<Checkbox {...props} bind:checked={$formData.confirmed} disabled={preview.state !== 'ready'} class="mt-0.5" />
					<Form.Label class="leading-snug font-normal">
						I've checked every page: nothing missing, the right way up, and readable
					</Form.Label>
				{/snippet}
			</Form.Control>
		</div>
		<Form.FieldErrors />
	</Form.Field>
</Field.Group>

{#if editing && Editor && chosen}
	<Editor file={chosen} onsave={onEdited} onclose={() => (editing = false)} />
{/if}
