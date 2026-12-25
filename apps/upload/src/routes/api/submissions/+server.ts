import { hmac } from '@pyqs/core/crypto';
import { createUpload } from '@pyqs/core/db/submissions';
import { nowSeconds, RequestError } from '@pyqs/core/db/types';
import { answer, readJson } from '@pyqs/core/http';
import { submissionSchema, toPyqName } from '@pyqs/core/naming/schema';
import { checkTurnstile } from '@pyqs/core/turnstile';
import { getServices } from '#lib/server/index.js';
import type { RequestHandler } from './$types';

/** Step 1 of an upload: checks the details and returns a link for the PDF. */
export const POST: RequestHandler = ({ request, getClientAddress }) =>
	answer(async () => {
		const services = getServices();
		if (!services) throw new RequestError(503, 'Uploads are switched off right now.');
		const input = await readJson(request, submissionSchema);
		const ip = getClientAddress();
		if (services.turnstileSecret) await checkTurnstile(services.turnstileSecret, input.turnstile, ip);

		const { name, course, batch } = input.contributor;
		return createUpload(
			services.db,
			services.store,
			{
				folder: input.folder,
				details: toPyqName(input),
				originalName: input.originalName,
				size: input.size,
				contributor: name || course || batch ? input.contributor : null,
				networkHash: await hmac(services.networkSecret, ip)
			},
			nowSeconds()
		);
	});
