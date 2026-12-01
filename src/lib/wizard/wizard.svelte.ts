import { createContext } from 'svelte';
import { fromStore, get } from 'svelte/store';
import { pushState } from '$app/navigation';
import { page } from '$app/state';
import { superForm, type SuperForm, type SuperValidated, type ValidationErrors } from 'sveltekit-superforms';
import { zod as zod4, zodClient as zod4Client } from 'sveltekit-superforms/adapters/zod4';
import { buildPyqName, isValidPyqName, parseUploadedFilename } from '#lib/pyq/scheme.js';
import {
	FIRST_STEP,
	LAST_STEP,
	pyqSchema,
	STEP,
	STEP_NUMBERS,
	stepSchemas,
	toPyqName,
	type PyqFields,
	type Step
} from '#lib/pyq/schema.js';
import { loadCredits, saveCredits } from './credits.js';
import { clearDraft, draftHasContent, loadDraft, saveDraft, type Draft } from './draft.js';
import { RepoTree } from './repo-tree.svelte.js';

/** Which top-level fields each step owns, for jumping to the step that has an error. */
export const STEP_FIELDS: Record<Step, (keyof PyqFields)[]> = {
	[STEP.folder]: ['folder'],
	[STEP.upload]: ['file', 'confirmed'],
	[STEP.subjects]: ['subjects'],
	[STEP.exam]: ['type', 'no', 'back', 'year', 'month', 'date', 'set'],
	[STEP.credits]: ['contributor'],
	[STEP.review]: ['allowDuplicate']
};

export const DUPLICATE_MESSAGE =
	'A paper with this name is already in this folder. Tick the box to upload it anyway.';

function hasErrors(value: unknown): boolean {
	if (!value) return false;
	if (Array.isArray(value)) return value.length > 0;
	if (typeof value === 'object') return Object.values(value).some(hasErrors);
	return typeof value === 'string' && value.length > 0;
}

/**
 * One superForm for the whole upload, plus the step the user is on.
 *
 * - The step lives in `page.state` (shallow routing), so browser Back/Forward move between steps.
 * - You can't land on a step whose earlier steps are invalid; `step` clamps to the first
 *   incomplete one.
 * - The form is saved to IndexedDB as you go and offered back after a reload.
 *
 * Create it during component initialisation (it creates a superForm and effects).
 */
export class Wizard {
	readonly form: SuperForm<PyqFields>;
	readonly #data: { readonly current: PyqFields };
	/** Folders and files in the PYQ repo (for the picker and the duplicate check). */
	readonly tree = new RepoTree();

	/** A saved draft waiting for the user to resume or discard it. */
	pendingDraft = $state<Draft | null>(null);
	/** Autosave is off until we know whether there's an older draft to protect. */
	#draftSettled = $state(false);

