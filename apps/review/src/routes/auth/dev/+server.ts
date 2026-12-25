import { error, redirect } from '@sveltejs/kit';
import { signIn } from '#lib/server/auth.js';
import { dev } from '$app/env';
import type { RequestHandler } from './$types';

/** Local development only: signs in as a made-up maintainer. Production builds leave the code out. */
export const GET: RequestHandler = async ({ cookies, url }) => {
	if (dev) {
		const id = url.searchParams.get('as') === '2' ? 2 : 1;
		const signedIn = await signIn(cookies, { id, login: `dev-maintainer-${id}` });
		redirect(303, signedIn ? '/' : '/login?error=not-listed');
	}
	error(404, 'Not found');
};
