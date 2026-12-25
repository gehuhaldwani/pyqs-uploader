<script lang="ts" module>
interface TurnstileApi {
	render(element: HTMLElement, options: Record<string, unknown>): string;
	remove(id: string): void;
}

let loading: Promise<TurnstileApi> | undefined;

function loadTurnstile(): Promise<TurnstileApi> {
	loading ??= new Promise((resolve, reject) => {
		const script = document.createElement('script');
		script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
		script.onload = () => resolve((window as unknown as { turnstile: TurnstileApi }).turnstile);
		script.onerror = () => {
			loading = undefined;
			reject(new Error('Turnstile could not load'));
		};
		document.head.appendChild(script);
	});
	return loading;
}
</script>

<script lang="ts">
	import type { Attachment } from 'svelte/attachments';

	interface Props {
		siteKey: string;
		/** Empty until the check passes, and again once the token expires. */
		token: string;
	}

	let { siteKey, token = $bindable() }: Props = $props();
	let failed = $state(false);

	const widget: Attachment<HTMLElement> = (element) => {
		let id: string | undefined;
		let gone = false;
		loadTurnstile().then(
			(api) => {
				if (gone) return;
				id = api.render(element, {
					sitekey: siteKey,
					callback: (value: string) => (token = value),
					'expired-callback': () => (token = ''),
					'error-callback': () => (failed = true)
				});
			},
			() => (failed = true)
		);
		return () => {
			gone = true;
			token = '';
			if (id) (window as unknown as { turnstile: TurnstileApi }).turnstile.remove(id);
		};
	};
</script>

<div {@attach widget}></div>
{#if failed}
	<p class="text-destructive text-sm">The check that you're human couldn't load. Turn off any ad blocker for this page, then reload.</p>
{/if}
