import { createBatch, listHistory } from '@pyqs/core/db/decisions';
import { nowSeconds, RequestError } from '@pyqs/core/db/types';
import { answer, readJson } from '@pyqs/core/http';
import { z } from 'zod';
import { db } from '#lib/server/index.js';
import { startJob } from '#lib/server/workflows.js';
import type { RequestHandler } from './$types';

const schema = z.object({ skipCi: z.boolean(), decisions: z.array(z.string().max(100)).max(5000) });

export const GET: RequestHandler = ({ url }) => answer(() => listHistory(db(), url.searchParams.get('before')));

/** Queues the decisions the maintainer was shown and starts the publish job. If the job can't start, the batch waits for another try. */
export const POST: RequestHandler = ({ locals, request }) =>
	answer(async () => {
		const { skipCi, decisions } = await readJson(request, schema, 512 * 1024);
		const batch = await createBatch(db(), locals.maintainer.github_id, decisions, nowSeconds(), skipCi);
		try {
			await startJob('publish');
			return { ...batch, problem: null };
		} catch (error) {
			if (!(error instanceof RequestError)) console.error(error);
			return { ...batch, problem: error instanceof RequestError ? error.message : "The publish job didn't start." };
		}
	});
