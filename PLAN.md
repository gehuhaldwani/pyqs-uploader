# PYQ Uploader — SvelteKit rewrite plan

Rewrite of [mglsj/pyqs-uploader](https://github.com/mglsj/pyqs-uploader) (Astro + Cloudflare Pages Function) as a SvelteKit app on Cloudflare Workers, with a 5‑step wizard instead of one long form. It still opens one PR per paper on [gehuhaldwani/pyqs](https://github.com/gehuhaldwani/pyqs).

## Decisions (from the grilling session)

| Topic | Decision |
| --- | --- |
| Hosting | Cloudflare **Workers** + static assets, `@sveltejs/adapter-cloudflare`. Update `UPLOADER_URL` in the pyqs site afterwards. |
| Steps | 1 Folder → 2 Upload & confirm preview → 3 Subject(s) → 4 Exam → 5 Credits (optional) → 6 Review & submit. Folder and PDF were split into separate steps after phase 5. Steps are referenced by name (`STEP.folder` …) in `schema.ts`. |
| Destination folder | Shown on step 1 ("Uploading to …", using `?title`), with a **Change** button that opens a folder picker. If `?path` is missing or invalid, picking a folder is required. |
| Naming scheme | Full scheme from the site's `src/lib/pyqs.ts`: `midsem`/`endsem`/`sessional`, optional number, multiple subjects, specialization, back, year/month/date, set. |
| Prefill | Parse the uploaded file's original name with the same parser, case-insensitive, then normalize. |
| Preview | Every page through pdf.js, rendered lazily as a scrollable list. Show page count and file size. |
| Navigation | Shallow routing: `pushState` per step, so browser Back moves between steps. |
| Persistence | Draft (PDF blob and fields) saved in IndexedDB. On reload, offer "Resume draft / Start over". Cleared on success or Start over. Contributor credits remembered in `localStorage`. |
| Forms | **sveltekit-superforms v3** + **formsnap v2** + **Zod 4** (`zod4` adapter), using shadcn-svelte's `form` and `field` components as in its [Formsnap guide](https://shadcn-svelte.com/docs/forms). One `superForm` for the whole wizard. |
| Submit | SvelteKit **form action** (`+page.server.ts`) validated with `superValidate(request, zod4(pyqSchema))`. Uses superforms' `use:enhance`. |
| Duplicates | Checked on Review against the repo tree. Shows a warning, and an "upload anyway" checkbox is needed to submit. |
| Abuse protection | Server-side checks only: 25 MB cap, `%PDF-` magic bytes, filename regex, and the path must exist in the repo tree. No captcha. |
| Folder tree source | `GET /api/tree` server route. It calls GitHub `git/trees/{branch}?recursive=1` with the App token. The tree is cached in memory per isolate for 10 minutes, with in-flight requests shared, and the response sets `Cache-Control: s-maxage=600`. This replaced the Workers Cache API idea in phase 2. In `vite dev` without App secrets, it serves `src/lib/server/sample-tree.ts`, a slice of the real tree, so the picker and duplicate check can be worked on locally. Production never loads it. |
| GitHub write | Same flow as before (branch → contents PUT → PR), hardened: every response checked, branch deleted on failure, no Node `Buffer`. |
| UI | shadcn-svelte components only (already initialised, `nova` style) + Tailwind v4 + lucide. See "shadcn components" below. |

## What the old version got wrong (fixes to carry over)

- The filename generator had no `sessional`, no exam number and no multi-subject support, but the repo already holds about 70 `…_sessional_N_…` papers.
- If the page was opened without `?path`, the path was empty and the server rejected the upload at the very end.
- The branch-creation and file-PUT responses were never checked, so a failed upload could still open an empty PR.
- It listed every installation to find the installation ID. Use `GET /repos/{owner}/{repo}/installation` instead.
- It encoded the whole path with `encodeURIComponent`, which also encodes `/`. Encode each path segment separately.
- `?title` was ignored.
- `BASE_URL` was only needed for the absolute redirect. Drop it and redirect with a relative URL.

## Routes and file layout

```
src/
  routes/
    +layout.svelte              app shell, header, step progress
    +page.svelte                wizard host: reads page.state.step, renders step component
    +page.server.ts             load: superValidate(zod4(pyqSchema)) with folder/title from ?path/?title
                                `default` action: superValidate(request) → GitHub → redirect /success
    success/+page.svelte        PR link, "Upload another to this folder"
    api/tree/+server.ts         cached repo tree → { folders: string[], files: Record<folder, string[]> }
  lib/
    pyq/
      scheme.ts                 MONTHS, EXAM_TYPES, regex, parsePyqName, buildPyqName (ported from site)
      scheme.test.ts            round-trip tests incl. real names from the repo
      schema.ts                 Zod 4 pyqSchema (full) + stepSchemas[1..5] (pyqSchema.pick(...)), shared client/server
      path.ts                   normalizePath, isValidFolder, segment encoding
    wizard/
      wizard.svelte.ts          createWizard(data.form): superForm + step state + next()/back(); set in context
      draft.ts                  IndexedDB save/load/clear of $form (idb-keyval)
      credits.ts                localStorage contributor memory
    pdf/
      preview.ts                lazy pdfjs-dist loader (dynamic import, worker via `?url`)
    server/
      github.ts                 JWT (Web Crypto/@tsndr), installation token, branch/PUT/PR/delete
      tree.ts                   fetch + Cache API wrapper
    components/
      steps/StepUpload.svelte   dropzone, folder line, PDF page list, "This is the right paper" confirm
      steps/StepSubjects.svelte repeatable {subject code, specialization} rows (min 1)
      steps/StepExam.svelte     type radio, number, back, date OR year+month, set; live filename
      steps/StepCredits.svelte  name, course, batch; "Skip"
      steps/StepReview.svelte   summary, filename, folder, duplicate warning, submit
      FolderPicker.svelte       dialog + command search over /api/tree folders
      PdfPages.svelte           IntersectionObserver-rendered canvases
      Stepper.svelte            progress indicator
    components/ui/              shadcn-svelte generated components (don't hand-edit)
```

## shadcn components

Install with `bun x shadcn-svelte@latest add …`:

| Component | Used for |
| --- | --- |
| `form`, `field`, `label` | Every field: `Form.Field` / `Form.Control` / `Form.Label` / `Form.Description` / `Form.FieldErrors` inside `Field.Group`. Use `Form.Fieldset` / `Form.Legend` / `Form.ElementField` for the subjects list and the exam-type radios. |
| `input`, `input-group` | Subject code, specialization, set, number, contributor fields |
| `radio-group` | Exam type (midsem / endsem / sessional) |
| `checkbox` | Back paper, "Pages look right", "Upload anyway" |
| `select` | Exam month |
| `calendar`, `popover` | Exact exam date picker (fills year and month) |
| `card`, `separator`, `badge` | Step container, review summary, live filename chip |
| `progress` or `breadcrumb` | Stepper and the "Uploading to …" folder trail |
| `command`, `dialog` (`drawer` on mobile) | Folder picker with search |
| `empty`, `scroll-area`, `skeleton` | Dropzone, scrollable page list, page placeholders while rendering |
| `alert` | Duplicate warning, server errors, draft-resume banner |
| `button`, `spinner`, `sonner` | Navigation, submit state, toasts |

## Superforms wiring

- **One schema, many steps.** `pyqSchema` (Zod 4) holds every field: `folder`, `file` (`z.instanceof(File)` refined to PDF and 25 MB or less), `confirmed` (literal true), `subjects` (array of `{ code, specialization }`, min 1), `type`, `no`, `back`, `year`, `month`, `date`, `set`, `contributor{name, course, batch}`, `allowDuplicate`. A `.superRefine` checks that `buildPyqName(data)` matches the site regex. `stepSchemas[n]` = `pyqSchema.pick({...})` for each step.
- **Single `<form>` around all six steps.** Inactive steps stay mounted but `hidden`, so the file input and every field are still in the form when it is submitted. Only the review step has a `type="submit"` button. "Next" is a `type="button"` that runs `validateForm({ update: true, schema: zod4(stepSchemas[step]) })` and advances only when the result is valid. An `onSubmit` guard calls `cancel()` unless on the last step.
- **Server.** `load` returns `superValidate(zod4(pyqSchema))` with `folder` prefilled from `?path`. The action runs `superValidate(request, zod4(pyqSchema))`. On failure it returns superforms' `fail(400, { form })` (which handles Files) or `message(form, …, { status })` for GitHub errors. On success it calls `redirect(303, …)`.
- **File field.** `fileProxy(form, 'file')` bound to the dropzone's `<input type="file" bind:files={$file}>`. The form needs `enctype="multipart/form-data"`. Prefill and the PDF preview read `$formData.file`.
- **Nested subjects array: use `dataType: 'json'`** (settled in phase 1). In JSON mode the client moves each File into its own `__superform_file_<path>` multipart part, and `superValidate` puts it back. This is covered by `src/lib/pyq/schema.test.ts` and was checked once in the browser. No flattening is needed. Because JSON mode posts `$form` rather than the DOM, inactive steps don't strictly have to stay mounted. Keeping them mounted and `hidden` is still simplest for focus and errors.
- **Superforms v3** (checked): exports `zod4` / `zod4Client` from `sveltekit-superforms/adapters`, and `fail`, `message`, `withFiles` and `fileProxy` from the root.
- **shadcn `form` with the `nova` style:** nova has no `form` item, so `src/lib/components/ui/form/` was written from the default registry's `form.json` (a thin formsnap wrapper over nova's `label` and `button`).

