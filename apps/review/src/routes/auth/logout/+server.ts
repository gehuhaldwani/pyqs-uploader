import { deleteSession } from '@pyqs/core/db/maintainers';
import { cookieOptions, SESSION_COOKIE } from '#lib/server/auth.js';
import { db } from '#lib/server/index.js';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ cookies }) => {
	const token = cookies.get(SESSION_COOKIE);
	if (token) await deleteSession(db(), token);
	cookies.delete(SESSION_COOKIE, cookieOptions);
	return Response.json({ ok: true });
};
