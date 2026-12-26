<script lang="ts">
import '@pyqs/ui/theme.css';
import { Button } from '@pyqs/ui/button';
import { Toaster } from '@pyqs/ui/sonner';
import { cn } from '@pyqs/ui/utils';
import { ModeWatcher } from 'mode-watcher';
import { api } from '#lib/api.js';
import favicon from '#lib/assets/favicon.svg';
import { queue } from '#lib/queue.svelte.js';
import { keepView, view } from '#lib/view.svelte.js';
import { page } from '$app/state';
import type { LayoutProps } from './$types';

let { children }: LayoutProps = $props();

const LINKS = [
	{ href: '/', label: 'Review' },
	{ href: '/ready', label: 'Publish' },
	{ href: '/history', label: 'History' },
	{ href: '/settings', label: 'Settings' }
];
const isCurrent = (href: string) => (href === '/' ? /^\/($|exam\/|papers\/)/.test(page.url.pathname) : page.url.pathname === href);

keepView();

async function signOut() {
	await api('/auth/logout', 'POST');
	location.assign('/login');
}
</script>

<svelte:head>
	<link rel="icon" href={favicon} type="image/svg+xml" />
</svelte:head>

<ModeWatcher />
<!-- Above the page parts bar on phones. -->
<Toaster position="top-center" />

{#if page.url.pathname !== '/login'}
	<a href="#main" class="skip-link">Skip to content</a>
	<header class="bg-card/90 sticky top-0 z-40 border-b backdrop-blur-md">
		<div class="flex min-h-14 flex-wrap items-center gap-x-6 gap-y-1 px-4 py-2">
			<a href="/" onclick={() => (view.search = '')} class="flex items-center gap-2 font-extrabold tracking-tight">
				<span
					class="bg-brand-yellow font-excalifont text-sticky-ink shadow-soft grid size-8 -rotate-6 place-items-center rounded-xl text-lg"
					aria-hidden="true">P</span
				>
				PYQ Review
			</a>
			<nav aria-label="Main" class="order-last flex w-full gap-1 overflow-x-auto sm:order-none sm:w-auto">
				{#each LINKS as { href, label } (href)}
					<a
						{href}
						onclick={() => (view.search = '')}
						aria-current={isCurrent(href) ? 'page' : undefined}
						class={cn(
							'focus-visible:outline-ring rounded-full px-3 py-1.5 text-sm font-medium whitespace-nowrap focus-visible:outline-2',
							isCurrent(href) ? 'bg-foreground text-background' : 'hover:bg-muted'
						)}
					>
						{label}
					</a>
				{/each}
			</nav>
			<div class="ml-auto flex items-center gap-2 text-sm">
				{#if queue.data}<span class="text-muted-foreground hidden sm:inline">{queue.data.me.login}</span>{/if}
				<Button variant="ghost" size="sm" onclick={signOut}>Sign out</Button>
			</div>
		</div>
	</header>
{/if}

{@render children()}
