import { env } from 'cloudflare:workers';
import { type Database, RequestError } from '@pyqs/core/db/types';
import { createFileStore, type FileStore } from '@pyqs/core/storage';
import { STORAGE_ACCESS_KEY_ID, STORAGE_SECRET_ACCESS_KEY, STORAGE_URL } from '$app/env/private';

export const db = (): Database => env.DB;

export function store(): FileStore {
	if (!STORAGE_URL || !STORAGE_ACCESS_KEY_ID || !STORAGE_SECRET_ACCESS_KEY) {
		throw new RequestError(503, "The file store isn't set up on this server.");
	}
	return createFileStore({ url: STORAGE_URL, accessKeyId: STORAGE_ACCESS_KEY_ID, secretAccessKey: STORAGE_SECRET_ACCESS_KEY });
}
