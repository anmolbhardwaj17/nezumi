import type { AutopilotDebug } from './types';
import { moveAxis } from './nav';

/**
 * P3-014 the fight bot (VERIFY.md autopilot rules): beats the Dobu-kai rivals of the current region with input only. Once
 * per render frame it reads what a player sees (the rivals' read only snapshot `region('rivals')`: where each rat is and
 * its wind-up, Haru's own state) and presses dodge, attack and the move stick through the action layer. The plan is the
 * one Ginko teaches in M17: face the rat, dodge when it rears back or crouches (just before the strike, straight back with
 * no stick), and lunge into it in the 0.3 s after the roll while it recovers. It never touches the game state.
 */

/** The parts of a rival's snapshot the bot reads. */
export interface RivalView {
  id: string;
  pos: [number, number, number];
  alive: boolean;
  phase: string;
  attack: string | null;
  strikeIn: number | null;
  dist: number | null;
}

export interface FightView {
  pos: [number, number, number];
  yaw: number;
  stamina: number;
  act: string;
  sinceDodge: number | null;
  cameraYaw: number;
  rivals: readonly RivalView[];
  /**
   * P3-035: the open floor of a cramped fight (x, z corners; M20's staff room): a dodge that would roll into a wall or a corner
   * goes sideways instead, toward the open floor. Left out: an open arena, dodges straight back.
   */
  arena?: { min: [number, number]; max: [number, number] };
}

export interface FightPress {
  move: [number, number];
  dodge: boolean;
  attack: boolean;
  /** The rat the press is about (a dodged windup is not dodged twice). */
  about: string | null;
  why: string;
}

/** Press dodge this long (s) before a strike starts: the roll's 0.25 s of no damage covers the snap. */
export const DODGE_LEAD = { bite: 0.12, lunge: 0.14 } as const;
/** A strike can reach Haru from this far (m, feet to feet; the snap's dash plus the jaws, with a margin): farther, no dodge. */
export const STRIKE_REACH = { bite: 0.7, lunge: 1.15 } as const;

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** One decision (pure): what to press now. `dodged` holds the windups already dodged (rat id plus its windup count). */
export function fightTick(v: FightView, dodged: ReadonlySet<string>, windupKey: (r: RivalView) => string): FightPress {
  const live = v.rivals.filter((r) => r.alive);
  const none: FightPress = { move: [0, 0], dodge: false, attack: false, about: null, why: 'idle' };
  if (live.length === 0) return none;
  const flat = (r: RivalView): number => Math.hypot(r.pos[0] - v.pos[0], r.pos[2] - v.pos[2]);
  const off = (r: RivalView): number => wrap(Math.atan2(r.pos[0] - v.pos[0], r.pos[2] - v.pos[2]) - v.yaw);
  // 1. A rat about to strike: dodge (straight back when facing it, else along the stick away from it).
  const threats = live.filter((r) => r.phase === 'windup' && r.strikeIn !== null && flat(r) < (r.attack === 'lunge' ? STRIKE_REACH.lunge : STRIKE_REACH.bite) && !dodged.has(windupKey(r)));
  threats.sort((a, b) => (a.strikeIn ?? 9) - (b.strikeIn ?? 9));
  const t = threats[0];
  if (t && v.act === 'none' && (t.strikeIn ?? 9) <= (t.attack === 'lunge' ? DODGE_LEAD.lunge : DODGE_LEAD.bite) && v.stamina > 0.01) {
    const facing = Math.abs(off(t)) < 0.6;
    const side = v.arena ? arenaDodge(v, t) : null;
    if (side) return { move: moveAxis(side[0], side[1], v.cameraYaw), dodge: true, attack: false, about: windupKey(t), why: `dodge ${t.attack} of ${t.id} sideways (a wall behind)` };
    const away = facing ? ([0, 0] as [number, number]) : moveAxis(v.pos[0] - t.pos[0], v.pos[2] - t.pos[2], v.cameraYaw);
    return { move: away, dodge: true, attack: false, about: windupKey(t), why: `dodge ${t.attack} of ${t.id}` };
  }
  // The rat to fight: the one winding up, else the nearest.
  const near = [...live].sort((a, b) => flat(a) - flat(b));
  // A rat winding up out of reach is still the one to watch (never walk into its strike).
  const winding = live.filter((r) => r.phase === 'windup' && flat(r) < 1.8).sort((a, b) => (a.strikeIn ?? 9) - (b.strikeIn ?? 9));
  const target = threats[0] ?? winding[0] ?? (near[0] as RivalView);
  const d = flat(target);
  const o = off(target);
  // 2. The roll just ended: lunge into it (in front, in reach, stamina for it).
  if (v.act === 'none' && v.sinceDodge !== null && v.sinceDodge < 0.24) {
    // Not into a strike still under way (a lunge's dash runs on after the roll): wait for it to end, in the window.
    const striking = live.find((r) => r.phase === 'strike' && flat(r) < 1.3);
    if (striking) return { ...none, about: striking.id, why: `wait for ${striking.id}'s strike` };
    const inFront = live.filter((r) => Math.abs(off(r)) < 0.55 && flat(r) < 1.0);
    if (inFront.length > 0 && v.stamina >= 0.31) return { move: [0, 0], dodge: false, attack: true, about: inFront[0]?.id ?? null, why: 'lunge after the roll' };
    if (v.sinceDodge < 1 / 60 + 1e-6) return { ...none, why: inFront.length === 0 ? `no lunge: nothing in front (${live.map((r) => `${r.id} ${flat(r).toFixed(2)} m ${off(r).toFixed(2)} rad`).join(', ')})` : `no lunge: stamina ${v.stamina.toFixed(2)}` };
  }
  // 3. A rat open (recovering or staggered) right in front: bite.
  if (v.act === 'none' && d < 0.22 && Math.abs(o) < 0.45 && (target.phase === 'recover' || target.phase === 'stagger' || target.phase === 'circle')) {
    return { move: [0, 0], dodge: false, attack: true, about: target.id, why: 'bite' };
  }
  // 4. Otherwise face it: a small push toward it while it is off to the side; close in when it stands far off.
  if (v.act !== 'none') return { ...none, why: `busy ${v.act}` };
  const busyFoe = winding.length > 0;
  if (Math.abs(o) > 0.3 || (d > 0.9 && !busyFoe)) {
    const k = d > 0.9 ? 0.7 : 0.35;
    const a = moveAxis(target.pos[0] - v.pos[0], target.pos[2] - v.pos[2], v.cameraYaw);
    return { move: [a[0] * k, a[1] * k], dodge: false, attack: false, about: target.id, why: d > 0.9 ? 'close in' : 'face' };
  }
  return { ...none, about: target.id, why: 'wait' };
}

