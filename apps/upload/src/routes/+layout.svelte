<script lang="ts">
import '@pyqs/ui/theme.css';
import { ModeWatcher } from 'mode-watcher';
import favicon from '#lib/assets/favicon.svg';
import type { LayoutProps } from './$types';

let { children }: LayoutProps = $props();
</script>

<svelte:head>
	<link rel="icon" href={favicon} type="image/svg+xml" />
	<meta
		name="description"
		content="Upload a previous year question paper (PYQ) to the GEHU Haldwani PYQ archive. A maintainer reviews every upload."
	/>
</svelte:head>

<!-- Follows the system light/dark setting; there's no toggle. -->
<ModeWatcher />
<a href="#main" class="skip-link">Skip to content</a>

{@render children()}
