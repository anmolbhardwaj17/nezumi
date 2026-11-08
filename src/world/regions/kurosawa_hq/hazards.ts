import type { SfxId } from '../../../assets/ids.generated';
import type { Vec3Tuple } from '../../../core/events';
import { BOLT_STANDS, inFallLane, postOn, SLAM_POSTS, slideEdge, type Post } from './arena';
import { BOLTS, CATWALK, FALL_LANE, LETTER_FALL, MAST, MAST_BEND, SIGN } from './layout';

/**
 * P6-029 the roof's hazards in Shiro's fight (GAME.md "Chapter 5 systems", Boss: Shiro; the storm drains' `ArenaHazards` is the model). The
 * state and its rules only, no three and no physics: `hazardView.ts` draws them, `index.ts` wires them up.
 *
 *   The bolts: three gnawables at 黒's foot, 3 s of teeth each, a let go keeps the progress (the player's gnaw rule).
 *   The letter: after the third bolt and only then, `creak` 2 s (the tell: it leans and shudders, the lane is drawn), then `fall` along its fixed
 *     lane, then `down`. At the instant it lands every rat in the lane is knocked out (a dodge does not save it) and the roof shakes.
 *   The steel: a pounce whose path ends in a tank leg or the mast is a slam (`slamTarget` for the path; the actor does the clang). Each slam on
 *     the mast bends it a little: `antenna_bent`.
 *   The slick: when the letter lands, a Shiro on the slide goes down it to the lip (`slideEdge`).
 *
 * A phase restart keeps what the teeth did (`restart({keep: true})`, decisions.md P6-029): a rat knocked out in phase 2 has already paid for those bolts
 * in a walk past Shiro and 3 s with his back turned. If the letter came down on him, it stands again and the last bolt goes back to a third
 * of its teeth (1 s), so he must do it again but loses nothing else. A fresh start of the mission clears everything.
 */
export const ROOF_HAZ = {
  bolt: {
    /** Seconds of teeth (GAME.md). */
    time: 3,
    /** Feet to the bite (m, flat): from a bolt's stand on the catwalk. */
    reach: 0.34,
    /** What a bolt coming free makes (m). */
    noise: 3,
    /** The bite's height over the deck (m). */
    bite: 0.03,
  },
  /** The tell: `time` s (GAME.md), the letter leaning to `lean` rad in `jolts` shudders, a creak every jolt. */
  creak: { time: 2, lean: 0.05, jolts: 3 },
  /** The fall: `time` s from the lean to the roof, `pow` the ease in (a slab tipping over gathers speed); the bounce after it. */
  fall: { time: 1.0, pow: 2.6 },
  /** The landing's bounce: the tip comes back up `lift` rad and settles over `time` s. */
  bounce: { lift: 0.022, time: 0.55 },
  /** What the landing makes (m): every ear on the roof. */
  crashNoise: 18,
  /** A rat with less than this over its feet under the landed letter (m) has the camera's pivot in the box. */
  holdUnder: 0.2,
  /** A retry after the letter came down: how much of the last bolt stays bitten (1 s of teeth left). */
  retryLast: 2 / 3,
  /** The mast's bend: its top moves `perSlam` m a slam, at most `bends` slams; the shudder after a slam (m, s, Hz). */
  mast: { perSlam: 0.16, bends: 3, shudder: 0.09, shudderTime: 0.9, shudderHz: 3.2 },
} as const;

export type LetterState = 'up' | 'creak' | 'fall' | 'down';

export interface BoltState {
  /** 0..1 of the teeth. */
  k: number;
  cut: boolean;
}

export type RoofHazardType = 'bolt_gnaw' | 'bolt_shut' | 'bolt_cut' | 'creak' | 'creak_jolt' | 'fall' | 'down' | 'knockout' | 'slam' | 'antenna_bent' | 'slide' | 'restart';

