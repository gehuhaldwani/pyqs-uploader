<script lang="ts">
import type { JobRun } from '@pyqs/core/db/jobs';
import type { Maintainer } from '@pyqs/core/db/maintainers';
import { Button } from '@pyqs/ui/button';
import { Checkbox } from '@pyqs/ui/checkbox';
import { Input } from '@pyqs/ui/input';
import { Label } from '@pyqs/ui/label';
import { Progress } from '@pyqs/ui/progress';
import { Spinner } from '@pyqs/ui/spinner';
import { toast } from 'svelte-sonner';
import { api, messageOf } from '#lib/api.js';
import LoadProblem from '#lib/components/LoadProblem.svelte';
import { agoText, sizeText } from '#lib/format.js';
import { shortcuts } from '#lib/shortcuts.svelte.js';

interface Settings {
	runs: JobRun[];
	storage: { files: number; bytes: number; limit: number };
	maintainers: (Maintainer & { active: number })[];
	me: Maintainer;
	now: number;
}

const JOBS = [
	{ job: 'scan-drive', label: 'Scan the library Drive', button: 'Scan now' },
	{ job: 'sync-archive', label: 'Update the archive list', button: 'Update now' },
	{ job: 'cleanup', label: 'Delete old files', button: null },
	{ job: 'publish', label: 'Publish', button: null }
];

let settings = $state.raw<Settings | null>(null);
let problem = $state<string | null>(null);
let login = $state('');
let busy = $state(false);

async function load() {
	try {
		settings = await api<Settings>('/api/settings');
		problem = null;
	} catch (error) {
		problem = messageOf(error);
	}
}

$effect(() => {
	void load();
});

async function act(work: () => Promise<unknown>, done: string) {
	busy = true;
	try {
		await work();
		toast.success(done);
	} catch (error) {
		toast.error(messageOf(error));
	} finally {
		await load();
		busy = false;
	}
}

function addMaintainer(event: SubmitEvent) {
	event.preventDefault();
	void act(async () => {
		// GitHub's numeric id is stored, because people can change their login.
		const response = await fetch(`https://api.github.com/users/${encodeURIComponent(login.trim())}`);
		if (!response.ok) throw new Error(response.status === 404 ? 'GitHub has no account with that name.' : "GitHub didn't answer. Try again.");
		const user = (await response.json()) as { id: number; login: string; type: string };
		if (user.type !== 'User') throw new Error("That account isn't a person.");
		await api('/api/maintainers', 'POST', { github_id: user.id, login: user.login });
		login = '';
	}, 'Maintainer added');
}
</script>

<svelte:head><title>Settings · PYQ Review</title></svelte:head>

<main id="main" tabindex="-1" class="outline-none mx-auto w-full max-w-3xl space-y-8 px-4 py-6">
	<h1 class="text-2xl font-extrabold tracking-tight">Settings</h1>
	{#if problem}
		<LoadProblem {problem} retry={load} />
	{:else if !settings}
		<p class="text-muted-foreground flex items-center gap-2"><Spinner /> Loading…</p>
	{:else}
		<section class="space-y-3">
			<h2 class="text-lg font-bold">Background jobs</h2>
			<ul class="paper-card divide-y">
				{#each JOBS as { job, label, button } (job)}
					{@const run = settings.runs.find((r) => r.job === job)}
					<li class="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
						<div class="min-w-0 flex-1">
							<p class="font-medium">{label}</p>
							<p class={run && !run.ok ? 'text-destructive' : 'text-muted-foreground'}>
								{run ? `${run.ok ? '' : 'Failed '}${agoText(run.finished_at, settings.now)}: ${run.summary}` : 'Has not run yet'}
							</p>
						</div>
						{#if button}
							<Button variant="outline" size="sm" disabled={busy} onclick={() => act(() => api(`/api/run/${job}`, 'POST'), 'Job started')}>{button}</Button>
						{/if}
					</li>
				{/each}
			</ul>
		</section>

		<section class="space-y-3">
			<h2 class="text-lg font-bold">Reviewing</h2>
			<div class="paper-card flex items-start gap-2 p-5">
				<Checkbox id="shortcuts" bind:checked={shortcuts.on} class="mt-0.5" aria-describedby="shortcuts-help" />
				<div>
					<Label for="shortcuts">Single-letter shortcuts</Label>
					<p id="shortcuts-help" class="text-muted-foreground text-sm">
						A adds, R replaces, D uses the details only, X rejects, J and K move between papers. Saved on this device.
					</p>
				</div>
			</div>
		</section>

		<section class="space-y-3">
			<h2 class="text-lg font-bold">Storage</h2>
			<div class="paper-card space-y-2 p-5 text-sm">
				<p>{settings.storage.files} waiting files, {sizeText(settings.storage.bytes)} of {sizeText(settings.storage.limit)}</p>
				<Progress value={(settings.storage.bytes / settings.storage.limit) * 100} aria-label="Storage used" />
			</div>
		</section>

		<section class="space-y-3">
			<h2 class="text-lg font-bold">Maintainers</h2>
			<ul class="paper-card divide-y">
				{#each settings.maintainers.filter((m) => m.active) as maintainer (maintainer.github_id)}
					<li class="flex items-center justify-between gap-3 px-5 py-3 text-sm">
						<span class="font-medium">{maintainer.login}{maintainer.github_id === settings.me.github_id ? ' (you)' : ''}</span>
						{#if maintainer.github_id !== settings.me.github_id}
							<Button
								variant="destructive"
								size="xs"
								disabled={busy}
								onclick={() => {
									if (confirm(`Remove ${maintainer.login}? They will be signed out.`)) {
										void act(() => api(`/api/maintainers/${maintainer.github_id}`, 'DELETE'), 'Maintainer removed');
									}
								}}
							>
								Remove
							</Button>
						{/if}
					</li>
				{/each}
			</ul>
			<form class="flex flex-wrap items-end gap-2" onsubmit={addMaintainer}>
				<div class="space-y-1">
					<Label for="login">GitHub username</Label>
					<Input id="login" bind:value={login} autocomplete="off" required />
				</div>
				<Button type="submit" disabled={busy || !login.trim()}>Add maintainer</Button>
			</form>
		</section>
	{/if}
</main>
