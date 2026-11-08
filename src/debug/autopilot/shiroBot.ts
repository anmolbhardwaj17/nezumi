import type { AutopilotDebug } from './types';
import { moveAxis } from './nav';
import { BOT_PROFILES, cueFor, type BotProfile, type Cue, type ProfileSpec } from './gonzoBot';

/**
 * P6-034 the scripted boss bot for Shiro's fight on the Kurosawa roof (VERIFY.md autopilot rules: input only). Once a render frame
 * it reads what a player sees (Shiro's act and how far into it, the red ring of his pounce, his pin, the squeak's draw, the bolts
 * gnawed, the tail window and the needle) and presses the stick, sprint, sneak, dodge, attack, gnaw, squeak and gadget. It never
 * touches the game state; the brain's read only snapshot (`region('shiroFight')`) is the one read of his side.
 *
 *   phase 1: draw Shiro off Tetsu with a squeak, stand before a tank leg (the mast) and roll aside on the pounce's tell: the
 *     leap ends in steel, the slam stuns him; one leg after the other.
 *   phase 2: the ladder (or the pole), the feed pipe along the gallery, the deck; gnaw the three bolts and leave the deck's end
 *     (out of the letter's fall lane) after the third; roll along the deck on a tell; the pin is struggled out of.
 *   phase 3: press the gadget in the tail window and hold the band: steer the needle back to the middle.
 *
 * Profiles (`BOT_PROFILES`, the Gonzo bot's): `exact` (default: no reaction time, the scenarios keep their paths on it), skilled,
 * average and novice (0.2, 0.35, 0.6 s reaction from a cue's start, a seeded timing error of 0.02, 0.05, 0.09 s and fumbles
 * 0, 12 and 25 percent of the cues) and `helpless` (never rolls or struggles: the retry test). The clock is `runClock` over
 * the bot's own steps (P5-104, P5-106). The fight's seed and the bot's seed are separate options.
 */
export type Vec3 = [number, number, number];

/** Shiro as the fight shows him (the actor's read only info). */
export interface ShiroSeen {
  pos: Vec3;
  act: string;
  phase: string;
  /** Seconds into the act. */
  t: number;
  /** The ring of a pounce on the floor (the red mark), or null. */
  aim: Vec3 | null;
  /** A pin on Haru: seconds into it, or null. */
  pin: { t: number } | null;
}

/** The brain's read only snapshot: only what a player can tell (the phase, the retries, the slams, the squeak's draw). */
export interface ShiroBrainSeen {
  phase: number;
  slams: number;
  drawn: number;
  retries: number;
  outcome: string | null;
}

/** The tail hold's read only state (the window to press in, the needle in the band). */
export interface TailSeen {
  phase: string;
  needle: number;
}

export interface ShiroView {
  /** The run clock (s, whole steps). */
  t: number;
  pos: Vec3;
  mode: string;
  grounded: boolean;
  cameraYaw: number;
  shiro: ShiroSeen;
  brain: ShiroBrainSeen;
  /** Bolts gnawed so far (0 to 3). */
  cut: number;
  tail: TailSeen | null;
}

/** The input the bot holds after a decision (every key it uses). */
export interface ShiroPress {
  move: [number, number];
  sneak: boolean;
  sprint: boolean;
  dodge: boolean;
  attack: boolean;
  gnaw: boolean;
  gadget: boolean;
  squeak: boolean;
  why: string;
}

export type ShiroLeg = 'ladder' | 'pole' | 'gallery' | 'pipe' | 'deck' | 'gnaw' | 'exit';

