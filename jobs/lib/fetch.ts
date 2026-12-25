export class HttpError extends Error {
	constructor(
		readonly status: number,
		message: string
	) {
		super(message);
	}
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Sends a request, trying again when the network fails or the server is busy. Only for requests that are safe to repeat. */
export async function fetchRetrying(name: string, url: string, init: RequestInit = {}, tries = 4): Promise<Response> {
	for (let attempt = 1; ; attempt++) {
		let problem: HttpError;
		try {
			const response = await fetch(url, { ...init, signal: AbortSignal.timeout(120_000) });
			if (response.ok) return response;
			const text = await response.text();
			let message = '';
			try {
				message = JSON.parse(text).message ?? JSON.parse(text).error?.message ?? '';
			} catch {}
			problem = new HttpError(response.status, `${name} answered ${response.status}${message ? `: ${message}` : ''}`);
			if (response.status < 500 && response.status !== 429) throw problem;
		} catch (error) {
			if (error instanceof HttpError && error.status < 500 && error.status !== 429) throw error;
			problem = error instanceof HttpError ? error : new HttpError(0, `${name} didn't answer.`);
		}
		if (attempt >= tries) throw problem;
		await wait(500 * 2 ** attempt);
	}
}

/** Runs `work` for each item, a few at a time, keeping the order of the results. */
export async function mapLimit<T, R>(items: T[], limit: number, work: (item: T) => Promise<R>): Promise<R[]> {
	const results = new Array<R>(items.length);
	let next = 0;
	const worker = async () => {
		while (next < items.length) {
			const index = next++;
			results[index] = await work(items[index]);
		}
	};
	await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
	return results;
}

export function chunk<T>(items: T[], size: number): T[][] {
	return Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));
}
