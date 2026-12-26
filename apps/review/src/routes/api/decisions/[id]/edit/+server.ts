import { reopen } from '@pyqs/core/db/decisions';
import { nowSeconds } from '@pyqs/core/db/types';
import { answer } from '@pyqs/core/http';
import { db } from '#lib/server/index.js';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = ({ params }) => answer(() => reopen(db(), params.id, nowSeconds()));
