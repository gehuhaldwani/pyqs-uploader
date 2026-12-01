<script lang="ts">
	import ExternalLinkIcon from '@lucide/svelte/icons/external-link';
	import UploadIcon from '@lucide/svelte/icons/upload';
	import Doodle from '#lib/components/Doodle.svelte';
	import SiteHeader from '#lib/components/SiteHeader.svelte';
	import { buttonVariants } from '#lib/components/ui/button/index.js';
	import { folderLabel } from '#lib/pyq/path.js';
	import { siteFolderUrl, uploaderFolderUrl } from '#lib/site.js';

	let { data } = $props();
</script>

<svelte:head>
	<title>Thanks! · Upload a PYQ</title>
</svelte:head>

<SiteHeader backHref={data.folder ? siteFolderUrl(data.folder) : undefined} />

<main class="mx-auto flex w-full max-w-2xl flex-col items-center gap-8 px-4 pt-12 pb-10 text-center">
	<section class="animate-rise">
		<Doodle name="star" class="animate-bob mx-auto size-16 rotate-12" />
		<p class="scribble mt-4 text-lg">nice one!</p>
		<h1 class="mt-1 text-4xl font-extrabold tracking-tight sm:text-5xl">
			Thanks for <span class="marker">contributing</span>
		</h1>
		<p class="text-muted-foreground mt-4 text-lg">
			Your paper was submitted{data.prNumber ? ` as pull request #${data.prNumber}` : ''}. A maintainer checks it, then
			it shows up on the site.
		</p>
	</section>

	{#if data.file || data.folder}
		<div class="sticky-note bg-sticky-mint animate-rise w-full max-w-sm rotate-1 px-5 pt-5 pb-5 text-left" style:--i="2">
			<Doodle name="pin" class="absolute -top-3 left-1/2 size-7 -translate-x-1/2" />
			{#if data.file}<p class="font-mono text-sm font-semibold break-all">{data.file}</p>{/if}
			{#if data.folder}<p class="text-sticky-ink/70 mt-1 text-sm">in {folderLabel(data.folder)}</p>{/if}
		</div>
	{/if}

	<div class="animate-rise flex w-full flex-col items-center gap-3 sm:flex-row sm:justify-center" style:--i="4">
		{#if data.folder}
			<a href={uploaderFolderUrl(data.folder)} class={buttonVariants({ size: 'lg' })}>
				<UploadIcon />
				Upload another here
			</a>
			<a href={siteFolderUrl(data.folder)} class={buttonVariants({ variant: 'outline', size: 'lg' })}>
				Back to the folder
			</a>
		{:else}
			<a href="/" class={buttonVariants({ size: 'lg' })}>
				<UploadIcon />
				Upload another paper
			</a>
		{/if}
	</div>

	{#if data.prUrl}
		<a href={data.prUrl} target="_blank" rel="noopener" class="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-sm underline-offset-4 hover:underline">
			View the pull request on GitHub
			<ExternalLinkIcon class="size-3.5" />
		</a>
	{/if}
</main>
