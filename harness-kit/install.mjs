#!/usr/bin/env node
// Copies the harness kit into an existing game repo without overwriting anything.
//   node harness-kit/install.mjs <target repo path> [--dry] [--game "My Game"] [--owner "Sam"] [--milestone-word level]
//                                [--remote https://github.com/me/game.git] [--branch main]
// Every kit file whose path does not exist in the target is copied. A file that already exists is left alone and listed
// as a CONFLICT (merge it by hand; for .claude/settings.json and package.json scripts see KIT_README.md). The kit's own
// docs (KIT_README.md, install.mjs) are not copied. With --game/--owner/... the {{...}} placeholders are filled in the
// copied files. Exit code 0 even with conflicts (they are expected in an adopted repo); 2 on bad arguments.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const KIT = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const flag = (f) => { const i = argv.indexOf(f); if (i < 0) return undefined; const v = argv[i + 1]; argv.splice(i, v && !v.startsWith('--') ? 2 : 1); return v && !v.startsWith('--') ? v : true; };
const dry = flag('--dry') === true;
const fills = {
  '{{GAME}}': flag('--game'), '{{OWNER}}': flag('--owner'), '{{MILESTONE_WORD}}': flag('--milestone-word'),
  '{{REMOTE_URL}}': flag('--remote'), '{{BRANCH}}': flag('--branch'),
};
const target = argv[0] ? path.resolve(argv[0]) : null;
if (!target) { console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 9).map((l) => l.replace(/^\/\/ ?/, '')).join('\n')); process.exit(2); }
if (!fs.existsSync(target) || !fs.statSync(target).isDirectory()) { console.log(`install: ${target} is not a folder`); process.exit(2); }
if (path.resolve(target) === KIT || target.startsWith(KIT + path.sep)) { console.log('install: the target must be outside the kit folder'); process.exit(2); }
if (!fs.existsSync(path.join(target, '.git'))) console.log(`install: warning: ${target} is not a git repository (the harness needs git; run git init there)`);

const SKIP = new Set(['KIT_README.md', 'install.mjs']);
const files = [];
(function walk(rel) {
  for (const e of fs.readdirSync(path.join(KIT, rel), { withFileTypes: true })) {
    const r = path.join(rel, e.name);
    if (e.name === 'node_modules' || e.name === '.DS_Store') continue;
    if (e.isDirectory()) walk(r);
    else if (!(rel === '' && SKIP.has(e.name))) files.push(r);
  }
})('');

const TEXT = /\.(md|mjs|js|json|jsonl|sh|txt|html)$|^commit-msg$/;
let copied = 0;
const conflicts = [];
for (const rel of files.sort()) {
  const dst = path.join(target, rel);
  if (fs.existsSync(dst)) { conflicts.push(rel); continue; }
  copied++;
  if (dry) { console.log(`  would copy ${rel}`); continue; }
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  let buf = fs.readFileSync(path.join(KIT, rel));
  if (TEXT.test(path.basename(rel))) {
    let s = buf.toString('utf8');
    for (const [k, v] of Object.entries(fills)) if (typeof v === 'string') s = s.split(k).join(v);
    buf = Buffer.from(s);
  }
  fs.writeFileSync(dst, buf);
  const mode = fs.statSync(path.join(KIT, rel)).mode;
  if (mode & 0o111) fs.chmodSync(dst, 0o755);
}
console.log(`INSTALL ${dry ? '(dry) ' : ''}${target}: ${copied} file(s) ${dry ? 'to copy' : 'copied'}, ${conflicts.length} conflict(s)`);
for (const c of conflicts) console.log(`  CONFLICT ${c} exists in the target: left as is, merge by hand`);
const left = Object.entries(fills).filter(([, v]) => typeof v !== 'string').map(([k]) => k);
if (!dry) {
  console.log('Next:');
  console.log('  npm install -D playwright sharp vitest && npx playwright install chromium');
  console.log('  git config core.hooksPath .githooks');
  if (left.length) console.log(`  fill the placeholders ${left.join(' ')} (grep -rl "{{" CLAUDE.md GOAL_PROMPT.md harness .claude docs)`);
  console.log('  node harness/bin/task.mjs status   then start Claude Code and paste GOAL_PROMPT.md (or run harness/bin/start.sh)');
}