export interface ShiroMem {
  seed: number;
  cues: Map<string, Cue>;
  cueN: Map<string, number>;
  frame: number;
  inp: ShiroPress;
  /** A roll under way: its direction and the frames the stick is held in it. */
  side: [number, number] | null;
  sideN: number;
  /** Phase 1: slams seen, which tank leg is next, whether the bot is round the skylight, the way round. */
  slams: number;
  k: number;
  there: boolean;
  way: Array<[number, number]>;
  /** Phase 2: the leg of the route, the retries seen, on the pipe's line, the stick the pole was grabbed with. */
  leg: ShiroLeg;
  retries: number | null;
  onLine: boolean;
  grab: [number, number] | null;
  /** Phase 3: when the window was first seen, and the needle's recent readings (the reaction time delays what it steers on). */
  windowFrom: number | null;
  needles: Array<[number, number]>;
  rolls: number;
  squeaks: number;
  /** Phase 1: 0 not started, 1 going round the ladder, 2 round it (for this leg). */
  detour: number;
}

/** The roof as a player learns it (m): the tank's legs, the way round the skylight, the ladder, the pole, the gallery, the deck and its bolts. */
export const SHIRO_ROOF = {
  posts: [[13.6, 3.2], [15.6, 3.2], [15.6, 1.2], [13.6, 1.2]] as ReadonlyArray<readonly [number, number]>,
  wayRound: [[7.3, 5.5], [12.6, 4.6]] as ReadonlyArray<readonly [number, number]>,
  /** Stand this far in front of a leg (toward Shiro). */
  baitOff: 0.42,
  ladderFoot: [13.7, 4.0] as const,
  poleTop: [13.7, 3.775] as const,
  gallery: [15.92, 3.46] as const,
  pipeEnd: [16.27, 4.85] as const,
  boltX: 16.52,
  boltZ: [5.6, 7.1, 8.6] as const,
  /** The deck's far end; he stands out of the letter's fall lane here after the third bolt. */
  exit: [16.44, 9.9] as const,
  deckZ: [4.8, 14.2] as const,
} as const;

export const newShiroMem = (seed = 0): ShiroMem => ({
  seed,
  cues: new Map(),
  cueN: new Map(),
  frame: 0,
  inp: { move: [0, 0], sneak: false, sprint: false, dodge: false, attack: false, gnaw: false, gadget: false, squeak: false, why: 'idle' },
  side: null,
  sideN: 0,
  slams: 0,
  k: 0,
  there: false,
  way: SHIRO_ROOF.wayRound.map((w) => [w[0], w[1]] as [number, number]),
  leg: 'ladder',
  retries: null,
  onLine: false,
  grab: null,
  windowFrom: null,
  needles: [],
  rolls: 0,
  squeaks: 0,
  detour: 0,
});

/** When (s into the tell) the pounce's and the swipe's roll is pressed by the exact bot; the tell is 0.8 s. */
const ROLL_AT = { pounce: 0.5, swipe: 0.3 } as const;
/** A fumbled roll comes this far into the tell: the hit is at 0.8. */
const LATE_ROLL = 0.78;
/** Stay this far (m) from the tank ladder's pole in phase 1: a rat that touches it climbs. */
const POLE_AVOID = 0.5;
/** Distance (m) from the point (px, pz) to the segment (ax, az) to (bx, bz). */
export const segNear = (ax: number, az: number, bx: number, bz: number, px: number, pz: number): number => {
  const sx = bx - ax;
  const sz = bz - az;
  const l2 = sx * sx + sz * sz;
  const t = l2 < 1e-9 ? 0 : clamp(((px - ax) * sx + (pz - az) * sz) / l2, 0, 1);
  return Math.hypot(ax + sx * t - px, az + sz * t - pz);
};
/** How long the stick is held in a roll (frames). */
const ROLL_KEEP = 22;
/** The window waits this long before the gadget (s): a player takes the shot in. */
const WINDOW_WAIT = 0.4;

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

/** Along the deck, away from him, not off its ends. */
export const deckRoll = (z: number, sz: number): number => {
  const away = z >= sz ? 1 : -1;
  if (z + away * 0.7 > SHIRO_ROOF.deckZ[1] || z + away * 0.7 < SHIRO_ROOF.deckZ[0]) return -away;
  return away;
};

