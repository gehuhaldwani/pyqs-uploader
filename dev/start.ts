import { join } from 'node:path';
import { appEnv, PORTS, ROOT, URLS } from './env';
import { runLocalJob } from './jobs';
import { startServices } from './services';
import { setup } from './setup';

const VITE = join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
const args = new Set(process.argv.slice(2));

await setup({ reset: args.has('--reset') });
startServices();

const apps: Bun.Subprocess[] = [];
const stop = (code = 0) => {
	for (const app of apps) app.kill();
	process.exit(code);
};
process.on('SIGINT', () => stop());
process.on('SIGTERM', () => stop());

async function start(name: 'upload' | 'review', url: string): Promise<void> {
	// Started directly: stopping `bun run` on Windows leaves the server under it running.
	const app = Bun.spawn([process.execPath, '--bun', VITE, 'dev', '--port', String(PORTS[name]), '--strictPort'], {
		cwd: join(ROOT, 'apps', name),
		env: { ...process.env, ...appEnv[name] },
		stdout: 'inherit',
		stderr: 'inherit'
	});
	apps.push(app);
	for (let i = 0; i < 240 && app.exitCode === null; i++) {
		const ready = await fetch(url, { redirect: 'manual' }).then(
			() => true,
			() => false
		);
		if (ready) return;
		await Bun.sleep(250);
	}
	console.error(`${url} didn't start.`);
	stop(1);
}

// One after the other: two apps opening the shared database at the same moment can lock each other out.
await start('upload', URLS.upload);
await start('review', `${URLS.review}/login`);
await runLocalJob('sync-archive');
console.log(`\nUploader  ${URLS.upload}\nReview    ${URLS.review} (choose the test maintainer)\n`);

await Promise.race(apps.map((app) => app.exited));
stop();
