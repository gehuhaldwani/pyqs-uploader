import { getDriveId } from '@pyqs/core/db/submissions';
import { RequestError } from '@pyqs/core/db/types';
import { driveChecksum } from '@pyqs/core/drive';
import { answer } from '@pyqs/core/http';
import { db } from '#lib/server/index.js';
import { DRIVE_API_KEY, DRIVE_URL } from '$app/env/private';
import type { RequestHandler } from './$types';

/** The checksum of a library paper. A decision sends it back, to show which version was looked at. */
export const GET: RequestHandler = ({ params }) =>
	answer(async () => {
		if (!DRIVE_API_KEY) throw new RequestError(503, "Reading from Google Drive isn't set up on this server.");
		return { md5: await driveChecksum({ url: DRIVE_URL, key: DRIVE_API_KEY }, await getDriveId(db(), params.id)) };
	});
