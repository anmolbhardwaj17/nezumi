#!/usr/bin/env node
// Which missions count for gates and the dashboard (P2-161, docs/CORE_30.md).
// 30 missions are core ("core": true in harness/data/missions.json). The other 20 are side jobs held back for later.
// A side job counts once it is back in the game: "side_ready": true, or a solution file exists
// (src/missions/solutions/Mxx.solution.ts). A side_ready side job with no solution file blocks a gate.
// Phase "missions" ranges in backlog.json still mean the chapter; gates are cumulative from M01 to the range end.
//
//   node harness/bin/missionset.mjs              print the counted missions per phase and the final set
//   node harness/bin/missionset.mjs --selftest   prove the gate counting on temp copies (exit 1 on failure)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PATHS, R, readJSON } from './lib.mjs';

export const SOLUTIONS_DIR = R('src', 'missions', 'solutions');
export const CORE_TOTAL = 30;

/** Mission ids (Mxx) that have a solution script in `dir`. */
export function solutionIds(dir = SOLUTIONS_DIR) {
  if (!fs.existsSync(dir)) return new Set();
  return new Set(fs.readdirSync(dir).map((f) => (f.match(/^(M\d{2})\.solution\.ts$/) || [])[1]).filter(Boolean));
}

export const missionNum = (id) => parseInt(String(id).slice(1), 10);
export const isCore = (m) => m.core !== false;
export const isSideReady = (m) => !isCore(m) && m.side_ready === true;

/** True when a gate must see this mission pass: core, or a side job marked ready or with a solution file. */
export function isCounted(m, solutions) {
  return isCore(m) || m.side_ready === true || solutions.has(m.id);
}

/** Counted mission ids, optionally only those numbered up to `upTo` (cumulative gate). */
export function requiredMissions(missions, solutions, { upTo = Infinity } = {}) {
  return missions.filter((m) => missionNum(m.id) <= upTo && isCounted(m, solutions)).map((m) => m.id);
}

/** Counted mission ids for a phase gate: every counted mission from M01 to the end of the phase range. */
export function phaseRequired(phase, missions, solutions) {
  if (!phase?.missions || phase.missions.length !== 2) return [];
  return requiredMissions(missions, solutions, { upTo: missionNum(phase.missions[1]) });
}

/** Counted missions inside a chapter range [from, to] (not cumulative), for progress weights and estimates. */
export function countedInRange(missions, range, solutions = new Set()) {
  if (!range || range.length !== 2) return 0;
  const a = missionNum(range[0]), b = missionNum(range[1]);
  return missions.filter((m) => missionNum(m.id) >= a && missionNum(m.id) <= b && isCounted(m, solutions)).length;
}

/**
 * Gate reasons for the mission part of a verify report.
 * results: report.missions ({ Mxx: { ok } }). Returns [] when every required mission ran and passed.
 */
export function missionReasons(required, results, label, missions, solutions) {
  const byId = Object.fromEntries(missions.map((m) => [m.id, m]));
  const reasons = [];
  const noSolution = required.filter((id) => !solutions.has(id));
  const sideNoSol = noSolution.filter((id) => byId[id] && isSideReady(byId[id]));
  const coreNoSol = noSolution.filter((id) => !sideNoSol.includes(id));
  if (coreNoSol.length) reasons.push(`${label}: core missions with no solution file yet: ${coreNoSol.join(', ')}`);
  if (sideNoSol.length) reasons.push(`${label}: side jobs marked side_ready with no solution file: ${sideNoSol.join(', ')}`);
  const withSol = required.filter((id) => solutions.has(id));
  const missing = withSol.filter((id) => !results?.[id]);
  const failed = required.filter((id) => results?.[id] && !results[id].ok);
  if (missing.length) reasons.push(`${label}: missions not in report: ${missing.join(', ')}`);
  if (failed.length) reasons.push(`${label}: missions failing: ${failed.join(', ')}`);
  return reasons;
}

/** Dashboard counts: core x/30 and side jobs y/20 (y = side jobs back in the game). */
export function missionCounts(missions, mstatus, solutions) {
  const playable = (id) => ['playable', 'polished'].includes(mstatus?.[id]?.status);
  const core = missions.filter(isCore), side = missions.filter((m) => !isCore(m));
  const back = side.filter((m) => m.side_ready === true || solutions.has(m.id));
  return {
    core: { total: core.length, playable: core.filter((m) => playable(m.id)).length },
    side: { total: side.length, ready: side.filter((m) => m.side_ready === true).length, back: back.length, playable: back.filter((m) => playable(m.id)).length },
  };
}

export function loadMissions() { return readJSON(PATHS.missions, { missions: [] }).missions || []; }

