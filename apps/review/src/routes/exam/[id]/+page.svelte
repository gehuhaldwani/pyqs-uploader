<script lang="ts">
import { Spinner } from '@pyqs/ui/spinner';
import ExamReview from '#lib/components/ExamReview.svelte';
import { subjectsText } from '#lib/format.js';
import { queue } from '#lib/queue.svelte.js';
import { page } from '$app/state';

const group = $derived(queue.find(page.params.id ?? ''));
const title = $derived(group ? subjectsText(group.candidates[0].details) || group.candidates[0].original_name : 'Review');
/** Changes when a copy joins or leaves, so the screen never shows details of a paper that is gone. */
const members = $derived(
	group?.candidates
		.map((c) => c.id)
		.sort()
		.join()
);

$effect(() => {
	if (!queue.data) void queue.load();
});
</script>

<svelte:head><title>{title} · PYQ Review</title></svelte:head>

{#if group}
	{#key members}
		<ExamReview {group} />
	{/key}
{:else if queue.problem}
	<p class="text-destructive p-8 text-center" role="alert">{queue.problem}</p>
{:else if !queue.data}
	<p class="text-muted-foreground flex items-center justify-center gap-2 p-8"><Spinner /> Loading…</p>
{:else}
	<main id="main" tabindex="-1" class="space-y-3 outline-none p-8 text-center">
		<h1 class="text-xl font-bold">This paper isn't waiting any more</h1>
		<p class="text-muted-foreground">It has been decided. <a class="underline" href="/history">See History</a> or <a class="underline" href="/">go back to the queue</a>.</p>
	</main>
{/if}