/** How far (m) a dodge rolls, for the arena check (the roll plus the body). */
const DODGE_ROOM = 0.75;

/**
 * P3-035: a dodge that keeps to the arena: null when rolling straight away from the striker stays inside it (the usual
 * dodge), else the open direction (x, z) nearest to straight away: square to the strike first, then 45 degrees off it.
 */
export function arenaDodge(v: FightView, t: RivalView): [number, number] | null {
  const a = v.arena;
  if (!a) return null;
  const inside = (dx: number, dz: number): boolean => {
    const x = v.pos[0] + dx * DODGE_ROOM;
    const z = v.pos[2] + dz * DODGE_ROOM;
    return x >= a.min[0] && x <= a.max[0] && z >= a.min[1] && z <= a.max[1];
  };
  const away = Math.atan2(v.pos[0] - t.pos[0], v.pos[2] - t.pos[2]);
  if (inside(Math.sin(away), Math.cos(away))) return null;
  // Toward the open floor's middle breaks the tie between the two sides.
  const cx = (a.min[0] + a.max[0]) / 2 - v.pos[0];
  const cz = (a.min[1] + a.max[1]) / 2 - v.pos[2];
  let best: [number, number] | null = null;
  let bd = -Infinity;
  for (const da of [Math.PI / 2, -Math.PI / 2, Math.PI / 4, -Math.PI / 4, (3 * Math.PI) / 4, (-3 * Math.PI) / 4]) {
    const dx = Math.sin(away + da);
    const dz = Math.cos(away + da);
    if (!inside(dx, dz)) continue;
    const score = Math.cos(da) * 2 + dx * cx + dz * cz;
    if (score > bd) {
      bd = score;
      best = [dx, dz];
    }
  }
  return best;
}

