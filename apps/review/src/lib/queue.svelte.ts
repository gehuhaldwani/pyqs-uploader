import type { JobRun } from '@pyqs/core/db/jobs';
import type { Maintainer } from '@pyqs/core/db/maintainers';
import type { MatchRow, QueuePage, QueueRow } from '@pyqs/core/db/submissions';
import { type Candidate, groupExams } from '@pyqs/core/matching/group';
import { api, messageOf } from './api.js';

interface QueueResponse {
	submissions: QueueRow[];
	matches: MatchRow[];
	next: string | null;
	maintainers: (Maintainer & { active: number })[];
	runs: JobRun[];
	me: Maintainer;
	/** Whether library papers can be opened in this app's viewer. */
	canReadDrive: boolean;
	now: number;
}

/** Everything waiting for review, shared by the queue and the exam screen. */
class Queue {
	data = $state.raw<QueueResponse | null>(null);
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

	/** Asks the server again. Of several loads at once, only the newest counts, and the others wait for it. */
	load(): Promise<void> {
		this.#decided.clear();
		this.#newest = this.#fetch(++this.#round);
		return this.#newest;
	}

	async #fetch(round: number): Promise<void> {
		try {
			const first = await api<QueueResponse>('/api/queue');
			const pages: QueuePage[] = [first];
			for (let next = first.next; next; next = pages[pages.length - 1].next) pages.push(await api<QueuePage>(`/api/queue?after=${next}`));
			if (round !== this.#round) return this.#newest;
			this.data = {
				...first,
				submissions: pages
					.flatMap((p) => p.submissions)
					.filter((s) => !this.#decided.has(s.id))
					.sort((a, b) => a.created_at - b.created_at),
				matches: pages.flatMap((p) => p.matches)
			};
			this.problem = null;
		} catch (error) {
			if (round !== this.#round) return this.#newest;
			this.problem = messageOf(error);
		}
	}

	/** Hides decided papers without loading again, because a full load reads thousands of rows of the free daily limit. */
	drop(ids: string[]): void {
		for (const id of ids) this.#decided.add(id);
		if (this.data) this.data = { ...this.data, submissions: this.data.submissions.filter((s) => !ids.includes(s.id)) };
	}

	/** The group a paper is in now, whichever copy the address names. */
	find(submissionId: string) {
		return this.groups.find((g) => g.candidates.some((c) => c.id === submissionId));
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
