# PYQ Uploader

Lets students upload a previous year question paper (PYQ) to the [GEHU Haldwani PYQ archive](https://haldwani.gehu.in/pyqs/) ([gehuhaldwani/pyqs](https://github.com/gehuhaldwani/pyqs)). Each upload becomes a pull request that a maintainer reviews before it goes live.

The pyqs site's **Upload** button opens this app as `/?path=/pyqs/<folder>/&title=<folder title>`. It also works on its own: the student then picks the folder.

## How it works

A six-step form:

1. **Folder.** Where the paper goes. When opened from the site, this is already filled in and just needs confirming, with quick picks for subfolders such as `mid` / `end`. Otherwise the student searches the repo's folders.
2. **Upload.** Pick the PDF. Every page is shown so the student can check for missing or sideways pages before they continue. If the file is already named like `tcs101_midsem_2023.pdf`, the later steps are filled in from the name.
3. **Subject.** One or more subject codes, each with an optional specialization (`F1`, `ACCA`, …).
4. **Exam.** Type (mid sem, end sem or sessional), number, back paper, year, month, exact date and set.
5. **Credits.** Optional: name, course and batch. Remembered on the device for next time.
6. **Review.** The final file name and path, and a warning if that file already exists. Then upload.

These details build the file name, following the site's naming scheme:

```text
subject[_SPECIALIZATION]..._type[_number][_back]_year[_month][_date][_setX].pdf
```

[`src/lib/pyq/scheme.ts`](src/lib/pyq/scheme.ts) uses the same regex as the site's parser. Its tests run against one real file name of each shape found in the repo.

The form is saved in the browser (IndexedDB, PDF included) as you go. A reload or a closed tab offers to resume. Browser Back and Forward move between steps.

On submit, the server checks everything again:

- the schema
- that the file really is a PDF
- that the folder exists in the repo
- that the file name isn't already taken, unless the student chose to replace it

Then a GitHub App creates a branch, commits the PDF and opens the PR. If a later step fails, the branch is deleted again.

## Stack

- [SvelteKit 3](https://svelte.dev/docs/kit) + Svelte 5 on **Cloudflare Workers** (`@sveltejs/adapter-cloudflare`)
- [Superforms](https://superforms.rocks) + [Formsnap](https://formsnap.dev) + Zod 4: one form for all six steps, with per-step validation
- [shadcn-svelte](https://shadcn-svelte.com) components (`nova` style) and Tailwind CSS 4, restyled to the PYQ site's design (see below)
- [pdf.js](https://mozilla.github.io/pdf.js/) for the page preview, loaded only once a file is picked
- [Bun](https://bun.sh) as the package manager and Vitest for tests

## Design

The uploader follows the PYQ site's design (`DESIGN.md` and `src/styles/global.css` on the pyqs `gh-pages` branch), so moving from the site to the uploader feels like the same app:

- **Whiteboard look:** the dotted background (`bg-canvas`), white `paper-card`s with 2rem corners, and pastel `sticky-note`s for callouts, using the same light and dark palette.
- **Type:** Figtree for text. Excalifont is used for handwritten `scribble` notes and the yellow "P" logo. The highlighter `marker` goes behind key words.
- **Buttons:** black pills for the main action and outlined pills for secondary ones. Blue (`#4262ff`) is for focus, selection and links.
- **Doodles:** the same hand-drawn doodles as the site, in [`Doodle.svelte`](src/lib/components/Doodle.svelte), ported from the site's `Doodle.astro`.

The tokens and utilities live in [`src/routes/layout.css`](src/routes/layout.css), under shadcn's token names. The shadcn `button`, `card`, `input`, `select`, `badge`, `alert` and `command` components were adjusted to match: pill buttons, 44px inputs, and paper-card corners. If you regenerate them with the shadcn CLI, those changes are lost.

## Setup

```sh
bun install
bun run dev
```

That's enough to work on the UI. Without the GitHub App secrets:

- `/api/tree` serves a sample of the real folder tree (dev only), so the folder picker and duplicate check work.
- The page shows "Uploads are switched off", and submitting returns that message.

To test real uploads, copy `.dev.vars.example` to `.dev.vars` and fill it in:

```sh
APP_ID=123456
PRIVATE_KEY="-----BEGIN RSA PRIVATE KEY-----\n...\n-----END RSA PRIVATE KEY-----"
```

`PRIVATE_KEY` is the App's key exactly as GitHub downloads it (PKCS#1). PKCS#8 also works, and the line breaks can be written as `\n`. There's no need to convert it with `openssl`. In development, uploads go to the throwaway `gehuhaldwani/dummy` repo (see `wrangler.jsonc`).

### GitHub App

The App needs these repository permissions:

- **Contents:** read and write (create the branch and commit the PDF)
- **Pull requests:** read and write (open the PR)

Install it on the PYQ repo, and on `dummy` for testing. The server finds the installation from the repo, and asks for a token limited to that one repo and those two permissions.

## Configuration

| Variable      | Where              | Purpose                                      |
| ------------- | ------------------ | -------------------------------------------- |
| `REPO_OWNER`  | `wrangler.jsonc`   | Owner of the PYQ repo (`gehuhaldwani`)       |
| `REPO_NAME`   | `wrangler.jsonc`   | `pyqs` in production, `dummy` in development |
| `BASE_BRANCH` | `wrangler.jsonc`   | Branch PRs target and the folder tree comes from |
| `APP_ID`      | secret             | GitHub App ID                                |
| `PRIVATE_KEY` | secret             | GitHub App private key (PEM)                 |

They're declared in [`src/env.ts`](src/env.ts) (SvelteKit 3 `defineEnvVars`) and read from `$app/env/private`.

## Scripts

| Command              | Does                                          |
| -------------------- | --------------------------------------------- |
| `bun run dev`        | Dev server                                    |
| `bun run test`       | Unit tests (naming scheme, schema, GitHub client, JWT, PR text) |
| `bun run check`      | `svelte-check` type checking                  |
| `bun run build`      | Production build into `.svelte-kit/cloudflare` |
| `bun run deploy`     | Build and `wrangler deploy --env production`  |
| `bun run cf-typegen` | Regenerate Cloudflare binding types           |

## Deploy

```sh
bunx wrangler login
bunx wrangler secret put APP_ID --env production
bunx wrangler secret put PRIVATE_KEY --env production
bun run deploy
```

Then point the site's uploader link (`UPLOADER_URL` in the site's `src/utils/url.ts`, on the `gh-pages` branch) at the Worker's URL.

## Project layout

```text
src/
  env.ts                     env var declarations
  routes/
    +page.svelte             the six-step wizard
    +page.server.ts          form load and upload action
    success/                 thank-you page with the PR link
    api/tree/+server.ts      repo folders and file names (cached for 10 minutes)
  lib/
    pyq/                     naming scheme, Zod schema, folder paths
    wizard/                  wizard state, IndexedDB draft, saved credits, folder tree client
    server/                  GitHub App client, JWT signing, PR text, tree cache, dev sample tree
    pdf/                     lazy pdf.js loader
    components/wizard/       steps, stepper, folder picker, PDF preview
    components/ui/           shadcn-svelte components (generated)
```

`components/ui/form` comes from the default shadcn-svelte registry, because the `nova` style doesn't have one. It wraps nova's `label` and `button`.
