import { CROW } from '../../actors/crow/tuning';
import type { CrowSnapshot } from './types';

/**
 * P4-027: when could a crow next strike the rat? A lower bound (s) a bot waits on before a move it cannot dodge out of (a
 * jump, a pull up, a walk onto a narrow top). Read from the crow's snapshot the way a player reads the sky: its shadow and
 * HUD eye (lock, dive), and where its circle carries it.
 *
 *   dive     the strike lands when the dive ends
 *   lock     the rest of the lock, then the dive
 *   recover  its cooldown, then a lock and a dive (it may rejoin its circle anywhere)
 *   circle   flown forward on its circle (the centre drifting home): the first moment, once its cooldown is over, it is within
 *            sight of the rat (plus `margin` m for the rat's own move), then a lock and a dive
 *
 * It never sees past cover, the street gap rule or Karasu's refuge here (those only make a strike later): a bound, not a
 * forecast. `horizon` (s) caps the look ahead (Infinity when no strike can come before it).
 */
type Crow = CrowSnapshot['crows'][number];

const LOCK_DIVE = CROW.lock + CROW.dive.time;
const STEP = 0.05;

export function strikeIn(c: Crow, rat: readonly [number, number, number], o: { margin?: number; horizon?: number } = {}): number {
  if (c.npc) return Infinity;
  const horizon = o.horizon ?? 12;
  const sight = CROW.sight.across + (o.margin ?? 0.5);
  switch (c.mode) {
    case 'dive':
      return Math.max(0, 1 - (c.diveU ?? 0)) * CROW.dive.time;
    case 'lock':
      return Math.max(0, CROW.lock * (1 - c.lockFill)) + CROW.dive.time;
    case 'circle':
      break;
    case 'roost':
    case 'perch':
      return Infinity;
    default:
      // recover (and anything new): it may come out of its pull up anywhere.
      return Math.max(0, c.cooldown) + LOCK_DIVE;
  }
  const k = c.circle;
  if (!k) return Math.max(0, c.cooldown) + LOCK_DIVE;
  let cx = k.c[0];
  let cz = k.c[1];
  let theta = k.theta;
  const w = (k.dir * CROW.circle.speed) / k.r;
  const drift = CROW.circle.drift * STEP;
  for (let t = 0; t <= horizon; t += STEP) {
    const x = cx + k.r * Math.cos(theta);
    const z = cz + k.r * Math.sin(theta);
    if (t >= c.cooldown && Math.hypot(x - rat[0], z - rat[2]) <= sight) return t + LOCK_DIVE;
    theta += w * STEP;
    const dx = k.home[0] - cx;
    const dz = k.home[1] - cz;
    const dl = Math.hypot(dx, dz);
    if (dl > 1e-6) {
      const f = Math.min(1, drift / dl);
      cx += dx * f;
      cz += dz * f;
    }
  }
  return Infinity;
}

/** The soonest any crow could strike the rat at `rat` (Infinity: none within the horizon, or no crows). */
export function soonestStrike(snap: CrowSnapshot | null, rat: readonly [number, number, number] | null, o: { margin?: number; horizon?: number } = {}): number {
  if (!snap || !rat) return Infinity;
  let best = Infinity;
  for (const c of snap.crows) best = Math.min(best, strikeIn(c, rat, o));
  return best;
}
