/**
 * Folder paths are relative to the root of the pyqs repo: `btech/CSE/sem 4/os`.
 * The pyqs site links here with `?path=/pyqs/<folder>/` (its base path is `/pyqs/`).
 */

/** Turns the site's `?path` value into a repo folder, or '' if it isn't one. */
export function folderFromPathParam(param: string | null | undefined): string {
	if (!param) return '';
	let folder = param.trim().replace(/^\/+|\/+$/g, '');
	if (folder === 'pyqs') return '';
	if (folder.startsWith('pyqs/')) folder = folder.slice('pyqs/'.length);
	return isSafeFolder(folder) ? folder : '';
}

/** No empty, `.` or `..` segments, no backslashes or control characters. */
export function isSafeFolder(folder: string): boolean {
	if (!folder || folder.length > 300) return false;
	if (/[\\\u0000-\u001f]/.test(folder)) return false;
	return folder.split('/').every((s) => s !== '' && s !== '.' && s !== '..' && s.trim() === s);
}

/** Encodes each segment for a GitHub contents API URL, keeping the slashes. */
export function encodeRepoPath(path: string): string {
	return path.split('/').map(encodeURIComponent).join('/');
}

/** `btech/CSE/sem 4` → `btech › CSE › sem 4` */
export function folderLabel(folder: string): string {
	return folder.split('/').join(' › ');
}
