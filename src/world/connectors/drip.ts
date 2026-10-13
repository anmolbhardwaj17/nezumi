/**
 * A drip to time (P2-076): a leaking joint lets go of a short burst of drops, then rests. Pure timing, shared by the
 * hazard (does a drop land on the rat this step?) and the drawn drip (bead swelling, drop falling, splash), so what the
 * player sees and what hits always agree. All times are seconds on the sim clock since the drip's clock started.
 */

export interface DripSpec {
  /** First drop lands this long after the clock starts. */
  first: number;
  /** Drops per burst and the time between two drops of a burst. */
  burst: number;
  gap: number;
  /** Rest after the last drop of a burst before the next burst's first drop lands. */
  rest: number;
  /** Height the drop falls (m): its fall time is sqrt(2 h / g). */
  height: number;
}

export interface DripLanding {
  /** Sim time of the landing (clock time). */
  t: number;
  /** Index of the drop in its burst (0 first) and whether it is the burst's last. */
  n: number;
  last: boolean;
  /** Burst number since the clock started. */
  burst: number;
}

const G = 9.81;

export const dripFallTime = (s: DripSpec): number => Math.sqrt((2 * s.height) / G);
export const dripPeriod = (s: DripSpec): number => (s.burst - 1) * s.gap + s.rest;

/** Landing time of drop `n` of burst `c`. */
export const dripLandingAt = (s: DripSpec, c: number, n: number): number => s.first + c * dripPeriod(s) + n * s.gap;

/** Every landing in (t0, t1] (clock times; t0 may be negative for "from the start"). */
export function dripLandings(s: DripSpec, t0: number, t1: number): DripLanding[] {
  const out: DripLanding[] = [];
  if (t1 <= t0) return out;
  const P = dripPeriod(s);
  const c0 = Math.max(0, Math.floor((t0 - s.first) / P) - 1);
  for (let c = c0; ; c++) {
    if (dripLandingAt(s, c, 0) > t1) break;
    for (let n = 0; n < s.burst; n++) {
      const t = dripLandingAt(s, c, n);
      if (t > t0 && t <= t1) out.push({ t, n, last: n === s.burst - 1, burst: c });
    }
  }
  return out;
}

export interface DripLook {
  /** The bead hanging at the joint: 0 (none) to 1 (about to fall). */
  bead: number;
  /** A falling drop: 0 at the joint to 1 at the landing, or null. */
  fall: number | null;
  /** A splash after a landing: 0 just landed to 1 gone, or null. */
  splash: number | null;
}

/** How long a splash shows after a landing. */
export const SPLASH_SEC = 0.18;

/** What the drip looks like at clock time `t`. */
export function dripLook(s: DripSpec, t: number): DripLook {
  const fall = dripFallTime(s);
  const P = dripPeriod(s);
  // The drop whose fall (or landing) is nearest after t, and the one that landed last.
  let next = Infinity;
  let prev = -Infinity;
  const c0 = Math.max(0, Math.floor((t - s.first) / P) - 1);
  for (let c = c0; c < c0 + 3; c++) {
    for (let n = 0; n < s.burst; n++) {
      const L = dripLandingAt(s, c, n);
      if (L > t && L < next) next = L;
      if (L <= t && L > prev) prev = L;
    }
  }
  const falling = next - t < fall ? (fall - (next - t)) / fall : null;
  // The bead swells between the previous drop letting go and this one letting go (at least a short moment).
  const releaseNext = next - fall;
  const releasePrev = prev === -Infinity ? -Infinity : prev - fall;
  let bead = 0;
  if (falling === null) {
    const start = Math.max(releasePrev, releaseNext - Math.max(0.08, s.rest));
    bead = Math.min(1, Math.max(0, (t - start) / Math.max(1e-3, releaseNext - start)));
  }
  const since = t - prev;
  const splash = since >= 0 && since < SPLASH_SEC ? since / SPLASH_SEC : null;
  return { bead, fall: falling, splash };
}
