<script lang="ts">
import FolderIcon from '@lucide/svelte/icons/folder';
import { Button } from '#lib/components/ui/button/index.js';
import * as Command from '#lib/components/ui/command/index.js';
import { Spinner } from '#lib/components/ui/spinner/index.js';
import type { RepoTree } from '#lib/repo-tree.svelte.js';

interface Props {
	tree: RepoTree;
	current: string;
	onselect: (folder: string) => void;
}

let { tree, current, onselect }: Props = $props();

const LIMIT = 50;
let query = $state('');
const uid = $props.id();

/** Every word must appear somewhere in the path: "cse 4 algo" finds btech/CSE/sem 4/design and analysis of algorithms. */
const matches = $derived.by(() => {
	const folders = tree.data?.folders ?? [];
	const words = query.toLowerCase().split(/\s+/).filter(Boolean);
	if (words.length === 0) return folders;
	return folders.filter((folder) => {
		const haystack = folder.toLowerCase();
		return words.every((word) => haystack.includes(word));
	});
});

function split(folder: string) {
	const i = folder.lastIndexOf('/');
	return { parent: i === -1 ? '' : folder.slice(0, i).split('/').join(' › '), name: folder.slice(i + 1) };
}
</script>

<Command.Root shouldFilter={false} label="Find a folder" class="rounded-lg border">
	<Command.Input listId="{uid}-list" aria-label="Find a folder" bind:value={query} placeholder="Search, e.g. bca sem 5 or computer networks" />
	<Command.List id="{uid}-list" aria-label="Folders" class="max-h-[min(50vh,22rem)]">
		{#if tree.status === 'loading' || tree.status === 'idle'}
			<Command.Loading>
				<div class="text-muted-foreground flex items-center justify-center gap-2 py-6 text-sm">
					<Spinner /> Loading folders…
				</div>
			</Command.Loading>
		{:else if tree.status === 'error'}
			<div class="space-y-2 px-3 py-6 text-center text-sm">
				<p class="text-destructive">Couldn't load the folders: {tree.error}</p>
				<Button type="button" size="sm" variant="outline" onclick={() => tree.load()}>Try again</Button>
			</div>
		{:else}
			<Command.Empty>No folder matches “{query}”.</Command.Empty>
			<Command.Group>
				{#each matches.slice(0, LIMIT) as folder (folder)}
					{@const { parent, name } = split(folder)}
					<Command.Item value={folder} onSelect={() => onselect(folder)} data-current={folder === current || undefined}>
						<FolderIcon class="text-folder fill-folder/25" />
						<div class="min-w-0">
							<div class="truncate">{name}</div>
							{#if parent}<div class="text-muted-foreground truncate text-xs">{parent}</div>{/if}
						</div>
						{#if tree.files(folder).length}
							<span class="text-muted-foreground ml-auto shrink-0 text-xs">{tree.files(folder).length} papers</span>
						{/if}
					</Command.Item>
				{/each}
			</Command.Group>
			{#if matches.length > LIMIT}
				<p class="text-muted-foreground px-3 py-2 text-center text-xs">
					{matches.length - LIMIT} more. Keep typing to narrow it down.
				</p>
			{/if}
		{/if}
	</Command.List>
</Command.Root>
