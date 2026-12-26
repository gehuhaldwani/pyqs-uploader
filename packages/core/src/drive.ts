import { RequestError } from './db/types';

export interface Drive {
	url: string;
	key: string;
}

/** The checksum of a library file as it is now. */
export async function driveChecksum(drive: Drive, ref: string): Promise<string> {
	try {
		const response = await fetch(`${drive.url}/${encodeURIComponent(ref)}?fields=md5Checksum&supportsAllDrives=true`, {
			headers: { 'x-goog-api-key': drive.key },
			signal: AbortSignal.timeout(10000)
		});
		if (!response.ok) {
			await response.body?.cancel();
			throw new Error();
		}
		const { md5Checksum } = (await response.json()) as { md5Checksum: string };
		if (!/^[a-f0-9]{32}$/i.test(md5Checksum)) throw new Error();
		return md5Checksum.toLowerCase();
	} catch {
		throw new RequestError(503, "Couldn't check the library file. Try again in a minute.");
	}
}
