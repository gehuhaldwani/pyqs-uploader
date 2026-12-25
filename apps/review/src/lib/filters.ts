import type { ExamGroup } from '@pyqs/core/matching/group';

/** The queue sorted by the kind of decision each exam needs. Every exam is in exactly one pile. */
export const PILES = {
	students: { label: 'From students', about: 'Papers sent in through the upload form or a pull request.', colour: 'bg-sticky-yellow' },
	new: { label: 'New from the library', about: "Exams the archive doesn't have yet.", colour: 'bg-sticky-mint' },
	have: { label: 'Already in the archive', about: 'Library copies of exams you have. Compare and keep one.', colour: 'bg-sticky-lavender' },
	details: { label: 'Missing details', about: 'Library papers that need a subject code or exam type first.', colour: 'bg-sticky-orange' }
} as const;
export type Pile = keyof typeof PILES;
export const PILE_NAMES = Object.keys(PILES) as Pile[];

export interface View {
	pile: Pile | 'all';
	search: string;
}

export const isPile = (name: string): name is Pile => Object.hasOwn(PILES, name);

export function pileOf(group: ExamGroup): Pile {
	if (group.candidates.some((c) => c.source !== 'drive')) return 'students';
	if (group.missing.length) return 'details';
	return group.archive.length ? 'have' : 'new';
}

export function viewGroups(groups: ExamGroup[], view: View): ExamGroup[] {
	const words = view.search.toLowerCase().split(/\s+/).filter(Boolean);
	return groups.filter((group) => {
		if (view.pile !== 'all' && pileOf(group) !== view.pile) return false;
		if (!words.length) return true;
		const text = group.candidates
			.map((c) => [c.original_name, c.folder, c.source_path, ...c.details.subjects.map((s) => s.code)].join(' '))
			.join(' ')
			.toLowerCase();
		return words.every((word) => text.includes(word));
	});
}
