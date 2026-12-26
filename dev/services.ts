import { join } from 'node:path';
import { JOBS, type Job } from '@pyqs/core/db/jobs';
import { appEnv, LOCAL, PAPERS, PORTS, URLS } from './env';
import { runLocalJob } from './jobs';
import { createBucket } from './s3';

const git = async (...args: string[]) => {
	const child = Bun.spawn(['git', '--git-dir', PAPERS, '-c', 'core.quotepath=false', ...args], { stdout: 'pipe', stderr: 'ignore' });
	const body = await new Response(child.stdout).arrayBuffer();
	return (await child.exited) === 0 ? body : null;
};

/** Answers GitHub's file tree call from the local papers repo. */
async function tree(): Promise<Response> {
	const out = await git('ls-tree', '-r', '-t', '-l', '-z', 'main');
	if (!out) return Response.json({ message: 'Not Found' }, { status: 404 });
	const entries = new TextDecoder()
		.decode(out)
		.split('\0')
		.filter(Boolean)
		.map((line) => {
			const [info, path] = line.split('\t');
			const [, type, sha, size] = info.split(/\s+/);
			return { path, type, sha, size: type === 'blob' ? Number(size) : undefined };
		});
	return Response.json({ sha: 'local', truncated: false, tree: entries });
}

/** Stands in for Tigris, raw.githubusercontent.com, GitHub's tree API and GitHub Actions. */
export function startServices() {
	const bucket = createBucket(join(LOCAL, 'inbox'), '/inbox/', {
		id: appEnv.review.STORAGE_ACCESS_KEY_ID,
		secret: appEnv.review.STORAGE_SECRET_ACCESS_KEY
	});

	const route = async (request: Request, url: URL): Promise<Response> => {
		if (url.pathname.startsWith('/inbox/')) return bucket(request, url);
		if (url.pathname.startsWith('/papers/')) {
			const file = await git('cat-file', 'blob', `main:${decodeURIComponent(url.pathname.slice('/papers/'.length))}`);
			return file ? new Response(file, { headers: { 'content-type': 'application/octet-stream' } }) : new Response('404', { status: 404 });
		}
		if (/^\/github\/repos\/[^/]+\/[^/]+\/git\/trees\/main$/.test(url.pathname)) return tree();
		const driveId = /^\/drive\/([\w-]+)$/.exec(url.pathname)?.[1];
		if (driveId && process.env.DRIVE_API_KEY) {
			const file = await fetch(
				`https://www.googleapis.com/drive/v3/files/${driveId}?${url.searchParams.get('fields') === 'md5Checksum' ? 'fields=md5Checksum' : 'alt=media'}&supportsAllDrives=true`,
				{
					headers: { 'x-goog-api-key': process.env.DRIVE_API_KEY }
				}
			);
			return new Response(file.body, { status: file.status });
		}
		const job = /^\/run\/([\w-]+)$/.exec(url.pathname)?.[1] as Job | undefined;
		if (job && JOBS.includes(job) && request.method === 'POST') {
			void runLocalJob(job);
			return new Response(null, { status: 204 });
		}
		return new Response('Not found', { status: 404 });
	};

	return Bun.serve({
		port: PORTS.services,
		hostname: 'localhost',
		maxRequestBodySize: 30 * 1024 * 1024,
		async fetch(request) {
			const url = new URL(request.url);
			const origin = request.headers.get('origin');
			const allowed = origin === URLS.upload || origin === URLS.review;
			// The same rules the real bucket needs, see docs/setup.md.
			const cors: Record<string, string> = allowed
				? {
						'access-control-allow-origin': origin,
						'access-control-allow-methods': 'GET, PUT',
						'access-control-allow-headers': 'content-type, if-none-match, range',
						'access-control-expose-headers': 'content-length, content-range, accept-ranges'
					}
				: {};
			if (request.method === 'OPTIONS') return new Response(null, { status: allowed ? 204 : 403, headers: cors });
			const response = await route(request, url);
			for (const [name, value] of Object.entries(cors)) response.headers.set(name, value);
			return response;
		}
	});
}
