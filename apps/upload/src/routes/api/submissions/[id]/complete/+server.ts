import { completeUpload } from '@pyqs/core/db/submissions';
import { nowSeconds, RequestError } from '@pyqs/core/db/types';
import { answer, readJson } from '@pyqs/core/http';
import { z } from 'zod';
import { getServices } from '#lib/server/index.js';
import type { RequestHandler } from './$types';

/** Step 3 of an upload: checks the PDF that arrived in the bucket and puts the paper in the queue. */
export const POST: RequestHandler = ({ params, request }) =>
	answer(async () => {
		const services = getServices();
		if (!services) throw new RequestError(503, 'Uploads are switched off right now.');
		const { ticket } = await readJson(request, z.object({ ticket: z.string().max(200) }));
		await completeUpload(services.db, services.store, params.id, ticket, nowSeconds());
	});
