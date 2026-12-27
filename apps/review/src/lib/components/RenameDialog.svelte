<script lang="ts">
import type { ArchiveCopy } from '@pyqs/core/matching/group';
import { EMPTY_DETAILS, type PaperDetails, splitPath, targetPath } from '@pyqs/core/naming/details';
import { Button } from '@pyqs/ui/button';
import * as Dialog from '@pyqs/ui/dialog';
import type { RepoTree } from '@pyqs/ui/repo-tree';
import { toast } from 'svelte-sonner';
import { api, messageOf } from '#lib/api.js';
import { queue } from '#lib/queue.svelte.js';
import DetailsEditor from './DetailsEditor.svelte';

interface Props {
	tree: RepoTree;
}

let { tree }: Props = $props();

const copyOf = (details: PaperDetails | null): PaperDetails => JSON.parse(JSON.stringify(details ?? EMPTY_DETAILS));

let open = $state(false);
let busy = $state(false);
let paper = $state.raw<ArchiveCopy | null>(null);
let details = $state<PaperDetails>(copyOf(null));
let folder = $state('');
let problem = $state<string | null>(null);

const target = $derived(targetPath(folder || null, details));
const unchanged = $derived(target.ok && target.path === paper?.path);
const taken = $derived.by(() => {
	if (!target.ok || unchanged) return false;
	return queue.isPromised(target.path) || (tree.papersFor(details).includes(target.path) && !queue.renameOf(target.path));
});

/** Opens the dialog with the name the paper has now. */
export function show(copy: ArchiveCopy) {
	paper = copy;
	details = copyOf(copy.details);
	folder = splitPath(copy.path).folder;
	problem = null;
	open = true;
}

async function rename(event: SubmitEvent) {
	event.preventDefault();
	if (!paper || busy) return;
	busy = true;
	problem = null;
	try {
		const { id, target: to } = await api<{ id: string; target: string }>('/api/decisions', 'POST', {
			action: 'rename',
			archive: { path: paper.path, sha: paper.blob_sha },
			folder,
			details
		});
		// Closed first, or the name just given would look taken for a moment.
		open = false;
		queue.addRename({ id, from: paper.path, to, alone: 1 });
		await queue.load();
		toast.success('Archive copy will be renamed', { description: 'It gets its new name with the next publish.' });
		if (queue.problem) toast.warning(`The list couldn't be refreshed. ${queue.problem}`);
	} catch (error) {
		problem = messageOf(error);
	} finally {
		busy = false;
	}
}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
		<Dialog.Header>
			<Dialog.Title>Rename the archive copy</Dialog.Title>
			<Dialog.Description class="font-mono text-xs break-all">{paper?.path}</Dialog.Description>
		</Dialog.Header>
		<form class="space-y-4" onsubmit={rename}>
			<DetailsEditor bind:details bind:folder {tree} />
			<div class="sticky-note bg-sticky-yellow p-3 text-sm" aria-live="polite">
				{#if !target.ok}
					<p class="font-medium">{target.problem}</p>
				{:else}
					<p class="font-excalifont text-sticky-ink/70">new name</p>
					<p class="font-mono text-xs break-all">{target.path}</p>
					{#if unchanged}<p class="mt-1 font-medium">This is the name it has now.</p>{/if}
					{#if taken}<p class="mt-1 font-medium">Another archive paper has this name.</p>{/if}
				{/if}
			</div>
			<p class="text-muted-foreground text-sm">Old links won't follow the paper to its new name.</p>
			{#if problem}<p class="text-destructive text-sm" role="alert">{problem}</p>{/if}
			<Dialog.Footer>
				<Button type="button" variant="outline" onclick={() => (open = false)}>Cancel</Button>
				<Button type="submit" disabled={busy || !target.ok || unchanged || taken}>Rename</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
