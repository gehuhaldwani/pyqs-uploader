<script lang="ts">
import { REJECT_REASONS, type RejectReason } from '@pyqs/core/db/types';
import { CLAIM_SECONDS } from '@pyqs/core/limits';
import { type ArchiveCopy, archiveCopy, type Candidate, type ExamGroup } from '@pyqs/core/matching/group';
import { addsDate, compareDetails, examCodes, examKeys, fillDate, isSameExam, mergeDetails } from '@pyqs/core/matching/keys';
import { type PaperDetails, splitPath, targetPath } from '@pyqs/core/naming/details';
import type { PageEdit } from '@pyqs/core/pages';
import { Button } from '@pyqs/ui/button';
import { Checkbox } from '@pyqs/ui/checkbox';
import { Label } from '@pyqs/ui/label';
import PdfViewer, { ScrollSync } from '@pyqs/ui/pdf-viewer';
import { RepoTree } from '@pyqs/ui/repo-tree';
import { cn } from '@pyqs/ui/utils';
import { untrack } from 'svelte';
import { toast } from 'svelte-sonner';
import { ApiError, api, messageOf } from '#lib/api.js';
import { PILES, viewGroups } from '#lib/filters.js';
import { agoText, dateText, examText, SOURCE_LABELS, sizeText, subjectsText } from '#lib/format.js';
import { queue } from '#lib/queue.svelte.js';
import { view } from '#lib/view.svelte.js';
import { goto } from '$app/navigation';
import { page } from '$app/state';
import DetailsEditor from './DetailsEditor.svelte';

interface Props {
	group: ExamGroup;
}

let { group }: Props = $props();

const tree = new RepoTree();
const sync = new ScrollSync();

/** Set when a decision was opened again from the Publish page. */
const editing = untrack(() => group.candidates.find((c) => c.id === page.url.searchParams.get('edit')));
const editingArchive = untrack(() => (editing ? page.url.searchParams.get('archive') : null));

/** The copy to show first: one that adds a date to the archive paper, or else the best scan. */
const firstChoice = untrack(() => {
	if (editing) return editing;
	const dated = group.candidates.find((c) => group.archive.some((a) => a.details && addsDate(c.details, a.details)));
	return dated ?? group.candidates[0];
});
let candidateId = $state(firstChoice.id);
let archivePath = $state<string | null>(untrack(() => editingArchive ?? group.archive[0]?.path ?? null));
/** An archive paper the maintainer picked by hand from the related list. */
let picked = $state.raw<ArchiveCopy | null>(null);
let related = $state.raw<ArchiveCopy[]>([]);
let rejectOthers = $state(true);
let reason = $state<RejectReason>('have_it');
let busy = $state(false);

const candidate = $derived(group.candidates.find((c) => c.id === candidateId) ?? group.candidates[0]);
/** Page changes made here, kept while switching between copies. */
let pageEdits = $state.raw<Record<string, PageEdit[] | null>>({});
const pages = $derived(candidate.id in pageEdits ? pageEdits[candidate.id] : candidate.pages);
const setPages = (next: PageEdit[] | null) => (pageEdits = { ...pageEdits, [candidate.id]: next });
const others = $derived(group.candidates.filter((c) => c.id !== candidate.id));
const reviewer = $derived(queue.reviewerOf(group.candidates));

const copyOf = (details: PaperDetails): PaperDetails => JSON.parse(JSON.stringify(details));

/** The chosen copy's details. A missing date comes from the other copies, whichever file is used. */
function startingPoint(c: Candidate, a: ArchiveCopy | null) {
	const own = a?.details ? mergeDetails(a.details, c.details) : c.details;
	const filled = group.candidates.reduce((d, other) => fillDate(d, other.details), own);
	return {
		details: copyOf(filled),
		fromCopies: filled !== own,
		folder: a ? splitPath(a.path).folder : (c.folder ?? '')
	};
}

const initial = untrack(() =>
	editing ? { details: copyOf(editing.details), fromCopies: false, folder: editing.folder ?? '' } : startingPoint(candidate, group.archive[0] ?? null)
);
let details = $state<PaperDetails>(initial.details);
let fromCopies = $state(initial.fromCopies);
let folder = $state(initial.folder);

const isFoundByEdit = (path: string) => path !== picked?.path && !group.archive.some((a) => a.path === path);

