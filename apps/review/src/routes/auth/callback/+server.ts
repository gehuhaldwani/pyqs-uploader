import { redirect } from '@sveltejs/kit';
import { cookieOptions, LOGIN_COOKIE, signIn } from '#lib/server/auth.js';
import { GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET } from '$app/env/private';
import type { RequestHandler } from './$types';

async function getUser(code: string, verifier: string, redirectUri: string): Promise<{ id: number; login: string } | null> {
	const exchange = await fetch('https://github.com/login/oauth/access_token', {
		method: 'POST',
		headers: { accept: 'application/json', 'content-type': 'application/json' },
		body: JSON.stringify({
			client_id: GITHUB_CLIENT_ID,
			client_secret: GITHUB_CLIENT_SECRET,
			code,
			code_verifier: verifier,
			redirect_uri: redirectUri
		})
	});
	const { access_token } = (await exchange.json().catch(() => ({}))) as { access_token?: string };
	if (!access_token) return null;
	// The token is only used for this one request.
	const response = await fetch('https://api.github.com/user', {
		headers: { accept: 'application/vnd.github+json', authorization: `Bearer ${access_token}`, 'user-agent': 'pyqs-review' }
	});
	return response.ok ? ((await response.json()) as { id: number; login: string }) : null;
}

export const GET: RequestHandler = async ({ cookies, url }) => {
	const [state, verifier] = (cookies.get(LOGIN_COOKIE) ?? '').split('.');
	cookies.delete(LOGIN_COOKIE, cookieOptions);
	const code = url.searchParams.get('code');
	if (!code || !state || !verifier || url.searchParams.get('state') !== state) redirect(303, '/login?error=failed');
	const user = await getUser(code, verifier, `${url.origin}/auth/callback`);
	if (!user) redirect(303, '/login?error=failed');
	redirect(303, (await signIn(cookies, user)) ? '/' : '/login?error=not-listed');
};
