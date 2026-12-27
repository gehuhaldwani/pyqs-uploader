import type { PyqFields } from '@pyqs/core/naming/schema';
import { createStore, del, get, set } from 'idb-keyval';

/**
 * The in-progress upload, saved in IndexedDB so a reload or a closed tab doesn't lose it.
 * IndexedDB stores File objects natively (structured clone), so the PDF is saved too.
 */
export interface Draft {
	version: 2;
	data: Partial<PyqFields>;
	step: number;
	savedAt: number;
}

const KEY = 'draft';
/** Bump when the step layout or fields change, so old drafts are ignored instead of resuming wrongly. */
const DRAFT_VERSION = 2;
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

let store: ReturnType<typeof createStore> | undefined;
const db = () => (store ??= createStore('pyqs-uploader', 'drafts'));

export async function loadDraft(): Promise<Draft | null> {
	try {
		const draft = await get<Draft>(KEY, db());
		if (!draft || draft.version !== DRAFT_VERSION) return null;
		if (Date.now() - draft.savedAt > MAX_AGE_MS) {
			await clearDraft();
			return null;
		}
		return draft;
	} catch (e) {
		// Private browsing modes can refuse IndexedDB; the wizard still works without drafts.
		console.warn('[draft] could not read', e);
		return null;
	}
}

/** Returns whether it was saved. */
export async function saveDraft(data: Partial<PyqFields>, step: number): Promise<boolean> {
	try {
		// $state proxies and superforms data aren't cloneable as-is; snapshot plain values,
		// keeping the File object itself.
		const { file, ...rest } = data;
		const plain = JSON.parse(JSON.stringify(rest)) as Partial<PyqFields>;
		await set(KEY, { version: DRAFT_VERSION, data: { ...plain, file }, step, savedAt: Date.now() } satisfies Draft, db());
		return true;
	} catch (e) {
		console.warn('[draft] could not save', e);
		return false;
	}
}

export async function clearDraft(): Promise<void> {
	try {
		await del(KEY, db());
	} catch (e) {
		console.warn('[draft] could not clear', e);
	}
}

/** True when the draft has anything worth resuming. */
export function draftHasContent(draft: Draft): boolean {
	const d = draft.data;
	return Boolean(d.file || d.subjects?.some((s) => s.code));
}