/**
 * The second (into the tell) a roll is pressed at: the exact time, the reaction time and the seeded error of the profile, a
 * fumble late (or never). Infinity: no roll (helpless).
 */
export function rollTime(mem: Pick<ShiroMem, 'seed' | 'cues' | 'cueN'>, P: ProfileSpec, kind: 'pounce' | 'swipe', start: number): number {
  if (P.helpless === true) return Infinity;
  const c = cueFor(mem, P, kind, start);
  if (c.fumble) return c.early ? Infinity : Math.max(LATE_ROLL, c.react);
  return Math.max(ROLL_AT[kind] + c.err, c.react);
}

/** One decision (pure but for `mem`): what to hold now. */
export function shiroBotTick(v: ShiroView, mem: ShiroMem, profile: BotProfile): ShiroPress {
  const P = BOT_PROFILES[profile];
  const inp = mem.inp;
  mem.frame++;
  inp.squeak = false;
  inp.why = 'idle';
  const stick = (dx: number, dz: number, k = 1): [number, number] => {
    const s = moveAxis(dx, dz, v.cameraYaw);
    return [s[0] * k, s[1] * k];
  };
  const stop = (): void => {
    inp.move = [0, 0];
  };
  const toward = (x: number, z: number, o: { sneak?: boolean; sprint?: boolean; mag?: number } = {}): void => {
    inp.sneak = o.sneak === true;
    inp.sprint = o.sprint === true && Math.hypot(x - v.pos[0], z - v.pos[2]) > 0.4;
    inp.move = stick(x - v.pos[0], z - v.pos[2], o.mag ?? 1);
  };
  const roll = (dx: number, dz: number): void => {
    mem.side = [dx, dz];
    mem.sideN = ROLL_KEEP;
    mem.rolls++;
    inp.gnaw = false;
    inp.sneak = false;
    inp.sprint = false;
    inp.move = stick(dx, dz);
    inp.dodge = true;
  };
  /** What a danger calls for. True: the frame is spent on it. `lane`: rolls along this axis only (the deck). */
  const react = (lane: [number, number] | null): boolean => {
    const s = v.shiro;
    const p = v.pos;
    inp.dodge = false;
    inp.attack = false;
    if (mem.sideN > 0) {
      mem.sideN--;
      if (mem.side) inp.move = stick(mem.side[0], mem.side[1]);
      if (mem.sideN === 0) stop();
      inp.why = 'rolling';
      return true;
    }
    if (s.pin) {
      stop();
      inp.why = 'struggle';
      if (P.helpless !== true) {
        const c = cueFor(mem, P, 'pin', v.t - s.pin.t);
        if (v.t - c.start >= c.react + (c.fumble ? 0.3 : 0) && mem.frame % 8 === 0) inp.attack = true;
      }
      return true;
    }
    if (s.act === 'pounce' && s.aim) {
      const d = Math.hypot(s.aim[0] - p[0], s.aim[2] - p[2]);
      if (d < 0.5 && Math.abs(s.aim[1] - p[1]) < 0.5) {
        stop();
        inp.why = 'stand in the ring';
        if (s.phase === 'tell' && s.t >= rollTime(mem, P, 'pounce', v.t - s.t)) {
          if (lane) roll(lane[0], lane[1]);
          else {
            const ax = p[0] - s.pos[0];
            const az = p[2] - s.pos[2];
            const l = Math.hypot(ax, az) || 1;
            roll(-az / l, ax / l);
          }
          inp.why = 'roll from the pounce';
        }
        return true;
      }
    }
    if (s.act === 'swipe' && s.phase === 'tell') {
      const ax = p[0] - s.pos[0];
      const az = p[2] - s.pos[2];
      const dist = Math.hypot(ax, az);
      if (dist < 1.0) {
        if (s.t >= rollTime(mem, P, 'swipe', v.t - s.t)) {
          if (lane) roll(lane[0], lane[1]);
          else roll(ax / (dist || 1), az / (dist || 1));
          inp.why = 'roll from the swipe';
        } else {
          stop();
          inp.why = 'stand for the swipe';
        }
        return true;
      }
    }
    return false;
  };

  // A knock out is the brain's retry: the phase starts over with Haru back on its start.
  if (mem.retries !== null && v.brain.retries !== mem.retries) {
    mem.leg = 'ladder';
    mem.onLine = false;
    mem.grab = null;
    mem.there = false;
    mem.detour = 0;
    mem.way = SHIRO_ROOF.wayRound.map((w) => [w[0], w[1]] as [number, number]);
    mem.sideN = 0;
    inp.gnaw = false;
  }
  mem.retries = v.brain.retries;

  if (v.brain.phase === 1) baitFrame(v, mem, react, toward, stop);
  else if (v.brain.phase === 2) boltFrame(v, mem, react, toward, stop);
  else tailFrame(v, mem, P);
  return { ...inp, move: [inp.move[0], inp.move[1]] };
}

