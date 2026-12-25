import type { View } from './filters.js';

/** The pile and search in use, kept while moving between papers. */
export const view = $state<View>({ pile: 'all', search: '' });
