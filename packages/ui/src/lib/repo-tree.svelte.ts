import type { TreeSummary } from '@pyqs/core/db/archive';
import { archiveKeys, examKeys, isSameExam } from '@pyqs/core/matching/keys';
import type { PaperDetails } from '@pyqs/core/naming/details';

/**
 * The archive's folders and file names, fetched once from `/api/tree` when first needed.
 */
export class RepoTree {
	status = $state<'idle' | 'loading' | 'ready' | 'error'>('idle');
	data = $state.raw<TreeSummary | null>(null);
	error = $state<string | null>(null);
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
		return this.data.folders.filter((f) => f.startsWith(prefix) && !f.slice(prefix.length).includes('/')).map((f) => f.slice(prefix.length));
	}

	fileExists(folder: string, filename: string): boolean | null {
		if (this.status !== 'ready' || !this.data) return null;
		return this.data.files[folder]?.includes(filename) ?? false;
	}

	/** Exam key to the papers that have it, built the first time it's needed. */
	#byKey = $derived.by(() => {
		const map = new Map<string, string[]>();
		for (const [folder, names] of Object.entries(this.data?.files ?? {})) {
			for (const name of names) {
				for (const key of archiveKeys(name)) map.set(key, [...(map.get(key) ?? []), `${folder}/${name}`]);
			}
		}
		return map;
	});

	/** Papers in the archive for the same exam, in every folder. */
	papersFor(details: PaperDetails): string[] {
		const found = examKeys(details).flatMap((key) => this.#byKey.get(key) ?? []);
		return [...new Set(found)].filter((path) => isSameExam(path, details));
	}

	files(folder: string): string[] {
		return this.data?.files[folder] ?? [];
	}
}