export interface RoofHazardsIo {
  /** The hazard's own event, `roof:hazard` on the bus. */
  emit(type: RoofHazardType, pos: Vec3Tuple, data: Record<string, unknown>): void;
  sfx(id: SfxId, pos: Vec3Tuple, gain?: number): void;
  noise(radius: number, pos: Vec3Tuple, source: string): void;
  /** Every pip off the rat: the letter is on him. */
  knockOut(): void;
  /** The letter changed state or angle (rad): its colliders follow. */
  letter(state: LetterState, angle: number): void;
  /** The gnaw progress of a bolt back to `k` (a restart). */
  setGnaw(id: string, k: number): void;
  /** A body on the slide when the letter lands: Shiro's feet, or null. */
  shiro(): Vec3Tuple | null;
  /** Sends Shiro down the slick to `edge`. */
  slide(edge: Vec3Tuple): void;
}

/** P6-035: a rat this near a shut bolt (m, on the deck) hears why it does not give. */
const SHUT_NEAR = 0.45;
const BOLT_IDS = BOLTS.map((b) => b.id);
const boltAt = (id: string): Vec3Tuple => {
  const b = BOLTS.find((x) => x.id === id) ?? BOLTS[0];
  return [b?.x ?? 0, CATWALK.top + ROOF_HAZ.bolt.bite, b?.z ?? 0];
};
const r3 = (n: number): number => Math.round(n * 1000) / 1000;
/** The letter's foot, mid way along it. */
export const LETTER_FOOT: Vec3Tuple = [SIGN.x, SIGN.y0, (SIGN.kuro.z0 + SIGN.kuro.z1) / 2];
/** The middle of the lane on the roof. */
export const LANE_MID: Vec3Tuple = [(FALL_LANE.x0 + FALL_LANE.x1) / 2, 0, (FALL_LANE.z0 + FALL_LANE.z1) / 2];

/** The bolts' stands and bites by id (the view, scripts). */
export const BOLT_SPOTS = BOLTS.map((b, i) => ({ id: b.id, bite: boltAt(b.id), stand: BOLT_STANDS[i] as Vec3Tuple }));

/** Where the crash throws its dust and glass: along the letter's far edge and down its two sides. */
const CRASH_SPOTS: readonly Vec3Tuple[] = [
  ...[0.1, 0.5, 0.9].map((k): Vec3Tuple => [FALL_LANE.x0, 0.02, FALL_LANE.z0 + (FALL_LANE.z1 - FALL_LANE.z0) * k]),
  ...[0.18, 0.5].flatMap((k): Vec3Tuple[] => {
    const x = FALL_LANE.x0 + (FALL_LANE.x1 - FALL_LANE.x0) * k;
    return [[x, 0.02, FALL_LANE.z0], [x, 0.02, FALL_LANE.z1]];
  }),
];

/** The landed letter's underside over the point `x` (m). */
export const letterUnderY = (x: number): number => SIGN.y0 + (SIGN.x - x) / Math.tan(LETTER_FALL.end) - LETTER_FALL.back;

/** The angle of a letter `t` s into `state` (rad from upright, toward the west). */
export function letterAngle(state: LetterState, t: number): number {
  const C = ROOF_HAZ.creak;
  switch (state) {
    case 'up':
      return 0;
    case 'creak': {
      // Three jolts: it gives a little at each one and shivers there.
      const u = Math.min(1, t / C.time) * C.jolts;
      const n = Math.floor(u);
      const f = u - n;
      const step = (n + Math.min(1, f / 0.22)) / C.jolts;
      const shiver = n < C.jolts ? Math.sin(f * 30) * 0.004 * (1 - f) : 0;
      return C.lean * Math.min(1, step) + shiver;
    }
    case 'fall': {
      const u = Math.min(1, t / ROOF_HAZ.fall.time);
      return C.lean + (LETTER_FALL.end - C.lean) * Math.pow(u, ROOF_HAZ.fall.pow);
    }
    case 'down': {
      const B = ROOF_HAZ.bounce;
      const u = t / B.time;
      if (u >= 1) return LETTER_FALL.end;
      // Two bounces, the second smaller; never under the rest angle (the roof is there).
      return LETTER_FALL.end - B.lift * (1 - u) * (1 - u) * Math.abs(Math.sin(u * Math.PI * 2));
    }
  }
}

/**
 * How far a point is from the letter at `angle` (m): the box of the panel, with its tubes while it has them. `inside` when it is in the box. The lens check of the fall.
 */
