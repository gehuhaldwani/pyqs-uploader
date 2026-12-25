import { error } from '@sveltejs/kit';
import { isPile } from '#lib/filters.js';
import type { PageLoad } from './$types';

export const load: PageLoad = ({ params }) => {
	if (!isPile(params.pile)) error(404, 'There is no such list.');
	return { pile: params.pile };
};
