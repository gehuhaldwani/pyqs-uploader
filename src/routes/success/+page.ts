import { isSafeFolder } from '#lib/pyq/path.js';
import { isValidPyqName } from '#lib/pyq/scheme.js';
import type { PageLoad } from './$types';

/** Everything comes from the query string, so only trust values that look exactly right. */
export const load: PageLoad = ({ url }) => {
	const pr = url.searchParams.get('pr') ?? '';
	const folder = url.searchParams.get('folder') ?? '';
	const file = url.searchParams.get('file') ?? '';

	return {
		prUrl: /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+$/.test(pr) ? pr : null,
		prNumber: /\/pull\/(\d+)$/.exec(pr)?.[1] ?? null,
		folder: isSafeFolder(folder) ? folder : null,
		file: isValidPyqName(file.replace(/\.pdf$/, '')) ? file : null
	};
};
