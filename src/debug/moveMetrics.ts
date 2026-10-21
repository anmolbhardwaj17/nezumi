/**
 * Movement metrics probe (TECH.md "Movement feel", "How it is measured"). Read only: it records what the player did
 * every fixed step and summarises it; it never changes the game. `debug.region('moveMetrics', {start: true})` starts a
 * recording, `{stop: true}` returns the samples and the summary below. The autopilot may call it (whitelisted).
 *
 * Pure (no three, no DOM), so the summary math is unit tested in moveMetrics.test.ts.
 */

export type V3 = [number, number, number];

/** One fixed step of the player, taken after `postStep`. */
export interface MoveSample {
  /** Sim time (s) at the end of the step. */
  t: number;
  feet: V3;
  /** Velocity over the step (m/s), from the feet delta. */
  vel: V3;
  /** Horizontal speed (m/s). */
  speed: number;
  mode: string;
  grounded: boolean;
  /** Height of the last support the rat stood on (feet y while grounded, held while in the air). */
  support: number;
  /** Camera pivot, camera position, vertical FOV (deg) and arm length (m) of this step (the camera steps on the sim clock, P2-059). */
  pivot: V3;
  cam: V3;
  fov: number;
  arm: number;
  /** Move stick magnitude 0..1 and the jump button, as the step read them. */
  move: number;
  jump: boolean;
  sneak: boolean;
  sprint: boolean;
  /** Sprint stamina 0..1. */
  stamina: number;
  /** Middle of the rat's screen box, 0 (top) to 1 (bottom) of the screen height; null when not projected. */
  screenY: number | null;
  /** P2-057/058 (optional, older recordings lack them): the double jump flip is playing, the landing stun left (s), the summed spine pitch of the drawn pose (deg, + flexed / bunched), the speed effect. */
  flip?: boolean;
  stun?: number;
  /** P4-004 (optional): the slip left (s), the floor under the feet is wet, the wet landing slide left (s). */
  slip?: number;
  wet?: boolean;
  landSlide?: number;
  spine?: number;
  speedFx?: number;
  /** The landing clip playing (land_squash, land_roll, crouch_land, hard_land) or null. */
  clip?: string | null;
  /** P2-059 (optional): the visible camera yaw (rad) and the rat's movement heading atan2(vx, vz) (null under 0.05 m/s). */
  camYaw?: number;
  /** The camera's target yaw (rad): what look input and auto follow move; `camYaw` eases after it. */
  camTarget?: number;
  /** View pitch of the camera (rad, + looks up) and the framing guard tilt in it (rad). */
  camPitch?: number;
  camGuard?: number;
  /** P2-132 (optional): the ledge drop framing weight 0..1, the feet anchoring tilt (rad) and the arm lift (rad). */
  camDrop?: number;
  camAnchor?: number;
  camLift?: number;
  /**
   * P2-105 camera weight (optional): the pivot's goal without the lag (world m), the lens the speed pull back eases toward
   * (deg) and the angle the camera shake turns the view this step (deg, 0 when none).
   */
  pivotGoal?: V3;
  fovGoal?: number;
  camShake?: number;
  heading?: number | null;
  /** Auto follow swing rate (rad/s) this step and seconds since the last look input (null: none since the spawn). */
  followRate?: number;
  lookIdle?: number | null;
  /** P2-101 (optional): body yaw (rad, 0 faces +z), the turn under way (none, skid, pivot, place), foot lift offs so far (a counter) and the active movement preset. */
  yaw?: number;
  turn?: string;
  lifts?: number;
  /** Largest drift of a planted foot so far in its step (m, world). */
  slide?: number;
  preset?: string;
  /**
   * P2-103 body weight (optional): shoulder and hips bank and lean (deg, bank + left side down, lean + nose down), the
   * hips drop of the gathers (mm), the landing recovery left (s), the last normal landing's squash depth (mm), a jump
   * gather under way; the drawn tail line from root to tip in the body frame (deg, yaw + left, pitch + up, from the last
   * rendered pose) and the ears' sweep back (deg, + back).
   */
  bank?: number;
  bankH?: number;
  lean?: number;
  drop?: number;
  recover?: number;
  squash?: number;
  gather?: boolean;
  tailYaw?: number;
  tailPitch?: number;
  ear?: number;
  /**
   * P2-061 (optional, on a balance line only): the line's id, the sideways lean (deg, + left) and the drawn tail's side
   * angle from its base to its 7th point in the body frame (deg, + left; the lab's tail probe).
   */
  line?: string;
  roll?: number;
  tailSide?: number;
}

