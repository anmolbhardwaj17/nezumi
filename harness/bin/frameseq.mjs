// P4-071: frame sequences of a transition, one frame every `everyMs` (150 ms), from a screencast (screencast.mjs). Pure, unit
// tested (frameseq.test.mjs). The screencast sends a frame only when the picture changes, so the frame on screen at a tick is
// the last one that arrived before it, and the time since it arrived (`staleMs`) is how long the picture has not changed.
// The page records what it was showing (`phases`: [{w: Date.now() ms, phase}], from `debug.ui('transition')`) so each tick
// knows whether the loading screen, a card, the results or the game was up:
//   loading   the loading screen covers the game (black or a still is fine there)
//   card      a chapter card or the results card (a still picture is fine there)
//   play      the game (the end beat and a cutscene count as play): never black, never frozen
// Judged outside the loading screen: no run of plain black ticks longer than `blackMaxMs`, and no picture unchanged for longer
// than `frozenMaxMs` while the game is on screen.

/** What a page phase is for the judge. */
export function phaseClass(phase) {
  if (phase === 'loading') return 'loading';
  if (phase === 'card' || phase === 'results' || phase === 'title' || phase === 'menu') return 'card';
  return 'play';
}

/** The phase at wall ms `w` (the last sample at or before it; the first sample before any). */
export function phaseAt(phases, w) {
  if (!phases || phases.length === 0) return 'play';
  let lo = 0, hi = phases.length - 1, best = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (phases[mid].w <= w) { best = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return phases[best].phase;
}

/**
 * Resamples frames [{t (s since epoch), black}] (sorted) to one tick every `everyMs` from the first frame to `endT` (s).
 * Each tick: {ms (since the first frame), index (frame on screen), black, staleMs, phase, cls}.
 */
export function resample(frames, endT, everyMs = 150, phases = []) {
  const ticks = [];
  if (!frames.length) return ticks;
  const first = frames[0].t;
  let i = 0;
  for (let ms = 0; first + ms / 1000 <= endT + 1e-6; ms += everyMs) {
    const at = first + ms / 1000;
    while (i + 1 < frames.length && frames[i + 1].t <= at) i++;
    const phase = phaseAt(phases, at * 1000);
    ticks.push({ ms, index: i, black: !!frames[i].black, staleMs: Math.round((at - frames[i].t) * 1000), phase, cls: phaseClass(phase) });
  }
  return ticks;
}

/**
 * The judge over resampled ticks: the longest plain black run outside the loading screen (ms, ticks times `everyMs`) and the
 * longest frozen stretch while the game is on screen (a tick whose picture is older than `frozenMaxMs`; its stale time).
 */
export function judgeTicks(ticks, { everyMs = 150, blackMaxMs = 500, frozenMaxMs = 500 } = {}) {
  let run = 0, longestBlack = 0, blackAt = null, runStart = null;
  let frozen = 0, frozenAt = null;
  for (const k of ticks) {
    if (k.black && k.cls !== 'loading') {
      if (run === 0) runStart = k.ms;
      run += everyMs;
      if (run > longestBlack) { longestBlack = run; blackAt = runStart; }
    } else run = 0;
    if (k.cls === 'play' && k.staleMs > frozen) { frozen = k.staleMs; frozenAt = k.ms; }
  }
  const problems = [];
  if (longestBlack > blackMaxMs) problems.push(`plain black for ${longestBlack} ms from ${blackAt} ms outside the loading screen (limit ${blackMaxMs})`);
  if (frozen > frozenMaxMs) problems.push(`the game picture froze for ${frozen} ms at ${frozenAt} ms (limit ${frozenMaxMs})`);
  const phases = [];
  for (const k of ticks) if (!phases.length || phases[phases.length - 1].phase !== k.phase) phases.push({ phase: k.phase, ms: k.ms });
  return { ok: problems.length === 0, problems, longestBlackMs: longestBlack, blackAtMs: blackAt, frozenMs: frozen, frozenAtMs: frozenAt, phases };
}
