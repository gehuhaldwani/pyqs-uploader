import { secretsMatch } from '@pyqs/core/crypto';
import { getSession } from '@pyqs/core/db/maintainers';
import { nowSeconds } from '@pyqs/core/db/types';
import type { Handle } from '@sveltejs/kit/hooks';
import { SESSION_COOKIE } from '#lib/server/auth.js';
import { db } from '#lib/server/index.js';
import { JOB_SECRET } from '$app/env/private';

/** The only routes that work without signing in. Everything else is closed, including routes added later. */
const OPEN_ROUTES = new Set(['/login', '/auth/login', '/auth/callback', '/auth/dev']);

const refuse = (status: 401 | 403, message: string) => Response.json({ message }, { status });

export const handle: Handle = async ({ event, resolve }) => {
	const route = event.route.id;

	if (route?.startsWith('/api/jobs/')) {
		const given = event.request.headers.get('authorization')?.replace(/^Bearer /, '') ?? '';
		if (!JOB_SECRET || !(await secretsMatch(given, JOB_SECRET))) return refuse(401, 'Wrong job secret.');
		return resolve(event);
	}

	const changesData = !['GET', 'HEAD'].includes(event.request.method);
	if (changesData && event.request.headers.get('origin') !== event.url.origin) {
		return refuse(403, 'This request came from another site.');
	}

	if (!route || !OPEN_ROUTES.has(route)) {
		const token = event.cookies.get(SESSION_COOKIE);
		const maintainer = token ? await getSession(db(), token, nowSeconds()) : null;
		if (!maintainer) {
			const isPage = event.request.method === 'GET' && !event.url.pathname.startsWith('/api/');
			return isPage ? new Response(null, { status: 303, headers: { location: '/login' } }) : refuse(401, 'Sign in first.');
		}
		event.locals.maintainer = maintainer;
	}

	const response = await resolve(event);
	response.headers.set('x-frame-options', 'DENY');
	response.headers.set('referrer-policy', 'same-origin');
	return response;
};
