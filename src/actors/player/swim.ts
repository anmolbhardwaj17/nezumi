import { STAMINA, type StaminaState } from '../../systems/stamina';
import { MOVE } from './moveTuning';
import { wrapDelta, type V2 } from './motion';

/**
 * Swimming (P4-012, GAME.md "Chapter 3 systems": Swimming). Pure rules on `MOVE.swim`; the player senses the water
 * (`WaterZones.surfaceAt` and the floor under it) and drives the body (`PlayerSystem.runSwim`, `RatController.swimStep`).
 *
 * - Floats: water more than `enter` (0.08 m) over the floor under the feet; the feet ride `float` under the surface. The
 *   rat stands again where the floor comes within `stand` of the surface (`bedDepth`).
 * - Speeds: swim 0.55, sprint 0.8 m/s while stamina lasts, 0.3 at 0 stamina, x0.8 carrying (`swimTopSpeed`).
 * - Stamina: drains 6 a second while swimming, 15 sprinting, never refills in the water; at 0 the rat is tired and loses a
 *   health pip every 2 s (`stepSwimStamina`).
 * - No jumps. Climbs out onto an edge up to 0.12 m over the surface (`canClimbOut`) or grabs a climbable.
 * - Paddle strokes (`stepStroke`): one every `stroke` s at the swim speed, a 0.6 m splash on water while moving.
 */

/** Water depth over the floor (m): the surface less the floor under the feet; 0 with no water or no floor found. */
export function bedDepth(surface: number | null, floor: number | null): number {
  if (surface === null) return 0;
  return floor === null ? 1 : Math.max(0, surface - floor);
}

/** True when water this deep over the floor floats the rat. */
export const floats = (bed: number): boolean => bed > MOVE.swim.enter;

/** True when a swimming rat finds its feet again (the floor within `stand` of the surface). */
export const findsFloor = (bed: number): boolean => bed < MOVE.swim.stand;

/** Where the feet ride: `float` m under the surface, never under the floor. */
export function floatFeetY(surface: number, floor: number | null): number {
  const y = surface - MOVE.swim.float;
  return floor === null ? y : Math.max(y, floor);
}

/** Top swim speed (m/s): sprint while not tired, tired at 0 stamina, times the carry and the tuning multipliers. */
export function swimTopSpeed(o: { sprint: boolean; tired: boolean; carrying: boolean; speedMul?: number }): number {
  const S = MOVE.swim;
  const base = o.tired ? S.tired : o.sprint ? S.sprint : S.speed;
  return base * (o.carrying ? MOVE.carryMul : 1) * (o.speedMul ?? 1);
}

/** The swim's own clock: the drown pip timer (s at 0 stamina). */
export interface SwimClock {
  drownT: number;
}

export interface SwimStaminaStep {
  /** Sprint was really on this step (wanted, and the rat is not tired). */
  sprintActive: boolean;
  /** One health pip is lost on this step. */
  pip: boolean;
}

/**
 * One swim step of the stamina (in place): `drain` a second, `sprintDrain` while sprinting (the stick moving, not tired),
 * the regen held (the delay kept at its full length so a rat leaving the water waits as after a sprint). At 0 the bar is
 * exhausted (tired) and every `pipEvery` s at 0 costs a pip.
 */
export function stepSwimStamina(s: StaminaState, c: SwimClock, o: { dt: number; sprint: boolean }): SwimStaminaStep {
  const S = MOVE.swim;
  const tired = s.exhausted || s.value <= 0;
  const sprintActive = o.sprint && !tired;
  s.value = Math.max(0, s.value - (sprintActive ? S.sprintDrain : S.drain) * o.dt);
  s.delay = STAMINA.regenDelay;
  let pip = false;
  if (s.value <= 0) {
    s.exhausted = true;
    c.drownT += o.dt;
    if (c.drownT >= S.pipEvery - 1e-9) {
      c.drownT -= S.pipEvery;
      pip = true;
    }
  } else c.drownT = 0;
  return { sprintActive, pip };
}

/**
 * One step of the swim velocity (m/s, x and z): eases toward `target` at `MOVE.swim.accel` (exponential, so a let go
 * stick glides to a stop in about a second, and never overshoots).
 */
export function stepSwimVel(vel: V2, target: V2, dt: number): V2 {
  const k = 1 - Math.exp(-MOVE.swim.accel * dt);
  const x = vel[0] + (target[0] - vel[0]) * k;
  const z = vel[1] + (target[1] - vel[1]) * k;
  return Math.abs(x) + Math.abs(z) < 1e-5 ? [0, 0] : [x, z];
}

/** The body's facing turned toward `want` (rad) at `MOVE.swim.turn` rad/s for this step. */
export function swimTurn(facing: number, want: number, dt: number): number {
  const d = wrapDelta(facing, want);
  const max = MOVE.swim.turn * dt;
  return facing + Math.max(-max, Math.min(max, d));
}

/** True when an edge with its top `top` m high can be climbed out onto from water whose surface is at `surface`. */
export function canClimbOut(top: number, surface: number): boolean {
  const over = top - surface;
  return over >= -0.02 && over <= MOVE.swim.climbOut + MOVE.swim.climbTol;
}

/**
 * Paddle strokes: the stroke phase (0..1) advances at one stroke per `stroke` s at the swim speed (faster sprinting,
 * `strokeIdle` s treading water). Returns the new phase and whether a stroke started this step (a splash when moving).
 */
export function stepStroke(phase: number, speed: number, dt: number): { phase: number; stroke: boolean } {
  const S = MOVE.swim;
  const period = speed <= S.quiet ? S.strokeIdle : Math.max(0.28, S.stroke * (S.speed / Math.max(speed, 0.3)));
  const next = phase + dt / period;
  return next >= 1 ? { phase: next - Math.floor(next), stroke: true } : { phase: next, stroke: false };
}
