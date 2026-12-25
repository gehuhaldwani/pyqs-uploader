import { answer } from '@pyqs/core/http';
import { store } from '#lib/server/index.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ params }) => answer(async () => ({ url: await store().signDownload(params.key, 600) }));
