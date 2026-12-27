<script lang="ts">
import { REJECT_REASONS, type RejectReason } from '@pyqs/core/db/types';
import { CLAIM_SECONDS } from '@pyqs/core/limits';
import { type ArchiveCopy, archiveCopy, type Candidate, type ExamGroup } from '@pyqs/core/matching/group';
import { addsDate, compareDetails, describeSameExam, examCodes, fillDate, hasOtherNumber, isSameExam, mergeDetails } from '@pyqs/core/matching/keys';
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
import { shortcuts } from '#lib/shortcuts.svelte.js';
import { toastDecision } from '#lib/take-back.js';
import { editKey, type PageEdits, unsaved } from '#lib/unsaved.js';
import { view } from '#lib/view.svelte.js';
import { goto } from '$app/navigation';
import { page } from '$app/state';
import ConfirmDialog from './ConfirmDialog.svelte';
import DetailsEditor from './DetailsEditor.svelte';
import RenameDialog from './RenameDialog.svelte';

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
const copyIds = untrack(() => group.candidates.map((c) => c.id));
/** Corrections from an earlier visit in this tab. */
const { key: keptKey, form: kept, pages: keptPages } = unsaved.get(copyIds, editing ? editKey(editing.id) : undefined);
/** One key for the whole visit. Corrections to another copy, made before the two were one exam, then stay as they are. */
const formKey = keptKey ?? (editing ? editKey(editing.id) : crypto.randomUUID());
let candidateId = $state(kept?.candidateId ?? firstChoice.id);
let archivePath = $state<string | null>(untrack(() => kept?.archivePath ?? editingArchive ?? group.archive[0]?.path ?? null));
/** An archive paper the maintainer picked by hand from the related list. */
let picked = $state.raw<ArchiveCopy | null>(null);
let related = $state.raw<ArchiveCopy[]>([]);
let rejectOthers = $state(true);
let reason = $state<RejectReason>('have_it');
let busy = $state(false);

const candidate = $derived(group.candidates.find((c) => c.id === candidateId) ?? group.candidates[0]);
/** Page changes made here, kept while switching between copies. */
let pageEdits = $state.raw<PageEdits>(keptPages);
const pages = $derived(candidate.id in pageEdits ? pageEdits[candidate.id] : candidate.pages);
const setPages = (next: PageEdit[] | null) => (pageEdits = { ...pageEdits, [candidate.id]: next });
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
	editing
		? { details: copyOf(editing.details), fromCopies: false, folder: editing.folder ?? '' }
		: startingPoint(candidate, group.archive.find((a) => a.path === archivePath) ?? group.archive[0] ?? null)
);
let details = $state<PaperDetails>(kept?.details ?? initial.details);
let fromCopies = $state(initial.fromCopies);
let folder = $state(kept?.folder ?? initial.folder);

const others = $derived(group.candidates.filter((c) => c.id !== candidate.id));
/** Corrected details can describe another exam. Copies of the old one then have to stay in the queue. */
const sameOthers = $derived(others.filter((c) => describeSameExam(c.details, details)));

const written = $derived(JSON.stringify([details, folder]));
/** What the form was filled with, to notice corrections. */
let filledWith = $state(JSON.stringify([initial.details, initial.folder]));
const corrected = $derived(written !== filledWith);
const changed = $derived(corrected || Object.keys(pageEdits).length > 0);
/** Set while saving or after deciding, when the screen still shows what is no longer unsaved. */
let settled = $state(false);
const pageEditsWithout = (ids: string[]) => Object.fromEntries(Object.entries(pageEdits).filter(([id]) => !ids.includes(id)));

$effect(() => {
	if (settled) return;
	const own = corrected ? { details: $state.snapshot(details), folder } : { details: null, folder: null };
	unsaved.set(formKey, changed ? { candidateId, archivePath, ...own } : null, pageEdits, copyIds);
});

const isFoundByEdit = (path: string) => path !== picked?.path && !group.archive.some((a) => a.path === path);

function choose(next: { candidate?: string; archive?: string | null }) {
	if (next.candidate !== undefined) candidateId = next.candidate;
	if (next.archive !== undefined) archivePath = next.archive;
	// Taking the copy's details would undo corrections, so those stay until they are discarded.
	if (!corrected && (next.candidate !== undefined || !isFoundByEdit(archivePath ?? ''))) fillIn();
	chosenAt = target.ok ? target.path : null;
}

