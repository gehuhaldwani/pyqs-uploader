import { randomToken } from '@pyqs/core/crypto';
import { redirect } from '@sveltejs/kit';
import { cookieOptions, LOGIN_COOKIE } from '#lib/server/auth.js';
import { GITHUB_CLIENT_ID } from '$app/env/private';
import type { RequestHandler } from './$types';

/** Sends the browser to GitHub, with a state and a PKCE challenge that the callback checks. */
export const GET: RequestHandler = async ({ cookies, url }) => {
	if (!GITHUB_CLIENT_ID) redirect(303, '/login?error=setup');
	const state = randomToken();
	const verifier = randomToken();
	const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
	const challenge = btoa(String.fromCharCode(...digest))
		.replace(/\+/g, '-')
		.replace(/\//g, '_')
		.replace(/=+$/, '');
	cookies.set(LOGIN_COOKIE, `${state}.${verifier}`, { ...cookieOptions, maxAge: 600 });
	const params = new URLSearchParams({
		client_id: GITHUB_CLIENT_ID,
		redirect_uri: `${url.origin}/auth/callback`,
		state,
		code_challenge: challenge,
		code_challenge_method: 'S256'
	});
	redirect(303, `https://github.com/login/oauth/authorize?${params}`, { external: ['https://github.com'] });
};