type React = (lane: [number, number] | null) => boolean;
type Toward = (x: number, z: number, o?: { sneak?: boolean; sprint?: boolean; mag?: number }) => void;

/** One frame of phase 1's bait: a squeak draws him, the rat stands before a tank leg and rolls on the tell. */
function baitFrame(v: ShiroView, mem: ShiroMem, react: React, toward: Toward, stop: () => void): void {
  const inp = mem.inp;
  const b = v.brain;
  const s = v.shiro;
  if (b.slams !== mem.slams) {
    mem.slams = b.slams;
    mem.k++;
    mem.detour = 0;
  }
  if (react(null)) return;
  const p = v.pos;
  if (!mem.there) {
    // Round the skylight, to the first leg.
    const way = mem.way[0];
    if (way) {
      if (Math.hypot(way[0] - p[0], way[1] - p[2]) < 0.25) mem.way.shift();
      else toward(way[0], way[1], { sprint: true });
      inp.why = 'round the skylight';
      return;
    }
    mem.there = true;
  }
  const post = SHIRO_ROOF.posts[mem.k % SHIRO_ROOF.posts.length] as readonly [number, number];
  const dx = s.pos[0] - post[0];
  const dz = s.pos[2] - post[1];
  const l = Math.hypot(dx, dz) || 1;
  const bx = post[0] + (dx / l) * SHIRO_ROOF.baitOff;
  const bz = post[1] + (dz / l) * SHIRO_ROOF.baitOff;
  const d = Math.hypot(bx - p[0], bz - p[2]);
  // P6-035: the tank's ladder stands on the roof just north of its north legs, and a rat walking at it climbs: the gallery is out of his reach (a 240 s stall on the novice's seed 3, 250 s on the exact bot's seed 1). A bait spot within 0.6 m of the pole is passed over for the next leg;
  // a way to a spot that passes within 0.5 m of it goes round by the open floor north of it first.
  const pole = SHIRO_ROOF.poleTop;
  if (Math.hypot(bx - pole[0], bz - pole[1]) < POLE_AVOID + 0.1) {
    mem.k++;
    stop();
    return;
  }
  if (mem.detour < 2 && d > 1 && segNear(p[0], p[2], bx, bz, pole[0], pole[1]) < POLE_AVOID) {
    // North of the ladder's foot, then in.
    const wz = SHIRO_ROOF.ladderFoot[1] + 0.9;
    mem.detour = Math.hypot(14.6 - p[0], wz - p[2]) < 0.3 ? 2 : 1;
    if (mem.detour === 1) {
      toward(14.6, wz, { sprint: true });
      inp.why = 'round the ladder';
      return;
    }
  }
  if (d > 0.07) toward(bx, bz, { sprint: d > 1, mag: d < 0.2 ? 0.5 : 1 });
  else stop();
  inp.why = 'bait at the tank leg';
  if (b.drawn < 60 && mem.frame % 40 === 0) {
    inp.squeak = true;
    mem.squeaks++;
  }
}

