import type { Vec3Tuple } from '../../core/events';
import { lineAt, lineLength, projectLine, type BalanceLine } from '../../systems/balance';
import type { MoveStyle } from '../../systems/noise';
import { MOVE } from './moveTuning';
import { lineGust } from '../../systems/gusts';

/**
 * The player's balance mode (P2-061, TECH.md "Traversal", Balance line). Pure: which line the rat snaps onto, and one
 * fixed step along it. The player system drives the body to `lineTop(line, s)` (no gravity, like the climb), so the rat
 * never falls while it is on the line: it leaves it at an end, by a jump, or by holding the stick across it.
 */

const B = MOVE.balance;

export interface BalanceHit {
  line: BalanceLine;
  s: number;
  /** Signed sideways offset of the feet from the line (m, + left of its tangent) and height over its top (m). */
  side: number;
  dy: number;
}

/**
 * The line to snap onto, or null. `land`: in the air, falling, the feet within `snapSide` sideways and from a little
 * under the top to `snapUp` over it this step or the next (`dyNext`, so a fast fall does not step over the window).
 * `walk`: on the ground, the feet within `snapSide` sideways and `snapDown` under to `snapUp` over its top, the stick
 * along the line (within `along` of it; at an end, pointing onto it), over the line's span.
 */
export function findBalance(
  lines: readonly BalanceLine[],
  feet: Vec3Tuple,
  o: { kind: 'land'; vyStep: number } | { kind: 'walk'; dir: [number, number] | null },
): BalanceHit | null {
  let best: BalanceHit | null = null;
  const cosAlong = Math.cos(B.along);
  for (const line of lines) {
    if (line.gone) continue;
    const p = projectLine(line, feet[0], feet[2]);
    if (!p.inside || Math.abs(p.side) > B.snapSide) continue;
    const dy = feet[1] - p.top;
    if (o.kind === 'land') {
      if (dy < -B.snapDown || Math.min(dy, dy + o.vyStep) > B.snapUp) continue;
    } else {
      if (dy < -B.snapDown || dy > B.snapUp || !o.dir) continue;
      const at = lineAt(line, p.s);
      const c = o.dir[0] * at.dir[0] + o.dir[1] * at.dir[1];
      if (Math.abs(c) < cosAlong) continue;
      const len = lineLength(line);
      // Near an end only a stick pointing onto the line steps on (walking off its end is not stepping back on).
      if (p.s < 0.1 && c < cosAlong) continue;
      if (p.s > len - 0.1 && c > -cosAlong) continue;
    }
    if (!best || Math.abs(p.side) < Math.abs(best.side)) best = { line, s: p.s, side: p.side, dy };
  }
  return best;
}

export interface BalanceState {
  line: BalanceLine;
  /** Arc length of the feet along the line (m). */
  s: number;
  /** Speed along the line (m/s, + toward its end). */
  v: number;
  /** Body yaw (rad, 0 faces +z). */
  facing: number;
  /** Seconds the stick has been held across the line. */
  across: number;
  /** Sideways lean (rad, + to the rat's left) and the clock of its wobble (s). */
  lean: number;
  t: number;
  /** The snap: the feet's offset from the line when it caught them (m, world), eased out. */
  snap: Vec3Tuple;
  /** P4-005: the wind gust's tip meter (0..1; 1 throws the rat off downwind) and the gust's share of the lean (rad). */
  gustTip: number;
  gustLean: number;
}

export function newBalance(hit: BalanceHit, feet: Vec3Tuple, facing: number, line = hit.line): BalanceState {
  const at = lineAt(line, hit.s);
  const top = [at.pos[0], at.pos[1] + line.radius, at.pos[2]];
  return { line, s: hit.s, v: 0, facing, across: 0, lean: 0, t: 0, snap: [feet[0] - (top[0] as number), feet[1] - (top[1] as number), feet[2] - (top[2] as number)], gustTip: 0, gustLean: 0 };
}

export interface BalanceInput {
  /** Unit world direction of the stick, or null when it is let go (under 0.3). */
  dir: [number, number] | null;
  /** Stick magnitude 0..1. */
  mag: number;
  style: MoveStyle;
  /** Carry and buff speed factor. */
  speedMul: number;
  /** P4-005: a wind gust's push at the feet (m/s, world x z), or null. */
  gust?: readonly [number, number] | null;
}

export interface BalanceStep {
  /** The rat holds the stick across the line long enough: step off to this side (+1 left, -1 right). 0: stays on. */
  off: number;
  /** Walked off an end of the line. */
  end: boolean;
  /** Turn rate this step (rad/s). */
  turn: number;
  /** P4-005: true on the step a wind gust throws the rat off (`off` is then the downwind side). */
  gustThrown?: boolean;
}

/** Top speed along the line for a move style (m/s). */
export const balanceSpeed = (style: MoveStyle): number => (style === 'sprint' ? B.sprint : style === 'sneak' ? B.sneak : B.walk);

const wrap = (a: number): number => {
  let d = a % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
};

