<script lang="ts">
import { Spinner } from '@pyqs/ui/spinner';
import ExamList from '#lib/components/ExamList.svelte';
import { PILES, viewGroups } from '#lib/filters.js';
import { queue } from '#lib/queue.svelte.js';
import { view } from '#lib/view.svelte.js';
import type { PageProps } from './$types';

let { data }: PageProps = $props();

const pile = $derived(PILES[data.pile]);
const groups = $derived(viewGroups(queue.groups, { pile: data.pile, search: '' }));

$effect(() => {
	view.pile = data.pile;
	view.search = '';
	void queue.load();
});
</script>

<svelte:head><title>{pile.label} · PYQ Review</title></svelte:head>

<main class="mx-auto w-full max-w-3xl space-y-5 px-4 py-8">
	<div class="space-y-1">
		<a class="text-muted-foreground text-sm underline" href="/">All papers to review</a>
		<h1 class="text-2xl font-extrabold tracking-tight">{pile.label}</h1>
		<p class="text-muted-foreground text-sm">{pile.about}</p>
	</div>
	{#if queue.problem}
		<p class="text-destructive" role="alert">{queue.problem}</p>
	{:else if !queue.data}
		<p class="text-muted-foreground flex items-center gap-2"><Spinner /> Loading…</p>
	{:else if groups.length}
		<ExamList {groups} showNeeds={data.pile === 'students'} />
	{:else}
		<p class="paper-card text-muted-foreground p-8 text-center">This list is done.</p>
	{/if}
</main>
