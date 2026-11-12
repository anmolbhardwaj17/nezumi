#!/usr/bin/env node
// P7-212: keep the monitor dashboard alive. A plain `node dashboard.mjs` dies with the shell session.
//   node harness/bin/dashkeep.mjs start    start a detached supervisor (own session), no-op when the port answers
//   node harness/bin/dashkeep.mjs stop     stop the supervisor and the dashboard it runs
//   node harness/bin/dashkeep.mjs status   up/down, pids
// The supervisor runs dashboard.mjs, restarts it a few seconds after it exits, and kills and restarts it
// when the port stops answering for HUNG_MS. Log: harness/reports/dashboard.log, pidfile: harness/reports/dashkeep.pid.json
// (both git-ignored under harness/reports/).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const REPORTS = path.join(ROOT, 'harness', 'reports');
const PIDFILE = path.join(REPORTS, 'dashkeep.pid.json');
const LOGFILE = path.join(REPORTS, 'dashboard.log');
const PORT = Number(process.env.NEZUMI_DASHBOARD_PORT || 4477);

const RESTART_MS = 3000;
const CHECK_MS = 5000;
const HUNG_MS = 15000;

/** Pure: given the time of the last good answer, decide whether the dashboard counts as hung. */
export function isHung(now, lastOkAt, hungMs = HUNG_MS) {
  return now - lastOkAt >= hungMs;
}

/** Pure: restart delay grows when the child dies again right after starting (for example a port owned by something else). */
export function restartDelay(uptimeMs, prevDelay = RESTART_MS) {
  if (uptimeMs >= 30000) return RESTART_MS;
  return Math.min(Math.max(prevDelay, RESTART_MS) * 2, 30000);
}

function ping(port = PORT, timeoutMs = 2000, urlPath = '/') {
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port, path: urlPath, timeout: timeoutMs }, (res) => {
      res.resume();
      resolve(res.statusCode === 200);
    });
    req.on('timeout', () => { req.destroy(); resolve(false); });
    req.on('error', () => resolve(false));
  });
}

function alive(pid) {
  if (!pid) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

function readPids() {
  try { return JSON.parse(fs.readFileSync(PIDFILE, 'utf8')); } catch { return {}; }
}
function writePids(p) {
  fs.mkdirSync(REPORTS, { recursive: true });
  fs.writeFileSync(PIDFILE, JSON.stringify(p));
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(cond, ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await cond()) return true; await sleep(300); }
  return false;
}

// ---- supervisor (runs detached) ----
async function supervise() {
  const log = (m) => console.log(`[dashkeep ${new Date().toISOString()}] ${m}`);
  let child = null;
  let stopping = false;
  let delay = RESTART_MS;
  const pids = { supervisor: process.pid, child: 0, port: PORT };
  writePids(pids);

  const killChild = () => { if (child && alive(child.pid)) { try { child.kill('SIGTERM'); } catch { /* gone */ } } };
  for (const sig of ['SIGTERM', 'SIGINT', 'SIGHUP']) {
    process.on(sig, () => {
      // SIGHUP is ignored: this process must outlive the shell that started it
      if (sig === 'SIGHUP') return;
      stopping = true;
      killChild();
      setTimeout(() => process.exit(0), 500);
    });
  }

  log(`supervisor up (pid ${process.pid}, port ${PORT})`);
  while (!stopping) {
    const startedAt = Date.now();
    let lastOk = startedAt;
    child = spawn(process.execPath, [path.join(HERE, 'dashboard.mjs')], { cwd: ROOT, stdio: ['ignore', 'inherit', 'inherit'] });
    pids.child = child.pid;
    writePids(pids);
    log(`dashboard started (pid ${child.pid})`);
    let exited = false;
    child.on('exit', (code, sig) => { exited = true; log(`dashboard exited (code ${code}, signal ${sig})`); });
    while (!exited && !stopping) {
      await sleep(CHECK_MS);
      if (exited || stopping) break;
      if (await ping()) lastOk = Date.now();
      else if (isHung(Date.now(), lastOk)) {
        log(`port ${PORT} silent for ${HUNG_MS / 1000} s, restarting dashboard`);
        killChild();
        await waitFor(() => exited, 3000);
        if (!exited) { try { child.kill('SIGKILL'); } catch { /* gone */ } await waitFor(() => exited, 2000); }
        break;
      }
    }
    if (stopping) break;
    delay = restartDelay(Date.now() - startedAt, delay);
    await sleep(delay);
  }
}

// ---- commands ----
async function start() {
  if (await ping()) { console.log(`already up on http://localhost:${PORT}`); return 0; }
  const prev = readPids();
  if (alive(prev.supervisor)) {
    // supervisor exists but the port is silent: give it a moment, otherwise replace it
    if (await waitFor(() => ping(), 8000)) { console.log(`already up on http://localhost:${PORT}`); return 0; }
    await stop(true);
  }
  fs.mkdirSync(REPORTS, { recursive: true });
  const out = fs.openSync(LOGFILE, 'a');
  const sup = spawn(process.execPath, [fileURLToPath(import.meta.url), 'supervise'], {
    cwd: ROOT, detached: true, stdio: ['ignore', out, out], env: process.env,
  });
  sup.unref();
  writePids({ supervisor: sup.pid, child: 0, port: PORT });
  if (await waitFor(() => ping(), 15000)) { console.log(`started: http://localhost:${PORT} (supervisor pid ${sup.pid})`); return 0; }
  console.log(`supervisor started (pid ${sup.pid}) but port ${PORT} does not answer yet, see ${path.relative(ROOT, LOGFILE)}`);
  return 1;
}

async function stop(quiet = false) {
  const p = readPids();
  let did = false;
  if (alive(p.supervisor)) { try { process.kill(p.supervisor, 'SIGTERM'); did = true; } catch { /* gone */ } }
  await waitFor(() => !alive(p.supervisor), 3000);
  if (alive(p.supervisor)) { try { process.kill(p.supervisor, 'SIGKILL'); } catch { /* gone */ } }
  const cur = readPids();
  for (const pid of new Set([p.child, cur.child])) {
    if (alive(pid)) { try { process.kill(pid, 'SIGTERM'); did = true; } catch { /* gone */ } }
  }
  try { fs.unlinkSync(PIDFILE); } catch { /* none */ }
  if (!quiet) console.log(did ? 'stopped' : 'not running');
  return 0;
}

async function status() {
  const p = readPids();
  const up = await ping();
  const play = up ? await ping(PORT, 2000, '/play/') : false;
  console.log(`${up ? 'up' : 'down'}: http://localhost:${PORT}${up ? ` (/play/ ${play ? 'ok' : 'no answer'})` : ''}`);
  console.log(`supervisor pid ${p.supervisor || '-'}${alive(p.supervisor) ? '' : ' (not running)'}, dashboard pid ${p.child || '-'}${alive(p.child) ? '' : ' (not running)'}`);
  return up ? 0 : 1;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const cmd = process.argv[2];
  if (cmd === 'supervise') await supervise();
  else if (cmd === 'start') process.exit(await start());
  else if (cmd === 'stop') process.exit(await stop());
  else if (cmd === 'status') process.exit(await status());
  else { console.log('usage: node harness/bin/dashkeep.mjs start|stop|status'); process.exit(2); }
}
