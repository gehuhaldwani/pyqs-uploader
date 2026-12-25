import type { PyqFields } from '@pyqs/core/naming/schema';

/** Contributor details, remembered for the next upload on this device. */
type Contributor = PyqFields['contributor'];

const KEY = 'pyqs-uploader:contributor';

export function loadCredits(): Contributor | null {
	try {
		const raw = localStorage.getItem(KEY);
		if (!raw) return null;
		const value = JSON.parse(raw) as Partial<Contributor>;
		return {
			name: typeof value.name === 'string' ? value.name : '',
			course: typeof value.course === 'string' ? value.course : '',
			batch: typeof value.batch === 'number' ? value.batch : null
		};
	} catch {
		return null;
	}
}

export function saveCredits(contributor: Contributor): void {
	try {
		if (contributor.name || contributor.course || contributor.batch) {
			localStorage.setItem(KEY, JSON.stringify(contributor));
		} else {
			localStorage.removeItem(KEY);
		}
	} catch {
		/* storage disabled */
	}
}
