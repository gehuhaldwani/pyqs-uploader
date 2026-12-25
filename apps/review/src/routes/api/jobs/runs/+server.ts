import { JOBS, recordRun } from '@pyqs/core/db/jobs';
import { nowSeconds } from '@pyqs/core/db/types';
import { answer, readJson } from '@pyqs/core/http';
import { z } from 'zod';
import { db } from '#lib/server/index.js';
import type { RequestHandler } from './$types';

const schema = z.object({ job: z.enum(JOBS), ok: z.boolean(), summary: z.string() });

export const POST: RequestHandler = ({ request }) =>
	answer(async () => {
		const { job, ok, summary } = await readJson(request, schema);
		await recordRun(db(), job, ok, summary, nowSeconds());
	});
