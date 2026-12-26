<script lang="ts">
import type { BatchRow, DecisionRow } from '@pyqs/core/db/decisions';
import { REPO_URL } from '@pyqs/core/site';
import { Button } from '@pyqs/ui/button';
import { Spinner } from '@pyqs/ui/spinner';
import { toast } from 'svelte-sonner';
import { api, messageOf } from '#lib/api.js';
import DecisionLine from '#lib/components/DecisionLine.svelte';
import { agoText } from '#lib/format.js';

let history = $state.raw<{ batches: BatchRow[]; decisions: DecisionRow[] } | null>(null);
let problem = $state<string | null>(null);

const rejected = $derived(history?.decisions.filter((d) => d.batch_id === null) ?? []);
const inBatch = (id: string) => history?.decisions.filter((d) => d.batch_id === id) ?? [];

async function load() {
	try {
		history = await api('/api/batches');
	} catch (error) {
		problem = messageOf(error);
	}
}

$effect(() => {
	void load();
});

async function undo(id: string) {
	try {
		await api(`/api/decisions/${id}`, 'DELETE');
		toast.success('Back in the queue');
	} catch (error) {
		toast.error(messageOf(error));
	}
	await load();
}
</script>

<svelte:head><title>History · PYQ Review</title></svelte:head>

<main class="mx-auto w-full max-w-4xl space-y-8 px-4 py-6">
	<h1 class="text-2xl font-extrabold tracking-tight">History</h1>
	{#if problem}
		<p class="text-destructive" role="alert">{problem}</p>
	{:else if !history}
		<p class="text-muted-foreground flex items-center gap-2"><Spinner /> Loading…</p>
	{:else}
		<section class="space-y-4">
			<h2 class="text-lg font-bold">Published</h2>
			{#each history.batches as batch (batch.id)}
				<article class="paper-card overflow-hidden">
					<p class="bg-muted px-5 py-2 text-sm">
						{agoText(batch.created_at)} by {batch.created_by}, {batch.status}{batch.skip_ci ? ', CI skipped' : ''}
						{#if batch.commit_sha}
							· <a class="font-mono underline" href="{REPO_URL}/commit/{batch.commit_sha}" target="_blank" rel="noopener">{batch.commit_sha.slice(0, 7)}</a>
						{/if}
					</p>
					<ul class="divide-y">
						{#each inBatch(batch.id) as decision (decision.id)}<DecisionLine {decision} />{/each}
					</ul>
				</article>
			{:else}
				<p class="text-muted-foreground text-sm">Nothing has been published yet.</p>
			{/each}
		</section>

		<section class="space-y-4">
			<h2 class="text-lg font-bold">Rejected and undone</h2>
			{#if rejected.length}
				<ul class="paper-card divide-y">
					{#each rejected as decision (decision.id)}
						<DecisionLine {decision}>
							{#snippet actions()}
								{#if decision.can_undo}<Button variant="outline" size="xs" onclick={() => undo(decision.id)}>Undo</Button>{/if}
							{/snippet}
						</DecisionLine>
					{/each}
				</ul>
			{:else}
				<p class="text-muted-foreground text-sm">Nothing here yet.</p>
			{/if}
		</section>
	{/if}
</main>
