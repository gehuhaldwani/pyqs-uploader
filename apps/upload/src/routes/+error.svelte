<script lang="ts">
import { SITE_URL } from '@pyqs/core/site';
import { buttonVariants } from '@pyqs/ui/button';
import Doodle from '@pyqs/ui/doodle';
import SiteHeader from '#lib/components/SiteHeader.svelte';
import { page } from '$app/state';

const notFound = $derived(page.status === 404);
</script>

<svelte:head>
	<title>{notFound ? 'Not found' : 'Something went wrong'} · Upload a PYQ</title>
</svelte:head>

<SiteHeader />

<!-- Same wording and doodle as the PYQ site's 404 page. -->
<main id="main" tabindex="-1" class="outline-none mx-auto flex max-w-2xl flex-col items-center px-4 py-10 text-center">
	{#if notFound}
		<Doodle name="eraser" class="text-foreground w-full max-w-md" />
		<h1 class="mt-6 text-4xl font-extrabold tracking-tight sm:text-5xl">
			Someone <span class="marker">wiped this</span> off the board.
		</h1>
		<p class="text-muted-foreground mt-4 text-lg">This page doesn't exist, or the upload it was about is gone.</p>
	{:else}
		<Doodle name="pencil" class="text-foreground size-24 -rotate-12" />
		<h1 class="mt-6 text-4xl font-extrabold tracking-tight sm:text-5xl">
			Something <span class="marker">went wrong</span>.
		</h1>
		<p class="text-muted-foreground mt-4 text-lg">
			{page.error?.message ?? 'An unexpected error happened.'} If you were uploading, your details are saved on this device.
		</p>
	{/if}
	<div class="mt-8 flex flex-col gap-3 sm:flex-row">
		<a href="/" class={buttonVariants({ size: 'lg' })}>Back to the uploader</a>
		<a href={SITE_URL} class={buttonVariants({ variant: 'outline', size: 'lg' })}>Back to the board</a>
	</div>
</main>
