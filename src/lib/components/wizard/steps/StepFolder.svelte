<script lang="ts">
	import CloudOffIcon from '@lucide/svelte/icons/cloud-off';
	import FolderIcon from '@lucide/svelte/icons/folder';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as Form from '#lib/components/ui/form/index.js';
	import FolderPicker from '#lib/components/wizard/FolderPicker.svelte';
	import { getWizard } from '#lib/wizard/wizard.svelte.js';

	const wizard = getWizard();
	const form = wizard.form;
	const { form: formData } = form;

	/** Search is open when there's no folder yet, or the user asked to change it. */
	let changing = $state(false);
	const searching = $derived(changing || !$formData.folder);

	/** Quick picks such as `mid` / `end`. `OLD` holds old-syllabus papers, so it isn't suggested. */
	const subfolders = $derived(
		$formData.folder ? wizard.tree.children($formData.folder).filter((s) => s.toUpperCase() !== 'OLD') : []
	);

	/** Headline + context. `mid`, `end`, `OLD` and `OTHERS` mean little alone, so they keep their subject. */
	const folderParts = $derived.by(() => {
		const segments = $formData.folder.split('/');
		const keep = segments.length > 1 && /^(mid|end|old|others)$/i.test(segments.at(-1)!) ? 2 : 1;
		return {
			name: segments.slice(-keep).join(' › '),
			parent: segments.slice(0, -keep).join(' › ')
		};
	});

	function selectFolder(folder: string) {
		$formData.folder = folder;
		form.errors.update((e) => ({ ...e, folder: undefined }));
		changing = false;
	}
</script>

<Field.Group>
	{#if wizard.tree.status === 'error'}
		<Alert.Root>
			<CloudOffIcon />
			<Alert.Title>Couldn't load the folder list</Alert.Title>
			<Alert.Description>
				<p>
					{$formData.folder
						? 'You can carry on with this folder. It is checked when you upload.'
						: 'Try again in a moment.'}
				</p>
				<Button type="button" variant="outline" size="sm" class="mt-2" onclick={() => wizard.tree.load()}>
					Try again
				</Button>
			</Alert.Description>
		</Alert.Root>
	{/if}

	<Form.Field {form} name="folder">
		<Form.Control>
			{#snippet children({ props })}
				<Form.Label>Upload to</Form.Label>
				{#if $formData.folder}
					<div class="bg-muted/60 flex items-center gap-3 rounded-2xl border p-2 pl-3">
						<FolderIcon class="text-folder fill-folder/25 size-5 shrink-0" />
						<span class="min-w-0 flex-1 text-sm">
							<span class="block truncate font-medium">{folderParts.name}</span>
							{#if folderParts.parent}
								<span class="text-muted-foreground block truncate text-xs">{folderParts.parent}</span>
							{/if}
						</span>
						<Button {...props} type="button" variant="outline" size="sm" onclick={() => (changing = !changing)}>
							{changing ? 'Cancel' : 'Change'}
						</Button>
					</div>
				{:else}
					<!-- Keeps the field focusable for error focus; the search below is the real input. -->
					<span {...props} tabindex="-1" class="sr-only">No folder chosen yet</span>
				{/if}
			{/snippet}
		</Form.Control>

		{#if subfolders.length && !searching}
			<div class="flex flex-wrap items-center gap-1.5 text-sm">
				<span class="scribble">pick a subfolder:</span>
				{#each subfolders as sub (sub)}
					<Button type="button" variant="outline" size="xs" onclick={() => selectFolder(`${$formData.folder}/${sub}`)}>
						{sub}
					</Button>
				{/each}
			</div>
		{/if}
		<Form.FieldErrors />
	</Form.Field>

	{#if searching}
		<FolderPicker tree={wizard.tree} current={$formData.folder} onselect={selectFolder} />
	{/if}
</Field.Group>
