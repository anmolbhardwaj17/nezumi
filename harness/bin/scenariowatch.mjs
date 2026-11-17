// P7-340: a wall clock watchdog for one verify scenario. Every wait inside a scenario should have its own guard (a script
// step's budget, a waitFor's answered time, a debug call's timeout), but a few Playwright calls have none (an `eval` step,
// the `settle` step's evaluate, the post step checks, page.close): when the page's renderer stops answering, those wait
// forever and the whole verify run hangs (harbor_route_d sat for 2 hours with Chrome idle).
//
// The rule:
// - the scenario's BASE limit is `factor` (3) times its usual wall time (timings.json, the last run that did not time out),
//   at least `floorMs`; `wallTimeoutMs` in scenarios.json replaces it;
// - past the base, the step (or phase) that is running gets its own guard's longest time plus `graceMs`, counted from when
//   it started: a script step that is still making progress under load runs on to its own cap (3 x its budget), and a
//   step whose guard has given up, or a call with no guard, is cut after the grace;
// - never past `hardCapMs` in all.
// On a timeout the scenario fails with the step it was stuck in and the last progress mark or log line the page gave.

export const WALL = { factor: 3, floorMs: 180000, graceMs: 60000, hardCapMs: 3 * 3600 * 1000, tickMs: 1000 };

/** The longest a phase outside the steps can take with its own guards (ms). */
export const PHASE_MS = { prepare: 240000, open: 120000, checks: 30000, perf: 300000, light: 120000, close: 30000 };

/** The longest one scenario step can take before its own guard gives up (ms), plus its trailing `wait`. */
export function stepInnerMs(step) {
  const s = step || {};
  const wait = Number(s.wait) || 0;
  let ms;
  if (s.script) ms = (Number(s.timeout) || 180000) * (Number(s.slowCap) || 3) + 30000; // the probe retries and the log trail
  else if (s.call) ms = Number(s.timeout) || 60000;
  else if (s.waitFor) ms = 3 * (Number(s.timeout) || 20000) + 5000; // waitpredicate: unanswered probes up to 3 x the budget
  else if (s.settle !== undefined) ms = 15000 + Math.max(0, Number(s.settle) || 0) * 4 * 8000 + 5000; // its own wall cap at scale 0.25
  else if (s.eval) ms = Number(s.timeout) || 300000;
  else if (s.shot) ms = 300000; // two fade waits, the cover checks, three screenshot tries
  else if (s.perf) ms = Number(s.perf) + 30000;
  else if (s.reload) ms = 110000;
  else if (s.sequence) ms = Number(s.timeout) || 600000;
  else if (s.sheets || s.catMatch) ms = 120000;
  else if (s.hold) ms = (Number(s.ms) || 500) + 30000;
  else if (s.input) ms = 60000 + (Number(s.ms) || 0) + 60000;
  else ms = 60000; // key, click, viewport, emulate, cpuThrottle, a bare wait
  return ms + wait;
}

/** Short words for a step in a timeout reason: `script harbor_routes.js`, `waitFor ...`, `settle 1.5`. */
export function stepLabel(step) {
  const s = step || {};
  if (s.script) return `script ${String(s.script).split('/').pop()}`;
  if (s.call) return `call ${s.call}`;
  if (s.waitFor) return `waitFor ${String(s.waitFor).slice(0, 60)}`;
  if (s.settle !== undefined) return `settle ${s.settle}`;
  if (s.eval) return `eval ${String(s.eval).replace(/\s+/g, ' ').slice(0, 60)}`;
  const k = Object.keys(s).find((x) => x !== 'wait' && x !== 'timeout') || 'wait';
  return `${k} ${JSON.stringify(s[k] ?? s.wait).slice(0, 40)}`;
}

