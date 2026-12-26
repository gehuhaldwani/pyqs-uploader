<script lang="ts">
import { CalendarDate, type DateValue, getLocalTimeZone, today } from '@internationalized/date';
import CalendarIcon from '@lucide/svelte/icons/calendar';
import XIcon from '@lucide/svelte/icons/x';
import { MIN_YEAR } from '@pyqs/core/naming/schema';
import { EXAM_TYPE_LABELS, EXAM_TYPES, MONTHS, normalizeUpperCode } from '@pyqs/core/naming/scheme';
import { Button, buttonVariants } from '@pyqs/ui/button';
import { Calendar } from '@pyqs/ui/calendar';
import { Checkbox } from '@pyqs/ui/checkbox';
import DateWarning from '@pyqs/ui/date-warning';
import * as Field from '@pyqs/ui/field';
import * as Form from '@pyqs/ui/form';
import { Input } from '@pyqs/ui/input';
import * as Popover from '@pyqs/ui/popover';
import * as RadioGroup from '@pyqs/ui/radio-group';
import * as Select from '@pyqs/ui/select';
import { cn } from '@pyqs/ui/utils';
import { intProxy } from 'sveltekit-superforms';
import { getWizard } from '#lib/wizard/wizard.svelte.js';

const wizard = getWizard();
const form = wizard.form;
const { form: formData } = form;

// Text inputs backed by (nullable) integers: '' ↔ null.
const no = intProxy(form, 'no', { empty: 'null' });
const year = intProxy(form, 'year');
const month = intProxy(form, 'month', { empty: 'null' });

const monthName = (m: number) => {
	const name = MONTHS[m - 1];
	return name[0].toUpperCase() + name.slice(1);
};

const minDate = new CalendarDate(MIN_YEAR, 1, 1);
const maxDate = today(getLocalTimeZone());

let dateOpen = $state(false);

const exactDate = $derived.by(() => {
	const { year: y, month: m, date: d } = $formData;
	if (!m || !d || !y || y < MIN_YEAR) return undefined;
	try {
		return new CalendarDate(y, m, d);
	} catch {
		return undefined;
	}
});

/** Where the calendar opens: the chosen date, else the chosen year/month, else this month. */
const calendarStart = $derived(
	exactDate ?? ($formData.year >= MIN_YEAR && $formData.year <= maxDate.year ? new CalendarDate($formData.year, $formData.month ?? 1, 1) : maxDate)
);

function pickDate(value: DateValue | undefined) {
	if (!value) return;
	$formData.year = value.year;
	$formData.month = value.month;
	$formData.date = value.day;
	dateOpen = false;
}
</script>

