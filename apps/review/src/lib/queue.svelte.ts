import type { OpenRename } from '@pyqs/core/db/decisions';
import type { JobRun } from '@pyqs/core/db/jobs';
import type { Maintainer } from '@pyqs/core/db/maintainers';
import type { MatchRow, QueueChanges, QueuePage, QueueRow } from '@pyqs/core/db/submissions';
import { type Candidate, groupExams } from '@pyqs/core/matching/group';
import { untrack } from 'svelte';
import { api, messageOf } from './api.js';

interface QueueInfo {
	maintainers: (Maintainer & { active: number })[];
	runs: JobRun[];
	/** Archive papers that get another name with the next publish. */
	renames: OpenRename[];
	me: Maintainer;
	/** Whether library papers can be opened in this app's viewer. */
	canReadDrive: boolean;
	/** When the archive list was last updated. */
	archiveTime: number;
	now: number;
}

type QueueData = QueueInfo & { submissions: QueueRow[]; matches: MatchRow[] };
/** The first page of the whole queue, or only what changed since an earlier load. */
type QueueResponse = QueueInfo & (QueuePage | QueueChanges);

/** Everything waiting for review, shared by the queue and the exam screen. */
class Queue {
	data = $state.raw<QueueData | null>(null);
	problem = $state<string | null>(null);

	readonly groups = $derived.by(() => {
		if (!this.data) return [];
		const candidates = this.data.submissions.map(
			(row): Candidate => ({
				...row,
				details: JSON.parse(row.details),
				pages: row.pages ? JSON.parse(row.pages) : null,
				contributor: row.contributor ? JSON.parse(row.contributor) : null
			})
		);
		return groupExams(candidates, this.data.matches);
	});

	#round = 0;
	/** Papers decided while a load is running, because its answer may still have them. */
	#decided = new Set<string>();
	#newest: Promise<void> = Promise.resolve();

	/**
	 * Asks the server for what changed, or for everything the first time.
	 * Of several loads at once, only the newest counts, and the others wait for it.
	 */
	load(): Promise<void> {
		this.#decided.clear();
		this.#newest = this.#fetch(++this.#round);
		return this.#newest;
	}

	async #fetch(round: number): Promise<void> {
		try {
			// Pages load from an effect, which would run again after every load if it tracked the data.
			const known = untrack(() => this.data);
			const first = await api<QueueResponse>(known ? `/api/queue?since=${known.now}&archive=${known.archiveTime}` : '/api/queue');
			const pages: (QueuePage | QueueChanges)[] = [first];
			let next = 'next' in first ? first.next : null;
			while (next && round === this.#round) {
				const page: QueuePage = await api(`/api/queue?after=${next}`);
				pages.push(page);
				next = page.next;
			}
			if (round !== this.#round) return this.#newest;
			const submissions = pages.flatMap((p) => p.submissions).filter((s) => !this.#decided.has(s.id));
			const matches = pages.flatMap((p) => p.matches);
			if ('gone' in first && this.data) {
				const changed = new Set([...first.gone, ...first.submissions.map((s) => s.id)]);
				submissions.push(...this.data.submissions.filter((s) => !changed.has(s.id)));
				matches.push(...this.data.matches.filter((m) => !changed.has(m.submission_id)));
			}
			const { maintainers, runs, renames, me, canReadDrive, archiveTime, now } = first;
			submissions.sort((a, b) => a.created_at - b.created_at || (a.id < b.id ? -1 : 1));
			this.data = { maintainers, runs, renames, me, canReadDrive, archiveTime, now, submissions, matches };
			this.problem = null;
		} catch (error) {
			if (round !== this.#round) return this.#newest;
			this.problem = messageOf(error);
		}
	}

	/** Hides decided papers without asking the server again. */
	drop(ids: string[]): void {
		for (const id of ids) this.#decided.add(id);
		if (this.data) this.data = { ...this.data, submissions: this.data.submissions.filter((s) => !ids.includes(s.id)) };
	}

	/** Shows a rename straight away, even if the next load fails. */
	addRename(rename: OpenRename): void {
		if (this.data) this.data = { ...this.data, renames: [...this.data.renames.filter((r) => r.id !== rename.id), rename] };
	}

	dropRename(id: string): void {
		if (this.data) this.data = { ...this.data, renames: this.data.renames.filter((r) => r.id !== id) };
	}

	/** The group a paper is in now, whichever copy the address names. */
	find(submissionId: string) {
		return this.groups.find((g) => g.candidates.some((c) => c.id === submissionId));
	}

	/** The waiting rename of an archive paper, if any. Its old name is free for another paper. */
	renameOf(path: string): OpenRename | undefined {
		return this.data?.renames.find((r) => r.from === path);
	}

	/** Whether an archive paper is about to get this name. */
	isPromised(path: string): boolean {
		return this.data?.renames.some((r) => r.to === path) ?? false;
	}

	loginOf(githubId: number | null): string {
		return this.data?.maintainers.find((m) => m.github_id === githubId)?.login ?? 'someone';
	}

	/** Who else is reviewing this group right now. */
	reviewerOf(candidates: Candidate[]): string | null {
		const now = this.data?.now ?? 0;
		const claimed = candidates.find((c) => c.claimed_by && (c.claimed_until ?? 0) > now && c.claimed_by !== this.data?.me.github_id);
		return claimed ? this.loginOf(claimed.claimed_by) : null;
	}
}

export const queue = new Queue();
