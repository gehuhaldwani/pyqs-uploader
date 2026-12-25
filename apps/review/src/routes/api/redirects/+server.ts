import { listRedirects } from '@pyqs/core/db/decisions';
import { answer } from '@pyqs/core/http';
import { db } from '#lib/server/index.js';
import type { RequestHandler } from './$types';

/** Old and new paths of renamed papers, for adding redirects to the site later. */
export const GET: RequestHandler = () => answer(() => listRedirects(db()));
