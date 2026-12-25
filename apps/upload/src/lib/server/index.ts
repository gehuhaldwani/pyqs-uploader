import { env } from 'cloudflare:workers';
import type { Database } from '@pyqs/core/db/types';
import { createFileStore, type FileStore } from '@pyqs/core/storage';
import { dev } from '$app/env';
import {
	NETWORK_SECRET,
	STORAGE_ACCESS_KEY_ID,
	STORAGE_SECRET_ACCESS_KEY,
	STORAGE_URL,
	TURNSTILE_SECRET,
	TURNSTILE_SITE_KEY
} from '$app/env/private';

export interface Services {
	db: Database;
	store: FileStore;
	networkSecret: string;
	/** Missing only in local development, where the human check is skipped. */
	turnstileSecret: string | undefined;
}

export const db = (): Database => env.DB;

/** Everything an upload needs, or null when the server isn't set up for uploads. */
export function getServices(): Services | null {
	if (!STORAGE_URL || !STORAGE_ACCESS_KEY_ID || !STORAGE_SECRET_ACCESS_KEY || !NETWORK_SECRET) return null;
	if (!dev && (!TURNSTILE_SECRET || !TURNSTILE_SITE_KEY)) return null;
	return {
		db: db(),
		store: createFileStore({ url: STORAGE_URL, accessKeyId: STORAGE_ACCESS_KEY_ID, secretAccessKey: STORAGE_SECRET_ACCESS_KEY }),
		networkSecret: NETWORK_SECRET,
		turnstileSecret: TURNSTILE_SECRET
	};
}

export const turnstileSiteKey = TURNSTILE_SITE_KEY ?? null;
