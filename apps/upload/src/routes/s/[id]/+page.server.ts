import { getPublicStatus } from '@pyqs/core/db/submissions';
import { REJECT_REASONS, type RejectReason } from '@pyqs/core/db/types';
import { error } from '@sveltejs/kit';
import { db } from '#lib/server/index.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, url, setHeaders }) => {
	const status = await getPublicStatus(db(), params.id);
	if (!status) error(404, 'This upload was not found.');
	setHeaders({ 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex' });
	const reason = status.reason && status.reason !== 'other' ? REJECT_REASONS[status.reason as RejectReason] : null;
	return { ...status, reason, isNew: url.searchParams.has('new') };
};
