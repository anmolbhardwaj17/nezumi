import type { AutopilotDebug } from './types';
import { moveAxis } from './nav';

/**
 * P5-028 the scripted boss bot (VERIFY.md autopilot rules: input only): plays one phase of Gonzo's fight in the storm drains
 * arena. Once a render frame it reads what a player sees (Gonzo's read only snapshot `region('boss')`: where he is, the move
 * he telegraphs and how far into it, the charge's line, the junk's spot; the grunts' windups `region('rivals')`; Haru's own
 * state) and presses the stick, sprint, dodge, attack, block and interact. It never touches the game state. P5-031's full
 * boss autopilot builds on it.
 *
 *   skilled: steps off the charge's red line in the scrape and rolls if the run still comes at it, runs out of the slam's ring
 *     and the junk's shadow, rolls out of a grunt's strike, bites Gonzo while a wall has him stunned, baits charges from about
 *     2 m with a wall behind it; phase 3: parries his bite (the block raised as the red flash peaks), turns valve B, and once
 *     the water is a wade parries him again in the current's lane for the slam.
 *   novice: never blocks, rolls late (after the hit), bites a stunned Gonzo: it should lose, fairly.
 */
export type Vec3 = [number, number, number];

export interface BotArena {
  center: [number, number];
  /** The walkway: inner face radius, outer wall, top, its span (rad round the centre, 0 south, through north). */
  walk: { r0: number; r1: number; top: number; a0: number; a1: number };
  /** The current's lane (x, z box). */
  lane: { min: [number, number]; max: [number, number] };
  ramps: ReadonlyArray<{ id: string; a: number; foot: Vec3; top: Vec3 }>;
  /** Valve B's anchor (on the walkway in front of its wheel). */
  valveB: Vec3;
  /** The junk piles on the low ring (a bait spot keeps off them: a side step there is blocked). */
  junk?: ReadonlyArray<{ at: Vec3; r: number }>;
}

export interface GonzoSeen {
  pos: Vec3;
  yaw: number;
  act: string;
  phase: string;
  t: number;
  move: string | null;
  alive: boolean;
  parried: boolean;
  charge: { yaw: number; len: number; ran: number } | null;
  junk: { t: number; to: Vec3 } | null;
}

export interface GruntSeen {
  id: string;
  pos: Vec3;
  alive: boolean;
  phase: string;
  attack: string | null;
  strikeIn: number | null;
}

export interface BotView {
  t: number;
  pos: Vec3;
  yaw: number;
  mode: string;
  act: string;
  stamina: number;
  focus: string | null;
  cameraYaw: number;
  g: GonzoSeen;
  phase: number;
  level: number;
  valveB: boolean;
  grunts: readonly GruntSeen[];
}

export interface BotPress {
  move: [number, number];
  sprint: boolean;
  dodge: boolean;
  attack: boolean;
  block: boolean;
  interact: boolean;
  why: string;
}

export interface BotMem {
  dodged: Set<string>;
  lastAttack: number;
  charges: number;
  /** The move instance seen last (Gonzo's), for one dodge per move. */
  moveKey: string;
  lastMoveT: number;
}

export const newBotMem = (): BotMem => ({ dodged: new Set(), lastAttack: -9, charges: 0, moveKey: '', lastMoveT: 0 });

export type BotProfile = 'skilled' | 'novice';

/** Gonzo's numbers as a player learns them (the tells; `GONZO` in actors/boss/tuning.ts). */
const G = { nose: 0.24, chargeTell: 0.9, biteHit: 1.12, slamRing: 1.2, junk: 0.4, stun: 3.0 } as const;
/** When the skilled bot raises the shield into his bite (s into its tell: the hit is at 1.12, the perfect window 0.2 s). */
const BLOCK_AT = 0.98;
/** The slam's paw lands 1.2 s into it: a bot still in the ring rolls at this time (the roll's 0.25 s covers the ring's pass). */
const SLAM_ROLL = 1.14;
/** A wade: the bot comes down off the walkway for the slam once the water is this low (m). */
const WADE = 0.09;