export interface MoveNoise {
  t: number;
  kind: string;
  radius: number;
  surface: string | null;
  pos: V3;
}

export interface MoveModeChange {
  t: number;
  from: string;
  to: string;
  reason: string;
}

export interface MoveLanding {
  t: number;
  /** Highest point since the rat last had support, minus the landing height (m). */
  fall: number;
  /** Horizontal speed in the step before touch down (m/s). */
  speed: number;
  /** Fastest downward speed of the fall (m/s). */
  fallSpeed: number;
  /** normal, roll, crouch, hard, knockout (from the mode change reason; the game of 2026-10-08 only has `land`, a normal landing). */
  kind: string;
  /** Radius of the landing noise event, or null when the landing made none. */
  noise: number | null;
  surface: string | null;
  /** Horizontal distance from where the rat left its support to where it landed (m). */
  distance: number;
  /** Under 3 cm and 4 steps of air: the capsule slipping over an edge, not a real fall. */
  bump: boolean;
}

export interface MoveSummary {
  samples: number;
  duration: number;
  /** Fastest horizontal speed (3 step moving average, m/s). */
  topSpeed: number;
  /** From the step the move input began to the first step at 90% of `topSpeed` (s); null without move input. */
  timeTo90: number | null;
  /** From the step the move input ended to the step the rat stopped (under 0.02 m/s), and the distance it covered meanwhile. */
  stopTime: number | null;
  stopDistance: number | null;
  /** First take off (jump or walking off an edge). */
  takeoff: { t: number; y: number; kind: 'jump' | 'fall' } | null;
  /** Highest feet point above the take off height, and the time to it from the take off step (s). */
  apexAbove: number | null;
  timeToApex: number | null;
  /** Fall height and kind of the biggest fall of the recording (see `landings`). */
  fallHeight: number | null;
  landingKind: string | null;
  landings: MoveLanding[];
  /** Fastest downward speed seen (m/s). */
  maxFallSpeed: number;
  /**
   * Mean camera arm and FOV over the samples held at top speed: grounded, at 95% of top speed or more, and at least
   * `CAMERA_SETTLE` s after the first such sample (the pull back and the lookahead ease in, P2-059).
   */
  armAtTop: number | null;
  fovAtTop: number | null;
  /** Mean lookahead at top speed: how far the camera pivot leads the feet along the velocity (m). */
  lookaheadAtTop: number | null;
  /** Rise and fall of the camera pivot height from the first take off to the next landing (m). */
  pivotRangeInAir: number | null;
  /** Range of the rat's screen height over the recording (0 top, 1 bottom). */
  screenY: { min: number; max: number } | null;
  /** Noise counts and the median radius per kind. */
  noise: Record<string, { count: number; median: number; max: number }>;
}

export interface MoveReport {
  t0: number;
  samples: MoveSample[];
  noises: MoveNoise[];
  modes: MoveModeChange[];
  summary: MoveSummary;
}

const STOPPED = 0.02;
/** Seconds at top speed before the camera numbers count (pull back 90% in 0.4 s, lookahead tau 0.35 s: 99% in 1.6 s). */
export const CAMERA_SETTLE = 1.6;
const MOVING_INPUT = 0.1;
/** Steps looked back for the support height when the rat leaves it: the round capsule dips about 12 mm over an edge while still grounded. */
const SUPPORT_LOOKBACK = 6;

const hdist = (a: V3, b: V3): number => Math.hypot(a[0] - b[0], a[2] - b[2]);
const r4 = (n: number): number => Math.round(n * 10000) / 10000;

function median(xs: number[]): number {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? (s[m] as number) : ((s[m - 1] as number) + (s[m] as number)) / 2;
}

/** Maps a mode change reason when the rat leaves the air to a landing kind. */
export function landingKindOf(reason: string): string {
  if (reason === 'land') return 'normal';
  if (reason.startsWith('land_')) return reason.slice(5);
  return reason;
}

