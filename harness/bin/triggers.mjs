#!/usr/bin/env node
// P2-172 trigger audit: every place a mission reacts to the rat (objective spots, links, connector exits, cheese, pickups,
// prompts, hide spots, climb starts) with its size, per mission. Fails (exit 1) on a zone with no prompt under 0.25 m, a
// scripted objective whose place is not declared in MissionDef.spots, or a deliver objective with no spot.
// It runs the vitest file src/missions/audit/triggerAudit.test.ts (headless: real region builds, mission scripts in a stub host).
//
//   node harness/bin/triggers.mjs                     the audited missions (M01, M02, M04, M05, M07, M09, M10 and any added later)
//   node harness/bin/triggers.mjs M10,M11             any missions with a def
//   node harness/bin/triggers.mjs --zones             print only zones and changed rows (no hide/climb/pole/squeeze rows)
//   node harness/bin/triggers.mjs --save x.json       also write the rows as json (a "before" for a later --before)
//   node harness/bin/triggers.mjs --before x.json     add a "size before" column from an earlier --save
//
// The table is written to harness/reports/triggers/latest.md; the vitest log to harness/reports/triggers/run.log.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { R } from './lib.mjs';

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const missions = args.find((a) => /^M\d{2}(,M\d{2})*$/.test(a));
const env = { ...process.env };
if (missions) env.TRIGGERS_MISSIONS = missions;
const save = flag('--save');
const before = flag('--before');
if (save) env.TRIGGERS_OUT = path.resolve(save);
if (before) env.TRIGGERS_BEFORE = path.resolve(before);

const outDir = R('harness', 'reports', 'triggers');
fs.mkdirSync(outDir, { recursive: true });
const log = path.join(outDir, 'run.log');
const r = spawnSync('npx', ['vitest', 'run', 'src/missions/audit/triggerAudit.test.ts'], { cwd: R(), env, encoding: 'utf8', timeout: 600_000 });
fs.writeFileSync(log, `${r.stdout ?? ''}\n${r.stderr ?? ''}`);

const table = path.join(outDir, 'latest.md');
if (fs.existsSync(table)) {
  let lines = fs.readFileSync(table, 'utf8').split('\n');
  if (args.includes('--zones')) lines = lines.filter((l) => !/\| (hide|climb|pole|squeeze) \|/.test(l) || /\| (\d+ cm|new|-) \| (\d+ cm|-) \|/.test(l) && l.split('|')[6] !== l.split('|')[7]);
  console.log(lines.join('\n'));
}
const bad = `${r.stdout ?? ''}\n${r.stderr ?? ''}`.replace(/\x1b\[[0-9;]*m/g, '').split('\n').filter((l) => /^\s*\+\s+"M\d{2} /.test(l)).map((l) => l.replace(/^\s*\+\s+/, '  '));
if (r.status === 0) console.log(`\nTRIGGERS OK: no zone under 0.25 m without a prompt (table: ${path.relative(R(), table)})`);
else {
  console.log(`\nTRIGGERS FAIL (log: ${path.relative(R(), log)})`);
  if (bad.length) console.log([...new Set(bad)].join('\n'));
  process.exit(1);
}
