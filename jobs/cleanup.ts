import type { Api } from './lib/api';
import { count, runJob } from './lib/run';

export async function cleanUp(api: Pick<Api, 'cleanup'>): Promise<string> {
	let files = 0;
	for (;;) {
		const result = await api.cleanup();
		files += result.files;
		if (!result.more) return `Deleted ${count(files, 'file')}.`;
	}
}

if (import.meta.main) await runJob('cleanup', cleanUp);