/** One frame of phase 2: up to the deck, the three bolts, out of the letter's lane. */
function boltFrame(v: ShiroView, mem: ShiroMem, react: React, toward: Toward, stop: () => void): void {
  const inp = mem.inp;
  const p = v.pos;
  const R = SHIRO_ROOF;
  const onGround = v.mode === 'ground' && v.grounded;
  if (mem.leg !== 'pipe' && !(mem.leg === 'pole' && p[1] > 0.15) && react(mem.leg === 'gnaw' || mem.leg === 'deck' ? [0, deckRoll(p[2], v.shiro.pos[2])] : null)) return;
  if (mem.leg === 'pipe' || (mem.leg === 'pole' && p[1] > 0.15)) {
    inp.dodge = false;
    inp.attack = false;
  }
  inp.why = mem.leg;
  const onDeck = p[1] > 0.7 && p[1] < 1.1 && p[0] > 15.9;
  switch (mem.leg) {
    case 'ladder': {
      if (p[1] > 1.1) {
        mem.leg = 'gallery';
        break;
      }
      if (onDeck) {
        mem.leg = 'deck';
        break;
      }
      // P6-035: already on the pole (a knock back to the leg, or the rat dropped below the gallery's lip): climb on. Walking at the foot with the stick sideways on the pole held a rat there for 250 s.
      if (/climb|pole/.test(v.mode)) {
        mem.leg = 'pole';
        break;
      }
      const dl = Math.hypot(R.ladderFoot[0] - p[0], R.ladderFoot[1] - p[2]);
      if (dl < 0.1) {
        mem.leg = 'pole';
        stop();
        break;
      }
      toward(R.ladderFoot[0], R.ladderFoot[1], { sprint: true, mag: dl < 0.3 ? 0.6 : 1 });
      break;
    }
    case 'pole': {
      if (onGround && p[1] > 1.2) {
        stop();
        mem.leg = 'gallery';
        break;
      }
      inp.sneak = false;
      inp.sprint = false;
      // Up the pole is the stick as it was at the grab (`climbStickLatch`), whatever the camera does since: a thumb holds still, and the boss camera swings all through a climb.
      if (/climb|pole/.test(v.mode)) inp.move = mem.grab ?? [0, 1];
      else {
        const s0 = moveAxis(R.poleTop[0] - p[0], R.poleTop[1] - p[2], v.cameraYaw);
        mem.grab = [s0[0] * 0.7, s0[1] * 0.7];
        inp.move = mem.grab;
      }
      break;
    }
    case 'gallery': {
      if (p[1] < 1) {
        mem.leg = 'ladder';
        break;
      }
      const dg = Math.hypot(R.gallery[0] - p[0], R.gallery[1] - p[2]);
      if (dg < 0.04) {
        mem.leg = 'pipe';
        break;
      }
      toward(R.gallery[0], R.gallery[1], { sneak: true, mag: dg < 0.15 ? 0.5 : 1 });
      break;
    }
    case 'pipe': {
      if (onGround && p[1] < 1.0 && mem.onLine) {
        stop();
        mem.leg = p[1] > 0.7 ? 'deck' : 'ladder';
        mem.onLine = false;
        inp.sneak = false;
        break;
      }
      if (v.mode === 'balance') mem.onLine = true;
      else if (!mem.onLine && p[1] < 1) {
        mem.leg = 'ladder';
        break;
      }
      inp.sneak = true;
      // Onto the pipe's line first: the wind blows a rat east along the gallery.
      if (!mem.onLine && p[0] > R.gallery[0] + (p[2] - R.gallery[1]) * 0.25 + 0.03) {
        const s1 = moveAxis(-1, 0.1, v.cameraYaw);
        inp.move = [s1[0] * 0.8, s1[1] * 0.8];
      } else {
        const s2 = moveAxis(R.pipeEnd[0] - p[0], R.pipeEnd[1] - p[2], v.cameraYaw);
        inp.move = [s2[0] * 0.95, s2[1] * 0.95];
      }
      break;
    }
    case 'deck': {
      if (p[1] < 0.7) {
        mem.leg = 'ladder';
        break;
      }
      const z = R.boltZ[Math.min(v.cut, 2)] as number;
      // Anywhere in the teeth's reach, not one exact stand: his body on the deck (P6-060) can hold a rat off a point for 10 s.
      const dz = Math.hypot(R.boltX - p[0], z - p[2]);
      if (dz < 0.12) {
        stop();
        mem.leg = 'gnaw';
        break;
      }
      toward(R.boltX, z, { sprint: Math.abs(z - p[2]) > 0.8, mag: dz < 0.2 ? 0.5 : 1 });
      break;
    }
    case 'gnaw': {
      if (v.cut >= 3) {
        inp.gnaw = false;
        mem.leg = 'exit';
        break;
      }
      const z = R.boltZ[v.cut] as number;
      if (p[1] < 0.7 || Math.hypot(16.74 - p[0], z - p[2]) > 0.33) {
        inp.gnaw = false;
        mem.leg = 'deck';
        break;
      }
      inp.gnaw = true;
      break;
    }
    case 'exit':
      if (p[2] > 9.7) {
        stop();
        inp.sprint = false;
        break;
      }
      toward(R.exit[0], R.exit[1], { sprint: true });
      break;
    default:
      break;
  }
}

