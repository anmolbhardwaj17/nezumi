import type { Vec3Tuple } from '../../core/events';
import type { FightBody } from '../../systems/fight';
import { MOVE } from './moveTuning';

/**
 * P3-013 combat verbs for Haru (GAME.md "Chapter 2 systems": Dodge, Bite, Lunge; numbers in `MOVE.combat`). Pure: a small
 * state machine fed the fresh button presses of each fixed step, the dash speed profile, and the hit volumes and tests
 * the player and the vitest dummy share. The player (`PlayerSystem.combatStep`) runs it in the ground mode only.
 *
 * Input rule (GAME.md "Player verbs"): one button at a time. A lunge is `attack` within 0.3 s after a dodge ends (or
 * pressed during the dodge: it lunges the moment the roll ends), or `attack` while galloping.
 */
export const COMBAT = MOVE.combat;

export type CombatAct = 'none' | 'dodge' | 'bite' | 'lunge' | 'recover';

export interface CombatState {
  act: CombatAct;
  /** Seconds into the act under way. */
  t: number;
  /** Unit horizontal direction of the dodge or the lunge (world x, z). */
  dir: [number, number];
  /** The roll's side: +1 rolls over to the rat's right, -1 to its left. */
  side: 1 | -1;
  /** Seconds since the last dodge ended (Infinity: no dodge, or its window was used by a lunge). */
  sinceDodge: number;
  /** `attack` was pressed during the dodge: it lunges when the roll ends. */
  queued: boolean;
  /** The target this bite or lunge already hit (one hit per act), or null. */
  hit: string | null;
  /** `recover`: its length (s) and whether it follows a lunge that hit or one that missed. */
  recover: number;
  missed: boolean;
}

export const newCombat = (): CombatState => ({ act: 'none', t: 0, dir: [0, 1], side: 1, sinceDodge: Infinity, queued: false, hit: null, recover: 0, missed: false });

export interface CombatInput {
  /** Fresh presses this step (a held button presses once). */
  dodge: boolean;
  attack: boolean;
  /** On the floor in the ground mode, not stunned, not gathering a jump: a dodge may start. */
  can: boolean;
  /** `can`, the mouth free and no human or cat close (`peaceful` false): a bite or a lunge may start. */
  canBite: boolean;
  /** Galloping (sprint at `lunge.gallop` m/s or more): `attack` lunges at once. */
  galloping: boolean;
  /** Stamina now (0..1 of the bar). */
  stamina: number;
  /** Unit move stick direction in the world, or null when it is centred. */
  stick: [number, number] | null;
  /** The body's heading (rad, yaw 0 faces +z). */
  facing: number;
  /** A heading to lunge along (toward a rat target, `aimLunge`), or null for the facing. */
  aim: number | null;
}

export interface CombatStep {
  /** An act that started on this step. */
  start: 'dodge' | 'bite' | 'lunge' | null;
  /** An act that ended on this step (a lunge's dash ending in its recovery counts as `lunge`). */
  ended: CombatAct | null;
  /** The lunge's dash ended without a hit on this step (the 0.5 s recovery starts). */
  miss: boolean;
}

const fwd = (yaw: number): [number, number] => [Math.sin(yaw), Math.cos(yaw)];
/** The rat's right in the world (yaw 0 faces +z, +x is the rat's left). */
const right = (yaw: number): [number, number] => [-Math.cos(yaw), Math.sin(yaw)];

/** Length (s) of the act under way. */
export function actLength(s: CombatState): number {
  switch (s.act) {
    case 'dodge':
      return COMBAT.dodge.time;
    case 'bite':
      return COMBAT.bite.time;
    case 'lunge':
      return COMBAT.lunge.dash;
    case 'recover':
      return s.recover;
    default:
      return 0;
  }
}

/** The roll side for a dodge along `dir` with the body facing `facing`: the side the stick leans to (right when straight). */
export function rollSide(dir: [number, number], facing: number): 1 | -1 {
  const r = right(facing);
  return dir[0] * r[0] + dir[1] * r[1] < -0.3 ? -1 : 1;
}

/** The dodge direction: along the stick, straight back from the facing with no stick. */
export function dodgeDir(stick: [number, number] | null, facing: number): [number, number] {
  if (stick) {
    const l = Math.hypot(stick[0], stick[1]);
    if (l > 1e-6) return [stick[0] / l, stick[1] / l];
  }
  const f = fwd(facing);
  return [-f[0], -f[1]];
}

/**
 * Speed (m/s) of an ease out dash of `dist` m over `time` s for the step from `t` to `t + dt`: the distance covered is
 * `dist * (1 - (1 - u)^2)` at u = t / time, so the steps add up to `dist` exactly on open floor.
 */
