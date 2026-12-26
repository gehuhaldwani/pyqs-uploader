import { ZodError, type z } from 'zod';
import { RequestError } from './db/types';

/** Runs an API handler and turns problems into JSON with a `message` that people can read. */
export async function answer(work: () => Promise<unknown>): Promise<Response> {
	try {
		const result = await work();
		if (result instanceof Response) return result;
		return Response.json(result ?? { ok: true }, { headers: { 'cache-control': 'no-store' } });
	} catch (error) {
		if (error instanceof RequestError) return Response.json({ message: error.message }, { status: error.status });
		if (error instanceof ZodError) {
			return Response.json({ message: error.issues[0]?.message ?? 'Something in this request is wrong.' }, { status: 400 });
		}
		console.error(error);
		return Response.json({ message: 'Something went wrong on our side. Try again in a minute.' }, { status: 500 });
	}
}

export async function readJson<T extends z.ZodType>(request: Request, schema: T, limit = 64 * 1024): Promise<z.infer<T>> {
	const reader = request.body?.getReader();
	const decoder = new TextDecoder();
	let text = '';
	let size = 0;
	try {
		while (reader) {
			const { done, value } = await reader.read();
			if (done) break;
			size += value.byteLength;
			if (size > limit) {
				void reader.cancel().catch(() => {});
				throw new RequestError(413, 'This request is too large.');
			}
			text += decoder.decode(value, { stream: true });
		}
		return schema.parse(JSON.parse(text + decoder.decode()));
	} catch (error) {
		if (error instanceof RequestError || error instanceof ZodError) throw error;
		throw new RequestError(400, 'This request has no readable JSON.');
	} finally {
		reader?.releaseLock();
	}
}

export function readJobJson<T extends z.ZodType>(request: Request, schema: T) {
	return readJson(request, schema, 8 * 1024 * 1024);
}