/** One frame of phase 3: the gadget in the window, then the needle held in the band. */
function tailFrame(v: ShiroView, mem: ShiroMem, P: ProfileSpec): void {
  const inp = mem.inp;
  inp.dodge = false;
  inp.attack = false;
  inp.sneak = false;
  inp.sprint = false;
  inp.gnaw = false;
  const t = v.tail;
  if (!t) {
    inp.move = [0, 0];
    inp.gadget = false;
    mem.windowFrom = null;
    inp.why = 'no tail';
    return;
  }
  if (t.phase === 'window') {
    mem.windowFrom ??= v.t;
    const c = cueFor(mem, P, 'window', mem.windowFrom);
    const wait = Math.max(WINDOW_WAIT, c.react) + (c.err > 0 ? c.err : 0) + (c.fumble ? 0.5 : 0);
    inp.why = 'wait for the window';
    if (v.t - mem.windowFrom >= wait) {
      inp.gadget = true;
      inp.why = 'press in the window';
    }
  } else if (t.phase !== 'fire' && t.phase !== 'hold') {
    inp.gadget = false;
    mem.windowFrom = null;
  }
  // The needle the player reads is as old as his reaction time.
  mem.needles.push([v.t, t.needle]);
  while (mem.needles.length > 2 && (mem.needles[1] as [number, number])[0] <= v.t - P.react) mem.needles.shift();
  const seen = (mem.needles[0] as [number, number])[1];
  const off = (P.react > 0 ? seen : t.needle) - 0.5;
  inp.move = [Math.abs(off) < 0.04 ? 0 : clamp(-off * 8, -1, 1), 0];
  if (t.phase === 'hold') inp.why = 'hold the band';
}

export interface ShiroBotOptions {
  /** The phase it plays: it is done when the brain moves past it (phase 3: when the fight is won). */
  phase: 1 | 2 | 3;
  /** `exact` (default), the fairness profiles skilled, average and novice, or `helpless`. */
  profile?: BotProfile;
  /** The bot's seed (each cue's reaction, timing error and fumble); the fight's own seed is `region('shiroBoss', {op: 'brain', seed})`. */
  seed?: number;
  /** Sim seconds before it gives up (default 95, 125 and 40 for the phases). */
  timeout?: number;
  /** The helpless run: done at the first retry after a knock out (or when it gets through the phase after all). */
  untilRetry?: boolean;
  /** Plays on through the later phases until the fight is won. */
  toEnd?: boolean;
  /** Stops (not ok) after this many knock outs in all. */
  maxKnockouts?: number;
  /** The log lines kept (default 160, the last ones). */
  logMax?: number;
}

