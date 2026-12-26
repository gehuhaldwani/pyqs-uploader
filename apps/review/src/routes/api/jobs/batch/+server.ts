import { finishBatch, startBatch } from '@pyqs/core/db/decisions';
import { nowSeconds } from '@pyqs/core/db/types';
import { answer, readJobJson } from '@pyqs/core/http';
import { z } from 'zod';
import { db } from '#lib/server/index.js';
import type { RequestHandler } from './$types';

const schema = z.object({
	id: z.string(),
	commit: z.string().nullable(),
	results: z.array(z.object({ id: z.string(), error: z.string().max(500).nullable() }))
});

/** Hands the waiting batch to the publish job. */
export const POST: RequestHandler = () => answer(async () => ({ batch: await startBatch(db()) }));

/** Takes the publish job's results. */
export const PUT: RequestHandler = ({ request }) =>
	answer(async () => {
		const { id, ...result } = await readJobJson(request, schema);
		await finishBatch(db(), id, result, nowSeconds());
	});
