#!/usr/bin/env node
// P7-199 / P7-420: one-command Cloudflare deploy of the SHIP build (dist-ship/, never dist/) as the Worker "nezumi" with static assets.
//   npm run deploy                  login check, `npm run build:ship`, then `wrangler deploy --assets dist-ship ...`
//   npm run deploy -- --dry-run     builds, prints the exact command, file count and size; no network, no wrangler call
// Flags: --dry-run  --skip-build (use the dist-ship/ already there)  --name <worker> (default nezumi)  --domain <host> (default nezumi.anmolbhardwaj.com)
// Always --autoconfig=false: without it wrangler rewrites package.json, vite.config.ts and .gitignore (2026-11-27).
// Not logged in (or login state unknown, for example offline): one plain line, one Needs-you notice, exit 0. It never
// runs `wrangler login`, never prompts and never opens a browser. Anmol runs `npx wrangler login` once. See DEPLOY.md.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ROOT, R, PATHS, parseArgs, checkCliArgs } from './lib.mjs';
import { addNotice, openNotices, readNotices } from './notice.mjs';

export const KNOWN = ['dry-run', 'skip-build', 'name', 'domain'];
export const BOOLEANS = ['dry-run', 'skip-build', 'help', 'h'];
export const USAGE = 'usage: npm run deploy [-- --dry-run] [--skip-build] [--name nezumi] [--domain nezumi.anmolbhardwaj.com]';
export const DEFAULT_NAME = 'nezumi';
export const DEFAULT_DOMAIN = 'nezumi.anmolbhardwaj.com';
export const COMPAT_DATE = '2026-11-01';
export const DIST_DIR = 'dist-ship';
export const NOT_LOGGED_IN_LINE =
  'Not deployed: wrangler is not logged in to Cloudflare. Run `npx wrangler login` once, then run `npm run deploy` again.';
export const NOTICE_TEXT = 'Run `npx wrangler login` once so `npm run deploy` can publish NEZUMI to Cloudflare.';
// Workers static assets limits (free plan): 20,000 files, 25 MiB per file.
export const ASSET_MAX_FILES = 20000;
export const ASSET_MAX_FILE_BYTES = 25 * 1024 * 1024;

/** Parses argv. Returns { exit, text } for --help or a bad flag, else { opts }. */
export function parseDeployArgs(argv) {
  const args = parseArgs(argv, { booleans: BOOLEANS });
  const bad = checkCliArgs(args, KNOWN, USAGE);
  if (bad.exit !== null) return { exit: bad.exit, text: bad.text };
  const name = (v, d) => (typeof v === 'string' && v.trim() ? v.trim() : d);
  const worker = name(args.name, DEFAULT_NAME);
  const domain = name(args.domain, DEFAULT_DOMAIN);
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(worker)) return { exit: 2, text: `bad --name "${worker}": use letters, digits and dashes\n\n${USAGE}` };
  if (!/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/i.test(domain) || !domain.includes('.')) return { exit: 2, text: `bad --domain "${domain}": use a host name like ${DEFAULT_DOMAIN}\n\n${USAGE}` };
  return { opts: { dryRun: !!args['dry-run'], skipBuild: !!args['skip-build'], worker, domain } };
}

/** The wrangler argument list for the deploy (no shell: each entry is one argument). */
export function deployArgs({ worker, domain }) {
  return ['--no-install', 'wrangler', 'deploy', '--name', worker, '--assets', DIST_DIR, '--compatibility-date', COMPAT_DATE, '--autoconfig=false', '--domain', domain];
}
/** The printable command line for those arguments. */
export function deployCommandLine(opts) {
  return ['npx', ...deployArgs(opts)].join(' ');
}

/** Reads `wrangler whoami` output. Unknown (empty, timeout, offline error) counts as not logged in. */
export function isLoggedIn({ status, output }) {
  const text = String(output ?? '');
  if (status !== 0) return false;
  if (/not (logged in|authenticated)|not authenticated/i.test(text)) return false;
  return /you are logged in/i.test(text);
}

/** Walks a folder: { files, bytes, biggest: { path, bytes } }. */
export function dirStats(dir) {
  let files = 0;
  let bytes = 0;
  let biggest = { path: '', bytes: 0 };
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile()) {
        const n = fs.statSync(p).size;
        files++;
        bytes += n;
        if (n > biggest.bytes) biggest = { path: path.relative(dir, p), bytes: n };
      }
    }
  };
  walk(dir);
  return { files, bytes, biggest };
}
export const fmtMB = (b) => `${(b / 1048576).toFixed(1)} MB`;

