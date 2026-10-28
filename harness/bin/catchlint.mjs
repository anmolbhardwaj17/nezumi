// Catch still lint (P2B-116). A verify script that stages a catch (`region('aiAlert')`, `mission('fail')`) and then takes a
// still can land that still in the caught flow's wall clock fade to black on a loaded page (P2B-115: portrait_late_ready
// read 0.052 under sweep load). Every still after a staged catch must either:
//   - run with the flow held at the end of its hold phase: `D.ui('retryHold', { phase: 'hold' })` somewhere in the script, or
//   - go through `clearShot(name[, take])`, the script's own helper that waits for `#fade-overlay` to be clear (opacity 0)
//     before the still (the script must read `document.getElementById('fade-overlay')`).
// A raw still (`S.shot(`, `window.__shot(`, `__shot?.(`, a `shot(` alias) after the first staged catch, in source order,
// without one of the two, is a problem. Comments are ignored.
// P4-088: a played fail the script waits on counts as a staged catch too: an alley gate's sweep (`'m18_swept'`,
// `'m05_swept'`) or a fall restart (`'m18_fell_off'`). gate_m18_floor, taken right after the sweep, landed on the black SWEPT
// AWAY card under load.
//   node harness/bin/catchlint.mjs [files...]   (default: every harness/verify/scripts/*.js; exit 1 on a problem)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const SCRIPTS_DIR = path.join(ROOT, 'harness', 'verify', 'scripts');

/** Source with comments blanked (same length, so offsets and lines stay). Strings are kept as they are. */
export function stripComments(src) {
  let out = '';
  let i = 0;
  let quote = null;
  while (i < src.length) {
    const c = src[i];
    const n = src[i + 1];
    if (quote) {
      out += c;
      if (c === '\\') {
        out += n ?? '';
        i += 2;
        continue;
      }
      if (c === quote) quote = null;
      i++;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') {
      quote = c;
      out += c;
      i++;
      continue;
    }
    if (c === '/' && n === '/') {
      while (i < src.length && src[i] !== '\n') {
        out += ' ';
        i++;
      }
      continue;
    }
    if (c === '/' && n === '*') {
      while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) {
        out += src[i] === '\n' ? '\n' : ' ';
        i++;
      }
      out += '  ';
      i += 2;
      continue;
    }
    out += c;
    i++;
  }
  return out;
}

const STAGED = /\bregion\(\s*['"]aiAlert['"]|\bmission\(\s*['"]fail['"]|['"]\w+_(?:swept|fell_off)['"]/g;
const SHOT = /(\bS\.shot|\bwindow\.__shot\??\.?|\b__shot\??\.?|(?<![.\w])shot)\s*\(/g;
const HOLD = /\bui\(\s*['"]retryHold['"]\s*,\s*\{\s*phase\s*:\s*['"]hold['"]/;
const OVERLAY = /getElementById\(\s*['"]fade-overlay['"]\s*\)|querySelector\(\s*['"]#fade-overlay['"]\s*\)/;

const lineOf = (src, at) => src.slice(0, at).split('\n').length;

/** Problems in one script's source: [{line, text}] for each raw still after its first staged catch. */
export function lintCatchStills(source) {
  const src = stripComments(source);
  STAGED.lastIndex = 0;
  const first = STAGED.exec(src);
  if (!first) return { staged: false, guard: null, problems: [] };
  if (HOLD.test(src)) return { staged: true, guard: 'retryHold', problems: [] };
  const helper = OVERLAY.test(src) && /\bclearShot\b/.test(src);
  const problems = [];
  SHOT.lastIndex = first.index;
  for (let m = SHOT.exec(src); m; m = SHOT.exec(src)) {
    const line = lineOf(src, m.index);
    problems.push({ line, text: source.split('\n')[line - 1].trim().slice(0, 120) });
  }
  // `clearShot(` calls never match SHOT (capital S); a script with no helper that still calls clearShot is a problem too.
  if (!helper && /\bclearShot\s*\(/.test(src.slice(first.index))) problems.push({ line: lineOf(src, first.index), text: 'clearShot is used but the script never reads #fade-overlay' });
  return { staged: true, guard: helper ? 'clearShot' : null, problems };
}

/** Every script file's result (name, staged, guard, problems). */
export function lintScripts(files = fs.readdirSync(SCRIPTS_DIR).filter((f) => f.endsWith('.js')).map((f) => path.join(SCRIPTS_DIR, f))) {
  return files.map((f) => ({ file: path.relative(ROOT, f), ...lintCatchStills(fs.readFileSync(f, 'utf8')) }));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const res = lintScripts(args.length ? args.map((a) => path.resolve(a)) : undefined);
  let bad = 0;
  for (const r of res) {
    if (!r.staged) continue;
    console.log(`${r.problems.length ? 'FAIL' : 'ok  '} ${r.file} (${r.guard ?? 'no guard'})`);
    for (const p of r.problems) console.log(`       line ${p.line}: ${p.text}`);
    bad += r.problems.length;
  }
  console.log(bad ? `catchlint: ${bad} still(s) after a staged catch without retryHold or clearShot` : 'catchlint: every still after a staged catch is guarded');
  process.exit(bad ? 1 : 0);
}
