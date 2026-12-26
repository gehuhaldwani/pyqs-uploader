<script lang="ts">
import type { DecisionRow } from '@pyqs/core/db/decisions';
import { STALE_JOB_SECONDS } from '@pyqs/core/limits';
import { Button } from '@pyqs/ui/button';
import { Input } from '@pyqs/ui/input';
import { Spinner } from '@pyqs/ui/spinner';
import { api } from '#lib/api.js';
import ExamList from '#lib/components/ExamList.svelte';
import LoadProblem from '#lib/components/LoadProblem.svelte';
import { PILE_NAMES, PILES, viewGroups } from '#lib/filters.js';
import { queue } from '#lib/queue.svelte.js';
import { view } from '#lib/view.svelte.js';

let decisions = $state.raw<DecisionRow[]>([]);

$effect(() => {
	view.pile = 'all';
	void queue.load();
	api<DecisionRow[]>('/api/decisions').then(
		(rows) => (decisions = rows),
		() => {}
	);
});

const ready = $derived(decisions.filter((d) => d.status === 'ready').length);
const failed = $derived(decisions.filter((d) => d.status === 'failed').length);
const searching = $derived(view.search.trim() !== '');
const found = $derived(searching ? viewGroups(queue.groups, { pile: 'all', search: view.search }) : []);

const piles = $derived(
	PILE_NAMES.map((name) => {
		const groups = viewGroups(queue.groups, { pile: name, search: '' });
		// Start with a paper nobody else has open.
		const first = groups.find((g) => !queue.reviewerOf(g.candidates)) ?? groups[0];
		return { name, ...PILES[name], count: groups.length, first };
	})
);
const startHere = $derived(piles.find((p) => p.count)?.name);

const staleJobs = $derived.by(() => {
	const data = queue.data;
	if (!data) return false;
	return (['sync-archive', 'scan-drive'] as const).some((job) => {
		const run = data.runs.find((r) => r.job === job);
		return !run?.ok || data.now - run.finished_at > STALE_JOB_SECONDS;
	});
});
</script>

<svelte:head><title>PYQ Review</title></svelte:head>

<main id="main" tabindex="-1" class="outline-none mx-auto w-full max-w-3xl space-y-5 px-4 py-8">
	<div class="flex flex-wrap items-center justify-between gap-3">
		<h1 class="text-2xl font-extrabold tracking-tight">Papers to review</h1>
		<Input class="sm:w-64" type="search" aria-label="Search papers" placeholder="Find a paper" bind:value={view.search} />
	</div>

	{#if queue.problem}
		<LoadProblem problem={queue.problem} retry={() => queue.load()} />
	{:else if !queue.data}
		<p class="text-muted-foreground flex items-center gap-2"><Spinner /> Loading…</p>
	{:else if searching}
		{#if found.length}
			<ExamList groups={found} showNeeds />
		{:else}
			<p class="paper-card text-muted-foreground p-8 text-center">No waiting paper matches. Try a subject code, such as TCS101.</p>
		{/if}
		<Button variant="outline" onclick={() => (view.search = '')}>Show all papers</Button>
	{:else}
		<ul class="paper-card divide-y overflow-hidden">
			{#each piles as pile (pile.name)}
				<li class="flex flex-wrap items-center gap-x-5 gap-y-3 p-5">
					<span
						class="text-sticky-ink grid h-14 w-16 shrink-0 place-items-center rounded-xl text-xl font-extrabold tabular-nums {pile.colour} {pile.count
							? ''
							: 'opacity-50'}">{pile.count}</span
					>
					<div class="min-w-0 flex-1 basis-40">
						<h2 class="font-bold">{pile.label}</h2>
						<p class="text-muted-foreground text-sm text-pretty">{pile.about}</p>
					</div>
					{#if pile.first}
						<div class="flex items-center gap-1 max-sm:w-full max-sm:flex-row-reverse max-sm:justify-end">
							<Button variant="ghost" size="sm" href="/papers/{pile.name}" aria-label="See list: {pile.label}">See list</Button>
							<Button
								variant={pile.name === startHere ? 'default' : 'outline'}
								href="/exam/{pile.first.id}"
								aria-label="Review: {pile.label}"
								onclick={() => (view.pile = pile.name)}>Review</Button
							>
						</div>
					{:else}
						<span class="text-muted-foreground text-sm">All done</span>
					{/if}
				</li>
			{/each}
		</ul>

		{#if ready || failed}
			<div class="paper-card flex flex-wrap items-center justify-between gap-3 p-5">
				<p>
					{#if ready}<span class="font-bold">{ready} approved {ready === 1 ? 'paper is' : 'papers are'} ready to publish.</span>{/if}
					{#if failed}<span class="text-destructive font-bold">{failed} couldn't be published.</span>{/if}
				</p>
				<Button variant="outline" href="/ready">See {ready + failed === 1 ? 'it' : 'them'}</Button>
			</div>
		{/if}
		{#if staleJobs}
			<p class="text-muted-foreground text-sm" role="status">
				New papers may be missing because a background job needs a look. <a class="text-foreground underline" href="/settings">Open Settings</a>
			</p>
		{/if}
	{/if}
</main>
