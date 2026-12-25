import { folderFromPathParam } from '@pyqs/core/naming/path';
import { pyqSchema } from '@pyqs/core/naming/schema';
import { superValidate } from 'sveltekit-superforms';
import { zod as zod4 } from 'sveltekit-superforms/adapters/zod4';
import { getServices, turnstileSiteKey } from '#lib/server/index.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url }) => {
	const folder = folderFromPathParam(url.searchParams.get('path'));
	const title = (url.searchParams.get('title') ?? '').slice(0, 200);
	const form = await superValidate({ folder }, zod4(pyqSchema), { errors: false });
	return { form, title, uploadsEnabled: getServices() !== null, turnstileSiteKey };
};
