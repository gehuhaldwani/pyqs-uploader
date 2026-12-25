import { claim } from '@pyqs/core/db/submissions';
import { nowSeconds } from '@pyqs/core/db/types';
import { answer, readJson } from '@pyqs/core/http';
import { CLAIM_SECONDS } from '@pyqs/core/limits';
import { z } from 'zod';
import { db } from '#lib/server/index.js';
import type { RequestHandler } from './$types';

const schema = z.object({ ids: z.array(z.string().max(100)).min(1).max(100), takeOver: z.boolean() });

export const POST: RequestHandler = ({ locals, request }) =>
	answer(async () => {
		const { ids, takeOver } = await readJson(request, schema);
		const now = nowSeconds();
		return claim(db(), ids, locals.maintainer.github_id, now + CLAIM_SECONDS, now, takeOver);
	});
