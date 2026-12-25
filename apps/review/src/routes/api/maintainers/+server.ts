import { addMaintainer } from '@pyqs/core/db/maintainers';
import { answer, readJson } from '@pyqs/core/http';
import { z } from 'zod';
import { db } from '#lib/server/index.js';
import type { RequestHandler } from './$types';

const schema = z.object({ github_id: z.number().int().positive(), login: z.string().regex(/^[A-Za-z0-9-]{1,39}$/) });

export const POST: RequestHandler = ({ request }) => answer(async () => addMaintainer(db(), await readJson(request, schema)));
