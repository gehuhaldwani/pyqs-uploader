# PYQ intake and review: spec

Status, 25 December 2026: built and tested on one machine, not deployed. [setup.md](setup.md) lists what is left to do online.

This turns the `pyqs-uploader` repo into `pyqs-apps`: the student uploader, a review portal for maintainers, and the jobs that publish approved papers to [gehuhaldwani/pyqs](https://github.com/gehuhaldwani/pyqs). It replaces "one bot PR per paper". `PLAN.md` describes the first uploader and stays as history.

## 1. Why

On 24 December 2026 there were 51 open bot PRs. Compared with the archive by subject code, exam type and year:

| PRs | Situation | Right outcome |
| --- | --- | --- |
| 8 | Archive has the paper, only the PR name has the exact date | Keep the archive file, take the date |
| 5 | Archive has the paper, the PR adds nothing | Reject |
| 38 | No archive match, about 10 repeat each other | Keep the best scan of each |

A PR can only say "merge this file". The real question is what an upload adds to an exam we may already have. PRs also make uploads public before review, and several show handwritten roll numbers.

File comparison does not find these duplicates. None of the 51 was byte-identical to an archive file, and a simple image hash scored phone photos of the same paper no closer than unrelated papers. Matching on exam details works.

### Goals

1. Review by exam, with every copy of a paper side by side.
2. Take the date from an upload without taking its file.
3. Keep uploads private until a maintainer approves them.
4. Show new papers in the two library Drive folders without downloading everything.
5. Publish many decisions as one commit and one site deploy.
6. Run on free plans with no payment card.

### Not in version 1

- Reading paper headers with AI or OCR.
- Importing Drive papers from before the December 2025 exams.
- Compressing PDFs or purging the papers repo's history (section 12).
- Updating the site's contributor list automatically.
- Roles. Every maintainer can review and publish.

## 2. Overview

```mermaid
flowchart LR
    S[Student] --> U[apps/upload<br/>public Worker]
    S -->|PDF, signed link| T[(Tigris: waiting PDFs)]
    U -->|signs links, checks files| T
    U --> D1[(D1: submissions, decisions)]
    G[Library Drive folders] --> A1[Action: scan Drive]
    A1 --> R
    M[Maintainer] --> R[apps/review<br/>Worker, GitHub login]
    R --> T
    R --> D1
    R -->|start| A2[Action: publish]
    A2 -->|one commit| P[gehuhaldwani/pyqs main]
    P --> W[Site deploy and thumbnails]
    P -.->|archive index sync| R
```

| Part | Choice | Reason |
| --- | --- | --- |
| Apps | Two SvelteKit apps, two Workers | The public app never holds review access |
| UI | shadcn-svelte, Tailwind 4 | Already used by the uploader |
| Data | D1 | Included in the Workers Free plan |
| Waiting PDFs | Tigris, a private S3 bucket | 5 GB free without a payment card. KV failed under load, see section 11 |
| Login | GitHub, with an allowlist | Cloudflare Access asks for payment details |
| Heavy work | GitHub Actions | Free for public repos, no 10 ms CPU limit |
| Local tools | Bun | Section 10 |

Git `main` in the papers repo stays the only source of truth for published papers. D1 holds work in progress and history. Losing it must never lose a published paper.

## 3. Repository

Rename `gehuhaldwani/pyqs-uploader` to `pyqs-apps`. GitHub redirects the old URL. Keep the uploader's deployed Worker name and `uploadpyqs.gehu.in`, which the site links to.

```text
pyqs-apps/
  apps/
    upload/            the current app, moved
    review/            the new portal
  packages/
    core/              no Svelte, no Cloudflare imports
      src/naming/      scheme, paths, form schema (from src/lib/pyq)
      src/matching/    exam keys, ranking, library file names
      src/db/          queries and row types
      migrations/      D1 SQL, the only copy
    ui/                shadcn-svelte components, theme, FolderPicker, PdfPages
  jobs/                Bun scripts run by Actions: publish, sync-archive, scan-drive, import-prs, cleanup, close-prs
  dev/                 the local setup and the browser test
  .github/workflows/
```

- `packages/ui` owns `components.json`. Add components from there with `bun x shadcn-svelte@latest add <name>`. Both apps import `@pyqs/ui/...` and point Tailwind at the package with `@source`.
- `packages/core` keeps the naming regex in step with the site's `src/lib/pyqs.ts`. Its fixtures should run in the site's tests too.

### Who holds which secret

| Place | Can do |
| --- | --- |
| Upload Worker | D1, bucket key, Turnstile secret. **No GitHub key.** |
| Review Worker | D1, bucket key, job secret, and a GitHub App ("PYQ Review") for login that can only start workflows in `pyqs-apps` |
| Actions secrets | Job secret, Drive API key, and the existing upload bot App's key, which can write to `pyqs` |

No Worker can write to the papers repo. D1 and the bucket are not append-only, so a bug in the upload app could still damage the inbox. The review app and publish job therefore validate everything again and trust nothing stored.

## 4. Matching

An **exam key** is `code|type|year`, such as `tcs704|midsem|2026`. A paper with several subject codes has one key per code. Papers that share a key are shown together as one group.

Within a group, candidates are ranked and differences are shown as labels, never hidden:

| Difference | Treatment |
| --- | --- |
| Exam number differs (sessional 1 and 2) | Separate exam, shown below as related |
| Month differs, both known | Warning |
| Back, set or specialization differs | Label. Students often mislabel these. |
| One side has no month or day | Normal. This is the "use date only" case. |

Codes without letters, such as `302_endsem_2026_dec.pdf`, get no key. They are flagged "Code incomplete" and matched loosely by digits within the chosen folder.

Matches are suggestions. The app never rejects or publishes by itself.

## 5. Data model (D1)

[`packages/core/migrations/0001_init.sql`](../packages/core/migrations/0001_init.sql) is the only copy of the schema. The parts that matter most:

- A submission goes from `awaiting_file` to `pending`, `decided` and `published`, or to `rejected`.
- `UNIQUE (source, source_ref)` keeps handled Drive files and pull requests from coming back.
- Unique indexes allow one live decision per submission, per target path and per archive file, and one open batch. They stop conflicting decisions even when two people press a button at the same moment.
- `archive_files` and `archive_keys` mirror the papers repo. `documents` holds the ready-made folder list for the uploader.
- `redirects` records the old path of every renamed paper. Nothing uses it yet.

The bucket holds only `pdf/<submission id>`.

## 6. Upload app

The six-step form stays. Only submitting changes, because the Worker currently reads the whole PDF and converts it to base64.

1. `POST /api/submissions` sends the details, file size and Turnstile token as JSON. The server validates with the shared schema, checks that the folder exists and that there is room, then creates an `awaiting_file` row. It returns an ID, a random ticket and an upload link, all valid for 10 minutes.
2. The browser sends the PDF straight to the bucket. The link only accepts that exact size, `Content-Type: application/pdf`, and a name that isn't taken, so it can't be reused or used for something else.
3. `POST /api/submissions/:id/complete` sends the ticket. The server reads the size and the first bytes from the bucket, and moves the row to `pending`. Repeating it is safe.
4. The success page links to `/s/:id`, a private-by-link page showing **Received**, **Approved**, **Added** (with a link to the paper), **Already in the archive** or **Not added** with the reason.

Other changes:

- `/api/tree` sends the folder list stored in D1, so the app no longer calls GitHub.
- The review step also warns when the same exam exists under a different name: "We already have this paper. You can still send it if yours is clearer or you know the exact date."
- Tell students to cover their roll number before scanning.
- The student's own file name stays in the browser, because it can hold their name or roll number. Uploads are listed under a name made from the details they entered.
- **Edit PDF** on the upload step rotates, moves and removes pages, and hides parts such as a name or roll number. It uses [EmbedPDF](https://www.embedpdf.com) (Apache 2.0), which runs in the browser and loads only when the editor is opened, about 3 MB. **Done** finishes a copy: it removes what is under the boxes, then puts the pages as they look into a new PDF, so hidden parts, removed pages, comments, attachments and the author's name aren't in it. If that fails, the editor keeps every change. The edited file is what gets uploaded, and it replaces the saved draft straight away. The original stays in the tab until another file is chosen, and never reaches the server.
- Superforms runs in SPA mode with the same Zod schema.

### Abuse limits

- Turnstile is checked on the server for step 1.
- 30 submissions an hour per network. It is this high because many students share the campus IP address.
- 300 submissions a day in total, and none once waiting files reach 4 GB of the 5 GB. The form then says the inbox is full and keeps the student's draft.

Reservations check all three limits in the same insert. Invalid and unfinished uploads hold their space until cleanup, and count for the whole day even after deletion. A signed link must expire before cleanup can delete its file.

Subject codes and specializations allow 20 characters each, sets 10 and file names 255 including the extension. JSON requests allow 64 KiB, or 8 MiB for archive, submission and batch jobs.

All these numbers live in [`limits.ts`](../packages/core/src/limits.ts).

## 7. Review app

`ssr = false` for all pages. The server only returns JSON, which keeps CPU use low.

### Login

GitHub App sign-in with `state` and PKCE. The server looks up the user's numeric ID in `maintainers`, then stores a hashed session for 7 days and sets a `__Host-` cookie (`HttpOnly`, `Secure`, `SameSite=Lax`). The GitHub token is thrown away after login.

`hooks.server.ts` **blocks every route by default**. Only the login routes are open, and `/api/jobs/*` needs the job secret instead of a session. Requests that change data must have a matching `Origin` header. The first maintainer is added with a migration command. Others are added on the Settings page.

### Screens

**Home.** Four piles, one for each kind of decision: From students, New from the library, Already in the archive, Missing details. Every exam is in exactly one. **Review** opens the first paper in a pile and moves through that pile, and **See list** shows it. One search box looks through every pile. The browser loads the papers in pages of 300 and groups them itself, which keeps each request short. Later loads in the same tab only ask for papers whose `updated_at` changed, unless the archive list was updated.

**Exam.** The main screen:

- Archive copies on the left, candidates on the right, pages scrolling together. Zoom and rotate.
- Editable details: subjects, type, number, back, date, set, folder. The final path updates live. A folder that isn't in the archive gets a warning by its field and next to the buttons, and can still be used.
- Actions, each with a keyboard shortcut that can be turned off in Settings. After each one a message offers **Undo** for 10 seconds, which puts the paper back as it was sent. Shortcuts that decide do nothing while a button has keyboard focus:

| Action | Result |
| --- | --- |
| **Add** | Publish the candidate as a new paper |
| **Replace file** | Use the candidate's file and remove the archive file. The best details from both are kept. |
| **Use details only** | Rename the archive file, for example to add the date. The candidate's file is dropped. |
| **Reject** | Reasons: already have it, unreadable, wrong paper, not a question paper, other |

- **Rename** on the archive copy gives an archive paper another name or folder without using up a candidate, for example when two different papers share a name. It is a `use_details` decision without a submission. From then on the old name counts as free, so a candidate can take it, and both changes go out in the same commit. The rename can't be undone while another decision needs the old name. A batch with only one of the two is refused, and so are renames that wait for each other in a circle. Once publishing has started, the old name is free only after the archive list is updated.
- **Edit pages** rotates, splits, reorders and removes pages of the candidate. The browser only shows the result. `submissions.pages` keeps the list of pages, and the publish job makes the new PDF, so no edited copy is stored and the original stays as it is. **Use details only** ignores these changes.
- Library papers open in the same viewer. The Worker passes the file through from Google Drive without reading it. A library file can only be added or used as a replacement once the viewer has opened it. The decision carries that file's checksum, and is refused if the library has changed the file since. Without `DRIVE_API_KEY` they open in Google's viewer, which has no page tools.
- Choosing one candidate offers to reject the others as "already have it". If the details were corrected to another exam, the other copies stay in the queue. The server checks this again, because someone may have corrected another copy in the meantime.
- Corrections that are neither saved nor decided on stay in the browser tab, so going to another paper and back keeps them.
- Replacing or renaming an archive copy with a different exam number asks first.
- A copy that adds a date to the archive paper is shown first. Otherwise the library scan is.
- When the chosen file has no month or day but another copy does, the date is filled in from that copy.
- If edited details match an archive paper, it opens beside the candidate straight away and the edits stay. When the names are identical, **Add** is hidden.

**Ready to publish.** Every decision waiting to go out, as a plain list of files added, replaced and renamed, with **Edit** and **Undo** on each and one **Publish** button. **Edit** opens the paper again with the details and page changes it was decided with. **Undo** puts it back as it was sent. Publishing asks first and says what will change. Only the papers on the list are published, so one approved in the meantime waits for the next time. Clearing **Update the site right away** (skip CI) saves the papers to the archive without starting a site build. It is on for every new publish.

**History.** The newest 200 decisions appear first, and **Show older decisions** adds more. In the API, pass the returned `next` as `before` for older decisions. Each page includes the batches it mentions, plus the newest 50 batches on the first page. Past batches with their commit, who decided, and any failures with **Try again**.

**Settings.** At least one maintainer must stay active. Maintainers, storage used, last run of each job, and **Scan Drive now**.

### Working together

Opening an exam claims its submissions for 10 minutes, renewed while the page is open. Others see "Asha is reviewing this" and can take over. Claims are a courtesy: the unique indexes in section 5 are what stop two conflicting decisions. A losing request gets a 409 and the screen reloads.

### Endpoints

| Route | Purpose |
| --- | --- |
| `GET /api/queue?after=` | Papers waiting for review, 300 at a time |
| `GET /api/submissions/:id/file`, `GET /api/archive/file?path=` | Address of a waiting or published PDF |
| `GET /api/archive?code=` or `?folder=` | Related archive papers |
| `PATCH /api/submissions/:id` | Correct details or folder |
| `POST /api/claims` | Claim, renew or take over |
| `GET /api/submissions/:id/version` | Checksum of a library paper, sent back as `seenMd5` when deciding |
| `POST /api/decisions`, `DELETE /api/decisions/:id`, `POST /api/decisions/:id/retry` | Decide (returns `{ id, target, rejected }`, with a null target for rejection and the ids of the other copies rejected), undo, try again |
| `POST /api/batches`, `GET /api/batches` | Publish the listed decisions, and history |
| `POST /api/run/:job` | Start a job |
| `/api/settings`, `/api/maintainers`, `/api/redirects` | Settings |
| `/api/jobs/*` | Used by Actions only |

Archive PDFs load from `raw.githubusercontent.com`. Drive PDFs use Google's embedded preview until they are published.

## 8. Publishing

`publish.yml` runs `jobs/publish.ts` when the review app starts it. Only one run at a time.

1. Fetch the queued batch and clone `main` with `--bare --filter=blob:none`, so 1 GB of PDFs is not downloaded. The commit is built without a working folder.
2. For each decision, check again that:
   - the target path is safe and its name parses;
   - the target does not exist, unless it is the file being replaced;
   - the target doesn't clash with a name or folder that differs only in case;
   - the archive file still has the blob the maintainer saw.
3. For Drive additions and replacements the review app saves the Drive MD5 at approval when configured. If metadata is unavailable the decision waits for another try. Publishing compares the original bytes before editing and asks for a new review if they changed. Older decisions without a checksum still work. Get new files from the review app or Drive, and check that they are readable PDFs under 25 MiB. For student uploads, the job removes what the file says about its sender: author, title, attachments, comments and hidden form fields. A file without those is published byte for byte.
4. Apply everything, then make **one commit** as the bot, with contributor credits a `Pyqs-Batch: <id>` line and one `Pyqs-Decision: <id>` line per paper. Names lose every character that could mean something to Git or GitHub.
5. Push normally, never with force. If `main` moved, fetch and start again from step 2, up to three times.
6. Report results. The app marks decisions done, then the cleanup job deletes the published PDFs from the bucket.

If only part of a sheet is kept, the job renders the chosen pages into a fresh PDF so shared resources cannot reveal removed content. These pages lose selectable text. Rendering targets 200 dpi and reduces resolution to fit the size limit. Complete sheets can keep their original images and text.

One bad file fails only its own decision. If a run dies after pushing, the next run finds these lines and marks the papers done instead of publishing twice.

Without a site update, the commit title ends in `[skip ci]`, so GitHub starts neither the deploy nor the thumbnail workflow. The choice is stored with the batch and survives a retry. Nothing is lost: both workflows compare the whole archive, so the next push, or a manual run, catches up.

The push uses the App's token, not the default `GITHUB_TOKEN`, whose pushes would not trigger the papers repo's deploy and thumbnail workflows.

Workflow logs are public, so jobs print IDs and counts, never contributor names or file contents.

**Renames change public URLs.** A paper's page address comes from its file name, so "Use details only" breaks old links and separates readers from annotations they saved on that paper. Version 1 only records the old paths.

## 9. Other jobs

| Job | Runs | Does |
| --- | --- | --- |
| `sync-archive` | After each publish, and daily | Sends changes in the papers repo's file list to D1 and rebuilds `archive-tree` |
| `scan-drive` | Daily, and on request | Lists both library folders and adds unseen papers as `drive` submissions, without the files |
| `cleanup` | Daily | Deletes rejected files after 30 days, abandoned uploads after 1 hour, old sessions and network hashes |
| `import-prs` | Once | Copies open bot PRs into the inbox. It only reads from GitHub |
| `close-prs` | After each publish | Comments on the old PR of each decided paper, closes it and deletes its branch |

Cleanup claims files in D1 before deleting them. Undo stops at that point and a failed deletion is retried. The hour for PR imports starts from import or the latest upload link, regardless of PR age. A closed PR whose branch deletion failed is retried without commenting again.

Publish calls the same serialized archive workflow as the daily schedule. Only sync jobs share that queue, so a scheduled sync cannot displace a waiting publish.

Jobs send changes in chunks of about 200 rows, so no request comes near the CPU limit. They are Actions rather than Cloudflare cron triggers because SvelteKit's adapter owns the Worker and has no scheduled handler.

GitHub turns off schedules in public repos after 60 days without repo activity. The queue shows a warning when a job has not run for 3 days.

### Library Drive

Sources, from the site's About page:

- Haldwani: `1hg13Fqkq6yIq-IwNRcW3EhYeRVyZnX-_`
- Bhimtal: `1pRpVF6vs7-EFgUBcVXgcxmHswz1MeM7a`

Both campuses sit the same exams, so a paper may be in either or both. Copies share an exam key and appear together.

- Scan folders for 2025 and later, and import exams from December 2025 onwards. An end sem paper from 2025 without a month is imported too, because it could be from December. On 24 December 2026, Haldwani had 433 PDFs for 2026. 401 had a readable subject code and about 151 looked new. Bhimtal had no 2026 folder yet. The first full scan on 25 December 2026 imported 955 papers in 22 seconds: 737 from Haldwani and 218 from Bhimtal.
- Folder and file names are inconsistent, so `parseLibraryName(name, folderPath)` returns whatever it finds and lists what is missing. It never guesses. Papers with gaps, such as `BBA DSE F3 CORPORATE TAX PLANNING.pdf`, go to **Needs details**.
- The folder is suggested from archive papers with the same subject code.
- Use the Drive API with an API key, and remember Drive file IDs so handled papers never return.

## 10. Local development

Bun is the package manager, workspace tool, script runner, test runner and runtime.

| Need | Command |
| --- | --- |
| Install | `bun install`, with shared versions in a workspace `catalog` |
| Everything | `bun run dev` (upload on 5173, review on 5174, stand-ins on 5175) |
| Start fresh | `bun run dev:reset` |
| Run a job | `bun run job scan-drive`, while the apps are running |
| Tests | `bun run test` |
| Browser test | `bun run test:e2e`, while the apps are running |
| Everything CI runs | `bun run ci`: Biome, types, builds, tests |
| CLIs | `bun x wrangler`, `bun x shadcn-svelte` |

`dev/services.ts` stands in for Tigris (it checks signatures, sizes and CORS like the real one), GitHub's file list and GitHub Actions. Papers are published to `.local/papers.git`, a copy that shares files with your clone of the papers repo and never changes it.

Vite stays because SvelteKit is built on it, and Wrangler stays for D1 and deploys. Bun runs both.

Checked on this repo with Bun 1.5.0 on Windows:

- `bun --bun vite dev` serves the page and `/api/tree`.
- `bun test` passes 335 of the 347 existing Vitest tests as they are. `schema.test.ts` fails to load because Superforms imports `$app/state`. Its server-side form tests go away with the form action, and the schema tests will no longer import Superforms.

Checked on a throwaway app with SvelteKit 3.4.1, `adapter-cloudflare` 9.0.1 and Wrangler 4.169.1:

- Local D1 works under the Bun runtime.
- Two dev servers can share one local D1 folder, but starting them at the same moment under `wrangler dev` can lock it.

Setup rules that came out of it:

- Read bindings with `import { env } from 'cloudflare:workers'`. `event.platform` was undefined in this setup.
- Leave `main` out of `wrangler.jsonc`. The adapter refuses to build with it.
- Give `platformProxy.persist.path` an absolute path ending in `/v3`, built from `import.meta.url`. Bun on Windows fails with `EEXIST` when a path starting with `..` already exists.
- Run migrations with `--local --persist-to` and the same folder without `/v3`, which Wrangler adds itself.

Both apps use one local D1 folder, so an upload in one appears in the other. Locally, sign-in offers a test maintainer. Production builds leave that code out.

## 11. Build order

Each step ends with something that works.

**0. Prove the risky parts.** A throwaway Worker on the real free account.
- Stream a 25 MiB PDF into KV and back to a browser, 20 times, with no CPU limit errors. **CPU passed** at 0 to 1 ms per logged upload. **KV failed under load** on 25 December 2026: single uploads of 15 to 25 MiB all worked, but 24 of 30 uploads of 25 MiB failed with `KV PUT failed: 500` when two or four ran at once. Uploads of 5 MiB worked four at once. So waiting PDFs moved to Tigris. There, 29 of 29 uploads came back identical, and links refused a wrong size, a wrong type, a second upload and an expired time.
- Load a small `ssr = false` SvelteKit page and a D1 query, and sign in with GitHub.
- Run local D1 under Bun. **Passed**, see section 10.

**1. Workspace.** Rename the repo, move the app, split out `core` and `ui`, and switch to `bun test`.
- *Done when the uploader still deploys and opens PRs exactly as before.*

**2. Database, matching and archive sync.**
- *Done when tests on the 51 real PR names, against papers commit `bf9e732`, find the same 13 archive matches and flag the four PRs with number-only codes.*

**3. Review app and PR import.** `import-prs` copies the open bot PRs into the inbox. It leaves PRs from people alone.
- *Done when all of them can be reviewed and decided.*

**4. Publishing.** First to a test repo, then to `pyqs`. After a decision is published or rejected, the job comments on the old PR, closes it and deletes its branch.
- *Done when the PR backlog is cleared in a few commits, and killing a run halfway publishes nothing twice.*

**5. Switch the uploader** to the inbox, and remove its GitHub key.
- *Done when a phone upload reaches the queue and its status page updates after publishing.*

**6. Drive scan.**
- *Done when a second scan adds nothing, and decided papers stay gone.*

PRs keep working until step 5. To go back, redeploy the previous uploader version and restore its key.

### Tests that matter most

- Every route in the review app returns 401 without a session, by looping over the route list.
- Two maintainers deciding the same exam at once: one wins, one gets a 409.
- Publishing when `main` moved, when the archive file changed, and when a run is repeated.
- Upload with a wrong size, an expired ticket, a reused ticket and a full inbox.
- `parseLibraryName` on real names from both Drive folders.

## 12. Limits and later work

| Free limit | Amount | Notes |
| --- | --- | --- |
| Worker CPU | 10 ms per request | The main risk, tested in step 0 |
| Worker requests | 100,000 a day | Both apps together |
| Tigris | 5 GB | 51 PRs were 112 MB |
| D1 | 500 MB per database, 5 million rows read a day | Expected use is a few MB |

Going over a limit causes errors, not charges. File storage sits behind [`storage.ts`](../packages/core/src/storage.ts) and works with any S3 bucket, so moving later touches one module.

D1 on the free plan can be restored to any point in the last 7 days.

Later, in rough order: AI header reading for **Needs details**, redirects for renamed papers, and shrinking the papers repo. For the last one, compress large PDFs first (208 files over 1 MB hold 507 of 1,183 MB) and purge history once afterwards. A purge alone saves only about 240 MB of 1,293 MB.

## 13. Decisions

- **Renamed papers.** Old paths are recorded in `redirects`. The site doesn't use them yet.
- **Review address.** `reviewpyqs.gehu.in` is the working name. Any address works.
- **First maintainer.** `mglsj`. Others are added in Settings.

The Drive scan uses the official Drive API with an API key. Its Standard Tier needs no card and never charges. Do not enrol the project in the Scaled Tier or link a billing account. A full scan of both drives costs about 120,000 of the 325,000 quota units allowed per minute.
