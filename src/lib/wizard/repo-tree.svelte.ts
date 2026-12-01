import type { TreeSummary } from '#lib/server/tree.js';

/**
 * The PYQ repo's folders and file names, fetched once from `/api/tree` when first needed.
 * Shared by the folder picker, the folder check on step 1 and the duplicate check on review.
 */
export class RepoTree {
	status = $state<'idle' | 'loading' | 'ready' | 'error'>('idle');
	data = $state.raw<TreeSummary | null>(null);
	error = $state<string | null>(null);
	/** True when the server sent its dev-only sample tree. */
	sample = $state(false);

	#folderSet = $derived(new Set(this.data?.folders ?? []));
	#loading: Promise<void> | undefined;

	load(): Promise<void> {
		if (this.status === 'ready') return Promise.resolve();
		this.#loading ??= this.#fetch().finally(() => {
			this.#loading = undefined;
		});
		return this.#loading;
	}

	async #fetch(): Promise<void> {
		this.status = 'loading';
		this.error = null;
		try {
			const response = await fetch('/api/tree');
			if (!response.ok) {
				const body = (await response.json().catch(() => null)) as { message?: string } | null;
				throw new Error(body?.message ?? `HTTP ${response.status}`);
			}
			this.sample = response.headers.get('X-Sample-Tree') === '1';
			this.data = (await response.json()) as TreeSummary;
			this.status = 'ready';
		} catch (e) {
			this.error = e instanceof Error ? e.message : String(e);
			this.status = 'error';
		}
	}

	/** null while unknown (not loaded / failed), so callers don't block on a missing tree. */
	hasFolder(folder: string): boolean | null {
		return this.status === 'ready' ? this.#folderSet.has(folder) : null;
	}

	/** Direct subfolders, e.g. `mid`, `end`, `OLD` under a subject. */
	children(folder: string): string[] {
		if (!this.data) return [];
		const prefix = `${folder}/`;
		return this.data.folders
			.filter((f) => f.startsWith(prefix) && !f.slice(prefix.length).includes('/'))
			.map((f) => f.slice(prefix.length));
	}

	fileExists(folder: string, filename: string): boolean | null {
		if (this.status !== 'ready' || !this.data) return null;
		return this.data.files[folder]?.includes(filename) ?? false;
	}

	files(folder: string): string[] {
		return this.data?.files[folder] ?? [];
	}
}