/** The summary of a recording (all numbers rounded to 0.1 mm or 0.1 ms). */
export function summarize(samples: readonly MoveSample[], noises: readonly MoveNoise[], modes: readonly MoveModeChange[], t0 = samples[0]?.t ?? 0): MoveSummary {
  const n = samples.length;
  const dt = n >= 2 ? (samples[1] as MoveSample).t - (samples[0] as MoveSample).t : 1 / 60;
  const at = (i: number): MoveSample => samples[i] as MoveSample;

  // Top speed: a 3 step moving average so one step pushed by a collision does not count.
  let topSpeed = 0;
  let topIdx = -1;
  for (let i = 0; i < n; i++) {
    const a = at(Math.max(0, i - 1)).speed;
    const b = at(i).speed;
    const c = at(Math.min(n - 1, i + 1)).speed;
    const avg = (a + b + c) / 3;
    if (avg > topSpeed) {
      topSpeed = avg;
      topIdx = i;
    }
  }

  // Move input timing.
  const firstMove = samples.findIndex((s) => s.move > MOVING_INPUT);
  let timeTo90: number | null = null;
  let stopTime: number | null = null;
  let stopDistance: number | null = null;
  if (firstMove >= 0 && topSpeed > STOPPED) {
    const startT = at(firstMove).t - dt;
    const i90 = samples.findIndex((s, i) => i >= firstMove && s.speed >= 0.9 * topSpeed);
    if (i90 >= 0) timeTo90 = at(i90).t - startT;
    const release = samples.findIndex((s, i) => i > firstMove && s.move <= MOVING_INPUT);
    if (release > 0) {
      const from = at(release - 1);
      const stopIdx = samples.findIndex((s, i) => i >= release && s.speed < STOPPED);
      if (stopIdx >= 0) {
        stopTime = at(stopIdx).t - from.t;
        stopDistance = hdist(from.feet, at(stopIdx).feet);
      }
    }
  }

  // Take off, apex, landings.
  let takeoff: MoveSummary['takeoff'] = null;
  let takeoffIdx = -1;
  for (let i = 1; i < n; i++) {
    if (at(i - 1).grounded && !at(i).grounded) {
      takeoffIdx = i;
      takeoff = { t: at(i).t, y: at(i - 1).feet[1], kind: at(i).vel[1] > 0.3 ? 'jump' : 'fall' };
      break;
    }
  }
  if (!takeoff && n > 0 && !at(0).grounded) {
    takeoffIdx = 0;
    takeoff = { t: at(0).t, y: at(0).support, kind: at(0).vel[1] > 0.3 ? 'jump' : 'fall' };
  }

  const landings: MoveLanding[] = [];
  let airStart = -1;
  let peak = -Infinity;
  let fastestFall = 0;
  let leaveFeet: V3 | null = null;
  for (let i = 0; i < n; i++) {
    const s = at(i);
    const prev = i > 0 ? at(i - 1) : null;
    if (!s.grounded) {
      if (airStart < 0) {
        airStart = i;
        peak = s.feet[1];
        for (let k = Math.max(0, i - SUPPORT_LOOKBACK); k < i; k++) if (at(k).grounded) peak = Math.max(peak, at(k).feet[1]);
        leaveFeet = prev ? prev.feet : s.feet;
        fastestFall = 0;
      }
      peak = Math.max(peak, s.feet[1]);
      fastestFall = Math.max(fastestFall, -s.vel[1]);
    } else if (airStart >= 0 && prev) {
      // Touch down: the landing kind is the reason of the mode change out of the air near this step.
      const change = modes.find((m) => m.from === 'air' && m.to !== 'air' && Math.abs(m.t - s.t) <= dt * 2.5);
      const noise = noises.find((e) => e.kind === 'land' && Math.abs(e.t - s.t) <= dt * 2.5) ?? null;
      landings.push({
        t: r4(s.t - t0),
        fall: r4(Math.max(0, peak - s.feet[1])),
        speed: r4(prev.speed),
        fallSpeed: r4(Math.max(fastestFall, -s.vel[1])),
        kind: change ? landingKindOf(change.reason) : 'normal',
        noise: noise ? r4(noise.radius) : null,
        surface: noise?.surface ?? null,
        distance: r4(leaveFeet ? hdist(leaveFeet, s.feet) : 0),
        bump: peak - s.feet[1] < 0.03 && i - airStart <= 4,
      });
      airStart = -1;
    }
  }

  let apexAbove: number | null = null;
  let timeToApex: number | null = null;
  let pivotRangeInAir: number | null = null;
  if (takeoff && takeoffIdx >= 0) {
    let best = -Infinity;
    let bestIdx = takeoffIdx;
    let end = n - 1;
    for (let i = takeoffIdx; i < n; i++) {
      if (at(i).grounded && i > takeoffIdx) {
        end = i;
        break;
      }
      if (at(i).feet[1] > best) {
        best = at(i).feet[1];
        bestIdx = i;
      }
    }
    apexAbove = Math.max(0, best - takeoff.y);
    timeToApex = at(bestIdx).t - (takeoff.t - dt);
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = Math.max(0, takeoffIdx - 1); i <= end; i++) {
      lo = Math.min(lo, at(i).pivot[1]);
      hi = Math.max(hi, at(i).pivot[1]);
    }
    pivotRangeInAir = hi - lo;
  }

  // Camera at top speed.
  let armAtTop: number | null = null;
  let fovAtTop: number | null = null;
  let lookaheadAtTop: number | null = null;
  if (topIdx >= 0 && topSpeed > STOPPED) {
    const fast0 = samples.filter((s) => s.grounded && s.speed >= 0.95 * topSpeed);
    const tFast = fast0.length > 0 ? (fast0[0] as MoveSample).t : 0;
    const fast = fast0.filter((s) => s.t >= tFast + CAMERA_SETTLE - 1e-6);
    if (fast.length > 0) {
      armAtTop = fast.reduce((a, s) => a + s.arm, 0) / fast.length;
      fovAtTop = fast.reduce((a, s) => a + s.fov, 0) / fast.length;
      lookaheadAtTop =
        fast.reduce((a, s) => {
          const v = Math.hypot(s.vel[0], s.vel[2]) || 1;
          return a + ((s.pivot[0] - s.feet[0]) * s.vel[0] + (s.pivot[2] - s.feet[2]) * s.vel[2]) / v;
        }, 0) / fast.length;
    }
  }

  const ys = samples.map((s) => s.screenY).filter((y): y is number => y !== null);
  const noise: MoveSummary['noise'] = {};
  for (const kind of new Set(noises.map((e) => e.kind))) {
    const radii = noises.filter((e) => e.kind === kind).map((e) => e.radius);
    noise[kind] = { count: radii.length, median: r4(median(radii)), max: r4(Math.max(...radii)) };
  }
  const biggest = landings.reduce<MoveLanding | undefined>((m, l) => (!m || l.fall > m.fall ? l : m), undefined);
  const maxFall = samples.reduce((a, s) => Math.max(a, -s.vel[1]), 0);
  const nul = (x: number | null): number | null => (x === null ? null : r4(x));
  return {
    samples: n,
    duration: n > 0 ? r4(at(n - 1).t - t0) : 0,
    topSpeed: r4(topSpeed),
    timeTo90: nul(timeTo90),
    stopTime: nul(stopTime),
    stopDistance: nul(stopDistance),
    takeoff: takeoff ? { t: r4(takeoff.t - t0), y: r4(takeoff.y), kind: takeoff.kind } : null,
    apexAbove: nul(apexAbove),
    timeToApex: nul(timeToApex),
    fallHeight: biggest ? biggest.fall : null,
    landingKind: biggest ? biggest.kind : null,
    landings,
    maxFallSpeed: r4(maxFall),
    armAtTop: nul(armAtTop),
    fovAtTop: nul(fovAtTop),
    lookaheadAtTop: nul(lookaheadAtTop),
    pivotRangeInAir: nul(pivotRangeInAir),
    screenY: ys.length > 0 ? { min: r4(Math.min(...ys)), max: r4(Math.max(...ys)) } : null,
    noise,
  };
}

