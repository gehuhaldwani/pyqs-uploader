import { setting } from './config';
import { fetchRetrying } from './fetch';

const API = 'https://www.googleapis.com/drive/v3/files';
const FOLDER = 'application/vnd.google-apps.folder';

export interface DriveFile {
	id: string;
	name: string;
	mimeType: string;
	size?: string;
	createdTime: string;
}

export type ListFolder = (id: string) => Promise<DriveFile[]>;

const request = (url: string) => fetchRetrying('Google Drive', url, { headers: { 'x-goog-api-key': setting('DRIVE_API_KEY') } });

export const listDriveFolder: ListFolder = async (id) => {
	const files: DriveFile[] = [];
	let pageToken: string | undefined;
	do {
		const query = new URLSearchParams({
			q: `'${id}' in parents and trashed = false`,
			fields: 'nextPageToken, files(id, name, mimeType, size, createdTime)',
			pageSize: '1000',
			supportsAllDrives: 'true',
			includeItemsFromAllDrives: 'true'
		});
		if (pageToken) query.set('pageToken', pageToken);
		const page = (await (await request(`${API}?${query}`)).json()) as { files: DriveFile[]; nextPageToken?: string };
		files.push(...page.files);
		pageToken = page.nextPageToken;
	} while (pageToken);
	return files;
};

export async function downloadDriveFile(id: string): Promise<Uint8Array> {
	const response = await request(`${API}/${encodeURIComponent(id)}?alt=media&supportsAllDrives=true`);
	return new Uint8Array(await response.arrayBuffer());
}

export interface DrivePdf extends DriveFile {
	/** Folder names from the campus down, such as `2026/End Even Sem May-2026`. */
	folder: string;
}

/** Every PDF below a folder. `enter` decides which folders are worth opening. */
export async function walkDrive(list: ListFolder, root: string, enter: (folder: string) => boolean): Promise<DrivePdf[]> {
	const pdfs: DrivePdf[] = [];
	const seen = new Set<string>();
	let level = [{ id: root, folder: '' }];
	while (level.length) {
		const next: typeof level = [];
		// One level at a time, a few folders at once, to stay far below Drive's request limit.
		for (let i = 0; i < level.length; i += 6) {
			await Promise.all(
				level.slice(i, i + 6).map(async ({ id, folder }) => {
					if (seen.has(id)) return;
					seen.add(id);
					for (const file of await list(id)) {
						const path = folder ? `${folder}/${file.name}` : file.name;
						if (file.mimeType === FOLDER) {
							if (enter(path)) next.push({ id: file.id, folder: path });
						} else if (file.mimeType === 'application/pdf') {
							pdfs.push({ ...file, folder });
						}
					}
				})
			);
		}
		level = next;
	}
	return pdfs;
}
