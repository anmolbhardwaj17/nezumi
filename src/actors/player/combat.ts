import type { Vec3Tuple } from '../../core/events';
import type { FightBody } from '../../systems/fight';
import { MOVE } from './moveTuning';
import { TAKEDOWN } from '../../systems/takedown';

/**
 * P3-013 combat verbs for Haru (GAME.md "Chapter 2 systems": Dodge, Bite, Lunge; numbers in `MOVE.combat`). Pure: a small
 * state machine fed the fresh button presses of each fixed step, the dash speed profile, and the hit volumes and tests
 * the player and the vitest dummy share. The player (`PlayerSystem.combatStep`) runs it in the ground mode only.
 *
 * Input rule (GAME.md "Player verbs"): one button at a time. A lunge is `attack` within 0.3 s after a dodge ends (or
 * pressed during the dodge: it lunges the moment the roll ends), or `attack` while galloping.
 */
export const COMBAT = MOVE.combat;

/** P5-011: `takedown` is the sneak takedown's spring and bite at a rat's nape (`systems/takedown.ts`). */
export type CombatAct = 'none' | 'dodge' | 'bite' | 'lunge' | 'recover' | 'takedown';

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
  /** P4-067: bites landed in a row (the combo), and seconds since the last bite of the chain ended. */
  chain: number;
  chainT: number;
  /** P4-067: `attack` pressed in a bite (from its hit window on): it bites again (or finishes) as the bite ends. */
  buffered: boolean;
  /** P4-067: `attack` held down since this bite's press (held through its end, it lunges). */
  held: boolean;
  /** P4-067: the last dodge was perfect (a strike due within `perfect.lead` s): the counter window is open after it. */
  perfect: boolean;
  /** P4-067: what started the lunge under way (`dodge`, `gallop`, `counter`, `finisher`, `hold`), or null. */
  lungeKind: LungeKind | null;
  /** P4-067: the bite's lock: the heading to the locked rat (rad) and the step in toward it (m), or null / 0. */
  aim: number | null;
  step: number;
  /** P4-067: a dodge pressed while one cannot start yet (in a bite's snap, a dash) is kept this many seconds more. */
  dodgeBuf: number;
  /** P5-011: the takedown under way: its rat, the bite spot Haru springs to (feet) and his heading there; else null. */
  td: TakedownAim | null;
}

/** P5-011: a takedown's rat, the spot Haru's feet spring to and his heading for the bite (`biteSpot`). */
export interface TakedownAim {
  id: string;
  spot: Vec3Tuple;
  yaw: number;
}

export type LungeKind = 'dodge' | 'gallop' | 'counter' | 'finisher' | 'hold';

export const newCombat = (): CombatState => ({ act: 'none', t: 0, dir: [0, 1], side: 1, sinceDodge: Infinity, queued: false, hit: null, recover: 0, missed: false, chain: 0, chainT: Infinity, buffered: false, held: false, perfect: false, lungeKind: null, aim: null, step: 0, dodgeBuf: 0, td: null });

export interface CombatInput {
  /** Fresh presses this step (a held button presses once). */
  dodge: boolean;
  attack: boolean;
  /** P4-067: `attack` is down now (held from a press, or pressed again). */
  attackHeld?: boolean;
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
  /**
   * P7-207: with no stick a dodge rolls straight back unless this says the roll there drops off the floor (a ladder gap, a
   * roof edge): then it takes the first safe of right, left and forward (back when none is).
   */
  dodgeSafe?: (dir: [number, number]) => boolean;
  /** The body's heading (rad, yaw 0 faces +z). */
  facing: number;
  /** A heading to lunge along (toward a rat target, `aimLunge`), or null for the facing. */
  aim: number | null;
  /**
   * P4-067: the soft lock: the heading to the locked rat and the step in a bite takes toward it (m), or null. A finisher and
   * a counter lunge along it when `aim` has none.
   */
  lock?: { yaw: number; step: number } | null;
  /** P4-067: seconds until a rival's strike is due on Haru (its telegraph's end), or null: a dodge within `perfect.lead` is perfect. */
  threat?: number | null;
  /**
   * P5-011: a takedown is open now (sneaking, behind an unaware or suspicious rat within `TAKEDOWN.range`, `pickTakedown`):
   * `attack` springs at its nape instead of a bite. Null: attack is the plain bite.
   */
  takedown?: TakedownAim | null;
}

