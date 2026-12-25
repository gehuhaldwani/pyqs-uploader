import { cleanup } from '@pyqs/core/db/jobs';
import { nowSeconds } from '@pyqs/core/db/types';
import { answer } from '@pyqs/core/http';
import { db, store } from '#lib/server/index.js';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = () => answer(() => cleanup(db(), store(), nowSeconds()));
