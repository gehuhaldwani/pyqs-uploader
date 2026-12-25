import { createHash, createHmac } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';

const hmac = (key: string | Buffer, text: string) => createHmac('sha256', key).update(text).digest();
const encode = (text: string) => encodeURIComponent(text).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

/** Checks an AWS signature v4, in the query or in the headers. Returns a problem or null. */
export function signatureProblem(request: Request, url: URL, keys: { id: string; secret: string }, now = Date.now()): string | null {
	const query = url.searchParams;
	const inQuery = query.has('X-Amz-Signature');
	const header = request.headers.get('authorization') ?? '';
	const part = (name: string) => new RegExp(`${name}=([^, ]+)`).exec(header)?.[1] ?? '';
	const credential = inQuery ? (query.get('X-Amz-Credential') ?? '') : part('Credential');
	const signedHeaders = inQuery ? (query.get('X-Amz-SignedHeaders') ?? '') : part('SignedHeaders');
	const signature = inQuery ? (query.get('X-Amz-Signature') ?? '') : part('Signature');
	const date = (inQuery ? query.get('X-Amz-Date') : request.headers.get('x-amz-date')) ?? '';
	const [id, day, region, service] = credential.split('/');
	if (!signature || id !== keys.id) return 'AccessDenied';

	const signedAt = Date.parse(date.replace(/^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/, '$1-$2-$3T$4:$5:$6Z'));
	const lifetime = inQuery ? Number(query.get('X-Amz-Expires')) : 900;
	if (!(now < signedAt + lifetime * 1000)) return 'Request has expired';

	const canonicalQuery = [...query]
		.filter(([name]) => name !== 'X-Amz-Signature')
		.map(([name, value]) => `${encode(name)}=${encode(value)}`)
		.sort()
		.join('&');
	const canonicalHeaders = signedHeaders
		.split(';')
		.map((name) => `${name}:${(request.headers.get(name) ?? '').trim().replace(/\s+/g, ' ')}\n`)
		.join('');
	const payload = inQuery ? 'UNSIGNED-PAYLOAD' : (request.headers.get('x-amz-content-sha256') ?? createHash('sha256').digest('hex'));
	const canonical = [request.method, url.pathname, canonicalQuery, canonicalHeaders, signedHeaders, payload].join('\n');
	const scope = `${day}/${region}/${service}/aws4_request`;
	const toSign = ['AWS4-HMAC-SHA256', date, scope, createHash('sha256').update(canonical).digest('hex')].join('\n');
	const key = [day, region, service, 'aws4_request'].reduce<string | Buffer>((k, text) => hmac(k, text), `AWS4${keys.secret}`);
	return hmac(key, toSign).toString('hex') === signature ? null : 'SignatureDoesNotMatch';
}

/** The few S3 calls the apps make, answered from a folder and as strict as Tigris was in the step 0 tests. */
export function createBucket(folder: string, prefix: string, keys: { id: string; secret: string }) {
	return async (request: Request, url: URL): Promise<Response> => {
		const problem = signatureProblem(request, url, keys);
		if (problem) return new Response(`<Error><Message>${problem}</Message></Error>`, { status: 403 });
		const key = decodeURIComponent(url.pathname.slice(prefix.length));
		if (!/^[\w-]+(\/[\w-]+)*$/.test(key)) return new Response('Bad key', { status: 400 });
		const path = join(folder, key);
		const file = Bun.file(path);

		if (request.method === 'PUT') {
			if (request.headers.get('if-none-match') === '*' && existsSync(path)) return new Response('PreconditionFailed', { status: 412 });
			const body = await request.arrayBuffer();
			await mkdir(dirname(path), { recursive: true });
			await Bun.write(path, body);
			return new Response(null, { status: 200 });
		}
		if (request.method === 'DELETE') {
			await rm(path, { force: true });
			return new Response(null, { status: 204 });
		}
		if (!existsSync(path)) return new Response('NoSuchKey', { status: 404 });
		const headers = { 'content-type': 'application/pdf', 'accept-ranges': 'bytes' };
		const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.get('range') ?? '');
		if (!range) return new Response(file, { headers });
		const start = Number(range[1]);
		const end = Math.min(range[2] ? Number(range[2]) : file.size - 1, file.size - 1);
		return new Response(await file.slice(start, end + 1).arrayBuffer(), {
			status: 206,
			headers: { ...headers, 'content-range': `bytes ${start}-${end}/${file.size}` }
		});
	};
}
