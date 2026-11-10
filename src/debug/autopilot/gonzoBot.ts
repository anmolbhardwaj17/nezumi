import type { AutopilotDebug } from './types';
import { moveAxis } from './nav';
import { FIXED_HZ } from '../../core/loop';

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
 *   helpless (P5-028's novice): never blocks, rolls late (after the hit), bites a stunned Gonzo: it should lose, fairly (the
 *     retry test).
 *
 * P5-031 the full boss autopilot: `toEnd` plays on from the phase it starts in to the end of the fight (the knock outs go to the
 * brain's retry at the phase start); in phase 2 it turns valve A (P5-100: the fairness profiles as soon as the roar called the
 * grunts, its flood sends them off; `exact` once they are down), in phase 3 valve B while the arena floods. The fairness profiles (`BOT_PROFILES`): skilled, average and novice answer a cue (a tell's
 * start, a stun) only after their reaction time (0.2, 0.35, 0.6 s, a seeded spread per cue), time the parry and their rolls
 * with a seeded error, and fumble a share of the cues (no side step, a late roll, a mistimed parry, the junk ignored). `exact`
 * (the default) is P5-028's skilled bot with no reaction time: the camera and phase scenarios keep their paths on it.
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
  /** P5-031: valve A's anchor; left out, the bot never turns valve A (the P5-028 phase scenarios). */
  valveA?: Vec3;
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
  /** His health bar (the boss bar a player sees): ticks left in all, bars left, ticks a bar. */
  health?: { ticks: number; barsLeft: number; perBar: number };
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
  /** P5-031: valve A open; the grunts the roar called (0 before it); the hold under way (a wheel), or null. */
  valveA?: boolean;
  summoned?: number;
  hold?: { id: string; k: number } | null;
  /** Seconds since Haru's last roll ended (the combat state), or null. */
  sinceDodge?: number | null;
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

/** One cue the bot answers (a move of his, a stun, a grunt's windup): when it started and how the bot plays it (seeded). */
export interface Cue {
  start: number;
  /** Seconds into the cue before the bot answers it. */
  react: number;
  /** The timed press's error (s, signed): the parry's raise, a roll's lead. */
  err: number;
  /** A fumble: no side step, a late roll, a mistimed parry, the junk ignored, a slow way out of the slam. */
  fumble: boolean;
  /** A fumbled parry raised early (a plain block) rather than late (the hit). */
  early: boolean;
}

export interface BotMem {
  dodged: Set<string>;
  lastAttack: number;
  charges: number;
  /** The move instance seen last (Gonzo's), for one dodge per move. */
  moveKey: string;
  lastMoveT: number;
  /** P5-031: the run's seed, the cues seen (by name), how many of each, each grunt's phase last tick. */
  seed: number;
  cues: Map<string, Cue>;
  cueN: Map<string, number>;
  gruntPhase: Map<string, string>;
  /** Valve A: the bot set out for it (sim time), or gave it up. */
  valveAFrom: number | null;
  valveAOff: boolean;
  /** The swim leg (P5-031, `swimLeg`): seconds swum so far. */
  swum: number;
  lastT: number | null;
  /** The last decision (a cue not answered yet keeps it going). */
  prev: BotPress | null;
  /** The ramp the bot set out to climb (kept until it is up on the walkway). */
  ramp: string | null;
  /** Backing off from Gonzo: where and when the last headway check started; an open way taken until `escapeUntil`. */
  backFrom: { t: number; at: Vec3 } | null;
  escapeUntil: number;
  /** Under the stamina reserve: no sprint until the bar is back up (see `gonzoBotTick`). */
  tired: boolean;
  /** P6-083: phase 2's last blows wait for half a bar (`decide`): no sprint toward him until the bar is back up. */
  saving: boolean;
  /** Phase 3: since when it has waited for his bite before valve B. */
  waitFrom: number | null;
}

export const newBotMem = (seed = 0): BotMem => ({
  dodged: new Set(),
  lastAttack: -9,
  charges: 0,
  moveKey: '',
  lastMoveT: 0,
  seed,
  cues: new Map(),
  cueN: new Map(),
  gruntPhase: new Map(),
  valveAFrom: null,
  valveAOff: false,
  swum: 0,
  lastT: null,
  prev: null,
  ramp: null,
  backFrom: null,
  escapeUntil: -1,
  tired: false,
  saving: false,
  waitFrom: null,
});

export type BotProfile = 'exact' | 'skilled' | 'average' | 'novice' | 'helpless';

export interface ProfileSpec {
  /** Seconds from a cue's start (his tell, a stun) before the bot answers it, and its seeded spread (a share, +/-). */
  react: number;
  spread: number;
  /** The timed presses' seeded error (s, +/-): the parry's raise, the roll's lead. */
  timing: number;
  /** The share of cues it fumbles. */
  miss: number;
  /** Never blocks; a fumbled slam is ignored, not just late (P5-028's novice). */
  helpless?: boolean;
  /** Keeps turning a valve through a throw when the turn ends before the junk lands. */
  holdThrough?: boolean;
  /** Lunges into a grunt right after rolling from its strike (it is open while it recovers): beaten grunts open valve A. */
  counter?: boolean;
  /** No sprint under this much stamina (0..1), none in the water: the bar is kept for the next roll. */
  reserve?: number;
}

/** P5-031 the fairness profiles (reaction time and mistakes); `exact` and `helpless` are P5-028's skilled and novice bots. */
export const BOT_PROFILES: Readonly<Record<BotProfile, ProfileSpec>> = {
  exact: { react: 0, spread: 0, timing: 0, miss: 0 },
  skilled: { react: 0.2, spread: 0.15, timing: 0.02, miss: 0, holdThrough: true, counter: true, reserve: 0.2 },
  average: { react: 0.35, spread: 0.2, timing: 0.05, miss: 0.12, holdThrough: true, counter: true, reserve: 0.2 },
  novice: { react: 0.6, spread: 0.25, timing: 0.09, miss: 0.25, holdThrough: true, counter: true, reserve: 0.2 },
  helpless: { react: 0, spread: 0, timing: 0, miss: 1, helpless: true },
};