	constructor(initial: SuperValidated<PyqFields>) {
		this.form = superForm(initial, {
			dataType: 'json',
			validators: zod4Client(pyqSchema),
			resetForm: false,
			taintedMessage: false,
			onChange: (event) => {
				// The user started on something new while an old draft was on offer: that's "start over".
				if (event.target && this.pendingDraft) void this.discardDraft();
			},
			onSubmit: ({ cancel }) => {
				// Enter in a field on steps 1–4 submits the form natively; treat it as "Next".
				if (this.step !== LAST_STEP) {
					cancel();
					void this.next();
					return;
				}
				// The server checks this too; catching it here saves uploading the PDF for nothing.
				if (this.isDuplicate && !this.data.allowDuplicate) {
					cancel();
					this.form.errors.update((e) => ({ ...e, allowDuplicate: [DUPLICATE_MESSAGE] }));
				}
			},
			onResult: async ({ result }) => {
				if (result.type === 'redirect') {
					saveCredits(this.data.contributor);
					await clearDraft();
				}
			},
			// Network failures and unexpected server errors: stay on the review step with the draft
			// intact, instead of SvelteKit's error page.
			onError: ({ result }) => {
				const offline = typeof navigator !== 'undefined' && !navigator.onLine;
				const status = 'status' in result ? result.status : undefined;
				const text = offline
					? "You're offline. Your details are saved, so upload again when you're back online."
					: status === 413
						? 'The file is too large for the server. PDFs must be 25 MB or smaller.'
						: "The upload didn't go through. Your details are saved, so try again in a minute.";
				this.form.message.set({ type: 'error', text });
			},
			onUpdated: ({ form }) => {
				if (!form.valid) {
					const step = this.firstStepWithErrors(form.errors);
					if (step < this.step) this.goTo(step);
				}
			}
		});
		this.#data = fromStore(this.form.form);

		$effect(() => {
			void this.#checkForDraft();
			void this.tree.load();
		});

		$effect(() => {
			if (!this.#draftSettled) return;
			// Track the whole form (and step) deeply; save shortly after the user stops typing.
			const { file, ...rest } = this.data;
			const snapshot = JSON.stringify(rest);
			const step = this.step;
			const timer = setTimeout(() => {
				void saveDraft({ ...(JSON.parse(snapshot) as Partial<PyqFields>), file }, step);
			}, 400);
			return () => clearTimeout(timer);
		});
	}

	/** Current form values (reactive). */
	get data(): PyqFields {
		return this.#data.current;
	}

	/** The step in the URL's history entry. */
	get requestedStep(): Step {
		const step = page.state.step;
		return (step && step >= FIRST_STEP && step <= LAST_STEP ? step : FIRST_STEP) as Step;
	}

	/** Furthest step the user may be on: the first one whose own fields don't validate yet. */
	readonly reachableStep: Step = $derived.by(() => {
		for (const step of STEP_NUMBERS) {
			if (step !== LAST_STEP && !stepSchemas[step].safeParse(this.data).success) return step;
		}
		return LAST_STEP;
	});

	readonly step: Step = $derived(Math.min(this.requestedStep, this.reachableStep) as Step);

	/** The generated file name (without folder), and whether it follows the scheme. */
	readonly filename = $derived.by(() => {
		const name = buildPyqName(toPyqName(this.data));
		return { name: `${name}.pdf`, valid: isValidPyqName(name) };
	});

	/** A file with the generated name is already in the chosen folder (null = unknown). */
	readonly isDuplicate = $derived(this.tree.fileExists(this.data.folder, this.filename.name));

	/** Validate the current step (showing its errors), then move on. */
	async next(): Promise<boolean> {
		const step = this.step;
		if (step === LAST_STEP) return false;
		const result = await this.form.validateForm({
			update: true,
			schema: zod4(stepSchemas[step] as (typeof stepSchemas)[typeof STEP.folder]) as never
		});
		if (!result.valid) return false;
		// Only block on a folder we *know* is missing; if the tree failed to load, the server decides.
		if (step === STEP.folder && this.tree.hasFolder(this.data.folder) === false) {
			this.form.errors.update((e) => ({ ...e, folder: ["This folder isn't in the PYQ repo. Pick one from the list."] }));
			return false;
		}
		if (step === STEP.credits) saveCredits(this.data.contributor);
		this.goTo((step + 1) as Step);
		return true;
	}

	back(): void {
		const step = this.step;
		if (step === FIRST_STEP) return;
		// If we got here from the previous step, step back through history so the browser's
		// Back button and ours agree; otherwise (after a jump) push the previous step.
		if (page.state.from === step - 1) history.back();
		else this.goTo((step - 1) as Step);
	}

	goTo(target: Step): void {
		const step = Math.min(target, this.reachableStep) as Step;
		if (step === this.step) return;
		pushState('', { step, from: this.step });
	}

	firstStepWithErrors(errors: ValidationErrors<PyqFields>): Step {
		for (const step of STEP_NUMBERS) {
			if (STEP_FIELDS[step].some((field) => hasErrors(errors[field as keyof typeof errors]))) return step;
		}
		return this.step;
	}

	/**
	 * Fill the subject and exam steps from a well-named upload (`tcs101_midsem_2023.pdf`), unless the user
	 * already typed something there. Returns whether anything was filled in.
	 */
	prefillFromFilename(filename: string, { force = false } = {}): boolean {
		const parsed = parseUploadedFilename(filename);
		if (!parsed) return false;
		const tainted = get(this.form.tainted);
		const touched = STEP_FIELDS[STEP.subjects].concat(STEP_FIELDS[STEP.exam]).some((f) => tainted?.[f as keyof typeof tainted]);
		if (!force && touched && this.data.subjects.some((s) => s.code)) return false;
		this.form.form.update(
			(d) => ({
				...d,
				subjects: parsed.subjects,
				type: parsed.type,
				no: parsed.no,
				back: parsed.back,
				year: parsed.year,
				month: parsed.month,
				date: parsed.date,
				set: parsed.set
			}),
			{ taint: false }
		);
		return true;
	}

	async resumeDraft(): Promise<void> {
		const draft = this.pendingDraft;
		if (!draft) return;
		this.pendingDraft = null;
		this.form.form.update((current) => ({ ...current, ...draft.data }), { taint: false });
		this.#draftSettled = true;
		// Wait a tick so `reachableStep` sees the restored data before clamping.
		await Promise.resolve();
		this.goTo(draft.step as Step);
	}

	async discardDraft(): Promise<void> {
		this.pendingDraft = null;
		await clearDraft();
		this.#fillRememberedCredits();
		this.#draftSettled = true;
	}

	async #checkForDraft(): Promise<void> {
		const draft = await loadDraft();
		if (draft && draftHasContent(draft)) {
			this.pendingDraft = draft;
		} else {
			this.#fillRememberedCredits();
			this.#draftSettled = true;
		}
	}

	#fillRememberedCredits(): void {
		const saved = loadCredits();
		const current = this.data.contributor;
		if (saved && !current.name && !current.course && !current.batch) {
			this.form.form.update((d) => ({ ...d, contributor: saved }), { taint: false });
		}
	}
}

export const [getWizard, setWizard] = createContext<Wizard>();
