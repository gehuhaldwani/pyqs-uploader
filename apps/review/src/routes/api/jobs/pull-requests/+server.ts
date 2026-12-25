import { listClosablePullRequests, markPullRequestClosed } from '@pyqs/core/db/jobs';
import { nowSeconds } from '@pyqs/core/db/types';
import { answer, readJson } from '@pyqs/core/http';
import { z } from 'zod';
import { db } from '#lib/server/index.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = () => answer(() => listClosablePullRequests(db()));

export const POST: RequestHandler = ({ request }) =>
	answer(async () => markPullRequestClosed(db(), (await readJson(request, z.object({ id: z.string() }))).id, nowSeconds()));