const flat = (a: readonly number[], b: readonly number[]): number => Math.hypot((a[0] ?? 0) - (b[0] ?? 0), (a[2] ?? 0) - (b[2] ?? 0));
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

const NONE: BotPress = { move: [0, 0], sprint: false, dodge: false, attack: false, block: false, interact: false, why: 'idle' };

/** One decision (pure): what to press now. */
export function gonzoBotTick(v: BotView, mem: BotMem, A: BotArena, profile: BotProfile): BotPress {
  const me = v.pos;
  const g = v.g;
  const C = A.center;
  const polar = (p: readonly number[]): { a: number; r: number } => {
    const a = Math.atan2((p[0] ?? 0) - C[0], (p[2] ?? 0) - C[1]);
    return { a: (a + Math.PI * 2) % (Math.PI * 2), r: Math.hypot((p[0] ?? 0) - C[0], (p[2] ?? 0) - C[1]) };
  };
  const stick = (dx: number, dz: number, k = 1): [number, number] => {
    const s = moveAxis(dx, dz, v.cameraYaw);
    return [s[0] * k, s[1] * k];
  };
  const go = (to: readonly number[], why: string, o: { sprint?: boolean; k?: number } = {}): BotPress => ({ ...NONE, move: stick((to[0] ?? 0) - me[0], (to[2] ?? 0) - me[2], o.k ?? 1), sprint: o.sprint ?? false, why });
  const onWalk = me[1] > A.walk.top - 0.12;
  const room = (p: readonly number[]): boolean => {
    const q = polar(p);
    if (onWalk) return q.r > A.walk.r0 + 0.12 && q.r < A.walk.r1 - 0.12;
    return q.r < A.walk.r0 - 0.35;
  };
  const dG = flat(me, g.pos);
  const key = `${g.move ?? g.act}@${Math.round((v.t - g.t) * 10)}`;
  const novice = profile === 'novice';
  // A side step square to a line (unit fx, fz) on the side with room, preferring the one Haru already stands on.
  const sideStep = (fx: number, fz: number, off: number, len = 0.6): [number, number] => {
    const s0 = off >= 0 ? 1 : -1;
    for (const s of [s0, -s0]) {
      const dx = fz * s;
      const dz = -fx * s;
      if (room([me[0] + dx * len, me[1], me[2] + dz * len])) return [dx, dz];
    }
    return [fz * s0, -fx * s0];
  };

  // ---- 1. Threats.
  // The charge: off the red line in the scrape; a roll if the run still comes at Haru.
  if (g.act === 'charge' && g.charge) {
    const fx = Math.sin(g.charge.yaw);
    const fz = Math.cos(g.charge.yaw);
    const rx = me[0] - g.pos[0];
    const rz = me[2] - g.pos[2];
    const along = rx * fx + rz * fz;
    const off = rx * fz - rz * fx;
    if (g.phase === 'tell') {
      if (!novice && along > -0.3 && Math.abs(off) < 0.65) {
        const [dx, dz] = sideStep(fx, fz, off);
        // A walk, not a sprint: the stamina is kept for the roll.
        return { ...NONE, move: stick(dx, dz), why: 'off the charge line' };
      }
      return { ...NONE, why: 'watch the charge' };
    }
    if (g.phase === 'strike' && along > 0 && Math.abs(off) < 0.4 && !mem.dodged.has(key) && v.act === 'none' && v.stamina > 0.01) {
      const lead = novice ? 0.12 : 0.95;
      if (along < lead) {
        mem.dodged.add(key);
        const [dx, dz] = sideStep(fx, fz, off);
        return { ...NONE, move: stick(dx, dz), dodge: true, why: novice ? 'late roll from the charge' : 'roll from the charge' };
      }
    }
    if (g.phase === 'strike' && !novice && Math.abs(off) < 0.65 && along > 0) {
      const [dx, dz] = sideStep(fx, fz, off);
      return { ...NONE, move: stick(dx, dz), why: 'clear of the run' };
    }
  }
  // The slam: out of its 1.2 m ring; still inside it as the paw comes down (a wall or a ramp in the way), a roll through it.
  if (g.act === 'slam' && g.phase !== 'recover' && !novice && dG < G.slamRing + 0.45) {
    const k = `slam@${Math.round((v.t - g.t) * 10)}`;
    if (g.t >= SLAM_ROLL && dG < G.slamRing + 0.2 && !mem.dodged.has(k) && v.act === 'none' && v.stamina > 0.01) {
      mem.dodged.add(k);
      return { ...NONE, move: stick(me[0] - g.pos[0], me[2] - g.pos[2]), dodge: true, why: 'roll through the slam ring' };
    }
    let dx = me[0] - g.pos[0];
    let dz = me[2] - g.pos[2];
    // Along the wall when the wall is behind (running into it gains nothing).
    const q = { a: Math.atan2(me[0] - C[0], me[2] - C[1]), r: Math.hypot(me[0] - C[0], me[2] - C[1]) };
    if (q.r > A.walk.r0 - 0.6) {
      const tx = Math.cos(q.a);
      const tz = -Math.sin(q.a);
      const s = tx * dx + tz * dz >= 0 ? 1 : -1;
      dx = tx * s - Math.sin(q.a) * 0.3;
      dz = tz * s - Math.cos(q.a) * 0.3;
    }
    return { ...NONE, move: stick(dx, dz), sprint: true, why: 'out of the slam ring' };
  }
  // The junk: out of its shadow (in the air), or off the spot it was aimed at (the scoop).
  if (!novice && g.junk && flat(me, g.junk.to) < G.junk / 2 + 0.35) {
    return { ...NONE, move: stick(me[0] - g.junk.to[0], me[2] - g.junk.to[2]), sprint: true, why: 'out of the junk shadow' };
  }
  if (!novice && g.act === 'throw' && g.phase === 'tell') {
    const fx = (me[0] - g.pos[0]) / Math.max(1e-3, dG);
    const fz = (me[2] - g.pos[2]) / Math.max(1e-3, dG);
    const [dx, dz] = sideStep(fx, fz, 1, 0.8);
    return { ...NONE, move: stick(dx, dz), sprint: true, why: 'off the junk spot' };
  }
  // His bite (the parry cue): the skilled bot raises the shield into the red flash; the novice never blocks.
  if (g.act === 'bite' && g.phase !== 'recover' && dG < 0.95) {
    if (novice) return { ...NONE, why: 'no block' };
    // Square to him first (the shield's arc is 120 degrees in front): a light push turns a still rat on the spot.
    const off = wrap(Math.atan2(g.pos[0] - me[0], g.pos[2] - me[2]) - v.yaw);
    if (g.phase === 'tell' && g.t < BLOCK_AT) return Math.abs(off) > 0.3 ? { ...NONE, move: stick(g.pos[0] - me[0], g.pos[2] - me[2], 0.18), why: 'turn to his bite' } : { ...NONE, why: 'face his bite' };
    return { ...NONE, block: true, why: 'block his bite' };
  }
  // A grunt about to strike: a roll (the skilled bot just before it; the novice after it).
  for (const r of v.grunts) {
    if (!r.alive || r.phase !== 'windup' || r.strikeIn === null) continue;
    const reach = r.attack === 'lunge' ? 1.15 : 0.7;
    const k = `${r.id}@${Math.round((v.t + r.strikeIn) * 10)}`;
    if (flat(me, r.pos) > reach || mem.dodged.has(k) || v.act !== 'none') continue;
    const lead = novice ? -0.05 : r.attack === 'lunge' ? 0.14 : 0.12;
    if (r.strikeIn <= lead) {
      mem.dodged.add(k);
      // Away from it, square to Gonzo when he is close behind.
      return { ...NONE, move: stick(me[0] - r.pos[0], me[2] - r.pos[2]), dodge: true, why: `roll from ${r.id}` };
    }
  }

  // ---- 2. Gonzo stunned by a wall: bite him.
  if (g.act === 'stun' && g.t < G.stun - 0.55 && v.phase < 3) {
    const bx = g.pos[0] + Math.sin(g.yaw) * 0.07;
    const bz = g.pos[2] + Math.cos(g.yaw) * 0.07;
    // At his flank on the room's side (his front is at the wall he hit): the way back out is open.
    // The flank with room to stand (off the walls and the ramps), the nearer one to Haru when both have.
    const sx = Math.cos(g.yaw);
    const sz = -Math.sin(g.yaw);
    const flanks: Vec3[] = [
      [bx + sx * 0.27, 0, bz + sz * 0.27],
      [bx - sx * 0.27, 0, bz - sz * 0.27],
    ];
    const roomy = flanks.filter((p) => Math.hypot(p[0] - C[0], p[2] - C[1]) < A.walk.r0 - 0.15 && !A.ramps.some((rp) => flat(p, rp.foot) < 0.25));
    const pool = roomy.length > 0 ? roomy : flanks;
    const spot = pool.reduce((b, p) => (flat(me, p) < flat(me, b) ? p : b), pool[0] as Vec3);
    const d = Math.hypot(bx - me[0], bz - me[2]);
    if (flat(me, spot) > 0.12 && d > 0.3) return go(spot, 'to the stunned Gonzo', { sprint: true, k: flat(me, spot) < 0.4 ? 0.5 : 1 });
    const off = wrap(Math.atan2(bx - me[0], bz - me[2]) - v.yaw);
    if (Math.abs(off) > 0.5) return go([bx, 0, bz], 'face him', { k: 0.35 });
    if (v.act === 'none' && v.t - mem.lastAttack >= 0.3) {
      mem.lastAttack = v.t;
      return { ...NONE, attack: true, why: 'bite the stunned Gonzo' };
    }
    return { ...NONE, why: 'bite again' };
  }
  if (g.act === 'stun' && v.phase < 3) return { ...NONE, move: stick(me[0] - g.pos[0], me[2] - g.pos[2]), sprint: true, why: 'back off: he stirs' };

  // ---- 3. Positioning.
  if (v.phase < 3) return bait(v, A, polar, stick, dG);
  return phase3(v, A, polar, stick, go, dG, onWalk);
}