export interface CombatStep {
  /** An act that started on this step. */
  start: 'dodge' | 'bite' | 'lunge' | 'takedown' | null;
  /** An act that ended on this step (a lunge's dash ending in its recovery counts as `lunge`). */
  ended: CombatAct | null;
  /** The lunge's dash ended without a hit on this step (the 0.5 s recovery starts). */
  miss: boolean;
  /** P4-067: the dodge that started this step is perfect. */
  perfect: boolean;
  /** P4-067: the stamina (share of the bar) the act that started costs. */
  cost: number;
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
    case 'takedown':
      return TAKEDOWN.time;
    default:
      return 0;
  }
}

/** The roll side for a dodge along `dir` with the body facing `facing`: the side the stick leans to (right when straight). */
export function rollSide(dir: [number, number], facing: number): 1 | -1 {
  const r = right(facing);
  return dir[0] * r[0] + dir[1] * r[1] < -0.3 ? -1 : 1;
}

/**
 * The dodge direction: along the stick, straight back from the facing with no stick. P7-207: with no stick and a `safe` test,
 * the first of back, right, left and forward that it calls safe (back when none is): a stickless dodge never rolls off an edge.
 */
export function dodgeDir(stick: [number, number] | null, facing: number, safe?: (dir: [number, number]) => boolean): [number, number] {
  if (stick) {
    const l = Math.hypot(stick[0], stick[1]);
    if (l > 1e-6) return [stick[0] / l, stick[1] / l];
  }
  const f = fwd(facing);
  const back: [number, number] = [-f[0], -f[1]];
  if (!safe || safe(back)) return back;
  const r = right(facing);
  const options: Array<[number, number]> = [r, [-r[0], -r[1]], f];
  return options.find((d) => safe(d)) ?? back;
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

/** The act moves the body on its own this step (the stick does not steer it): the dodge, the lunge's dash, the takedown. */
export const dashing = (s: CombatState): boolean => s.act === 'dodge' || s.act === 'lunge' || s.act === 'takedown';

/** P5-011: the takedown's jaws close on this step (its `hitAt`, once). */
export const takedownBiteDue = (s: CombatState): boolean => s.act === 'takedown' && s.hit === null && s.td !== null && s.t >= TAKEDOWN.hitAt - 1e-9;

/** P5-011: the takedown's spring to the bite spot is under way (its first `TAKEDOWN.step` s). */
export const takedownSpring = (s: CombatState): boolean => s.act === 'takedown' && s.td !== null && s.t < TAKEDOWN.step - 1e-9;

/** P4-067: the bite is stepping in toward its locked rat this step (the lock's step, eased out over `lock.stepTime`). */
export const steppingIn = (s: CombatState): boolean => s.act === 'bite' && s.step > 1e-4 && s.t < COMBAT.lock.stepTime - 1e-9;

/** P4-067: the counter window after a perfect dodge is open (a lunge now is a counter). */
export const counterOpen = (s: CombatState): boolean => s.perfect && s.act === 'none' && s.sinceDodge <= COMBAT.perfect.window + 1e-9;

/**
 * P5-012: the shield's guard may come up now: no act, a bite past its hit window, or a lunge's recovery after a hit (the
 * dodge's rule; never in a dodge, a dash or the opening a missed lunge leaves). Raising it ends the act.
 */
export const guardFree = (s: CombatState): boolean => s.act === 'none' || (s.act === 'bite' && s.t > COMBAT.bite.hitTo) || (s.act === 'recover' && !s.missed);

/** Ends whatever act runs (the rat left the floor, was stunned, knocked out or teleported). */
export function cancelCombat(s: CombatState): void {
  s.act = 'none';
  s.t = 0;
  s.queued = false;
  s.hit = null;
  s.recover = 0;
  s.missed = false;
  s.chain = 0;
  s.chainT = Infinity;
  s.buffered = false;
  s.held = false;
  s.lungeKind = null;
  s.aim = null;
  s.step = 0;
  s.dodgeBuf = 0;
  s.td = null;
}

/**
 * A bite or the lunge landed on `id`: one hit per act; a bite adds to the combo chain; a lunge stops its dash and
 * recovers `lunge.hitRecover` s (a finisher ends the chain).
 */
export function landHit(s: CombatState, id: string): void {
  s.hit = id;
  if (s.act === 'bite') s.chain++;
  if (s.act === 'lunge') {
    s.act = 'recover';
    s.t = 0;
    s.recover = COMBAT.lunge.hitRecover;
    s.missed = false;
    s.chain = 0;
  }
}

/** The lunge (and its kind) an attack now starts, or null for a bite. */
function lungeFor(s: CombatState, i: CombatInput, held: boolean): LungeKind | null {
  const st = i.stamina >= COMBAT.lunge.stamina - 1e-9;
  if (s.perfect && s.sinceDodge <= COMBAT.perfect.window + 1e-9) return 'counter';
  if (s.sinceDodge <= COMBAT.lunge.window + 1e-9 && st) return 'dodge';
  if (i.galloping && st) return 'gallop';
  if (held && st) return 'hold';
  if (s.chain >= COMBAT.combo.chain && s.chainT <= COMBAT.combo.window + 1e-9 && st) return 'finisher';
  return null;
}

function startAttack(s: CombatState, i: CombatInput, out: CombatStep, held = false): void {
  const kind = lungeFor(s, i, held);
  s.t = 0;
  s.hit = null;
  s.queued = false;
  s.buffered = false;
  s.aim = null;
  s.step = 0;
  if (kind) {
    s.act = 'lunge';
    s.lungeKind = kind;
    const locked = kind === 'counter' || kind === 'finisher' || kind === 'hold' ? (i.lock?.yaw ?? null) : null;
    s.dir = fwd(i.aim ?? locked ?? i.facing);
    s.sinceDodge = Infinity;
    s.perfect = false;
    s.chain = 0;
    s.chainT = Infinity;
    out.start = 'lunge';
    out.cost = kind === 'counter' ? 0 : COMBAT.lunge.stamina;
  } else {
    s.act = 'bite';
    s.lungeKind = null;
    s.held = i.attackHeld ?? false;
    if (i.lock) {
      s.aim = i.lock.yaw;
      s.step = Math.max(0, Math.min(COMBAT.lock.stepMax, i.lock.step));
    }
    out.start = 'bite';
  }
}

/**
 * One fixed step: advances the act under way (a dodge that ends opens the lunge window and fires a queued attack; a bite
 * that ends fires a kept press or, held, lunges), then takes this step's presses. A dodge starts from nothing, a bite past
 * its hit window, or a lunge's hit recovery; never from a dodge, a dash or a missed lunge's recovery (the opening a miss
 * leaves). `attack` during a dodge is queued; during a bite (from its hit window on) it is kept for the next bite.
 */
export function stepCombat(s: CombatState, i: CombatInput, dt: number): CombatStep {
  const out: CombatStep = { start: null, ended: null, miss: false, perfect: false, cost: 0 };
  let queued = false;
  let holdLunge = false;
  s.dodgeBuf = Math.max(0, s.dodgeBuf - dt);
  if (s.act === 'none') {
    s.sinceDodge += dt;
    s.chainT += dt;
    if (s.chainT > COMBAT.combo.window + 1e-9) s.chain = 0;
    if (s.perfect && s.sinceDodge > COMBAT.perfect.window + 1e-9) s.perfect = false;
  } else {
    s.t += dt;
    if (s.act === 'bite' && !(i.attackHeld ?? false)) s.held = false;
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
        s.chain = 0;
        out.miss = true;
      } else {
        if (was === 'bite') {
          // A bite that missed breaks the chain; one kept press bites again, a held one lunges.
          if (s.hit === null) s.chain = 0;
          s.chainT = 0;
          queued = s.buffered;
          holdLunge = COMBAT.combo.hold && s.held && (i.attackHeld ?? false);
          s.buffered = false;
          s.held = false;
        }
        s.act = 'none';
        s.t = 0;
        s.missed = false;
        s.aim = null;
        s.step = 0;
        s.td = null;
      }
    }
  }
  if (!i.can) {
    // Off the floor or stunned: nothing new starts and a queued attack is dropped.
    s.queued = false;
    s.buffered = false;
    return out;
  }
  const dodgeFree = s.act === 'none' || (s.act === 'bite' && s.t > COMBAT.bite.hitTo) || (s.act === 'recover' && !s.missed);
  // P4-067: a dodge pressed a moment too early (in a bite's snap, a dash) is kept for `dodge.buffer` s.
  if (i.dodge && !dodgeFree) s.dodgeBuf = COMBAT.dodge.buffer;
  if ((i.dodge || s.dodgeBuf > 0) && dodgeFree && i.stamina > 1e-6) {
    s.dodgeBuf = 0;
    s.act = 'dodge';
    s.t = 0;
    s.dir = dodgeDir(i.stick, i.facing, i.dodgeSafe);
    s.side = rollSide(s.dir, i.facing);
    s.queued = false;
    s.buffered = false;
    s.held = false;
    s.hit = null;
    s.sinceDodge = Infinity;
    s.chain = 0;
    s.chainT = Infinity;
    s.aim = null;
    s.step = 0;
    s.perfect = i.threat !== undefined && i.threat !== null && i.threat <= COMBAT.perfect.lead + 1e-9;
    out.perfect = s.perfect;
    out.start = 'dodge';
    out.cost = COMBAT.dodge.stamina;
    return out;
  }
  if (s.act === 'dodge') {
    if (i.attack && i.canBite) s.queued = true;
    return out;
  }
  if (s.act === 'takedown') return out;
  // P5-011: attack with a takedown open springs at the rat's nape (no stamina, never a lunge or a combo bite).
  if (i.attack && s.act === 'none' && i.canBite && i.takedown) {
    s.act = 'takedown';
    s.t = 0;
    s.hit = null;
    s.td = { id: i.takedown.id, spot: [...i.takedown.spot], yaw: i.takedown.yaw };
    s.queued = false;
    s.buffered = false;
    s.held = false;
    s.chain = 0;
    s.chainT = Infinity;
    s.aim = null;
    s.step = 0;
    s.lungeKind = null;
    out.start = 'takedown';
    out.cost = 0;
    return out;
  }
  // P4-067: a press in a bite from its hit window on is kept (the combo's next bite).
  if (s.act === 'bite' && i.attack && i.canBite && s.t >= COMBAT.bite.hitFrom - 1e-9) s.buffered = true;
  if ((i.attack || queued || holdLunge) && s.act === 'none' && i.canBite) startAttack(s, i, out, holdLunge);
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

