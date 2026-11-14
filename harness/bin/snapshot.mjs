#!/usr/bin/env node
// Verify snapshot (Anmol, 2026-10-09, option 1): check a finished task on a frozen commit while the next builder
// works in the main checkout. Puts the worktree .worktrees/verify at the given commit (default HEAD), shares the main
// node_modules, and prints its path. The verifier runs verify.mjs and shoot.mjs from that folder, so its reports and
// screenshots stay in .worktrees/verify/harness/reports and never touch the main checkout.
// Usage: node harness/bin/snapshot.mjs [<commit>] [--name verify2]   (--name: a second snapshot folder for the lane 2 verifier)
//        node harness/bin/snapshot.mjs --remove [--name verify2]     (P7-310: delete that snapshot worktree after the verdict;
//        the next snapshot call recreates it. The orchestrator runs this after recording a verifier verdict.)
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { ROOT, R } from './lib.mjs';

const sh = (c, cwd = ROOT) => execSync(c, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const argv = process.argv.slice(2);
const ni = argv.indexOf('--name');
const name = ni >= 0 ? argv.splice(ni, 2)[1] : 'verify';
if (argv.includes('--remove')) {
  const WT0 = R('.worktrees', name);
  if (!/^[A-Za-z0-9_-]+$/.test(name) || ['lane2', 'play', 'playcopy'].includes(name)) { console.log(`SNAPSHOT REMOVE refused: "${name}" is not a snapshot name`); process.exit(2); }
  if (fs.existsSync(WT0)) {
    // The node_modules link points at the shared install: unlink it first so nothing can ever follow it.
    try { const l = path.join(WT0, 'node_modules'); if (fs.lstatSync(l).isSymbolicLink()) fs.unlinkSync(l); } catch { /* no link */ }
    try { sh(`git worktree remove --force "${WT0}"`); } catch (e) { fs.rmSync(WT0, { recursive: true, force: true }); }
  }
  sh('git worktree prune');
  console.log(`SNAPSHOT REMOVED ${name}${fs.existsSync(WT0) ? ' (folder still present!)' : ''}`);
  process.exit(fs.existsSync(WT0) ? 1 : 0);
}
const sha = sh(`git rev-parse --short ${argv[0] || 'HEAD'}`);
const WT = R('.worktrees', name);
if (!fs.existsSync(path.join(WT, '.git'))) { sh('git worktree prune'); sh(`git worktree add --detach "${WT}" ${sha}`); }
else sh(`git checkout --detach --force ${sha}`, WT);
const nm = path.join(WT, 'node_modules');
if (!fs.existsSync(nm)) fs.symlinkSync(R('node_modules'), nm, 'dir');
console.log(`SNAPSHOT ${sha} at ${WT}`);
