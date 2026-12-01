<script lang="ts">
	import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
	import CopyIcon from '@lucide/svelte/icons/copy';
	import Doodle from '#lib/components/Doodle.svelte';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import * as Form from '#lib/components/ui/form/index.js';
	import { folderLabel } from '#lib/pyq/path.js';
	import { EXAM_TYPE_LABELS, MONTHS } from '#lib/pyq/scheme.js';
	import { STEP, type Step } from '#lib/pyq/schema.js';
	import { getWizard } from '#lib/wizard/wizard.svelte.js';

	const wizard = getWizard();
	const form = wizard.form;
	const { form: formData, message, errors } = form;

	const exam = $derived(
		[EXAM_TYPE_LABELS[$formData.type], $formData.no, $formData.back ? '(back paper)' : null]
			.filter((p) => p !== null)
			.join(' ')
	);
	const date = $derived(
		[
			$formData.date,
			$formData.month ? MONTHS[$formData.month - 1].replace(/^./, (c) => c.toUpperCase()) : null,
			$formData.year
		]
			.filter((p) => p !== null)
			.join(' ')
	);
	const credit = $derived(
		[$formData.contributor.name, $formData.contributor.course, $formData.contributor.batch]
			.filter(Boolean)
			.join(' · ')
	);
</script>

{#snippet row(label: string, value: string, step: Step)}
	<div class="flex items-baseline justify-between gap-4 py-2">
		<dt class="scribble w-24 shrink-0">{label.toLowerCase()}</dt>
		<dd class="min-w-0 flex-1 truncate text-sm font-medium">{value || '—'}</dd>
		<Button type="button" variant="link" size="xs" onclick={() => wizard.goTo(step)}>Edit</Button>
	</div>
{/snippet}

<div class="space-y-4">
	{#if $message?.type === 'error'}
		<Alert.Root variant="destructive">
			<CircleAlertIcon />
			<Alert.Title>Upload failed</Alert.Title>
			<Alert.Description>{$message.text}</Alert.Description>
		</Alert.Root>
	{/if}

	<!-- The file name, pinned to the board like the site's sticky notes. -->
	<div class="sticky-note bg-sticky-yellow mx-1 mt-2 -rotate-1 px-5 pt-4 pb-5">
		<Doodle name="pin" class="absolute -top-3 left-1/2 size-7 -translate-x-1/2" />
		<p class="font-excalifont text-sticky-ink/70">will be saved as</p>
		<p class="font-mono text-sm font-semibold break-all">{wizard.filename.name}</p>
		<p class="text-sticky-ink/70 mt-1 text-xs break-all">in {folderLabel($formData.folder)}</p>
	</div>

	<dl class="divide-y">
		{@render row('File', $formData.file?.name ?? '', STEP.upload)}
		{@render row('Folder', folderLabel($formData.folder), STEP.folder)}
		{@render row(
			'Subjects',
			$formData.subjects.map((s) => (s.specialization ? `${s.code} (${s.specialization})` : s.code)).join(', '),
			STEP.subjects
		)}
		{@render row('Exam', exam, STEP.exam)}
		{@render row('Date', date, STEP.exam)}
		{@render row('Set', $formData.set, STEP.exam)}
		{@render row('Credit', credit, STEP.credits)}
	</dl>

	{#if wizard.isDuplicate || $errors.allowDuplicate}
		<div class="sticky-note bg-sticky-orange flex gap-3 p-4">
			<CopyIcon class="mt-0.5 size-5 shrink-0" />
			<div class="space-y-3 text-sm">
				<p class="font-bold">This paper may already be on the site</p>
				<p>
					<span class="font-mono">{wizard.filename.name}</span> is already in this folder. Check the site first. If
					yours is a clearer or more complete scan, you can still upload it and a maintainer will compare them.
				</p>
				<Form.Field {form} name="allowDuplicate">
					<div class="flex items-center gap-2">
						<Form.Control>
							{#snippet children({ props })}
								<Checkbox {...props} bind:checked={$formData.allowDuplicate} />
								<Form.Label class="text-sticky-ink font-semibold">Upload anyway and replace the existing file</Form.Label>
							{/snippet}
						</Form.Control>
					</div>
					<Form.FieldErrors />
				</Form.Field>
			</div>
		</div>
	{/if}
</div>
