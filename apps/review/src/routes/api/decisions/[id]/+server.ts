import { undo } from '@pyqs/core/db/decisions';
import { nowSeconds } from '@pyqs/core/db/types';
import { answer } from '@pyqs/core/http';
import { db } from '#lib/server/index.js';
import type { RequestHandler } from './$types';

export const DELETE: RequestHandler = ({ params }) => answer(() => undo(db(), params.id, nowSeconds()));
