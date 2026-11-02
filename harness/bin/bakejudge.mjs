// Judging a bake A/B (P5-087), the pure part of bakecheck.mjs.
//
// Why: one bakecheck reading (mean of 2 on minus mean of 2 off) swung from -1.6 to +0.7 ms on pachinko High at a 1 minute
// load of 2 to 45 (P5-081), and the den's High margin is thin (median 0.19 ms, single readings up to 0.206, P5-085). So
// bakecheck takes several interleaved samples on one page (each rep measures on and off back to back, the order turned
// every rep: on off, off on, ...), takes the per rep difference on minus off (slow drift cancels within a pair), and judges
// the cap on the MEDIAN of those differences. Their spread (the interquartile range) and the machine's 1 minute load say
// whether the number can be trusted: over either limit the verdict is NOISY and the cap is not judged.

const num = (v) => typeof v === 'number' && Number.isFinite(v);
const r3 = (v) => Math.round(v * 1000) / 1000;

export const BAKE_JUDGE_DEFAULTS = Object.freeze({ minReps: 3, maxLoad: 4, maxSpread: 0.04 });

/** Quantile q (0..1) of finite numbers, linear between the sorted values; null for none. */
export function quantile(values, q) {
  const s = (values || []).filter(num).sort((a, b) => a - b);
  if (!s.length) return null;
  const x = Math.min(1, Math.max(0, q)) * (s.length - 1);
  const i = Math.floor(x);
  const f = x - i;
  return i + 1 < s.length ? s[i] + (s[i + 1] - s[i]) * f : s[i];
}

/** Per rep differences a[i] - b[i] (the same index is one interleaved pair); pairs with a missing side are dropped. */
export function pairedDiffs(a, b) {
  const out = [];
  for (let i = 0; i < Math.min(a?.length ?? 0, b?.length ?? 0); i++) if (num(a[i]) && num(b[i])) out.push(a[i] - b[i]);
  return out;
}

/** The order of states for rep `i`: forward on even reps, reversed on odd ones (A B, B A, ...), so a drift cancels. */
export function repOrder(states, i) {
  return i % 2 ? states.slice().reverse() : states.slice();
}

/**
 * Judges paired differences (ms) against a cap. `loads` are the 1 minute load averages read during the run.
 * Returns {n, median, spread, lo, hi, q1, q3, loadMax, verdict: 'OK' | 'OVER' | 'NOISY', why}: NOISY (the cap is not
 * judged) with fewer than `minReps` pairs, a load over `maxLoad` at any sample, or an interquartile range over `maxSpread`.
 */
export function judgeBake(diffs, cap, loads = [], o = {}) {
  const { minReps, maxLoad, maxSpread } = { ...BAKE_JUDGE_DEFAULTS, ...o };
  const d = (diffs || []).filter(num);
  const q1 = quantile(d, 0.25);
  const q3 = quantile(d, 0.75);
  const med = quantile(d, 0.5);
  const l = (loads || []).filter(num);
  const loadMax = l.length ? r3(Math.max(...l)) : null;
  const out = {
    n: d.length,
    median: med == null ? null : r3(med),
    spread: q1 == null || q3 == null ? null : r3(q3 - q1),
    lo: d.length ? r3(Math.min(...d)) : null,
    hi: d.length ? r3(Math.max(...d)) : null,
    q1: q1 == null ? null : r3(q1),
    q3: q3 == null ? null : r3(q3),
    loadMax,
    cap,
  };
  const why = [];
  if (d.length < minReps) why.push(`${d.length} paired samples (need ${minReps})`);
  if (loadMax != null && loadMax > maxLoad) why.push(`load ${loadMax} over ${maxLoad}`);
  if (out.spread != null && out.spread > maxSpread) why.push(`spread ${out.spread} ms over ${maxSpread}`);
  if (why.length) return { ...out, verdict: 'NOISY', why: why.join(', ') };
  return { ...out, verdict: out.median <= cap ? 'OK' : 'OVER', why: '' };
}

/** One line for the console: the verdict first, then the number and how far it can be trusted. */
export function judgeText(preset, j) {
  const stats = `median ${j.median} ms of ${j.n} paired on minus off (spread ${j.spread} ms IQR, range ${j.lo} to ${j.hi}; load up to ${j.loadMax})`;
  if (j.verdict === 'NOISY') return `${preset}: NOISY (${j.why}): ${stats}, not judged against the cap ${j.cap}`;
  return `${preset}: bake costs ${j.median} ms, ${j.verdict === 'OK' ? 'OK under' : 'OVER'} the cap ${j.cap}: ${stats}`;
}
