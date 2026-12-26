<script lang="ts">
import { Button } from '@pyqs/ui/button';

interface Props {
	problem: string;
	retry: () => Promise<void>;
}

let { problem, retry }: Props = $props();
let busy = $state(false);

async function again() {
	busy = true;
	await retry();
	busy = false;
}
</script>

<div class="space-y-3">
	<p class="text-destructive" role="alert">{problem}</p>
	<Button variant="outline" size="sm" disabled={busy} onclick={again}>Try again</Button>
</div>
