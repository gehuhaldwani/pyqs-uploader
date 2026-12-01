import { generateKeyPairSync } from 'node:crypto';
import { describe, expect, test } from 'vitest';
import { createAppJwt, importRsaPrivateKey, normalizePem } from './jwt';

const { privateKey: pkcs1, publicKey } = generateKeyPairSync('rsa', {
	modulusLength: 2048,
	publicKeyEncoding: { type: 'spki', format: 'pem' },
	privateKeyEncoding: { type: 'pkcs1', format: 'pem' }
});
const { privateKey: pkcs8 } = generateKeyPairSync('rsa', {
	modulusLength: 2048,
	publicKeyEncoding: { type: 'spki', format: 'pem' },
	privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
});

function decode(part: string) {
	return JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/')));
}

async function verify(jwt: string, spkiPem: string) {
	const der = Uint8Array.from(
		atob(spkiPem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')),
		(c) => c.charCodeAt(0)
	);
	const key = await crypto.subtle.importKey(
		'spki',
		der,
		{ name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
		false,
		['verify']
	);
	const [h, p, s] = jwt.split('.');
	const sig = Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
	return crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, sig, new TextEncoder().encode(`${h}.${p}`));
}

describe('GitHub App JWT', () => {
	test('signs with a PKCS#1 key (as GitHub downloads it) and verifies', async () => {
		expect(pkcs1).toContain('BEGIN RSA PRIVATE KEY');
		const jwt = await createAppJwt('12345', await importRsaPrivateKey(pkcs1), 1_700_000_000_000);
		const [header, payload] = jwt.split('.').map((p, i) => (i < 2 ? decode(p) : p));
		expect(header).toEqual({ alg: 'RS256', typ: 'JWT' });
		expect(payload).toEqual({ iat: 1_700_000_000 - 60, exp: 1_700_000_000 - 60 + 540, iss: '12345' });
		expect(await verify(jwt, publicKey)).toBe(true);
	});

	test('accepts PKCS#8 keys', async () => {
		await expect(importRsaPrivateKey(pkcs8)).resolves.toBeDefined();
	});

	test('accepts keys with escaped newlines and quotes from env files', async () => {
		const oneLine = `"${pkcs1.trim().replace(/\n/g, '\\n')}"`;
		expect(normalizePem(oneLine)).toBe(pkcs1.trim());
		await expect(importRsaPrivateKey(oneLine)).resolves.toBeDefined();
	});
});