/** P4-067: the rat the soft lock picks: its id, the heading to it (rad), the distance (m, feet to its centre) and a bite's step in. */
export interface LockPick {
  id: string;
  yaw: number;
  dist: number;
  step: number;
}

/**
 * P4-067 soft lock-on: the nearest rat target within `lock.range` m (to its body) and `lock.cone` rad of the facing, or null.
 * `prefer` (the rat locked last) wins a near tie (within 0.12 m), so the ring does not flick between two rats side by side.
 * The step is how far a bite steps in toward it: until the feet are `lock.contact` m from its centre, at most `lock.stepMax`.
 */
export function lockTarget(feet: Vec3Tuple, facing: number, rats: readonly FightBody[], prefer: string | null = null): LockPick | null {
  const L = COMBAT.lock;
  let best: LockPick | null = null;
  let bd = Infinity;
  for (const r of rats) {
    const dx = r.pos[0] - feet[0];
    const dz = r.pos[2] - feet[2];
    const d = Math.hypot(dx, dz);
    if (d < 1e-6 || d - r.radius > L.range) continue;
    if (Math.abs(r.pos[1] - feet[1]) > 0.2) continue;
    const yaw = Math.atan2(dx, dz);
    const off = Math.abs(Math.atan2(Math.sin(yaw - facing), Math.cos(yaw - facing)));
    if (off > L.cone) continue;
    // Rats nearer the facing count a little nearer (a rat in front beats one at the side 5 cm closer).
    const score = d + off * 0.08 - (r.id === prefer ? 0.12 : 0);
    if (score >= bd) continue;
    bd = score;
    best = { id: r.id, yaw, dist: d, step: Math.max(0, Math.min(L.stepMax, d - L.contact)) };
  }
  return best;
}
