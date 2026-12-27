import { strict as assert } from 'node:assert';
import { join } from 'node:path';
import { PDFDocument, PDFName } from '@cantoo/pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { type Browser, chromium, type Page } from 'playwright';
import { makePdf } from '../jobs/tests/helpers';
import { PAPERS, ROOT, URLS } from './env';

/**
 * Walks through both apps in a real browser, the way students and maintainers use them.
 * Start them with `bun run dev` first. Every run makes up its own subject code, so it can be repeated.
 */
const FOLDER = 'bca/sem 1/python programming/end';
const letters = Array.from({ length: 3 }, () => String.fromCharCode(97 + Math.floor(Math.random() * 26))).join('');
const CODE = `q${letters}${100 + Math.floor(Math.random() * 900)}`;
const SHOTS = join(ROOT, '.local', 'shots');

const problems: string[] = [];
let browser: Browser;

async function newPage(phone = false): Promise<Page> {
	const context = await browser.newContext(
		phone ? { viewport: { width: 390, height: 844 }, hasTouch: true } : { viewport: { width: 1440, height: 900 } }
	);
	const page = await context.newPage();
	page.setDefaultTimeout(15_000);
	page.on('pageerror', (error) => problems.push(`${page.url()}: ${error.message}`));
	return page;
}

async function step(name: string, work: () => Promise<void>) {
	const start = performance.now();
	try {
		await work();
		console.log(`ok    ${name} (${((performance.now() - start) / 1000).toFixed(1)} s)`);
	} catch (error) {
		console.error(`FAIL  ${name}`);
		for (const [i, page] of browser
			.contexts()
			.flatMap((c) => c.pages())
			.entries())
			await page.screenshot({ path: join(SHOTS, `failed-${i}.png`) });
		throw error;
	}
}

/** Uploads a paper whose file name fills in the form. Returns the status page's address. */
async function upload(page: Page, name: string, warning?: string): Promise<string> {
	await page.goto(`${URLS.upload}/?path=${encodeURIComponent(`/pyqs/${FOLDER}/`)}`);
	await page.waitForLoadState('networkidle');
	const next = page.getByRole('button', { name: /^(next|review)/i });
	await next.click();
	const focused = page.locator('h2:focus');
	await focused.filter({ hasText: 'Step 2 of 6' }).waitFor();
	await page.locator('input[type=file]').setInputFiles({ name, mimeType: 'application/pdf', buffer: Buffer.from(makePdf(name)) });
	await page.getByRole('checkbox').first().click();
	const send = page.getByRole('button', { name: 'Upload paper' });
	for (let i = 0; i < 6 && !(await send.isVisible()); i++) {
		await next.click();
		await page.waitForTimeout(400);
	}
	await page.screenshot({ path: join(SHOTS, 'upload-review.png'), fullPage: true });
	await focused.filter({ hasText: 'Step 6 of 6' }).waitFor();
	await page.getByRole('button', { name: 'Subject, done' }).waitFor();
	if (warning) await page.getByText(warning).filter({ visible: true }).waitFor();
	await send.click();
	await page.waitForURL('**/s/*');
	return page.url().split('?')[0];
}

const statusIs = async (page: Page, url: string, text: string) => {
	await page.goto(url);
	await page.locator('.sticky-note').getByText(text, { exact: true }).waitFor();
};

async function openExam(page: Page, search: string) {
	await page.goto(URLS.review);
	await page.getByRole('searchbox').fill(search);
	await page.getByRole('listitem').first().getByRole('link').click();
	await page.waitForURL('**/exam/*');
	await page.locator('canvas[data-rendered]').first().waitFor();
}

async function publish(page: Page, skipCi = false) {
	await page.goto(`${URLS.review}/ready`);
	if (skipCi) await page.getByRole('checkbox', { name: 'Update the site right away' }).click();
	await page.getByRole('button', { name: /^Publish/ }).click();
	await page.getByRole('dialog').getByRole('button', { name: 'Publish now' }).click();
	await page.getByText('Publishing now').waitFor();
	await page.getByText('Nothing is waiting to be published.').waitFor({ timeout: 60_000 });
}

