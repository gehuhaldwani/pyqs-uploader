<script lang="ts">
	import ArrowLeftIcon from '@lucide/svelte/icons/arrow-left';
	import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
	import UploadIcon from '@lucide/svelte/icons/upload';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Form from '#lib/components/ui/form/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import { FIRST_STEP, LAST_STEP, STEP } from '#lib/pyq/schema.js';
	import { getWizard } from '#lib/wizard/wizard.svelte.js';

	const wizard = getWizard();
	// delayed: after ~0.5 s; timeout: after ~8 s (superforms defaults).
	const { submitting, delayed, timeout } = wizard.form;

	let checking = $state(false);

	async function next() {
		checking = true;
		try {
			await wizard.next();
		} finally {
			checking = false;
		}
	}
</script>

<div class="flex w-full flex-col gap-2">
	<div class="flex w-full items-center justify-between gap-2">
		<Button type="button" variant="ghost" disabled={wizard.step === FIRST_STEP || $submitting} onclick={() => wizard.back()}>
			<ArrowLeftIcon />
			Back
		</Button>

		{#if wizard.step < LAST_STEP}
			<Button type="button" disabled={checking} onclick={next}>
				{wizard.step === STEP.credits ? 'Review' : 'Next'}
				<ArrowRightIcon />
			</Button>
		{:else}
			<Form.Button size="lg" disabled={$submitting}>
				{#if $delayed}
					<Spinner />
					Uploading…
				{:else}
					<UploadIcon />
					Upload paper
				{/if}
			</Form.Button>
		{/if}
	</div>
	{#if $timeout}
		<p class="text-muted-foreground text-right text-xs" role="status">
			Still uploading. Big scans can take a minute on mobile data, so keep this page open.
		</p>
	{/if}
</div>