/** A seeded 0..1 from a string (FNV-1a with a final mix): the bot never uses Math.random. */
export function hash01(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 15;
  h = Math.imul(h, 2246822507);
  h ^= h >>> 13;
  h = Math.imul(h, 3266489909);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/**
 * The cue `name` that started at `start` (sim s): the one seen before when it is the same instance (its start within 0.3 s),
 * else a new one with its seeded reaction, timing error and fumble roll.
 */
export function cueFor(mem: Pick<BotMem, 'seed' | 'cues' | 'cueN'>, P: ProfileSpec, name: string, start: number): Cue {
  const c = mem.cues.get(name);
  if (c && Math.abs(c.start - start) < 0.3) return c;
  const n = (mem.cueN.get(name) ?? 0) + 1;
  mem.cueN.set(name, n);
  const u = (k: string): number => hash01(`${mem.seed}:${name}:${n}:${k}`);
  const cue: Cue = {
    start,
    react: P.react * (1 + P.spread * (u('r') * 2 - 1)),
    err: P.timing * (u('e') * 2 - 1),
    fumble: u('m') < P.miss,
    early: u('w') < 0.5,
  };
  mem.cues.set(name, cue);
  return cue;
}

/** Gonzo's numbers as a player learns them (the tells; `GONZO` in actors/boss/tuning.ts). */
const G = { nose: 0.24, chargeTell: 0.9, biteHit: 1.12, slamRing: 1.2, junk: 0.4, junkLand: 1.55, stun: 3.0 } as const;
/** When the skilled bot raises the shield into his bite (s into its tell: the hit is at 1.12, the perfect window 0.2 s). */
const BLOCK_AT = 0.98;
/** The slam's paw lands 1.2 s into it: a bot still in the ring rolls at this time (the roll's 0.25 s covers the ring's pass). */
const SLAM_ROLL = 1.14;
/** A wade: the bot comes down off the walkway for the slam once the water is this low (m). */
const WADE = 0.09;

const flat = (a: readonly number[], b: readonly number[]): number => Math.hypot((a[0] ?? 0) - (b[0] ?? 0), (a[2] ?? 0) - (b[2] ?? 0));
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

const NONE: BotPress = { move: [0, 0], sprint: false, dodge: false, attack: false, block: false, interact: false, why: 'idle' };

/** The moves and reactions of his the bot answers as a cue (its start is a tell the player sees). */
const CUE_ACTS = new Set(['charge', 'slam', 'throw', 'bite', 'stun']);
/** A valve's turn as a player learns it (s of interact held). */
const VALVE_HOLD = 3.0;
/** Valve A: the bot gives up on it after this long (s) since it set out (the phase goes on without it). */
const VALVE_A_GIVE_UP = 40;
/** The swim leg (`swimLeg`): this long (s) swimming in phase 3's flood before it climbs back out. */
const SWIM_LEG = 2.0;

/** What a decision needs (one tick). */
interface Ctx {
  v: BotView;
  mem: BotMem;
  A: BotArena;
  P: ProfileSpec;
  me: Vec3;
  g: GonzoSeen;
  dG: number;
  onWalk: boolean;
  polar: (p: readonly number[]) => { a: number; r: number };
  stick: (dx: number, dz: number, k?: number) => [number, number];
  go: (to: readonly number[], why: string, o?: { sprint?: boolean; k?: number }) => BotPress;
  swimLeg: boolean;
  dt: number;
  /** The fairness profiles (not `exact` or `helpless`): ramp routing that a swimmer can follow. */
  smart: boolean;
  /** P5-101: the smart ramp routing for every profile while phase 3's flood is up (`floodUp`). */
  climb: boolean;
  /** P5-101: the bot plays on into the next phases (`GonzoBotOptions.toEnd`). */
  toEnd: boolean;
  /** P5-103: phase 2 goes to valve A first (`GonzoBotOptions.valveFirst`): no bites on a stunned Gonzo until it is open. */
  valveFirst: boolean;
}

/** P5-101: phase 3's flood is up or on its way up (before valve B, or the water still over a wade). */
const floodUp = (v: BotView): boolean => v.phase === 3 && (!v.valveB || v.level > WADE);

/** One decision (pure but for `mem`): what to press now. */
export function gonzoBotTick(v: BotView, mem: BotMem, A: BotArena, profile: BotProfile, o: { swimLeg?: boolean; toEnd?: boolean; valveFirst?: boolean } = {}): BotPress {
  let out = decide(v, mem, A, profile, o);
  // The fairness profiles keep a stamina reserve for the next roll (a player learns that an empty bar means no dodge) and
  // never sprint while swimming (the swim spends the bar; an empty bar in the water costs pips).
  const keep = BOT_PROFILES[profile].reserve ?? 0;
  // Phase 3's flood rising round Haru on the low ring: no sprint either, the bar is what the swim to a ramp runs on (a full bar
  // swims 16 s, a sprint empties it in a few).
  // P5-101: the exact bot too while phase 3's flood is up (before valve B, or still over a wade): it drowned at every phase 3
  // start of a whole fight, sprinting its bar empty on the way to a ramp.
  const exactFlood = profile === 'exact' && floodUp(v);
  const flooding = (keep > 0 || exactFlood) && v.phase === 3 && v.pos[1] < A.walk.top - 0.3;
  // With a hysteresis: under the reserve it walks until the bar is back to the reserve plus 0.3 (a sprint is a burst, not a
  // flicker at the reserve that never lets the bar fill).
  if (keep > 0 && v.stamina < keep) mem.tired = true;
  else if (v.stamina >= keep + 0.3) mem.tired = false;
  // Getting away from him (backing off to bait, out of the slam's ring) may still sprint: walking off he keeps up and slams.
  const away = out.why.startsWith('back off to bait') || out.why === 'out of the slam ring';
  // P6-083: the exact bot playing on into phase 3 bites the blow that breaks phase 2's bar only with half a bar of stamina
  // (`decide`: the flood follows). Sprinting to every stun and back kept the bar near empty, so it reached stun after stun only
  // to wait them out (seed 3: 14 stuns in 150 s, phase 2 took 217 s). While those last blows wait for the bar, it walks to
  // him (getting away and the rolls still sprint) until the bar is back to 0.8.
  const h = v.g.health;
  const lastBlows = v.phase === 2 && h !== undefined && h.barsLeft === 2 && h.ticks - h.perBar <= 3;
  if (profile === 'exact' && o.toEnd === true && lastBlows && v.stamina < 0.5) mem.saving = true;
  else if (!lastBlows || v.stamina >= 0.8) mem.saving = false;
  if (out.sprint && (flooding || ((mem.tired || mem.saving) && !away) || ((keep > 0 || exactFlood) && v.mode === 'swim'))) out = { ...out, sprint: false };
  mem.prev = out;
  mem.lastT = v.t;
  return out;
}

function decide(v: BotView, mem: BotMem, A: BotArena, profile: BotProfile, o: { swimLeg?: boolean; toEnd?: boolean; valveFirst?: boolean }): BotPress {
  const P = BOT_PROFILES[profile];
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
  const go = (to: readonly number[], why: string, o2: { sprint?: boolean; k?: number } = {}): BotPress => ({ ...NONE, move: stick((to[0] ?? 0) - me[0], (to[2] ?? 0) - me[2], o2.k ?? 1), sprint: o2.sprint ?? false, why });
  const onWalk = me[1] > A.walk.top - 0.12;
  const room = (p: readonly number[]): boolean => {
    const q = polar(p);
    if (onWalk) return q.r > A.walk.r0 + 0.12 && q.r < A.walk.r1 - 0.12;
    return q.r < A.walk.r0 - 0.35;
  };
  const dG = flat(me, g.pos);
  const key = `${g.move ?? g.act}@${Math.round((v.t - g.t) * 10)}`;
  const helpless = P.helpless === true;
  const dt = mem.lastT === null ? 0 : Math.max(0, Math.min(0.25, v.t - mem.lastT));
  if (onWalk) mem.ramp = null;
  const c: Ctx = { v, mem, A, P, me, g, dG, onWalk, polar, stick, go, swimLeg: o.swimLeg === true, dt, smart: profile !== 'exact' && profile !== 'helpless', climb: profile !== 'helpless' && floodUp(v), toEnd: o.toEnd === true, valveFirst: o.valveFirst === true };
  // P5-031: his move or stun as a cue (its seeded reaction, timing error and fumble); the grunts' windups likewise.
  const cue = CUE_ACTS.has(g.act) ? cueFor(mem, P, `g:${g.act}`, v.t - g.t) : null;
  const ready = cue === null || g.t >= cue.react;
  const fumble = cue?.fumble ?? false;
  for (const r of v.grunts) {
    if (r.phase === 'windup' && mem.gruntPhase.get(r.id) !== 'windup') cueFor(mem, P, `r:${r.id}`, v.t);
    mem.gruntPhase.set(r.id, r.phase);
  }
  // Not answered yet: the bot goes on with what it was doing (the one frame presses let go).
  const unseen = (): BotPress => ({ ...(mem.prev ?? NONE), dodge: false, attack: false, why: `not seen yet: ${g.act}` });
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
    const sloppy = helpless || fumble;
    if (g.phase === 'tell') {
      if (!ready) return unseen();
      if (!sloppy && along > -0.3 && Math.abs(off) < 0.65) {
        const [dx, dz] = sideStep(fx, fz, off);
        // A walk, not a sprint: the stamina is kept for the roll.
        return { ...NONE, move: stick(dx, dz), why: 'off the charge line' };
      }
      return { ...NONE, why: 'watch the charge' };
    }
    if (g.phase === 'strike' && along > 0 && Math.abs(off) < 0.4 && !mem.dodged.has(key) && v.act === 'none' && v.stamina > 0.01) {
      // The roll's lead (m along the run at 4 m/s): the profile's timing error moves it.
      const lead = sloppy ? 0.12 : 0.95 + (cue?.err ?? 0) * 4;
      if (along < lead) {
        mem.dodged.add(key);
        const [dx, dz] = sideStep(fx, fz, off);
        return { ...NONE, move: stick(dx, dz), dodge: true, why: sloppy ? 'late roll from the charge' : 'roll from the charge' };
      }
    }
    if (g.phase === 'strike' && !sloppy && Math.abs(off) < 0.65 && along > 0) {
      const [dx, dz] = sideStep(fx, fz, off);
      return { ...NONE, move: stick(dx, dz), why: 'clear of the run' };
    }
  }
  // The slam: out of its 1.2 m ring; still inside it as the paw comes down (a wall or a ramp in the way), a roll through it.
  // A fumbled slam is answered 0.4 s late (the helpless bot never answers it).
  if (g.act === 'slam' && g.phase !== 'recover' && !helpless && dG < G.slamRing + 0.45) {
    if (g.t < (cue?.react ?? 0) + (fumble ? 0.4 : 0)) return unseen();
    const k = `slam@${Math.round((v.t - g.t) * 10)}`;
    if (g.t >= SLAM_ROLL + (cue?.err ?? 0) && dG < G.slamRing + 0.2 && !mem.dodged.has(k) && v.act === 'none' && v.stamina > 0.01) {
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
  // The junk: out of its shadow (in the air), or off the spot it was aimed at (the scoop). Turning a valve, the bot keeps on
  // when the turn ends before the junk lands (`holdThrough`).
  if (!helpless && !fumble && g.act === 'throw' && P.holdThrough && v.hold && v.hold.id.startsWith('valve') && VALVE_HOLD * (1 - v.hold.k) + 0.15 < G.junkLand - g.t) {
    return { ...NONE, interact: true, why: `turn ${v.hold.id} through the throw` };
  }
  if (!helpless && !fumble && g.junk && flat(me, g.junk.to) < G.junk / 2 + 0.35) {
    if (!ready) return unseen();
    return { ...NONE, move: stick(me[0] - g.junk.to[0], me[2] - g.junk.to[2]), sprint: true, why: 'out of the junk shadow' };
  }
  if (!helpless && !fumble && g.act === 'throw' && g.phase === 'tell') {
    if (!ready) return unseen();
    const fx = (me[0] - g.pos[0]) / Math.max(1e-3, dG);
    const fz = (me[2] - g.pos[2]) / Math.max(1e-3, dG);
    const [dx, dz] = sideStep(fx, fz, 1, 0.8);
    return { ...NONE, move: stick(dx, dz), sprint: true, why: 'off the junk spot' };
  }
  // His bite (the parry cue): the shield raised into the red flash at the profile's time (a fumble: 0.3 s early, a plain
  // block, or 0.2 s late, the hit); the helpless bot never blocks.
  if (g.act === 'bite' && g.phase !== 'recover' && dG < 0.95) {
    if (helpless) return { ...NONE, why: 'no block' };
    if (!ready) return unseen();
    // In phase 3's wade with valve B open, the fairness profiles parry only with his feet in the current's lane (a stagger out
    // of it is wasted): out of it they raise the guard early (a plain block).
    const inLane = g.pos[0] > A.lane.min[0] + 0.08 && g.pos[0] < A.lane.max[0] - 0.08 && g.pos[2] > A.lane.min[1] + 0.08 && g.pos[2] < A.lane.max[1] - 0.08;
    const offLane = c.smart && v.phase === 3 && v.valveB && v.level <= WADE && !inLane;
    const raiseAt = offLane ? 0.55 : BLOCK_AT + (cue?.err ?? 0) + (fumble ? (cue?.early ? -0.3 : 0.2) : 0);
    // Square to him first (the shield's arc is 120 degrees in front): a light push turns a still rat on the spot.
    const off = wrap(Math.atan2(g.pos[0] - me[0], g.pos[2] - me[2]) - v.yaw);
    if (g.t < raiseAt) return Math.abs(off) > 0.3 ? { ...NONE, move: stick(g.pos[0] - me[0], g.pos[2] - me[2], 0.18), why: 'turn to his bite' } : { ...NONE, why: 'face his bite' };
    return { ...NONE, block: true, why: 'block his bite' };
  }
  // A grunt about to strike: a roll just before it (a fumbled windup: after it).
  for (const r of v.grunts) {
    if (!r.alive || r.phase !== 'windup' || r.strikeIn === null) continue;
    const reach = r.attack === 'lunge' ? 1.15 : 0.7;
    const k = `${r.id}@${Math.round((v.t + r.strikeIn) * 10)}`;
    if (flat(me, r.pos) > reach || mem.dodged.has(k) || v.act !== 'none') continue;
    const rc = mem.cues.get(`r:${r.id}`);
    const lead = helpless || rc?.fumble ? -0.05 : (r.attack === 'lunge' ? 0.14 : 0.12) + (rc?.err ?? 0);
    if (r.strikeIn <= lead) {
      mem.dodged.add(k);
      // Away from it, square to Gonzo when he is close behind.
      return { ...NONE, move: stick(me[0] - r.pos[0], me[2] - r.pos[2]), dodge: true, why: `roll from ${r.id}` };
    }
  }

  // The roll from a grunt just ended: a lunge into it while it recovers (in front, within 1 m, the stamina for it), with Gonzo
  // in no move and 1.5 m or more off, and no grunt's strike still under way close by.
  if (P.counter && v.act === 'none' && typeof v.sinceDodge === 'number' && v.sinceDodge < 0.24 && !CUE_ACTS.has(g.act) && dG > 1.5 && v.stamina >= 0.31 + (P.reserve ?? 0)) {
    const striking = v.grunts.some((r) => r.alive && r.phase === 'strike' && flat(me, r.pos) < 1.3);
    const front = v.grunts.find((r) => r.alive && r.phase !== 'windup' && flat(me, r.pos) < 1.0 && Math.abs(wrap(Math.atan2(r.pos[0] - me[0], r.pos[2] - me[2]) - v.yaw)) < 0.55);
    if (!striking && front && !(mem.cues.get(`r:${front.id}`)?.fumble ?? false)) return { ...NONE, attack: true, why: `lunge into ${front.id}` };
  }

  // ---- 2. Gonzo stunned by a wall: bite him (P5-103 `valveFirst`: not while valve A is still to turn in phase 2).
  const valveAFirst = c.valveFirst && v.phase === 2 && A.valveA !== undefined && v.valveA === false && !mem.valveAOff;
  if (g.act === 'stun' && g.t < G.stun - 0.55 && v.phase < 3 && !valveAFirst) {
    if (!ready) return unseen();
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
    // The blow that breaks phase 2's bar floods the arena: the fairness profiles strike it only with the stamina to wade and
    // swim to a ramp after it (a finisher lunge spends 0.3 of the bar; a player learns the flood follows).
    const h = g.health;
    const lastBlows = v.phase === 2 && h !== undefined && h.barsLeft === 2 && h.ticks - h.perBar <= 3;
    // P5-101: the exact bot too when it plays on into phase 3 (it swam to a ramp on an empty bar and drowned); a checkpoint run
    // that stops at the phase's end (gonzo_fight_p2, gonzo_cam) keeps its path.
    if ((c.smart || (profile === 'exact' && c.toEnd)) && lastBlows && v.stamina < 0.5) return { ...NONE, why: 'save stamina for the flood' };
    if (v.act === 'none' && v.t - mem.lastAttack >= 0.3) {
      mem.lastAttack = v.t;
      return { ...NONE, attack: true, why: 'bite the stunned Gonzo' };
    }
    return { ...NONE, why: 'bite again' };
  }
  if (g.act === 'stun' && v.phase < 3 && !valveAFirst) return { ...NONE, move: stick(me[0] - g.pos[0], me[2] - g.pos[2]), sprint: true, why: 'back off: he stirs' };

  // ---- 3. Valve A (phase 2). P5-100: the fairness profiles set out for it as soon as the roar called the grunts (they stand
  // at the ramp tops for the stare down; its flood sends them off); the exact profile only once they are down (beaten, run
  // off or gone).
  if (v.phase === 2 && A.valveA && v.valveA === false && !mem.valveAOff) {
    const down = c.valveFirst || ((v.summoned ?? 0) > 0 && (c.smart || v.grunts.every((r) => !r.alive)));
    if (mem.valveAFrom === null && down) mem.valveAFrom = v.t;
    if (mem.valveAFrom !== null) {
      if (v.t - mem.valveAFrom > VALVE_A_GIVE_UP) mem.valveAOff = true;
      else return toValve(c, 'valve_a', 'valve A', A.valveA);
    }
  }

  // ---- 4. Positioning.
  if (v.phase < 3) {
    // The fairness profiles back off along an open way (off the walls, the ramps' feet and the junk piles): backing straight
    // away pinned the bot against the NE junk pile with Gonzo slamming beside it for minutes.
    // Only once backing off makes no headway (2 s under 0.3 m): then 1.5 s along the open way.
    if (c.smart && dG < 1.55 && g.act !== 'fall') {
      if (!mem.backFrom || v.t - mem.backFrom.t > 2) {
        if (mem.backFrom && v.t - mem.backFrom.t < 2.5 && flat(me, mem.backFrom.at) < 0.3) mem.escapeUntil = v.t + 1.5;
        mem.backFrom = { t: v.t, at: [me[0], me[1], me[2]] };
      }
      const e = v.t < mem.escapeUntil ? escapeDir(c) : null;
      if (e) return { ...NONE, move: stick(e[0], e[1]), sprint: true, why: 'back off to bait (the open way)' };
    } else mem.backFrom = null;
    return bait(v, A, polar, stick, dG);
  }
  return phase3(c);
}

/** Along the walkway toward `target` (sprinting), passing Gonzo on the far side of its middle from him when `pass`. */
function arcTo(c: Ctx, target: Vec3, why: string, o: { sprint?: boolean; pass?: boolean } = {}): BotPress {
  const { me, g, A, polar, go, dG } = c;
  const C = A.center;
  const walkR = (A.walk.r0 + A.walk.r1) / 2 - 0.05;
  const qa = polar(me).a;
  const qt = polar(target).a;
  const dA = qt - qa;
  // Still at a ramp's top (inside the walkway's inner face): straight out onto the walkway first, never off the ramp's side.
  if ((c.smart || c.climb) && polar(me).r < A.walk.r0 + 0.12) return go([C[0] + Math.sin(qa) * (A.walk.r0 + 0.4), A.walk.top, C[1] + Math.cos(qa) * (A.walk.r0 + 0.4)], `${why} (off the ramp)`, { sprint: o.sprint ?? true });
  if (Math.abs(dA) * walkR < 0.5) return go(target, why, { sprint: o.sprint ?? true, k: flat(me, target) < 0.3 ? 0.5 : 1 });
  const step = Math.sign(dA) * Math.min(Math.abs(dA), 0.28);
  let r = walkR;
  // Passing Gonzo on the walkway: on the far side of the walkway's middle from him.
  if (o.pass && dG < 1.0) r = polar(g.pos).r > walkR ? A.walk.r0 + 0.18 : A.walk.r1 - 0.2;
  const a = qa + step;
  return go([C[0] + Math.sin(a) * r, A.walk.top, C[1] + Math.cos(a) * r], why, { sprint: o.sprint ?? true });
}

/**
 * The ramp to climb (the fairness profiles): the nearest foot, kept off one Gonzo is near (he takes the same way up). P5-100:
 * with a target on the walkway (a valve), the walk from the ramp's top to it counts too.
 */
function pickRamp(c: Ctx, to?: Vec3): BotArena['ramps'][number] {
  const { me, g, A, mem } = c;
  const kept = A.ramps.find((rp) => rp.id === mem.ramp);
  if (kept) return kept;
  const score = (rp: BotArena['ramps'][number]): number => flat(me, rp.foot) + (to ? flat(rp.top, to) : 0) + Math.max(0, 2.0 - flat(g.pos, rp.foot)) * 2;
  const best = A.ramps.reduce((b, rp) => (score(rp) < score(b) ? rp : b), A.ramps[0] as BotArena['ramps'][number]);
  mem.ramp = best.id;
  return best;
}

/**
 * Up a ramp from the low ring or the water (the fairness profiles): onto its line below the foot first when Haru is off to
 * its side (a swimmer cannot climb its side faces), then up it to the top.
 */
function upRamp(c: Ctx, rp: BotArena['ramps'][number], why: string): BotPress {
  const { me, A, polar, go } = c;
  const C = A.center;
  const q = polar(me);
  const rFoot = polar(rp.foot).r;
  const da = wrap(q.a - rp.a);
  const lat = Math.abs(q.r * Math.sin(da));
  const along = q.r * Math.cos(da);
  if (lat < 0.22 && along > rFoot - 0.7) return go(rp.top, why, { sprint: true });
  const entry: Vec3 = [C[0] + Math.sin(rp.a) * (rFoot - 0.45), 0, C[1] + Math.cos(rp.a) * (rFoot - 0.45)];
  return go(entry, `${why} (to its foot)`, { sprint: true });
}

/** Up a ramp (from the low ring), along the walkway to a valve's anchor, square to its wheel, and interact held on it. */
function toValve(c: Ctx, id: string, label: string, at: Vec3): BotPress {
  const { v, me, A, polar, stick, go } = c;
  if (!c.onWalk) {
    const near = A.ramps.reduce((b, rp) => (flat(me, rp.foot) < flat(me, b.foot) ? rp : b), A.ramps[0] as BotArena['ramps'][number]);
    if (c.smart) return upRamp(c, pickRamp(c, at), 'back up a ramp');
    // P5-101: the exact bot in phase 3's flood: out of the water by the nearest ramp first (a far ramp nearer the valve was a
    // 12 s swim that emptied the bar), then round the walkway.
    if (c.climb) return upRamp(c, pickRamp(c), 'back up a ramp');
    const foot = flat(me, near.foot) > 0.4 && polar(me).r < polar(near.foot).r + 0.2;
    return go(foot ? near.foot : near.top, 'back up a ramp', { sprint: true });
  }
  const d = flat(me, at);
  if (d < 0.1 || (d < 0.2 && v.focus === id)) {
    // A hold starts on a fresh press: one that was cancelled (held on with no hold under way) lets go for a frame first.
    if (v.focus === id && c.smart && c.mem.prev?.interact === true && !v.hold) return { ...NONE, why: `let go of ${label} to turn it again` };
    if (v.focus === id) return { ...NONE, interact: true, why: `turn ${label}` };
    // Face the wheel: a light push toward the wall.
    const a = polar(at).a;
    return { ...NONE, move: stick(Math.sin(a), Math.cos(a), 0.35), why: 'face the wheel' };
  }
  return arcTo(c, at, `to ${label}`, { pass: true });
}


/** Flat distance from (x, z) to the segment a..b (a ramp's foot to its top). */
function segDist(x: number, z: number, a: readonly number[], b: readonly number[]): number {
  const ax = a[0] ?? 0;
  const az = a[2] ?? 0;
  const dx = (b[0] ?? 0) - ax;
  const dz = (b[2] ?? 0) - az;
  const l2 = dx * dx + dz * dz || 1;
  const k = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
  return Math.hypot(x - (ax + dx * k), z - (az + dz * k));
}

/**
 * A way out from Gonzo on the low ring (unit x, z): of 24 headings, the one most directly away from him whose points 0.5 and
 * 1.0 m out are open floor (inside the low ring off its wall, off the junk piles and the ramps); null when none is.
 */
function escapeDir(c: Ctx): [number, number] | null {
  const { me, g, A } = c;
  const C = A.center;
  const ax = me[0] - g.pos[0];
  const az = me[2] - g.pos[2];
  const an = Math.hypot(ax, az) || 1;
  const open = (x: number, z: number): boolean =>
    Math.hypot(x - C[0], z - C[1]) < A.walk.r0 - 0.4 &&
    !(A.junk ?? []).some((j) => Math.hypot(j.at[0] - x, j.at[2] - z) < j.r + 0.3) &&
    !A.ramps.some((rp) => segDist(x, z, rp.foot, rp.top) < 0.55);
  let best: [number, number] | null = null;
  let bestS = -Infinity;
  for (let k = 0; k < 24; k++) {
    const a = (k / 24) * Math.PI * 2;
    const dx = Math.sin(a);
    const dz = Math.cos(a);
    if (!open(me[0] + dx * 0.5, me[2] + dz * 0.5) || !open(me[0] + dx * 1.0, me[2] + dz * 1.0)) continue;
    const sc = (dx * ax + dz * az) / an;
    if (sc > bestS) {
      bestS = sc;
      best = [dx, dz];
    }
  }
  // Never toward him.
  return best && bestS > -0.2 ? best : null;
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

/** Phase 3: valve B, then the parry in the current's lane once the water is a wade (`swimLeg`: a swim in the flood first). */
function phase3(c: Ctx): BotPress {
  const { v, A, me, g, dG, onWalk, polar, stick, go, mem } = c;
  const C = A.center;
  const walkR = (A.walk.r0 + A.walk.r1) / 2 - 0.05;
  const ramp = A.ramps.reduce((best, rp) => (Math.abs(wrap(rp.a - polar(A.valveB).a)) < Math.abs(wrap(best.a - polar(A.valveB).a)) ? rp : best), A.ramps[0] as BotArena['ramps'][number]);
  const staggered = g.act === 'stagger';
  // Before valve B: up on the walkway to it; with Gonzo on the way and not reeling, wait for his bite (the parry) a step off him.
  if (!v.valveB) {
    const at = flat(me, A.valveB);
    if (onWalk && !(at < 0.1 || (at < 0.2 && v.focus === 'valve_b'))) {
      const qa = polar(me).a;
      const qb = polar(A.valveB).a;
      const qg = polar(g.pos).a;
      const between = (qg - qa) * (qb - qa) > 0 && Math.abs(qg - qa) < Math.abs(qb - qa) + 0.05 && g.pos[1] > A.walk.top - 0.15;
      // The fairness profiles: never more than 6 s of waiting at a time (he can stand stuck on the walkway), and also wait for
      // his bite when he is close beside the way (a turn he walks up to is cut by his bite: parried, he reels past the turn).
      if (!c.smart || !(between || dG < 1.2) || staggered || g.act === 'stun') mem.waitFrom = null;
      else mem.waitFrom ??= v.t;
      const waited = c.smart && mem.waitFrom !== null && v.t - mem.waitFrom > 6;
      if ((between || (c.smart && dG < 1.2)) && !staggered && g.act !== 'stun' && dG < 2.4 && !waited) {
        // P5-105: no "step in to draw his bite" any more: a parry now leaves a whole turn (he rests 1.8 s after a parried
        // stagger) and the wheel keeps its turn after a let go (P5-103), so the bot only waits for his bite as a player would.
        if (dG < 0.75) return { ...NONE, move: stick(me[0] - g.pos[0], me[2] - g.pos[2], 0.25), why: 'a step back: wait for his bite' };
        return { ...NONE, why: 'wait for his bite' };
      }
      if (waited && v.t - (mem.waitFrom ?? v.t) > 12) mem.waitFrom = null;
    }
    return toValve(c, 'valve_b', 'valve B', A.valveB);
  }
  // Valve B open. While the flood is up, keep off him on the walkway (or the swim leg: down the ramp, a swim, back up).
  if (v.level > WADE) {
    if (c.swimLeg && mem.swum < SWIM_LEG) {
      if (v.mode === 'swim') mem.swum += c.dt;
      if (onWalk) {
        if (flat(me, ramp.top) > 0.35 && polar(me).r > A.walk.r0 + 0.05) return arcTo(c, ramp.top, 'to the ramp (swim)');
        return go(ramp.foot, 'down into the flood', { sprint: true });
      }
      // Out from the ramp's foot toward the middle, off the current's lane (it carries a swimmer).
      const f = polar(ramp.foot);
      const lz = (A.lane.min[1] + A.lane.max[1]) / 2;
      let sx = C[0] + Math.sin(f.a) * (f.r - 1.0);
      let sz = C[1] + Math.cos(f.a) * (f.r - 1.0);
      if (sz > A.lane.min[1] - 0.3 && sz < A.lane.max[1] + 0.3) sz = sz < lz ? A.lane.min[1] - 0.35 : A.lane.max[1] + 0.35;
      sx = Math.max(C[0] - A.walk.r0 + 0.6, Math.min(C[0] + A.walk.r0 - 0.6, sx));
      return go([sx, 0, sz], 'swim in the flood');
    }
    if (!onWalk) return c.smart || c.climb ? upRamp(c, pickRamp(c), 'up out of the flood') : go(ramp.top, 'up out of the flood', { sprint: true });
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
    if (flat(me, ramp.top) > 0.35 && polar(me).r > A.walk.r0 + 0.05) return arcTo(c, ramp.top, 'to the ramp');
    return go(ramp.foot, 'down the ramp', { sprint: true });
  }
  if (staggered) return { ...NONE, why: 'he reels: the current' };
  if (flat(me, spot) > 0.25 && dG > 1.2) return go(spot, 'into the lane', { sprint: dG > 2 });
  // The fairness profiles keep to the lane's middle line as he comes (his bite then ends inside it).
  if (c.smart && Math.abs(me[2] - spot[2]) > 0.12 && g.act !== 'bite') return go([me[0], 0, spot[2]], 'back to the lane middle', { k: 0.5 });
  return { ...NONE, why: 'wait in the lane' };
}


export interface GonzoBotOptions {
  /** The phase it plays: it is done when the brain moves past it (phase 3: when the fight is won). */
  phase: 1 | 2 | 3;
  /** `exact` (default: P5-028's skilled bot), the fairness profiles skilled, average and novice, or `helpless`. */
  profile?: BotProfile;
  arena: BotArena;
  /** Sim seconds before it gives up (default 150). */
  timeout?: number;
  /** The helpless run: done at the first retry after a knock out (or when it gets through the phase after all). */
  untilRetry?: boolean;
  /** P5-031: plays on through the later phases until the fight is won (or a stop rule below, or the timeout). */
  toEnd?: boolean;
  /** P5-031: stops (not ok) once one phase has cost this many knock outs (the novice's "stuck" rule). */
  maxPhaseKnockouts?: number;
  /** P5-031: stops (not ok) after this many knock outs in all. */
  maxKnockouts?: number;
  /** P5-031: the seed of the bot's reactions and fumbles (each cue's roll). */
  seed?: number;
  /** P5-031: in phase 3, a swim in the flood after valve B (down the ramp, about 2 s swimming, back up). */
  swimLeg?: boolean;
  /** P5-031: the log lines kept (default 160, the last ones). */
  logMax?: number;
  /** P5-103: in phase 2, straight to valve A from the phase start (no bites on a stunned Gonzo until it is open). */
  valveFirst?: boolean;
  /**
   * P5-033: with `toEnd`, stops (ok) once the brain has reached this phase (M40's solution takes a still at each phase start
   * and plays on with a new call: the whole fight's rules, the stamina kept for the flood, stay on).
   */
  stopAt?: 2 | 3;
}

/** One phase of a run as played (P5-031): its sim seconds, the pips lost and the knock outs in it, and whether it was cleared. */
export interface GonzoBotPhase {
  n: number;
  sim: number;
  pipsLost: number;
  knockouts: number;
  cleared: boolean;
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
  /** P5-031: the phases played, in order. */
  phases: GonzoBotPhase[];
  /** P5-031: each valve hold the bot started (its feet then; the verify script measures the reach to the wheel). */
  holds: Array<{ id: string; t: number; feet: Vec3 }>;
  /** P5-031: sim seconds spent swimming. */
  swim: number;
}

interface BossSnap {
  gonzo: GonzoSeen & { stunned: boolean };
  brain: { phase: number; mode: string; retries: number; outcome: string | null; grunts: string[] } | null;
  arena: { level: number; valves: Record<string, boolean> } | null;
}

interface RivalSnap {
  rats: Array<GruntSeen & { mode: string }>;
}

/** Runs the bot until its phase is cleared (ok; with `toEnd` the fight won), the time runs out, a stop rule, or the first retry. */
/**
 * P5-104: a run's own clock in sim seconds, counted in whole steps from its start (`steps` is the page's step count). The
 * same on every run wherever it starts in the page: the page's sim time is a float sum of 1/60 s steps, so differences of
 * it land a hair over or under a whole number of steps depending on how far into the page they are.
 */
export function runClock(steps: () => number): () => number {
  const s0 = steps();
  return () => (steps() - s0) / FIXED_HZ;
}

export async function gonzoBot(d: AutopilotDebug, opts: GonzoBotOptions, frames: (n: number) => Promise<unknown>, clock: () => number): Promise<GonzoBotResult> {
  const t0 = clock();
  const limit = opts.timeout ?? 150;
  const profile = opts.profile ?? 'exact';
  const mem = newBotMem(opts.seed ?? 0);
  const out: GonzoBotResult = { ok: false, sim: 0, pipsLost: 0, knockouts: 0, retries: 0, phaseEnd: opts.phase, outcome: null, dodges: 0, bites: 0, blocks: 0, log: [], phases: [], holds: [], swim: 0 };
  const note = (s: string): void => {
    out.log.push(`${(clock() - t0).toFixed(2)} ${s}`);
    if (out.log.length > (opts.logMax ?? 160)) out.log.shift();
  };
  let pips: number | null = null;
  let wasOut = false;
  let last = '';
  let retries0: number | null = null;
  let retriesSeen = 0;
  let blocking = false;
  let holding: string | null = null;
  let row: GonzoBotPhase | null = null;
  let rowT = t0;
  let lastT = t0;
  const closeRow = (cleared: boolean): void => {
    if (!row) return;
    row.sim = Math.round((clock() - rowT) * 100) / 100;
    row.cleared = cleared;
    row = null;
  };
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
      // The phase rows (a new one when the brain moves on); a retry starts the phase's valve and swim plans over.
      if (!row || row.n !== b.phase) {
        closeRow(true);
        row = { n: b.phase, sim: 0, pipsLost: 0, knockouts: 0, cleared: false };
        rowT = clock();
        out.phases.push(row);
        mem.valveAFrom = null;
        mem.valveAOff = false;
        mem.swum = 0;
      }
      if (out.retries !== retriesSeen) {
        retriesSeen = out.retries;
        mem.valveAFrom = null;
        mem.valveAOff = false;
        mem.swum = 0;
      }
      const hp = (p as { health?: { pips: number } }).health?.pips ?? null;
      if (hp !== null && pips !== null && hp < pips) {
        out.pipsLost += pips - hp;
        row.pipsLost += pips - hp;
        const cb = (p as { combat?: { act: string } }).combat;
        note(`hit: pips ${hp} (Gonzo ${boss.gonzo.act} ${boss.gonzo.move ?? ''} ${boss.gonzo.phase}; Haru ${p.mode ?? '?'} ${cb?.act ?? '?'} stamina ${(p.stamina ?? 0).toFixed(2)} at ${p.pos.map((x) => x.toFixed(2)).join(', ')})`);
      }
      pips = hp;
      if (p.knockedOut && !wasOut) {
        out.knockouts++;
        row.knockouts++;
        note('knocked out');
      }
      wasOut = p.knockedOut === true;
      if (p.mode === 'swim') out.swim += Math.max(0, clock() - lastT);
      lastT = clock();
      const hold = p.hold ?? null;
      if (hold && hold.id !== holding && hold.id.startsWith('valve')) {
        out.holds.push({ id: hold.id, t: Math.round((clock() - t0) * 100) / 100, feet: [p.pos[0], p.pos[1], p.pos[2]] });
        note(`hold ${hold.id} from ${p.pos.map((x) => x.toFixed(2)).join(', ')}`);
      }
      holding = hold?.id ?? null;
      if (opts.untilRetry && (out.retries > 0 || b.phase > opts.phase || b.outcome === 'won')) {
        out.ok = true;
        note(out.retries > 0 ? `retry at phase ${b.phase}` : `phase ${opts.phase} got through (no knock out)`);
        break;
      }
      if (opts.stopAt !== undefined && b.outcome !== 'won' && b.phase >= opts.stopAt && b.mode !== 'bar') {
        out.ok = true;
        note(`phase ${b.phase} reached`);
        break;
      }
      if (b.outcome === 'won' || (!opts.untilRetry && !opts.toEnd && b.phase > opts.phase)) {
        out.ok = true;
        note(b.outcome === 'won' ? 'the fight is won' : `phase ${opts.phase} cleared`);
        break;
      }
      if (opts.maxPhaseKnockouts !== undefined && row.knockouts >= opts.maxPhaseKnockouts) {
        out.reason = `stuck: ${row.knockouts} knock outs in phase ${row.n}`;
        break;
      }
      if (opts.maxKnockouts !== undefined && out.knockouts >= opts.maxKnockouts) {
        out.reason = `${out.knockouts} knock outs in all`;
        break;
      }
      if (out.sim > limit) {
        out.reason = `phase ${b.phase} still on after ${limit} s of sim (bars ${boss.gonzo.act})`;
        break;
      }
      const cam = d.region('cameraYaw');
      const combat = (p as { combat?: { act: string; sinceDodge?: number } }).combat;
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
        valveA: boss.arena?.valves['valve_a'] === true,
        summoned: b.grunts.length,
        hold,
        sinceDodge: typeof combat?.sinceDodge === 'number' && Number.isFinite(combat.sinceDodge) ? combat.sinceDodge : null,
        grunts: (rv?.rats ?? []).filter((r) => ids.has(r.id) && r.mode !== 'gone' && r.mode !== 'flee'),
      };
      const press = p.knockedOut ? { ...NONE, why: 'out' } : gonzoBotTick(view, mem, opts.arena, profile, { swimLeg: opts.swimLeg === true, toEnd: opts.toEnd === true, valveFirst: opts.valveFirst === true });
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
  closeRow(out.outcome === 'won');
  out.swim = Math.round(out.swim * 100) / 100;
  return out;
}
