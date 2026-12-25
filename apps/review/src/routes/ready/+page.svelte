<script lang="ts">
import type { DecisionRow } from '@pyqs/core/db/decisions';
import { Button } from '@pyqs/ui/button';
import { Spinner } from '@pyqs/ui/spinner';
import { toast } from 'svelte-sonner';
import { api, messageOf } from '#lib/api.js';
import DecisionLine from '#lib/components/DecisionLine.svelte';

let decisions = $state.raw<DecisionRow[] | null>(null);
let problem = $state<string | null>(null);
let busy = $state(false);

const ready = $derived(decisions?.filter((d) => d.status === 'ready') ?? []);
const publishing = $derived(decisions?.filter((d) => d.status === 'publishing') ?? []);
const failed = $derived(decisions?.filter((d) => d.status === 'failed') ?? []);

async function load() {
	try {
		decisions = await api<DecisionRow[]>('/api/decisions');
		problem = null;
	} catch (error) {
		problem = messageOf(error);
	}
}

$effect(() => {
	void load();
});

// While the job runs, look again every few seconds.
$effect(() => {
	if (!publishing.length) return;
	const timer = setInterval(load, 5000);
	return () => clearInterval(timer);
});

async function act(work: () => Promise<unknown>) {
	busy = true;
	try {
		await work();
	} catch (error) {
		toast.error(messageOf(error));
	} finally {
		await load();
		busy = false;
	}
}

const publish = () =>
	act(async () => {
		const batch = await api<{ count: number; problem: string | null }>('/api/batches', 'POST');
		if (batch.problem) toast.warning(`${batch.problem} The papers are queued.`);
		else toast.success(`Publishing ${batch.count} paper${batch.count === 1 ? '' : 's'}`);
	});
</script>

<svelte:head><title>Ready to publish · PYQ Review</title></svelte:head>

{#snippet undo(decision: DecisionRow)}
	<Button variant="outline" size="xs" disabled={busy} onclick={() => act(() => api(`/api/decisions/${decision.id}`, 'DELETE'))}>Undo</Button>
{/snippet}

<main class="mx-auto w-full max-w-4xl space-y-6 px-4 py-6">
	<div class="flex flex-wrap items-center justify-between gap-3">
		<div>
			<h1 class="text-2xl font-extrabold tracking-tight">Ready to publish</h1>
			<p class="text-muted-foreground text-sm">Publishing puts these on the site in one commit.</p>
		</div>
		<Button size="lg" disabled={busy || !ready.length || publishing.length > 0} onclick={publish}>Publish {ready.length || ''}</Button>
	</div>

	{#if problem}<p class="text-destructive" role="alert">{problem}</p>{/if}
	{#if !decisions && !problem}<p class="text-muted-foreground flex items-center gap-2"><Spinner /> Loading…</p>{/if}

	{#if publishing.length}
		<section class="space-y-2">
			<h2 class="flex items-center gap-2 font-bold"><Spinner /> Publishing now</h2>
			<ul class="paper-card divide-y">
				{#each publishing as decision (decision.id)}<DecisionLine {decision} />{/each}
			</ul>
			<Button variant="outline" size="sm" disabled={busy} onclick={() => act(() => api('/api/run/publish', 'POST'))}>Start the job again</Button>
		</section>
	{/if}

	{#if failed.length}
		<section class="space-y-2">
			<h2 class="font-bold">Couldn't be published</h2>
			<ul class="paper-card divide-y">
				{#each failed as decision (decision.id)}
					<DecisionLine {decision}>
						{#snippet actions()}
							<Button variant="outline" size="xs" disabled={busy} onclick={() => act(() => api(`/api/decisions/${decision.id}/retry`, 'POST'))}>Try again</Button>
							{@render undo(decision)}
						{/snippet}
					</DecisionLine>
				{/each}
			</ul>
		</section>
	{/if}

	{#if decisions && !ready.length && !publishing.length && !failed.length}
		<p class="paper-card text-muted-foreground p-8 text-center">Nothing is waiting to be published.</p>
	{:else if ready.length}
		<ul class="paper-card divide-y">
			{#each ready as decision (decision.id)}
				<DecisionLine {decision}>
					{#snippet actions()}{@render undo(decision)}{/snippet}
				</DecisionLine>
			{/each}
		</ul>
	{/if}
</main>
