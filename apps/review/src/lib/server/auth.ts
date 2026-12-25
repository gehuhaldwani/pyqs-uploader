import { createSession } from '@pyqs/core/db/maintainers';
import { nowSeconds } from '@pyqs/core/db/types';
import { SESSION_SECONDS } from '@pyqs/core/limits';
import type { Cookies } from '@sveltejs/kit';
import { db } from './index.js';

// The __Host- prefix makes browsers refuse the cookie unless it is Secure and set by this exact host.
export const SESSION_COOKIE = '__Host-session';
export const LOGIN_COOKIE = '__Host-login';

export const cookieOptions = { path: '/', httpOnly: true, secure: true, sameSite: 'lax' } as const;

/** Starts a session for a listed maintainer. Returns false for anyone else. */
export async function signIn(cookies: Cookies, user: { id: number; login: string }): Promise<boolean> {
	const token = await createSession(db(), user, nowSeconds());
	if (!token) return false;
	cookies.set(SESSION_COOKIE, token, { ...cookieOptions, maxAge: SESSION_SECONDS });
	return true;
}
