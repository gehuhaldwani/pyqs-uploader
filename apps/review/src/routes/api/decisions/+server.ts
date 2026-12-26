import { decide, listOpenDecisions } from '@pyqs/core/db/decisions';
import { nowSeconds, REJECT_REASONS, type RejectReason } from '@pyqs/core/db/types';
import { answer, readJson } from '@pyqs/core/http';
import { paperDetailsSchema } from '@pyqs/core/naming/details';
import { pageEditsSchema } from '@pyqs/core/pages';
import { z } from 'zod';
import { db } from '#lib/server/index.js';
import { DRIVE_API_KEY, DRIVE_URL } from '$app/env/private';
import type { RequestHandler } from './$types';

const id = z.string().max(100);
const schema = z.discriminatedUnion('action', [
	z.object({
		action: z.literal('reject'),
		submissionId: id,
		reason: z.enum(Object.keys(REJECT_REASONS) as [RejectReason, ...RejectReason[]])
	}),
	z.object({
		action: z.enum(['add', 'replace', 'use_details']),
		submissionId: id,
		folder: z.string().max(300).nullable(),
		details: paperDetailsSchema,
		archive: z.object({ path: z.string().max(500), sha: z.string().max(100) }).optional(),
		pages: pageEditsSchema.nullish(),
		rejectOthers: z.array(id).max(100).optional(),
		seenMd5: z.string().max(32).optional()
	})
]);

export const GET: RequestHandler = () => answer(() => listOpenDecisions(db()));

export const POST: RequestHandler = ({ locals, request }) =>
	answer(async () =>
		decide(db(), locals.maintainer.github_id, await readJson(request, schema), nowSeconds(), { url: DRIVE_URL, key: DRIVE_API_KEY ?? '' })
	);