/** Problems that make dist-ship/ unfit to publish (empty list: fine). */
export function shipProblems(dir, stats) {
  const out = [];
  if (!fs.existsSync(path.join(dir, 'index.html'))) out.push(`${DIST_DIR}/index.html is missing`);
  if (!fs.existsSync(path.join(dir, 'sw.js'))) out.push(`${DIST_DIR}/sw.js is missing (this is not the ship build: run npm run build:ship)`);
  if (stats.files > ASSET_MAX_FILES) out.push(`${stats.files} files is over the Workers assets limit of ${ASSET_MAX_FILES}`);
  if (stats.biggest.bytes > ASSET_MAX_FILE_BYTES) out.push(`${stats.biggest.path} is ${fmtMB(stats.biggest.bytes)}, over the Workers assets limit of 25 MB per file`);
  return out;
}

/** Adds the Needs-you notice unless the same text is already open. Returns true when it added one. */
export function ensureLoginNotice(list, text = NOTICE_TEXT) {
  if (openNotices(list).some((n) => n.text === text)) return { list, added: false };
  const r = addNotice(list, text);
  return { list: r.list, added: true, notice: r.notice };
}

const wranglerEnv = () => ({
  ...process.env,
  CI: '1', // non-interactive: wrangler never prompts
  WRANGLER_SEND_METRICS: 'false',
  WRANGLER_LOG_PATH: R('harness', 'reports', 'deploy'),
  BROWSER: 'none',
});

function sh(cmd, args, extra = {}) {
  const r = spawnSync(cmd, args, { cwd: ROOT, encoding: 'utf8', env: wranglerEnv(), stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 << 20, ...extra });
  return { status: r.status ?? 1, output: `${r.stdout ?? ''}${r.stderr ?? ''}`, error: r.error };
}

/** Local, read-only login check: `wrangler whoami`, 45 s limit, no prompt. */
export function checkLogin(run = sh) {
  const r = run('npx', ['--no-install', 'wrangler', 'whoami'], { timeout: 45000 });
  return isLoggedIn(r);
}

function build() {
  console.log('deploy: building the ship build (npm run build:ship) ...');
  const b = sh('npm', ['run', '-s', 'build:ship']);
  if (b.status !== 0 || !/built in/.test(b.output)) {
    console.log(`deploy: build:ship failed\n${b.output.split('\n').slice(-25).join('\n')}`);
    return false;
  }
  return true;
}

export function main(argv, deps = {}) {
  const log = deps.log ?? console.log;
  const parsed = parseDeployArgs(argv);
  if (!parsed.opts) {
    log(parsed.text);
    return parsed.exit;
  }
  const { dryRun, skipBuild, worker, domain } = parsed.opts;
  const dir = R(DIST_DIR);

  if (!dryRun) {
    const loggedIn = (deps.checkLogin ?? checkLogin)();
    if (!loggedIn) {
      log(NOT_LOGGED_IN_LINE);
      const file = deps.noticeFile ?? PATHS.notices;
      const r = ensureLoginNotice(readNotices(file));
      if (r.added) {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, r.list.map((n) => JSON.stringify(n)).join('\n') + '\n');
      }
      return 0;
    }
  }

  if (!skipBuild && !(deps.build ?? build)()) return 1;
  if (!fs.existsSync(dir)) {
    log(`deploy: ${DIST_DIR}/ does not exist. Run npm run build:ship first.`);
    return 1;
  }
  const stats = dirStats(dir);
  const problems = shipProblems(dir, stats);
  const line = deployCommandLine({ worker, domain });

  if (dryRun) {
    log('deploy: dry run, no network, nothing published.');
    log(`command: ${line}`);
    log(`folder:  ${DIST_DIR}/`);
    log(`files:   ${stats.files}`);
    log(`size:    ${fmtMB(stats.bytes)} (${stats.bytes} bytes), biggest ${stats.biggest.path} ${fmtMB(stats.biggest.bytes)}`);
    log(`url:     https://${domain}`);
    for (const p of problems) log(`PROBLEM: ${p}`);
    log(problems.length ? 'result:  would NOT deploy (fix the problems above)' : 'result:  ok, ready to deploy');
    return problems.length ? 1 : 0;
  }

  if (problems.length) {
    for (const p of problems) log(`deploy: ${p}`);
    return 1;
  }
  log(`deploy: ${line}`);
  const r = sh('npx', deployArgs({ worker, domain }));
  log(r.output.trim());
  if (r.status !== 0) {
    log('deploy: wrangler failed (see above).');
    return 1;
  }
  log(`deploy: done. Live at https://${domain}`);
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  process.exitCode = main(process.argv.slice(2));
}