function choose(next: { candidate?: string; archive?: string | null }) {
	if (next.candidate !== undefined) candidateId = next.candidate;
	if (next.archive !== undefined) archivePath = next.archive;
	// Copies found through an edit are only shown. Taking their details would undo the edit.
	if (next.candidate !== undefined || !isFoundByEdit(archivePath ?? '')) {
		const chosen = [...group.archive, ...(picked ? [picked] : [])].find((a) => a.path === archivePath) ?? group.archive[0] ?? null;
		({ details, folder, fromCopies } = startingPoint(candidate, chosen));
	}
	chosenAt = target.ok ? target.path : null;
}

const target = $derived(targetPath(folder || null, details));

/** Archive papers that the details in the form match, including ones found only after an edit. */
const copies = $derived.by(() => {
	const distance = (a: ArchiveCopy) => (splitPath(a.path).folder === folder ? 0 : 1) + (a.details ? compareDetails(details, a.details).length : 9);
	const found = related.filter((a) => isSameExam(a.path, details)).sort((a, b) => distance(a) - distance(b));
	const all = [...group.archive, ...(picked ? [picked] : []), ...found];
	return all.filter((a, i) => all.findIndex((b) => b.path === a.path) === i);
});
/** The file name when an archive copy was last chosen by hand. That choice holds until the name changes. */
let chosenAt = $state<string | null>(null);
/** The copy to compare with. A paper that already has the new name comes first. */
const archive = $derived.by(() => {
	const clash = target.ok && target.path !== chosenAt ? copies.find((a) => a.path === target.path) : undefined;
	return clash ?? copies.find((a) => a.path === archivePath) ?? copies[0] ?? null;
});
const shownPath = $derived(archive?.path ?? '');
const foundByEdit = $derived(archive !== null && isFoundByEdit(shownPath));
const differences = $derived(archive?.details ? compareDetails(foundByEdit ? details : candidate.details, archive.details) : []);
const sameName = $derived(target.ok && archive !== null && target.path === archive.path);
const nameTaken = $derived(target.ok && !sameName && tree.papersFor(examKeys(details)).includes(target.path));

const position = $derived.by(() => {
	const list = viewGroups(queue.groups, view);
	const index = list.findIndex((g) => g.id === group.id);
	return { index, total: list.length, previous: list[index - 1], next: list[index + 1] ?? (index === -1 ? list[0] : undefined) };
});

const DIFFERENCE_COLOURS = { separate: 'bg-sticky-coral', warning: 'bg-sticky-orange', label: 'bg-sticky-lavender', info: 'bg-sticky-mint' };

$effect(() => {
	void tree.load();
});

const relatedTo = $derived.by(() => {
	const codes = examCodes(details);
	if (codes.length) return codes.map((code) => `code=${encodeURIComponent(code)}`).join('&');
	return candidate.folder ? `folder=${encodeURIComponent(candidate.folder)}` : '';
});

// Other papers for the same subject, or the rest of the folder when the code isn't known.
$effect(() => {
	const queries = relatedTo ? relatedTo.split('&') : [];
	let stale = false;
	related = [];
	// Waits a moment, so typing a code doesn't send a request for every letter.
	const timer = setTimeout(async () => {
		try {
			const found = await Promise.all(queries.map((query) => api<{ path: string; blob_sha: string; size: number }[]>(`/api/archive?${query}`)));
			if (!stale) related = found.flat().map(archiveCopy);
		} catch (error) {
			if (!stale) toast.error(`Couldn't look for copies in the archive. ${messageOf(error)}`);
		}
	}, 250);
	return () => {
		stale = true;
		clearTimeout(timer);
	};
});

const claimPapers = (takeOver: boolean) => api('/api/claims', 'POST', { ids: group.candidates.map((c) => c.id), takeOver });

$effect(() => {
	untrack(() => claimPapers(false)).catch(() => {});
	const timer = setInterval(() => claimPapers(false).catch(() => {}), (CLAIM_SECONDS * 1000) / 2);
	return () => clearInterval(timer);
});

async function takeOver() {
	await claimPapers(true);
	await queue.load();
}