export function dashSpeed(dist: number, time: number, t: number, dt: number): number {
  if (dt <= 0) return 0;
  const d = (x: number): number => {
    const u = Math.min(1, Math.max(0, x / time));
    return dist * (1 - (1 - u) * (1 - u));
  };
  return (d(t + dt) - d(t)) / dt;
}

/** The dodge's invulnerable window is running (the first `dodge.invuln` s of the roll). */
export const invulnerable = (s: CombatState): boolean => s.act === 'dodge' && s.t < COMBAT.dodge.invuln - 1e-9;

/** The bite's jaws can close now (inside its hit window, no hit yet). */
export const biteOpen = (s: CombatState): boolean => s.act === 'bite' && s.hit === null && s.t >= COMBAT.bite.hitFrom - 1e-9 && s.t <= COMBAT.bite.hitTo + 1e-9;

/** The lunge is dashing and has not hit anything yet. */
export const lungeOpen = (s: CombatState): boolean => s.act === 'lunge' && s.hit === null;

/** The act moves the body on its own this step (the stick does not steer it): the dodge and the lunge's dash. */
export const dashing = (s: CombatState): boolean => s.act === 'dodge' || s.act === 'lunge';

/** Ends whatever act runs (the rat left the floor, was stunned, knocked out or teleported). */
export function cancelCombat(s: CombatState): void {
  s.act = 'none';
  s.t = 0;
  s.queued = false;
  s.hit = null;
  s.recover = 0;
  s.missed = false;
}

/** A bite or the lunge landed on `id`: one hit per act; a lunge stops its dash and recovers `lunge.hitRecover` s. */
export function landHit(s: CombatState, id: string): void {
  s.hit = id;
  if (s.act === 'lunge') {
    s.act = 'recover';
    s.t = 0;
    s.recover = COMBAT.lunge.hitRecover;
    s.missed = false;
  }
}

function startAttack(s: CombatState, i: CombatInput, out: CombatStep): void {
  const lunge = (s.sinceDodge <= COMBAT.lunge.window + 1e-9 || i.galloping) && i.stamina >= COMBAT.lunge.stamina - 1e-9;
  s.t = 0;
  s.hit = null;
  s.queued = false;
  if (lunge) {
    s.act = 'lunge';
    s.dir = fwd(i.aim ?? i.facing);
    s.sinceDodge = Infinity;
    out.start = 'lunge';
  } else {
    s.act = 'bite';
    out.start = 'bite';
  }
}

/**
 * One fixed step: advances the act under way (a dodge that ends opens the lunge window and fires a queued attack), then
 * takes this step's presses. A dodge starts from nothing, a bite past its hit window, or a lunge's hit recovery; never
 * from a dodge, a dash or a missed lunge's recovery (the opening a miss leaves). `attack` during a dodge is queued.
 */
export function stepCombat(s: CombatState, i: CombatInput, dt: number): CombatStep {
  const out: CombatStep = { start: null, ended: null, miss: false };
  let queued = false;
  if (s.act === 'none') s.sinceDodge += dt;
  else {
    s.t += dt;
    const len = actLength(s);
    if (s.t >= len - 1e-9) {
      const was = s.act;
      out.ended = was;
      const over = s.t - len;
      if (was === 'dodge') {
        s.act = 'none';
        s.t = 0;
        s.sinceDodge = over;
        queued = s.queued;
        s.queued = false;
      } else if (was === 'lunge') {
        // The dash ran out without a hit (a hit ends it in `landHit`): the opening.
        s.act = 'recover';
        s.t = over;
        s.recover = COMBAT.lunge.missRecover;
        s.missed = true;
        out.miss = true;
      } else {
        s.act = 'none';
        s.t = 0;
        s.missed = false;
      }
    }
  }
  if (!i.can) {
    // Off the floor or stunned: nothing new starts and a queued attack is dropped.
    s.queued = false;
    return out;
  }
  const dodgeFree = s.act === 'none' || (s.act === 'bite' && s.t > COMBAT.bite.hitTo) || (s.act === 'recover' && !s.missed);
  if (i.dodge && dodgeFree && i.stamina > 1e-6) {
    s.act = 'dodge';
    s.t = 0;
    s.dir = dodgeDir(i.stick, i.facing);
    s.side = rollSide(s.dir, i.facing);
    s.queued = false;
    s.hit = null;
    s.sinceDodge = Infinity;
    out.start = 'dodge';
    return out;
  }
  if (s.act === 'dodge') {
    if (i.attack && i.canBite) s.queued = true;
    return out;
  }
  if ((i.attack || queued) && s.act === 'none' && i.canBite) startAttack(s, i, out);
  return out;
}

// ---- Hit volumes and tests.

