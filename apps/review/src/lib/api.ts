export class ApiError extends Error {
	constructor(
		readonly status: number,
		message: string
	) {
		super(message);
	}
}

/** Calls this app's API. Problems become an `ApiError` whose message can be shown as it is. */
export async function api<T = unknown>(path: string, method: 'GET' | 'POST' | 'PATCH' | 'DELETE' = 'GET', body?: unknown): Promise<T> {
	let response: Response;
	try {
		response = await fetch(path, {
			method,
			headers: { 'content-type': 'application/json' },
			body: body === undefined ? undefined : JSON.stringify(body)
		});
	} catch {
		throw new ApiError(0, "Can't reach the server. Check your connection.");
	}
	if (response.status === 401) {
		location.assign('/login');
		throw new ApiError(401, 'Your session has ended. Sign in again.');
	}
	const data = (await response.json().catch(() => null)) as (T & { message?: string }) | null;
	if (!response.ok) throw new ApiError(response.status, data?.message ?? 'Something went wrong.');
	return data as T;
}

export const messageOf = (error: unknown) => (error instanceof Error ? error.message : 'Something went wrong.');
