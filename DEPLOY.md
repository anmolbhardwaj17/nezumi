# Deploy NEZUMI to Cloudflare Pages

The game goes to a Cloudflare Pages project called `nezumi`. Its address is https://nezumi.pages.dev.

## The one command

```
npm run deploy
```

It checks that you are logged in, builds the ship build (`npm run build:ship`), and uploads the `dist-ship/` folder with wrangler. It never uploads `dist/`. That folder is the test build and has debug tools in it.

If the project `nezumi` does not exist yet, the script creates it on the first deploy. The production branch is `main`.

## One-time login

Run this once, in a normal terminal:

```
npx wrangler login
```

A browser opens. Log in to Cloudflare and allow wrangler. You do not need to do it again until the login expires.

If you run `npm run deploy` before you have logged in, nothing is uploaded. The script prints one line telling you to log in, and puts a note on the dashboard under "Needs you". It does not open a browser and it does not ask questions.

## Check first with a dry run

```
npm run deploy -- --dry-run
```

This builds the ship build and prints:

- the exact command it would run
- how many files are in `dist-ship/`
- the total size and the biggest file
- the address the game would get

It uses no network and uploads nothing. It also warns if the build is over a Pages limit (20,000 files, 25 MB per file).

Other flags: `--skip-build` uses the `dist-ship/` that is already there. `--project <name>` and `--branch <name>` change the project and branch.

## Roll back

Option 1, in the browser (fastest):

1. Open the Cloudflare dashboard, then Workers & Pages, then `nezumi`.
2. Open Deployments.
3. Find the last good deployment, open its menu, and choose "Rollback to this deployment" (or "Rollback").

The old version is live again within a minute or so.

Option 2, redeploy an older commit:

1. `git checkout <older tag or commit>`
2. `npm run deploy`
3. `git checkout main`

Every deploy records the git commit it was built from, so the Deployments list shows which commit each one is.

## If something fails

- "Not deployed: wrangler is not logged in": run `npx wrangler login`.
- A build error: run `npm run build:ship` alone and read the last lines.
- A wrangler error: the full log is in `harness/reports/deploy/`.
