import { toast } from 'svelte-sonner';
import { goto } from '$app/navigation';
import { api, messageOf } from './api.js';
import { queue } from './queue.svelte.js';
import { unsaved } from './unsaved.js';

/** Opens an approved paper again, with the details it was approved with. */
export async function editDecision(id: string): Promise<void> {
	const { submission, archive } = await api<{ submission: string; archive: string | null }>(`/api/decisions/${id}/edit`, 'POST');
	// Older corrections in this tab would hide the details it was approved with.
	unsaved.forget([submission]);
	await queue.load();
	const query = new URLSearchParams({ edit: submission, ...(archive ? { archive } : {}) });
	await goto(`/exam/${submission}?${query}`);
}

interface Decided {
	id: string;
	submission: string;
	/** How many other copies were rejected along with it. */
	others: number;
}

/** Says what was decided, with a button that puts the paper back as it was sent. */
export function toastDecision(text: string, { id, submission, others }: Decided): void {
	const takeBack = async () => {
		try {
			await api(`/api/decisions/${id}`, 'DELETE');
			await queue.load();
			await goto(`/exam/${submission}`);
			toast.success('Back in the queue', { description: others ? 'The other copies are still rejected. You can undo those in History.' : undefined });
		} catch (error) {
			toast.error(messageOf(error));
		}
	};
	toast.success(text, { duration: 10_000, action: { label: 'Undo', onClick: () => void takeBack() } });
}
