import { JOBS, type Job } from '@pyqs/core/db/jobs';
import { runLocalJob } from './jobs';

const [job, ...args] = process.argv.slice(2);
if (!JOBS.includes(job as Job)) {
	console.error(`Usage: bun run job <${JOBS.join('|')}> [--dry-run]\nStart the apps with \`bun run dev\` first.`);
	process.exit(1);
}
process.exit(await runLocalJob(job as Job, args));