## Wizard behaviour

- **State**: `createWizard(data.form)` in `wizard.svelte.ts` wraps the `superForm`, adds `step`, and exposes `filename = $derived(buildPyqName($formData))`, `next()`, `back()` and `goTo(n)`. Step components get it from context and render `Form.Field {form}`.
- **Step changes**: `goto`-free. Use `pushState('', { step })`. Read `page.state.step ?? 1`. Clamp to the first step whose `stepSchemas` validation fails, so a deep Back/Forward can't skip validation.
- **Draft**: debounced subscription to `$formData` saves a structured clone (File included) to IndexedDB. On load, if a draft exists, show the Resume / Start over alert. Resume writes it back with `form.update(...)`, so `fileProxy` restores the input's files.
- **Step 1**: dropzone and file input. Errors for non-PDFs and files over 25 MB come from the schema's `FieldErrors` straight away (`validationMethod: 'oninput'` for this field). Run the prefill parser on the file name and write the matches into `$formData`. Ticking "Pages look right" sets `confirmed`.
- **Step 3 date**: an exact date fills year and month, as before. Year range is 2000 to the current year.
- **Step 5**: fetch the tree (already cached from the picker) and check `files[folder]` for the filename. If it exists, `allowDuplicate` must be ticked; a `.refine` in step 5's schema enforces this. Submit with superforms `enhance`, showing `$submitting` / `$delayed` as a spinner. On redirect, clear the draft.

