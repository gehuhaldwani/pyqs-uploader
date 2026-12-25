import { updateDetails } from '@pyqs/core/db/submissions';
import { nowSeconds } from '@pyqs/core/db/types';
import { answer, readJson } from '@pyqs/core/http';
import { paperDetailsSchema } from '@pyqs/core/naming/details';
import { isSafeFolder } from '@pyqs/core/naming/path';
import { pageEditsSchema } from '@pyqs/core/pages';
import { z } from 'zod';
import { db } from '#lib/server/index.js';
import type { RequestHandler } from './$types';

const schema = z.object({
	folder: z.string().refine(isSafeFolder, "That folder name can't be used.").nullable(),
	details: paperDetailsSchema,
	pages: pageEditsSchema.nullish()
});

export const PATCH: RequestHandler = ({ params, request }) =>
	answer(async () => updateDetails(db(), params.id, await readJson(request, schema), nowSeconds()));
