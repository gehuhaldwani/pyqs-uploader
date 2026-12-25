import { existsSync } from 'node:fs';
import { mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { appEnv, LOCAL, PAPERS, ROOT, STATE } from './env';

async function run(command: string[], cwd = ROOT, quiet = true): Promise<void> {
	const child = Bun.spawn(command, { cwd, stdout: quiet ? 'pipe' : 'inherit', stderr: quiet ? 'pipe' : 'inherit', env: { ...process.env, CI: '1' } });
	const [out, err, code] = await Promise.all([
		quiet ? new Response(child.stdout as ReadableStream).text() : '',
		quiet ? new Response(child.stderr as ReadableStream).text() : '',
		child.exited
	]);
	if (code !== 0) throw new Error(`${command.join(' ')} failed:\n${out}${err}`);
}

const dotenv = (values: Record<string, string>) =>
	`# Written by dev/setup.ts. Change dev/env.ts instead.\n${Object.entries(values)
		.map(([name, value]) => `${name}="${value}"`)
		.join('\n')}\n`;

/** The local copy that publishing writes to. It borrows files from the source clone and never changes it. */
async function makePapers(): Promise<void> {
	const source = process.env.PYQS_REPO || join(ROOT, '..', 'pyqs-web', 'pyqs');
	if (existsSync(source)) {
		await run(['git', 'clone', '--quiet', '--bare', '--shared', '--single-branch', '--branch', 'main', source, PAPERS]);
	} else {
		console.log('Downloading the papers repo (about 1.3 GB). Set PYQS_REPO to use a copy you already have.');
		await run(['git', 'clone', '--bare', '--single-branch', '--branch', 'main', 'https://github.com/gehuhaldwani/pyqs.git', PAPERS], ROOT, false);
	}
	await run(['git', '--git-dir', PAPERS, 'remote', 'remove', 'origin']);
	await run(['git', '--git-dir', PAPERS, 'config', 'uploadpack.allowFilter', 'true']);
	await run(['git', '--git-dir', PAPERS, 'config', 'uploadpack.allowAnySHA1InWant', 'true']);
}

// Named explicitly, because a production build leaves a config behind that Wrangler would pick up instead.
const CONFIG = ['--config', 'wrangler.jsonc'];

/** Runs SQL on the local database. */
export const sql = (command: string) =>
	run(
		['bun', 'x', 'wrangler', 'd1', 'execute', 'pyqs', ...CONFIG, '--local', '--persist-to', STATE, '--command', command],
		join(ROOT, 'apps', 'review')
	);

export async function setup({ reset = false } = {}): Promise<void> {
	if (reset) await rm(LOCAL, { recursive: true, force: true, maxRetries: 3 });
	await mkdir(join(LOCAL, 'inbox'), { recursive: true });
	await Promise.all([
		Bun.write(join(ROOT, 'apps/upload/.dev.vars'), dotenv(appEnv.upload)),
		Bun.write(join(ROOT, 'apps/review/.dev.vars'), dotenv(appEnv.review)),
		existsSync(PAPERS) ? null : makePapers(),
		(async () => {
			await run(
				['bun', 'x', 'wrangler', 'd1', 'migrations', 'apply', 'pyqs', ...CONFIG, '--local', '--persist-to', STATE],
				join(ROOT, 'apps', 'review')
			);
			await sql("INSERT OR IGNORE INTO maintainers (github_id, login) VALUES (1, 'test-one'), (2, 'test-two')");
		})()
	]);
}
