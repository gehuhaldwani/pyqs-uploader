<script lang="ts">
import * as Field from '@pyqs/ui/field';
import * as Form from '@pyqs/ui/form';
import { Input } from '@pyqs/ui/input';
import { intProxy } from 'sveltekit-superforms';
import { getWizard } from '#lib/wizard/wizard.svelte.js';

const wizard = getWizard();
const form = wizard.form;
const { form: formData } = form;
const batch = intProxy(form, 'contributor.batch', { empty: 'null' });
</script>

<Field.Group>
	<p class="text-muted-foreground text-sm">
		Optional. Fill this in to be credited publicly when your paper is added. It's remembered on this device for next time.
	</p>

	<Form.Field {form} name="contributor.name">
		<Form.Control>
			{#snippet children({ props })}
				<Form.Label>Name</Form.Label>
				<Input {...props} bind:value={$formData.contributor.name} autocomplete="name" />
			{/snippet}
		</Form.Control>
		<Form.FieldErrors />
	</Form.Field>

	<div class="grid grid-cols-2 gap-4">
		<Form.Field {form} name="contributor.course">
			<Form.Control>
				{#snippet children({ props })}
					<Form.Label>Course</Form.Label>
					<Input {...props} bind:value={$formData.contributor.course} placeholder="BCA, BTech…" />
				{/snippet}
			</Form.Control>
			<Form.FieldErrors />
		</Form.Field>

		<Form.Field {form} name="contributor.batch">
			<Form.Control>
				{#snippet children({ props })}
					<Form.Label>Passout batch</Form.Label>
					<Input {...props} bind:value={$batch} inputmode="numeric" placeholder="2027" />
				{/snippet}
			</Form.Control>
			<Form.FieldErrors />
		</Form.Field>
	</div>
</Field.Group>
