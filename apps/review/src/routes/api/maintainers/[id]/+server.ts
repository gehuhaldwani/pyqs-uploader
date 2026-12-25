import { removeMaintainer } from '@pyqs/core/db/maintainers';
import { answer } from '@pyqs/core/http';
import { db } from '#lib/server/index.js';
import type { RequestHandler } from './$types';

export const DELETE: RequestHandler = ({ locals, params }) => answer(() => removeMaintainer(db(), Number(params.id), locals.maintainer.github_id));
