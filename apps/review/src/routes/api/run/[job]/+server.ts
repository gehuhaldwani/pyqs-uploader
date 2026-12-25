import { JOBS, type Job } from '@pyqs/core/db/jobs';
import { RequestError } from '@pyqs/core/db/types';
import { answer } from '@pyqs/core/http';
import { startJob } from '#lib/server/workflows.js';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = ({ params }) =>
	answer(async () => {
		if (!JOBS.includes(params.job as Job)) throw new RequestError(404, 'There is no such job.');
		await startJob(params.job as Job);
	});