export interface FightBotOptions {
  /** Sim seconds before it gives up (default 60). */
  timeout?: number;
  /** P3-035: ends the fight early, as won (M20: the thief grabbed the capsule and the grunts ran). */
  stop?: () => boolean;
  /** P3-035: the open floor of a cramped fight (`FightView.arena`). */
  arena?: { min: [number, number]; max: [number, number] };
}

export interface FightBotResult {
  ok: boolean;
  reason?: string;
  /** Sim seconds from the start to the last rival beaten (or the end). */
  sim: number;
  pips: number | null;
  max: number | null;
  beaten: number;
  dodges: number;
  lunges: number;
  bites: number;
  log: string[];
}

interface RivalSnap {
  rats: Array<RivalView & { mode: string }>;
}

/** Runs the bot until every rival is beaten (ok), Haru is knocked out or the time runs out. */
export async function fightBot(d: AutopilotDebug, opts: FightBotOptions, frames: (n: number) => Promise<unknown>, clock: () => number): Promise<FightBotResult> {
  const t0 = clock();
  const limit = opts.timeout ?? 60;
  const dodged = new Set<string>();
  const windups = new Map<string, number>();
  const lastPhase = new Map<string, string>();
  const out: FightBotResult = { ok: false, sim: 0, pips: null, max: null, beaten: 0, dodges: 0, lunges: 0, bites: 0, log: [] };
  const note = (s: string): void => {
    out.log.push(`${(clock() - t0).toFixed(2)} ${s}`);
    if (out.log.length > 120) out.log.shift();
  };
  const key = (r: RivalView): string => `${r.id}#${windups.get(r.id) ?? 0}`;
  let last = '';
  try {
    for (;;) {
      const st = d.state();
      const p = st.player;
      const snap = d.region('rivals') as RivalSnap | null;
      const rats = snap?.rats ?? [];
      if (p?.health) {
        if (out.pips !== null && p.health.pips < out.pips) {
          const close = rats.filter((r) => r.alive).map((r) => `${r.id} ${r.phase} ${Math.hypot(r.pos[0] - p.pos[0], r.pos[2] - p.pos[2]).toFixed(2)} m`);
          note(`hit (pips ${p.health.pips}; act ${p.combat?.act ?? '?'}; ${close.join(', ')})`);
        }
        out.pips = p.health.pips;
        out.max = p.health.max;
      }
      out.beaten = rats.filter((r) => !r.alive).length;
      out.sim = clock() - t0;
      if (rats.length > 0 && rats.every((r) => !r.alive)) {
        out.ok = true;
        note('every rival beaten');
        break;
      }
      if (opts.stop?.()) {
        out.ok = true;
        note('stopped');
        break;
      }
      if (p?.knockedOut) {
        out.reason = 'Haru was knocked out';
        break;
      }
      if (out.sim > limit) {
        out.reason = `still fighting after ${limit} s of sim`;
        break;
      }
      for (const r of rats) {
        const was = lastPhase.get(r.id);
        if (r.phase === 'windup' && was !== 'windup') windups.set(r.id, (windups.get(r.id) ?? 0) + 1);
        lastPhase.set(r.id, r.phase);
      }
      const yaw = d.region('cameraYaw');
      const c = p?.combat;
      if (p && c) {
        const press = fightTick({ pos: p.pos, yaw: p.yaw ?? 0, stamina: p.stamina ?? 1, act: c.act, sinceDodge: c.sinceDodge, cameraYaw: typeof yaw === 'number' ? yaw : 0, rivals: rats, ...(opts.arena ? { arena: opts.arena } : {}) }, dodged, key);
        d.input('move', press.move);
        d.input('dodge', press.dodge);
        d.input('attack', press.attack);
        if (press.dodge && press.about) {
          dodged.add(press.about);
          out.dodges++;
        }
        if (press.attack) {
          if (press.why.startsWith('lunge')) out.lunges++;
          else out.bites++;
        }
        if (press.why !== last && (press.dodge || press.attack || press.why.startsWith('no lunge'))) note(press.why);
        last = press.why;
      }
      await frames(1);
      // A press is one frame: let go before the next decision.
      d.input('dodge', false);
      d.input('attack', false);
    }
  } finally {
    d.input('move', [0, 0]);
    d.input('dodge', false);
    d.input('attack', false);
  }
  return out;
}
