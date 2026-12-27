import { getArchiveTime } from '@pyqs/core/db/archive';
import { listRenames } from '@pyqs/core/db/decisions';
import { listRuns } from '@pyqs/core/db/jobs';
import { listMaintainers } from '@pyqs/core/db/maintainers';
import { listQueue, listQueueChanges } from '@pyqs/core/db/submissions';
import { nowSeconds } from '@pyqs/core/db/types';
import { answer } from '@pyqs/core/http';
import { db } from '#lib/server/index.js';
import { DRIVE_API_KEY } from '$app/env/private';
import type { RequestHandler } from './$types';

/** Changes from just before the last load are sent again, because a write can finish a moment after its time stamp. */
const OVERLAP_SECONDS = 60;

/**
 * One page of papers waiting for review, or with `since` only what changed after an earlier load.
 * The browser groups them by exam, which keeps the Worker's CPU time low.
 */
export const GET: RequestHandler = ({ locals, url }) =>
	answer(async () => {
		const after = url.searchParams.get('after');
		if (after) return listQueue(db(), after);
		const now = nowSeconds();
		const archiveTime = await getArchiveTime(db());
		const since = Number(url.searchParams.get('since'));
		// A changed archive can give any paper new matches, so that needs a whole load.
		const useChanges = since > 0 && Number(url.searchParams.get('archive')) === archiveTime;
		const changes = useChanges ? await listQueueChanges(db(), since - OVERLAP_SECONDS) : null;
		const [papers, maintainers, runs, renames] = await Promise.all([
			changes ?? listQueue(db()),
			listMaintainers(db()),
			listRuns(db()),
			listRenames(db())
		]);
		return { ...papers, maintainers, runs, renames, me: locals.maintainer, canReadDrive: Boolean(DRIVE_API_KEY), archiveTime, now };
	});