/** The base limit of a scenario: `{ ms, why }`. `hintMs` is its usual wall time (0 or missing when unknown). */
export function baseLimit(sc, hintMs, o = WALL) {
  const own = Number(sc && sc.wallTimeoutMs);
  if (own > 0) return { ms: own, why: `wallTimeoutMs ${Math.round(own / 1000)} s` };
  const hint = Number(hintMs) || 0;
  if (hint > 0 && o.factor * hint > o.floorMs) return { ms: Math.round(o.factor * hint), why: `${o.factor} x its usual ${Math.round(hint / 1000)} s` };
  return { ms: o.floorMs, why: hint > 0 ? `the ${Math.round(o.floorMs / 1000)} s floor (usual ${Math.round(hint / 1000)} s)` : `the ${Math.round(o.floorMs / 1000)} s floor (no usual time yet)` };
}

/** A watch for one scenario: runScenario moves it from phase to phase; the watchdog reads it. */
export function newWatch(name, startedAt = Date.now()) {
  return { name, startedAt, phase: 'start', label: 'start', phaseAt: startedAt, innerMs: PHASE_MS.open, stepIndex: -1, abandoned: false, page: null };
}

/** Marks that the scenario entered a phase (`open`, `checks`, ...) or a step (`{ step, index }`). */
export function enter(watch, what, now = Date.now()) {
  if (!watch) return;
  if (typeof what === 'string') {
    watch.phase = what;
    watch.label = what;
    watch.innerMs = PHASE_MS[what] ?? 60000;
  } else {
    watch.phase = 'step';
    watch.stepIndex = what.index;
    watch.label = `step ${what.index + 1} (${stepLabel(what.step)})`;
    watch.innerMs = stepInnerMs(what.step);
  }
  watch.phaseAt = now;
}

/** The wall time (ms since epoch) past which the scenario is judged stuck. */
export function deadline(watch, baseMs, o = WALL) {
  const base = watch.startedAt + baseMs;
  const phase = watch.phaseAt + watch.innerMs + o.graceMs;
  return Math.min(watch.startedAt + o.hardCapMs, Math.max(base, phase));
}

/**
 * Runs `run(watch)` (the scenario) under the watchdog. Resolves `{ timedOut: false, value }` when it settles first, or
 * `{ timedOut: true, ms, limitMs, why, watch }` when the deadline passed (checked every `tickMs`). The run's promise is left
 * to settle on its own: the caller recycles the page so it does, and sets `watch.abandoned` so it stays quiet.
 */
export function runWithWatchdog(run, { name, baseMs, baseWhy = '', now = () => Date.now(), o = WALL }) {
  const watch = newWatch(name, now());
  const p = Promise.resolve().then(() => run(watch));
  return new Promise((resolve) => {
    let timer = null;
    const done = (v) => { if (timer) clearInterval(timer); timer = null; resolve(v); };
    p.then((value) => done({ timedOut: false, value }), (err) => done({ timedOut: false, error: err }));
    timer = setInterval(() => {
      const t = now();
      const end = deadline(watch, baseMs, o);
      if (t < end) return;
      watch.abandoned = true;
      const ms = t - watch.startedAt;
      const inPhase = Math.round((t - watch.phaseAt) / 1000);
      const why = `wall clock timeout after ${Math.round(ms / 1000)} s (base limit ${Math.round(baseMs / 1000)} s: ${baseWhy || 'override'}; ${watch.label} ran ${inPhase} s, its own guard allows ${Math.round(watch.innerMs / 1000)} s + ${Math.round(o.graceMs / 1000)} s grace)`;
      p.catch(() => {});
      done({ timedOut: true, ms, limitMs: end - watch.startedAt, why, watch });
    }, o.tickMs);
  });
}

/** Resolves `fn()` or `fallback` after `ms` (a call on a page that may have stopped answering). */
export async function within(ms, fn, fallback = null) {
  let handle;
  const late = new Promise((r) => { handle = setTimeout(() => r(fallback), ms); });
  try { return await Promise.race([Promise.resolve().then(fn).catch(() => fallback), late]); }
  finally { clearTimeout(handle); }
}
