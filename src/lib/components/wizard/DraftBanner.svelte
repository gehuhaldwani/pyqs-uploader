<script lang="ts">
	import HistoryIcon from '@lucide/svelte/icons/history';
	import { Button } from '#lib/components/ui/button/index.js';
	import { folderLabel } from '#lib/pyq/path.js';
	import { getWizard } from '#lib/wizard/wizard.svelte.js';

	const wizard = getWizard();

	const timeAgo = (ms: number) => {
		const minutes = Math.round((Date.now() - ms) / 60_000);
		if (minutes < 1) return 'just now';
		if (minutes < 60) return `${minutes} min ago`;
		const hours = Math.round(minutes / 60);
		if (hours < 24) return `${hours} h ago`;
		return `${Math.round(hours / 24)} days ago`;
	};
</script>

{#if wizard.pendingDraft}
	{@const draft = wizard.pendingDraft}
	<!-- A blue sticky note; text on notes is always sticky-ink, in both themes. -->
	<div class="sticky-note bg-sticky-blue animate-rise flex gap-3 p-4 sm:rotate-[0.4deg]" role="status">
		<HistoryIcon class="mt-0.5 size-5 shrink-0" />
		<div class="min-w-0 flex-1 text-sm">
			<p class="font-bold">You have an unfinished upload</p>
			<p class="truncate">
				{draft.data.file?.name ?? 'No file yet'}
				{#if draft.data.folder}→ {folderLabel(draft.data.folder)}{/if}
			</p>
			<p class="font-excalifont text-sticky-ink/70">saved {timeAgo(draft.savedAt)}</p>
			<div class="mt-3 flex gap-2">
				<!-- Fixed light-note colours, so these don't flip with the theme. -->
				<Button size="sm" class="bg-sticky-ink hover:bg-sticky-ink/85 text-white" onclick={() => wizard.resumeDraft()}>
					Resume
				</Button>
				<Button
					size="sm"
					variant="outline"
					class="text-sticky-ink hover:text-sticky-ink border-sticky-ink/30 dark:border-sticky-ink/30 bg-white/60 hover:bg-white/90 dark:bg-white/60 dark:hover:bg-white/90"
					onclick={() => wizard.discardDraft()}
				>
					Start over
				</Button>
			</div>
		</div>
	</div>
{/if}
