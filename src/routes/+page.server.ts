import { redirect } from '@sveltejs/kit';
import { fail, message, setError, superValidate } from 'sveltekit-superforms';
import { zod as zod4 } from 'sveltekit-superforms/adapters/zod4';
import { folderFromPathParam } from '#lib/pyq/path.js';
import { pyqFilename, pyqSchema } from '#lib/pyq/schema.js';
import { getGitHub, NotConfiguredError, repoTree, uploadsConfigured } from '#lib/server/index.js';
import { GitHubError } from '#lib/server/github.js';
import { buildPullRequest } from '#lib/server/pull-request.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url }) => {
	const folder = folderFromPathParam(url.searchParams.get('path'));
	const title = (url.searchParams.get('title') ?? '').slice(0, 200);
	const form = await superValidate({ folder }, zod4(pyqSchema), { errors: false });
	return { form, title, uploadsEnabled: uploadsConfigured() };
};

function isPdf(bytes: Uint8Array): boolean {
	// "%PDF-"
	return (
		bytes.length > 5 &&
		bytes[0] === 0x25 &&
		bytes[1] === 0x50 &&
		bytes[2] === 0x44 &&
		bytes[3] === 0x46 &&
		bytes[4] === 0x2d
	);
}

export const actions: Actions = {
	default: async ({ request }) => {
		const form = await superValidate(request, zod4(pyqSchema));
		if (!form.valid) return fail(400, { form });

		const { file, folder } = form.data;
		const bytes = new Uint8Array(await file.arrayBuffer());
		if (!isPdf(bytes)) return setError(form, 'file', "This file isn't a valid PDF.");

		let prUrl: string;
		let filename: string;
		try {
			const tree = await repoTree.get();
			if (!tree.folders.has(folder)) {
				return setError(form, 'folder', "This folder doesn't exist in the PYQ repo. Pick another one.");
			}

			filename = pyqFilename(form.data);
			const existingSha = tree.files.get(folder)?.get(filename);
			if (existingSha && !form.data.allowDuplicate) {
				return setError(
					form,
					'allowDuplicate',
					'A paper with this name is already in this folder. Tick the box to upload it anyway.'
				);
			}

			const pr = buildPullRequest(form.data, filename, file.name);
			const result = await getGitHub().createUploadPR({
				folder,
				filename,
				content: bytes,
				existingSha: form.data.allowDuplicate ? existingSha : undefined,
				...pr
			});
			prUrl = result.url;
		} catch (e) {
			if (e instanceof NotConfiguredError) {
				return message(form, { type: 'error', text: 'Uploads are switched off on this server right now.' }, { status: 503 });
			}
			if (e instanceof GitHubError) {
				console.error('[upload]', e);
				return message(
					form,
					{
						type: 'error',
						text: `GitHub didn't accept the upload (${e.step}). Your details are saved, so try again in a minute.`
					},
					{ status: 502 }
				);
			}
			// Anything else: log it, but keep the user on the review step with their draft intact.
			console.error('[upload] unexpected', e);
			return message(
				form,
				{ type: 'error', text: 'Something went wrong on our side. Your details are saved, so try again in a minute.' },
				{ status: 500 }
			);
		}

		const params = new URLSearchParams({ pr: prUrl, folder, file: filename });
		redirect(303, `/success?${params}`);
	}
};