## Server action (`+page.server.ts`)

1. `superValidate(request, zod4(pyqSchema))` runs the same schema as the client (type, 25 MB cap, filename regex). On top of that, check that the first 5 bytes are `%PDF-`. The filename is rebuilt server-side with `buildPyqName`; never trust one from the client.
2. Check that the folder exists in the cached tree. This replaces the old `startsWith("pyqs/")` check.
3. Get an installation token, then the base SHA, then create branch `upload/<yyyymmdd>-<rand>`.
4. PUT the contents with base64 from a chunked `btoa` over a `Uint8Array`. If this or the PR step fails, delete the branch.
5. Open the PR with the same body format as before (original name, file, path, details, contributor), now with `no` and the subjects list added.
6. `redirect(303, '/success?pr=' + encodeURIComponent(url))`. On error, return superforms `message(form, 'readable error', { status: 502 })` so the Review step shows it in an `Alert` and keeps the draft.

Env and bindings (`wrangler.jsonc`): vars `REPO_OWNER`, `REPO_NAME`, `BASE_BRANCH`. Secrets `APP_ID`, `PRIVATE_KEY`. Dev uses `REPO_NAME=dummy`, as before. They're declared in `src/env.ts` with SvelteKit 3's `defineEnvVars` and read from `$app/env/private`. The Cloudflare adapter passes the Worker `env` to `server.init`. The secrets are optional, so the app runs without them, and uploads and `/api/tree` then answer 503. The JWT is signed with Web Crypto in `src/lib/server/jwt.ts`, which wraps GitHub's PKCS#1 key as PKCS#8 itself, so there's no `openssl` step and no JWT dependency.

## Implementation phases

1. **Foundation**: switch to adapter-cloudflare and add `wrangler.jsonc`. Add `sveltekit-superforms@^3`, `formsnap@^2.1`, `zod@^4`, `pdfjs-dist`, `idb-keyval`, `@tsndr/cloudflare-worker-jwt` and `vitest`. Add the shadcn components listed above. Port `scheme.ts` and its tests, seeded with real filenames from the repo, then write `schema.ts`. **Spike:** a two-field superForm with a File plus a nested array, to settle JSON vs flattened subjects.
2. **Server**: `github.ts`, `tree.ts`, `/api/tree`, and the superValidate load and action. Test end to end against the `dummy` repo with one unstyled superForm.
3. **Wizard shell**: `createWizard`, the stepper, per-step `validateForm`, shallow routing and the IndexedDB draft.
4. **Steps 1–5 UI**: shadcn Form/Field components, FolderPicker and PdfPages. Validate each component with svelte-autofixer.
5. **Polish**: mobile layout, error states, success page, README (env, key conversion, deploy).
6. **Cutover**: deploy to Workers, then update `UPLOADER_URL` and its test on the pyqs `gh-pages` branch (separate PR there). Optionally make the old pages.dev URL redirect to the new one.

## Out of scope (for now)

Images-to-PDF conversion, several papers in one PR, captcha or rate limiting, user login.
