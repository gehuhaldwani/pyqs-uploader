import { getTreeJson } from '@pyqs/core/db/archive';
import { answer } from '@pyqs/core/http';
import { db } from '#lib/server/index.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = () =>
	answer(async () => {
		const tree = (await getTreeJson(db())) ?? '{"sha":"","folders":[],"files":{}}';
		return new Response(tree, { headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
	});
