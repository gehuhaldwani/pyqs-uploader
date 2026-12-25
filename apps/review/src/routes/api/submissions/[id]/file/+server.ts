import { getFileKey } from '@pyqs/core/db/submissions';
import { answer } from '@pyqs/core/http';
import { db, store } from '#lib/server/index.js';
import type { RequestHandler } from './$types';

/** A link to a waiting PDF that works for 10 minutes. */
export const GET: RequestHandler = ({ params }) => answer(async () => ({ url: await store().signDownload(await getFileKey(db(), params.id), 600) }));
