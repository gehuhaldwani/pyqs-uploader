import { completeImport, signImport } from '@pyqs/core/db/submissions';
import { nowSeconds } from '@pyqs/core/db/types';
import { answer } from '@pyqs/core/http';
import { db, store } from '#lib/server/index.js';
import type { RequestHandler } from './$types';

/** A link the import job can send the PDF to. */
export const POST: RequestHandler = ({ params }) => answer(() => signImport(db(), store(), params.id));

/** Checks the PDF that arrived. */
export const PUT: RequestHandler = ({ params }) => answer(() => completeImport(db(), store(), params.id, nowSeconds()));