export function letterGap(p: Vec3Tuple, angle: number, tubes = true): { gap: number; inside: boolean; cam: Vec3Tuple } {
  const [hx, hy] = LETTER_FALL.hinge;
  const dx = p[0] - hx;
  const dy = p[1] - hy;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  // Into the letter's frame.
  const lx = dx * c + dy * s;
  const ly = -dx * s + dy * c;
  const lz = p[2];
  const gapOn = (v: number, lo: number, hi: number): number => (v < lo ? lo - v : v > hi ? v - hi : 0);
  const ox = gapOn(lx, tubes ? -0.16 : -LETTER_FALL.back, SIGN.t);
  const oy = gapOn(ly, -LETTER_FALL.edge, SIGN.h + LETTER_FALL.edge);
  const oz = gapOn(lz, SIGN.kuro.z0 - LETTER_FALL.edge, SIGN.kuro.z1 + LETTER_FALL.edge);
  const gap = Math.hypot(ox, oy, oz);
  return { gap: Math.round(gap * 1000) / 1000, inside: gap === 0, cam: [r3(p[0]), r3(p[1]), r3(p[2])] };
}

/** The slam target of a pounce from `from` at `to`, or null: its path ends in a tank leg or the mast. */
export const slamTarget = (from: Vec3Tuple, to: Vec3Tuple): Post | null => postOn(from, to);

export class RoofHazards {
  readonly bolts: Record<string, BoltState> = Object.fromEntries(BOLT_IDS.map((id) => [id, { k: 0, cut: false }]));
  /** The bolt that came free last. */
  private lastCut: string | null = null;
  letter: LetterState = 'up';
  /** Seconds in the letter's state. */
  letterT = 0;
  private jolts = 0;
  /**
   * The letter is down on a rat so low under it that the camera's pivot is in the box: no collider yet. The arm's sweep would start inside it and the camera fall
   * into the panel (5 runs in 5 under flakecheck). With none the rig's cut takes the camera over the letter. A rat with room under the ramp keeps the box: the arm
   * stops under it, and with no box it would rise into the panel.
   */
  downHeld = false;
  /** Slams on all the steel; the mast's bends and where the top went (m, x and z). */
  slams = 0;
  bends = 0;
  readonly bent: [number, number] = [0, 0];
  /** Seconds since the mast's last slam (the shudder), and which way it was hit. */
  shudderT: number = ROOF_HAZ.mast.shudderTime;
  shudderDir: [number, number] = [0, 0];
  /** P6-031: Shiro's fight shuts the bolts until phase 2. */
  boltsShut = false;
  /** P6-035: the shut bolts' hint went out this fight (a rat that reaches them in phase 1 hears why they do not give). */
  private shutNoted = false;
  /** The debug read's counts. */
  readonly counts = { creaks: 0, falls: 0, knockouts: 0, restarts: 0, slides: 0 };

  constructor(private readonly io: RoofHazardsIo) {}

  get cut(): number {
    return BOLT_IDS.filter((id) => this.bolts[id]?.cut).length;
  }

  angle(): number {
    return letterAngle(this.letter, this.letterT);
  }

  /** A bolt can be bitten: not cut, the letter still up, and not shut by the fight (P6-031: the letter is phase 2's). */
  boltOpen(id: string): boolean {
    return !this.boltsShut && this.letter === 'up' && this.bolts[id]?.cut === false;
  }

  /** The teeth went on (`k` 0..1): a noise pulse's report. */
  boltGnaw(id: string, k: number): void {
    const b = this.bolts[id];
    if (!b || b.cut) return;
    b.k = Math.max(b.k, Math.min(1, k));
    this.io.emit('bolt_gnaw', boltAt(id), { id, k: r3(b.k) });
  }

  /** A bolt came free. The third starts the creak; no other bolt ever does. */
  boltCut(id: string): void {
    const b = this.bolts[id];
    if (!b || b.cut) return;
    b.k = 1;
    b.cut = true;
    this.lastCut = id;
    const at = boltAt(id);
    const n = this.cut;
    this.io.emit('bolt_cut', at, { id, cut: n });
    this.io.sfx('sfx_neon_letter_bolt_creak', at);
    this.io.noise(ROOF_HAZ.bolt.noise, at, `neon_bolt:${id}`);
    if (n === BOLT_IDS.length) this.startCreak();
  }

  private setLetter(state: LetterState): void {
    this.letter = state;
    this.letterT = 0;
    this.io.letter(state, this.angle());
  }

