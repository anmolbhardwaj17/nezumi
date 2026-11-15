// P7-297 (Anmol 2026-11-14, "quality should not be compromised ever"): task.mjs done refuses a player facing task
// without --verified <verifier report path or PASS line>. Pure helpers, no I/O except reading a report file.
import fs from 'node:fs';
import path from 'node:path';

/** Kinds that never touch what a player sees, hears or touches. Everything else done by a builder is player facing. */
export const NON_PLAYER_KINDS = new Set(['tooling', 'docs', 'data', 'content']);
/** Agents whose output never reaches the player directly (art and voice files come from Anmol, the art-reviewer checks them). */
export const NON_PLAYER_AGENTS = new Set(['content-writer', 'art-director', 'art-reviewer', 'planner']);

/** True when the task is judged by the quality bar: agent builder (the default) and a kind not in NON_PLAYER_KINDS. */
export function isPlayerFacing(task) {
  const agent = task.agent || 'builder';
  const kind = task.kind || 'feature';
  if (NON_PLAYER_AGENTS.has(agent)) return false;
  return !NON_PLAYER_KINDS.has(kind);
}

/**
 * Checks a --verified value. Accepts a line that says PASS (and does not start with FAIL), or the path of an existing
 * report file whose text says PASS. Returns { ok, value, why }. `root` resolves relative paths.
 */
export function checkVerified(raw, root = process.cwd()) {
  if (raw === undefined || raw === null || raw === true || raw === false || String(raw).trim() === '') return { ok: false, why: 'missing' };
  const value = String(raw).trim();
  if (/^FAIL\b/i.test(value)) return { ok: false, why: 'the value starts with FAIL' };
  const file = path.resolve(root, value);
  let isFile = false;
  try { isFile = fs.statSync(file).isFile(); } catch { /* not a path */ }
  if (isFile) {
    const text = fs.readFileSync(file, 'utf8');
    if (!/\bPASS\b/.test(text)) return { ok: false, why: `report ${value} has no PASS verdict` };
    return { ok: true, value };
  }
  if (/\bPASS\b/.test(value)) return { ok: true, value };
  return { ok: false, why: `"${value}" is neither a PASS line nor an existing report file` };
}

/** The refusal text task.mjs prints (exit 2). */
export function refusalText(task, check) {
  const why = check.why === 'missing' ? 'no --verified given' : check.why;
  return [
    `done refused: ${task.id} is player facing (agent ${task.agent || 'builder'}, kind ${task.kind || 'feature'}); ${why}.`,
    'The quality bar needs an independent verifier PASS first. Run the verifier, then:',
    `  node harness/bin/task.mjs done ${task.id} --verified "<verifier report path or PASS line>" --summary "..."`,
    'Kinds tooling, docs, data and content, and agents content-writer, art-director, art-reviewer and planner, do not need it. task.mjs fail works without it.',
  ].join('\n');
}