const lastTitle = () => Bun.$`git --git-dir ${PAPERS} log -1 --format=%s main`.text().then((t) => t.trim());

async function archiveHas(path: string): Promise<boolean> {
	const child = Bun.spawn(['git', '--git-dir', PAPERS, 'cat-file', '-e', `main:${path}`], { stderr: 'ignore' });
	return (await child.exited) === 0;
}

browser = await chromium.launch();
try {
	const student = await newPage(true);
	const one = await newPage();
	const two = await newPage();
	const undated = `${CODE}_endsem_2026_dec.pdf`;
	const dated = `${CODE}_endsem_2026_dec_14.pdf`;
	let first = '';
	let second = '';

	await step('every private route refuses people who are not signed in', async () => {
		const routes = [...new Bun.Glob('**/+{server,page}.{ts,svelte}').scanSync(join(ROOT, 'apps/review/src/routes'))]
			.map((f) => `/${f.replaceAll('\\', '/').replace(/\/?\+(server|page)\.(ts|svelte)$/, '')}`)
			.filter((r) => !['/login', '/auth/login', '/auth/callback', '/auth/dev'].includes(r));
		assert(routes.length >= 25, `only ${routes.length} routes found`);
		for (const route of routes) {
			const url = URLS.review + route.replace(/\[(\.\.\.)?\w+\]/g, 'x');
			for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']) {
				const response = await fetch(url, {
					method,
					redirect: 'manual',
					headers: { origin: URLS.review },
					body: method === 'GET' ? undefined : '{}'
				});
				const toLogin = response.status === 303 && response.headers.get('location') === '/login';
				assert(response.status === 401 || toLogin, `${method} ${route} answered ${response.status}`);
			}
		}
		const wrongSecret = await fetch(`${URLS.review}/api/jobs/archive`, { headers: { authorization: 'Bearer nope' } });
		assert.equal(wrongSecret.status, 401);
	});

	await step('signing in goes to GitHub', async () => {
		const response = await fetch(`${URLS.review}/auth/login`, { redirect: 'manual' });
		assert.equal(response.status, 303);
		const target = new URL(response.headers.get('location') ?? '');
		assert.equal(target.origin, 'https://github.com');
		assert.equal(target.searchParams.get('redirect_uri'), `${URLS.review}/auth/callback`);
	});

	await step('the upload API refuses bad requests', async () => {
		const send = (path: string, body: unknown) =>
			fetch(`${URLS.upload}/api/submissions${path}`, {
				method: 'POST',
				headers: { 'content-type': 'application/json', origin: URLS.upload },
				body: JSON.stringify(body)
			});
		assert.equal((await send('', {})).status, 400);
		assert.equal((await send('/00000000-0000-0000-0000-000000000000/complete', { ticket: 'x'.repeat(43) })).status, 403);
	});

	await step('a student uploads a paper from a phone', async () => {
		first = await upload(student, undated);
		await statusIs(student, first, 'Received');
		await student.screenshot({ path: join(SHOTS, 'status.png') });
	});

	await step('a student edits a PDF, and nothing hidden or removed is sent', async () => {
		const source = await PDFDocument.create();
		for (const n of [1, 2, 3]) {
			const page = source.addPage([595, 842]);
			page.drawText(`Question page ${n}`, { x: 60, y: 600 });
			if (n === 1) page.drawText('Secret Student', { x: 60, y: 780 });
		}
		source.setAuthor('Secret Student');
		await student.goto(`${URLS.upload}/?path=${encodeURIComponent(`/pyqs/${FOLDER}/`)}`);
		await student.waitForLoadState('networkidle');
		const next = student.getByRole('button', { name: /^(next|review)/i });
		await next.click();
		const buffer = Buffer.from(await source.save());
		await student.locator('input[type=file]').setInputFiles({ name: `e${CODE.slice(1)}_endsem_2026_dec.pdf`, mimeType: 'application/pdf', buffer });
		await student.getByRole('button', { name: 'Edit PDF' }).click();
		const editor = student.getByRole('dialog', { name: 'Edit PDF' });
		const shown = editor.getByRole('status');

		await editor.getByRole('button', { name: 'Page 2', exact: true }).click();
		await shown.getByText('Page 2 of 3').waitFor();
		await editor.getByRole('button', { name: 'Remove page 2' }).click();
		await shown.getByText('Page 2 of 2').waitFor();
		await editor.getByRole('button', { name: 'Rotate' }).click();
		await editor.getByRole('button', { name: 'Page 1', exact: true }).click();
		await shown.getByText('Page 1 of 2').waitFor();

		await editor.getByRole('button', { name: 'Hide', exact: true }).click();
		await student.waitForTimeout(500);
		const sheet = await editor.locator('[data-pdf-pages]').boundingBox();
		assert(sheet);
		await student.mouse.move(sheet.x + sheet.width * 0.08, sheet.y + sheet.height * 0.03);
		await student.mouse.down();
		await student.mouse.move(sheet.x + sheet.width * 0.6, sheet.y + sheet.height * 0.14, { steps: 5 });
		await student.mouse.up();
		await editor.getByRole('button', { name: 'Remove box' }).waitFor();
		await student.screenshot({ path: join(SHOTS, 'editor.png') });
		await student.keyboard.press('Escape');
		await student.getByRole('button', { name: 'Keep editing' }).click();
		await editor.getByRole('button', { name: 'Done' }).click();
		await student.getByText(/^2 pages/).waitFor();

		await student.getByRole('checkbox').first().click();
		const send = student.getByRole('button', { name: 'Upload paper' });
		for (let i = 0; i < 6 && !(await send.isVisible()); i++) {
			await next.click();
			await student.waitForTimeout(400);
		}
		await send.click();
		await student.waitForURL('**/s/*');
		const id = new URL(student.url()).pathname.split('/').pop();
		const sent = await Bun.file(join(ROOT, '.local', 'inbox', 'pdf', `${id}`)).bytes();
		const pdf = await getDocument({ data: sent, verbosity: 0 }).promise;
		const pages = await Promise.all([1, 2].map((n) => pdf.getPage(n)));
		const texts = await Promise.all(pages.map(async (p) => (await p.getTextContent()).items.map((i) => ('str' in i ? i.str : '')).join('')));
		assert.equal(pdf.numPages, 2);
		const { info } = await pdf.getMetadata();
		assert(!('Author' in info), 'the author was sent');
		assert.deepEqual(texts, ['Question page 1', 'Question page 3']);
		assert.deepEqual(
			pages.map((p) => p.rotate),
			[0, 90]
		);
	});

	await step('the editor keeps boxes safe from quick taps, reloads and the Back button', async () => {
		const page = await newPage(true);
		const editor = page.getByRole('dialog', { name: 'Edit PDF' });
		const done = editor.getByRole('button', { name: 'Done' });

		const open = async (pages: number, marked = false) => {
			const source = await PDFDocument.create();
			for (let n = 1; n <= pages; n++)
				source.addPage([595, 842]).drawText(n === (marked ? pages : 1) ? 'Secret Student' : `Page ${n}`, { x: 60, y: 780 });
			if (marked) {
				const mark = { Type: 'Annot', Subtype: 'Redact', Rect: [50, 770, 250, 800], IC: [0, 0, 0], F: 4 };
				source.getPage(pages - 1).node.set(PDFName.of('Annots'), source.context.obj([source.context.register(source.context.obj(mark))]));
			}
			await page
				.locator('input[type=file]')
				.setInputFiles({ name: 'mine.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await source.save()) });
			await page.getByRole('button', { name: 'Edit PDF' }).click();
			await editor.getByRole('button', { name: 'Rotate' }).waitFor();
			await page.waitForTimeout(800);
		};
		/** The text of one page of the saved draft. */
		const draft = async (number = 1) => {
			const bytes = await page.evaluate(
				() =>
					new Promise<number[] | null>((resolve) => {
						const request = indexedDB.open('pyqs-uploader');
						request.onsuccess = () => {
							const saved = request.result.transaction('drafts').objectStore('drafts').get('draft');
							saved.onsuccess = async () => resolve(saved.result ? [...new Uint8Array(await saved.result.data.file.arrayBuffer())] : null);
						};
					})
			);
			assert(bytes, 'there is no draft');
			const pdf = await getDocument({ data: new Uint8Array(bytes), verbosity: 0 }).promise;
			const { items } = await (await pdf.getPage(number)).getTextContent();
			return items.map((i) => ('str' in i ? i.str : '')).join('');
		};

		await page.goto(`${URLS.upload}/?path=${encodeURIComponent(`/pyqs/${FOLDER}/`)}`);
		await page.waitForLoadState('networkidle');
		await page.getByRole('button', { name: /^next/i }).click();

		// A tap on Done right after drawing, and a reload right after that.
		await open(2);
		await editor.getByRole('button', { name: 'Hide', exact: true }).click();
		await page.waitForTimeout(400);
		const [sheet, button] = [await editor.locator('[data-pdf-pages]').boundingBox(), await done.boundingBox()];
		assert(sheet && button);
		await page.mouse.move(sheet.x + sheet.width * 0.12, sheet.y + sheet.height * 0.03);
		await page.mouse.down();
		await page.mouse.move(sheet.x + sheet.width * 0.9, sheet.y + sheet.height * 0.3, { steps: 4 });
		await page.mouse.up();
		await page.mouse.click(button.x + 20, button.y + 15);
		await editor.waitFor({ state: 'hidden' });
		await page.reload();
		await page.waitForLoadState('networkidle');
		assert.equal(await draft(), '');

		// Boxes that were in the file but never applied, on a page that is never opened.
		await page.getByRole('button', { name: /^start over/i }).click();
		await page.getByRole('button', { name: /^next/i }).click();
		await open(60, true);
		await done.click();
		await editor.waitFor({ state: 'hidden' });
		assert.equal(await draft(60), '');

		// Back asks first when there are changes, and only closes the editor.
		await open(120);
		const drawn = await editor.locator('ol[aria-label=Pages] :is(img, canvas)').count();
		assert(drawn > 0 && drawn < 40, `${drawn} small pages were drawn`);
		await editor.getByRole('button', { name: 'Rotate' }).click();
		await page.waitForTimeout(300);
		await page.goBack();
		await page.getByRole('button', { name: 'Keep editing' }).click();
		assert(await editor.isVisible(), 'Back closed the editor');
		await page.goBack();
		await page.getByRole('button', { name: 'Discard', exact: true }).click();
		await editor.waitFor({ state: 'hidden' });
		await page.getByRole('button', { name: 'Edit PDF' }).click();
		await editor.getByRole('button', { name: 'Rotate' }).waitFor();
		await page.goBack();
		await editor.waitFor({ state: 'hidden' });
		await page.getByRole('button', { name: 'Edit PDF' }).waitFor();
		await page.context().close();
	});

	await step('two maintainers see who is reviewing', async () => {
		await one.goto(`${URLS.review}/auth/dev`);
		await two.goto(`${URLS.review}/auth/dev?as=2`);
		await openExam(one, CODE);
		await one.waitForTimeout(500);
		await openExam(two, CODE);
		await two.getByText('dev-maintainer-1 is reviewing this').waitFor();
	});

	await step('only one of two decisions counts', async () => {
		await Promise.all([one.keyboard.press('a'), two.keyboard.press('a')]);
		await one.waitForTimeout(1500);
		const refused = (await one.getByText(/already decided|already uses/).count()) + (await two.getByText(/already decided|already uses/).count());
		assert(refused >= 1, 'nobody was told');
		await statusIs(student, first, 'Approved');
	});

	await step('publishing puts it in the archive', async () => {
		await publish(one, true);
		assert.equal(await lastTitle(), 'Add 1 paper [skip ci]');
		assert(await archiveHas(`${FOLDER}/${undated}`));
		await statusIs(student, first, 'Added');
	});

	await step('a second copy only adds its date', async () => {
		second = await upload(student, dated);
		await openExam(one, CODE);
		await one.getByText('Adds the day (14)').waitFor();
		await one.screenshot({ path: join(SHOTS, 'compare.png') });
		await one.getByRole('button', { name: 'Use details only' }).click();
		await one.getByText('Paper will be renamed').waitFor();
		await publish(one);
		assert.equal(await lastTitle(), 'Rename 1 paper');
		assert(await archiveHas(`${FOLDER}/${dated}`));
		assert(!(await archiveHas(`${FOLDER}/${undated}`)));
		await statusIs(student, second, 'Already in the archive');
	});

	await step('an archive paper can be renamed, and a different paper takes its name', async () => {
		await upload(student, dated);
		await openExam(one, CODE);
		await one.getByText('The archive already has this paper.').waitFor();
		const before = (await Bun.$`git --git-dir ${PAPERS} rev-parse ${`main:${FOLDER}/${dated}`}`.text()).trim();
		await one.getByRole('button', { name: 'Rename', exact: true }).click();
		const dialog = one.getByRole('dialog');
		const save = dialog.getByRole('button', { name: 'Rename', exact: true });
		assert(await save.isDisabled(), 'the same name could be saved');
		await dialog.getByLabel('Set', { exact: true }).fill('B');
		await dialog.getByText(`_setB.pdf`).waitFor();
		await one.screenshot({ path: join(SHOTS, 'rename.png') });
		await save.click();
		await one.getByText('Will be renamed to').waitFor();
		await one.getByRole('button', { name: 'Undo rename' }).click();
		await one.getByText('The archive already has this paper.').waitFor();
		await one.getByRole('button', { name: 'Rename', exact: true }).click();
		await dialog.getByLabel('Set', { exact: true }).fill('B');
		await save.click();
		await one.getByText('so this paper can use this one').waitFor();
		await dialog.waitFor({ state: 'hidden' });
		await one.waitForTimeout(500);
		await one.screenshot({ path: join(SHOTS, 'renamed.png') });
		await one.getByRole('button', { name: /^Add as a new paper/ }).click();
		await one.getByText('Paper added').waitFor();
		await one.goto(`${URLS.review}/ready`);
		await one.getByText('Archive paper, decided by').waitFor();
		await one.screenshot({ path: join(SHOTS, 'ready-rename.png') });
		await publish(one);
		assert.equal(await lastTitle(), 'Add 1 paper, rename 1 paper');
		const moved = `${FOLDER}/${dated.replace('.pdf', '_setB.pdf')}`;
		assert.equal((await Bun.$`git --git-dir ${PAPERS} rev-parse ${`main:${moved}`}`.text()).trim(), before);
		assert(await archiveHas(`${FOLDER}/${dated}`));
	});

	await step('a rejected paper can come back', async () => {
		const third = await upload(student, `${CODE}_midsem_2026_sep.pdf`);
		await openExam(two, CODE);
		await two.getByLabel('Reason for rejecting').selectOption('unreadable');
		await two.getByRole('button', { name: /^Reject/ }).click();
		await two.getByText('Paper rejected').waitFor();
		await statusIs(student, third, 'Not added');
		await student.getByText('Reason: Unreadable').waitFor();
		await two.goto(`${URLS.review}/history`);
		await two
			.getByRole('listitem')
			.filter({ hasText: `${CODE}_midsem` })
			.first()
			.getByRole('button', { name: 'Undo' })
			.click();
		await two.getByText('Back in the queue').waitFor();
		await statusIs(student, third, 'Received');
		await two.screenshot({ path: join(SHOTS, 'history.png') });
	});

	await step('corrections stay, and a decision can be taken back at once', async () => {
		const code = `x${CODE.slice(1)}`;
		await upload(student, `${code}_midsem_2026_sep.pdf`);
		await openExam(one, code);
		const set = one.getByLabel('Set', { exact: true });
		await set.fill('C');
		await one.getByText('Your changes are kept in this tab').waitFor();
		await openExam(one, code);
		assert.equal(await set.inputValue(), 'C', 'the correction was lost');
		await one.getByRole('button', { name: 'Discard changes' }).click();
		assert.equal(await set.inputValue(), '');

		// Reached by keyboard, a button keeps stray letters from deciding. Clicked, it doesn't get in the way.
		const zoom = one.getByRole('button', { name: 'Zoom in' }).last();
		await one.keyboard.press('Tab');
		await zoom.focus();
		await one.keyboard.press('x');
		await one.waitForTimeout(500);
		assert.equal(await one.getByText('Paper rejected').count(), 0, 'a letter on a focused button rejected the paper');
		await zoom.click();
		await one.locator('h1').click();
		await one.keyboard.press('x');
		await one.getByText('Paper rejected').waitFor();
		await one.getByRole('button', { name: 'Undo' }).click();
		await one.getByText('Back in the queue').waitFor();
		await one.getByRole('heading', { level: 1, name: code.toUpperCase() }).waitFor();
	});

	await step('saving one copy keeps the page changes to the other, and Undo puts a paper back as sent', async () => {
		const code = `z${CODE.slice(1)}`;
		for (const day of [3, 4]) await upload(student, `${code}_midsem_2026_sep_${day}.pdf`);
		await openExam(one, code);
		const viewer = one.getByRole('region', { name: 'Waiting copy', exact: true });
		const copy = (n: number) => one.getByRole('group', { name: 'Copies' }).getByRole('button', { name: new RegExp(`^${n}\\.`) });
		const rotate = async () => {
			await viewer.getByRole('button', { name: 'Edit pages' }).click();
			await viewer.getByRole('button', { name: 'Rotate page 1' }).click();
			await viewer.getByText('1 page, changed').waitFor();
		};
		await rotate();
		await copy(2).click();
		await viewer.getByText('1 page', { exact: true }).waitFor();
		await rotate();
		await one.getByRole('button', { name: 'Save details for later' }).click();
		await one.getByText('Details saved').waitFor();
		await copy(1).click();
		await viewer.getByText('1 page, changed').waitFor();

		await one.getByRole('checkbox', { name: /^Also reject/ }).click();
		await one.getByRole('button', { name: /^Add as a new paper/ }).click();
		await one.getByText('Paper added').waitFor();
		await one.getByRole('button', { name: 'Undo' }).click();
		await one.getByText('Back in the queue').waitFor();
		await copy(1).click();
		await viewer.getByText('1 page', { exact: true }).waitFor();

		// While a decision is being sent, another copy can't be opened and shortcuts wait.
		await rotate();
		let release = () => {};
		const held = new Promise<void>((resolve) => {
			release = resolve;
		});
		await one.route('**/api/decisions', async (route) => {
			if (route.request().method() === 'POST') await held;
			await route.continue();
		});
		await copy(2).click();
		await one.getByRole('button', { name: /^Reject/ }).click();
		assert(await copy(1).isDisabled(), 'another copy could be opened during a decision');
		await one.locator('h1').click();
		await one.keyboard.press('j');
		release();
		await one.getByText('Paper rejected').waitFor();
		await one.unroute('**/api/decisions');
		await viewer.getByText('1 page, changed').waitFor();
		await one.getByRole('button', { name: 'Undo' }).first().click();
		await copy(2).waitFor();

		// Someone corrects copy 1 to another exam while this screen still offers to reject it.
		await copy(1).click();
		await viewer.getByText('1 page, changed').waitFor();
		const corrected = `u${CODE.slice(1)}`;
		await copy(2).click();
		await two.goto(URLS.review);
		const status = await two.evaluate(
			async ([from, to]) => {
				let paper: { id: string; folder: string; details: string } | undefined;
				for (let after: string | null = ''; after !== null && !paper; ) {
					const page = await (await fetch(`/api/queue${after && `?after=${after}`}`)).json();
					paper = page.submissions.find((s: { original_name: string }) => s.original_name === `${from}_midsem_2026_sep_3.pdf`);
					after = page.next;
				}
				if (!paper) return 404;
				const details = { ...JSON.parse(paper.details), subjects: [{ code: to, specialization: '' }] };
				const body = JSON.stringify({ folder: paper.folder, details });
				return (await fetch(`/api/submissions/${paper.id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body })).status;
			},
			[code, corrected]
		);
		assert.equal(status, 200);
		await one.getByRole('button', { name: /^Add as a new paper/ }).click();
		await one.getByText('Paper added').waitFor();
		await one.getByRole('heading', { level: 1, name: corrected.toUpperCase() }).waitFor();
		await viewer.getByText('1 page, changed').waitFor();
		await one.getByRole('button', { name: 'Undo' }).last().click();
		await one.getByRole('heading', { level: 1, name: code.toUpperCase() }).waitFor();
	});

	await step('sessional 1 and 2 are never compared', async () => {
		const code = `y${CODE.slice(1)}`;
		await upload(student, `${code}_sessional_1_2026_sep.pdf`);
		await openExam(one, code);
		await one.getByRole('button', { name: /^Add as a new paper/ }).click();
		await one.getByText('Paper added').waitFor();
		await publish(one);
		await upload(student, `${code}_sessional_2_2026_oct.pdf`);
		await openExam(one, code);
		await one.getByText(`${FOLDER}/${code}_sessional_2_2026_oct.pdf`).waitFor();
		assert.equal(await one.getByRole('button', { name: /^Replace file/ }).count(), 0);
		// Choosing the other sessional by hand still asks before anything is replaced.
		await one.getByText(/^Related papers in the archive/).click();
		await one.getByRole('button', { name: `${code}_sessional_1_2026_sep.pdf` }).click();
		await one.getByText('Number 2, archive has 1').waitFor();
		await one.getByRole('button', { name: /^Replace file/ }).click();
		await one.getByRole('dialog').getByText('These look like different exams').waitFor();
		await one.getByRole('button', { name: 'Cancel' }).click();
	});

	await step('edited pages are what gets published', async () => {
		const code = `w${CODE.slice(1)}`;
		const name = `${code}_endsem_2026_dec.pdf`;
		await upload(student, name);
		await openExam(one, code);
		const viewer = one.getByRole('region', { name: 'Waiting copy', exact: true });
		await viewer.getByRole('button', { name: 'Edit pages' }).click();
		await viewer.getByRole('button', { name: 'Rotate page 1' }).click();
		await viewer.getByRole('button', { name: 'Split page 1' }).click();
		await viewer.getByText('2 pages, changed').waitFor();
		await viewer.getByRole('button', { name: 'Move page 2 earlier' }).click();
		await viewer.getByRole('button', { name: 'Remove page 2' }).click();
		await viewer.getByText('1 page, changed').waitFor();
		await one.getByRole('button', { name: 'Save details for later' }).click();
		await one.getByText('Details saved').waitFor();
		await openExam(one, code);
		await viewer.getByText('1 page, changed').waitFor();
		await one.screenshot({ path: join(SHOTS, 'pages.png') });
		await one.getByRole('button', { name: /^Add as a new paper/ }).click();
		await one.getByText('Paper added').waitFor();
		await one.goto(`${URLS.review}/ready`);
		await one.getByText('Pages edited').waitFor();
		await publish(one);
		const blob = Bun.spawn(['git', '--git-dir', PAPERS, 'cat-file', 'blob', `main:${FOLDER}/${name}`], { stderr: 'ignore' });
		const pdf = await PDFDocument.load(await new Response(blob.stdout).arrayBuffer());
		// The right half of a portrait page turned clockwise is the top half of the original.
		const pages = pdf.getPages().map((p) => ({ turn: p.getRotation().angle, box: p.getCropBox() }));
		assert.deepEqual(pages, [{ turn: 90, box: { x: 0, y: 421, width: 595, height: 421 } }]);
	});

	await step('changing the details to a known exam opens it side by side', async () => {
		await openExam(two, CODE);
		await two.getByLabel('Exam', { exact: true }).selectOption('endsem');
		await two.getByLabel('Month').selectOption('11');
		const archived = two.locator('section[aria-label="Archive copy"]').first();
		await archived.getByText(dated).first().waitFor();
		await archived.locator('canvas[data-rendered]').first().waitFor();
		assert.equal(await two.getByLabel('Month').inputValue(), '11', 'the edit was lost');
		await two.getByText('The archive has a paper for this exam').waitFor();
		await two.getByLabel('Month').selectOption('12');
		await two.getByLabel('Day', { exact: true }).fill('14');
		await two.getByText('The archive already has this paper').waitFor();
		assert.equal(await two.getByRole('button', { name: /^Add as a new paper/ }).count(), 0);
		await two.getByRole('button', { name: /^Replace file/ }).waitFor();
		await two.screenshot({ path: join(SHOTS, 'clash.png') });
	});

	await step('a Sunday and a missing folder are pointed out, and Edit reopens a decision', async () => {
		const code = `v${CODE.slice(1)}`;
		await upload(student, `${code}_endsem_2026_dec_13.pdf`, '13 Dec 2026 is a Sunday.');
		await openExam(one, code);
		await one.getByText('13 Dec 2026 is a Sunday.').waitFor();
		const folder = one.getByLabel('Folder', { exact: true });
		const real = await folder.inputValue();
		const missing = [one.getByText("This folder doesn't exist in the archive."), one.getByText("This folder doesn't exist yet.")];
		await folder.fill(`${real} old`);
		for (const text of missing) await text.waitFor();
		await one.screenshot({ path: join(SHOTS, 'missing-folder.png') });
		await folder.fill(real);
		for (const text of missing) await text.waitFor({ state: 'detached' });
		await one.getByLabel('Set', { exact: true }).fill('B');
		await one.getByRole('button', { name: /^Add as a new paper/ }).click();
		await one.getByText('Paper added').waitFor();
		await one.goto(`${URLS.review}/ready`);
		const line = one.getByRole('listitem').filter({ hasText: code });
		await line.getByText('13 Dec 2026 is a Sunday.').waitFor();
		await one.screenshot({ path: join(SHOTS, 'ready.png') });
		await line.getByRole('button', { name: 'Edit' }).click();
		await one.waitForURL('**/exam/*');
		assert.equal(await one.getByLabel('Set', { exact: true }).inputValue(), 'B', 'the decided details were lost');
		await one.screenshot({ path: join(SHOTS, 'edit.png') });
		await one.getByLabel('Day', { exact: true }).fill('14');
		await one.getByText('is a Sunday').waitFor({ state: 'detached' });
		await one.getByRole('button', { name: /^Add as a new paper/ }).click();
		await one.waitForURL('**/ready');
		await line.getByText(`${code}_endsem_2026_dec_14_setB.pdf`).waitFor();
		assert.equal(await line.getByText('Sunday').count(), 0);
		// Nothing may stay approved, or the next run would publish it too.
		await line.getByRole('button', { name: 'Undo' }).click();
		await line.waitFor({ state: 'detached' });
	});

	await step('the home screen starts a pile and lists it', async () => {
		await two.goto(URLS.review);
		// The last search is still there, so a maintainer can come back to it.
		await two.getByRole('button', { name: 'Show all papers' }).click();
		await two.getByRole('link', { name: 'See list: From students' }).click();
		await two.waitForURL('**/papers/students');
		await two.getByRole('listitem').first().waitFor();
		await two.goto(URLS.review);
		await two.getByRole('link', { name: 'Review: From students' }).click();
		await two.waitForURL('**/exam/*');
		await two.getByRole('navigation', { name: 'Papers in the queue' }).getByRole('link', { name: 'From students' }).waitFor();
	});

	await step('pages ask for the queue once, and later only for changes', async () => {
		const asked: string[] = [];
		two.on('request', (request) => {
			if (request.url().includes('/api/queue')) asked.push(new URL(request.url()).search);
		});
		await two.goto(URLS.review);
		await two.getByRole('link', { name: 'See list: From students' }).click();
		await two.waitForURL('**/papers/students');
		await two.waitForTimeout(1500);
		assert.equal(asked.length, 2, `asked ${asked.length} times`);
		assert.equal(asked[0], '');
		assert.match(asked[1], /^\?since=\d+&archive=\d+$/);
	});

	await step('signing out closes the door', async () => {
		await two.getByRole('button', { name: 'Sign out' }).click();
		await two.waitForURL('**/login');
		await two.goto(`${URLS.review}/settings`);
		await two.waitForURL('**/login');
	});

	assert.deepEqual(problems, []);
	console.log('Everything works.');
} finally {
	await browser.close();
}
