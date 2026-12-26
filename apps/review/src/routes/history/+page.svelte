<script lang="ts">
import type { BatchRow, DecisionRow } from '@pyqs/core/db/decisions';
import { REPO_URL } from '@pyqs/core/site';
import { Button } from '@pyqs/ui/button';
import { Spinner } from '@pyqs/ui/spinner';
import { toast } from 'svelte-sonner';
import { api, messageOf } from '#lib/api.js';
import DecisionLine from '#lib/components/DecisionLine.svelte';
import LoadProblem from '#lib/components/LoadProblem.svelte';
import { agoText } from '#lib/format.js';

interface History {
	batches: BatchRow[];
	decisions: DecisionRow[];
	/** Asks for older decisions, or null when there are none. */
	next: string | null;
}

let history = $state.raw<History | null>(null);
let problem = $state<string | null>(null);
let busy = $state(false);

const rejected = $derived(history?.decisions.filter((d) => d.batch_id === null) ?? []);
const inBatch = (id: string) => history?.decisions.filter((d) => d.batch_id === id) ?? [];

async function load() {
	try {
		history = await api<History>('/api/batches');
		problem = null;
	} catch (error) {
		problem = messageOf(error);
	}
}

/** Adds older decisions below the ones on screen. */
async function loadOlder() {
	if (!history?.next || busy) return;
	busy = true;
	try {
		const older = await api<History>(`/api/batches?before=${encodeURIComponent(history.next)}`);
		const known = new Set(history.batches.map((b) => b.id));
		history = {
			batches: [...history.batches, ...older.batches.filter((b) => !known.has(b.id))].sort((a, b) => b.created_at - a.created_at),
			decisions: [...history.decisions, ...older.decisions],
			next: older.next
		};
	} catch (error) {
		toast.error(messageOf(error));
	} finally {
		busy = false;
	}
}

$effect(() => {
	void load();
});

async function undo(id: string) {
	if (busy) return;
	busy = true;
	try {
		await api(`/api/decisions/${id}`, 'DELETE');
		// Loading again would drop the older decisions that are already on screen.
		if (history) history = { ...history, decisions: history.decisions.map((d) => (d.id === id ? { ...d, status: 'undone', can_undo: 0 } : d)) };
		toast.success('Back in the queue');
	} catch (error) {
		toast.error(messageOf(error));
		await load();
	} finally {
		busy = false;
	}
}
</script>

<svelte:head><title>History · PYQ Review</title></svelte:head>

<main id="main" tabindex="-1" class="outline-none mx-auto w-full max-w-4xl space-y-8 px-4 py-6">
	<h1 class="text-2xl font-extrabold tracking-tight">History</h1>
	{#if problem}
		<LoadProblem {problem} retry={load} />
	{:else if !history}
		<p class="text-muted-foreground flex items-center gap-2"><Spinner /> Loading…</p>
	{:else}
		<section class="space-y-4">
			<h2 class="text-lg font-bold">Published</h2>
			{#each history.batches as batch (batch.id)}
				<article class="paper-card overflow-hidden">
					<p class="bg-muted px-5 py-2 text-sm">
						{agoText(batch.created_at)} by {batch.created_by}, {batch.status}{batch.skip_ci ? ', without a site update' : ''}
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
								{#if decision.can_undo}<Button variant="outline" size="xs" disabled={busy} onclick={() => undo(decision.id)}>Undo</Button>{/if}
							{/snippet}
						</DecisionLine>
					{/each}
				</ul>
			{:else}
				<p class="text-muted-foreground text-sm">Nothing here yet.</p>
			{/if}
		</section>

		{#if history.next}
			<div class="text-center"><Button variant="outline" disabled={busy} onclick={loadOlder}>{busy ? 'Loading…' : 'Show older decisions'}</Button></div>
		{/if}
	{/if}
</main>
