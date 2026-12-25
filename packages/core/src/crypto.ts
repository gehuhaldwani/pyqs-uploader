const hex = (buffer: ArrayBuffer) => [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('');
const encoder = new TextEncoder();

export async function sha256(text: string): Promise<string> {
	return hex(await crypto.subtle.digest('SHA-256', encoder.encode(text)));
}

export async function hmac(secret: string, text: string): Promise<string> {
	const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
	return hex(await crypto.subtle.sign('HMAC', key, encoder.encode(text)));
}

/** 256 random bits, safe in URLs and cookies. */
export function randomToken(): string {
	return hex(crypto.getRandomValues(new Uint8Array(32)).buffer);
}

/** Compares hashes, so the time taken says nothing about the secret. */
export async function secretsMatch(given: string, expected: string): Promise<boolean> {
	return (await sha256(given)) === (await sha256(expected));
}
