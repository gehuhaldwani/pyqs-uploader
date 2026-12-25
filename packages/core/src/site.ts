/** Links back to the PYQ site (https://github.com/gehuhaldwani/pyqs, gh-pages branch). */

export const SITE_URL = 'https://haldwani.gehu.in/pyqs/';
export const REPO_URL = 'https://github.com/gehuhaldwani/pyqs';

const encodePath = (path: string) => path.split('/').map(encodeURIComponent).join('/');

/** The folder's page on the site, e.g. https://haldwani.gehu.in/pyqs/bca/sem%205/ */
export function siteFolderUrl(folder: string): string {
	return folder ? `${SITE_URL}${encodePath(folder)}/` : SITE_URL;
}

/** This uploader, opened for a folder the same way the site's "Upload" button opens it. */
export function uploaderFolderUrl(folder: string): string {
	return `/?path=${encodeURIComponent(`/pyqs/${folder}/`)}`;
}
