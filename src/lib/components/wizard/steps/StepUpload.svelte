<script lang="ts">
	import { fileProxy } from 'sveltekit-superforms';
	import FileUpIcon from '@lucide/svelte/icons/file-up';
	import WandIcon from '@lucide/svelte/icons/wand-sparkles';
	import Doodle from '#lib/components/Doodle.svelte';
	import { Button, buttonVariants } from '#lib/components/ui/button/index.js';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as Form from '#lib/components/ui/form/index.js';
	import PdfPages, { type PdfStatus } from '#lib/components/wizard/PdfPages.svelte';
	import { buildPyqName, parseUploadedFilename } from '#lib/pyq/scheme.js';
	import { cn } from '#lib/utils.js';
	import { getWizard } from '#lib/wizard/wizard.svelte.js';

	const wizard = getWizard();
	const form = wizard.form;
	const { form: formData } = form;
	const file = fileProxy(form, 'file');

	let dragging = $state(false);
	let preview = $state<PdfStatus>({ state: 'idle' });

	const chosen = $derived($formData.file);
	/** What the uploaded file's own name says, if it follows (or nearly follows) the scheme. */
	const fromName = $derived.by(() => {
		const parsed = chosen ? parseUploadedFilename(chosen.name) : null;
		return parsed ? `${buildPyqName(parsed)}.pdf` : null;
	});
	/** The details match the file name (filled in automatically, or typed the same). */
	const matchesName = $derived(fromName !== null && fromName === wizard.filename.name);

	function onFileChosen() {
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
						'border-input bg-card/70 flex cursor-pointer flex-col items-center gap-3 rounded-3xl border-2 border-dashed p-6 text-center transition-[background-color,border-color,translate] sm:flex-row sm:text-left',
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
							<span class="block truncate font-bold">{chosen.name}</span>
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

