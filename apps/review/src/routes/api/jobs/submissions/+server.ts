import { importSubmissions } from '@pyqs/core/db/submissions';
import { nowSeconds } from '@pyqs/core/db/types';
import { answer, readJobJson } from '@pyqs/core/http';
import { paperDetailsSchema } from '@pyqs/core/naming/details';
import { z } from 'zod';
import { db } from '#lib/server/index.js';
import type { RequestHandler } from './$types';

const schema = z.object({
	source: z.enum(['drive', 'github_pr']),
	rows: z
		.array(
			z.object({
				source_ref: z.string().min(1).max(200),
				source_path: z.string().max(500).nullable(),
				folder: z.string().max(300).nullable(),
				details: paperDetailsSchema,
				original_name: z.string().max(300),
				size: z.number().int().nullable(),
				contributor: z.object({ name: z.string().max(80), course: z.string().max(40), batch: z.number().nullable() }).nullable(),
				created_at: z.number().int()
			})
		)
		.max(200)
});

export const POST: RequestHandler = ({ request }) =>
	answer(async () => {
		const { source, rows } = await readJobJson(request, schema);
		return importSubmissions(db(), source, rows, nowSeconds());
	});
