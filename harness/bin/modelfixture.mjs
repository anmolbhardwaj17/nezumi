#!/usr/bin/env node
// Builds a scratch "overlay" with a rigged character model in it, so the GLB path can be tested without Anmol's files and
// without putting a fake model into public/assets (P2-042).
//   1. vitest exports a procedural human as a Mixamo style rigged GLB (src/actors/human/glbFixture.ts),
//   2. the real ingest.mjs ingests it as model_human_<archetype> inside a scratch copy of the repo layout (NEZUMI_ROOT),
//   3. the scratch public/ folder is the overlay that verify.mjs (scenario "overlay") and shoot.mjs (--overlay) serve first.
// Usage: node harness/bin/modelfixture.mjs [--file officer_mixamo|officer_tpose|officer_back] [--id model_human_officer]
// The overlay dir is harness/reports/fixtures/glb_root_<file>[_<archetype when not the officer>]/public. (--id lets the same officer
// GLB stand in for another archetype, for example the cook that patrols the stealth lab.)
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { R, parseArgs, readJSON } from './lib.mjs';

const args = parseArgs(process.argv.slice(2));
const name = args.file && args.file !== true ? String(args.file) : 'officer_mixamo';
const id = args.id && args.id !== true ? String(args.id) : 'model_human_officer';
const rawDir = R('harness', 'reports', 'fixtures', 'glb');
const raw = path.join(rawDir, `${name}.glb`);

if (!fs.existsSync(raw) || args.force) {
  const r = spawnSync('npx', ['vitest', 'run', 'src/actors/human/glbPipeline.test.ts'], { cwd: R('.'), env: { ...process.env, NEZUMI_WRITE_FIXTURES: rawDir }, encoding: 'utf8' });
  if (r.status !== 0 || !fs.existsSync(raw)) { console.error(`could not export the fixture ${name}:\n${(r.stdout || '') + (r.stderr || '')}`.slice(-1500)); process.exit(1); }
}

const root = R('harness', 'reports', 'fixtures', `glb_root_${name}${id === 'model_human_officer' ? '' : `_${id.replace('model_human_', '')}`}`);
fs.rmSync(root, { recursive: true, force: true });
fs.mkdirSync(path.join(root, 'harness', 'requests'), { recursive: true });
fs.mkdirSync(path.join(root, 'assets_inbox'), { recursive: true });
// The model cards are parked off the dashboard (decisions.md 2026-10-08); the scratch root gets them back so the pipeline stays tested.
const scratchReqs = readJSON(R('harness', 'requests', 'assets.json'));
const parked = readJSON(R('harness', 'requests', 'parked_models.json'), { requests: [] }).requests.filter((q) => !scratchReqs.requests.some((x) => x.id === q.id));
scratchReqs.requests.push(...parked);
fs.writeFileSync(path.join(root, 'harness', 'requests', 'assets.json'), JSON.stringify(scratchReqs));
fs.copyFileSync(raw, path.join(root, 'assets_inbox', `${id}.glb`));
const r = spawnSync(process.execPath, [R('harness', 'bin', 'ingest.mjs'), '--id', id], { env: { ...process.env, NEZUMI_ROOT: root }, encoding: 'utf8' });
const man = readJSON(path.join(root, 'public', 'assets', 'manifest.json'), {});
if (!man.models?.[id]) { console.error(`ingest did not accept the fixture:\n${r.stdout}${r.stderr}`); process.exit(1); }
console.log(`overlay ${path.relative(R('.'), path.join(root, 'public'))}: ${id} ${man.models[id].triangles} triangles, ${man.models[id].bones} bones`);
