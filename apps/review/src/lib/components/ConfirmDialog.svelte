<script lang="ts">
import { Button } from '@pyqs/ui/button';
import * as Dialog from '@pyqs/ui/dialog';
import type { Snippet } from 'svelte';

interface Props {
	open: boolean;
	title: string;
	/** The button that goes ahead. */
	action: string;
	onconfirm: () => void;
	children: Snippet;
}

let { open = $bindable(), title, action, onconfirm, children }: Props = $props();
</script>

<Dialog.Root bind:open>
	<Dialog.Content showCloseButton={false} class="sm:max-w-md">
		<Dialog.Header>
			<Dialog.Title>{title}</Dialog.Title>
			<Dialog.Description>{@render children()}</Dialog.Description>
		</Dialog.Header>
		<Dialog.Footer>
			<Button variant="outline" onclick={() => (open = false)}>Cancel</Button>
			<Button
				onclick={() => {
					open = false;
					onconfirm();
				}}>{action}</Button
			>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