/** One fixed step along the line (mutates `st`). */
export function stepBalance(st: BalanceState, inp: BalanceInput, dt: number): BalanceStep {
  const line = st.line;
  const len = lineLength(line);
  const at = lineAt(line, st.s);
  const cosAlong = Math.cos(B.along);
  // The stick against the line: along it (either way) moves, across it counts toward stepping off.
  const c = inp.dir ? inp.dir[0] * at.dir[0] + inp.dir[1] * at.dir[1] : 0;
  // Left of the tangent (dx, dz) is (dz, -dx): + when the stick points to the line's left.
  const crossLeft = inp.dir ? inp.dir[0] * at.dir[1] - inp.dir[1] * at.dir[0] : 0;
  let want = 0;
  let wantSign = 0;
  let off = 0;
  if (inp.dir && Math.abs(c) >= cosAlong) {
    wantSign = Math.sign(c);
    want = Math.min(line.maxSpeed ?? Infinity, balanceSpeed(inp.style) * inp.speedMul) * Math.min(1, inp.mag);
    st.across = 0;
  } else if (inp.dir && inp.mag > 0.5) {
    st.across += dt;
    if (st.across >= B.across - 1e-9) off = Math.sign(crossLeft) || 1;
  } else st.across = 0;
  // Which way the body faces along the line (+1 toward the end).
  const faceSign = Math.cos(wrap(st.facing - at.heading)) >= 0 ? 1 : -1;
  let turn = 0;
  const prevFacing = st.facing;
  if (wantSign !== 0 && wantSign !== faceSign) {
    // Turning round on the line: stop first, then turn in place, then go.
    if (Math.abs(st.v) > 0.02) st.v = Math.sign(st.v) * Math.max(0, Math.abs(st.v) - B.brake * dt);
    else {
      st.v = 0;
      const goal = wantSign > 0 ? at.heading : at.heading + Math.PI;
      const d = wrap(goal - st.facing);
      st.facing += Math.sign(d) * Math.min(Math.abs(d), B.turn * dt);
    }
  } else {
    const target = want * (wantSign || faceSign);
    const dv = target - st.v;
    const rate = Math.abs(target) > Math.abs(st.v) && Math.sign(target) === Math.sign(st.v || target) ? B.accel : B.brake;
    st.v += Math.sign(dv) * Math.min(Math.abs(dv), rate * dt);
    // The body keeps to the line's heading (a rope's curve, a bent chopstick bridge).
    const goal = faceSign > 0 ? at.heading : at.heading + Math.PI;
    const d = wrap(goal - st.facing);
    st.facing += Math.sign(d) * Math.min(Math.abs(d), B.turn * dt);
  }
  turn = wrap(st.facing - prevFacing) / dt;
  st.s += st.v * dt;
  let end = false;
  if (st.s < 0 || st.s > len) {
    st.s = Math.max(0, Math.min(len, st.s));
    end = true;
  }
  // Lean: with the stick across the line (left of the body's heading is +), plus a small wobble that grows with speed.
  st.t += dt;
  const fwd = Math.cos(wrap(st.facing - at.heading)) >= 0 ? 1 : -1;
  const stickLeft = crossLeft * fwd;
  const wob = B.wobble * Math.sin(2 * Math.PI * B.wobbleHz * st.t) * (0.5 + 0.5 * Math.min(1, Math.abs(st.v) / B.walk));
  // P4-005: a wind gust across the line leans the body downwind (less when the stick leans into it) and fills the tip
  // meter: a gallop is thrown off, a walk that does not counter is thrown off after about 1.5 s, sneaking or still holds.
  const g = inp.gust ?? null;
  const gustLeftLine = g ? g[0] * at.dir[1] - g[1] * at.dir[0] : 0;
  const gl = lineGust({ left: gustLeftLine * fwd, stickLeft: inp.dir ? stickLeft : 0, speed: Math.abs(st.v), sprint: B.sprint * inp.speedMul, walk: B.walk * inp.speedMul, style: inp.style });
  st.gustTip = Math.max(0, Math.min(1, st.gustTip + gl.tip * dt));
  let gustThrown = false;
  if (st.gustTip >= 1 && off === 0 && Math.abs(gustLeftLine) > 1e-4) {
    off = Math.sign(gustLeftLine);
    gustThrown = true;
  }
  // P6-024: the rope slipped its bollard: the rat comes off with it.
  if (line.gone && off === 0) off = 1;
  const leanWant = Math.max(-0.25, Math.min(0.25, stickLeft * B.leanStick)) + wob + gl.lean;
  st.lean += (leanWant - st.lean) * (1 - Math.exp(-dt / B.leanTau));
  st.gustLean += (gl.lean - st.gustLean) * (1 - Math.exp(-dt / B.leanTau));
  // The snap eases out over a few steps (no jump of the body onto the line).
  const k = Math.exp(-dt / 0.05);
  st.snap = [st.snap[0] * k, st.snap[1] * k, st.snap[2] * k];
  return gustThrown ? { off, end, turn, gustThrown } : { off, end, turn };
}