/** Phases 1 and 2: about 2 m from Gonzo with a wall about 2 m behind (his charge meets it), away from the ramps. */
function bait(v: BotView, A: BotArena, polar: (p: readonly number[]) => { a: number; r: number }, stick: (dx: number, dz: number, k?: number) => [number, number], dG: number): BotPress {
  const me = v.pos;
  const g = v.g;
  const q = polar(me);
  const C = A.center;
  if (dG < 1.55 && g.act !== 'fall') {
    // Away from him, bending round toward the bait ring.
    let dx = me[0] - g.pos[0];
    let dz = me[2] - g.pos[2];
    const n = Math.hypot(dx, dz) || 1;
    dx /= n;
    dz /= n;
    if (q.r > A.walk.r0 - 1.2) {
      // The wall is close: along it instead.
      const tx = Math.cos(q.a);
      const tz = -Math.sin(q.a);
      const s = tx * dx + tz * dz >= 0 ? 1 : -1;
      dx = tx * s * 0.8 - Math.sin(q.a) * 0.2;
      dz = tz * s * 0.8 - Math.cos(q.a) * 0.2;
    }
    return { ...NONE, move: stick(dx, dz), sprint: true, why: 'back off to bait' };
  }
  // The bait spot: on a ring 3.9 m out (the wall 1.7 m behind: his charge meets it), off the ramps and the junk piles, 1.6 m
  // or more from him; the nearest such spot round the ring from where Haru stands.
  const want = 3.9;
  let best: [number, number] | null = null;
  let bestD = Infinity;
  for (let k = 0; k <= 24; k++) {
    for (const sgn of k === 0 ? [1] : [1, -1]) {
      const a = q.a + sgn * k * 0.13;
      const x = C[0] + Math.sin(a) * want;
      const z = C[1] + Math.cos(a) * want;
      if (A.ramps.some((rp) => Math.abs(wrap(a - rp.a)) < 0.36)) continue;
      if ((A.junk ?? []).some((j) => Math.hypot(j.at[0] - x, j.at[2] - z) < j.r + 0.75)) continue;
      if (Math.hypot(g.pos[0] - x, g.pos[2] - z) < 1.6) continue;
      const d = Math.hypot(x - me[0], z - me[2]);
      if (d < bestD) {
        bestD = d;
        best = [x, z];
      }
    }
    if (best && k > 3) break;
  }
  if (!best) return { ...NONE, why: 'bait' };
  const far = bestD;
  if (far > 0.35) return { ...NONE, move: stick(best[0] - me[0], best[1] - me[2], far > 1 ? 1 : 0.6), why: 'to the bait spot' };
  return { ...NONE, why: 'bait' };
}

