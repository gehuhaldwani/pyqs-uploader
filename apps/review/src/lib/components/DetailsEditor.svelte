<script lang="ts">
import FolderX from '@lucide/svelte/icons/folder-x';
import PlusIcon from '@lucide/svelte/icons/plus';
import XIcon from '@lucide/svelte/icons/x';
import type { PaperDetails } from '@pyqs/core/naming/details';
import { EXAM_TYPE_LABELS, EXAM_TYPES, normalizeSubjectCode, normalizeUpperCode } from '@pyqs/core/naming/scheme';
import { Button } from '@pyqs/ui/button';
import { Checkbox } from '@pyqs/ui/checkbox';
import DateWarning from '@pyqs/ui/date-warning';
import FolderPicker from '@pyqs/ui/folder-picker';
import { Input } from '@pyqs/ui/input';
import { Label } from '@pyqs/ui/label';
import type { RepoTree } from '@pyqs/ui/repo-tree';
import { monthName } from '#lib/format.js';

interface Props {
	details: PaperDetails;
	folder: string;
	tree: RepoTree;
}

let { details = $bindable(), folder = $bindable(), tree }: Props = $props();

let picking = $state(false);
const uid = $props.id();
const isNewFolder = $derived(folder !== '' && tree.hasFolder(folder) === false);
const fieldClass = 'border-field bg-card focus-visible:outline-ring h-11 w-full rounded-xl border px-3 text-sm focus-visible:outline-2';

const toNumber = (text: string) => (/^\d+$/.test(text.trim()) ? Number(text) : null);
</script>

<div class="space-y-3">
	<fieldset class="space-y-2">
		<legend class="mb-1 text-sm font-medium">Subjects</legend>
		{#each details.subjects as subject, i (i)}
			<div class="flex gap-2">
				<Input
					aria-label="Subject code {i + 1}"
					placeholder="tcs101"
					maxlength={20}
					bind:value={subject.code}
					onblur={() => (subject.code = normalizeSubjectCode(subject.code))}
				/>
				<Input
					aria-label="Specialization {i + 1}"
					placeholder="F1"
					maxlength={20}
					class="w-24"
					bind:value={subject.specialization}
					onblur={() => (subject.specialization = normalizeUpperCode(subject.specialization))}
				/>
				<Button variant="ghost" size="icon" aria-label="Remove subject {i + 1}" onclick={() => details.subjects.splice(i, 1)}><XIcon /></Button>
			</div>
		{/each}
		{#if details.subjects.length < 6}
			<Button variant="outline" size="xs" onclick={() => details.subjects.push({ code: '', specialization: '' })}><PlusIcon /> Add subject</Button>
		{/if}
	</fieldset>

	<div class="grid grid-cols-2 gap-x-3 gap-y-2">
		<div class="space-y-1">
			<Label for="{uid}-type">Exam</Label>
			<select
				id="{uid}-type"
				class={fieldClass}
				bind:value={() => details.type ?? '', (value) => (details.type = value === '' ? null : (value as PaperDetails['type']))}
			>
				<option value="">Unknown</option>
				{#each EXAM_TYPES as type (type)}<option value={type}>{EXAM_TYPE_LABELS[type]}</option>{/each}
			</select>
		</div>
		<div class="space-y-1">
			<Label for="{uid}-no">Number</Label>
			<Input id="{uid}-no" inputmode="numeric" maxlength={1} bind:value={() => details.no ?? '', (value) => (details.no = toNumber(String(value)))} />
		</div>
		<div class="space-y-1">
			<Label for="{uid}-month">Month</Label>
			<select
				id="{uid}-month"
				class={fieldClass}
				bind:value={() => String(details.month ?? ''), (value) => (details.month = toNumber(value))}
			>
				<option value="">Unknown</option>
				{#each { length: 12 } as _, i (i)}<option value={String(i + 1)}>{monthName(i + 1)}</option>{/each}
			</select>
		</div>
		<div class="space-y-1">
			<Label for="{uid}-date">Day</Label>
			<Input id="{uid}-date" inputmode="numeric" maxlength={2} bind:value={() => details.date ?? '', (value) => (details.date = toNumber(String(value)))} />
		</div>
		<div class="space-y-1">
			<Label for="{uid}-year">Year</Label>
			<Input id="{uid}-year" inputmode="numeric" maxlength={4} bind:value={() => details.year ?? '', (value) => (details.year = toNumber(String(value)))} />
		</div>
		<div class="space-y-1">
			<Label for="{uid}-set">Set</Label>
			<Input id="{uid}-set" maxlength={10} bind:value={details.set} onblur={() => (details.set = normalizeUpperCode(details.set))} />
		</div>
	</div>
	<DateWarning day={details} hint="Check the day, or clear it if you're not sure." />
	<div class="flex items-center gap-2">
		<Checkbox id="{uid}-back" bind:checked={details.back} />
		<Label for="{uid}-back" class="font-normal">Back paper</Label>
	</div>

	<div class="space-y-1">
		<Label for="{uid}-folder">Folder</Label>
		<div class="flex gap-2">
			<Input id="{uid}-folder" bind:value={folder} placeholder="bca/sem 1/…" />
			<Button variant="outline" onclick={() => (picking = !picking)} aria-expanded={picking}>{picking ? 'Close' : 'Find'}</Button>
		</div>
		<!-- Always in the page, so screen readers announce the text when it appears. -->
		<div role="status">
			{#if isNewFolder}
				<p class="bg-sticky-orange text-sticky-ink flex items-start gap-2 rounded-lg px-3 py-2 text-sm">
					<FolderX class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
					<span><strong>This folder doesn't exist in the archive.</strong> Use Find to pick an existing one, or keep it to create a new folder.</span>
				</p>
			{/if}
		</div>
		{#if picking}
			<FolderPicker
				{tree}
				current={folder}
				onselect={(chosen) => {
					folder = chosen;
					picking = false;
				}}
			/>
		{/if}
	</div>
</div>
