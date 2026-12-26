import type { View } from './filters.js';

const KEY = 'pyqs-view';

function saved(): Partial<View> {
	try {
		return JSON.parse(sessionStorage.getItem(KEY) ?? '{}');
	} catch {
		return {};
	}
}

/** The pile and search in use, kept while moving between papers and after a reload. */
export const view = $state<View>({ pile: 'all', search: '', ...saved() });

/** Call once, from the layout. */
export function keepView(): void {
	$effect(() => {
		const text = JSON.stringify(view);
		try {
			sessionStorage.setItem(KEY, text);
		} catch {
			// Storage can be turned off. The view then lasts until the next reload.
		}
	});
}