/** Phase 3: valve B, then the parry in the current's lane once the water is a wade. */
function phase3(
  v: BotView,
  A: BotArena,
  polar: (p: readonly number[]) => { a: number; r: number },
  stick: (dx: number, dz: number, k?: number) => [number, number],
  go: (to: readonly number[], why: string, o?: { sprint?: boolean; k?: number }) => BotPress,
  dG: number,
  onWalk: boolean,
): BotPress {
  const me = v.pos;
  const g = v.g;
  const C = A.center;
  const walkR = (A.walk.r0 + A.walk.r1) / 2 - 0.05;
  const arcTo = (target: Vec3, why: string, o: { sprint?: boolean; pass?: boolean } = {}): BotPress => {
    const qa = polar(me).a;
    const qt = polar(target).a;
    const dA = qt - qa;
    if (Math.abs(dA) * walkR < 0.5) return go(target, why, { sprint: o.sprint ?? true, k: flat(me, target) < 0.3 ? 0.5 : 1 });
    const step = Math.sign(dA) * Math.min(Math.abs(dA), 0.28);
    let r = walkR;
    // Passing Gonzo on the walkway: on the far side of the walkway's middle from him.
    if (o.pass && dG < 1.0) r = polar(g.pos).r > walkR ? A.walk.r0 + 0.18 : A.walk.r1 - 0.2;
    const a = qa + step;
    return go([C[0] + Math.sin(a) * r, A.walk.top, C[1] + Math.cos(a) * r], why, { sprint: o.sprint ?? true });
  };
  const ramp = A.ramps.reduce((best, rp) => (Math.abs(wrap(rp.a - polar(A.valveB).a)) < Math.abs(wrap(best.a - polar(A.valveB).a)) ? rp : best), A.ramps[0] as BotArena['ramps'][number]);
  const staggered = g.act === 'stagger';
  // Off the walkway (in the water, on the low ring) before valve B: back up the nearest ramp.
  if (!v.valveB) {
    if (!onWalk) {
      const near = A.ramps.reduce((b, rp) => (flat(me, rp.foot) < flat(me, b.foot) ? rp : b), A.ramps[0] as BotArena['ramps'][number]);
      const foot = flat(me, near.foot) > 0.4 && polar(me).r < polar(near.foot).r + 0.2;
      return go(foot ? near.foot : near.top, 'back up a ramp', { sprint: true });
    }
    const at = flat(me, A.valveB);
    if (at < 0.1 || (at < 0.2 && v.focus === 'valve_b')) {
      if (v.focus === 'valve_b') return { ...NONE, interact: true, why: 'turn valve B' };
      // Face the wheel: a light push toward the wall.
      const a = polar(A.valveB).a;
      return { ...NONE, move: stick(Math.sin(a), Math.cos(a), 0.35), why: 'face the wheel' };
    }
    // Gonzo on the way and not reeling: wait for his bite (the parry) a step off him.
    const qa = polar(me).a;
    const qb = polar(A.valveB).a;
    const qg = polar(g.pos).a;
    const between = (qg - qa) * (qb - qa) > 0 && Math.abs(qg - qa) < Math.abs(qb - qa) + 0.05 && g.pos[1] > A.walk.top - 0.15;
    if (between && !staggered && g.act !== 'stun' && dG < 2.4) {
      if (dG < 0.75) return { ...NONE, move: stick(me[0] - g.pos[0], me[2] - g.pos[2], 0.25), why: 'a step back: wait for his bite' };
      return { ...NONE, why: 'wait for his bite' };
    }
    return arcTo(A.valveB, 'to valve B', { pass: true });
  }
  // Valve B open. While the flood is up, keep off him on the walkway.
  if (v.level > WADE) {
    if (!onWalk) return go(ramp.top, 'up out of the flood', { sprint: true });
    if (dG < 1.5 && !staggered) {
      const qa = polar(me).a;
      const qg = polar(g.pos).a;
      const away = qa + Math.sign(qa - qg || 1) * 0.3;
      const a = Math.max(A.walk.a0 + 0.08, Math.min(A.walk.a1 - 0.08, away));
      if (Math.abs(a - qa) > 0.05) return go([C[0] + Math.sin(a) * walkR, A.walk.top, C[1] + Math.cos(a) * walkR], 'keep off him', { sprint: true });
    }
    return { ...NONE, why: 'wait for the water to go down' };
  }
  // A wade: down the ramp nearest valve B into the current's lane, and parry him there.
  const lz = (A.lane.min[1] + A.lane.max[1]) / 2;
  const spot: Vec3 = [C[0] - 1.2, 0, lz + 0.05];
  if (onWalk) {
    if (flat(me, ramp.top) > 0.35 && polar(me).r > A.walk.r0 + 0.05) return arcTo(ramp.top, 'to the ramp');
    return go(ramp.foot, 'down the ramp', { sprint: true });
  }
  if (staggered) return { ...NONE, why: 'he reels: the current' };
  if (flat(me, spot) > 0.25 && dG > 1.2) return go(spot, 'into the lane', { sprint: dG > 2 });
  return { ...NONE, why: 'wait in the lane' };
}