/** One phase of a run as played: its sim seconds, the pips lost and the knock outs in it, and the fight's own numbers (tells and gaps) at its end. */
export interface ShiroBotPhase {
  n: number;
  sim: number;
  pipsLost: number;
  knockouts: number;
  cleared: boolean;
  slams: number;
  strikes: number;
  minTell: number | null;
  minGap: number | null;
  maxGap: number;
  tells: string[];
}

export interface ShiroBotResult {
  ok: boolean;
  reason?: string;
  sim: number;
  pipsLost: number;
  knockouts: number;
  retries: number;
  phaseEnd: number;
  outcome: string | null;
  dodges: number;
  squeaks: number;
  will: number | null;
  log: string[];
  phases: ShiroBotPhase[];
}

interface FightSnap {
  shiro: ShiroSeen & { will?: { ticks: number } };
  brain:
    | (ShiroBrainSeen & {
        strikes?: Array<{ move: string; tell: number }>;
        minTell?: number | null;
        minGap?: number | null;
        maxGap?: number;
      })
    | null;
}

const LIMIT = { 1: 95, 2: 125, 3: 40 } as const;
const KEYS = ['sneak', 'sprint', 'dodge', 'attack', 'gnaw', 'gadget', 'squeak'] as const;

/** Runs the bot until its phase is cleared (ok; with `toEnd` the fight won), the time runs out, a stop rule, or the first retry. */
export async function shiroBot(d: AutopilotDebug, opts: ShiroBotOptions, frames: (n: number) => Promise<unknown>, clock: () => number): Promise<ShiroBotResult> {
  const t0 = clock();
  const limit = opts.timeout ?? (opts.toEnd ? LIMIT[1] + LIMIT[2] + LIMIT[3] : LIMIT[opts.phase]);
  const profile = opts.profile ?? 'exact';
  const mem = newShiroMem(opts.seed ?? 0);
  const out: ShiroBotResult = { ok: false, sim: 0, pipsLost: 0, knockouts: 0, retries: 0, phaseEnd: opts.phase, outcome: null, dodges: 0, squeaks: 0, will: null, log: [], phases: [] };
  const note = (s: string): void => {
    out.log.push(`${(clock() - t0).toFixed(2)} ${s}`);
    if (out.log.length > (opts.logMax ?? 160)) out.log.shift();
  };
  const sent: Record<string, boolean> = {};
  let sentMove: [number, number] = [0, 0];
  let pips: number | null = null;
  let wasOut = false;
  let last = '';
  let retries0: number | null = null;
  let retriesSeen = 0;
  let row: ShiroBotPhase | null = null;
  let rowT = t0;
  let lastBrain: FightSnap['brain'] = null;
  const closeRow = (cleared: boolean): void => {
    if (!row) return;
    row.sim = Math.round((clock() - rowT) * 100) / 100;
    row.cleared = cleared;
    const b = lastBrain;
    if (b) {
      row.slams = b.slams;
      row.strikes = b.strikes?.length ?? 0;
      row.minTell = b.minTell ?? null;
      row.minGap = b.minGap ?? null;
      row.maxGap = b.maxGap ?? 0;
      row.tells = (b.strikes ?? []).slice(0, 6).map((x) => `${x.move} ${x.tell}`);
    }
    row = null;
  };
  try {
    for (;;) {
      const st = d.state();
      const p = st.player;
      const fight = d.region('shiroFight') as FightSnap | null;
      out.sim = clock() - t0;
      if (!p || !fight || !fight.brain) {
        out.reason = 'no player or no boss fight';
        break;
      }
      const b = fight.brain;
      retries0 = retries0 ?? b.retries;
      out.retries = b.retries - retries0;
      out.phaseEnd = b.phase;
      out.outcome = b.outcome;
      out.will = fight.shiro.will?.ticks ?? null;
      if (!row || row.n !== b.phase) {
        closeRow(true);
        row = { n: b.phase, sim: 0, pipsLost: 0, knockouts: 0, cleared: false, slams: 0, strikes: 0, minTell: null, minGap: null, maxGap: 0, tells: [] };
        rowT = clock();
        out.phases.push(row);
      }
      if (out.retries !== retriesSeen) {
        retriesSeen = out.retries;
        note(`retry ${out.retries} at phase ${b.phase}`);
      }
      const hp = (p as { health?: { pips: number } }).health?.pips ?? null;
      if (hp !== null && pips !== null && hp < pips) {
        out.pipsLost += pips - hp;
        row.pipsLost += pips - hp;
        note(`hit: pips ${hp} (Shiro ${fight.shiro.act} ${fight.shiro.phase}; Haru ${p.mode ?? '?'} at ${p.pos.map((x) => x.toFixed(2)).join(', ')})`);
      }
      pips = hp;
      if (p.knockedOut && !wasOut) {
        out.knockouts++;
        row.knockouts++;
        note('knocked out');
      }
      wasOut = p.knockedOut === true;
      if (opts.untilRetry && (out.retries > 0 || b.phase > opts.phase || b.outcome === 'won')) {
        out.ok = true;
        note(out.retries > 0 ? `retry at phase ${b.phase}` : `phase ${opts.phase} got through (no knock out)`);
        break;
      }
      if (b.outcome === 'won' || (!opts.untilRetry && !opts.toEnd && b.phase > opts.phase)) {
        out.ok = true;
        note(b.outcome === 'won' ? 'the fight is won' : `phase ${opts.phase} cleared`);
        break;
      }
      if (opts.maxKnockouts !== undefined && out.knockouts >= opts.maxKnockouts) {
        out.reason = `${out.knockouts} knock outs in all`;
        break;
      }
      if (out.sim > limit) {
        out.reason = `phase ${b.phase} still on after ${limit} s of sim (Shiro ${fight.shiro.act} ${fight.shiro.phase}, Haru ${p.mode ?? '?'} at ${p.pos.map((x) => x.toFixed(2)).join(', ')}, leg ${mem.leg}, ${b.slams} slams)`;
        break;
      }
      lastBrain = b;
      const cam = d.region('cameraYaw');
      const hazards = d.region('kurosawa') as { cut?: number } | null;
      const tail = d.region('tailHold') as { phase?: string; needle?: number } | null;
      const view: ShiroView = {
        t: clock(),
        pos: [p.pos[0], p.pos[1], p.pos[2]],
        mode: p.mode ?? 'ground',
        grounded: p.grounded === true,
        cameraYaw: typeof cam === 'number' ? cam : 0,
        shiro: fight.shiro,
        brain: b,
        cut: hazards?.cut ?? 0,
        tail: tail && typeof tail.phase === 'string' && typeof tail.needle === 'number' ? { phase: tail.phase, needle: tail.needle } : null,
      };
      const press: ShiroPress = p.knockedOut ? { ...mem.inp, move: [0, 0], sneak: false, sprint: false, dodge: false, attack: false, gnaw: false, gadget: false, squeak: false, why: 'out' } : shiroBotTick(view, mem, profile);
      if (press.move[0] !== sentMove[0] || press.move[1] !== sentMove[1]) {
        d.input('move', press.move);
        sentMove = [press.move[0], press.move[1]];
      }
      for (const k of KEYS) {
        if (sent[k] !== press[k]) {
          d.input(k, press[k]);
          sent[k] = press[k];
        }
      }
      out.dodges = mem.rolls;
      out.squeaks = mem.squeaks;
      if (press.why !== last) note(press.why);
      last = press.why;
      await frames(1);
    }
  } finally {
    for (const k of KEYS) d.input(k, false);
    d.input('move', [0, 0]);
  }
  closeRow(out.outcome === 'won');
  return out;
}