const waitingFile = $derived.by(() => {
	const id = candidate.id;
	if (candidate.source === 'drive') return async () => `/api/submissions/${id}/drive`;
	return async () => (await api<{ url: string }>(`/api/submissions/${id}/file`)).url;
});
const archiveFile = $derived.by(() => {
	const path = shownPath;
	return async () => (await api<{ url: string }>(`/api/archive/file?path=${encodeURIComponent(path)}`)).url;
});

/** Runs one request at a time, and reloads the queue when someone else got there first. */
async function run(work: () => Promise<void>) {
	if (busy) return;
	busy = true;
	try {
		await work();
	} catch (error) {
		toast.error(messageOf(error));
		if (error instanceof ApiError && error.status === 409) await queue.load();
	} finally {
		busy = false;
	}
}

/** Goes to the next paper straight away, and refreshes the queue behind it. */
async function moveOn(done: string, decided: string[]) {
	const rest = group.candidates.find((c) => !decided.includes(c.id));
	const next = rest ?? position.next ?? position.previous;
	toast.success(done);
	if (editing) {
		queue.drop(decided);
		void queue.load();
		return goto('/ready');
	}
	if (!next) view.search = '';
	await goto(next ? `/exam/${next.id}` : '/');
	queue.drop(decided);
	void queue.load();
}

const saveDetails = () =>
	run(async () => {
		await api(`/api/submissions/${candidate.id}`, 'PATCH', { folder: folder || null, details, pages });
		await queue.load();
		toast.success('Details saved');
	});

const decide = (action: 'add' | 'replace' | 'use_details') =>
	run(async () => {
		if (!target.ok) throw new Error(target.problem);
		if (action === 'add') {
			// Corrected details can turn out to be an exam we already have, so look again first.
			const known = tree.papersFor(examKeys(details)).filter((path) => !copies.some((c) => c.path === path));
			if (known.length) {
				await api(`/api/submissions/${candidate.id}`, 'PATCH', { folder: folder || null, details, pages });
				await queue.load();
				throw new Error('The archive already has this exam. Compare the two before you decide.');
			}
		}
		await api('/api/decisions', 'POST', {
			action,
			submissionId: candidate.id,
			folder,
			details,
			pages,
			archive: action === 'add' || !archive ? undefined : { path: archive.path, sha: archive.blob_sha },
			rejectOthers: rejectOthers ? others.map((c) => c.id) : []
		});
		const decided = [candidate.id, ...(rejectOthers ? others.map((c) => c.id) : [])];
		await moveOn(action === 'add' ? 'Paper added' : action === 'replace' ? 'File will be replaced' : 'Paper will be renamed', decided);
	});

const reject = () =>
	run(async () => {
		await api('/api/decisions', 'POST', { action: 'reject', submissionId: candidate.id, reason });
		await moveOn('Paper rejected', [candidate.id]);
	});

const canAdd = $derived(target.ok && !sameName && !nameTaken);
const canReplace = $derived(target.ok && archive !== null && !nameTaken);
const canUseDetails = $derived(target.ok && archive !== null && !sameName && !nameTaken);

function onkeydown(event: KeyboardEvent) {
	const element = event.target as HTMLElement;
	if (event.ctrlKey || event.metaKey || event.altKey || event.repeat || element.closest('input, select, textarea, [role="combobox"]')) return;
	const key = event.key.toLowerCase();
	if (key === 'a' && canAdd) void decide('add');
	else if (key === 'r' && canReplace) void decide('replace');
	else if (key === 'd' && canUseDetails) void decide('use_details');
	else if (key === 'x') void reject();
	else if (key === 'j' && position.next) void goto(`/exam/${position.next.id}`);
	else if (key === 'k' && position.previous) void goto(`/exam/${position.previous.id}`);
	else return;
	event.preventDefault();
}
</script>

<svelte:window {onkeydown} />