export interface GonzoBotOptions {
  /** The phase it plays: it is done when the brain moves past it (phase 3: when the fight is won). */
  phase: 1 | 2 | 3;
  profile?: BotProfile;
  arena: BotArena;
  /** Sim seconds before it gives up (default 150). */
  timeout?: number;
  /** The novice's run: done at the first retry after a knock out (or when it gets through the phase after all). */
  untilRetry?: boolean;
}

export interface GonzoBotResult {
  ok: boolean;
  reason?: string;
  sim: number;
  pipsLost: number;
  knockouts: number;
  retries: number;
  phaseEnd: number;
  outcome: string | null;
  dodges: number;
  bites: number;
  blocks: number;
  log: string[];
}

interface BossSnap {
  gonzo: GonzoSeen & { stunned: boolean };
  brain: { phase: number; mode: string; retries: number; outcome: string | null; grunts: string[] } | null;
  arena: { level: number; valves: Record<string, boolean> } | null;
}

interface RivalSnap {
  rats: Array<GruntSeen & { mode: string }>;
}

/** Runs the bot until its phase is cleared (ok), the time runs out, or (the novice) the first retry. */
export async function gonzoBot(d: AutopilotDebug, opts: GonzoBotOptions, frames: (n: number) => Promise<unknown>, clock: () => number): Promise<GonzoBotResult> {
  const t0 = clock();
  const limit = opts.timeout ?? 150;
  const profile = opts.profile ?? 'skilled';
  const mem = newBotMem();
  const out: GonzoBotResult = { ok: false, sim: 0, pipsLost: 0, knockouts: 0, retries: 0, phaseEnd: opts.phase, outcome: null, dodges: 0, bites: 0, blocks: 0, log: [] };
  const note = (s: string): void => {
    out.log.push(`${(clock() - t0).toFixed(2)} ${s}`);
    if (out.log.length > 160) out.log.shift();
  };
  let pips: number | null = null;
  let wasOut = false;
  let last = '';
  let retries0: number | null = null;
  let blocking = false;
  try {
    for (;;) {
      const st = d.state();
      const p = st.player;
      const boss = d.region('boss') as BossSnap | null;
      const rv = d.region('rivals') as RivalSnap | null;
      out.sim = clock() - t0;
      if (!p || !boss || !boss.brain) {
        out.reason = 'no player or no boss fight';
        break;
      }
      const b = boss.brain;
      retries0 = retries0 ?? b.retries;
      out.retries = b.retries - retries0;
      out.phaseEnd = b.phase;
      out.outcome = b.outcome;
      const hp = (p as { health?: { pips: number } }).health?.pips ?? null;
      if (hp !== null && pips !== null && hp < pips) {
        out.pipsLost += pips - hp;
        note(`hit: pips ${hp} (Gonzo ${boss.gonzo.act} ${boss.gonzo.move ?? ''} ${boss.gonzo.phase})`);
      }
      pips = hp;
      if (p.knockedOut && !wasOut) {
        out.knockouts++;
        note('knocked out');
      }
      wasOut = p.knockedOut === true;
      if (opts.untilRetry && (out.retries > 0 || b.phase > opts.phase || b.outcome === 'won')) {
        out.ok = true;
        note(out.retries > 0 ? `retry at phase ${b.phase}` : `phase ${opts.phase} got through (no knock out)`);
        break;
      }
      if (!opts.untilRetry && (b.phase > opts.phase || b.outcome === 'won')) {
        out.ok = true;
        note(b.outcome === 'won' ? 'the fight is won' : `phase ${opts.phase} cleared`);
        break;
      }
      if (out.sim > limit) {
        out.reason = `phase ${opts.phase} still on after ${limit} s of sim (bars ${boss.gonzo.act})`;
        break;
      }
      const cam = d.region('cameraYaw');
      const combat = (p as { combat?: { act: string } }).combat;
      const ids = new Set(b.grunts);
      const view: BotView = {
        t: clock(),
        pos: p.pos,
        yaw: p.yaw ?? 0,
        mode: p.mode ?? 'ground',
        act: combat?.act ?? 'none',
        stamina: p.stamina ?? 1,
        focus: p.focus ?? null,
        cameraYaw: typeof cam === 'number' ? cam : 0,
        g: boss.gonzo,
        phase: b.phase,
        level: boss.arena?.level ?? 0,
        valveB: boss.arena?.valves['valve_b'] === true,
        grunts: (rv?.rats ?? []).filter((r) => ids.has(r.id) && r.mode !== 'gone' && r.mode !== 'flee'),
      };
      const press = p.knockedOut ? { ...NONE, why: 'out' } : gonzoBotTick(view, mem, opts.arena, profile);
      d.input('move', press.move);
      d.input('sprint', press.sprint);
      d.input('dodge', press.dodge);
      d.input('attack', press.attack);
      d.input('block', press.block);
      d.input('interact', press.interact);
      if (press.dodge) out.dodges++;
      if (press.attack) out.bites++;
      if (press.block && !blocking) out.blocks++;
      blocking = press.block;
      if (press.why !== last) note(press.why);
      last = press.why;
      await frames(1);
      // A press is one frame: let go before the next decision.
      d.input('dodge', false);
      d.input('attack', false);
    }
  } finally {
    for (const k of ['sprint', 'dodge', 'attack', 'block', 'interact']) d.input(k, false);
    d.input('move', [0, 0]);
  }
  return out;
}
