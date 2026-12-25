import type { PaperDetails } from '../naming/details';
import { splitPath } from '../naming/details';
import { parsePyqName } from '../naming/scheme';
import { examCodes } from './keys';

export interface ArchiveIndex {
	/** Subject code to the archive papers that have it. */
	byCode: Map<string, { folder: string; type: string; year: number }[]>;
}

export function indexArchive(paths: Iterable<string>): ArchiveIndex {
	const byCode: ArchiveIndex['byCode'] = new Map();
	for (const path of paths) {
		const { folder, name } = splitPath(path);
		const parsed = parsePyqName(name.replace(/\.pdf$/i, ''));
		if (!parsed) continue;
		for (const code of examCodes(parsed)) {
			const list = byCode.get(code) ?? [];
			list.push({ folder, type: parsed.type, year: parsed.year });
			byCode.set(code, list);
		}
	}
	return { byCode };
}

/** The folder that most archive papers with these codes are in, preferring the same exam type. */
export function suggestFolder(index: ArchiveIndex, details: PaperDetails): string | null {
	const papers = examCodes(details).flatMap((code) => index.byCode.get(code) ?? []);
	const sameType = papers.filter((p) => p.type === details.type);
	const pool = sameType.length ? sameType : papers;
	const scores = new Map<string, { count: number; year: number }>();
	for (const p of pool) {
		const score = scores.get(p.folder) ?? { count: 0, year: 0 };
		scores.set(p.folder, { count: score.count + 1, year: Math.max(score.year, p.year) });
	}
	const best = [...scores].sort(([a, x], [b, y]) => y.count - x.count || y.year - x.year || a.localeCompare(b))[0]?.[0];
	if (!best) return null;
	// Only a mid folder is known for an end sem paper, or the other way round.
	if (!sameType.length && /\/(mid|end)$/i.test(best) && (details.type === 'midsem' || details.type === 'endsem')) {
		return best.replace(/\/(mid|end)$/i, details.type === 'midsem' ? '/mid' : '/end');
	}
	return best;
}
