import { createBatch, listHistory } from '@pyqs/core/db/decisions';
import { nowSeconds, RequestError } from '@pyqs/core/db/types';
import { answer } from '@pyqs/core/http';
import { db } from '#lib/server/index.js';
import { startJob } from '#lib/server/workflows.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = () => answer(() => listHistory(db()));

/** Queues every ready decision and starts the publish job. If the job can't start, the batch waits for another try. */
export const POST: RequestHandler = ({ locals }) =>
	answer(async () => {
		const batch = await createBatch(db(), locals.maintainer.github_id, nowSeconds());
		try {
			await startJob('publish');
			return { ...batch, problem: null };
		} catch (error) {
			if (!(error instanceof RequestError)) console.error(error);
			return { ...batch, problem: error instanceof RequestError ? error.message : "The publish job didn't start." };
		}
	});
