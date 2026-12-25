# PYQ apps

The tools that keep the [GEHU Haldwani PYQ archive](https://haldwani.gehu.in/pyqs/) ([gehuhaldwani/pyqs](https://github.com/gehuhaldwani/pyqs)) up to date:

- **[apps/upload](apps/upload)**: students send question papers. The site's **Upload** button opens it.
- **[apps/review](apps/review)**: maintainers compare new papers with the archive, then add, replace, rename or reject them.
- **[jobs](jobs)**: GitHub Actions that publish decisions as one commit, scan the library's Google Drive folders and clean up.

Students upload to a private inbox. Nothing is public until a maintainer publishes it.

## Run it

```sh
bun install
bun run dev
```

This starts the uploader at <http://localhost:5173> and the review app at <http://localhost:5174>, where you can sign in as a test maintainer. Files, database and papers repo are local copies in `.local/`, so nothing you do reaches the real archive. It uses the papers repo at `../pyqs-web/pyqs` if there is one. Set `PYQS_REPO` to use another copy.

| Command | Does |
| --- | --- |
| `bun run dev:reset` | Deletes `.local/` and starts fresh |
| `bun run job import-prs` | Copies the real open bot pull requests into the local queue. It only reads. Needs `GITHUB_TOKEN` |
| `bun run job scan-drive` | Scans the library's Drive folders. Needs `DRIVE_API_KEY` |
| `bun run ci` | Lint, types, builds and tests |
| `bun run test:e2e` | Uses both apps in a real browser, while they are running |

## Read more

- [docs/spec.md](docs/spec.md): how it works, and why
- [docs/setup.md](docs/setup.md): what is needed to put it online
- [PLAN.md](PLAN.md): the plan for the first uploader, kept as history

## File names

```text
subject[_SPECIALIZATION]..._type[_number][_back]_year[_month][_date][_setX].pdf
```

[`packages/core/src/naming/scheme.ts`](packages/core/src/naming/scheme.ts) uses the same pattern as the site. Change them together.

## Design

Both apps follow the PYQ site's design (`DESIGN.md` and `src/styles/global.css` on the pyqs `gh-pages` branch), so moving between them feels like the same app:

- **Whiteboard look:** the dotted background (`bg-canvas`), white `paper-card`s with 2rem corners, and pastel `sticky-note`s for callouts, using the same light and dark palette.
- **Type:** Figtree for text. Excalifont is used for handwritten `scribble` notes and the yellow "P" logo. The highlighter `marker` goes behind key words.
- **Buttons:** black pills for the main action and outlined pills for secondary ones. Blue (`#4262ff`) is for focus, selection and links.
- **Doodles:** the same hand-drawn doodles as the site, in [`Doodle.svelte`](packages/ui/src/lib/components/Doodle.svelte), ported from the site's `Doodle.astro`.

The tokens and utilities live in [`packages/ui/src/lib/theme.css`](packages/ui/src/lib/theme.css), under shadcn's token names. The shadcn `button`, `card`, `input`, `select`, `badge`, `alert` and `command` components were adjusted to match: pill buttons, 44px inputs, and paper-card corners. If you regenerate them with the shadcn CLI, those changes are lost.
