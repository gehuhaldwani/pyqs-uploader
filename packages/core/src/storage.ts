import { AwsClient } from 'aws4fetch';

export interface FileStoreConfig {
	/** The bucket's own address, such as `https://pyqs-inbox.t3.storage.dev`. */
	url: string;
	accessKeyId: string;
	secretAccessKey: string;
}

export interface SignedUpload {
	url: string;
	/** The upload must send exactly these headers. The browser adds Content-Length itself. */
	headers: Record<string, string>;
}

/** Waiting PDFs in a private S3 bucket (Tigris). Files travel straight between the browser and the bucket. */
export function createFileStore(config: FileStoreConfig) {
	const client = new AwsClient({
		accessKeyId: config.accessKeyId,
		secretAccessKey: config.secretAccessKey,
		service: 's3',
		region: 'auto',
		retries: 2
	});
	const base = config.url.replace(/\/+$/, '');
	const address = (key: string) => `${base}/${key.split('/').map(encodeURIComponent).join('/')}`;

	async function sign(method: string, key: string, seconds: number, headers: Record<string, string> = {}) {
		const request = await client.sign(`${address(key)}?X-Amz-Expires=${seconds}`, {
			method,
			headers,
			aws: { signQuery: true, allHeaders: true }
		});
		return request.url;
	}

	return {
		/** A link that accepts one PDF of exactly this size, and never overwrites a file. */
		async signUpload(key: string, size: number, seconds: number): Promise<SignedUpload> {
			const headers = { 'content-type': 'application/pdf', 'if-none-match': '*' };
			return { url: await sign('PUT', key, seconds, { ...headers, 'content-length': String(size) }), headers };
		},

		signDownload: (key: string, seconds: number) => sign('GET', key, seconds),

		/** Size and first bytes of a stored file, or null if it isn't there. */
		async inspect(key: string): Promise<{ size: number; isPdf: boolean } | null> {
			const response = await client.fetch(address(key), { headers: { range: 'bytes=0-1023' } });
			if (response.status === 404) return null;
			if (!response.ok) throw new Error(`File store answered ${response.status} when reading a file.`);
			const size = Number(response.headers.get('content-range')?.split('/')[1] ?? response.headers.get('content-length'));
			// Some scanners write a few bytes before the header, which PDF readers accept.
			return { size, isPdf: (await response.text()).includes('%PDF-') };
		},

		async remove(key: string): Promise<void> {
			const response = await client.fetch(address(key), { method: 'DELETE' });
			if (!response.ok && response.status !== 404) throw new Error(`File store answered ${response.status} when deleting a file.`);
		}
	};
}

export type FileStore = ReturnType<typeof createFileStore>;
