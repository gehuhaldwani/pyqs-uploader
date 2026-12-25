import { getOverview } from '@pyqs/core/db/jobs';
import { listMaintainers } from '@pyqs/core/db/maintainers';
import { nowSeconds } from '@pyqs/core/db/types';
import { answer } from '@pyqs/core/http';
import { db } from '#lib/server/index.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ locals }) =>
	answer(async () => {
		const [overview, maintainers] = await Promise.all([getOverview(db()), listMaintainers(db())]);
		return { ...overview, maintainers, me: locals.maintainer, now: nowSeconds() };
	});