  private startCreak(): void {
    if (this.letter !== 'up') return;
    this.jolts = 0;
    this.setLetter('creak');
    this.counts.creaks++;
    this.io.emit('creak', LETTER_FOOT, { time: ROOF_HAZ.creak.time, lane: { ...FALL_LANE } });
  }

  /** Per fixed step: the letter's clock and, as it lands, the rat under it. `rat`: its feet, or null. */
  step(dt: number, rat: Vec3Tuple | null): void {
    this.shudderT += dt;
    if (this.boltsShut && !this.shutNoted && rat && this.letter === 'up') {
      const near = BOLT_SPOTS.find((b) => Math.hypot(b.bite[0] - rat[0], b.bite[2] - rat[2]) < SHUT_NEAR && Math.abs(b.bite[1] - rat[1]) < 0.5);
      if (near) {
        this.shutNoted = true;
        this.io.emit('bolt_shut', near.bite, { id: near.id });
      }
    }
    if (this.letter === 'up') return;
    this.letterT += dt;
    if (this.letter === 'creak') {
      const C = ROOF_HAZ.creak;
      const due = Math.min(C.jolts, Math.floor((this.letterT / C.time) * C.jolts + 1e-9) + 1);
      while (this.jolts < due) {
        this.jolts++;
        this.io.sfx('sfx_neon_letter_bolt_creak', LETTER_FOOT, 0.7 + this.jolts * 0.1);
        this.io.emit('creak_jolt', LETTER_FOOT, { n: this.jolts, spots: BOLT_SPOTS.map((b) => b.bite) });
      }
      if (this.letterT >= C.time - 1e-9) this.startFall();
      else this.io.letter('creak', this.angle());
    } else if (this.letter === 'fall') {
      if (this.letterT >= ROOF_HAZ.fall.time - 1e-9) this.land(rat);
      else this.io.letter('fall', this.angle());
    } else {
      // The rat it landed on has gone (a respawn, a retry): now the letter can be solid.
      const freed = this.downHeld && (rat === null || !inFallLane(rat));
      if (freed) this.downHeld = false;
      // The bounce: its collider rides it, so nothing rests on air and the camera on it stays clear of it.
      if (freed || this.letterT <= ROOF_HAZ.bounce.time + dt) this.io.letter('down', this.angle());
    }
  }

  private startFall(): void {
    this.setLetter('fall');
    this.counts.falls++;
    this.io.emit('fall', LETTER_FOOT, { lane: { ...FALL_LANE }, time: ROOF_HAZ.fall.time });
    this.io.sfx('sfx_neon_letter_bolt_creak', LETTER_FOOT);
  }

  private land(rat: Vec3Tuple | null): void {
    const hit = rat !== null && inFallLane(rat);
    this.downHeld = hit && rat !== null && letterUnderY(rat[0]) - rat[1] < ROOF_HAZ.holdUnder;
    this.setLetter('down');
    this.io.emit('down', LANE_MID, { hit, spots: CRASH_SPOTS });
    this.io.sfx('sfx_neon_letter_fall_crash', LANE_MID);
    this.io.noise(ROOF_HAZ.crashNoise, LANE_MID, 'neon_letter');
    if (hit) {
      this.counts.knockouts++;
      this.io.emit('knockout', rat, { lane: true });
      this.io.knockOut();
    }
    const s = this.io.shiro();
    const edge = s ? slideEdge(s) : null;
    if (edge) {
      this.counts.slides++;
      this.io.emit('slide', edge, { from: s });
      this.io.slide(edge);
    }
  }

  /**
   * Shiro's slam into steel landed: `post` the steel, `from` his feet. On the mast the top moves away from him, up to `bends` slams; every
   * slam counts. Returns the post, or null when it is no slam target.
   */
  slam(post: string | null, from: Vec3Tuple): Post | null {
    const p = SLAM_POSTS.find((x) => x.id === post) ?? null;
    if (!p) return null;
    this.slams++;
    const at: Vec3Tuple = [p.x, 0.3, p.z];
    this.io.emit('slam', at, { post: p.id, slams: this.slams });
    if (p.id === 'mast' && this.bends < ROOF_HAZ.mast.bends) {
      const dx = p.x - from[0];
      const dz = p.z - from[2];
      const l = Math.hypot(dx, dz) || 1;
      this.bends++;
      this.bent[0] += (dx / l) * ROOF_HAZ.mast.perSlam;
      this.bent[1] += (dz / l) * ROOF_HAZ.mast.perSlam;
      this.shudderT = 0;
      this.shudderDir = [dx / l, dz / l];
      this.io.emit('antenna_bent', [MAST.x, MAST_BEND.ring, MAST.z], { bends: this.bends, tip: [r3(this.bent[0]), r3(this.bent[1])] });
    }
    return p;
  }

