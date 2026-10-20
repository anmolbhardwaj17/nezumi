import type { Vec3Tuple } from '../../core/events';
import type { SwingCord } from '../../systems/swing';
import { MOVE } from './moveTuning';

/**
 * The cord swing's rules (P2-063, TECH.md "Traversal", Cord swing). Pure: the player keeps a `SwingState` and steps it
 * on the fixed step; the numbers are `MOVE.swing` (the same in every movement preset).
 *
 * The rat is a pendulum in a vertical plane through the pivot (the plane's heading `yaw`, set at the grab by the run it
 * came in with). `theta` is the cord's angle from straight down (+ toward the heading), `omega` its rate. The paws hold
 * the cord `d` m below the pivot; the pendulum's length is that plus the hanging body's middle (`bodyDrop`). The drawn
 * rat hangs from its paws in the `swing` clip, its feet point (the model's origin, the controller's feet) `GRIP` under
 * and behind the paws in the rat's own frame, the whole body turned by `theta` about the swing's axis.
 */

/** Where the paws are in the `swing` clip, in the rat's frame from its feet point (m at scale 1; measured on the clip). */
export const GRIP = { y: 0.111, z: 0.022 } as const;

/**
 * Where the held cord leaves the body below the paws (the drawn cord, P2-063), in the rat's own frame (+z forward, +y up),
 * from the paws and the middle of the hind toes: just in front of the toes (`toeFront`) while they are forward of the
 * paws (legs out behind at the back peak); with the knees drawn up (the toes under the body) it runs straight down from
 * the paws (`down` forward of them) to just over the toes' height (`lift`) instead, so it never cuts the belly (2 mm or
 * more clear in every frame of the clip on every variant, `clipProbe.test.ts`). Between the two over `span` of the toes' way back.
 */
export const CORD_BELOW = { toeFront: 0.01, down: 0.006, lift: 0.012, from: -0.005, span: 0.02 } as const;
export function cordBelowPaws(paws: Vec3Tuple, toes: Vec3Tuple, scale: number): Vec3Tuple {
  const C = CORD_BELOW;
  const w = Math.min(1, Math.max(0, (paws[2] - toes[2] - C.from * scale) / (C.span * scale)));
  const a: Vec3Tuple = [toes[0], toes[1], toes[2] + C.toeFront * scale];
  const b: Vec3Tuple = [paws[0], toes[1] + C.lift * scale, paws[2] + C.down * scale];
  return [a[0] + (b[0] - a[0]) * w, a[1] + (b[1] - a[1]) * w, a[2] + (b[2] - a[2]) * w];
}

export interface SwingState {
  cord: SwingCord;
  /** Heading of the swing plane (rad, like the facing: 0 faces +z): + theta swings toward it. */
  yaw: number;
  theta: number;
  omega: number;
  /** Grip: pivot to the paws along the cord (m). */
  d: number;
  /** The rat's size (Haru 1). */
  scale: number;
  /** Sneak held at the bottom of the cord (s): `dropHold` of it lets go. */
  dropT: number;
}

export interface SwingInput {
  /** The stick along the swing's heading, -1..1 (+ forward). */
  pump: number;
  /** +1 climbs up the cord, -1 down, 0 holds. */
  climb: number;
}

export interface SwingStepResult {
  /** The swing turned at a peak this step (with an arc worth a creak). */
  turned: boolean;
  /** Sneak was held at the bottom long enough: let go. */
  drop: boolean;
}

const S = MOVE.swing;
/** Integration step (s): any fixed step is cut into steps no longer than this, so a step at time scale 4 is as stable. */
const SUB = 1 / 240;
/** An arc under this (rad) is hanging still: the stick starts the swing either way. */
const STILL = 0.035;

/** The pendulum's length for a grip `d` (m). */
export const pendulumLength = (d: number, scale: number): number => d + S.bodyDrop * scale;

/** The highest angle (rad) the swing reaches with its energy now (no damping): its arc. */
export function swingArc(theta: number, omega: number, len: number, g: number = S.g): number {
  const e = 0.5 * len * omega * omega + g * (1 - Math.cos(theta));
  const c = 1 - e / g;
  return c <= -1 ? Math.PI : Math.acos(Math.min(1, c));
}

/** The grip's limits on a cord (m from the pivot). */
export function gripRange(cord: SwingCord): [number, number] {
  const hi = Math.max(S.dMin, cord.length - S.endKeep);
  return [Math.min(S.dMin, hi), hi];
}

