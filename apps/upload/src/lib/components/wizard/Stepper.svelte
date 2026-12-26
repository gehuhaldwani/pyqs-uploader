<script lang="ts">
import CheckIcon from '@lucide/svelte/icons/check';
import { STEPS } from '@pyqs/core/naming/schema';
import { cn } from '@pyqs/ui/utils';
import { getWizard } from '#lib/wizard/wizard.svelte.js';

const wizard = getWizard();
</script>

<!-- Current step: black pill (the site's primary). Done: mint sticky note. Ahead: dashed outline. -->
<nav aria-label="Upload steps">
	<ol class="flex items-center gap-1 sm:gap-2">
		{#each STEPS as { step, title } (step)}
			{@const done = step < wizard.step}
			{@const current = step === wizard.step}
			{@const reachable = step <= wizard.reachableStep}
			<li class="flex flex-1 items-center gap-1 last:flex-none sm:gap-2">
				<button
					type="button"
					class={cn(
						'focus-visible:outline-ring flex min-w-0 items-center gap-2 rounded-full p-0.5 text-left text-sm outline-none focus-visible:outline-2 focus-visible:outline-offset-2',
						reachable && !current ? 'cursor-pointer' : 'cursor-default',
						!reachable && 'opacity-60'
					)}
					disabled={!reachable || current}
					aria-label={done ? `${title}, done` : undefined}
					aria-current={current ? 'step' : undefined}
					onclick={() => wizard.goTo(step)}
				>
					<span
						class={cn(
							'flex size-8 shrink-0 items-center justify-center rounded-full border text-sm font-bold transition-[background-color,rotate]',
							current && 'bg-foreground text-background border-transparent',
							done && 'bg-sticky-mint text-sticky-ink shadow-soft border-transparent -rotate-6',
							!current && !done && 'bg-card text-muted-foreground border-dashed border-field'
						)}
					>
						{#if done}<CheckIcon class="size-4" strokeWidth={3} aria-hidden="true" />{:else}{step}{/if}
					</span>
					<span class={current ? 'truncate pr-1 font-semibold' : 'sr-only'}>{title}</span>
				</button>
				{#if step < STEPS.length}
					<span
						class={cn('h-0 flex-1 border-t-2', done ? 'border-foreground/70' : 'border-input border-dashed')}
						aria-hidden="true"
					></span>
				{/if}
			</li>
		{/each}
	</ol>
</nav>