<Field.Group>
	<Form.Fieldset {form} name="type">
		<Form.Legend>Exam</Form.Legend>
		<RadioGroup.Root bind:value={$formData.type} name="type" class="flex flex-wrap gap-x-6 gap-y-3">
			{#each EXAM_TYPES as type (type)}
				<div class="flex items-center gap-2">
					<Form.Control>
						{#snippet children({ props })}
							<RadioGroup.Item value={type} {...props} />
							<Form.Label class="font-normal">{EXAM_TYPE_LABELS[type]}</Form.Label>
						{/snippet}
					</Form.Control>
				</div>
			{/each}
		</RadioGroup.Root>
		<Form.FieldErrors />
	</Form.Fieldset>

	<div class="grid grid-cols-2 gap-4">
		<Form.Field {form} name="no">
			<Form.Control>
				{#snippet children({ props })}
					<Form.Label>Number (if any)</Form.Label>
					<Input {...props} bind:value={$no} inputmode="numeric" maxlength={1} placeholder="e.g. 1" />
				{/snippet}
			</Form.Control>
			<Form.Description>Sessional 1, Mid Sem 2…</Form.Description>
			<Form.FieldErrors />
		</Form.Field>

		<Form.Field {form} name="set">
			<Form.Control>
				{#snippet children({ props })}
					<Form.Label>Set (if any)</Form.Label>
					<Input
						{...props}
						bind:value={$formData.set}
						onblur={() => ($formData.set = normalizeUpperCode($formData.set))}
						placeholder="e.g. A"
						maxlength={10}
						autocapitalize="characters"
					/>
				{/snippet}
			</Form.Control>
			<Form.FieldErrors />
		</Form.Field>
	</div>

	<Form.Field {form} name="back">
		<div class="flex items-center gap-2">
			<Form.Control>
				{#snippet children({ props })}
					<Checkbox {...props} bind:checked={$formData.back} />
					<Form.Label class="font-normal">This is a back paper</Form.Label>
				{/snippet}
			</Form.Control>
		</div>
	</Form.Field>

	<div class="grid grid-cols-2 gap-4">
		<Form.Field {form} name="year">
			<Form.Control>
				{#snippet children({ props })}
					<Form.Label>Year</Form.Label>
					<Input {...props} bind:value={$year} inputmode="numeric" maxlength={4} />
				{/snippet}
			</Form.Control>
			<Form.FieldErrors />
		</Form.Field>

		<Form.Field {form} name="month">
			<Form.Control>
				{#snippet children({ props })}
					<Form.Label>Month (if known)</Form.Label>
					<Select.Root
						type="single"
						bind:value={() => $month || 'none', (v) => ($month = v === 'none' ? '' : v)}
					>
						<Select.Trigger {...props} class="w-full">
							{$formData.month ? monthName($formData.month) : 'Unknown'}
						</Select.Trigger>
						<Select.Content>
							<Select.Item value="none" label="Unknown" />
							{#each MONTHS as name, i (name)}
								<Select.Item value={String(i + 1)} label={monthName(i + 1)} />
							{/each}
						</Select.Content>
					</Select.Root>
				{/snippet}
			</Form.Control>
			<Form.FieldErrors />
		</Form.Field>
	</div>

	<Form.Field {form} name="date">
		<Form.Control>
			{#snippet children({ props })}
				<Form.Label>Exact date (if you know it)</Form.Label>
				<div class="flex items-center gap-2">
					<Popover.Root bind:open={dateOpen}>
						<Popover.Trigger
							{...props}
							class={cn(
								buttonVariants({ variant: 'outline' }),
								'bg-card h-11 w-56 justify-start rounded-xl px-3.5 font-normal',
								!exactDate && 'text-muted-foreground'
							)}
						>
							<CalendarIcon />
							{exactDate
								? `${exactDate.day} ${monthName(exactDate.month)} ${exactDate.year}`
								: 'Pick a date'}
						</Popover.Trigger>
						<Popover.Content class="w-auto p-0" align="start" aria-label="Pick the exam date">
							<Calendar
								type="single"
								value={exactDate}
								onValueChange={pickDate}
								placeholder={calendarStart}
								minValue={minDate}
								maxValue={maxDate}
								captionLayout="dropdown"
							/>
						</Popover.Content>
					</Popover.Root>
					{#if $formData.date !== null}
						<Button type="button" variant="ghost" size="icon-sm" aria-label="Clear date" onclick={() => ($formData.date = null)}>
							<XIcon />
						</Button>
					{/if}
				</div>
			{/snippet}
		</Form.Control>
		<Form.Description>Picking a date fills in the year and month too.</Form.Description>
		<Form.FieldErrors />
		<DateWarning day={$formData} hint="Exams are rarely held then. Check the date, or leave the day out if you're not sure." />
	</Form.Field>

	<div class="sticky-note bg-sticky-yellow -rotate-1 px-4 pt-3 pb-4">
		<p class="font-excalifont text-sticky-ink/70 text-sm">file name so far</p>
		<p class="font-mono text-sm break-all">{wizard.filename.name}</p>
	</div>
</Field.Group>
