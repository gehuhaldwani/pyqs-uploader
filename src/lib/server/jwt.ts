/**
 * RS256 JWTs for GitHub App authentication, using only Web Crypto (works in Workers, Node and Bun).
 * Accepts the private key as GitHub hands it out (PKCS#1, "BEGIN RSA PRIVATE KEY") or as PKCS#8.
 */

const encoder = new TextEncoder();

function base64url(bytes: Uint8Array | string): string {
	const data = typeof bytes === 'string' ? encoder.encode(bytes) : bytes;
	let binary = '';
	for (const b of data) binary += String.fromCharCode(b);
	return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function pemBody(pem: string): Uint8Array<ArrayBuffer> {
	const b64 = pem
		.replace(/-----(BEGIN|END)[^-]+-----/g, '')
		.replace(/\s+/g, '');
	return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

/** DER length prefix. */
function derLength(length: number): number[] {
	if (length < 0x80) return [length];
	const bytes: number[] = [];
	for (let n = length; n > 0; n >>= 8) bytes.unshift(n & 0xff);
	return [0x80 | bytes.length, ...bytes];
}

function derWrap(tag: number, content: Uint8Array): Uint8Array<ArrayBuffer> {
	const len = derLength(content.length);
	const out = new Uint8Array(1 + len.length + content.length);
	out[0] = tag;
	out.set(len, 1);
	out.set(content, 1 + len.length);
	return out;
}

/** Wraps a PKCS#1 RSAPrivateKey in a PKCS#8 PrivateKeyInfo, which is what Web Crypto imports. */
function pkcs1ToPkcs8(pkcs1: Uint8Array): Uint8Array<ArrayBuffer> {
	const version = Uint8Array.of(0x02, 0x01, 0x00);
	// SEQUENCE { OID 1.2.840.113549.1.1.1 (rsaEncryption), NULL }
	const algorithm = Uint8Array.of(
		0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00
	);
	const key = derWrap(0x04, pkcs1);
	const body = new Uint8Array(version.length + algorithm.length + key.length);
	body.set(version, 0);
	body.set(algorithm, version.length);
	body.set(key, version.length + algorithm.length);
	return derWrap(0x30, body);
}

/** Env vars often carry PEMs with literal `\n`; undo that. */
export function normalizePem(pem: string): string {
	return pem.trim().replace(/^"|"$/g, '').replace(/\\n/g, '\n');
}

export async function importRsaPrivateKey(pem: string): Promise<CryptoKey> {
	const normalized = normalizePem(pem);
	const der = pemBody(normalized);
	const pkcs8 = normalized.includes('BEGIN RSA PRIVATE KEY') ? pkcs1ToPkcs8(der) : der;
	return crypto.subtle.importKey(
		'pkcs8',
		pkcs8,
		{ name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
		false,
		['sign']
	);
}

/** A GitHub App JWT: valid for 9 minutes, backdated 60s for clock drift (as GitHub recommends). */
export async function createAppJwt(appId: string, key: CryptoKey, now = Date.now()): Promise<string> {
	const iat = Math.floor(now / 1000) - 60;
	const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
	const payload = base64url(JSON.stringify({ iat, exp: iat + 9 * 60, iss: appId }));
	const input = `${header}.${payload}`;
	const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, encoder.encode(input));
	return `${input}.${base64url(new Uint8Array(signature))}`;
}
