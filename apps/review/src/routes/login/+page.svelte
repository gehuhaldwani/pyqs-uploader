<script lang="ts">
import { buttonVariants } from '@pyqs/ui/button';
import Doodle from '@pyqs/ui/doodle';
import { dev } from '$app/env';
import { page } from '$app/state';

const PROBLEMS: Record<string, string> = {
	'not-listed': "Your GitHub account isn't on the maintainer list. Ask another maintainer to add you.",
	failed: "Signing in didn't work. Try again.",
	setup: "GitHub sign-in isn't set up on this server yet."
};
const problem = $derived(PROBLEMS[page.url.searchParams.get('error') ?? '']);
</script>

<svelte:head><title>Sign in · PYQ Review</title></svelte:head>

<main class="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-6 px-4 text-center">
	<Doodle name="papers" class="size-24 rotate-6" />
	<h1 class="text-4xl font-extrabold tracking-tight">PYQ <span class="marker">Review</span></h1>
	<p class="text-muted-foreground">For maintainers of the PYQ archive.</p>
	{#if problem}<p class="sticky-note bg-sticky-coral p-4 text-sm" role="alert">{problem}</p>{/if}
	<a href="/auth/login" data-sveltekit-reload class={buttonVariants({ size: 'lg' })}>Sign in with GitHub</a>
	{#if dev}
		<a href="/auth/dev" data-sveltekit-reload class={buttonVariants({ variant: 'outline' })}>Sign in as a test maintainer</a>
	{/if}
</main>
