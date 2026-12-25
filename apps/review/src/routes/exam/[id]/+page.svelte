<script lang="ts">
import { Spinner } from '@pyqs/ui/spinner';
import ExamReview from '#lib/components/ExamReview.svelte';
import { queue } from '#lib/queue.svelte.js';
import { page } from '$app/state';

const group = $derived(queue.find(page.params.id ?? ''));

$effect(() => {
	if (!queue.data) void queue.load();
});
</script>

<svelte:head><title>Review · PYQ Review</title></svelte:head>

{#if group}
	{#key group.id}
		<ExamReview {group} />
	{/key}
{:else if queue.problem}
	<p class="text-destructive p-8 text-center" role="alert">{queue.problem}</p>
{:else if !queue.data}
	<p class="text-muted-foreground flex items-center justify-center gap-2 p-8"><Spinner /> Loading…</p>
{:else}
	<main class="space-y-3 p-8 text-center">
		<h1 class="text-xl font-bold">This paper isn't waiting any more</h1>
		<p class="text-muted-foreground">It has been decided. <a class="underline" href="/history">See History</a> or <a class="underline" href="/">go back to the queue</a>.</p>
	</main>
{/if}