/** A capsule: the segment `a` to `b` (world m) swept by radius `r`. */
export interface HitVolume {
  a: Vec3Tuple;
  b: Vec3Tuple;
  r: number;
}

/**
 * The jaws' reach: from the front of the capsule (`jaw.front` ahead of the feet) on `bite.reach` m along the heading, at
 * `jaw.height` over the feet. The bite and the lunge both close with it (the lunge carries it along its dash).
 */
export function jawVolume(feet: Vec3Tuple, yaw: number, scale = 1): HitVolume {
  const [fx, fz] = fwd(yaw);
  const J = COMBAT.jaw;
  const y = feet[1] + J.height * scale;
  const a: Vec3Tuple = [feet[0] + fx * J.front * scale, y, feet[2] + fz * J.front * scale];
  const reach = (J.front + COMBAT.bite.reach) * scale;
  return { a, b: [feet[0] + fx * reach, y, feet[2] + fz * reach], r: J.r * scale };
}

/** Horizontal distance from point (px, pz) to the segment a-b, and where along it (0..1). */
function segDist2D(px: number, pz: number, a: Vec3Tuple, b: Vec3Tuple): { d: number; u: number } {
  const dx = b[0] - a[0];
  const dz = b[2] - a[2];
  const l2 = dx * dx + dz * dz;
  const u = l2 > 1e-12 ? Math.min(1, Math.max(0, ((px - a[0]) * dx + (pz - a[2]) * dz) / l2)) : 0;
  return { d: Math.hypot(px - (a[0] + dx * u), pz - (a[2] + dz * u)), u };
}

/** The volume touches the body (a vertical cylinder from its feet up `height`). */
export function hitsBody(v: HitVolume, body: FightBody): boolean {
  const { d } = segDist2D(body.pos[0], body.pos[2], v.a, v.b);
  if (d > v.r + body.radius) return false;
  const lo = Math.min(v.a[1], v.b[1]) - v.r;
  const hi = Math.max(v.a[1], v.b[1]) + v.r;
  return hi >= body.pos[1] && lo <= body.pos[1] + body.height;
}

/** The body the volume touches nearest its start (the jaws close on the first thing in front), or null. */
export function firstHit<T extends FightBody>(v: HitVolume, bodies: readonly T[]): T | null {
  let best: T | null = null;
  let bu = Infinity;
  for (const b of bodies) {
    if (!hitsBody(v, b)) continue;
    const k = Math.hypot(b.pos[0] - v.a[0], b.pos[2] - v.a[2]) - b.radius;
    if (k < bu) {
      bu = k;
      best = b;
    }
  }
  return best;
}

/**
 * Combat is vs rats only: true when a human or a cat (`others`, feet points) is within `peaceRange` and nearer than every
 * rat target. Attack then does nothing (no bite at a cook's ankle, no lunge at a cat).
 */
export function peaceful(feet: Vec3Tuple, rats: readonly FightBody[], others: readonly Vec3Tuple[]): boolean {
  const flat = (p: Vec3Tuple): number => Math.hypot(p[0] - feet[0], p[2] - feet[2]);
  let near = Infinity;
  for (const o of others) near = Math.min(near, flat(o));
  if (near > COMBAT.peaceRange) return false;
  for (const r of rats) if (flat(r.pos) - r.radius < near) return false;
  return true;
}

/**
 * P3-037: attack is live only in a fight: a fight is on (`fightOn`, a rival wound up) or a rat target is within
 * `engageRange` of the feet (to its body). Otherwise a press does nothing (no bite, no noise, no stamina).
 */
export function engaged(feet: Vec3Tuple, rats: readonly FightBody[], fightOn: boolean): boolean {
  if (fightOn) return true;
  for (const r of rats) if (Math.hypot(r.pos[0] - feet[0], r.pos[2] - feet[2]) - r.radius <= COMBAT.engageRange + 1e-9) return true;
  return false;
}

/** The heading to lunge along: toward the nearest rat target within `aimRange` and `aimCone` of the facing, or null. */
export function aimLunge(feet: Vec3Tuple, facing: number, rats: readonly FightBody[]): number | null {
  let best: number | null = null;
  let bd = Infinity;
  for (const r of rats) {
    const dx = r.pos[0] - feet[0];
    const dz = r.pos[2] - feet[2];
    const d = Math.hypot(dx, dz);
    if (d < 1e-6 || d - r.radius > COMBAT.lunge.aimRange) continue;
    const yaw = Math.atan2(dx, dz);
    let off = (yaw - facing) % (Math.PI * 2);
    if (off > Math.PI) off -= Math.PI * 2;
    if (off < -Math.PI) off += Math.PI * 2;
    if (Math.abs(off) > COMBAT.lunge.aimCone || d >= bd) continue;
    bd = d;
    best = yaw;
  }
  return best;
}