/** Fills the form from the chosen copies. */
function fillIn() {
	const chosen = [...group.archive, ...(picked ? [picked] : [])].find((a) => a.path === archivePath) ?? group.archive[0] ?? null;
	({ details, folder, fromCopies } = startingPoint(candidate, chosen));
	filledWith = JSON.stringify([details, folder]);
}

const savedAs = (c: Candidate) => JSON.stringify([c.id, c.details, c.folder]);
let lastSaved = untrack(() => savedAs(candidate));

// Someone else can save other details while this is open. Without corrections here, the form follows them.
$effect(() => {
	const now = savedAs(candidate);
	const { id } = candidate;
	untrack(() => {
		const same = JSON.parse(lastSaved)[0] === id;
		if (same && now !== lastSaved && !corrected && !settled) fillIn();
		lastSaved = now;
	});
});

function discard() {
	pageEdits = {};
	fillIn();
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
/** Set when the archive copy gets another name with the next publish, which frees the one it has now. */
const renaming = $derived(archive ? queue.renameOf(archive.path) : undefined);
const sameName = $derived(target.ok && archive !== null && target.path === archive.path && !renaming);
const nameTaken = $derived.by(() => {
	if (!target.ok || sameName) return false;
	return queue.isPromised(target.path) || (tree.papersFor(details).includes(target.path) && !queue.renameOf(target.path));
});
/** The archive copy is another exam, such as sessional 1 when this is sessional 2. */
const separate = $derived(archive?.details ? hasOtherNumber(details, archive.details) : false);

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
			// A paper with two codes is found once for each.
			if (!stale) related = [...new Map(found.flat().map((a) => [a.path, archiveCopy(a)])).values()];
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

/** The address of the waiting file that is open in the viewer. */
let opened = $state<string | null>(null);
/** Checksums of library files by the address they are shown from, and the last one for each paper. */
const checksums: Record<string, { id: string; md5: string }> = {};
const lastChecksum: Record<string, string> = {};

function onopened(url: string | null) {
	opened = url;
	const file = url ? checksums[url] : undefined;
	if (!file) return;
	const last = lastChecksum[file.id];
	if (last && last !== file.md5) {
		toast.warning('The library changed this file', { description: 'Look at it again, and check any page changes you made.' });
	}
	lastChecksum[file.id] = file.md5;
}

const waitingFile = $derived.by(() => {
	const id = candidate.id;
	if (candidate.source === 'drive')
		return async () => {
			const { md5 } = await api<{ md5: string }>(`/api/submissions/${id}/version`);
			// The browser keeps library files for a while, so each version needs its own address.
			const url = `/api/submissions/${id}/drive?version=${md5}`;
			checksums[url] = { id, md5 };
			return url;
		};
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

/** Goes to the next paper straight away. */
async function moveOn(done: string, id: string, submission: string, rejected: string[] = []) {
	const decided = [submission, ...rejected];
	settled = true;
	unsaved.set(formKey, null, pageEditsWithout(decided), copyIds);
	unsaved.forget(decided);
	const rest = group.candidates.find((c) => !decided.includes(c.id));
	const next = rest ?? position.next ?? position.previous;
	toastDecision(done, { id, submission, others: rejected.length });
	if (editing) {
		queue.drop(decided);
		return goto('/ready');
	}
	if (!next) view.search = '';
	await goto(next ? `/exam/${next.id}` : '/');
	queue.drop(decided);
	// A copy that is left may have been corrected by someone else.
	if (rest) void queue.load();
}

const saveDetails = () =>
	run(async () => {
		const sent = written;
		const { id } = candidate;
		const sentPages = pageEdits[id];
		await api(`/api/submissions/${id}`, 'PATCH', { folder: folder || null, details, pages });
		// Page changes to the other copies, or made while this was saving, are still unsaved.
		const left = () => (pageEdits[id] === sentPages ? pageEditsWithout([id]) : pageEdits);
		settled = true;
		unsaved.set(formKey, null, left(), copyIds);
		await queue.load();
		filledWith = sent;
		pageEdits = left();
		settled = false;
		toast.success('Details saved');
	});

type Approval = 'add' | 'replace' | 'use_details';
let asking = $state<Approval>('replace');
let askingOpen = $state(false);

function decide(action: Approval) {
	if (action === 'add' || !separate) return approve(action);
	asking = action;
	askingOpen = true;
}

const approve = (action: Approval) =>
	run(async () => {
		if (!target.ok) throw new Error(target.problem);
		if (action === 'add') {
			// Corrected details can turn out to be an exam we already have, so look again first.
			const known = tree.papersFor(details).filter((path) => !copies.some((c) => c.path === path));
			if (known.length) {
				await api(`/api/submissions/${candidate.id}`, 'PATCH', { folder: folder || null, details, pages });
				await queue.load();
				throw new Error('The archive already has this exam. Compare the two before you decide.');
			}
		}
		const submissionId = candidate.id;
		const { id, rejected } = await api<{ id: string; rejected: string[] }>('/api/decisions', 'POST', {
			action,
			submissionId,
			folder,
			details,
			pages,
			archive: action === 'add' || !archive ? undefined : { path: archive.path, sha: archive.blob_sha },
			rejectOthers: rejectOthers ? sameOthers.map((c) => c.id) : [],
			seenMd5
		});
		const done = action === 'add' ? 'Paper added' : action === 'replace' ? 'File will be replaced' : 'Paper will be renamed';
		await moveOn(done, id, submissionId, rejected);
	});

let renameDialog = $state<ReturnType<typeof RenameDialog>>();

const undoRename = (id: string) =>
	run(async () => {
		await api(`/api/decisions/${id}`, 'DELETE');
		queue.dropRename(id);
		await queue.load();
		toast.success('The archive copy keeps its name');
		if (queue.problem) toast.warning(`The list couldn't be refreshed. ${queue.problem}`);
	});

const reject = () =>
	run(async () => {
		const submissionId = candidate.id;
		const { id } = await api<{ id: string }>('/api/decisions', 'POST', { action: 'reject', submissionId, reason });
		await moveOn('Paper rejected', id, submissionId);
	});

const showPart = (id: string, block: ScrollLogicalPosition = 'start') => document.getElementById(id)?.scrollIntoView({ block });

/** A library file can change at any time, so only the version open in the viewer can be used. */
const seenMd5 = $derived(opened ? checksums[opened]?.md5 : undefined);
const unseen = $derived(candidate.source === 'drive' && queue.data?.canReadDrive === true && !seenMd5);
const canAdd = $derived(!unseen && target.ok && !sameName && !nameTaken);
const canReplace = $derived(!unseen && target.ok && archive !== null && !renaming && !nameTaken);
const canUseDetails = $derived(target.ok && archive !== null && !renaming && !sameName && !nameTaken);

function onkeydown(event: KeyboardEvent) {
	const element = event.target as HTMLElement;
	if (busy || !shortcuts.on || event.ctrlKey || event.metaKey || event.altKey || event.repeat) return;
	if (element.closest('input, select, textarea, [role="combobox"], [role="dialog"]')) return;
	const key = event.key.toLowerCase();
	// Someone moving through the buttons by keyboard shouldn't decide a paper with a stray letter.
	if ('ardx'.includes(key) && element.closest('button, a, summary')?.matches(':focus-visible')) return;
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
	{#if shortcuts.on}<kbd class="hidden rounded border border-current/30 px-1 font-mono text-xs opacity-70 sm:inline" aria-hidden="true">{letter}</kbd>{/if}
{/snippet}

<ConfirmDialog
	bind:open={askingOpen}
	title="These look like different exams"
	action={asking === 'replace' ? 'Replace it anyway' : 'Rename it anyway'}
	onconfirm={() => void approve(asking)}
>
	This paper is {examText(details)}, but the archive copy is {archive?.details ? examText(archive.details) : 'something else'}.
	{asking === 'replace' ? 'Replacing removes the archive copy.' : 'The archive copy would get this name.'}
</ConfirmDialog>

<RenameDialog bind:this={renameDialog} {tree} />

<main id="main" tabindex="-1" class="outline-none flex flex-col gap-3 p-4 xl:h-[calc(100dvh-3.6rem)]">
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
			<section id="archive-copy" class="paper-card flex h-[75dvh] min-h-0 min-w-0 scroll-mt-28 flex-col p-4 xl:h-auto" aria-label="Archive copy">
				<div class="flex items-center justify-between gap-2">
					<h2 class="text-sm font-bold">In the archive</h2>
					{#if !renaming}<Button variant="outline" size="xs" disabled={busy} onclick={() => renameDialog?.show(archive)}>Rename</Button>{/if}
				</div>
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
				{#if renaming}
					<div class="bg-sticky-mint text-sticky-ink mt-2 flex items-start justify-between gap-2 rounded-lg px-3 py-2 text-xs">
						<p>Will be renamed to <span class="font-mono break-all">{renaming.to}</span></p>
						{#if renaming.alone}
							<button type="button" class="shrink-0 font-medium underline" disabled={busy} onclick={() => undoRename(renaming.id)}>Undo rename</button>
						{/if}
					</div>
				{/if}
				<PdfViewer class="flex-1" source={archiveFile} label="Archive copy" {sync} />
			</section>
		{/if}

		<section id="waiting-copy" class="paper-card flex h-[75dvh] min-h-0 min-w-0 scroll-mt-28 flex-col p-4 xl:h-auto" aria-label="Candidate">
			<h2 class="text-sm font-bold">{group.candidates.length === 1 ? 'Waiting for review' : `${group.candidates.length} copies waiting`}</h2>
			{#if group.candidates.length > 1}
				<div class="flex flex-wrap gap-1 pt-1" role="group" aria-label="Copies">
					{#each group.candidates as c, i (c.id)}
						<Button
							size="xs"
							variant={c.id === candidate.id ? 'default' : 'outline'}
							aria-pressed={c.id === candidate.id}
							disabled={busy}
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
				<PdfViewer class="flex-1" source={waitingFile} {onopened} label="Waiting copy" {sync} editable bind:pages={() => pages, setPages} />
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

				<div class="space-y-1">
					<div class="flex flex-wrap gap-1">
						<Button variant="ghost" size="sm" disabled={busy} onclick={saveDetails}>Save details for later</Button>
						{#if changed}<Button variant="ghost" size="sm" disabled={busy} onclick={discard}>Discard changes</Button>{/if}
					</div>
					<p class="text-muted-foreground text-xs" role="status">{changed ? 'Your changes are kept in this tab until you save or decide.' : ''}</p>
				</div>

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
						{#if tree.hasFolder(folder) === false}<p class="mt-1 font-medium">This folder doesn't exist yet. Publishing will create it.</p>{/if}
						{#if pages}<p class="mt-1 font-medium">With your page changes.</p>{/if}
						{#if unseen}<p class="mt-1 font-medium">You can use this file once it has opened.</p>{/if}
						{#if sameName}
							<p class="mt-1 font-medium">The archive already has this paper. Compare the two, then replace the file or reject this copy. If they are different papers, rename the archive copy first.</p>
						{:else if renaming && target.path === archive?.path}
							<p class="mt-1 font-medium">The archive copy gets another name, so this paper can use this one.</p>
						{:else if nameTaken}
							<p class="mt-1 font-medium">The archive already has a paper with this name.</p>
						{:else if foundByEdit}
							<p class="mt-1 font-medium">The archive has a paper for this exam. Compare the two before you decide.</p>
						{/if}
					{/if}
				</div>

				{#if sameOthers.length}
					<div class="flex items-start gap-2">
						<Checkbox id="reject-others" bind:checked={rejectOthers} class="mt-0.5" />
						<Label for="reject-others" class="leading-snug font-normal">
							Also reject the other {sameOthers.length === 1 ? 'copy' : `${sameOthers.length} copies`} as "already have it"
						</Label>
					</div>
				{/if}

				{#if sameOthers.length < others.length}
					<p class="text-muted-foreground text-sm">Your details describe a different exam, so the other copies stay in the queue.</p>
				{/if}

				<div id="decision" class="grid scroll-mt-28 grid-cols-2 gap-2">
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
						class="border-field bg-card focus-visible:outline-ring h-9 min-w-0 flex-1 rounded-xl border px-3 text-sm focus-visible:outline-2"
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

	<nav class="bg-card shadow-lift sticky bottom-3 z-30 flex justify-center gap-1 self-center rounded-full border p-1 xl:hidden" aria-label="Parts of this page">
		{#if archive}<Button variant="ghost" size="sm" onclick={() => showPart('archive-copy')}>Archive</Button>{/if}
		<Button variant="ghost" size="sm" onclick={() => showPart('waiting-copy')}>Waiting</Button>
		<Button size="sm" onclick={() => showPart('decision', 'center')}>Decide</Button>
	</nav>
</main>
