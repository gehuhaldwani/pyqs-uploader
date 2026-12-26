<script lang="ts">
import ArrowLeftIcon from '@lucide/svelte/icons/arrow-left';
import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
import UploadIcon from '@lucide/svelte/icons/upload';
import { FIRST_STEP, LAST_STEP, STEP } from '@pyqs/core/naming/schema';
import { Button } from '@pyqs/ui/button';
import * as Form from '@pyqs/ui/form';
import { Spinner } from '@pyqs/ui/spinner';
import { getWizard } from '#lib/wizard/wizard.svelte.js';

interface Props {
	/** The human check on the last step hasn't passed yet. */
	waiting?: boolean;
}

let { waiting = false }: Props = $props();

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
			<Form.Button size="lg" disabled={$submitting} aria-describedby={waiting ? 'send-hint' : undefined}>
				{#if $delayed}
					<Spinner />
					{wizard.progress !== null && wizard.progress > 0 && wizard.progress < 1
						? `Uploading ${Math.floor(wizard.progress * 100)}%`
						: 'Uploading…'}
				{:else}
					<UploadIcon />
					Upload paper
				{/if}
			</Form.Button>
		{/if}
	</div>
	{#if waiting && !$submitting}
		<p id="send-hint" class="text-muted-foreground text-right text-xs">The check above shows that you're a person. It may need a tap.</p>
	{/if}
	{#if $timeout}
		<p class="text-muted-foreground text-right text-xs" role="status">
			Still uploading. Big scans can take a minute on mobile data, so keep this page open.
		</p>
	{/if}
</div>