  /** The mast top's offset now (m, x and z): the bend plus the shudder dying away. */
  mastTop(): [number, number] {
    const M = ROOF_HAZ.mast;
    const u = this.shudderT / M.shudderTime;
    if (u >= 1) return [this.bent[0], this.bent[1]];
    const s = M.shudder * (1 - u) * (1 - u) * Math.sin(this.shudderT * M.shudderHz * Math.PI * 2);
    return [this.bent[0] + this.shudderDir[0] * s, this.bent[1] + this.shudderDir[1] * s];
  }

  /**
   * Back to a start. `keep` a phase restart (the bolts and the mast stay as the teeth and the slams left them; a fallen letter stands again with its last
   * bolt `retryLast` bitten); no `keep` a fresh start of the mission (all clear).
   */
  restart(o: { keep?: boolean } = {}): void {
    const keep = o.keep === true;
    const fell = this.letter !== 'up';
    for (const id of BOLT_IDS) {
      const b = this.bolts[id] as BoltState;
      if (!keep) {
        b.k = 0;
        b.cut = false;
      } else if (fell && id === this.lastCut) {
        b.k = ROOF_HAZ.retryLast;
        b.cut = false;
      }
      this.io.setGnaw(id, b.k);
    }
    if (!keep) {
      this.slams = 0;
      this.bends = 0;
      this.bent[0] = 0;
      this.bent[1] = 0;
      this.lastCut = null;
    }
    this.shudderT = ROOF_HAZ.mast.shudderTime;
    this.jolts = 0;
    this.shutNoted = false;
    this.downHeld = false;
    this.setLetter('up');
    this.counts.restarts++;
    this.io.emit('restart', LETTER_FOOT, { keep, cut: this.cut });
  }

  /** P6-031 a start at phase 3: every bolt cut and the letter on the roof, with no crash and no shake. */
  stageDown(): void {
    for (const id of BOLT_IDS) {
      const b = this.bolts[id] as BoltState;
      b.k = 1;
      b.cut = true;
      this.lastCut = id;
      this.io.setGnaw(id, 1);
    }
    this.letterT = ROOF_HAZ.bounce.time + 1;
    this.letter = 'down';
    this.io.letter('fall', LETTER_FALL.end);
    this.io.letter('down', LETTER_FALL.end);
  }

  /** Staging: the bolts as if gnawed: `k` per bolt, 1 cuts it (the third cut starts the creak). */
  stageBolts(k: readonly number[]): void {
    BOLT_IDS.forEach((id, i) => {
      const v = k[i];
      if (v === undefined) return;
      const b = this.bolts[id] as BoltState;
      if (v >= 1) {
        this.io.setGnaw(id, 1);
        this.boltCut(id);
      } else {
        b.k = Math.max(0, v);
        this.io.setGnaw(id, b.k);
      }
    });
  }

  /** Staging: the creak now, whatever the bolts say. */
  stageFall(): void {
    for (const id of BOLT_IDS) {
      const b = this.bolts[id] as BoltState;
      if (b.cut) continue;
      b.k = 1;
      b.cut = true;
      this.lastCut = id;
      this.io.setGnaw(id, 1);
    }
    this.startCreak();
  }

  info(): Record<string, unknown> {
    return {
      bolts: Object.fromEntries(BOLT_IDS.map((id) => [id, { k: r3(this.bolts[id]?.k ?? 0), cut: this.bolts[id]?.cut === true }])),
      cut: this.cut,
      letter: this.letter,
      letterT: r3(this.letterT),
      angle: r3(this.angle()),
      slams: this.slams,
      bends: this.bends,
      bent: [r3(this.bent[0]), r3(this.bent[1])],
      boltsShut: this.boltsShut,
      counts: { ...this.counts },
      lane: { ...FALL_LANE },
    };
  }
}
