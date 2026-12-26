<script lang="ts">
import UploadIcon from '@lucide/svelte/icons/upload';
import { folderLabel } from '@pyqs/core/naming/path';
import { siteFolderUrl, uploaderFolderUrl } from '@pyqs/core/site';
import { buttonVariants } from '@pyqs/ui/button';
import Doodle from '@pyqs/ui/doodle';
import SiteHeader from '#lib/components/SiteHeader.svelte';

let { data } = $props();

const TEXT = {
	received: {
		label: 'Received',
		colour: 'bg-sticky-blue',
		text: 'A maintainer will check your paper. If it adds something new, it goes on the site.'
	},
	approved: { label: 'Approved', colour: 'bg-sticky-yellow', text: 'Your paper was approved and will be on the site soon.' },
	added: { label: 'Added', colour: 'bg-sticky-mint', text: 'Your paper is on the site. Thank you!' },
	have_it: {
		label: 'Already in the archive',
		colour: 'bg-sticky-lavender',
		text: 'We already had this paper, but thank you for checking and sending it.'
	},
	not_added: { label: 'Not added', colour: 'bg-sticky-coral', text: "We couldn't use this one, but thank you for sending it." }
};
const view = $derived(TEXT[data.state]);
</script>

<svelte:head>
	<title>{view.label} · Upload a PYQ</title>
</svelte:head>

<SiteHeader backHref={data.folder ? siteFolderUrl(data.folder) : undefined} />

<main id="main" tabindex="-1" class="outline-none mx-auto flex w-full max-w-2xl flex-col items-center gap-8 px-4 pt-12 pb-10 text-center">
	<section class="animate-rise">
		<Doodle name="star" class="animate-bob mx-auto size-16 rotate-12" />
		{#if data.isNew}
			<p class="scribble mt-4 text-lg">nice one!</p>
			<h1 class="mt-1 text-4xl font-extrabold tracking-tight sm:text-5xl">
				Thanks for <span class="marker">contributing</span>
			</h1>
		{:else}
			<h1 class="mt-4 text-4xl font-extrabold tracking-tight sm:text-5xl">Your <span class="marker">upload</span></h1>
		{/if}
	</section>

	<div class="sticky-note {view.colour} animate-rise w-full max-w-sm rotate-1 px-5 pt-5 pb-5 text-left" style:--i="2">
		<Doodle name="pin" class="absolute -top-3 left-1/2 size-7 -translate-x-1/2" />
		<p class="text-xl font-bold">{view.label}</p>
		<p class="mt-1 text-sm">{view.text}</p>
		{#if data.reason}<p class="mt-2 text-sm">Reason: {data.reason}</p>{/if}
		{#if data.filename}<p class="mt-3 font-mono text-sm font-semibold break-all">{data.filename}</p>{/if}
		{#if data.folder}<p class="text-sticky-ink/70 mt-1 text-sm">in {folderLabel(data.folder)}</p>{/if}
	</div>

	{#if data.state === 'received' || data.state === 'approved'}
		<p class="text-muted-foreground text-sm">Keep this page's link to check on your paper later.</p>
	{/if}

	<div class="flex w-full flex-col items-center gap-3 sm:flex-row sm:justify-center">
		<a href={data.folder ? uploaderFolderUrl(data.folder) : '/'} class={buttonVariants({ size: 'lg' })}>
			<UploadIcon />
			Upload another
		</a>
		{#if data.folder}
			<a href={siteFolderUrl(data.folder)} class={buttonVariants({ variant: 'outline', size: 'lg' })}>
				{data.state === 'added' ? 'See it on the site' : 'Back to the folder'}
			</a>
		{/if}
	</div>
</main>
