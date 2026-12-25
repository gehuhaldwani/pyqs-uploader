import type { PyqFields, SubmissionInput } from '@pyqs/core/naming/schema';
import type { SignedUpload } from '@pyqs/core/storage';

/** A problem with a message that can be shown as it is. */
export class SendError extends Error {}

const OFFLINE = "The upload didn't go through. Your details are saved, so check your connection and try again.";
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function post<T>(url: string, body: unknown): Promise<{ status: number; data: T & { message?: string } }> {
	let response: Response;
	try {
		response = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
	} catch {
		throw new SendError(OFFLINE);
	}
	const data = (await response.json().catch(() => ({}))) as T & { message?: string };
	return { status: response.status, data };
}

/** Sends the PDF straight to the bucket. XMLHttpRequest, because fetch can't report upload progress. */
function putFile(upload: SignedUpload, file: File, onprogress: (share: number) => void): Promise<number> {
	return new Promise((resolve) => {
		const request = new XMLHttpRequest();
		request.open('PUT', upload.url);
		for (const [name, value] of Object.entries(upload.headers)) request.setRequestHeader(name, value);
		request.upload.onprogress = (event) => event.lengthComputable && onprogress(event.loaded / event.total);
		request.onload = () => resolve(request.status);
		request.onerror = () => resolve(0);
		request.send(file);
	});
}

/** Uploads one paper and returns its id. */
export async function sendPaper(data: PyqFields, turnstile: string, onprogress: (share: number) => void): Promise<string> {
	const { file, confirmed: _, allowDuplicate: __, ...details } = data;
	const body: SubmissionInput = { ...details, originalName: file.name, size: file.size, turnstile };
	const start = await post<{ id: string; ticket: string; upload: SignedUpload }>('/api/submissions', body);
	if (start.status !== 200) throw new SendError(start.data.message ?? OFFLINE);
	const { id, ticket, upload } = start.data;

	for (let attempt = 1; ; attempt++) {
		const status = await putFile(upload, file, onprogress);
		// 412: an earlier attempt did arrive, although its answer got lost.
		if (status === 200 || status === 412) break;
		if (attempt === 3 || (status >= 400 && status < 500)) throw new SendError(OFFLINE);
		await wait(attempt * 1500);
	}

	for (let attempt = 1; ; attempt++) {
		const done = await post(`/api/submissions/${id}/complete`, { ticket });
		if (done.status === 200) return id;
		if (attempt === 3 || (done.status < 500 && done.status !== 409)) throw new SendError(done.data.message ?? OFFLINE);
		await wait(attempt * 1500);
	}
}
