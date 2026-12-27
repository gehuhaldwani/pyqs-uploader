<script lang="ts">
import type { DecisionRow } from '@pyqs/core/db/decisions';
import { REJECT_REASONS } from '@pyqs/core/db/types';
import { splitPath } from '@pyqs/core/naming/details';
import { dateWarning } from '@pyqs/core/naming/holidays';
import { parsePyqName } from '@pyqs/core/naming/scheme';
import type { Snippet } from 'svelte';
import { SOURCE_LABELS } from '#lib/format.js';

interface Props {
	decision: DecisionRow;
	actions?: Snippet;
}

let { decision, actions }: Props = $props();

const LABELS = { add: 'Add', replace: 'Replace', use_details: 'Rename', reject: 'Reject' };
const COLOURS = { add: 'bg-sticky-mint', replace: 'bg-sticky-orange', use_details: 'bg-sticky-yellow', reject: 'bg-sticky-coral' };
const renamed = $derived(decision.archive_path !== null && decision.archive_path !== decision.target_path);
/** Only while it can still be corrected. */
const warning = $derived.by(() => {
	if (!decision.target_path || (decision.status !== 'ready' && decision.status !== 'failed')) return null;
	const name = parsePyqName(splitPath(decision.target_path).name.replace(/\.pdf$/, ''));
	return name && dateWarning(name);
});
</script>

<li class="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-3 text-sm">
	<span class="pill-tag text-sticky-ink w-20 justify-center {COLOURS[decision.action]}">{LABELS[decision.action]}</span>
	<div class="min-w-0 flex-1 basis-60">
		<p class="font-mono text-xs break-all">{decision.target_path ?? decision.original_name}</p>
		{#if renamed}<p class="text-muted-foreground font-mono text-xs break-all">was {decision.archive_path}</p>{/if}
		<p class="text-muted-foreground text-xs">
			{decision.source ? SOURCE_LABELS[decision.source] : 'Archive paper'}{decision.source === 'github_pr' ? ` #${decision.source_ref}` : ''}, decided by {decision.decided_by}{decision.reason
				? `. ${REJECT_REASONS[decision.reason]}`
				: ''}{decision.pages_changed ? '. Pages edited' : ''}{decision.status === 'undone' ? '. Undone' : ''}
		</p>
		{#if warning}<p class="bg-sticky-orange text-sticky-ink mt-1 w-fit rounded px-2 py-0.5 text-xs">{warning} Check the day.</p>{/if}
		{#if decision.error}<p class="text-destructive text-xs">{decision.error}</p>{/if}
	</div>
	{@render actions?.()}
</li>
