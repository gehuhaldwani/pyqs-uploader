<script lang="ts">
import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
import CopyIcon from '@lucide/svelte/icons/copy';
import { folderLabel } from '@pyqs/core/naming/path';
import { STEP, type Step } from '@pyqs/core/naming/schema';
import { EXAM_TYPE_LABELS, MONTHS } from '@pyqs/core/naming/scheme';
import * as Alert from '@pyqs/ui/alert';
import { Button } from '@pyqs/ui/button';
import { Checkbox } from '@pyqs/ui/checkbox';
import DateWarning from '@pyqs/ui/date-warning';
import Doodle from '@pyqs/ui/doodle';
import * as Form from '@pyqs/ui/form';
import Turnstile from '#lib/components/Turnstile.svelte';
import { getWizard } from '#lib/wizard/wizard.svelte.js';

const wizard = getWizard();
const form = wizard.form;
const { form: formData, message, errors } = form;

const exam = $derived([EXAM_TYPE_LABELS[$formData.type], $formData.no, $formData.back ? '(back paper)' : null].filter((p) => p !== null).join(' '));
const date = $derived(
	[$formData.date, $formData.month ? MONTHS[$formData.month - 1].replace(/^./, (c) => c.toUpperCase()) : null, $formData.year]
		.filter((p) => p !== null)
		.join(' ')
);
const credit = $derived([$formData.contributor.name, $formData.contributor.course, $formData.contributor.batch].filter(Boolean).join(' · '));
</script>

{#snippet row(label: string, value: string, step: Step)}
	<div class="flex items-baseline gap-4 py-2">
		<dt class="scribble w-20 shrink-0 sm:w-24">{label.toLowerCase()}</dt>
		<dd class="flex min-w-0 flex-1 items-baseline justify-between gap-2 text-sm font-medium">
			<span class={['min-w-0 break-words', !value && 'text-muted-foreground font-normal']}>{value || 'Not given'}</span>
			<Button type="button" variant="link" size="xs" aria-label="Edit {label.toLowerCase()}" onclick={() => wizard.goTo(step)}>Edit</Button>
		</dd>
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

	<DateWarning day={$formData} hint="Exams are rarely held then. Check the date, or leave the day out if you're not sure." />

	{#if wizard.sameExam.length && !wizard.isDuplicate}
		<div class="sticky-note bg-sticky-orange flex gap-3 p-4">
			<CopyIcon class="mt-0.5 size-5 shrink-0" />
			<div class="min-w-0 space-y-1 text-sm">
				<p class="font-bold">We may already have this paper</p>
				{#each wizard.sameExam.slice(0, 3) as path (path)}
					<p class="font-mono text-xs break-all">{path}</p>
				{/each}
				<p>You can still send yours if it's clearer, or if you know the exact date.</p>
			</div>
		</div>
	{/if}

	{#if wizard.isDuplicate || $errors.allowDuplicate}
		<div class="sticky-note bg-sticky-orange flex gap-3 p-4">
			<CopyIcon class="mt-0.5 size-5 shrink-0" />
			<div class="space-y-3 text-sm">
				<p class="font-bold">We already have this paper</p>
				<p>
					<span class="font-mono">{wizard.filename.name}</span> is already in this folder. If
					yours is clearer or more complete, send it anyway and a maintainer will compare them.
				</p>
				<Form.Field {form} name="allowDuplicate">
					<div class="flex items-center gap-2">
						<Form.Control>
							{#snippet children({ props })}
								<Checkbox {...props} bind:checked={$formData.allowDuplicate} />
								<Form.Label class="text-sticky-ink font-semibold">Mine is better, send it anyway</Form.Label>
							{/snippet}
						</Form.Control>
					</div>
					<Form.FieldErrors />
				</Form.Field>
			</div>
		</div>
	{/if}

	{#if wizard.turnstileSiteKey && wizard.step === STEP.review}
		{#key wizard.turnstileRound}
			<Turnstile siteKey={wizard.turnstileSiteKey} bind:token={wizard.turnstileToken} />
		{/key}
		<p class="text-sm font-medium" role="status">
			{wizard.sendWaiting ? "Your paper is sent as soon as the check that you're a person is done." : ''}
		</p>
	{/if}
</div>
