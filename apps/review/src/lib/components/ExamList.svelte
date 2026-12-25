<script lang="ts">
import type { ExamGroup } from '@pyqs/core/matching/group';
import { Button } from '@pyqs/ui/button';
import { dateText, examText, subjectsText } from '#lib/format.js';
import { queue } from '#lib/queue.svelte.js';

interface Props {
	groups: ExamGroup[];
	/** Says what each exam needs, for lists that mix them. */
	showNeeds?: boolean;
}

let { groups, showNeeds = false }: Props = $props();

const PAGE = 50;
let shown = $state(PAGE);

const NEEDS: Record<ExamGroup['suggestion'], string> = {
	add: 'New paper',
	use_details: 'Adds a date',
	compare: 'Already in the archive',
	fill_in: 'Missing details'
};
</script>

<ul class="paper-card divide-y overflow-hidden">
	{#each groups.slice(0, shown) as group (group.id)}
		{@const first = group.candidates[0]}
		{@const reviewer = queue.reviewerOf(group.candidates)}
		<li>
			<a
				href="/exam/{group.id}"
				class="hover:bg-muted focus-visible:outline-ring flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 focus-visible:outline-2 focus-visible:-outline-offset-2"
			>
				<span class="min-w-0 flex-1 basis-60">
					<span class="block font-bold break-words">{subjectsText(first.details) || first.original_name}</span>
					<span class="text-muted-foreground block text-sm">{examText(first.details)}, {dateText(first.details)}</span>
				</span>
				{#if reviewer}
					<span class="text-sm">{reviewer} is reviewing</span>
				{:else if showNeeds}
					<span class="text-muted-foreground text-sm">{NEEDS[group.suggestion]}</span>
				{/if}
			</a>
		</li>
	{/each}
</ul>
{#if groups.length > shown}
	<div class="text-center"><Button variant="outline" onclick={() => (shown += PAGE)}>Show more ({groups.length - shown} left)</Button></div>
{/if}
