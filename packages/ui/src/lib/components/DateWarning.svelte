<script lang="ts">
import CalendarX from '@lucide/svelte/icons/calendar-x';
import { dateWarning, type ExamDay } from '@pyqs/core/naming/holidays';

interface Props {
	day: ExamDay;
	/** What to do about it. */
	hint: string;
}

let { day, hint }: Props = $props();

const warning = $derived(dateWarning(day));
</script>

<!-- Always in the page, so screen readers announce the text when it appears. -->
<div role="status">
	{#if warning}
		<p class="bg-sticky-orange text-sticky-ink flex items-start gap-2 rounded-lg px-3 py-2 text-sm">
			<CalendarX class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
			<span><strong>{warning}</strong> {hint}</span>
		</p>
	{/if}
</div>
