# Going live

Everything here needs an account or a decision, so it has not been done. Each step can be stopped or undone until step 7, and the current uploader keeps working until step 9.

## 1. Repository

1. Merge this branch, and rename the repo to `pyqs-apps`. GitHub redirects the old address.
2. If Cloudflare builds the uploader from this repo, turn that off or point it at `apps/upload` first. The old build settings don't match the new folders.

## 2. Tigris

1. Create a private bucket named `pyqs-inbox`. The test bucket `pyqs-step0-spike` can be deleted.
2. Create an access key that can only read and write this bucket, and delete the key used for testing.
3. Add a CORS rule. Without it, uploads and previews fail in the browser:

| Setting | Value |
| --- | --- |
| Origins | `https://uploadpyqs.gehu.in` and the review app's address |
| Methods | `GET`, `PUT` |
| Allowed headers | `content-type`, `if-none-match`, `range` |
| Exposed headers | `content-length`, `content-range`, `accept-ranges` |

## 3. Database

```sh
cd apps/review
bun x wrangler d1 create pyqs
```

Put the id it prints in `env.production` in both `apps/upload/wrangler.jsonc` and `apps/review/wrangler.jsonc`. Then create the tables and add yourself. `gh api users/mglsj --jq .id` prints the number.

```sh
bun x wrangler d1 migrations apply pyqs --remote --config wrangler.jsonc --env production
bun x wrangler d1 execute pyqs --remote --config wrangler.jsonc --env production --command "INSERT INTO maintainers (github_id, login) VALUES (<number>, 'mglsj')"
```

## 4. GitHub App "PYQ Review"

Create it in the `gehuhaldwani` organization:

- Callback URL: `https://<review address>/auth/callback`
- Webhook: off
- Repository permissions: **Actions: read and write**, nothing else
- Install it on `pyqs-apps` only

Note the client id, the app id, a new client secret and a new private key.

The publish job uses the bot that opens pull requests today, `gehu-pyqs-bot`. It needs **Contents** and **Pull requests** write access to `pyqs`.

## 5. Secrets

Run each one in the app's folder as `bun x wrangler secret put <NAME> --config wrangler.jsonc --env production`.

| Name | Upload | Review | Value |
| --- | --- | --- | --- |
| `STORAGE_URL` | yes | yes | `https://pyqs-inbox.t3.storage.dev` |
| `STORAGE_ACCESS_KEY_ID`, `STORAGE_SECRET_ACCESS_KEY` | yes | yes | from step 2 |
| `NETWORK_SECRET` | yes | | long random text |
| `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET` | yes | | a Turnstile widget for `uploadpyqs.gehu.in` |
| `JOB_SECRET` | | yes | long random text, the same as in GitHub |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | | yes | from step 4 |
| `GITHUB_APP_ID`, `GITHUB_PRIVATE_KEY` | | yes | from step 4 |
| `JOBS_REPO` | | yes | `gehuhaldwani/pyqs-apps` |
| `DRIVE_API_KEY` | | yes | the Google Drive key, so library papers open in the review app's viewer |

In the GitHub repo, under Settings, Secrets and variables, Actions:

| Kind | Name | Value |
| --- | --- | --- |
| Secret | `JOB_SECRET` | the same as above |
| Secret | `DRIVE_API_KEY` | already saved |
| Secret | `PUBLISH_APP_PRIVATE_KEY` | a private key of `gehu-pyqs-bot` |
| Variable | `PUBLISH_APP_CLIENT_ID` | the client id of `gehu-pyqs-bot` |
| Variable | `REVIEW_URL` | `https://<review address>` |

## 6. Review app

```sh
cd apps/review
bun run deploy
```

Add the address to the Worker in Cloudflare, and sign in. Then run these workflows by hand, in this order: **Update the archive list**, **Import old pull requests**, **Scan the library Drive**.

## 7. First publish

Publishing changes the real archive and closes the old pull requests it covers. Decide one or two papers first, press **Publish**, and check the commit and the site.

To rehearse first, set `PAPERS_REPO` in `publish.yml` to a test repo that the bot can write to.

## 8. Watch the CPU time

The free plan allows 10 ms per request. Check the review Worker's CPU time in Cloudflare after opening the queue. If it gets close, lower the page size in `listQueue`.

When you change submissions with SQL by hand, set `updated_at = unixepoch()` too. Open review tabs only ask for papers with a newer `updated_at`.

## 9. Switch the uploader

```sh
cd apps/upload
bun run deploy
```

This replaces the live uploader, which then stops opening pull requests. Upload a paper from a phone and follow it to the queue. To go back, choose the previous version under Deployments in Cloudflare. Remove the old `APP_ID` and `PRIVATE_KEY` secrets from this Worker once you are happy.
