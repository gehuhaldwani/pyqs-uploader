import { retry } from '@pyqs/core/db/decisions';
import { answer } from '@pyqs/core/http';
import { db } from '#lib/server/index.js';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = ({ params }) => answer(() => retry(db(), params.id));
