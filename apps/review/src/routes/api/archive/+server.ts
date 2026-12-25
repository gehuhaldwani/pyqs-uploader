import { findArchive } from '@pyqs/core/db/archive';
import { RequestError } from '@pyqs/core/db/types';
import { answer } from '@pyqs/core/http';
import { db } from '#lib/server/index.js';
import type { RequestHandler } from './$types';

/** Archive papers with `?code=tcs101`, or in `?folder=bca/sem 1`. */
export const GET: RequestHandler = ({ url }) =>
	answer(async () => {
		const code = url.searchParams.get('code');
		const folder = url.searchParams.get('folder');
		if (code) return findArchive(db(), { code: code.toLowerCase() });
		if (folder) return findArchive(db(), { folder });
		throw new RequestError(400, 'Give a code or a folder.');
	});
