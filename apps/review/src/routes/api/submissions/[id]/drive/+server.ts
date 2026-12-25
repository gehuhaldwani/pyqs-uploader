import { getDriveId } from '@pyqs/core/db/submissions';
import { RequestError } from '@pyqs/core/db/types';
import { answer } from '@pyqs/core/http';
import { db } from '#lib/server/index.js';
import { DRIVE_API_KEY, DRIVE_URL } from '$app/env/private';
import type { RequestHandler } from './$types';

/** Passes a library paper through from Google Drive, so the viewer and the page tools can open it. */
export const GET: RequestHandler = ({ params }) =>
	answer(async () => {
		if (!DRIVE_API_KEY) throw new RequestError(503, "Reading from Google Drive isn't set up on this server.");
		const id = await getDriveId(db(), params.id);
		const response = await fetch(`${DRIVE_URL}/${encodeURIComponent(id)}?alt=media&supportsAllDrives=true`, {
			headers: { 'x-goog-api-key': DRIVE_API_KEY }
		});
		if (!response.ok) {
			await response.body?.cancel();
			console.error('Google Drive answered', response.status);
			throw new RequestError(response.status === 404 ? 404 : 503, "Google Drive didn't send this file.");
		}
		return new Response(response.body, {
			headers: {
				'content-type': 'application/pdf',
				'content-disposition': 'attachment',
				'x-content-type-options': 'nosniff',
				'cache-control': 'private, max-age=600'
			}
		});
	});
