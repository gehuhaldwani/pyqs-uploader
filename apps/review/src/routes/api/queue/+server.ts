import { getOverview } from '@pyqs/core/db/jobs';
import { listMaintainers } from '@pyqs/core/db/maintainers';
import { listQueue } from '@pyqs/core/db/submissions';
import { nowSeconds } from '@pyqs/core/db/types';
import { answer } from '@pyqs/core/http';
import { db } from '#lib/server/index.js';
import { DRIVE_API_KEY } from '$app/env/private';
import type { RequestHandler } from './$types';

/** One page of papers waiting for review. The browser groups them by exam, which keeps the Worker's CPU time low. */
export const GET: RequestHandler = ({ locals, url }) =>
	answer(async () => {
		const after = url.searchParams.get('after');
		if (after) return listQueue(db(), after);
		const [queue, maintainers, overview] = await Promise.all([listQueue(db()), listMaintainers(db()), getOverview(db())]);
		return { ...queue, maintainers, runs: overview.runs, me: locals.maintainer, canReadDrive: Boolean(DRIVE_API_KEY), now: nowSeconds() };
	});
