<script lang="ts">
import type { DecisionRow } from '@pyqs/core/db/decisions';
import { Button } from '@pyqs/ui/button';
import { Checkbox } from '@pyqs/ui/checkbox';
import { Label } from '@pyqs/ui/label';
import { Spinner } from '@pyqs/ui/spinner';
import { toast } from 'svelte-sonner';
import { api, messageOf } from '#lib/api.js';
import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
import DecisionLine from '#lib/components/DecisionLine.svelte';
import { editDecision } from '#lib/take-back.js';

let decisions = $state.raw<DecisionRow[] | null>(null);
let problem = $state<string | null>(null);
let busy = $state(false);
let updateSite = $state(true);
let asking = $state(false);

const ready = $derived(decisions?.filter((d) => d.status === 'ready') ?? []);
const publishing = $derived(decisions?.filter((d) => d.status === 'publishing') ?? []);
/** Such as `2 added, 1 file replaced`. */
const summary = $derived.by(() => {
	const count = (action: DecisionRow['action']) => ready.filter((d) => d.action === action).length;
	const parts: [number, string][] = [
		[count('add'), 'added'],
		[count('replace'), 'replaced'],
		[count('use_details'), 'renamed']
	];
	return parts
		.filter(([n]) => n)
		.map(([n, what]) => `${n} ${what}`)
		.join(', ');
});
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

// While the job runs, look again every few seconds. A hidden tab waits, so a forgotten one doesn't use up the free requests.
$effect(() => {
	if (!publishing.length) return;
	const timer = setInterval(() => {
		if (!document.hidden) void load();
	}, 5000);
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

/** Opens the paper again with the details it was decided with. */
const edit = (id: string) => act(() => editDecision(id));

const publish = () =>
	act(async () => {
		const batch = await api<{ count: number; problem: string | null }>('/api/batches', 'POST', {
			skipCi: !updateSite,
			decisions: ready.map((d) => d.id)
		});
		updateSite = true;
		if (batch.problem) toast.warning(`${batch.problem} The papers are queued.`);
		else toast.success(`Publishing ${batch.count} paper${batch.count === 1 ? '' : 's'}`);
	});
</script>

<svelte:head><title>Ready to publish · PYQ Review</title></svelte:head>

<ConfirmDialog
	bind:open={asking}
	title="Publish {ready.length} paper{ready.length === 1 ? '' : 's'}?"
	action="Publish now"
	onconfirm={publish}
>
	{summary}. This changes the public archive, and can't be undone from here.
	{updateSite ? 'The site updates in a few minutes.' : 'The site stays as it is for now.'}
</ConfirmDialog>

{#snippet editOrUndo(decision: DecisionRow)}
	{#if decision.submission_id}<Button variant="outline" size="xs" disabled={busy} onclick={() => edit(decision.id)}>Edit</Button>{/if}
	<Button variant="outline" size="xs" disabled={busy} onclick={() => act(() => api(`/api/decisions/${decision.id}`, 'DELETE'))}>Undo</Button>
{/snippet}

<main id="main" tabindex="-1" class="outline-none mx-auto w-full max-w-4xl space-y-6 px-4 py-6">
	<div class="flex flex-wrap items-center justify-between gap-3">
		<div>
			<h1 class="text-2xl font-extrabold tracking-tight">Ready to publish</h1>
			<p class="text-muted-foreground text-sm">Publishing puts these on the site in one commit.</p>
		</div>
		<Button size="lg" disabled={busy || !ready.length || publishing.length > 0} onclick={() => (asking = true)}>Publish {ready.length || ''}</Button>
	</div>

	{#if ready.length && !publishing.length}
		<div class="flex items-start gap-2">
			<Checkbox id="update-site" bind:checked={updateSite} disabled={busy} class="mt-0.5" aria-describedby="update-site-help" />
			<div>
				<Label for="update-site">Update the site right away</Label>
				<p id="update-site-help" class="text-muted-foreground text-sm">
					Turn this off to only save the papers (skip CI). They appear on the site after its next update.
				</p>
			</div>
		</div>
	{/if}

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
							{@render editOrUndo(decision)}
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
					{#snippet actions()}{@render editOrUndo(decision)}{/snippet}
				</DecisionLine>
			{/each}
		</ul>
	{/if}
</main>
