<script lang="ts">
	// Mirrors the PYQ site's Header.astro: a floating pill bar with the tilted yellow "P" note.
	import ArrowLeftIcon from '@lucide/svelte/icons/arrow-left';
	import { buttonVariants } from '#lib/components/ui/button/index.js';
	import { SITE_URL } from '#lib/site.js';

	interface Props {
		/** Where "Back to papers" goes; the site's home by default. */
		backHref?: string;
	}

	let { backHref = SITE_URL }: Props = $props();
</script>

<header class="sticky top-0 z-40 px-3 pt-3 sm:px-6">
	<div
		class="bg-card/90 shadow-soft mx-auto flex h-14 max-w-3xl items-center justify-between gap-3 rounded-full border pr-2 pl-3 backdrop-blur-md sm:pl-4"
	>
		<a
			href={SITE_URL}
			class="group focus-visible:outline-ring flex items-center gap-2.5 rounded-full focus-visible:outline-2 focus-visible:outline-offset-2"
		>
			<span
				class="bg-brand-yellow font-excalifont text-sticky-ink shadow-soft grid size-9 -rotate-6 place-items-center rounded-xl text-xl transition-transform motion-safe:group-hover:rotate-6"
				aria-hidden="true">P</span
			>
			<span class="hidden text-lg font-extrabold tracking-tight whitespace-nowrap min-[400px]:inline">PYQs Archive</span>
			<span class="sr-only min-[400px]:hidden">PYQs Archive</span>
		</a>

		<a href={backHref} class={buttonVariants({ variant: 'outline', size: 'sm' })}>
			<ArrowLeftIcon />
			Back to papers
		</a>
	</div>
</header>
