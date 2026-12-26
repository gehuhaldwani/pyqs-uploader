import { listArchive, removeArchiveFiles, saveArchiveFiles, saveTree } from '@pyqs/core/db/archive';
import { nowSeconds } from '@pyqs/core/db/types';
import { answer, readJobJson } from '@pyqs/core/http';
import { z } from 'zod';
import { db } from '#lib/server/index.js';
import type { RequestHandler } from './$types';

const changes = z.object({
	remove: z.array(z.string()).max(500),
	save: z.array(z.object({ path: z.string(), blob_sha: z.string(), size: z.number(), keys: z.array(z.string()) })).max(500)
});
const tree = z.object({ sha: z.string(), folders: z.array(z.string()), files: z.record(z.string(), z.array(z.string())) });

export const GET: RequestHandler = () => answer(() => listArchive(db()));

export const POST: RequestHandler = ({ request }) =>
	answer(async () => {
		const { remove, save } = await readJobJson(request, changes);
		if (remove.length) await removeArchiveFiles(db(), remove);
		if (save.length) await saveArchiveFiles(db(), save);
	});

export const PUT: RequestHandler = ({ request }) => answer(async () => saveTree(db(), await readJobJson(request, tree), nowSeconds()));
