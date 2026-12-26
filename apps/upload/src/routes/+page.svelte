<script lang="ts">
import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
import { STEP, STEPS, type Step } from '@pyqs/core/naming/schema';
import { REPO_URL, SITE_URL, siteFolderUrl } from '@pyqs/core/site';
import * as Card from '@pyqs/ui/card';
import Doodle from '@pyqs/ui/doodle';
import { tick, untrack } from 'svelte';
import { SvelteSet } from 'svelte/reactivity';
import SiteHeader from '#lib/components/SiteHeader.svelte';
import DraftBanner from '#lib/components/wizard/DraftBanner.svelte';
import Stepper from '#lib/components/wizard/Stepper.svelte';
import StepCredits from '#lib/components/wizard/steps/StepCredits.svelte';
import StepExam from '#lib/components/wizard/steps/StepExam.svelte';
import StepFolder from '#lib/components/wizard/steps/StepFolder.svelte';
import StepReview from '#lib/components/wizard/steps/StepReview.svelte';
import StepSubjects from '#lib/components/wizard/steps/StepSubjects.svelte';
import StepUpload from '#lib/components/wizard/steps/StepUpload.svelte';
import WizardNav from '#lib/components/wizard/WizardNav.svelte';
import { setWizard, Wizard } from '#lib/wizard/wizard.svelte.js';

let { data } = $props();

// The superForm is created once from the initial server data; it manages its own state after that.
const wizard = setWizard(
	new Wizard(
		untrack(() => data.form),
		untrack(() => data.turnstileSiteKey)
	)
);
const { enhance } = wizard.form;

const DESCRIPTIONS: Record<Step, string> = {
	[STEP.folder]: 'Which course, semester and subject is this paper for?',
	[STEP.upload]: 'Choose the PDF and check every page before you continue.',
	[STEP.subjects]: 'Which subject code is printed on the paper?',
	[STEP.exam]: 'Which exam, and when was it held?',
	[STEP.credits]: 'Want credit for this upload?',
	[STEP.review]: 'Check everything, then upload. A maintainer reviews it before it goes live.'
};

const steps = [
	{ step: STEP.folder, Component: StepFolder },
	{ step: STEP.upload, Component: StepUpload },
	{ step: STEP.subjects, Component: StepSubjects },
	{ step: STEP.exam, Component: StepExam },
	{ step: STEP.credits, Component: StepCredits },
	{ step: STEP.review, Component: StepReview }
] as const;

/** Steps are built when they are first shown, which keeps the page quick to start on slow phones. */
const opened = new SvelteSet<Step>([untrack(() => wizard.step)]);
let heading = $state<HTMLElement | null>(null);
let last: Step = untrack(() => wizard.step);

$effect.pre(() => {
	opened.add(wizard.step);
});

// Moving the focus to the new step's title makes screen readers say it, and keeps Tab in the right place.
$effect(() => {
	const step = wizard.step;
	if (step === last) return;
	last = step;
	void tick().then(() => heading?.focus());
});
</script>

<svelte:head>
	<title>{STEPS[wizard.step - 1].title} · Upload a PYQ</title>
</svelte:head>

<SiteHeader backHref={siteFolderUrl(wizard.data.folder)} />

<main id="main" tabindex="-1" class="outline-none mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 pt-8 pb-10">
	<section class="animate-rise relative pr-0 sm:pr-24">
		<Doodle name="papers" class="text-foreground animate-bob absolute top-0 right-0 hidden size-20 rotate-6 sm:block" />
		<p class="scribble text-lg">Got a paper we're missing?</p>
		<h1 class="mt-1 text-3xl font-extrabold tracking-tight sm:text-4xl">
			Upload a <span class="marker">question paper</span>
		</h1>
		{#if data.title}
			<p class="text-muted-foreground mt-3 flex flex-wrap items-center gap-2">
				for <span class="pill-tag bg-sticky-yellow text-sticky-ink -rotate-1 text-sm">{data.title}</span>
			</p>
		{:else}
			<p class="text-muted-foreground mt-3">Snap it, upload it, and help the next batch of students.</p>
		{/if}
	</section>

	{#if !data.uploadsEnabled}
		<div class="sticky-note bg-sticky-coral flex gap-3 p-4 sm:-rotate-[0.4deg]" role="status">
			<CircleAlertIcon class="mt-0.5 size-5 shrink-0" />
			<div class="text-sm">
				<p class="font-bold">Uploads are switched off right now</p>
				<p>You can fill in the form, and it's saved on this device, but uploading won't work until it's back.</p>
			</div>
		</div>
	{/if}

	<Stepper />
	<DraftBanner />

	<!-- novalidate: the schema shows errors, not the browser's tooltips. -->
	<form enctype="multipart/form-data" method="POST" novalidate use:enhance>
		<Card.Root>
			<Card.Header>
				<p class="scribble text-sm" aria-hidden="true">step {wizard.step} of {STEPS.length}</p>
				<Card.Title tag="h2" bind:ref={heading} tabindex={-1} class="outline-none">
					<span class="sr-only">Step {wizard.step} of {STEPS.length}: </span>{STEPS[wizard.step - 1].title}
				</Card.Title>
				<Card.Description>{DESCRIPTIONS[wizard.step]}</Card.Description>
			</Card.Header>
			<Card.Content>
				<!-- A step that was opened stays mounted (keeps file inputs and proxies alive); only the current one is shown. -->
				{#each steps as { step, Component } (step)}
					<section hidden={wizard.step !== step} aria-label={STEPS[step - 1].title}>
						{#if opened.has(step)}<Component />{/if}
					</section>
				{/each}
			</Card.Content>
			<Card.Footer>
				<WizardNav waiting={wizard.turnstileSiteKey !== null && wizard.step === STEP.review && !wizard.turnstileToken} />
			</Card.Footer>
		</Card.Root>
	</form>

	<footer class="text-muted-foreground mt-auto space-y-1 text-center text-xs">
		<p>A maintainer reviews every upload before it goes on the site.</p>
		<p>
			<a class="hover:text-foreground underline underline-offset-2" href="{SITE_URL}contribute/">Scanning tips</a>
			·
			<a class="hover:text-foreground underline underline-offset-2" href={REPO_URL}>PYQs on GitHub</a>
		</p>
	</footer>
</main>