/** Holds one recording at a time. Fed by RegionRuntime every fixed step and from the event bus. */
export class MoveRecorder {
  private on = false;
  private t0 = 0;
  private samples: MoveSample[] = [];
  private noises: MoveNoise[] = [];
  private modes: MoveModeChange[] = [];
  /** A recording longer than this is cut (60 s at 60 Hz): a forgotten start cannot eat memory. */
  static readonly MAX_SAMPLES = 3600;

  get recording(): boolean {
    return this.on;
  }

  get count(): number {
    return this.samples.length;
  }

  start(t: number): void {
    this.on = true;
    this.t0 = t;
    this.samples = [];
    this.noises = [];
    this.modes = [];
  }

  push(s: MoveSample): void {
    if (!this.on || this.samples.length >= MoveRecorder.MAX_SAMPLES) return;
    this.samples.push(s);
  }

  noise(e: MoveNoise): void {
    if (this.on) this.noises.push(e);
  }

  mode(e: MoveModeChange): void {
    if (this.on) this.modes.push(e);
  }

  /** Ends the recording and returns it (an empty report when nothing was recording). */
  stop(): MoveReport {
    this.on = false;
    const report: MoveReport = { t0: this.t0, samples: this.samples, noises: this.noises, modes: this.modes, summary: summarize(this.samples, this.noises, this.modes, this.t0) };
    this.samples = [];
    this.noises = [];
    this.modes = [];
    return report;
  }
}