{#snippet key(letter: string)}
	<kbd class="hidden rounded border border-current/30 px-1 font-mono text-xs opacity-70 sm:inline">{letter}</kbd>
{/snippet}

<main class="flex flex-col gap-3 p-4 xl:h-[calc(100dvh-3.6rem)]">
	<div class="flex flex-wrap items-center gap-x-4 gap-y-2">
		<h1 class="text-xl font-extrabold tracking-tight">{subjectsText(details) || candidate.original_name}</h1>
		<p class="text-muted-foreground text-sm">{examText(details)}, {dateText(details)}</p>
		{#if reviewer}
			<p class="pill-tag bg-sticky-orange text-sticky-ink">
				{reviewer} is reviewing this
				<button type="button" class="ml-1 underline" onclick={() => run(takeOver)}>Take over</button>
			</p>
		{/if}
		<nav class="ml-auto flex items-center gap-2 text-sm" aria-label="Papers in the queue">
			{#if view.pile !== 'all'}<a class="underline" href="/papers/{view.pile}">{PILES[view.pile].label}</a>{/if}
			{#if position.index >= 0}<span class="text-muted-foreground">{position.index + 1} of {position.total}</span>{/if}
			<Button variant="outline" size="sm" href={position.previous ? `/exam/${position.previous.id}` : undefined} disabled={!position.previous}>Previous {@render key('K')}</Button>
			<Button variant="outline" size="sm" href={position.next ? `/exam/${position.next.id}` : undefined} disabled={!position.next}>Next {@render key('J')}</Button>
		</nav>
	</div>

	<div class={cn('grid min-h-0 flex-1 gap-4', archive ? 'xl:grid-cols-[1fr_1fr_22rem]' : 'xl:grid-cols-[1fr_22rem]')}>
		{#if archive}
			<section class="paper-card flex h-[75dvh] min-h-0 min-w-0 flex-col p-4 xl:h-auto" aria-label="Archive copy">
				<h2 class="text-sm font-bold">In the archive</h2>
				{#if copies.length > 1}
					<div class="flex flex-wrap gap-1 pt-1" role="group" aria-label="Archive copies">
						{#each copies as copy (copy.path)}
							<Button
								size="xs"
								variant={copy.path === archive.path ? 'default' : 'outline'}
								aria-pressed={copy.path === archive.path}
								onclick={() => choose({ archive: copy.path })}
							>
								{splitPath(copy.path).name.replace(/\.pdf$/i, '')}
							</Button>
						{/each}
					</div>
				{/if}
				<p class="pt-1 font-mono text-xs break-all">{archive.path} <span class="text-muted-foreground">({sizeText(archive.size)})</span></p>
				<PdfViewer class="flex-1" source={archiveFile} label="Archive copy" {sync} />
			</section>
		{/if}

		<section class="paper-card flex h-[75dvh] min-h-0 min-w-0 flex-col p-4 xl:h-auto" aria-label="Candidate">
			<h2 class="text-sm font-bold">{group.candidates.length === 1 ? 'Waiting for review' : `${group.candidates.length} copies waiting`}</h2>
			{#if group.candidates.length > 1}
				<div class="flex flex-wrap gap-1 pt-1" role="group" aria-label="Copies">
					{#each group.candidates as c, i (c.id)}
						<Button
							size="xs"
							variant={c.id === candidate.id ? 'default' : 'outline'}
							aria-pressed={c.id === candidate.id}
							onclick={() => choose({ candidate: c.id })}
						>
							{i + 1}. {SOURCE_LABELS[c.source]}{c.details.date ? `, ${dateText(c.details)}` : ''}
						</Button>
					{/each}
				</div>
			{/if}
			<p class="pt-1 text-xs break-all">
				<span class="font-mono">{candidate.original_name}</span>
				<span class="text-muted-foreground">
					({[
						SOURCE_LABELS[candidate.source] + (candidate.source === 'github_pr' ? ` #${candidate.source_ref}` : ''),
						sizeText(candidate.size),
						agoText(candidate.created_at),
						candidate.contributor?.name
					]
						.filter(Boolean)
						.join(', ')})
				</span>
				{#if candidate.source_path}<span class="text-muted-foreground block">{candidate.source_path}</span>{/if}
				{#if candidate.source === 'drive'}
					<a
						class="underline"
						href="https://drive.google.com/file/d/{encodeURIComponent(candidate.source_ref ?? '')}/view"
						target="_blank"
						rel="noreferrer">Open in Google Drive</a
					>
				{/if}
			</p>
			{#if candidate.source === 'drive' && !queue.data?.canReadDrive}
				<iframe
					class="mt-2 min-h-0 w-full flex-1 rounded-2xl border"
					title="Library copy"
					src="https://drive.google.com/file/d/{encodeURIComponent(candidate.source_ref ?? '')}/preview"
				></iframe>
			{:else}
				<PdfViewer class="flex-1" source={waitingFile} label="Waiting copy" {sync} editable bind:pages={() => pages, setPages} />
			{/if}
		</section>

		<aside class="paper-card flex min-h-0 flex-col" aria-label="Decision">
			<div class="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
				{#if differences.length || fromCopies || candidate.details.notes?.length}
					<ul class="flex flex-wrap gap-1.5">
						{#each differences as difference (difference.text)}
							<li class="text-sticky-ink rounded-xl px-2 py-1 text-xs font-medium {DIFFERENCE_COLOURS[difference.level]}">{difference.text}</li>
						{/each}
						{#if fromCopies}<li class="bg-sticky-mint text-sticky-ink rounded-xl px-2 py-1 text-xs font-medium">Date taken from another copy</li>{/if}
					{#each candidate.details.notes ?? [] as note (note)}
							<li class="bg-sticky-orange text-sticky-ink rounded-xl px-2 py-1 text-xs font-medium">{note}</li>
						{/each}
					</ul>
				{/if}

				<DetailsEditor bind:details bind:folder {tree} />

				<Button variant="ghost" size="sm" disabled={busy} onclick={saveDetails}>Save details for later</Button>

				{#if related.length}
					<details class="text-sm">
						<summary class="cursor-pointer font-medium">Related papers in the archive ({related.length})</summary>
						<ul class="mt-2 space-y-1">
							{#each related as paper (paper.path)}
								<li>
									<button
										type="button"
										class="hover:bg-muted w-full rounded-lg px-2 py-1 text-left font-mono text-xs break-all"
										onclick={() => {
											picked = paper;
											choose({ archive: paper.path });
										}}
									>
										{splitPath(paper.path).name}
									</button>
								</li>
							{/each}
						</ul>
					</details>
				{/if}
			</div>
			<div class="space-y-3 border-t p-4">
				<div class="sticky-note bg-sticky-yellow p-3 text-sm" aria-live="polite">
					{#if !target.ok}
						<p class="font-medium">{target.problem}</p>
					{:else}
						<p class="font-excalifont text-sticky-ink/70">will be saved as</p>
						<p class="font-mono text-xs break-all">{target.path}</p>
						{#if pages}<p class="mt-1 font-medium">With your page changes.</p>{/if}
						{#if sameName}
							<p class="mt-1 font-medium">The archive already has this paper. Compare the two, then replace the file or reject this copy.</p>
						{:else if nameTaken}
							<p class="mt-1 font-medium">The archive already has a paper with this name.</p>
						{:else if foundByEdit}
							<p class="mt-1 font-medium">The archive has a paper for this exam. Compare the two before you decide.</p>
						{/if}
					{/if}
				</div>

				{#if others.length}
					<div class="flex items-start gap-2">
						<Checkbox id="reject-others" bind:checked={rejectOthers} class="mt-0.5" />
						<Label for="reject-others" class="leading-snug font-normal">
							Also reject the other {others.length === 1 ? 'copy' : `${others.length} copies`} as "already have it"
						</Label>
					</div>
				{/if}

				<div class="grid grid-cols-2 gap-2">
					{#if !sameName}
						<Button class="col-span-2" variant={archive ? 'outline' : 'default'} disabled={busy || !canAdd} onclick={() => decide('add')}>Add as a new paper {@render key('A')}</Button>
					{/if}
					{#if archive && !sameName}
						<Button variant={canUseDetails && !foundByEdit ? 'default' : 'outline'} size="sm" disabled={busy || !canUseDetails} onclick={() => decide('use_details')}>
							Use details only {@render key('D')}
						</Button>
					{/if}
					{#if archive}
						<Button class={sameName ? 'col-span-2' : ''} variant="outline" size="sm" disabled={busy || !canReplace} onclick={() => decide('replace')}>Replace file {@render key('R')}</Button>
					{/if}
				</div>
				<div class="flex gap-2">
					<select
						class="border-input bg-card focus-visible:outline-ring h-9 min-w-0 flex-1 rounded-xl border px-3 text-sm focus-visible:outline-2"
						aria-label="Reason for rejecting"
						bind:value={reason}
					>
						{#each Object.entries(REJECT_REASONS) as [value, label] (value)}<option {value}>{label}</option>{/each}
					</select>
					<Button variant="destructive" size="sm" disabled={busy} onclick={reject}>Reject {@render key('X')}</Button>
				</div>

			</div>
		</aside>
	</div>
</main>
