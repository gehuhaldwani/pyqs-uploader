import type { PaperDetails } from '@pyqs/core/naming/details';
import type { PageEdit } from '@pyqs/core/pages';

/** What a maintainer chose and corrected in the form, but hasn't saved or decided on. */
export interface UnsavedForm {
	candidateId: string;
	archivePath: string | null;
	/** Null when only the pages were changed, so details that someone else saves later still show up. */
	details: PaperDetails | null;
	folder: string | null;
}
export type PageEdits = Record<string, PageEdit[] | null>;
interface Kept {
	/** Each visit has its own key. A form is found by its copy, because exams gain and lose copies. */
	forms: Record<string, UnsavedForm>;
	pages: PageEdits;
}

/** The key for a paper opened with Edit, which only shows corrections made since then. */
export const editKey = (paper: string) => `edit:${paper}`;

const KEY = 'pyqs-corrections';
const LIMIT = 50;

type Store = Pick<Storage, 'getItem' | 'setItem'>;

const without = <T>(items: Record<string, T>, ids: string[]) => Object.fromEntries(Object.entries(items).filter(([id]) => !ids.includes(id)));
const newest = <T>(items: Record<string, T>) => Object.fromEntries(Object.entries(items).slice(-LIMIT));

/** Keeps corrections in this tab, so going to another paper and back doesn't lose them. */
export function createUnsaved(store: () => Store) {
	/** Used when the browser refuses to store anything. */
	let memory: Kept | null = null;

	function read(): Kept {
		if (memory) return memory;
		try {
			return { forms: {}, pages: {}, ...JSON.parse(store().getItem(KEY) ?? '{}') };
		} catch {
			return { forms: {}, pages: {} };
		}
	}

	function write(kept: Kept): void {
		const next: Kept = { forms: newest(kept.forms), pages: newest(kept.pages) };
		try {
			store().setItem(KEY, JSON.stringify(next));
			memory = null;
		} catch {
			memory = next;
		}
	}

	return {
		/** The form under `key`, or else the newest one about any of `copies`, and the page changes to those copies. */
		get(copies: string[], key?: string): { key: string | null; form: UnsavedForm | null; pages: PageEdits } {
			const { forms, pages } = read();
			const found = Object.entries(forms).findLast(([k, form]) => copies.includes(form.candidateId) && (key === undefined || k === key));
			return {
				key: found?.[0] ?? null,
				form: found?.[1] ?? null,
				pages: Object.fromEntries(Object.entries(pages).filter(([id]) => copies.includes(id)))
			};
		},
		/** Replaces the form under this key, and the page changes to `copies`. Other forms stay. */
		set(key: string, form: UnsavedForm | null, pages: PageEdits, copies: string[]): void {
			const old = read();
			write({ forms: { ...without(old.forms, [key]), ...(form && { [key]: form }) }, pages: { ...without(old.pages, copies), ...pages } });
		},
		/** Drops everything about papers that were decided or opened again. */
		forget(papers: string[]): void {
			const { forms, pages } = read();
			const about = Object.entries(forms).filter(([key, form]) => papers.includes(form.candidateId) || papers.some((id) => key === editKey(id)));
			write({
				forms: without(
					forms,
					about.map(([key]) => key)
				),
				pages: without(pages, papers)
			});
		}
	};
}

export const unsaved = createUnsaved(() => sessionStorage);