// ---- self-test (node harness/bin/missionset.mjs --selftest; also run by missionset.test.mjs under vitest) ----
export function runSelfTest(log = () => {}) {
  const missions = loadMissions();
  const backlog = readJSON(PATHS.backlog, { phases: [] });
  const p2 = backlog.phases.find((p) => p.id === 'P2');
  const check = (cond, msg) => { if (!cond) throw new Error(`selftest: ${msg}`); log(`ok  ${msg}`); };
  const realSol = solutionIds();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nezumi-missionset-'));
  const copySolutions = (name, extra = []) => {
    const d = path.join(tmp, name); fs.mkdirSync(d);
    for (const id of [...realSol, ...extra]) fs.writeFileSync(path.join(d, `${id}.solution.ts`), '// dummy\n');
    return d;
  };
  try {
    check(missions.filter(isCore).length === CORE_TOTAL, `missions.json has ${CORE_TOTAL} core missions`);
    check(p2 && p2.missions?.length === 2, 'backlog phase P2 has a mission range');

    // 1. Gate P2 with the real solution files: only core missions (M03, M06, M08 are held back and have no solution).
    const realP2 = phaseRequired(p2, missions, realSol);
    const held = ['M03', 'M06', 'M08'].filter((id) => !realSol.has(id) && !missions.find((m) => m.id === id)?.side_ready);
    check(held.every((id) => !realP2.includes(id)), `gate P2 does not require ${held.join(', ') || '(none without a solution)'}`);
    check(realP2.every((id) => isCore(missions.find((m) => m.id === id)) || realSol.has(id)), `gate P2 requires only core missions or side jobs with a solution: ${realP2.join(', ')}`);

    // 2. A dummy M03.solution.ts in a temp copy of the solution list makes M03 required.
    const withM03 = solutionIds(copySolutions('withM03', ['M03']));
    check(phaseRequired(p2, missions, withM03).includes('M03'), 'gate P2 requires M03 once M03.solution.ts exists');

    // 3. A phase passes with its core missions passing even if its held-back missions never ran.
    const p2Core = phaseRequired(p2, missions, new Set());
    const allCoreSol = solutionIds(copySolutions('p2core', p2Core));
    const okResults = Object.fromEntries(p2Core.map((id) => [id, { ok: true }]));
    const pass = missionReasons(phaseRequired(p2, missions, allCoreSol), okResults, 'P2', missions, allCoreSol);
    check(pass.length === 0, `gate P2 passes with only its core missions in the report (${p2Core.join(', ')})`);

    // 4. A side_ready side job with no solution file blocks the gate.
    const readyM06 = missions.map((m) => (m.id === 'M06' ? { ...m, side_ready: true } : m));
    const req6 = phaseRequired(p2, readyM06, allCoreSol);
    const block = missionReasons(req6, okResults, 'P2', readyM06, allCoreSol);
    check(req6.includes('M06') && block.some((r) => r.includes('side_ready') && r.includes('M06')), 'a side_ready M06 with no solution file blocks gate P2');

    // 5. A side job with a solution that fails in the report blocks too.
    const failRes = { ...okResults, M03: { ok: false } };
    const failR = missionReasons(phaseRequired(p2, missions, withM03), failRes, 'P2', missions, withM03);
    check(failR.some((r) => r.includes('failing') && r.includes('M03')), 'a side job with a solution that fails blocks gate P2');

    // 6. Final gate: the 30 core ids plus side jobs with solutions.
    const finalIds = requiredMissions(missions, withM03);
    const coreIds = missions.filter(isCore).map((m) => m.id);
    check(finalIds.length === CORE_TOTAL + 1 && coreIds.every((id) => finalIds.includes(id)) && finalIds.includes('M03'), `gate --final lists 30 core ids plus M03 (${finalIds.length})`);
    check(requiredMissions(missions, realSol).filter((id) => !coreIds.includes(id)).every((id) => realSol.has(id)), 'gate --final with the real files adds only side jobs that have a solution');

    // 7. Dashboard counts.
    const c = missionCounts(missions, { M01: { status: 'playable' }, M03: { status: 'playable' } }, withM03);
    check(c.core.total === 30 && c.side.total === 20 && c.core.playable === 1 && c.side.back === 1 && c.side.playable === 1, 'dashboard counts core x/30 and side jobs y/20');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  return true;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--selftest')) {
    try { runSelfTest((l) => console.log(l)); console.log('MISSIONSET SELFTEST OK'); }
    catch (e) { console.log(String(e.message || e)); console.log('MISSIONSET SELFTEST FAIL'); process.exitCode = 1; }
  } else {
    const missions = loadMissions(); const sol = solutionIds();
    const backlog = readJSON(PATHS.backlog, { phases: [] });
    console.log(`solution files: ${[...sol].sort().join(', ') || '-'}`);
    for (const p of backlog.phases) if (p.missions?.length === 2) console.log(`${p.id} (${p.missions.join('-')}): ${phaseRequired(p, missions, sol).join(' ')}`);
    const fin = requiredMissions(missions, sol);
    console.log(`final: ${fin.length} missions (${missions.filter(isCore).length} core): ${fin.join(' ')}`);
  }
}
