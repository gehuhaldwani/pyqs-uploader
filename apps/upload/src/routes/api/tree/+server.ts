import { getTreeJson } from '@pyqs/core/db/archive';
import { RequestError } from '@pyqs/core/db/types';
import { answer } from '@pyqs/core/http';
import { db } from '#lib/server/index.js';
import type { RequestHandler } from './$types';

/** The archive's folders and file names, stored ready to send. */
export const GET: RequestHandler = () =>
	answer(async () => {
		const tree = await getTreeJson(db());
		if (!tree) throw new RequestError(503, "The folder list isn't ready yet. Try again in a minute.");
		return new Response(tree, {
			headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=300, s-maxage=600' }
		});
	});
