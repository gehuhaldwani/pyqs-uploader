import { RequestError } from './db/types';

export async function checkTurnstile(secret: string, token: string, ip: string): Promise<void> {
	const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ secret, response: token, remoteip: ip })
	});
	const result = (await response.json().catch(() => null)) as { success?: boolean } | null;
	if (!result?.success) throw new RequestError(403, "We couldn't check that you're human. Try again.");
}
