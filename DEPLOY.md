# Deploy NEZUMI to Cloudflare

The game goes to a Cloudflare Worker called `nezumi` (a Worker with static assets, not a Pages project). Its address is https://nezumi.anmolbhardwaj.com.

## The one command

```
npm run deploy
```

It checks that you are logged in, builds the ship build (`npm run build:ship`), and uploads the `dist-ship/` folder with `wrangler deploy`. The command always has `--autoconfig=false` (without it wrangler rewrites package.json, vite.config.ts and .gitignore) and `--domain nezumi.anmolbhardwaj.com`. It never uploads `dist/`. That folder is the test build and has debug tools in it.

The Worker and its custom domain are set up by the same command. There is no Pages project.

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

It uses no network and uploads nothing. It also warns if the build is over a Workers assets limit (20,000 files, 25 MB per file).

Other flags: `--skip-build` uses the `dist-ship/` that is already there. `--name <worker>` and `--domain <host>` change the Worker name and the custom domain.

## Roll back

Option 1, in the browser (fastest):

1. Open the Cloudflare dashboard, then Workers & Pages, then the Worker `nezumi`.
2. Open Deployments (Versions).
3. Find the last good deployment, open its menu, and choose "Rollback to this deployment" (or "Rollback").

The old version is live again within a minute or so.

Option 2, redeploy an older commit:

1. `git checkout <older tag or commit>`
2. `npm run deploy`
3. `git checkout main`


## If something fails

- "Not deployed: wrangler is not logged in": run `npx wrangler login`.
- A build error: run `npm run build:ship` alone and read the last lines.
- A wrangler error: the full log is in `harness/reports/deploy/`.
