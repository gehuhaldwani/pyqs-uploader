<script lang="ts">
	import PlusIcon from '@lucide/svelte/icons/plus';
	import XIcon from '@lucide/svelte/icons/x';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Form from '#lib/components/ui/form/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { normalizeSubjectCode, normalizeUpperCode } from '#lib/pyq/scheme.js';
	import { getWizard } from '#lib/wizard/wizard.svelte.js';

	const wizard = getWizard();
	const form = wizard.form;
	const { form: formData } = form;

	const MAX = 6;

	function add() {
		$formData.subjects = [...$formData.subjects, { code: '', specialization: '' }];
	}

	function remove(index: number) {
		$formData.subjects = $formData.subjects.filter((_, i) => i !== index);
	}
</script>

<Form.Fieldset {form} name="subjects" class="space-y-4">
	<Form.Legend>Subject code</Form.Legend>
	<Form.Description>
		As printed on the paper, e.g. <code>tcs101</code>. Add the specialization (F1, M2, ACCA…) if the paper has
		one. If one paper covers several subjects, add each.
	</Form.Description>

	<!-- Subjects have no stable id; index keys are fine because rows are only ever appended or removed. -->
	{#each $formData.subjects as _, i (i)}
		<div class="flex items-start gap-2">
			<Form.ElementField {form} name="subjects[{i}].code" class="flex-1">
				<Form.Control>
					{#snippet children({ props })}
						<Form.Label class="sr-only">Subject code {i + 1}</Form.Label>
						<Input
							{...props}
							bind:value={$formData.subjects[i].code}
							onblur={() => ($formData.subjects[i].code = normalizeSubjectCode($formData.subjects[i].code))}
							placeholder="tcs101"
							autocapitalize="off"
							autocomplete="off"
							spellcheck="false"
						/>
					{/snippet}
				</Form.Control>
				<Form.FieldErrors />
			</Form.ElementField>

			<Form.ElementField {form} name="subjects[{i}].specialization" class="w-28">
				<Form.Control>
					{#snippet children({ props })}
						<Form.Label class="sr-only">Specialization {i + 1}</Form.Label>
						<Input
							{...props}
							bind:value={$formData.subjects[i].specialization}
							onblur={() =>
								($formData.subjects[i].specialization = normalizeUpperCode($formData.subjects[i].specialization))}
							placeholder="F1"
							autocapitalize="characters"
							autocomplete="off"
						/>
					{/snippet}
				</Form.Control>
				<Form.FieldErrors />
			</Form.ElementField>

			<Button
				type="button"
				variant="ghost"
				size="icon"
				aria-label="Remove subject {i + 1}"
				disabled={$formData.subjects.length === 1}
				onclick={() => remove(i)}
			>
				<XIcon />
			</Button>
		</div>
	{/each}

	<Button type="button" variant="outline" size="sm" disabled={$formData.subjects.length >= MAX} onclick={add}>
		<PlusIcon />
		Add another subject
	</Button>
	<Form.FieldErrors />
</Form.Fieldset>
