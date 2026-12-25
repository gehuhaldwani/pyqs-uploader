import type { Job } from '@pyqs/core/db/jobs';
import { type Api, createApi } from './api';

/** Runs a job and reports how it went to Settings. Logs are public, so print only ids and counts. */
export async function runJob(job: Job, work: (api: Api) => Promise<string>): Promise<void> {
	const api = createApi();
	try {
		const summary = await work(api);
		console.log(`${job}: ${summary}`);
		await api.recordRun(job, true, summary);
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		console.error(`${job} failed: ${message}`);
		process.exitCode = 1;
		await api.recordRun(job, false, message).catch(() => console.error("Couldn't report the failure either."));
	}
}

export const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
