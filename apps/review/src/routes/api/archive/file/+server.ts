import { RequestError } from '@pyqs/core/db/types';
import { answer } from '@pyqs/core/http';
import { encodeRepoPath, isSafeFolder } from '@pyqs/core/naming/path';
import { ARCHIVE_URL } from '$app/env/private';
import type { RequestHandler } from './$types';

/** Where the browser can load a published paper. */
export const GET: RequestHandler = ({ url }) =>
	answer(async () => {
		const path = url.searchParams.get('path') ?? '';
		if (!isSafeFolder(path)) throw new RequestError(400, "That path can't be used.");
		return { url: `${ARCHIVE_URL}/${encodeRepoPath(path)}` };
	});