/**
 * One pendulum step of `dt` s (cut into `SUB` s steps, semi-implicit Euler): gravity, damping and the pump. The pump
 * pushes `pump * MOVE.swing.pump` m/s2 along the swing while the stick agrees with the way it swings (or the rat hangs
 * still) and the arc is under `maxArc`; against the swing it does nothing.
 */
export function stepPendulum(st: { theta: number; omega: number }, len: number, pump: number, dt: number): void {
  const n = Math.max(1, Math.ceil(dt / SUB - 1e-9));
  const h = dt / n;
  const p = Math.max(-1, Math.min(1, pump));
  for (let i = 0; i < n; i++) {
    let a = -(S.g / len) * Math.sin(st.theta) - S.damp * st.omega;
    if (p !== 0) {
      const arc = swingArc(st.theta, st.omega, len);
      if ((p * st.omega > 0 || arc < STILL) && arc < S.maxArc) a += (p * S.pump) / len;
    }
    st.omega += a * h;
    st.theta += st.omega * h;
  }
}

/** Steps the swing: the pump, then the climb along the cord, then whether it turned at a peak or lets go. */
export function stepSwing(s: SwingState, input: SwingInput, dt: number): SwingStepResult {
  const w0 = s.omega;
  stepPendulum(s, pendulumLength(s.d, s.scale), input.pump, dt);
  const [lo, hi] = gripRange(s.cord);
  if (input.climb !== 0) s.d = Math.min(hi, Math.max(lo, s.d - Math.sign(input.climb) * S.climb * dt));
  s.dropT = input.climb < 0 && s.d >= hi - 1e-9 ? s.dropT + dt : 0;
  const turned = w0 !== 0 && Math.sign(s.omega) !== Math.sign(w0) && swingArc(s.theta, s.omega, pendulumLength(s.d, s.scale)) >= S.creakArc;
  return { turned, drop: s.dropT >= S.dropHold - 1e-9 };
}

/** The forward (heading) unit vector of the swing plane (x, z). */
export const swingForward = (yaw: number): [number, number] => [Math.sin(yaw), Math.cos(yaw)];

/**
 * The feet point (the model's origin) relative to the pivot for a swing at `theta` with grip `d`: `GRIP` under and
 * behind the paws in the rat's frame, turned by `theta` about the swing's axis, so the paws are `d` down the cord.
 */
export function feetOffset(yaw: number, theta: number, d: number, scale: number): Vec3Tuple {
  const r = d + GRIP.y * scale;
  const gz = GRIP.z * scale;
  const y = -r * Math.cos(theta) - gz * Math.sin(theta);
  const along = r * Math.sin(theta) - gz * Math.cos(theta);
  const [fx, fz] = swingForward(yaw);
  return [fx * along, y, fz * along];
}

/** The feet point's velocity (m/s, world) for a swing at `theta` turning at `omega`. */
export function feetVelocity(yaw: number, theta: number, omega: number, d: number, scale: number): Vec3Tuple {
  const r = d + GRIP.y * scale;
  const gz = GRIP.z * scale;
  const vy = (r * Math.sin(theta) - gz * Math.cos(theta)) * omega;
  const va = (r * Math.cos(theta) + gz * Math.sin(theta)) * omega;
  const [fx, fz] = swingForward(yaw);
  return [fx * va, vy, fz * va];
}

/**
 * The velocity a jump lets go with (m/s, world): the swing's own velocity at the feet plus `releaseUp` m/s up. A release
 * higher than `releaseCap` on a side (late, near or past the peak) throws toward that side as from the cap angle with the
 * swing's energy, so a press at the peak still flies across instead of dropping straight down.
 */
export function releaseVelocity(s: SwingState): Vec3Tuple {
  const len = pendulumLength(s.d, s.scale);
  let theta = s.theta;
  let omega = s.omega;
  if (Math.abs(theta) > S.releaseCap) {
    const arc = swingArc(theta, omega, len);
    const side = Math.sign(theta);
    theta = side * S.releaseCap;
    omega = side * Math.sqrt(Math.max(0, (2 * S.g * (Math.cos(theta) - Math.cos(arc))) / len));
  }
  const v = feetVelocity(s.yaw, theta, omega, s.d, s.scale);
  return [v[0], v[1] + S.releaseUp, v[2]];
}
